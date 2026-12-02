import {
  fetchGitHubRepositoryAuditData,
  GitHubApiError,
} from './github.js'

const REPOSITORY_AUDIT_CACHE_TTL_MS = 15 * 60 * 1000
const PRIORITY_WEIGHT = { High: 0, Medium: 1, Low: 2 }
const auditCache = new Map()

const ASSESSMENT_WEIGHTS = {
  documentation: 25,
  structure: 15,
  testing: 15,
  ci: 10,
  maintenance: 15,
  license: 10,
  presentation: 10,
}

function isValidDate(value) {
  if (typeof value !== 'string') return null
  const date = Date.parse(value)
  return Number.isNaN(date) ? null : date
}

function daysSince(value, now) {
  const timestamp = isValidDate(value)
  if (timestamp === null) return null
  return Math.max(0, Math.floor((now.getTime() - timestamp) / 86_400_000))
}

function getEntries(structure) {
  return Array.isArray(structure?.entries) ? structure.entries : []
}

function hasFile(entries, pattern) {
  return entries.some(
    (entry) => entry.type === 'blob' && pattern.test(entry.path),
  )
}

function hasDirectory(entries, name) {
  const target = name.toLowerCase()
  return entries.some((entry) => {
    const firstSegment = entry.path?.split('/')[0]?.toLowerCase()
    return entry.type === 'tree' && firstSegment === target
  })
}

function makeAssessment(id, label, points, maxPoints, detail) {
  if (points === null) {
    return { id, label, points: null, maxPoints, status: 'unknown', detail }
  }

  return {
    id,
    label,
    points,
    maxPoints,
    status: points / maxPoints >= 0.65 ? 'good' : 'needs-work',
    detail,
  }
}

function makeRecommendation(id, title, gap, why, fix, priority, evidence) {
  return {
    id,
    title,
    gap,
    why,
    fix,
    priority,
    evidence: Array.isArray(evidence) ? evidence : [evidence],
  }
}

function readmeSignals(readme, entries, structure) {
  const readmePathExists = hasFile(entries, /(^|\/)readme(?:\.[^/]+)?$/i)
  const state = readme?.state ?? 'unavailable'
  const contentAvailable = state === 'available' && typeof readme.text === 'string'
  const treeKnown = structure?.state === 'available' || structure?.state === 'empty'
  const missing = state === 'not-found' && treeKnown && !readmePathExists
  const inaccessible = state === 'not-found' && (readmePathExists || !treeKnown)
  const text = contentAvailable ? readme.text : ''
  const headings = [...text.matchAll(/^#{1,6}\s+.+$/gm)].length
  const hasInstallInstructions =
    /\b(install(?:ation)?|getting started|setup|usage|quick start)\b/i.test(text)
  const hasVisualDemo =
    /!\[[^\]]*\]\([^)]+\)|\b(demo gif|screenshot|live demo|demo link)\b/i.test(text)

  return {
    contentAvailable,
    missing,
    inaccessible,
    text,
    headings,
    hasInstallInstructions,
    hasVisualDemo,
    length: text.trim().length,
    truncated: readme?.truncated === true,
    readmePathExists,
  }
}

function createDocumentationAssessment(signals) {
  if (!signals.contentAvailable && !signals.missing) {
    return makeAssessment(
      'documentation',
      'Documentation',
      null,
      ASSESSMENT_WEIGHTS.documentation,
      signals.inaccessible
        ? 'A README path exists, but its content was not accessible through the README endpoint.'
        : 'README content was unavailable; documentation quality is not scored as missing.',
    )
  }

  if (signals.missing) {
    return makeAssessment(
      'documentation',
      'Documentation',
      0,
      ASSESSMENT_WEIGHTS.documentation,
      'No README was found in the accessible repository file tree.',
    )
  }

  let points = 8
  if (signals.length >= 800) points += 5
  else if (signals.length >= 200) points += 3
  if (signals.headings >= 3) points += 5
  else if (signals.headings > 0) points += 3
  if (signals.hasInstallInstructions) points += 4
  if (signals.hasVisualDemo) points += 3

  const qualities = [
    signals.length >= 200 ? 'substantial content' : 'short content',
    signals.headings > 0 ? `${signals.headings} headings` : 'no Markdown headings',
    signals.hasInstallInstructions ? 'setup/usage instructions found' : 'no setup instructions found',
    signals.hasVisualDemo ? 'visual/demo reference found' : 'no visual/demo reference found',
  ]

  return makeAssessment(
    'documentation',
    'Documentation',
    points,
    ASSESSMENT_WEIGHTS.documentation,
    `${qualities.join('; ')}${signals.truncated ? '; README text was capped for analysis' : ''}.`,
  )
}

function createStructureAssessment(structure, entries) {
  if (structure?.state !== 'available' && structure?.state !== 'empty') {
    return makeAssessment(
      'structure',
      'Project structure',
      null,
      ASSESSMENT_WEIGHTS.structure,
      structure?.reason || 'Repository file structure was unavailable.',
    )
  }

  if (structure.state === 'empty') {
    return makeAssessment(
      'structure',
      'Project structure',
      0,
      ASSESSMENT_WEIGHTS.structure,
      'GitHub reports an empty repository tree.',
    )
  }

  const sourceDirectories = ['src', 'app', 'lib', 'packages']
    .filter((name) => hasDirectory(entries, name))
  const hasTestsDirectory = ['test', 'tests', '__tests__']
    .some((name) => hasDirectory(entries, name))
  const hasDocsDirectory = hasDirectory(entries, 'docs')
  const rootFileCount = entries.filter(
    (entry) => entry.type === 'blob' && !entry.path.includes('/'),
  ).length
  const rootDirectoryCount = entries.filter(
    (entry) => entry.type === 'tree' && !entry.path.includes('/'),
  ).length
  const points =
    (sourceDirectories.length > 0 ? 6 : 0) +
    (hasTestsDirectory ? 3 : 0) +
    (hasDocsDirectory ? 2 : 0) +
    (rootFileCount <= 15 ? 2 : 0) +
    (rootDirectoryCount >= 2 ? 2 : 0)
  const coverageNote = structure.coverage === 'root' || structure.truncated
    ? ' Only top-level or truncated file paths were available.'
    : ''

  return makeAssessment(
    'structure',
    'Project structure',
    points,
    ASSESSMENT_WEIGHTS.structure,
    `${sourceDirectories.length
      ? `Source directories: ${sourceDirectories.join(', ')}`
      : 'No conventional src/app/lib/packages directory was detected'}; ${rootFileCount} root files and ${rootDirectoryCount} root directories.${coverageNote}`,
  )
}

function createTestingAssessment(structure, entries) {
  if (structure?.state === 'empty') {
    return makeAssessment(
      'testing',
      'Testing',
      0,
      ASSESSMENT_WEIGHTS.testing,
      'The repository tree is empty, so no tests are present.',
    )
  }

  if (structure?.state !== 'available') {
    return makeAssessment(
      'testing',
      'Testing',
      null,
      ASSESSMENT_WEIGHTS.testing,
      'File paths were unavailable, so test presence could not be checked.',
    )
  }

  const testPath = /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.[^/]+$/i
  const testsFound = entries.some((entry) => testPath.test(entry.path))
  if (!testsFound && (structure.coverage === 'root' || structure.truncated)) {
    return makeAssessment(
      'testing',
      'Testing',
      null,
      ASSESSMENT_WEIGHTS.testing,
      'No test path appeared in the available file listing, but nested paths could not be fully checked.',
    )
  }

  return makeAssessment(
    'testing',
    'Testing',
    testsFound ? ASSESSMENT_WEIGHTS.testing : 0,
    ASSESSMENT_WEIGHTS.testing,
    testsFound
      ? `Test-related path found: ${entries.find((entry) => testPath.test(entry.path)).path}.`
      : 'No test files or conventional test directory were found in the inspected paths.',
  )
}

function createCiAssessment(structure, entries) {
  if (structure?.state === 'empty') {
    return makeAssessment(
      'ci',
      'CI/CD',
      0,
      ASSESSMENT_WEIGHTS.ci,
      'The repository tree is empty, so no GitHub Actions workflow is present.',
    )
  }

  if (structure?.state !== 'available') {
    return makeAssessment(
      'ci',
      'CI/CD',
      null,
      ASSESSMENT_WEIGHTS.ci,
      'File paths were unavailable, so GitHub Actions workflows could not be checked.',
    )
  }

  const workflow = entries.find((entry) =>
    /^\.github\/workflows\/.+\.(ya?ml)$/i.test(entry.path),
  )
  if (!workflow && (structure.coverage === 'root' || structure.truncated)) {
    return makeAssessment(
      'ci',
      'CI/CD',
      null,
      ASSESSMENT_WEIGHTS.ci,
      'Workflow paths were not present in the limited file listing.',
    )
  }

  return makeAssessment(
    'ci',
    'CI/CD',
    workflow ? ASSESSMENT_WEIGHTS.ci : 0,
    ASSESSMENT_WEIGHTS.ci,
    workflow
      ? `GitHub Actions workflow found at ${workflow.path}.`
      : 'No GitHub Actions workflow file was found in the inspected paths.',
  )
}

function createMaintenanceAssessment(repository, now) {
  const ageInDays = daysSince(repository.pushed_at, now)
  if (ageInDays === null) {
    return makeAssessment(
      'maintenance',
      'Maintenance',
      null,
      ASSESSMENT_WEIGHTS.maintenance,
      'No valid last-push date was available; maintenance is not inferred from last update alone.',
    )
  }

  const points = ageInDays <= 90 ? 15 : ageInDays <= 365 ? 10 : ageInDays <= 730 ? 5 : 0
  const detail = ageInDays <= 90
    ? `Last push was ${ageInDays} days ago.`
    : `Last push was ${ageInDays} days ago. This is a timing signal, not proof the project is abandoned.`

  return makeAssessment(
    'maintenance',
    'Maintenance',
    points,
    ASSESSMENT_WEIGHTS.maintenance,
    detail,
  )
}

function createLicenseAssessment(repository, structure, entries) {
  if (repository.license) {
    return makeAssessment(
      'license',
      'License',
      ASSESSMENT_WEIGHTS.license,
      ASSESSMENT_WEIGHTS.license,
      `GitHub identifies the repository license as ${repository.license.name || repository.license.spdx_id || 'a license'}.`,
    )
  }

  if (!Object.hasOwn(repository, 'license') && structure?.state !== 'available') {
    return makeAssessment(
      'license',
      'License',
      null,
      ASSESSMENT_WEIGHTS.license,
      'License metadata and file paths were unavailable.',
    )
  }

  const licenseFile = hasFile(entries, /(^|\/)(license|licence)(\.[^/]+)?$/i)
  if (structure?.state !== 'available' && !Object.hasOwn(repository, 'license')) {
    return makeAssessment(
      'license',
      'License',
      null,
      ASSESSMENT_WEIGHTS.license,
      'License information could not be checked.',
    )
  }

  return makeAssessment(
    'license',
    'License',
    licenseFile ? ASSESSMENT_WEIGHTS.license : 0,
    ASSESSMENT_WEIGHTS.license,
    licenseFile
      ? 'A license file appears in the inspected repository paths.'
      : 'GitHub returned no detected license and no LICENSE file was found.',
  )
}

function createPresentationAssessment(repository, signals) {
  const descriptionKnown = Object.hasOwn(repository, 'description')
  const topicsKnown = Array.isArray(repository.topics)
  const homepageKnown = Object.hasOwn(repository, 'homepage')
  if (!descriptionKnown && !topicsKnown && !homepageKnown) {
    return makeAssessment(
      'presentation',
      'Portfolio presentation',
      null,
      ASSESSMENT_WEIGHTS.presentation,
      'Repository description, topics, and homepage metadata were unavailable.',
    )
  }

  const points =
    (descriptionKnown && repository.description?.trim() ? 5 : 0) +
    (topicsKnown && repository.topics.length > 0 ? 3 : 0) +
    (homepageKnown && repository.homepage ? 2 : 0)
  const details = []
  if (descriptionKnown) {
    details.push(repository.description?.trim()
      ? 'description present'
      : 'description missing')
  }
  if (topicsKnown) {
    details.push(repository.topics.length > 0
      ? `${repository.topics.length} topic tags`
      : 'no topic tags')
  }
  if (homepageKnown) {
    details.push(repository.homepage ? 'homepage link present' : 'no homepage link')
  }

  return makeAssessment(
    'presentation',
    'Portfolio presentation',
    points,
    ASSESSMENT_WEIGHTS.presentation,
    `${details.join('; ')}${signals.hasVisualDemo ? '; README includes a visual/demo reference' : ''}.`,
  )
}

function createRecommendations(repository, structure, signals, now) {
  const recommendations = []
  const entries = getEntries(structure)
  const structureAvailable = structure?.state === 'available'
  const structureComplete = structureAvailable &&
    structure.coverage === 'recursive' &&
    !structure.truncated

  if (signals.missing) {
    recommendations.push(makeRecommendation(
      'add-readme',
      'Add a professional README',
      'No README was found in the accessible file tree.',
      'Visitors need to understand the project before they can install, use, or evaluate it.',
      'Create README.md with a concise purpose, key features, installation steps, usage examples, and contribution guidance.',
      'High',
      'The README endpoint returned 404 and the inspected tree contains no README file.',
    ))
  } else if (signals.contentAvailable && !signals.hasInstallInstructions) {
    recommendations.push(makeRecommendation(
      'add-installation',
      'Document installation and setup',
      'No installation, setup, or getting-started instructions were detected in the README.',
      'A project that cannot be started from its documentation is harder to try and contribute to.',
      'Add tested prerequisites and copyable install/run commands to the README.',
      'High',
      'README text contains no recognized installation or setup section.',
    ))
  } else if (signals.inaccessible) {
    recommendations.push(makeRecommendation(
      'verify-readme-access',
      'Verify README accessibility',
      'A README path is visible, but GitHub returned 404 for its README endpoint.',
      'The report cannot verify documentation quality when the contents endpoint and file tree disagree.',
      'Check the default branch and README filename, then rerun the audit.',
      'Medium',
      'A README path exists in the tree, while the README endpoint returned 404.',
    ))
  }

  if (signals.contentAvailable && !signals.hasVisualDemo) {
    recommendations.push(makeRecommendation(
      'add-project-demo',
      'Add screenshots or a demo',
      'No image, screenshot, or demo reference was detected in the README.',
      'Visual proof helps visitors quickly understand the result without installing the project.',
      'Add a relevant screenshot or short demo GIF and link to a working live demo when available.',
      'Medium',
      'The inspected README has no Markdown image or recognized demo reference.',
    ))
  }

  if (Object.hasOwn(repository, 'description') && !repository.description?.trim()) {
    recommendations.push(makeRecommendation(
      'add-description',
      'Write a repository description',
      'The GitHub repository description is empty.',
      'Descriptions make repositories easier to understand in profile lists and search results.',
      'Add one sentence describing the project purpose and its primary use case.',
      'Medium',
      'GitHub repository metadata reports a null or empty description.',
    ))
  }

  if (Array.isArray(repository.topics) && repository.topics.length === 0) {
    recommendations.push(makeRecommendation(
      'add-topics',
      'Add relevant GitHub topics',
      'No repository topics are set.',
      'Topics improve discovery and communicate the technologies or domain at a glance.',
      'Add a small set of accurate topics that match the project and its stack.',
      'Low',
      'GitHub repository metadata returned an empty topics list.',
    ))
  }

  const testPath = /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.[^/]+$/i
  const hasTests = entries.some((entry) => testPath.test(entry.path))
  if (structureAvailable && !hasTests && structureComplete) {
    recommendations.push(makeRecommendation(
      'add-tests',
      'Introduce focused automated tests',
      'No test files or conventional test directory were found.',
      'Tests catch regressions and make future changes safer to review.',
      'Start with tests for the most important user-facing behavior and edge cases.',
      'High',
      'The complete recursive file tree contains no test-related paths.',
    ))
  }

  const workflowPath = /^\.github\/workflows\/.+\.(ya?ml)$/i
  const hasWorkflow = entries.some((entry) => workflowPath.test(entry.path))
  if (structureComplete && !hasWorkflow) {
    recommendations.push(makeRecommendation(
      'add-ci',
      'Add GitHub Actions CI',
      'No GitHub Actions workflow file was found.',
      'Automated checks can run on every change and catch failures before merging.',
      'Add a workflow that installs dependencies and runs the project’s existing test and lint commands.',
      'Medium',
      'The complete recursive file tree contains no .github/workflows YAML file.',
    ))
  }

  const hasSourceDirectory = ['src', 'app', 'lib', 'packages']
    .some((name) => hasDirectory(entries, name))
  const rootFileCount = entries.filter(
    (entry) => entry.type === 'blob' && !entry.path.includes('/'),
  ).length
  if (
    structureComplete &&
    !hasSourceDirectory &&
    rootFileCount >= 12
  ) {
    recommendations.push(makeRecommendation(
      'improve-structure',
      'Group project code into clear folders',
      `${rootFileCount} files sit at the repository root, with no conventional source directory detected.`,
      'A clear layout helps contributors find application code, tests, and documentation.',
      'Group related source, tests, and documentation into named directories without moving files blindly.',
      'Medium',
      `The complete recursive tree shows ${rootFileCount} root-level files and no src/app/lib/packages directory.`,
    ))
  }

  const hasLicenseFile = hasFile(entries, /(^|\/)(license|licence)(\.[^/]+)?$/i)
  if (
    Object.hasOwn(repository, 'license') &&
    !repository.license &&
    structureAvailable &&
    !hasLicenseFile
  ) {
    recommendations.push(makeRecommendation(
      'add-license',
      'Add a license',
      'GitHub detected no license and no LICENSE file appeared in the inspected paths.',
      'Without a license, others cannot clearly understand how the project may be used or reused.',
      'Choose a license appropriate to the project and add it after confirming ownership and intent.',
      'Medium',
      'GitHub license metadata is null and no LICENSE/LICENCE file was found.',
    ))
  }

  const ageInDays = daysSince(repository.pushed_at, now)
  if (ageInDays !== null && ageInDays > 365) {
    recommendations.push(makeRecommendation(
      'review-maintenance',
      'Review maintenance status',
      `The last recorded push was ${ageInDays} days ago.`,
      'An explicit status helps visitors know whether the project is maintained, complete, or intentionally paused.',
      'Confirm the project’s status in the README; archive only if that matches your plans.',
      'Low',
      `GitHub reports last push at ${repository.pushed_at}. Inactivity alone is not a removal signal.`,
    ))
  }

  const manifest = entries.find((entry) =>
    /(^|\/)(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod)$/i.test(entry.path),
  )
  const hasDependabotConfig = entries.some((entry) =>
    /^\.github\/dependabot\.ya?ml$/i.test(entry.path),
  )
  if (structureComplete && manifest && !hasDependabotConfig) {
    recommendations.push(makeRecommendation(
      'review-dependency-alerts',
      'Review automated dependency alerts',
      'A dependency manifest is present, but no Dependabot configuration file appeared in the tree.',
      'Automated alerts can help surface known dependency updates without manually inspecting package versions in this report.',
      'Check repository settings for Dependabot alerts and updates; add a configuration file if you want scheduled version updates.',
      'Medium',
      `Found ${manifest.path}; no .github/dependabot.yml was found. GitHub security settings were not queried.`,
    ))
  }

  if (repository.size === 0 && structure?.state === 'empty') {
    recommendations.push(makeRecommendation(
      'review-empty-repository',
      'Confirm the empty repository is intentional',
      'GitHub reports zero repository size and an empty tree.',
      'An empty repository may be a deliberate placeholder, but visitors cannot evaluate its purpose.',
      'Add a project plan or README if it is reserved; otherwise review collaborators and integrations before manually archiving or deleting it.',
      'Low',
      'Repository size is 0 and the contents/tree response contains no files.',
    ))
  }

  return recommendations.sort(
    (a, b) => PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority],
  )
}

function createClassification(repository, auditStatus, report, signals, showcase, now) {
  const isEmpty = repository.size === 0 &&
    signals.missing &&
    report.structure.state === 'empty'
  const pushDays = daysSince(repository.pushed_at, now)
  const hasEngagementEvidence =
    Number.isFinite(repository.stargazers_count) &&
    Number.isFinite(repository.forks_count)
  const archiveCandidate = !repository.fork &&
    pushDays !== null &&
    pushDays >= 730 &&
    hasEngagementEvidence &&
    repository.stargazers_count <= 2 &&
    repository.forks_count === 0

  if (auditStatus === 'incomplete' || auditStatus === 'rate-limited') {
    return {
      id: 'incomplete',
      label: 'AUDIT INCOMPLETE',
      reason: 'GitHub did not provide enough content evidence to classify this repository.',
      evidence: [signals.readmeReason, signals.structureReason].filter(Boolean),
      nextAction: 'Retry the audit after access or rate-limit issues are resolved.',
    }
  }

  if (auditStatus === 'partial') {
    return {
      id: 'partial',
      label: 'AUDIT PARTIAL',
      reason: 'GitHub exposed only part of the README or repository structure, so lifecycle classifications are withheld.',
      evidence: [signals.readmeReason, signals.structureReason].filter(Boolean),
      nextAction: 'Review the unavailable evidence and rerun before deciding whether to showcase, archive, or remove it.',
    }
  }

  if (isEmpty) {
    return {
      id: 'review-removal',
      label: 'REVIEW FOR REMOVAL',
      reason: 'The public API reports an empty repository with no README.',
      evidence: ['Repository size is 0.', 'The repository tree is empty.', 'No README was found.'],
      nextAction: 'Confirm it is not reserved or connected to automation; decide manually whether to archive or remove it.',
    }
  }

  if (archiveCandidate) {
    return {
      id: 'archive',
      label: 'ARCHIVE CANDIDATE',
      reason: 'Multiple signals support a manual archive review; no single inactivity or star count triggered this classification.',
      evidence: [
        `Last push was ${pushDays} days ago.`,
        `${repository.stargazers_count} stars and ${repository.forks_count} forks.`,
      ],
      nextAction: 'Check whether anyone still depends on it, then archive manually only if it is truly inactive.',
    }
  }

  if (showcase) {
    return {
      id: 'showcase',
      label: 'SHOWCASE ON PROFILE',
      reason: 'This is one of the strongest audited original repositories with a usable README.',
      evidence: [
        `Health score ${report.healthScore}/100 with ${report.coveragePercent}% evidence coverage.`,
        'README content is available.',
        `Repository has ${repository.stargazers_count ?? 0} stars.`,
      ],
      nextAction: 'Consider pinning it on your profile and keeping its demo and setup details current.',
    }
  }

  return {
    id: 'keep-improve',
    label: 'KEEP & IMPROVE',
    reason: 'No evidence supports an archive or removal suggestion; improve the identified gaps before making a lifecycle decision.',
    evidence: report.recommendations
      .slice(0, 2)
      .map((recommendation) => recommendation.title),
    nextAction: 'Start with the highest-priority recommendation and review this report before changing repository status.',
  }
}

export function analyzeRepository(repository = {}, auditData = {}, now = new Date()) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new RangeError('The repository audit date must be a valid Date.')
  }

  const safeRepository = repository && typeof repository === 'object'
    ? repository
    : {}
  const readme = auditData.readme ?? { state: 'unavailable' }
  const structure = auditData.structure ?? { state: 'unavailable', entries: [] }
  const entries = getEntries(structure)
  const signals = readmeSignals(readme, entries, structure)
  const documentation = createDocumentationAssessment(signals)
  const structureAssessment = createStructureAssessment(structure, entries)
  const testing = createTestingAssessment(structure, entries)
  const ci = createCiAssessment(structure, entries)
  const maintenance = createMaintenanceAssessment(safeRepository, now)
  const license = createLicenseAssessment(safeRepository, structure, entries)
  const presentation = createPresentationAssessment(safeRepository, signals)
  const assessments = [
    documentation,
    structureAssessment,
    testing,
    ci,
    maintenance,
    license,
    presentation,
  ]
  const scoredAssessments = assessments.filter((assessment) => assessment.points !== null)
  const availablePoints = scoredAssessments.reduce(
    (total, assessment) => total + assessment.points,
    0,
  )
  const availableWeight = scoredAssessments.reduce(
    (total, assessment) => total + assessment.maxPoints,
    0,
  )
  const healthScore = availableWeight > 0
    ? Math.round((availablePoints / availableWeight) * 100)
    : null
  const coveragePercent = Math.round((availableWeight / 100) * 100)
  const auditStatus = documentation.status === 'unknown' ||
    structureAssessment.status === 'unknown' ||
    (structure.coverage === 'root' || structure.truncated)
    ? 'partial'
    : 'complete'
  const recommendations = createRecommendations(
    safeRepository,
    structure,
    signals,
    now,
  )
  const securityRecommendations = recommendations.filter(
    (recommendation) => recommendation.id === 'review-dependency-alerts',
  )

  return {
    repository: safeRepository,
    auditStatus,
    readmeAssessment: documentation,
    healthScore,
    coveragePercent,
    assessments,
    documentationAssessment: documentation,
    structureAssessment,
    testingAssessment: testing,
    maintenanceAssessment: maintenance,
    securityRecommendations,
    securityLimitations: 'This audit inspected public metadata, README content, and file paths only. It did not scan source code, secrets, or dependency advisories.',
    presentationAssessment: presentation,
    readme: {
      state: readme.state ?? 'unavailable',
      length: signals.length,
      headings: signals.headings,
      hasInstallInstructions: signals.hasInstallInstructions,
      hasVisualDemo: signals.hasVisualDemo,
      truncated: signals.truncated,
      reason: readme.reason ?? null,
    },
    structure: {
      state: structure.state ?? 'unavailable',
      coverage: structure.coverage ?? 'unknown',
      fileCount: entries.filter((entry) => entry.type === 'blob').length,
      directoryCount: entries.filter((entry) => entry.type === 'tree').length,
      truncated: structure.truncated === true,
      reason: structure.reason ?? null,
    },
    recommendations,
    topSuggestions: recommendations.slice(0, 3),
    classification: null,
  }
}

function addClassificationEvidence(report, showcase, now) {
  const signals = {
    missing: report.readmeAssessment.points === 0 &&
      report.readme.state === 'not-found',
    readmeReason: report.readme.reason,
    structureReason: report.structure.reason,
  }
  const classification = createClassification(
    report.repository,
    report.auditStatus,
    {
      structure: report.structure,
      healthScore: report.healthScore,
      coveragePercent: report.coveragePercent,
      recommendations: report.recommendations,
    },
    signals,
    showcase,
    now,
  )
  return { ...report, classification }
}

function createUnavailableReport(repository, error, now) {
  const unavailableData = {
    readme: {
      state: 'unavailable',
      text: '',
      reason: error instanceof Error ? error.message : 'README request failed.',
    },
    structure: {
      state: 'unavailable',
      entries: [],
      truncated: true,
      coverage: 'unknown',
      reason: error instanceof Error ? error.message : 'Repository tree request failed.',
    },
  }
  const report = analyzeRepository(repository, unavailableData, now)
  return {
    ...report,
    auditStatus: error instanceof GitHubApiError && error.code === 'RATE_LIMIT'
      ? 'rate-limited'
      : 'incomplete',
    error: error instanceof Error ? error.message : 'Repository audit failed.',
    errorCode: error instanceof GitHubApiError ? error.code : 'UNKNOWN',
  }
}

function getCachedReport(repository) {
  const key = `${repository.full_name || repository.name}:${repository.updated_at || ''}`
  const entry = auditCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.createdAt >= REPOSITORY_AUDIT_CACHE_TTL_MS) {
    auditCache.delete(key)
    return null
  }
  return entry.report
}

function cacheReport(report) {
  const key = `${report.repository.full_name || report.repository.name}:${report.repository.updated_at || ''}`
  auditCache.set(key, { report, createdAt: Date.now() })
}

function assignClassifications(reports, now) {
  const showcaseIds = new Set(
    reports
      .filter((report) =>
        report.auditStatus === 'complete' &&
        report.healthScore !== null &&
        report.coveragePercent >= 70 &&
        report.readme.state === 'available' &&
        !report.repository.fork,
      )
      .sort((a, b) =>
        b.healthScore - a.healthScore ||
        (b.repository.stargazers_count ?? 0) - (a.repository.stargazers_count ?? 0),
      )
      .slice(0, 3)
      .map((report) => report.repository.full_name || report.repository.name),
  )

  return reports.map((report) => {
    const key = report.repository.full_name || report.repository.name
    return addClassificationEvidence(report, showcaseIds.has(key), now)
  })
}

export function createMakeoverSummary(reports = []) {
  const analyzed = reports.filter(
    (report) => report.auditStatus === 'complete' || report.auditStatus === 'partial',
  )
  const scored = analyzed.filter((report) => report.healthScore !== null)
  const overallHealthScore = scored.length > 0
    ? Math.round(
        scored.reduce((sum, report) => sum + report.healthScore, 0) / scored.length,
      )
    : null
  const profileRatingLabel = overallHealthScore === null
      ? 'Not rated'
      : overallHealthScore >= 80
        ? 'Strong presentation'
        : overallHealthScore >= 65
          ? 'Good foundation'
          : overallHealthScore >= 45
            ? 'Worth improving'
            : 'Needs focused cleanup'
  const topPriorities = reports
    .flatMap((report) =>
      report.recommendations.map((recommendation) => ({
        ...recommendation,
        repositoryName: report.repository.name,
        repositoryUrl: report.repository.html_url,
      })),
    )
    .sort((a, b) =>
      PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority] ||
      (a.repositoryName ?? '').localeCompare(b.repositoryName ?? ''),
    )
    .slice(0, 5)
  const repositoriesWorthImproving = reports
    .filter((report) => report.classification?.id === 'keep-improve')
    .sort((a, b) =>
      (a.healthScore ?? Infinity) - (b.healthScore ?? Infinity) ||
      (a.repository.name ?? '').localeCompare(b.repository.name ?? ''),
    )
    .slice(0, 5)
  const lifecycleReviewRepositories = reports.filter(
    (report) =>
      report.classification?.id === 'archive' ||
      report.classification?.id === 'review-removal',
  )

  return {
    overallHealthScore,
    profileRatingLabel,
    scoredRepositoryCount: scored.length,
    totalRepositories: reports.length,
    analyzedRepositories: analyzed.length,
    needingImprovement: reports.filter(
      (report) => report.classification?.id === 'keep-improve',
    ).length,
    archiveCandidates: reports.filter(
      (report) => report.classification?.id === 'archive',
    ).length,
    reviewForRemoval: reports.filter(
      (report) => report.classification?.id === 'review-removal',
    ).length,
    showcaseRepositories: reports.filter(
      (report) => report.classification?.id === 'showcase',
    ),
    repositoriesWorthImproving,
    lifecycleReviewRepositories,
    topPriorities,
  }
}

export async function auditRepositories(
  repositories,
  { concurrency = 2, force = false, now = new Date(), onProgress } = {},
) {
  if (!Array.isArray(repositories)) {
    throw new TypeError('Repositories must be provided as an array.')
  }
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Audit concurrency must be a positive integer.')
  }
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new RangeError('The repository audit date must be a valid Date.')
  }

  const reports = new Array(repositories.length)
  let cursor = 0
  let completed = 0
  let rateLimitError = null

  async function worker() {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= repositories.length) return

      const repository = repositories[index]
      if (rateLimitError) {
        reports[index] = createUnavailableReport(
          repository,
          rateLimitError,
          now,
        )
      } else {
        const cached = !force && getCachedReport(repository)
        if (cached) {
          reports[index] = cached
        } else {
          try {
            const data = await fetchGitHubRepositoryAuditData(repository, { force })
            reports[index] = analyzeRepository(repository, data, now)
            cacheReport(reports[index])
          } catch (error) {
            reports[index] = createUnavailableReport(repository, error, now)
            if (error instanceof GitHubApiError && error.code === 'RATE_LIMIT') {
              rateLimitError = error
            }
          }
        }
      }

      completed += 1
      onProgress?.({
        completed,
        total: repositories.length,
        repository: repository.name,
      })
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, repositories.length) },
      () => worker(),
    ),
  )

  const classifiedReports = assignClassifications(reports, now)
  const summary = createMakeoverSummary(classifiedReports)
  return {
    reports: classifiedReports,
    summary,
    rateLimit: rateLimitError
      ? {
          message: rateLimitError.message,
          retryAt: rateLimitError.retryAt,
        }
      : null,
  }
}
