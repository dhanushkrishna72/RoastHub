const API_BASE_URL = 'https://api.github.com'
const ACCOUNT_CACHE_TTL_MS = 5 * 60 * 1000
const AUDIT_DATA_CACHE_TTL_MS = 15 * 60 * 1000
const LARGE_REPOSITORY_SIZE_KB = 200_000
const MAX_README_CHARS = 30_000

const accountCache = new Map()
const accountRequests = new Map()
const auditDataCache = new Map()
const auditDataRequests = new Map()

export class GitHubApiError extends Error {
  constructor(code, message, { status = null, retryAt = null } = {}) {
    super(message)
    this.name = 'GitHubApiError'
    this.code = code
    this.status = status
    this.retryAt = retryAt
  }
}

function normalizeUsername(username) {
  const normalized = typeof username === 'string'
    ? username.trim().replace(/^@/, '').trim()
    : ''

  if (!normalized) {
    throw new GitHubApiError('EMPTY_USERNAME', 'Enter a GitHub username to continue.')
  }

  return normalized
}

async function createRequestError(response) {
  const retryAfterHeader = response.headers.get('Retry-After')
  const retryAfter = Number(retryAfterHeader)
  const resetAt = Number(response.headers.get('X-RateLimit-Reset'))
  const retryAt = Number.isFinite(retryAfter) && retryAfter > 0
    ? Date.now() + retryAfter * 1000
    : Number.isFinite(resetAt) && resetAt > 0
      ? resetAt * 1000
      : null
  let apiMessage = ''
  try {
    const body = await response.clone().json()
    apiMessage = typeof body?.message === 'string' ? body.message : ''
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }

  if (response.status === 404) {
    return new GitHubApiError(
      'NOT_FOUND',
      'GitHub could not find this profile or public repository content.',
      { status: response.status },
    )
  }

  const rateLimited = response.status === 429 ||
    (response.status === 403 &&
      (response.headers.get('X-RateLimit-Remaining') === '0' ||
        Boolean(retryAfterHeader) ||
        /rate limit|abuse detection/i.test(apiMessage)))
  if (rateLimited) {
    return new GitHubApiError(
      'RATE_LIMIT',
      'GitHub is limiting public API requests. Wait for the rate limit to reset before continuing the audit.',
      { status: response.status, retryAt },
    )
  }

  if (response.status === 403) {
    return new GitHubApiError(
      'ACCESS_DENIED',
      'GitHub did not allow access to this public profile or repository content.',
      { status: response.status },
    )
  }

  return new GitHubApiError(
    'HTTP_ERROR',
    `GitHub returned an error (${response.status}). Please try again.`,
    { status: response.status },
  )
}

async function requestGitHub(path, accept = 'application/vnd.github+json') {
  let response
  try {
    response = await fetch(
      path.startsWith('http') ? path : `${API_BASE_URL}${path}`,
      {
        headers: {
          Accept: accept,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      },
    )
  } catch (error) {
    if (error instanceof TypeError) {
      throw new GitHubApiError(
        'NETWORK_ERROR',
        'Could not connect to GitHub. Check your connection and try again.',
      )
    }

    throw error
  }

  if (!response.ok) {
    throw await createRequestError(response)
  }

  let body
  try {
    body = await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new GitHubApiError(
        'INVALID_RESPONSE',
        'GitHub returned an unreadable response. Please try again.',
        { status: response.status },
      )
    }

    throw error
  }

  return { body, headers: response.headers }
}

async function requestJson(path) {
  return (await requestGitHub(path)).body
}

function getCachedValue(cache, key, ttl) {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() - entry.createdAt >= ttl) {
    cache.delete(key)
    return null
  }
  return entry.value
}

function getNextPagePath(linkHeader) {
  if (!linkHeader) return null
  const nextLink = linkHeader
    .split(',')
    .find((link) => /rel="next"/.test(link))
  const match = nextLink?.match(/<([^>]+)>/)
  if (!match) return null

  const nextUrl = new URL(match[1], API_BASE_URL)
  if (nextUrl.origin !== API_BASE_URL) {
    throw new GitHubApiError('INVALID_RESPONSE', 'GitHub returned an invalid pagination link.')
  }

  return `${nextUrl.pathname}${nextUrl.search}`
}

function mapRepository(repository) {
  return {
    id: repository.id,
    name: repository.name,
    full_name: repository.full_name,
    owner: { login: repository.owner?.login },
    description: repository.description,
    language: repository.language,
    stargazers_count: repository.stargazers_count,
    forks_count: repository.forks_count,
    created_at: repository.created_at,
    updated_at: repository.updated_at,
    pushed_at: repository.pushed_at,
    size: repository.size,
    fork: repository.fork,
    html_url: repository.html_url,
    default_branch: repository.default_branch,
    license: repository.license
      ? {
          name: repository.license.name,
          spdx_id: repository.license.spdx_id,
        }
      : null,
    topics: Array.isArray(repository.topics) ? repository.topics : [],
    homepage: repository.homepage,
    archived: repository.archived,
    open_issues_count: repository.open_issues_count,
  }
}

function getRepositoryPath(repository) {
  const owner = repository.owner?.login ||
    repository.full_name?.split('/')[0]
  const name = repository.name ||
    repository.full_name?.split('/')[1]

  if (!owner || !name) {
    throw new GitHubApiError(
      'INVALID_REPOSITORY',
      'A repository owner and name are required to inspect public contents.',
    )
  }

  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
}

function decodeBase64Content(content) {
  const binary = atob(content.replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

async function fetchReadme(repositoryPath) {
  try {
    const body = await requestJson(`${repositoryPath}/readme`)
    if (body.encoding !== 'base64' || typeof body.content !== 'string') {
      return {
        state: 'unsupported',
        text: '',
        size: body.size ?? null,
        reason: 'GitHub did not return README content in a supported encoding.',
      }
    }

    const text = decodeBase64Content(body.content)
    return {
      state: 'available',
      text: text.slice(0, MAX_README_CHARS),
      size: body.size ?? text.length,
      truncated: text.length > MAX_README_CHARS,
    }
  } catch (error) {
    if (error instanceof GitHubApiError && error.code === 'NOT_FOUND') {
      return {
        state: 'not-found',
        text: '',
        size: null,
        reason: 'The README endpoint returned 404; the file may be missing or inaccessible.',
      }
    }
    throw error
  }
}

async function fetchRepositoryStructure(repository, repositoryPath) {
  const branch = repository.default_branch
  const size = Number(repository.size)
  if (size === 0 && !branch) {
    return {
      state: 'empty',
      entries: [],
      truncated: false,
      coverage: 'complete',
      reason: 'GitHub reports no default branch and zero repository size.',
    }
  }

  if (!branch || size >= LARGE_REPOSITORY_SIZE_KB) {
    const query = branch ? `?ref=${encodeURIComponent(branch)}` : ''
    const body = await requestJson(`${repositoryPath}/contents${query}`)
    if (!Array.isArray(body)) {
      return {
        state: 'unavailable',
        entries: [],
        truncated: true,
        coverage: 'root',
        reason: 'GitHub did not return a root content listing.',
      }
    }

    return {
      state: 'available',
      entries: body.map((entry) => ({
        path: entry.path,
        type: entry.type,
        size: entry.size,
      })),
      truncated: true,
      coverage: 'root',
      reason: 'Only the root directory was requested to limit large-repository traffic.',
    }
  }

  try {
    const body = await requestJson(
      `${repositoryPath}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    )
    if (!Array.isArray(body.tree)) {
      return {
        state: 'unavailable',
        entries: [],
        truncated: false,
        coverage: 'recursive',
        reason: 'GitHub did not return a repository tree.',
      }
    }

    return {
      state: 'available',
      entries: body.tree.map((entry) => ({
        path: entry.path,
        type: entry.type,
        size: entry.size,
      })),
      truncated: body.truncated === true,
      coverage: 'recursive',
      reason: body.truncated
        ? 'GitHub marked the recursive tree as truncated.'
        : null,
    }
  } catch (error) {
    if (error instanceof GitHubApiError && error.code === 'NOT_FOUND' && size === 0) {
      return {
        state: 'empty',
        entries: [],
        truncated: false,
        coverage: 'recursive',
        reason: 'GitHub reports an empty repository tree.',
      }
    }
    throw error
  }
}

export async function fetchGitHubProfile(username) {
  const handle = normalizeUsername(username)
  const profile = await requestJson(`/users/${encodeURIComponent(handle)}`)

  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new GitHubApiError(
      'INVALID_RESPONSE',
      'GitHub returned an unreadable profile. Please try again.',
    )
  }

  return {
    login: profile.login,
    name: profile.name,
    avatar_url: profile.avatar_url,
    bio: profile.bio,
    followers: profile.followers,
    following: profile.following,
    public_repos: profile.public_repos,
    created_at: profile.created_at,
    html_url: profile.html_url,
  }
}

export async function fetchGitHubRepositories(username) {
  const handle = normalizeUsername(username)
  let nextPath =
    `/users/${encodeURIComponent(handle)}/repos?per_page=100&sort=updated&page=1`
  const repositories = []
  const visitedPages = new Set()

  while (nextPath) {
    if (visitedPages.has(nextPath)) {
      throw new GitHubApiError(
        'INVALID_RESPONSE',
        'GitHub returned a repeated pagination link. Please try again.',
      )
    }
    visitedPages.add(nextPath)
    const { body, headers } = await requestGitHub(nextPath)
    if (!Array.isArray(body)) {
      throw new GitHubApiError(
        'INVALID_RESPONSE',
        'GitHub returned an unreadable repository list. Please try again.',
      )
    }

    repositories.push(...body.map(mapRepository))
    nextPath = getNextPagePath(headers.get('Link'))
  }

  return repositories
}

export async function fetchGitHubAccount(username, { force = false } = {}) {
  const handle = normalizeUsername(username)
  const cacheKey = handle.toLowerCase()

  if (force) accountCache.delete(cacheKey)
  const cached = getCachedValue(accountCache, cacheKey, ACCOUNT_CACHE_TTL_MS)
  if (cached) return cached
  if (accountRequests.has(cacheKey)) return accountRequests.get(cacheKey)

  const request = Promise.all([
    fetchGitHubProfile(handle),
    fetchGitHubRepositories(handle),
  ])
    .then(([profile, repositories]) => {
      const account = { profile, repositories }
      accountCache.set(cacheKey, { value: account, createdAt: Date.now() })
      return account
    })
    .finally(() => accountRequests.delete(cacheKey))

  accountRequests.set(cacheKey, request)
  return request
}

export async function fetchGitHubRepositoryAuditData(repository, { force = false } = {}) {
  const repositoryPath = getRepositoryPath(repository)
  const cacheKey = [
    repository.full_name || repositoryPath,
    repository.default_branch || '',
    repository.size ?? '',
  ].join(':').toLowerCase()

  if (force) auditDataCache.delete(cacheKey)
  const cached = getCachedValue(
    auditDataCache,
    cacheKey,
    AUDIT_DATA_CACHE_TTL_MS,
  )
  if (cached) return cached
  if (auditDataRequests.has(cacheKey)) return auditDataRequests.get(cacheKey)

  const request = Promise.allSettled([
    fetchReadme(repositoryPath),
    fetchRepositoryStructure(repository, repositoryPath),
  ])
    .then(([readmeResult, structureResult]) => {
      const rateLimitError = [readmeResult, structureResult]
        .find((result) =>
          result.status === 'rejected' &&
          result.reason instanceof GitHubApiError &&
          result.reason.code === 'RATE_LIMIT',
        )
      if (rateLimitError) throw rateLimitError.reason

      const data = {
        readme: readmeResult.status === 'fulfilled'
          ? readmeResult.value
          : {
              state: 'unavailable',
              text: '',
              reason: readmeResult.reason instanceof Error
                ? readmeResult.reason.message
                : 'README content could not be inspected.',
              errorCode: readmeResult.reason?.code ?? 'UNKNOWN',
            },
        structure: structureResult.status === 'fulfilled'
          ? structureResult.value
          : {
              state: 'unavailable',
              entries: [],
              truncated: true,
              coverage: 'unknown',
              reason: structureResult.reason instanceof Error
                ? structureResult.reason.message
                : 'Repository structure could not be inspected.',
              errorCode: structureResult.reason?.code ?? 'UNKNOWN',
            },
      }
      auditDataCache.set(cacheKey, { value: data, createdAt: Date.now() })
      return data
    })
    .finally(() => auditDataRequests.delete(cacheKey))

  auditDataRequests.set(cacheKey, request)
  return request
}

export function clearGitHubCache() {
  accountCache.clear()
  accountRequests.clear()
  auditDataCache.clear()
  auditDataRequests.clear()
}
