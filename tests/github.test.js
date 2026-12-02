import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clearGitHubCache,
  fetchGitHubAccount,
  fetchGitHubRepositoryAuditData,
  fetchGitHubRepositories,
} from '../src/services/github.js'

function jsonResponse(body, { headers = {}, status = 200 } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
  })
}

function makeRepository(name, overrides = {}) {
  return {
    id: name,
    name,
    full_name: `sample-owner/${name}`,
    owner: { login: 'sample-owner' },
    description: 'Repository description',
    language: 'JavaScript',
    stargazers_count: 3,
    forks_count: 1,
    created_at: '2021-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    pushed_at: '2024-01-01T00:00:00Z',
    size: 25,
    fork: false,
    html_url: `https://github.com/sample-owner/${name}`,
    default_branch: 'main',
    license: { name: 'MIT License', spdx_id: 'MIT' },
    topics: ['example'],
    homepage: 'https://example.test',
    ...overrides,
  }
}

test('repository list follows GitHub pagination and preserves audit metadata', async () => {
  const originalFetch = globalThis.fetch
  const urls = []
  globalThis.fetch = async (input) => {
    const url = String(input)
    urls.push(url)
    if (new URL(url).searchParams.get('page') === '1') {
      return jsonResponse([makeRepository('first')], {
        headers: {
          Link: '<https://api.github.com/users/sample/repos?per_page=100&sort=updated&page=2>; rel="next"',
        },
      })
    }
    return jsonResponse([makeRepository('second')])
  }

  try {
    const repositories = await fetchGitHubRepositories('sample')

    assert.equal(urls.length, 2)
    assert.match(urls[1], /page=2/)
    assert.deepEqual(repositories.map(({ name }) => name), ['first', 'second'])
    assert.equal(repositories[0].default_branch, 'main')
    assert.equal(repositories[0].license.spdx_id, 'MIT')
    assert.deepEqual(repositories[0].topics, ['example'])
  } finally {
    globalThis.fetch = originalFetch
    clearGitHubCache()
  }
})

test('profile and repository data are cached for repeated username lookups', async () => {
  const originalFetch = globalThis.fetch
  let requestCount = 0
  globalThis.fetch = async (input) => {
    requestCount += 1
    const url = String(input)
    if (url.endsWith('/users/sample')) {
      return jsonResponse({
        login: 'sample',
        name: 'Sample',
        avatar_url: 'https://example.test/avatar.png',
        bio: null,
        followers: 1,
        following: 2,
        public_repos: 0,
        created_at: '2020-01-01T00:00:00Z',
        html_url: 'https://github.com/sample',
      })
    }
    if (url.includes('/repos?')) return jsonResponse([])
    throw new Error(`Unexpected request: ${url}`)
  }

  try {
    clearGitHubCache()
    const first = await fetchGitHubAccount('@sample')
    const second = await fetchGitHubAccount('sample')

    assert.equal(requestCount, 2)
    assert.equal(first, second)
    assert.equal(first.profile.login, 'sample')
  } finally {
    globalThis.fetch = originalFetch
    clearGitHubCache()
  }
})

test('audit data decodes README and limits large repository structure to root contents', async () => {
  const originalFetch = globalThis.fetch
  const urls = []
  const readmeText = '# README\n\nUTF-8: café'
  const readmeBytes = new TextEncoder().encode(readmeText)
  const readmeBase64 = btoa(
    Array.from(readmeBytes, (byte) => String.fromCharCode(byte)).join(''),
  )
  globalThis.fetch = async (input) => {
    const url = String(input)
    urls.push(url)
    if (url.endsWith('/readme')) {
      return jsonResponse({
        content: readmeBase64,
        encoding: 'base64',
        size: readmeBytes.length,
      })
    }
    if (url.includes('/contents?')) {
      return jsonResponse([
        { path: 'README.md', type: 'file', size: 100 },
        { path: 'src', type: 'dir', size: 0 },
      ])
    }
    throw new Error(`Unexpected request: ${url}`)
  }

  try {
    clearGitHubCache()
    const data = await fetchGitHubRepositoryAuditData(
      makeRepository('large', { size: 300_000 }),
    )

    assert.equal(data.readme.text, readmeText)
    assert.equal(data.structure.coverage, 'root')
    assert.equal(data.structure.entries.length, 2)
    assert.ok(urls.some((url) => url.includes('/contents?ref=main')))
    assert.ok(!urls.some((url) => url.includes('/git/trees/')))
  } finally {
    globalThis.fetch = originalFetch
    clearGitHubCache()
  }
})

test('access-denied responses are distinct from rate-limit responses', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => jsonResponse(
    { message: 'Resource not accessible by unauthenticated users' },
    { status: 403 },
  )

  try {
    await assert.rejects(
      fetchGitHubRepositories('restricted'),
      (error) => error.code === 'ACCESS_DENIED',
    )
  } finally {
    globalThis.fetch = originalFetch
    clearGitHubCache()
  }
})
