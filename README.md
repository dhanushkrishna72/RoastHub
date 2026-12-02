# RoastHub

RoastHub turns public GitHub profile and repository metadata into playful roasts
and an evidence-based repository presentation audit. Audit scores are
entertainment and portfolio-presentation signals, not measures of developer
ability. Repositories are never archived or deleted automatically.

## Run locally

```sh
npm ci
npm run dev
```

The app uses the public GitHub REST API directly from the browser. No token or
backend is required. Anonymous GitHub API rate limits may restrict how many
repositories can be audited at once.

## Verify changes

```sh
npm test
npm run lint
npm run build
```

## GitHub Pages deployment

Build the site into the `docs` directory:

```sh
GITHUB_ACTIONS=true npm run build -- --outDir docs
```

Commit and push the generated `docs` directory, then choose **Deploy from a
branch**, `main`, and `/docs` in the repository's Pages settings. The Vite base
path is configured for the `RoastHub` project repository.
