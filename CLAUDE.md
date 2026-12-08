# CLAUDE.md

## Site summary

`README.md` has a section between `<!-- site-summary:start -->` and `<!-- site-summary:end -->`. A daily job copies it onto this project's card on https://patmendus.com, so it is the public description of the project.

Whenever a change adds, removes or noticeably changes something a user can see or do (a feature, the platforms it runs on, how to get or install it, the main tech), update that section in the same change:

- First line: one sentence saying what the project is, at most 160 characters.
- Then 1 to 6 bullets, one short sentence each, on what it does for the person using it. Lead with the most important.
- Plain text. Links and bold are stripped on the site, and nothing may follow the bullets inside the markers.
- Describe what is on `main` now, not plans.

The `Site summary` workflow checks the section's format on every pull request (`node sync-summaries.mjs --check README.md`, from the site repo's `scripts/`).

## Screenshot

`docs/screenshot.jpg` is retaken from the live app by the `Screenshot` workflow after each deploy and release, and shown in the README and on this project's card on https://patmendus.com. Don't edit it by hand; run the workflow from the Actions tab to refresh it.

## Offline cache

`sw.js` precaches the app shell. When you add a file under `js/` (or another file the page needs at startup), add it to `PRECACHE` there; `tests/e2e/offline.spec.js` fails if the app can't start offline. If you add a third-party host, also add it to the Content-Security-Policy in `index.html`.

## Tests

`npx eslint .`, `python -m unittest discover -s tests`, `npm run test:rules` and `npm run test:e2e` (both need Java 21; they start the Firebase emulators). All run in the `Checks` workflow on every pull request.
