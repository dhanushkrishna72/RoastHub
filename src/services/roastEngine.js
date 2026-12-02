export const ROAST_INTENSITIES = ['MILD', 'SAVAGE', 'BRUTAL']

const DAY_IN_MS = 24 * 60 * 60 * 1000
const DRAFT_NAME_PATTERN =
  /(^|[-_.\s])(test|temp|tmp|draft|wip|copy|backup|old|new|final|untitled)(?=$|[-_.\s])|(^|[-_.])v\d+(?=$|[-_.])/i
const AMBITIOUS_NAME_MARKERS = [
  'ultimate',
  'all-in-one',
  'universal',
  'framework',
  'platform',
  'engine',
  'next-gen',
  'everything',
]

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function parseDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const timestamp = Date.parse(value)
  return Number.isNaN(timestamp) ? null : timestamp
}

function roundToOneDecimal(value) {
  return Math.round(value * 10) / 10
}

function formatCount(value) {
  return value.toLocaleString()
}

function getDaysSince(timestamp, now) {
  return Math.max(0, Math.floor((now - timestamp) / DAY_IN_MS))
}

function getHandle(profile) {
  return typeof profile.login === 'string' && profile.login.trim()
    ? `@${profile.login.trim()}`
    : 'This profile'
}

function getNamedRepoNames(repositories) {
  return repositories
    .map((repository) => repository.name)
    .filter((name) => typeof name === 'string' && name.trim())
}

export function analyzeGitHubData(profile = {}, repositories = [], now = new Date()) {
  const safeProfile = profile && typeof profile === 'object' ? profile : {}
  const safeRepositories = Array.isArray(repositories)
    ? repositories.filter((repository) => repository && typeof repository === 'object')
    : []
  const nowTimestamp = now instanceof Date ? now.getTime() : Date.parse(now)

  if (!Number.isFinite(nowTimestamp)) {
    throw new RangeError('The analysis date must be a valid date.')
  }

  const profileRepoCount = isNonNegativeNumber(safeProfile.public_repos)
    ? Math.floor(safeProfile.public_repos)
    : null
  const analyzedRepoCount = safeRepositories.length
  const totalPublicRepos = profileRepoCount
  const names = getNamedRepoNames(safeRepositories)
  const draftNameRepos = safeRepositories.filter(
    (repository) =>
      typeof repository.name === 'string' && DRAFT_NAME_PATTERN.test(repository.name),
  )
  const ambitiousNameRepos = safeRepositories.filter((repository) => {
    if (typeof repository.name !== 'string') return false
    const normalizedName = repository.name.toLowerCase()
    return AMBITIOUS_NAME_MARKERS.some((marker) => normalizedName.includes(marker))
  })

  const descriptionsKnown = safeRepositories.filter(
    (repository) =>
      typeof repository.description === 'string' || repository.description === null,
  )
  const missingDescriptionRepos = descriptionsKnown.filter(
    (repository) => !repository.description?.trim(),
  )
  const describedRepoCount = descriptionsKnown.length - missingDescriptionRepos.length

  const languages = new Map()
  for (const repository of safeRepositories) {
    if (typeof repository.language === 'string' && repository.language.trim()) {
      const language = repository.language.trim()
      languages.set(language, (languages.get(language) ?? 0) + 1)
    }
  }
  const languageRepos = [...languages.values()].reduce((sum, count) => sum + count, 0)
  const topLanguageEntry = [...languages.entries()].sort(
    ([languageA, countA], [languageB, countB]) =>
      countB - countA || languageA.localeCompare(languageB),
  )[0]

  const starRepos = safeRepositories.filter((repository) =>
    isNonNegativeNumber(repository.stargazers_count),
  )
  const forkCountRepos = safeRepositories.filter((repository) =>
    isNonNegativeNumber(repository.forks_count),
  )
  const forkTypeRepos = safeRepositories.filter(
    (repository) => typeof repository.fork === 'boolean',
  )
  const totalStars = starRepos.reduce(
    (sum, repository) => sum + repository.stargazers_count,
    0,
  )
  const totalForks = forkCountRepos.reduce(
    (sum, repository) => sum + repository.forks_count,
    0,
  )
  const lowStarRepos = starRepos.filter((repository) => repository.stargazers_count <= 2)
  const forkedRepoCount = forkTypeRepos.filter((repository) => repository.fork).length
  const originalRepoCount = forkTypeRepos.length - forkedRepoCount

  const pushedRepos = safeRepositories
    .map((repository) => {
      const pushedAt = parseDate(repository.pushed_at)
      return pushedAt === null
        ? null
        : {
            repository,
            pushedAt,
            daysSincePush: getDaysSince(pushedAt, nowTimestamp),
          }
    })
    .filter(Boolean)
  const recentlyPushedRepos = pushedRepos.filter((entry) => entry.daysSincePush <= 90)
  const staleRepos = pushedRepos.filter((entry) => entry.daysSincePush >= 365)
  const veryQuietRepos = pushedRepos.filter(
    ({ repository, daysSincePush }) =>
      daysSincePush >= 180 &&
      isNonNegativeNumber(repository.stargazers_count) &&
      repository.stargazers_count <= 2 &&
      isNonNegativeNumber(repository.forks_count) &&
      repository.forks_count === 0,
  )
  const mostRecentPush = pushedRepos.reduce(
    (latest, entry) => (entry.pushedAt > (latest ?? 0) ? entry.pushedAt : latest),
    null,
  )

  const chaosSignals = []
  if (descriptionsKnown.length > 0) {
    chaosSignals.push(missingDescriptionRepos.length / descriptionsKnown.length)
  }
  if (pushedRepos.length > 0) {
    chaosSignals.push(staleRepos.length / pushedRepos.length)
  }
  if (names.length > 0) {
    chaosSignals.push(draftNameRepos.length / names.length)
  }

  const chaosScore = chaosSignals.length > 0
    ? roundToOneDecimal(
        (chaosSignals.reduce((sum, signal) => sum + signal, 0) / chaosSignals.length) * 10,
      )
    : null
  const chaosDetails = []
  if (descriptionsKnown.length > 0) {
    chaosDetails.push(
      `Missing descriptions: ${missingDescriptionRepos.length}/${descriptionsKnown.length}`,
    )
  }
  if (pushedRepos.length > 0) {
    chaosDetails.push(`Stale pushes: ${staleRepos.length}/${pushedRepos.length}`)
  }
  if (names.length > 0) {
    chaosDetails.push(`Draft-style names: ${draftNameRepos.length}/${names.length}`)
  }
  const consistencyScore = pushedRepos.length > 0
    ? roundToOneDecimal((recentlyPushedRepos.length / pushedRepos.length) * 10)
    : null
  const documentationScore = descriptionsKnown.length > 0
    ? roundToOneDecimal((describedRepoCount / descriptionsKnown.length) * 10)
    : null
  const starPowerScore = starRepos.length > 0
    ? roundToOneDecimal(Math.min(10, Math.log10(totalStars + 1) * 2))
    : null
  const languageAddictionScore = languageRepos > 0
    ? roundToOneDecimal((topLanguageEntry[1] / languageRepos) * 10)
    : null

  return {
    profile: safeProfile,
    repositories: safeRepositories,
    handle: getHandle(safeProfile),
    totalPublicRepos,
    analyzedRepoCount,
    names,
    draftNameRepos,
    ambitiousNameRepos,
    descriptionsKnown,
    missingDescriptionRepos,
    describedRepoCount,
    languages,
    languageRepos,
    topLanguageEntry,
    starRepos,
    totalStars,
    forkCountRepos,
    totalForks,
    lowStarRepos,
    forkTypeRepos,
    forkedRepoCount,
    originalRepoCount,
    pushedRepos,
    recentlyPushedRepos,
    staleRepos,
    veryQuietRepos,
    mostRecentPush,
    scores: [
      {
        id: 'repository-chaos',
        label: 'Repository Chaos',
        value: chaosScore,
        rule: 'Average of available shares for missing descriptions, pushes 365+ days ago, and draft-style names.',
        detail: chaosDetails.length > 0
          ? `${chaosDetails.join('; ')}.`
          : 'No repository metadata was available for this score.',
      },
      {
        id: 'consistency',
        label: 'Consistency',
        value: consistencyScore,
        rule: 'Share of analyzed repositories with a recorded push in the last 90 days.',
        detail: pushedRepos.length > 0
          ? `${recentlyPushedRepos.length}/${pushedRepos.length} repositories have a recorded push in the last 90 days.`
          : 'No repository push timestamps were available.',
      },
      {
        id: 'documentation-discipline',
        label: 'Documentation Discipline',
        value: documentationScore,
        rule: 'Share of analyzed repositories with a non-empty description.',
        detail: descriptionsKnown.length > 0
          ? `${describedRepoCount}/${descriptionsKnown.length} repositories have a non-empty description.`
          : 'No repository description fields were available.',
      },
      {
        id: 'star-power',
        label: 'Star Power',
        value: starPowerScore,
        rule: 'log10(total stars + 1) × 2, capped at 10, across repositories with star data.',
        detail: starRepos.length > 0
          ? `${formatCount(totalStars)} total stars across ${starRepos.length} repositories with star data.`
          : 'No repository star counts were available.',
      },
      {
        id: 'language-addiction',
        label: 'Language Addiction',
        value: languageAddictionScore,
        rule: 'Share of detected-language repositories using the most common language.',
        detail: topLanguageEntry
          ? `${topLanguageEntry[0]} appears in ${topLanguageEntry[1]}/${languageRepos} repositories with language data.`
          : 'No repository language data was available.',
      },
    ],
  }
}

function createProfileRoast(analysis, intensity, variant) {
  const candidates = []

  if (analysis.missingDescriptionRepos.length > 0) {
    const count = formatCount(analysis.missingDescriptionRepos.length)
    candidates.push({
      MILD: `ವಿವರಣೆ ಇಲ್ಲದ ${count} ರೆಪೊಗಳು ಇವೆ; ಅವುಗಳ ಕೆಲಸವನ್ನು ಕೋಡ್‌ನಿಂದಲೇ ಊಹಿಸಬೇಕಂತೆ!`,
      SAVAGE: `${count} ರೆಪೊಗಳಿಗೆ ವಿವರಣೆಯೇ ಇಲ್ಲ. ಇವು ಪ್ರಾಜೆಕ್ಟ್‌ಗಳಾ, "ನೀನೇ ಕಂಡುಹಿಡಿ" ಸ್ಪರ್ಧೆಯಾ?`,
      BRUTAL: `${count} ರೆಪೊಗಳು ವಿವರಣೆ ಇಲ್ಲದೇ ಬಂದಿವೆ; ಪರಿಚಯ ಬರೆಯೋದು ನಿನ್ನ ಪಾಲಿಗೆ ಇನ್ನೂ ಬಾಕಿ ಇರುವ ಬಗ್ ಅನಿಸುತ್ತೆ!`,
    })
  }

  if (analysis.staleRepos.length > 0) {
    const count = formatCount(analysis.staleRepos.length)
    candidates.push({
      MILD: `ಒಂದು ವರ್ಷದಿಂದ ಪುಷ್ ಕಾಣದ ${count} ರೆಪೊಗಳಿವೆ; ಕಮಿಟ್ ಇತಿಹಾಸವೇ ಧೂಳು ತಟ್ಟುತ್ತಿದೆ!`,
      SAVAGE: `ಒಂದು ವರ್ಷದಿಂದ ಪುಷ್ ಇಲ್ಲದ ${count} ರೆಪೊಗಳು; ಇವುಗಳಿಗೆ ಹೊಸ ಕಮಿಟ್ ಬೇಡ, ಮೊದಲು ಎಚ್ಚರಿಕೆಯೇ ಬೇಕು!`,
      BRUTAL: `${count} ರೆಪೊಗಳಿಗೆ ವರ್ಷದಿಂದ ಪುಷ್ ಇಲ್ಲ; ಮ್ಯೂಸಿಯಂಗೆ ಹಾಕಿದರೆ ಕನಿಷ್ಠ ಯಾರಾದರೂ ನೋಡ್ತಾರೆ!`,
    })
  }

  if (analysis.veryQuietRepos.length > 0) {
    const count = formatCount(analysis.veryQuietRepos.length)
    candidates.push({
      MILD: `${count} ರೆಪೊಗಳು 180 ದಿನಗಳಿಂದ ನಿಶ್ಶಬ್ದ; ಸ್ಟಾರ್‌ಗಳೂ ಫೋರ್ಕ್‌ಗಳೂ ಹೆಚ್ಚು ಸದ್ದು ಮಾಡಿಲ್ಲ!`,
      SAVAGE: `${count} ರೆಪೊಗಳಿಗೆ 180 ದಿನಗಳಿಂದ ಪುಷ್ ಇಲ್ಲ, ಎರಡು ಸ್ಟಾರ್‌ಗಳನ್ನೂ ಮೀರಿಲ್ಲ, ಫೋರ್ಕ್ ಒಂದೂ ಇಲ್ಲ—ಇದು ರೆಪೊವಾ, ಮ್ಯೂಟ್ ಮಾಡಿದ ಗುಂಪಾ?`,
      BRUTAL: `180 ದಿನ ಮೌನ, ಎರಡು ಸ್ಟಾರ್‌ಗಳನ್ನೂ ಮೀರಿಲ್ಲ, ಫೋರ್ಕ್ ಶೂನ್ಯ—${count} ರೆಪೊಗಳಿಗಿಂತ ಮ್ಯೂಸಿಯಂನ ವಸ್ತುಗಳಿಗೇ ಹೆಚ್ಚು ಚಲನವಲನವಿದೆ!`,
    })
  }

  if (analysis.lowStarRepos.length > 0) {
    const count = formatCount(analysis.lowStarRepos.length)
    candidates.push({
      MILD: `${count} ರೆಪೊಗಳಿಗೆ ಎರಡು ಅಥವಾ ಅದಕ್ಕಿಂತ ಕಡಿಮೆ ಸ್ಟಾರ್; ಚಪ್ಪಾಳೆ ಇನ್ನೂ ಶುರುವಾಗಬೇಕಿದೆ!`,
      SAVAGE: `${count} ರೆಪೊಗಳ ಸ್ಟಾರ್‌ಗಳು ಎರಡನ್ನು ಮೀರಿಲ್ಲ—ಪ್ರೇಕ್ಷಕರಿಗೆ ಲಿಂಕ್ ಸಿಕ್ಕಿಲ್ಲವೋ, ರೆಪೊ ತಾನೇ ಮರೆಮಾಡಿಕೊಂಡಿದೆಯೋ?`,
      BRUTAL: `${count} ರೆಪೊಗಳ ಸ್ಟಾರ್‌ಗಳು ಎರಡನ್ನು ಮೀರಿಲ್ಲ; ಪ್ರೇಕ್ಷಕರ ಸಾಲಿಗಿಂತ ನಿರೀಕ್ಷೆಗಳ ಸಾಲೇ ಉದ್ದವಾಗಿದೆ!`,
    })
  }

  if (analysis.languageRepos >= 3 && analysis.topLanguageEntry) {
    const languageCount = analysis.languages.size
    const isDiverse = languageCount >= 3 &&
      analysis.topLanguageEntry[1] / analysis.languageRepos < 0.65
    candidates.push(isDiverse
      ? {
          MILD: `${analysis.languageRepos} ರೆಪೊಗಳಲ್ಲಿ ${languageCount} ಭಾಷೆಗಳಿವೆ; ಕೋಡ್‌ಗೆ ಬಹುಭಾಷಾ ಅಭ್ಯಾಸ ಶುರುವಾಗಿದೆ!`,
          SAVAGE: `${analysis.languageRepos} ರೆಪೊ, ${languageCount} ಭಾಷೆ. ಒಂದನ್ನು ಆರಿಸೋದು ಇಷ್ಟು ಕಷ್ಟವಾಗಿತ್ತಾ?`,
          BRUTAL: `${languageCount} ಭಾಷೆಗಳನ್ನು ${analysis.languageRepos} ರೆಪೊಗಳಲ್ಲಿ ತುಂಬಿದ್ದೀಯ; ನಿನ್ನ ಸಿಂಟ್ಯಾಕ್ಸ್ ಹೈಲೈಟರ್‌ಗೆ ಈಗಲೇ ರಜೆ ಬೇಕು!`,
        }
      : {
          MILD: `ಬಹುತೇಕ ರೆಪೊಗಳು ಒಂದೇ ಭಾಷೆಯಲ್ಲಿ; ಉಳಿದ ಭಾಷೆಗಳಿಗೆ ಅತಿಥಿ ಪಾತ್ರ ಸಿಕ್ಕಿದೆ!`,
          SAVAGE: `${analysis.languageRepos} ಭಾಷೆ-ಗುರುತಿನ ರೆಪೊಗಳಲ್ಲಿ ಒಂದೇ ಭಾಷೆ ಮೇಲುಗೈ; ಉಳಿದವು ಹೆಸರಿಗಷ್ಟೇ ತಂಡದಲ್ಲಿವೆಯೇ?`,
          BRUTAL: `ಬಹುತೇಕ ರೆಪೊಗಳಲ್ಲಿ ಒಂದೇ ಭಾಷೆ. ಉಳಿದ ಭಾಷೆಗಳನ್ನು ಸೇರಿಸಿದ್ದು ವೈವಿಧ್ಯಕ್ಕಾಗಿ ಅಲ್ಲ, ಪಟ್ಟಿಯನ್ನು ತುಂಬೋಕಾ?`,
        })
  }

  if (candidates.length > 0) {
    return candidates[variant % candidates.length][intensity]
  }

  if (analysis.totalPublicRepos === 0) {
    return 'ಸಾರ್ವಜನಿಕ ರೆಪೊಗಳೇ ಶೂನ್ಯ; ರೋಸ್ಟ್ ಕೇಳ್ತೀಯಾ, ಸಾಕ್ಷಿ ತೋರಿಸೋಕೆ ಒಂದನ್ನಾದರೂ ಸಾರ್ವಜನಿಕ ಮಾಡು!'
  }

  const repoCount = analysis.totalPublicRepos ?? analysis.analyzedRepoCount
  if (repoCount > 0) {
    return `${formatCount(repoCount)} ಸಾರ್ವಜನಿಕ ರೆಪೊಗಳು; ಪ್ರೊಫೈಲ್ ನೋಡಲು ಸ್ಕ್ರೋಲ್‌ಗೆ ಸ್ವಲ್ಪ ವ್ಯಾಯಾಮ ಸಿಕ್ಕಿತು!`
  }

  return 'ಸಾರ್ವಜನಿಕ ಡೇಟಾ ಸಾಲದು; ರೆಪೊಗಳೇ ಮಾತಾಡಲಿ ಅಂದರೆ ಮೊದಲು ಒಂದನ್ನಾದರೂ ತೋರಿಸು!'
}

function createObservations(analysis, intensity) {
  const observations = []
  const handle = analysis.handle

  if (analysis.totalPublicRepos !== null) {
    const repoCount = formatCount(analysis.totalPublicRepos)
    const text = {
      MILD: `${handle} has ${repoCount} public repositories. That's a generous collection of places for ideas to land.`,
      SAVAGE: `${handle}'s ${repoCount} public repositories have formed a portfolio large enough to need its own table of contents.`,
      BRUTAL: `${handle} has ${repoCount} public repositories. The side-project shelf now qualifies as infrastructure.`,
    }[intensity]
    observations.push({ id: 'repository-count', title: 'Repository footprint', text })
  } else if (analysis.analyzedRepoCount > 0) {
    observations.push({
      id: 'repository-count',
      title: 'Repository footprint',
      text: `${analysis.analyzedRepoCount} repositories were included in the fetched sample. That is a lower bound, not a profile-wide total.`,
    })
  }

  if (
    analysis.profile &&
    (typeof analysis.profile.bio === 'string' || analysis.profile.bio === null)
  ) {
    const bio = typeof analysis.profile.bio === 'string'
      ? analysis.profile.bio.trim()
      : ''
    const wordCount = bio ? bio.split(/\s+/).length : 0
    const text = wordCount === 0
      ? `${handle} has no public bio. The profile chose the minimalist README approach before the repos even loaded.`
      : `${handle}'s public bio is ${wordCount} word${wordCount === 1 ? '' : 's'} long. The rest of the introduction is delegated to the repositories.`
    observations.push({ id: 'profile-bio', title: 'Profile bio', text })
  }

  if (analysis.starRepos.length > 0 || analysis.forkCountRepos.length > 0) {
    const measuredRepos = Math.max(analysis.starRepos.length, analysis.forkCountRepos.length)
    const forkMix = analysis.forkTypeRepos.length > 0
      ? ` The set contains ${analysis.forkedRepoCount} forked and ${analysis.originalRepoCount} original repositories.`
      : ''
    let text
    if (analysis.starRepos.length > 0 && analysis.forkCountRepos.length > 0) {
      text = {
        MILD: `The ${measuredRepos} analyzed repositories add up to ${formatCount(analysis.totalStars)} stars and ${formatCount(analysis.totalForks)} forks. People have noticed—and some have taken the source home.${forkMix}`,
        SAVAGE: `Across ${measuredRepos} analyzed repositories: ${formatCount(analysis.totalStars)} stars and ${formatCount(analysis.totalForks)} forks. Even your audience has started branching.${forkMix}`,
        BRUTAL: `${formatCount(analysis.totalStars)} stars and ${formatCount(analysis.totalForks)} forks across the analyzed repos. The audience didn't just clap; it made a copy.${forkMix}`,
      }[intensity]
    } else {
      const metric = analysis.starRepos.length > 0
        ? `${formatCount(analysis.totalStars)} stars`
        : `${formatCount(analysis.totalForks)} forks`
      text = `${metric} counted across ${measuredRepos} analyzed repositories.`
    }
    observations.push({ id: 'stars-and-forks', title: 'Public engagement', text })
  }

  if (analysis.languageRepos > 0 && analysis.topLanguageEntry) {
    const [topLanguage, topLanguageCount] = analysis.topLanguageEntry
    const languageCount = analysis.languages.size
    const topLanguageShare = topLanguageCount / analysis.languageRepos
    const text = languageCount >= 3 && topLanguageShare < 0.65
      ? {
          MILD: `${languageCount} detected languages across ${analysis.languageRepos} repositories. Your syntax highlighter is getting a world tour.`,
          SAVAGE: `${analysis.languageRepos} repositories, ${languageCount} languages. You didn't pick a stack so much as subscribe to the whole catalog.`,
          BRUTAL: `${languageCount} languages across ${analysis.languageRepos} repos. Every project gets a new dialect; your package manager knows you by name.`,
        }[intensity]
      : {
          MILD: `${languageCount} language${languageCount === 1 ? '' : 's'} show up across ${analysis.languageRepos} repositories; ${topLanguage} does the most talking.`,
          SAVAGE: `${analysis.languageRepos} repositories have language data across ${languageCount} languages. ${topLanguage} is clearly the house dialect.`,
          BRUTAL: `${topLanguage} appears in ${topLanguageCount} of ${analysis.languageRepos} language-tagged repos. The other languages are guest stars.`,
        }[intensity]
    observations.push({ id: 'language-mix', title: 'Language mix', text })
  }

  if (analysis.pushedRepos.length > 0) {
    const recentCount = analysis.recentlyPushedRepos.length
    const datedCount = analysis.pushedRepos.length
    const recentDate = new Date(analysis.mostRecentPush).toISOString().slice(0, 10)
    const text = {
      MILD: `${recentCount} of ${datedCount} analyzed repositories had a push in the last 90 days; the latest recorded push was ${recentDate}.${analysis.veryQuietRepos.length > 0 ? ` ${analysis.veryQuietRepos.length} quiet repos have 180+ days without a push, two or fewer stars, and no forks.` : ''}`,
      SAVAGE: `${recentCount}/${datedCount} analyzed repos were pushed in the last 90 days. Most recent push: ${recentDate}; the timeline has receipts.${analysis.veryQuietRepos.length > 0 ? ` ${analysis.veryQuietRepos.length} more meet the quiet-project signals: 180+ days without a push, at most two stars, and zero forks.` : ''}`,
      BRUTAL: `${recentCount} of ${datedCount} analyzed repos saw a push in 90 days. The latest one landed ${recentDate}; GitHub keeps better attendance than a stand-up.${analysis.veryQuietRepos.length > 0 ? ` ${analysis.veryQuietRepos.length} repos also have 180+ days without a push, two or fewer stars, and no forks.` : ''}`,
    }[intensity]
    observations.push({ id: 'recent-activity', title: 'Recent activity', text })
  }

  if (analysis.veryQuietRepos.length > 0) {
    const quietNames = analysis.veryQuietRepos
      .slice(0, 2)
      .map(({ repository }) => `“${repository.name || 'unnamed'}”`)
      .join(' and ')
    observations.push({
      id: 'quiet-projects',
      title: 'Low-activity repositories',
      text: `${analysis.veryQuietRepos.length} analyzed repos have had no push for 180+ days, two or fewer stars, and no forks. ${quietNames} are keeping a very low profile.`,
    })
  }

  if (analysis.descriptionsKnown.length > 0) {
    const missingCount = analysis.missingDescriptionRepos.length
    const total = analysis.descriptionsKnown.length
    const text = {
      MILD: `${missingCount} of ${total} analyzed repositories have no description. A few projects are letting the code do all the introductions.`,
      SAVAGE: `${missingCount}/${total} analyzed repos have an empty description. The README has been promoted to sole spokesperson.`,
      BRUTAL: `${missingCount} of ${total} analyzed repos have no description. The project context is apparently an oral tradition.`,
    }[intensity]
    observations.push({ id: 'descriptions', title: 'Repository context', text })
  }

  if (analysis.draftNameRepos.length > 0) {
    const examples = analysis.draftNameRepos
      .slice(0, 2)
      .map((repository) => `“${repository.name}”`)
      .join(' and ')
    observations.push({
      id: 'naming-patterns',
      title: 'Naming patterns',
      text: `${analysis.draftNameRepos.length} analyzed repo name${analysis.draftNameRepos.length === 1 ? '' : 's'} carry a draft marker, including ${examples}. Temporary names have excellent long-term job security here.`,
    })
  }

  if (analysis.forkTypeRepos.length > 0 && observations.length < 5) {
    observations.push({
      id: 'fork-balance',
      title: 'Fork balance',
      text: `${analysis.forkedRepoCount} forks and ${analysis.originalRepoCount} original repositories in the analyzed set. The source of inspiration is right there in the metadata.`,
    })
  }

  return observations.slice(0, 5)
}

function createCategoryRoasts(analysis, intensity, variant) {
  const categories = []
  const totalRepos = analysis.totalPublicRepos
  const pushCount = analysis.pushedRepos.length
  const recentCount = analysis.recentlyPushedRepos.length
  const languageCount = analysis.languageRepos
  const topLanguage = analysis.topLanguageEntry?.[0]
  const totalStarsKnown = analysis.starRepos.length

  if (totalRepos !== null && totalRepos >= 10) {
    const messages = {
      MILD: [
        `${analysis.handle}'s ${formatCount(totalRepos)} public repositories make a very welcoming side-project library.`,
        `${formatCount(totalRepos)} public repos: enough shelves for every idea to get its own little corner.`,
      ],
      SAVAGE: [
        `${analysis.handle} has ${formatCount(totalRepos)} public repos. The side projects have outgrown the side.`,
        `${formatCount(totalRepos)} public repositories: the portfolio is now large enough to require its own release notes.`,
      ],
      BRUTAL: [
        `${formatCount(totalRepos)} public repos. That's not a portfolio; it's a backlog with public access.`,
        `${analysis.handle}'s ${formatCount(totalRepos)} repos have become a distributed system for unfinished ideas.`,
      ],
    }
    categories.push({
      id: 'repository-addiction',
      title: 'Repository addiction',
      severity: Math.min(1, totalRepos / 50),
      evidence: `${formatCount(totalRepos)} public repositories`,
      text: messages[intensity][variant % 2],
    })
  }

  if (pushCount >= 3 && (recentCount === 0 || recentCount / pushCount <= 0.4)) {
    let activityText
    if (recentCount === 0) {
      activityText = {
        MILD: `None of the ${pushCount} analyzed repos had a push in the last 90 days. They've earned a quiet season.`,
        SAVAGE: `Zero of ${pushCount} analyzed repos saw a push in 90 days. Your recent activity is currently a historical document.`,
        BRUTAL: `Zero of ${pushCount} analyzed repos were pushed in 90 days. Even git blame is about to switch to past tense.`,
      }[intensity]
    } else {
      activityText = {
        MILD: `${recentCount} of ${pushCount} analyzed repos were pushed in 90 days; the rest are enjoying a longer break.`,
        SAVAGE: `Only ${recentCount}/${pushCount} analyzed repos saw a push in 90 days. The others have entered long-term maintenance by silence.`,
        BRUTAL: `${recentCount} of ${pushCount} repos got a push in 90 days. The others are so quiet their issue trackers can hear the README.`,
      }[intensity]
    }
    categories.push({
      id: 'inconsistent-activity',
      title: 'Inconsistent coding activity',
      severity: recentCount === 0 ? 1 : Math.abs(0.6 - recentCount / pushCount),
      evidence: `${recentCount}/${pushCount} repos pushed in 90 days`,
      text: activityText,
    })
  }

  if (
    languageCount >= 3 &&
    (analysis.languages.size >= 3 || analysis.topLanguageEntry[1] / languageCount >= 0.65)
  ) {
    const topCount = analysis.topLanguageEntry[1]
    const text = analysis.languages.size === 1
      ? {
          MILD: `${topLanguage} appears in all ${languageCount} language-tagged repos. It has clearly earned a reserved parking spot.`,
          SAVAGE: `${topLanguage} owns all ${languageCount} detected-language repos. The other languages haven't made it past onboarding.`,
          BRUTAL: `${topLanguage} appears in ${topCount}/${languageCount} detected-language repos. This is less a tech stack than a monogamous syntax relationship.`,
        }[intensity]
      : {
          MILD: `${analysis.languages.size} languages across ${languageCount} repos; ${topLanguage} is the dependable favorite.`,
          SAVAGE: `${analysis.languages.size} languages showed up, but ${topLanguage} leads with ${topCount} repos. The rest are mostly visiting.`,
          BRUTAL: `${analysis.languages.size} languages in the mix, with ${topLanguage} leading at ${topCount}/${languageCount}. Your syntax highlighter needs a passport.`,
        }[intensity]
    categories.push({
      id: 'language-obsession',
      title: 'Programming language obsession',
      severity: Math.max(topCount / languageCount, analysis.languages.size / 8),
      evidence: `${analysis.languages.size} detected languages across ${languageCount} repos`,
      text,
    })
  }

  if (totalStarsKnown >= 3 && analysis.lowStarRepos.length / totalStarsKnown >= 0.6) {
    const lowStarCount = analysis.lowStarRepos.length
    const text = {
      MILD: `${lowStarCount} of ${totalStarsKnown} analyzed repos have two stars or fewer. Every project starts somewhere—some just start quietly.`,
      SAVAGE: `${lowStarCount}/${totalStarsKnown} analyzed repos have two stars or fewer. Your star power is currently more night sky than supernova.`,
      BRUTAL: `${lowStarCount} of ${totalStarsKnown} analyzed repos have at most two stars. Even the star counter is trying not to make this awkward.`,
    }[intensity]
    categories.push({
      id: 'low-stars',
      title: 'Low-star repositories',
      severity: analysis.lowStarRepos.length / totalStarsKnown,
      evidence: `${lowStarCount}/${totalStarsKnown} analyzed repos have 0–2 stars`,
      text,
    })
  }

  if (analysis.staleRepos.length > 0) {
    const oldestRepo = analysis.staleRepos
      .slice()
      .sort((a, b) => b.daysSincePush - a.daysSincePush)[0]
    const name = typeof oldestRepo.repository.name === 'string'
      ? `“${oldestRepo.repository.name}”`
      : 'At least one repository'
    const lastPushYear = new Date(oldestRepo.pushedAt).getUTCFullYear()
    const text = {
      MILD: `${analysis.staleRepos.length} analyzed repos have not been pushed in at least a year. ${name} last saw a push in ${lastPushYear}; it may enjoy a check-in.`,
      SAVAGE: `${analysis.staleRepos.length} analyzed repos are 365+ days from their last push. ${name} has been on a very extended coffee break since ${lastPushYear}.`,
      BRUTAL: `${analysis.staleRepos.length} analyzed repos have gone 365+ days without a push. ${name} last moved in ${lastPushYear}; the commit history is now an archaeological layer.`,
    }[intensity]
    categories.push({
      id: 'abandoned-projects',
      title: 'Abandoned projects',
      severity: Math.min(1, analysis.staleRepos.length / Math.max(1, analysis.pushedRepos.length)),
      evidence: `${analysis.staleRepos.length} repos last pushed 365+ days ago`,
      text,
    })
  }

  if (analysis.missingDescriptionRepos.length > 0) {
    const missingCount = analysis.missingDescriptionRepos.length
    const names = analysis.missingDescriptionRepos
      .slice(0, 2)
      .map((repository) => `“${repository.name || 'unnamed'}”`)
      .join(' and ')
    const text = {
      MILD: `${missingCount} of ${analysis.descriptionsKnown.length} analyzed repos have no description, including ${names}. Their code is handling the introductions.`,
      SAVAGE: `${missingCount}/${analysis.descriptionsKnown.length} analyzed repos have no description. ${names} are relying on mind-reading as a documentation strategy.`,
      BRUTAL: `${missingCount} analyzed repos shipped without a description; ${names} are the clearest examples. The context is apparently a premium feature.`,
    }[intensity]
    categories.push({
      id: 'empty-descriptions',
      title: 'Empty repository descriptions',
      severity: missingCount / analysis.descriptionsKnown.length,
      evidence: `${missingCount} repositories have empty descriptions`,
      text,
    })
  }

  if (analysis.ambitiousNameRepos.length >= 2) {
    const names = analysis.ambitiousNameRepos
      .slice(0, 2)
      .map((repository) => `“${repository.name}”`)
      .join(' and ')
    const text = {
      MILD: `${names} sound like they have big plans. Your repository names are already cheering them on.`,
      SAVAGE: `${names} are carrying some ambitious names. The naming committee has clearly approved the roadmap.`,
      BRUTAL: `${names} promise a lot before the README gets a word in. The repo names have already shipped the keynote.`,
    }[intensity]
    categories.push({
      id: 'overambitious-projects',
      title: 'Overambitious project naming',
      severity: Math.min(1, analysis.ambitiousNameRepos.length / Math.max(2, analysis.names.length)),
      evidence: `${analysis.ambitiousNameRepos.length} names match ambitious-project markers`,
      text,
    })
  }

  const rankedCategories = categories
    .sort((a, b) => b.severity - a.severity || a.id.localeCompare(b.id))
  if (rankedCategories.length === 0) return []

  const start = variant % rankedCategories.length
  return [...rankedCategories.slice(start), ...rankedCategories.slice(0, start)]
    .slice(0, 3)
    .map(({ id, title, evidence, text }) => ({ id, title, evidence, text }))
}

function createHeadline(analysis, intensity, variant) {
  const handle = analysis.handle

  if (analysis.totalPublicRepos === 0) {
    return variant % 2 === 0
      ? `${handle} has no public repositories to inspect yet; the roast engine is keeping its best material in drafts.`
      : `${handle}'s public repository count is 0, so the roast is waiting for its first data point.`
  }

  if (analysis.missingDescriptionRepos.length > 0) {
    const count = analysis.missingDescriptionRepos.length
    const total = analysis.descriptionsKnown.length
    const options = {
      MILD: [
        `${handle}'s ${count} description-free repos are letting the code introduce itself.`,
        `${count} analyzed repos from ${handle} skipped the description; the source is doing the small talk.`,
      ],
      SAVAGE: [
        `${handle} brought ${count} description-free repos to a documentation review.`,
        `${count}/${total} analyzed repos from ${handle} have no description. The README is carrying the entire conversation.`,
      ],
      BRUTAL: [
        `${handle}'s ${count} description-free repos have chosen context-free deployment.`,
        `${count} analyzed repos from ${handle} shipped without a description. The project brief is apparently an oral tradition.`,
      ],
    }
    return options[intensity][variant % options[intensity].length]
  }

  if (analysis.staleRepos.length > 0) {
    const oldest = analysis.staleRepos
      .slice()
      .sort((a, b) => b.daysSincePush - a.daysSincePush)[0]
    const name = oldest.repository.name ? `“${oldest.repository.name}”` : 'A repository'
    const lastPushYear = new Date(oldest.pushedAt).getUTCFullYear()
    return variant % 2 === 0
      ? `${handle}'s ${name} last saw a push in ${lastPushYear}; it has entered the long-term memory branch.`
      : `${name} is the oldest-pushed repo in ${handle}'s data, last updated by a push in ${lastPushYear}. Its history has layers.`
  }

  if (analysis.topLanguageEntry && analysis.languageRepos >= 3) {
    const [language, count] = analysis.topLanguageEntry
    if (analysis.languages.size >= 3 && count / analysis.languageRepos < 0.65) {
      return variant % 2 === 0
        ? `${handle}'s ${analysis.languageRepos} language-tagged repos use ${analysis.languages.size} languages. The syntax highlighter is getting a world tour.`
        : `${analysis.languages.size} languages across ${analysis.languageRepos} repos for ${handle}; choosing one stack would have been too easy.`
    }
    return variant % 2 === 0
      ? `${handle}'s repositories speak ${analysis.languages.size} detected language${analysis.languages.size === 1 ? '' : 's'}; ${language} handles ${count} of them.`
      : `${language} appears in ${count} of ${analysis.languageRepos} language-tagged repos for ${handle}; the other syntaxes are sharing the keyboard.`
  }

  if (analysis.totalPublicRepos !== null) {
    return variant % 2 === 0
      ? `${handle} has ${formatCount(analysis.totalPublicRepos)} public repositories—and the metadata has stories to tell.`
      : `${formatCount(analysis.totalPublicRepos)} public repositories belong to ${handle}; the metadata has brought notes.`
  }

  if (analysis.analyzedRepoCount > 0) {
    return variant % 2 === 0
      ? `${handle} has ${analysis.analyzedRepoCount} repositories in the fetched sample; the available metadata is already doing the talking.`
      : `The fetched sample contains ${analysis.analyzedRepoCount} repositories for ${handle}; the evidence is small but it has opinions.`
  }

  return variant % 2 === 0
    ? `${handle} has kept the public repo data brief, so this roast sticks to what GitHub actually returned.`
    : `The public repository fields for ${handle} are sparse; this punchline is staying on the facts setting.`
}

function createClosing(analysis, intensity) {
  const handle = analysis.handle
  const repoCount = analysis.totalPublicRepos

  if (repoCount === 0) {
    return `${handle} has zero public repositories, so the repo-specific punchlines are on hold until there is something public to cite.`
  }

  if (analysis.analyzedRepoCount > 0) {
    const missingDescriptions = analysis.missingDescriptionRepos.length
    const totalStars = analysis.starRepos.length > 0
      ? `${formatCount(analysis.totalStars)} stars`
      : 'no available star totals'
    const messages = {
      MILD: `That's the report: ${analysis.analyzedRepoCount} repositories checked, ${missingDescriptions} missing descriptions, and ${totalStars}. All numbers came from GitHub; the jokes are ours.`,
      SAVAGE: `${analysis.analyzedRepoCount} repos checked, ${missingDescriptions} descriptions missing, ${totalStars}. Your next commit can update the data; the roast is already in version control.`,
      BRUTAL: `${analysis.analyzedRepoCount} repos, ${missingDescriptions} empty descriptions, ${totalStars}. The stats are GitHub's. The documentation gap is between you and the README.`,
    }
    return messages[intensity]
  }

  return `${handle} has no repository records in this response; the engine refuses to invent a punchline for missing data.`
}

export function generateRoast(
  account = {},
  { intensity = 'SAVAGE', variant = 0, now = new Date() } = {},
) {
  if (!ROAST_INTENSITIES.includes(intensity)) {
    throw new RangeError(`Unsupported roast intensity: ${intensity}`)
  }
  if (!Number.isInteger(variant) || variant < 0) {
    throw new RangeError('Roast variant must be a non-negative integer.')
  }

  const profile = account?.profile ?? {}
  const repositories = account?.repositories ?? []
  const analysis = analyzeGitHubData(profile, repositories, now)

  return {
    intensity,
    profileRoast: createProfileRoast(analysis, intensity, variant),
    headline: createHeadline(analysis, intensity, variant),
    observations: createObservations(analysis, intensity),
    categoryRoasts: createCategoryRoasts(analysis, intensity, variant),
    scores: analysis.scores,
    closing: createClosing(analysis, intensity),
    evidence: {
      handle: analysis.handle,
      totalPublicRepos: analysis.totalPublicRepos,
      analyzedRepoCount: analysis.analyzedRepoCount,
      totalStars: analysis.totalStars,
      totalForks: analysis.totalForks,
      languageCount: analysis.languages.size,
      missingDescriptionCount: analysis.missingDescriptionRepos.length,
      staleRepoCount: analysis.staleRepos.length,
    },
  }
}

export function formatRoastForSharing(roast) {
  const observations = roast.observations.map(
    (observation, index) => `${index + 1}. ${observation.text}`,
  )
  const categories = roast.categoryRoasts.map(
    (category) => `${category.title}: ${category.text}`,
  )
  const scores = roast.scores.map(
    (score) =>
      `${score.label}: ${score.value === null ? 'N/A' : `${score.value.toFixed(1)}/10`}`,
  )

  return [
    `RoastHub report for ${roast.evidence.handle}`,
    '',
    roast.headline,
    '',
    ...observations,
    '',
    ...categories,
    '',
    ...scores,
    '',
    roast.closing,
    '',
    'Entertainment only; scores describe public GitHub metadata, not developer skill.',
  ].join('\n')
}
