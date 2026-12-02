import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analyzeRepository,
  auditRepositories,
  createMakeoverSummary,
} from '../src/services/repositoryAuditor.js'

const now = new Date('2025-01-01T00:00:00Z')
const README = [
  '# Sample project',
  '',
  'A well documented sample project for developers.',
  '',
  '## Installation',
  'Run npm install to install the dependencies.',
  '',
  '## Usage',
  'Run npm start to use the project.',
  '',
  '![Screenshot](https://example.test/screenshot.png)',
].join('\n')

function makeRepository(name, overrides = {}) {
  return {
    id: name,
    name,
    full_name: `sample-owner/${name}`,
    owner: { login: 'sample-owner' },
    description: 'A sample project description.',
    language: 'JavaScript',
    stargazers_count: 2,
    forks_count: 0,
    created_at: '2021-01-01T00:00:00Z',
    updated_at: '2024-12-01T00:00:00Z',
    pushed_at: '2024-12-01T00:00:00Z',
    size: 120,
    fork: false,
    html_url: `https://github.com/sample-owner/${name}`,
    default_branch: 'main',
    license: { name: 'MIT License', spdx_id: 'MIT' },
    topics: ['sample'],
    homepage: 'https://example.test',
    ...overrides,
  }
}

function makeTree({ includeDependabot = false } = {}) {
  const tree = [
    { path: 'README.md', type: 'blob', size: README.length },
    { path: 'LICENSE', type: 'blob', size: 40 },
    { path: 'package.json', type: 'blob', size: 200 },
    { path: 'src', type: 'tree' },
    { path: 'src/index.js', type: 'blob', size: 100 },
    { path: 'tests', type: 'tree' },
    { path: 'tests/app.test.js', type: 'blob', size: 100 },
    { path: '.github', type: 'tree' },
    { path: '.github/workflows', type: 'tree' },
    { path: '.github/workflows/ci.yml', type: 'blob', size: 100 },
  ]
  if (includeDependabot) {
    tree.push({ path: '.github/dependabot.yml', type: 'blob', size: 100 })
  }
  return tree
}

function makeAuditData(overrides = {}) {
  return {
    readme: {
      state: 'available',
      text: README,
      size: README.length,
      truncated: false,
    },
    structure: {
      state: 'available',
      entries: makeTree(),
      coverage: 'recursive',
      truncated: false,
    },
    ...overrides,
  }
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
  })
}

function installGitHubFetch({ readme = README, tree = makeTree(), failReadme = false } = {}) {
  const originalFetch = globalThis.fetch
  const calls = []

  globalThis.fetch = async (input) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith('/readme')) {
      if (failReadme) {
        return jsonResponse({ message: 'API rate limit exceeded' }, 403, {
          'X-RateLimit-Reset': '1735689900',
        })
      }
      const content = btoa(readme)
      return jsonResponse({
        content,
        encoding: 'base64',
        size: readme.length,
      })
    }

    if (url.includes('/git/trees/')) {
      return jsonResponse({ tree, truncated: false })
    }

    throw new Error(`Unexpected GitHub request: ${url}`)
  }

  return {
    calls,
    restore() {
      globalThis.fetch = originalFetch
    },
  }
}

test('repository audit scores only visible evidence and returns actionable recommendations', () => {
  const report = analyzeRepository(makeRepository('documented'), makeAuditData(), now)

  assert.equal(report.auditStatus, 'complete')
  assert.ok(report.healthScore >= 90)
  assert.equal(report.coveragePercent, 100)
  assert.equal(report.documentationAssessment.status, 'good')
  assert.equal(report.testingAssessment.status, 'good')
  assert.ok(report.securityRecommendations.some(
    ({ id }) => id === 'review-dependency-alerts',
  ))
  assert.ok(report.recommendations.every((recommendation) =>
    recommendation.gap &&
    recommendation.why &&
    recommendation.fix &&
    recommendation.priority &&
    recommendation.evidence.length > 0,
  ))
  assert.match(report.securityLimitations, /did not scan source code/)
})

test('inaccessible README and partial trees do not become missing-file claims', () => {
  const report = analyzeRepository(
    makeRepository('partial'),
    {
      readme: {
        state: 'not-found',
        reason: 'GitHub returned 404 for README.',
      },
      structure: {
        state: 'unavailable',
        entries: [],
        coverage: 'unknown',
        reason: 'Rate limit reached.',
      },
    },
    now,
  )

  assert.equal(report.documentationAssessment.status, 'unknown')
  assert.equal(report.readme.state, 'not-found')
  assert.ok(!report.recommendations.some(({ id }) => id === 'add-readme'))
  assert.equal(report.auditStatus, 'partial')
})

test('archive candidates require stale activity and low stars plus no forks', async () => {
  const archivedBySignals = makeRepository('old-low-interest', {
    pushed_at: '2021-01-01T00:00:00Z',
    stargazers_count: 1,
    forks_count: 0,
  })
  const oldButUsed = makeRepository('old-but-used', {
    pushed_at: '2021-01-01T00:00:00Z',
    stargazers_count: 30,
    forks_count: 5,
  })
  const fetchMock = installGitHubFetch()

  try {
    const result = await auditRepositories([archivedBySignals, oldButUsed], {
      concurrency: 1,
      force: true,
      now,
    })

    assert.equal(result.reports[0].classification.id, 'archive')
    assert.equal(result.reports[1].classification.id, 'showcase')
    assert.ok(result.reports[0].classification.evidence.some((item) => /stars/.test(item)))
    assert.equal(result.summary.archiveCandidates, 1)
    assert.equal(result.summary.showcaseRepositories.length, 1)
  } finally {
    fetchMock.restore()
  }
})

test('empty repository classification is a manual review only', async () => {
  const emptyRepository = makeRepository('empty-placeholder', {
    description: null,
    size: 0,
    default_branch: null,
    license: null,
    topics: [],
    homepage: null,
    pushed_at: null,
  })
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => {
    if (String(input).endsWith('/readme')) {
      return jsonResponse({ message: 'Not Found' }, 404)
    }
    throw new Error(`Unexpected GitHub request: ${input}`)
  }

  try {
    const result = await auditRepositories([emptyRepository], {
      force: true,
      now,
    })
    const report = result.reports[0]

    assert.equal(report.classification.id, 'review-removal')
    assert.ok(report.classification.nextAction.includes('manually'))
    assert.ok(report.recommendations.some(
      ({ id }) => id === 'review-empty-repository',
    ))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('rate limits stop the remaining audit queue and are reported', async () => {
  const firstRepository = makeRepository('rate-limited-one')
  const secondRepository = makeRepository('rate-limited-two')
  const fetchMock = installGitHubFetch({ failReadme: true })

  try {
    const result = await auditRepositories(
      [firstRepository, secondRepository],
      { concurrency: 1, force: true, now },
    )

    assert.equal(result.rateLimit?.retryAt, 1735689900 * 1000)
    assert.equal(result.reports[0].auditStatus, 'rate-limited')
    assert.equal(result.reports[1].auditStatus, 'rate-limited')
    assert.equal(fetchMock.calls.length, 2)
    assert.equal(createMakeoverSummary(result.reports).analyzedRepositories, 0)
  } finally {
    fetchMock.restore()
  }
})

test('makeover summary rates presentation and names the repositories to improve or review', () => {
  const summary = createMakeoverSummary([
    {
      auditStatus: 'complete',
      healthScore: 82,
      recommendations: [],
      repository: { name: 'showcase', full_name: 'owner/showcase' },
      classification: { id: 'showcase' },
    },
    {
      auditStatus: 'complete',
      healthScore: 38,
      recommendations: [],
      repository: { name: 'needs-work', full_name: 'owner/needs-work' },
      classification: { id: 'keep-improve' },
      topSuggestions: [{ title: 'Add installation instructions' }],
    },
    {
      auditStatus: 'complete',
      healthScore: 0,
      recommendations: [],
      repository: { name: 'empty-project', full_name: 'owner/empty-project' },
      classification: { id: 'review-removal' },
    },
  ])

  assert.equal(summary.overallHealthScore, 40)
  assert.equal(summary.profileRatingLabel, 'Needs focused cleanup')
  assert.deepEqual(
    summary.repositoriesWorthImproving.map(({ repository }) => repository.name),
    ['needs-work'],
  )
  assert.deepEqual(
    summary.lifecycleReviewRepositories.map(({ repository }) => repository.name),
    ['empty-project'],
  )
})
