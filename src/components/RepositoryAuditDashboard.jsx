import { useState } from 'react'
import {
  auditRepositories,
  createMakeoverSummary,
} from '../services/repositoryAuditor.js'
import { GitHubApiError } from '../services/github.js'

const REPOSITORY_FILTERS = [
  { id: 'all', label: 'All repositories' },
  { id: 'keep-improve', label: 'Needs improvement' },
  { id: 'showcase', label: 'Showcase' },
  { id: 'archive', label: 'Archive candidates' },
  { id: 'review-removal', label: 'Removal review' },
]

function formatNumber(value) {
  return Number.isFinite(value) ? value.toLocaleString() : 'Not available'
}

function formatDate(value) {
  if (typeof value !== 'string') return 'Not available'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Not available'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function PriorityBadge({ priority }) {
  return <span className={`audit-priority audit-priority-${priority.toLowerCase()}`}>{priority}</span>
}

function RecommendationDetails({ recommendation }) {
  return (
    <li className="audit-recommendation">
      <div className="audit-recommendation-heading">
        <strong>{recommendation.title}</strong>
        <PriorityBadge priority={recommendation.priority} />
      </div>
      <p><b>What:</b> {recommendation.gap}</p>
      <p><b>Why:</b> {recommendation.why}</p>
      <p><b>How:</b> {recommendation.fix}</p>
      <p><b>Evidence:</b> {recommendation.evidence.join(' ')}</p>
    </li>
  )
}

function RepositoryAuditCard({ report }) {
  const { repository, classification } = report
  const assessments = report.assessments

  return (
    <article className="audit-repository-card">
      <header className="audit-repository-heading">
        <div>
          <a href={repository.html_url} rel="noreferrer" target="_blank">
            {repository.name}
          </a>
          <p>
            {repository.language || 'Language not detected'}
            {' · '}
            {formatNumber(repository.stargazers_count)} stars
          </p>
        </div>
        <span className={`audit-classification audit-classification-${classification.id}`}>
          {classification.label}
        </span>
      </header>

      <div className="audit-health-row">
        <div>
          <strong>{report.healthScore === null ? 'N/A' : `${report.healthScore}/100`}</strong>
          <span>
            Health score
            {report.healthScore !== null && ` · ${report.coveragePercent}% evidence coverage`}
          </span>
        </div>
        {report.healthScore !== null && (
          <div
            className="audit-health-meter"
            role="meter"
            aria-label={`${repository.name} repository health`}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={report.healthScore}
          >
            <span style={{ width: `${report.healthScore}%` }} />
          </div>
        )}
      </div>

      <p className="audit-classification-reason">{classification.reason}</p>

      <div className="audit-card-recommendations">
        <h4>Top improvement suggestions</h4>
        {report.topSuggestions.length > 0 ? (
          <ol>
            {report.topSuggestions.map((recommendation) => (
              <li key={recommendation.id}>
                <strong>{recommendation.title}</strong>
                <PriorityBadge priority={recommendation.priority} />
                <p>{recommendation.gap}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p>No specific improvement was identified in the inspected evidence.</p>
        )}
      </div>

      <details className="audit-detail-disclosure">
        <summary>Open detailed repository report</summary>
        {report.error && (
          <p className="audit-inline-warning" role="status">{report.error}</p>
        )}
        <dl className="audit-metadata-grid">
          <div><dt>Created</dt><dd>{formatDate(repository.created_at)}</dd></div>
          <div><dt>Last updated</dt><dd>{formatDate(repository.updated_at)}</dd></div>
          <div><dt>Last push</dt><dd>{formatDate(repository.pushed_at)}</dd></div>
          <div><dt>README</dt><dd>{report.readme.state}</dd></div>
          <div>
            <dt>Inspected paths</dt>
            <dd>{report.structure.fileCount} files · {report.structure.coverage} coverage</dd>
          </div>
        </dl>

        <section className="audit-detail-section">
          <h5>Assessments</h5>
          <ul className="audit-assessment-list">
            {assessments.map((assessment) => (
              <li key={assessment.id}>
                <div>
                  <strong>{assessment.label}</strong>
                  <span>
                    {assessment.points === null
                      ? 'Not assessed'
                      : `${assessment.points}/${assessment.maxPoints}`}
                  </span>
                </div>
                <p>{assessment.detail}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="audit-detail-section">
          <h5>Classification evidence and next action</h5>
          <p>{classification.reason}</p>
          <ul>
            {classification.evidence.map((evidence) => <li key={evidence}>{evidence}</li>)}
          </ul>
          <p><b>Next:</b> {classification.nextAction}</p>
        </section>

        <section className="audit-detail-section">
          <h5>All recommendations</h5>
          {report.recommendations.length > 0 ? (
            <ol className="audit-recommendation-list">
              {report.recommendations.map((recommendation) => (
                <RecommendationDetails key={recommendation.id} recommendation={recommendation} />
              ))}
            </ol>
          ) : (
            <p>No recommendations were generated from the available evidence.</p>
          )}
        </section>

        <section className="audit-detail-section">
          <h5>Security review boundaries</h5>
          <p>{report.securityLimitations}</p>
          {report.securityRecommendations.length > 0 && (
            <ol className="audit-recommendation-list">
              {report.securityRecommendations.map((recommendation) => (
                <RecommendationDetails key={recommendation.id} recommendation={recommendation} />
              ))}
            </ol>
          )}
        </section>
      </details>
    </article>
  )
}

function MakeoverSummary({ reports, summary }) {
  const scoreLabel = summary.overallHealthScore === null
    ? 'N/A'
    : `${summary.overallHealthScore}/100`

  return (
    <section className="makeover-summary" id="github-makeover" aria-labelledby="makeover-title">
      <div className="makeover-heading">
        <div>
          <p className="makeover-eyebrow">GITHUB MAKEOVER</p>
          <h2 id="makeover-title">Your profile, with a plan.</h2>
        </div>
        <p>
          {summary.analyzedRepositories} of {summary.totalRepositories} repositories audited.
          Scores include an evidence coverage indicator where content was unavailable.
        </p>
      </div>

      <div className="makeover-metrics">
        <article className="makeover-health-card">
          <span>Overall profile health</span>
          <strong>{scoreLabel}</strong>
          <small>
            {summary.profileRatingLabel}. Mean score across {summary.scoredRepositoryCount} repositories
            with scored evidence; this rates public project presentation, not developer ability.
          </small>
        </article>
        <article><span>Repositories analysed</span><strong>{summary.analyzedRepositories}</strong></article>
        <article><span>Needs improvement</span><strong>{summary.needingImprovement}</strong></article>
        <article><span>Archive candidates</span><strong>{summary.archiveCandidates}</strong></article>
        <article><span>Removal review</span><strong>{summary.reviewForRemoval}</strong></article>
        <article><span>Showcase picks</span><strong>{summary.showcaseRepositories.length}</strong></article>
      </div>

      <div className="makeover-priority-grid">
        <section className="makeover-panel" aria-labelledby="priority-title">
          <h3 id="priority-title">Top five improvement priorities</h3>
          {summary.topPriorities.length > 0 ? (
            <ol>
              {summary.topPriorities.map((recommendation, index) => (
                <li key={`${recommendation.repositoryName}-${recommendation.id}`}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <strong>{recommendation.title}</strong>
                    <p>{recommendation.repositoryName}: {recommendation.gap}</p>
                  </div>
                  <PriorityBadge priority={recommendation.priority} />
                </li>
              ))}
            </ol>
          ) : (
            <p>No evidence-based improvement priorities are available yet.</p>
          )}
        </section>

        <section className="makeover-panel" aria-labelledby="showcase-title">
          <h3 id="showcase-title">Best repositories to showcase</h3>
          {summary.showcaseRepositories.length > 0 ? (
            <ul>
              {summary.showcaseRepositories.map((report) => (
                <li key={report.repository.full_name}>
                  <a href={report.repository.html_url} rel="noreferrer" target="_blank">
                    {report.repository.name}
                  </a>
                  <span>{report.healthScore}/100 · {report.repository.stargazers_count ?? 0} stars</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No repository met the showcase evidence threshold. Improve documentation and audit coverage, then review again.</p>
          )}
        </section>

        <section className="makeover-panel" aria-labelledby="improve-title">
          <h3 id="improve-title">Worth improving first</h3>
          {summary.repositoriesWorthImproving.length > 0 ? (
            <ul>
              {summary.repositoriesWorthImproving.map((report) => (
                <li key={report.repository.full_name || report.repository.name}>
                  <div>
                    <a href={report.repository.html_url} rel="noreferrer" target="_blank">
                      {report.repository.name}
                    </a>
                    <p>
                      {report.healthScore === null
                        ? 'Score unavailable'
                        : `Health ${report.healthScore}/100`}
                      {report.topSuggestions.length > 0 &&
                        ` · Start with: ${report.topSuggestions[0].title}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p>No repositories are currently classified as needing improvement.</p>
          )}
        </section>

        <section className="makeover-panel" aria-labelledby="lifecycle-title">
          <h3 id="lifecycle-title">Manual archive / removal review</h3>
          {summary.lifecycleReviewRepositories.length > 0 ? (
            <>
              <ul>
                {summary.lifecycleReviewRepositories.map((report) => (
                  <li key={report.repository.full_name || report.repository.name}>
                    <div>
                      <a href={report.repository.html_url} rel="noreferrer" target="_blank">
                        {report.repository.name}
                      </a>
                      <p>
                        {report.classification.label}: {report.classification.reason}
                      </p>
                      <p>{report.classification.evidence.join(' ')}</p>
                      <p><b>Before acting:</b> {report.classification.nextAction}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="makeover-review-note">
                These are review prompts, not delete commands. Confirm nobody relies on a repository and
                keep a backup before making any change. Low stars or inactivity alone are not reasons to delete.
              </p>
            </>
          ) : (
            <p>
              No repository has enough evidence for an archive or removal review. Low stars or inactivity
              alone are not reasons to delete a repository.
            </p>
          )}
        </section>
      </div>

      <p className="makeover-disclaimer">
        These signals assess visible public metadata and repository presentation, not developer ability.
        Archive and removal labels are review suggestions only; nothing is changed automatically.
        {reports.some((report) => report.auditStatus !== 'complete') &&
          ' Some repositories have partial or unavailable evidence.'}
      </p>
    </section>
  )
}

function RepositoryAuditDashboard({ repositories }) {
  const [auditResult, setAuditResult] = useState(null)
  const [filter, setFilter] = useState('all')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ completed: 0, total: repositories.length })
  const [error, setError] = useState('')

  async function handleAudit(force = false) {
    setRunning(true)
    setError('')
    setProgress({ completed: 0, total: repositories.length })
    try {
      const result = await auditRepositories(repositories, {
        force,
        onProgress: (nextProgress) => setProgress(nextProgress),
      })
      setAuditResult(result)
    } catch (auditError) {
      setError(
        auditError instanceof GitHubApiError || auditError instanceof Error
          ? auditError.message
          : 'The repository audit could not be completed.',
      )
    } finally {
      setRunning(false)
    }
  }

  const reports = auditResult?.reports ?? []
  const summary = auditResult?.summary ?? createMakeoverSummary([])
  const filteredReports = filter === 'all'
    ? reports
    : reports.filter((report) => report.classification.id === filter)

  return (
    <section className="repository-audit-section" id="repository-audit" aria-labelledby="audit-title">
      <div className="audit-section-heading">
        <div>
          <p className="section-label">REPOSITORY AUDIT</p>
          <h2 id="audit-title">A practical review of every public repository.</h2>
          <p>
            Uses repository metadata, README contents, and file paths. Source files are not downloaded.
            Deep API calls start only when you run the audit.
          </p>
        </div>
        <button
          className="analyze-button audit-run-button"
          disabled={running || repositories.length === 0}
          onClick={() => handleAudit(Boolean(auditResult))}
          type="button"
        >
          {running
            ? `Auditing ${progress.completed}/${progress.total}…`
            : auditResult
              ? auditResult.rateLimit
                ? 'Retry incomplete audits'
                : 'Refresh repository audit'
              : `Audit ${repositories.length} repositories`}
        </button>
      </div>

      {running && (
        <div className="audit-progress" role="status" aria-live="polite">
          <span>Inspecting public README and file-tree evidence.</span>
          <progress max={progress.total || 1} value={progress.completed} />
        </div>
      )}
      {error && <p className="audit-error" role="alert">{error}</p>}
      {auditResult?.rateLimit && (
        <div className="audit-rate-limit" role="status">
          <strong>GitHub rate limit reached.</strong>
          <span>{auditResult.rateLimit.message}</span>
          {auditResult.rateLimit.retryAt && (
            <span>
              Retry after {new Intl.DateTimeFormat(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(auditResult.rateLimit.retryAt)}.
            </span>
          )}
          <span>Completed results are retained; remaining repositories are marked incomplete.</span>
        </div>
      )}

      {!auditResult && !running && (
        <p className="audit-empty">
          Run the audit to review README quality, project layout, tests, workflows, licenses, and maintenance signals.
        </p>
      )}

      {auditResult && (
        <>
          <MakeoverSummary reports={reports} summary={summary} />
          <div className="audit-filters" role="group" aria-label="Filter repository reports">
            {REPOSITORY_FILTERS.map((item) => (
              <button
                aria-pressed={filter === item.id}
                className={filter === item.id ? 'is-selected' : ''}
                key={item.id}
                onClick={() => setFilter(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
          {filteredReports.length > 0 ? (
            <div className="audit-repository-grid">
              {filteredReports.map((report) => (
                <RepositoryAuditCard
                  key={report.repository.full_name || report.repository.name}
                  report={report}
                />
              ))}
            </div>
          ) : (
            <p className="audit-empty">No repositories match this filter.</p>
          )}
        </>
      )}
    </section>
  )
}

export default RepositoryAuditDashboard
