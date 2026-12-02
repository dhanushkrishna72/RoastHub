import { useState } from 'react'
import './App.css'
import {
  fetchGitHubAccount,
  GitHubApiError,
} from './services/github'
import {
  formatRoastForSharing,
  generateRoast,
  ROAST_INTENSITIES,
} from './services/roastEngine'
import RepositoryAuditDashboard from './components/RepositoryAuditDashboard'
import RoastShareCard from './components/RoastShareCard'

function GithubMark({ className = '' }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="currentColor"
      viewBox="0 0 24 24"
    >
      <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.1c-3.1.68-3.75-1.32-3.75-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.73 1.16 1.73 1.16 1 .1.77 2.63 3.16 1.88.1-.72.4-1.22.7-1.5-2.47-.28-5.06-1.24-5.06-5.5 0-1.22.44-2.21 1.16-2.99-.12-.28-.5-1.42.11-2.95 0 0 .95-.3 3.05 1.14a10.6 10.6 0 0 1 5.55 0c2.1-1.43 3.04-1.14 3.04-1.14.61 1.53.23 2.67.11 2.95.72.78 1.16 1.77 1.16 2.99 0 4.27-2.6 5.21-5.08 5.49.4.35.76 1.02.76 2.06v3.07c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
    </svg>
  )
}

function Brand() {
  return (
    <a className="brand" href="#top" aria-label="RoastHub home">
      <GithubMark className="brand-icon" />
      <span>RoastHub</span>
    </a>
  )
}

function Header() {
  return (
    <header className="site-header">
      <div className="header-content">
        <Brand />
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#top">Home</a>
          <a href="#my-roast">My Roast</a>
          <a href="#repository-audit">Repository Audit</a>
          <a href="#github-makeover">GitHub Makeover</a>
          <a href="#share-results">Share Results</a>
        </nav>
        <a className="header-link" href="#analyze">Analyze a profile</a>
      </div>
    </header>
  )
}

function ProfileForm({
  username,
  onUsernameChange,
  onAnalyze,
  loading,
  roasting,
  error,
}) {
  const busy = loading || roasting

  function handleSubmit(event) {
    event.preventDefault()
    onAnalyze(username)
  }

  return (
    <form
      className="analyze-form"
      id="analyze"
      onSubmit={handleSubmit}
      aria-busy={busy}
    >
      <label htmlFor="github-username">GitHub username</label>
      <div className="input-row">
        <div className="username-input">
          <span className="at-sign" aria-hidden="true">@</span>
          <input
            autoComplete="username"
            aria-describedby="analyze-feedback"
            aria-invalid={Boolean(error)}
            disabled={busy}
            id="github-username"
            name="username"
            onChange={(event) => onUsernameChange(event.target.value)}
            placeholder="octocat"
            value={username}
          />
        </div>
        <button className="analyze-button" disabled={busy} type="submit">
          {loading ? 'Loading profile…' : roasting ? 'Roasting…' : 'Analyze profile'}
        </button>
      </div>
      <p
        className={`form-note${error ? ' form-note-error' : ''}`}
        id="analyze-feedback"
        aria-live={error ? 'assertive' : 'polite'}
        role={error ? 'alert' : 'status'}
      >
        {error || (loading
          ? `Fetching public profile${username.trim() ? ` for @${username.trim().replace(/^@/, '')}` : ''}…`
          : roasting
            ? 'Profile loaded. Preparing your data-backed roast…'
          : 'Only a public username is needed. No password required.')}
      </p>
    </form>
  )
}

function AnalysisStatus({ username, loading, roasting, result, roast }) {
  if (loading) {
    return (
      <div className="analysis-state" role="status">
        <strong>Fetching GitHub data</strong>
        <span>Loading the public profile and repositories for @{username.trim().replace(/^@/, '')}.</span>
      </div>
    )
  }

  if (roasting && result) {
    return (
      <div className="roasting-screen" role="status" aria-live="polite">
        <div className="roasting-profile">
          <img src={result.profile.avatar_url} alt="" />
          <div>
            <p className="section-label">ROASTING IN PROGRESS</p>
            <strong>{result.profile.name || result.profile.login}</strong>
            <span>@{result.profile.login}</span>
          </div>
        </div>
        <div className="roasting-progress" aria-hidden="true">
          <span />
        </div>
        <p>Checking the public data. Keeping the punchlines evidence-based.</p>
      </div>
    )
  }

  if (result) {
    const { profile, repositories } = result
    return (
      <div className="analysis-state analysis-state-success" role="status">
        <img src={profile.avatar_url} alt="" />
        <div>
          <strong>{profile.name || profile.login}</strong>
          <span>
            @{profile.login} · {repositories.length.toLocaleString()} repositories loaded
          </span>
          {roast?.profileRoast && (
            <p className="analysis-profile-roast" lang="kn">{roast.profileRoast}</p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="analysis-state">
      <strong>Profile analysis</strong>
      <span>Update the username and analyze again to load another profile.</span>
    </div>
  )
}

function RoastPreview() {
  return (
    <section className="report-preview" id="sample-report" aria-labelledby="sample-title">
      <div className="report-header">
        <div>
          <p className="section-label">SAMPLE REPORT</p>
          <h2 id="sample-title">A preview of your review</h2>
        </div>
        <span className="sample-badge">Example</span>
      </div>
      <article className="report-card">
        <div className="profile-summary">
          <div className="avatar-placeholder" aria-hidden="true">
            <GithubMark />
          </div>
          <div className="profile-name">
            <strong>octocat</strong>
            <span>GitHub profile</span>
          </div>
        </div>
        <div className="score-panel">
          <div className="score-copy">
            <span className="field-label">Overall profile score</span>
            <strong>Questionable</strong>
          </div>
          <div className="score" aria-label="3.2 out of 10">
            <span>3.2</span><small> / 10</small>
          </div>
          <div
            className="score-track"
            role="meter"
            aria-label="Sample profile score"
            aria-valuenow="3.2"
            aria-valuemin="0"
            aria-valuemax="10"
          >
            <span />
          </div>
        </div>
        <div className="roast-quote">
          <span className="quote-label">RECENT OBSERVATION</span>
          <p>
            Your contribution graph has more gaps than your last project&apos;s
            documentation.
          </p>
        </div>
      </article>
    </section>
  )
}

function formatDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function formatNumber(value) {
  return Number(value ?? 0).toLocaleString()
}

function RoastReport({
  roast,
  intensity,
  onIntensityChange,
  onRoastAgain,
  onCopy,
  onShare,
  actionNotice,
}) {
  return (
    <section className="roast-results" id="my-roast" aria-labelledby="roast-title">
      <div className="roast-results-header">
        <div>
          <p className="section-label">PERSONALIZED ROAST</p>
          <h2 id="roast-title">{roast.headline}</h2>
        </div>
        <fieldset className="intensity-picker">
          <legend>Roast intensity</legend>
          <div>
            {ROAST_INTENSITIES.map((level) => (
              <label
                className={intensity === level ? 'intensity-option is-selected' : 'intensity-option'}
                key={level}
              >
                <input
                  checked={intensity === level}
                  name="roast-intensity"
                  onChange={() => onIntensityChange(level)}
                  type="radio"
                  value={level}
                />
                {level.charAt(0) + level.slice(1).toLowerCase()}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <p className="entertainment-note">
        Scores are entertainment-only signals from public GitHub metadata, not measures of developer skill.
      </p>

      <section className="roast-scores" aria-label="Entertainment-only profile scores">
        {roast.scores.map((score) => (
          <article className="roast-score-card" key={score.id}>
            <div className="roast-score-heading">
              <h3>{score.label}</h3>
              <strong>{score.value === null ? 'N/A' : `${score.value.toFixed(1)}/10`}</strong>
            </div>
            {score.value !== null && (
              <div
                className="roast-score-meter"
                role="meter"
                aria-label={score.label}
                aria-valuenow={score.value}
                aria-valuemin="0"
                aria-valuemax="10"
              >
                <span style={{ width: `${score.value * 10}%` }} />
              </div>
            )}
            <p>{score.rule}</p>
            <small>{score.detail}</small>
          </article>
        ))}
      </section>

      <div className="roast-content-grid">
        <section className="roast-observations" aria-labelledby="observations-title">
          <h3 id="observations-title">
            Personalized observations <span>{roast.observations.length}</span>
          </h3>
          {roast.observations.length > 0 ? (
            <ol>
              {roast.observations.map((observation) => (
                <li key={observation.id}>
                  <strong>{observation.title}</strong>
                  <p>{observation.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="roast-empty">
              There is not enough public profile data to make observations yet.
            </p>
          )}
        </section>

        <section className="category-roasts" aria-labelledby="category-roasts-title">
          <h3 id="category-roasts-title">
            Category roasts <span>{roast.categoryRoasts.length}</span>
          </h3>
          {roast.categoryRoasts.length > 0 ? (
            <div className="category-roast-list">
              {roast.categoryRoasts.map((category) => (
                <article className="category-roast-card" key={category.id}>
                  <h4>{category.title}</h4>
                  <p>{category.text}</p>
                  <small>Based on: {category.evidence}</small>
                </article>
              ))}
            </div>
          ) : (
            <p className="roast-empty">
              No category roast met the evidence threshold for this profile.
            </p>
          )}
        </section>
      </div>

      <p className="roast-closing">{roast.closing}</p>

      <div className="roast-actions">
        <button className="secondary-button" onClick={onRoastAgain} type="button">
          Roast Again
        </button>
        <button className="secondary-button" onClick={onCopy} type="button">
          Copy Roast
        </button>
        <button className="secondary-button" onClick={onShare} type="button">
          Share Roast
        </button>
        {actionNotice && <span role="status">{actionNotice}</span>}
      </div>
    </section>
  )
}

function ProfileResults({
  profile,
  repositories,
  roast,
  intensity,
  onIntensityChange,
  onRoastAgain,
  onCopy,
  onShare,
  actionNotice,
}) {
  return (
    <section className="results-section" aria-labelledby="results-title">
      <div className="results-heading">
        <div>
          <p className="section-label">PUBLIC GITHUB DATA</p>
          <h2 id="results-title">
            Profile for <span>@{profile.login}</span>
          </h2>
        </div>
        <a
          className="profile-link"
          href={profile.html_url}
          target="_blank"
          rel="noreferrer"
        >
          View GitHub profile
        </a>
      </div>

      <RoastReport
        roast={roast}
        intensity={intensity}
        onIntensityChange={onIntensityChange}
        onRoastAgain={onRoastAgain}
        onCopy={onCopy}
        onShare={onShare}
        actionNotice={actionNotice}
      />
      <RoastShareCard profile={profile} roast={roast} />

      <article className="profile-details-card">
        <img className="profile-avatar" src={profile.avatar_url} alt="" />
        <div className="profile-details">
          <h3>{profile.name || profile.login}</h3>
          <a href={profile.html_url} target="_blank" rel="noreferrer">
            @{profile.login}
          </a>
          <p>{profile.bio || 'No public bio provided.'}</p>
        </div>
        <dl className="profile-stats">
          <div>
            <dt>Followers</dt>
            <dd>{formatNumber(profile.followers)}</dd>
          </div>
          <div>
            <dt>Following</dt>
            <dd>{formatNumber(profile.following)}</dd>
          </div>
          <div>
            <dt>Public repositories</dt>
            <dd>{formatNumber(profile.public_repos)}</dd>
          </div>
          <div>
            <dt>Joined GitHub</dt>
            <dd><time dateTime={profile.created_at}>{formatDate(profile.created_at)}</time></dd>
          </div>
        </dl>
      </article>

      <div className="repositories-heading">
        <h3>Repositories</h3>
        <span>
          Showing {repositories.length.toLocaleString()} of {formatNumber(profile.public_repos)}
        </span>
      </div>
      {repositories.length === 0 ? (
        <p className="empty-repositories">This profile has no public repositories.</p>
      ) : (
        <ul className="repository-list">
          {repositories.map((repository) => (
            <li className="repository-card" key={repository.name}>
              <div className="repository-title">
                <a
                  href={`https://github.com/${encodeURIComponent(profile.login)}/${encodeURIComponent(repository.name)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {repository.name}
                </a>
                <span className={repository.fork ? 'repository-type is-fork' : 'repository-type'}>
                  {repository.fork ? 'Fork' : 'Original'}
                </span>
              </div>
              <p className="repository-description">
                {repository.description || 'No description provided.'}
              </p>
              <dl className="repository-metadata">
                <div>
                  <dt>Language</dt>
                  <dd>{repository.language || 'Not specified'}</dd>
                </div>
                <div>
                  <dt>Stars</dt>
                  <dd>{formatNumber(repository.stargazers_count)}</dd>
                </div>
                <div>
                  <dt>Forks</dt>
                  <dd>{formatNumber(repository.forks_count)}</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>{formatNumber(repository.size)} KB</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd><time dateTime={repository.created_at}>{formatDate(repository.created_at)}</time></dd>
                </div>
                <div>
                  <dt>Updated</dt>
                  <dd><time dateTime={repository.updated_at}>{formatDate(repository.updated_at)}</time></dd>
                </div>
                <div>
                  <dt>Last push</dt>
                  <dd>
                    {repository.pushed_at
                      ? <time dateTime={repository.pushed_at}>{formatDate(repository.pushed_at)}</time>
                      : 'No pushes'}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
      <RepositoryAuditDashboard repositories={repositories} />
    </section>
  )
}

const reviewAreas = [
  {
    number: '01',
    title: 'Your repositories',
    description: 'A quick look at what you build and how you organize it.',
  },
  {
    number: '02',
    title: 'Your README files',
    description: 'We check whether your projects explain themselves.',
  },
  {
    number: '03',
    title: 'Your activity',
    description: 'Commit habits and public profile details get a fair review.',
  },
]

function HowItWorks() {
  return (
    <section className="how-section" id="how-it-works">
      <div className="section-heading">
        <div>
          <p className="section-label">WHAT GETS REVIEWED</p>
          <h2>A little insight, a little honesty.</h2>
        </div>
        <p className="section-intro">
          RoastHub turns your public GitHub profile into constructive
          observations, served with a sense of humor.
        </p>
      </div>
      <div className="review-grid">
        {reviewAreas.map((area) => (
          <article className="review-card" key={area.number}>
            <span className="review-number">{area.number}</span>
            <h3>{area.title}</h3>
            <p>{area.description}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

function App() {
  const [username, setUsername] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [roasting, setRoasting] = useState(false)
  const [error, setError] = useState('')
  const [hasSubmitted, setHasSubmitted] = useState(false)
  const [intensity, setIntensity] = useState('SAVAGE')
  const [roastVariant, setRoastVariant] = useState(0)
  const [actionNotice, setActionNotice] = useState('')

  async function analyzeProfile(value) {
    setHasSubmitted(true)
    setLoading(true)
    setRoasting(false)
    setError('')
    setResult(null)
    setActionNotice('')
    setRoastVariant(0)

    try {
      const account = await fetchGitHubAccount(value)
      setResult(account)
      setLoading(false)
      setRoasting(true)
      await new Promise((resolve) => window.setTimeout(resolve, 1250))
    } catch (requestError) {
      if (requestError instanceof GitHubApiError) {
        setError(requestError.message)
      } else if (requestError instanceof Error) {
        setError(`Unable to load GitHub data: ${requestError.message}`)
      } else {
        setError('An unexpected error occurred while loading GitHub data.')
      }
    } finally {
      setLoading(false)
      setRoasting(false)
    }
  }

  function updateUsername(value) {
    setUsername(value)
    setError('')
    setResult(null)
    setActionNotice('')
  }

  function handleIntensityChange(value) {
    setIntensity(value)
    setActionNotice('')
  }

  function handleRoastAgain() {
    setRoastVariant((currentVariant) => currentVariant + 1)
    setActionNotice('')
  }

  async function handleCopyRoast() {
    const roast = generateRoast(result, { intensity, variant: roastVariant })
    try {
      await navigator.clipboard.writeText(formatRoastForSharing(roast))
      setActionNotice('Roast copied to clipboard.')
    } catch (copyError) {
      setActionNotice(
        copyError instanceof Error
          ? `Could not copy the roast: ${copyError.message}`
          : 'Could not copy the roast. Select the report text and copy it manually.',
      )
    }
  }

  async function handleShareRoast() {
    const roast = generateRoast(result, { intensity, variant: roastVariant })
    const text = formatRoastForSharing(roast)

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: `RoastHub report for @${result.profile.login}`,
          text,
          url: result.profile.html_url,
        })
        setActionNotice('Roast shared.')
      } else {
        await navigator.clipboard.writeText(`${text}\n\n${result.profile.html_url}`)
        setActionNotice('Roast and profile link copied to clipboard.')
      }
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === 'AbortError') {
        setActionNotice('Sharing cancelled.')
        return
      }
      setActionNotice(
        shareError instanceof Error
          ? `Could not share the roast: ${shareError.message}`
          : 'Could not share the roast. Try copying it instead.',
      )
    }
  }

  const roast = result
    ? generateRoast(result, { intensity, variant: roastVariant })
    : null

  return (
    <div className="page-shell" id="top">
      <Header />
      <main>
        <section className="hero-section">
          <div className="hero-copy">
            <p className="section-label">A FRIENDLY GITHUB PROFILE REVIEW</p>
            <h1>Your GitHub deserves an honest review.</h1>
            <p className="hero-description">
              A fresh perspective on your repositories, README files, and
              activity—with enough humor to make the feedback memorable.
            </p>
            <ProfileForm
              username={username}
              onUsernameChange={updateUsername}
              onAnalyze={analyzeProfile}
              loading={loading}
              roasting={roasting}
              error={error}
            />
          </div>
          {hasSubmitted
            ? <AnalysisStatus
                username={username}
                loading={loading}
                roasting={roasting}
                result={result}
                roast={roast}
              />
            : <RoastPreview />}
        </section>
        {result && roast && !roasting && (
          <ProfileResults
            profile={result.profile}
            repositories={result.repositories}
            roast={roast}
            intensity={intensity}
            onIntensityChange={handleIntensityChange}
            onRoastAgain={handleRoastAgain}
            onCopy={handleCopyRoast}
            onShare={handleShareRoast}
            actionNotice={actionNotice}
          />
        )}
        <HowItWorks />
      </main>
      <footer className="site-footer">
        <Brand />
        <p>Thoughtful feedback on the code you share with the world.</p>
        <a href="#top">Back to top</a>
      </footer>
    </div>
  )
}

export default App
