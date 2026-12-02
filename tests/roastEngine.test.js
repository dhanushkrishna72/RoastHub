import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analyzeGitHubData,
  formatRoastForSharing,
  generateRoast,
} from '../src/services/roastEngine.js'

const now = new Date('2025-01-01T00:00:00Z')

const account = {
  profile: {
    login: 'sample-dev',
    name: 'Sample Developer',
    bio: 'Building tools for the web',
    public_repos: 30,
  },
  repositories: [
    {
      name: 'ultimate-engine-v2',
      description: null,
      language: 'JavaScript',
      stargazers_count: 0,
      forks_count: 0,
      pushed_at: '2022-01-02T00:00:00Z',
      fork: false,
    },
    {
      name: 'todo-temp',
      description: '',
      language: 'JavaScript',
      stargazers_count: 2,
      forks_count: 0,
      pushed_at: '2024-12-15T00:00:00Z',
      fork: false,
    },
    {
      name: 'framework-platform',
      description: 'A project description',
      language: 'TypeScript',
      stargazers_count: 4,
      forks_count: 1,
      pushed_at: '2024-11-15T00:00:00Z',
      fork: false,
    },
    {
      name: 'docs-v3',
      description: 'Documentation experiments',
      language: 'C',
      stargazers_count: 1,
      forks_count: 0,
      pushed_at: '2023-01-01T00:00:00Z',
      fork: true,
    },
    {
      name: 'quiet-project',
      description: 'A small project',
      language: 'Rust',
      stargazers_count: 0,
      forks_count: 0,
      pushed_at: '2024-04-01T00:00:00Z',
      fork: false,
    },
    {
      name: 'active-app',
      description: 'An active project',
      language: 'JavaScript',
      stargazers_count: 10,
      forks_count: 2,
      pushed_at: '2024-10-10T00:00:00Z',
      fork: false,
    },
  ],
}

test('scores and roasts use observed profile and repository data', () => {
  const analysis = analyzeGitHubData(account.profile, account.repositories, now)
  const report = generateRoast(account, { now })
  const scores = Object.fromEntries(
    report.scores.map((score) => [score.id, score.value]),
  )

  assert.equal(analysis.totalStars, 17)
  assert.equal(analysis.missingDescriptionRepos.length, 2)
  assert.equal(analysis.staleRepos.length, 2)
  assert.equal(analysis.veryQuietRepos.length, 3)
  assert.equal(analysis.draftNameRepos.length, 3)
  assert.equal(analysis.forkedRepoCount, 1)
  assert.equal(analysis.originalRepoCount, 5)
  assert.equal(scores['repository-chaos'], 3.9)
  assert.equal(scores['documentation-discipline'], 6.7)
  assert.equal(scores.consistency, 5)
  assert.equal(scores['star-power'], 2.5)
  assert.equal(scores['language-addiction'], 5)
  assert.equal(report.observations.length, 5)
  assert.ok(report.profileRoast)
  assert.ok(!/[a-z]/i.test(report.profileRoast))
  assert.ok(report.scores.every((score) => !('punchline' in score)))
  assert.ok(report.observations.some(({ id }) => id === 'profile-bio'))
  assert.ok(report.headline.includes('@sample-dev'))
  assert.equal(report.categoryRoasts.length, 3)
  assert.ok(report.categoryRoasts.some(({ id }) => id === 'low-stars'))
  assert.ok(report.categoryRoasts.some(({ id }) => id === 'repository-addiction'))
})

test('abandoned-project and empty-description categories require concrete evidence', () => {
  const report = generateRoast({
    profile: { login: 'quiet-maintainer', public_repos: 1 },
    repositories: [{
      name: 'archived-tool',
      description: null,
      language: 'Go',
      stargazers_count: 7,
      forks_count: 2,
      pushed_at: '2022-01-01T00:00:00Z',
      fork: false,
    }],
  }, { now })

  assert.ok(report.categoryRoasts.some(({ id }) => id === 'abandoned-projects'))
  assert.ok(report.categoryRoasts.some(({ id }) => id === 'empty-descriptions'))
  assert.equal(report.categoryRoasts.length, 2)
})

test('intensity and roast-again variants change wording without changing evidence', () => {
  const mild = generateRoast(account, { intensity: 'MILD', now })
  const brutal = generateRoast(account, { intensity: 'BRUTAL', now })
  const nextVariant = generateRoast(account, { intensity: 'BRUTAL', variant: 1, now })

  assert.notEqual(mild.headline, brutal.headline)
  assert.notEqual(brutal.headline, nextVariant.headline)
  assert.notEqual(mild.profileRoast, brutal.profileRoast)
  assert.notEqual(brutal.profileRoast, nextVariant.profileRoast)
  assert.deepEqual(brutal, generateRoast(account, { intensity: 'BRUTAL', now }))
  assert.deepEqual(mild.evidence, brutal.evidence)
  assert.equal(brutal.intensity, 'BRUTAL')
})

test('incomplete profiles return only supported observations and mark scores unavailable', () => {
  const sparseAccount = {
    profile: { login: 'quiet-user', public_repos: 0, bio: null },
    repositories: [],
  }
  const report = generateRoast(sparseAccount, { now })

  assert.equal(report.observations.length, 2)
  assert.ok(report.observations.some(({ id }) => id === 'profile-bio'))
  assert.equal(report.categoryRoasts.length, 0)
  assert.ok(report.profileRoast)
  assert.ok(report.scores.every(({ value }) => value === null))
  assert.ok(!formatRoastForSharing(report).includes('0 stars'))
  assert.match(report.closing, /zero public repositories/)
})

test('sharing output includes the data-backed report and entertainment disclaimer', () => {
  const report = generateRoast(account, { now })
  const shared = formatRoastForSharing(report)

  assert.match(shared, /RoastHub report for @sample-dev/)
  assert.match(shared, /Entertainment only/)
  assert.match(shared, /Repository Chaos:/)
  assert.ok(!/[\u0C80-\u0CFF]/u.test(shared))
})
