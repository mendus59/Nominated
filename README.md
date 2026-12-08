# Nominated: an Academy Award film tracker

<!-- site-summary:start -->
<!-- This section is this project's card on https://patmendus.com and is copied there daily.
     Keep it true of what's on main: one plain-text summary line (max 160 characters), then 1-6 short bullets.
     See CLAUDE.md ("Site summary"). -->
Track every Academy Award–nominated film you've seen.

- All 5,264 nominated films and 10,876 nominations since the 1st Academy Awards, with filters by person, category, genre and year.
- Mark films seen, rate and review them, keep a want-to-see list, and see your progress through each award category's winners.
- Start an Oscar watch party pool that anyone can join by link, pick each category's winner, and watch scores update live on Oscar night, or replay any past year.
- Import your watched films, ratings and reviews from a Letterboxd export, and download a CSV to import back into Letterboxd.
- Add friends to compare lists and find a film neither of you has seen.
- Install it as an app on your phone or computer, and browse every film offline.
<!-- site-summary:end -->

<!-- site-screenshot: docs/screenshot.jpg -->
![Screenshot of Nominated](docs/screenshot.jpg)

Track every Academy Award–nominated film you've seen, rate and review them, and find something to watch with friends.

- **Every nominated film.** 5,264 films and 10,876 nominations from the 1st Academy Awards (1927/28) through the 98th (2025 films), including every film an actor was nominated for. Winners are labeled 🏆.
- **Browse and filter** by title or person (actor, director, songwriter), award category, genre, award year range, and winner or nominee. Pick any number of categories and genres: within each filter it's "any of", and filters combine with each other. When categories are selected, only wins in those categories are highlighted in gold. Sort by year, title, award category, genre, number of nominations or wins, runtime, or rating.
- **Two layouts.** Cards show details and award tags. Compact shows one line per film, grouped under a header for each award year when sorted by year.
- **Accounts** (Google or email/password). Mark films as seen, rate them 1–5 stars, and write short reviews of up to 500 characters. You can delete your account and everything stored with it from Settings.
- **Want to see.** Add films to a want-to-see list from their details. Browse can show just that list (*My status → Want to see*), My Movies lists it, and marking a film seen takes it off.
- **Progress.** My Movies shows how many winners and nominees you've seen in every award category, with a link to the winners you haven't seen yet. Friends' profiles show theirs.
- **Offline and installable.** After one visit the site opens and browses offline, and browsers offer to install it as an app. Signing in and saving need a connection. See `sw.js`: every request is network-first, so online visitors always get the latest data.
- **Settings.** Each user can save a default search (e.g. Best Picture winners only, oldest first) and a default layout. These apply whenever they open the site, on any device.
- **Letterboxd.** In Settings, import a Letterboxd data export (the ZIP or its CSVs) to mark nominated films as seen and bring in ratings and reviews, or download your list as a CSV for Letterboxd's importer. See [Letterboxd import and export](#letterboxd-import-and-export).
- **Watch party pools.** On the Pools page, start a pool for the next ceremony and share its invite link. Anyone signed in can join with the link; they don't need to be friends, unless the organizer makes the pool friends only. Once nominations are announced, each member picks a winner in every category. The organizer sets the points per category (defaults: Best Picture 10, Director 7, acting 6, screenplays 5, feature categories 4, shorts 2, everything else 3) and chooses whether picks lock category by category as winners are announced or all at once when the show starts. Picks stay private until the show starts, then everyone's are shown, and standings update live as winners come in. Print a one-page ballot (blank or with your picks), or save it as a PDF from the print dialog. Pools can also **replay any earlier ceremony**: with the real winners shown, members pick who they think *should* have won; with them hidden, it's a guessing game. The organizer reveals the results when everyone's done, and each category shows the pool's favorite. See [Watch party pools](#watch-party-pools).
- **Friends.** Add a friend by email. The request appears as a *Pending Request* you can cancel. If the email belongs to an account, that person gets a 🔔 notification and can **Accept** or **Cancel** it. The app never reveals whether an email has an account. Friends can see each other's seen films, ratings and reviews, and compare lists: films you've *both* seen, films *neither* of you has seen ("pick a film together"), and so on.

It's a static site (plain HTML/CSS/JS with no build step) hosted on **GitHub Pages**, with **Firebase** Authentication and Cloud Firestore for users and data.

## Project layout

```
.env.example            Template for the git-ignored .env (TMDB token)
index.html              App shell
css/styles.css          Styles (light and dark mode)
js/app.js               Entry point: loads data, starts the router and auth
js/state.js             App state, default filters, sort options
js/util.js              DOM and formatting helpers
js/data.js              Loads movies.json, schedule.json and synopses
js/filters.js           Filtering, sorting and the shared filter controls
js/router.js            Hash routes (#/browse, #/friends, #/pools, #/pool/…, #/join/…, #/me, #/settings, #/user/…)
js/header.js            Header: sign-in button, avatar, request badge
js/browse.js            Browse page: cards and compact lists, friend comparison
js/details.js           Film details dialog: seen, rating, review, friends' takes
js/auth-modal.js        Sign-in and sign-up dialog
js/friends.js           Friends page: requests, friend list
js/profiles.js          My Movies and friend profile pages
js/settings.js          Settings page
js/pools.js             Watch party pools: create, join by link, ballot, standings, organizer settings
js/ballot.js            Ballots from movies.json: nominees, default points, closed categories, scores
js/print-ballot.js      One-page printable ballot
js/session.js           Reacts to sign-in/out and keeps live Firestore data in state
js/live.js              Upcoming-awards banner and live updates on announcement days
js/firebase.js          Firebase Auth + Firestore calls
js/letterboxd.js        Letterboxd import (export ZIP/CSV) and export (Letterboxd import CSV)
js/firebase-config.js   ← your Firebase project settings go here
sw.js                   Service worker: offline browsing (add new js/ modules to its PRECACHE list)
manifest.webmanifest    App name and icons for installing (icons/)
data/movies.json        Generated film and nomination data
scripts/build_movies.py Regenerates data/movies.json
scripts/fetch_tmdb.py   Adds TMDB posters + synopses (cached in scripts/posters.json, scripts/synopses.json)
data/synopses/          Film synopses, split into 100 small files loaded on demand
scripts/automation.py   Yearly jobs: dates, nominations, live winners (with wiki_awards.py, resolve_ids.py)
scripts/live/           Nominations/winners scraped by the automation
data/schedule.json      Upcoming dates + automation progress (also drives the banner)
firestore.rules         Firestore security rules
firebase.json           Firebase CLI config (points at firestore.rules)
.firebaserc             Firebase project id for the CLI
.github/workflows/      GitHub Actions: deploy site to Pages, deploy Firestore rules
```

## 1. Set up Firebase (about 10 minutes)

1. Go to <https://console.firebase.google.com>, click **Add project** and create one. Google Analytics is optional.
2. **Register a web app:** Project overview → the `</>` (Web) icon → give it a nickname → **Register app**. You don't need Firebase Hosting. Copy the `firebaseConfig` values it shows into [`js/firebase-config.js`](js/firebase-config.js).
   These values are safe to commit. They identify the project, and access is enforced by the security rules.
3. **Turn on sign-in methods:** Build → **Authentication** → Get started → Sign-in method:
   - Enable **Email/Password**.
   - Enable **Google** and pick a support email.
4. **Authorize your domain:** Authentication → Settings → **Authorized domains** → Add domain → `patmendus.com`.
   (`localhost` is already there for local testing.)
5. **Create the database:** Build → **Firestore Database** → Create database → choose a location → start in **production mode**.
6. **Publish the security rules:** in Firestore → **Rules**, replace the contents with [`firestore.rules`](firestore.rules) and click **Publish**.
   Or, with the Firebase CLI: `firebase deploy --only firestore:rules`, or automatically through GitHub Actions (see below).
   `tests/rules/firestore.test.js` checks every rule below on the emulator (`npm run test:rules`), and runs on every pull request.

The rules make sure that:
- only you can change your own seen list, ratings and reviews;
- only you and your accepted friends can read them;
- your settings are private to you;
- a friendship can only be created by the person accepting a pending friend request;
- friend requests are addressed to an email and can only be seen by the sender and by an account that has **verified** that email. Sending a request never reveals whether the email has an account, and there is no user search or directory;
- profiles (name and photo) can be read one at a time by id but not listed, and photos must be Google profile images;
- timestamps (`updatedAt`, `since`, `createdAt`) are always the server's time, so they can't be backdated.

Email/password users get a verification email at sign-up and must click it before sending or receiving friend requests; Google accounts are verified already. Firebase sends the email using its default template, which you can customise under **Authentication → Templates**.

### App Check (recommended)

The Firebase config is public, so anyone could script requests against your Firestore quota (50,000 free reads a day for the whole project). App Check makes Firebase accept requests only from this site.

1. Firebase console → **App Check** → **Apps** → your web app → **reCAPTCHA Enterprise**. Follow the link to create a key for `patmendus.com` (and `localhost` if you like), and paste the site key into the console.
2. Put the same site key in `appCheckSiteKey` in [`js/firebase-config.js`](js/firebase-config.js) and deploy.
3. Watch **App Check → APIs → Cloud Firestore / Authentication** for a few days. Once almost all requests show as verified, click **Enforce** for each.

Also worth setting: Google Cloud console → **Billing → Budgets & alerts**, a small budget with email alerts, in case the project is ever moved off the free plan.

The page's Content-Security-Policy (in `index.html`) already allows reCAPTCHA. If you add another third-party service, add its hosts there too; the browser tests fail on any CSP violation.

## 2. Publish with GitHub Actions

Deployment is automated by two workflows in [`.github/workflows/`](.github/workflows):

| Workflow | Runs when | What it does |
|---|---|---|
| `deploy-pages.yml` | every push to `main`, or manually | Checks that `data/movies.json` is valid, copies the site files (`index.html`, `css/`, `js/`, `data/`) into an artifact, and publishes it to GitHub Pages |
| `deploy-firestore-rules.yml` | a push to `main` that changes `firestore.rules`, `firebase.json` or `.firebaserc`, or manually | Deploys the security rules to the Firebase project in `.firebaserc` |

### One-time setup

1. **Turn on Pages via Actions:** on GitHub go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
2. Push to `main`. Watch the run in the **Actions** tab. When it finishes, the site is live at **https://patmendus.com/Nominated/**.
3. *(Optional)* **Deploy Firestore rules automatically.** Until this is set up, the rules workflow skips itself with a notice, and you publish rules by hand in the Firebase console.
   1. In the [Google Cloud console](https://console.cloud.google.com/iam-admin/serviceaccounts?project=academy-award-tracker), create a service account (e.g. `github-rules-deployer`). Give it the **Firebase Rules Admin** and **Service Usage Consumer** roles.
   2. Open the service account → **Keys → Add key → Create new key → JSON**, which downloads a file.
   3. On GitHub, go to **Settings → Secrets and variables → Actions → New repository secret**. Set Name to `FIREBASE_SERVICE_ACCOUNT` and Value to the entire contents of that JSON file. Then delete the downloaded file.
   4. Run **Actions → Deploy Firestore rules → Run workflow** once to confirm it works.

You can re-run either workflow at any time from the Actions tab (**Run workflow**).

## Lint and tests

The site has no build step; `package.json` holds dev tooling only.

```bash
npm install
npx eslint .                 # JavaScript
pipx run ruff check scripts tests  # Python (or: pip install ruff)
python -m unittest discover -s tests   # offline tests: Wikipedia parser and automation timing
python tests/live_check.py             # live: scrape the last two ceremonies and compare with movies.json
npm run test:rules                     # Firestore security rules on the emulator (needs Java 21)
npm run test:e2e                       # browser tests against local Firebase emulators (needs Java 21)
```

`tests/live_check.py` also runs weekly and on scraper changes (the `Scraper live check` workflow), so a Wikipedia layout change shows up before nominations morning.

The `Checks` workflow runs both on every pull request. Actions are pinned to commit SHAs, and Dependabot proposes updates monthly.

## Run locally

The app uses ES modules and `fetch`, so it must be served over HTTP rather than opened as a file:

```bash
python -m http.server 8000
# open http://localhost:8000
```

To try account features without touching the real Firebase project, run `npm run emulators` in another terminal and open <http://localhost:8000/?emulators>. Accounts and data then live in the local emulators and disappear when they stop.

Without a Firebase config you can still browse and filter every film. Account features show a notice.

## Updating the film data

`data/movies.json` is generated from two free sources:

- **Nominations:** [DLu/oscar_data](https://github.com/DLu/oscar_data), which includes an IMDb ID for every nominated film.
- **Genres and runtimes:** [IMDb non-commercial datasets](https://developer.imdb.com/non-commercial-datasets/) (`title.basics.tsv.gz`, about 230 MB, cached in `scripts/.cache/`).

After each Oscars ceremony, once oscar_data has been updated:

```bash
python scripts/build_movies.py --refresh
git add data/movies.json && git commit -m "Update Oscar data" && git push
```

The push triggers the Pages workflow, which publishes the new data.

Notes on the data:
- Scientific & Technical awards are left out because they honor technologies rather than films.
- When one nomination covered several films (common in the early years, e.g. Janet Gaynor's Best Actress win for *7th Heaven*, *Street Angel* and *Sunrise*), every one of those films is listed with that nomination.
- The "award year" is the film-eligibility year (the ceremony is held the following year).

## Yearly automation

Three GitHub Actions workflows keep the site current each awards season with no manual work. All three read and update [`data/schedule.json`](data/schedule.json), which holds each ceremony's dates and what has been captured so far. The site's top banner reads the same file.

| Workflow | When it runs | What it does |
|---|---|---|
| **Awards: check dates** (`awards-dates.yml`) | Daily from the day after the ceremony through May 31, then the 1st of each month | Reads the next ceremony's **nominations announcement** and **ceremony** dates from the "Key dates" table of its Wikipedia article and saves them. The Academy usually announces them in mid-to-late April, so daily checks catch them within a day; May 1 is covered. Monthly runs pick up any later date changes. If the dates still aren't known by June 1, it opens a GitHub issue. |
| **Awards: nominations** (`awards-nominations.yml`) | Hourly, Jan 10 – Feb 15; does nothing outside the window | From the announcement time (5:30 a.m. PT by default) it fetches every category and nominee: film, people, character or song, and country. It matches each film to IMDb (via Wikidata, then TMDB, then IMDb's own data) and runs the **full** data build, so new nominees get genres, runtime and posters like every other film, plus anything the build adds in future. It retries hourly for 24 hours until every category and film is captured. If something is still missing, it publishes what it has and opens an issue. |
| **Awards: winners** (`awards-winners.yml`) | Hourly, Feb – May; does nothing outside the window | From an hour before the ceremony (4 p.m. PT by default), one job checks Wikipedia every minute and redeploys the site each time new winners are confirmed. The site shows them within a few minutes. A winner is published only after it has appeared on two checks in a row, which guards against brief vandal edits. The job doesn't stop until every category has a winner; if GitHub's 6-hour job limit hits first, the next hourly run continues. It opens an issue if winners are still incomplete 12 hours after the ceremony. |
| **Keep scheduled workflows enabled** (`keepalive.yml`) | Monthly | GitHub switches off scheduled workflows after 60 quiet days; this keeps them on between seasons. |

**How live data fits in.** Scraped results are saved to `scripts/live/<ceremony>.json`. `build_movies.py` uses them for a ceremony that [DLu/oscar_data](https://github.com/DLu/oscar_data) doesn't have yet, or has fewer winners for. Once that curated dataset catches up, it takes over again. On nominations morning and ceremony night the site checks for new data every 90 seconds and updates in place. The banner switches to "Nominations announced today" or "Live now".

**One-time setup:**
1. Add your TMDB token as a repository secret: **Settings → Secrets and variables → Actions → New repository secret**, named `TMDB_READ_ACCESS_TOKEN`. It's used for posters and for matching films to IMDb.
2. Pages must deploy via Actions (see above). The jobs push data commits to `main` and then trigger the deploy. If you add branch protection to `main`, allow GitHub Actions to push.

**Manual runs and fixes:**
- Every workflow has **Run workflow** on the Actions tab. For nominations or winners you can enter a ceremony number and tick **force** to run immediately, outside the scheduled window.
- To correct dates or announcement times, edit `data/schedule.json`. Times are Pacific and optional: `"nominationsTime": "05:30"`, `"ceremonyTime": "16:00"`. The `nominationsAt` and `ceremonyAt` fields are calculated automatically.
- To re-run a step that already finished, clear `nominationsCaptured` or `winnersComplete` for that ceremony.
- Locally, `python scripts/automation.py dates|nominations|winners` writes files without committing. Add `--now 2027-01-21T14:00Z` to pretend it's another time, and `--force --edition 99` to skip the time checks.

## Posters and synopses (TMDB)

Cards and the film details dialog show posters from [TMDB](https://www.themoviedb.org/); films without one get a lettered placeholder. Clicking a film also shows its synopsis (TMDB's overview). Synopses are stored in `data/synopses/00.json` to `99.json`, grouped by the last two digits of the IMDb id (about 14 KB each). The site downloads only the one file it needs when you open a film, so the initial page load stays the same size.

To fetch posters and synopses (needed once; the yearly automation then handles new nominees):

1. Create a free TMDB account. Under **Settings → API**, request an API key (choose "Personal"/non-commercial use).
2. Copy the **API Read Access Token** (the long one) into the `.env` file at the repo root. If it doesn't exist, copy `.env.example` to `.env` first:

   ```
   TMDB_READ_ACCESS_TOKEN=eyJ...
   ```

   `.env` is listed in `.gitignore`, so it stays on your machine. An environment variable with the same name takes priority over the file.
3. Run:

   ```bash
   python scripts/fetch_tmdb.py
   ```

   This looks up every film by IMDb ID (a few minutes for about 5,300 films) and caches the results in `scripts/posters.json` and `scripts/synopses.json`. It also writes the poster paths into `data/movies.json` and the synopsis files into `data/synopses/`.
4. Commit `scripts/posters.json`, `scripts/synopses.json`, `data/movies.json` and `data/synopses/`.

Later runs only look up films that aren't in the cache. Add `--retry-missing` to re-check films that had no poster or synopsis. `build_movies.py` re-applies cached posters automatically, so rebuilding the data doesn't need the token.

Never commit `.env`. Only poster paths are stored; images load directly from TMDB's image server. TMDB's terms require attribution, which is in the site footer ("This product uses the TMDB API but is not endorsed or certified by TMDB"). Their [logo guidelines](https://www.themoviedb.org/about/logos-attribution) also ask for one of the TMDB logos; download one there and add it next to the footer credit. TMDB is free for non-commercial use; a commercial app needs a commercial agreement with TMDB.

## Comparing with friends (and why it's capped at 5)

On Browse, **Compare with friends** lets you pick up to **5** friends. Each card then shows which of them have seen the film, with their ratings. The **Show films** filter switches to group wording: none of us has seen it, we've all seen it, at least one of them has but I haven't, I've seen it but none of them have. There's also a **Friends' rating** sort, using the average of the selected friends' ratings.

**What it costs.** A friend's seen list is one Firestore document per film they've marked. Loading it costs one read per document, at least a few dozen and at most 5,264 (every film). Firebase's free tier is **50,000 reads per day for the whole project**, shared by all users.

| Friends compared | Typical lists (~300 films each) | Heavy users (~1,500 each) | Theoretical maximum (5,264 each) |
|---|---|---|---|
| 1 | 300 reads | 1,500 | 5,264 |
| 5 (the cap) | 1,500 | 7,500 | 26,320 |
| 20 | 6,000 | 30,000 | 105,280 |

- **Reads are the real limit.** Filtering in the browser is cheap: even 20 friends across 5,264 films is about 100,000 in-memory lookups, which takes milliseconds.
- **Readability matters too.** Each compared friend adds a mark to every card, and beyond about five the cards become hard to read.
- **Five keeps both in check.** A typical comparison stays near 1,500 reads, and even five heavy users fit within one day's free tier.

**How reads are kept low:**
- **Load on demand:** friends' lists are never loaded just by opening the site. A list loads only when you select that friend to compare, or open their profile. It's read once, not streamed, and reused for 10 minutes.
- **Single-film lookups:** in a film's details, takes from friends already loaded appear immediately. A **Check N other friends** button looks up the rest for that one film only, at one read per friend.
- **Friends page:** the "N films seen · N in common" stats appear for friends whose list is already loaded.

The cap is set by `MAX_COMPARE` in [`js/app.js`](js/app.js). Firestore rules can't limit how many friends' lists a client reads, but they still ensure people only ever read lists of accounts that have accepted them as friends.

## Watch party pools

A pool is for one ceremony (the next one in `data/schedule.json`). It can be created as soon as the dates are known; voting opens when that year's nominees appear in `movies.json` (the nominations automation adds them that morning).

- **Joining.** The invite link is `#/join/{code}`, where the code is 128 random bits. `poolInvites/{code}` tells a signed-in visitor which pool it is; joining writes their membership, which the rules accept only with the pool's current code. The organizer can replace the link, which stops the old one working for anyone who hasn't joined yet. A **friends-only** pool also requires the joiner to be the organizer's friend (checked by the rules against `users/{owner}/friends`); people already in stay in if it's switched on later. Members only see each other's display names, not emails or film lists.
- **Locking picks, enforced by the Firestore rules.** In the default mode, a category closes when its winner is announced: once the show has started, the first member's app that sees a winner in `movies.json` adds the category to the pool's `closed` list, and the rules then refuse any change to that pick. Categories can't be reopened. In the "lock at showtime" mode, the rules refuse every pick change once the show starts. Winners reach `movies.json` a few minutes after they're announced, so the showtime mode is the strictest choice.
- **Privacy.** Until the show starts, the rules let members read only their own picks (others see a "N/24 picked" count). After that everyone's picks are visible.
- **Earlier years.** A replay pool (`past: true`) works like the showtime mode with `locksAt` set far ahead. *Reveal results* sets `locksAt` to the server's time, which locks every pick and makes them readable, exactly as if the show had started. `showWinners` decides whether the ballot marks the real winners before then.
- **Points.** The organizer sets 0–50 points per category, starting from the defaults above, and can't change them (or the mode) once the show has started. Scores are worked out in the browser from the winners in `movies.json`.
- **Printing.** *Print my picks* / *Print blank ballot* lay out every category in three columns, shrink the text until it fits one Letter or A4 page, and open the print dialog, where *Save as PDF* makes a one-page PDF.
- **Reads.** Opening a pool costs about 1 + 2 × members reads, and is reused for a minute (the ↻ Refresh button reloads it). Scores and closed categories update from `movies.json` without extra reads, so a 10-person party on Oscar night stays in the low hundreds of reads.

## Letterboxd import and export

Letterboxd's API is by application only and has no public write access, so sync goes through files, all handled in the browser:

- **From Letterboxd:** export your data at letterboxd.com/settings/data, then choose the ZIP (or its `watched.csv`, `ratings.csv`, `reviews.csv`, `diary.csv`) in Settings. Exports have no IMDb ids, so films are matched by title and year (a year either side is allowed; ambiguous titles are skipped). Matched films are marked seen; ratings come from `ratings.csv` (falling back to the latest diary rating) with half stars rounded up to whole stars; the most recent review is kept, as plain text, shortened to 500 characters if needed. By default existing ratings and reviews aren't replaced, and nothing is ever unmarked. A preview shows what will change first, and writes are batched (one write per changed film, no extra reads).
- **To Letterboxd:** *Download CSV for Letterboxd* writes `imdbID, Title, Year, Rating, Review` for every seen film, split into files under Letterboxd's 1 MB limit, for upload at letterboxd.com/import. Reviews are optional, since Letterboxd adds each imported review as a new one.
- **Not included:** an automatic pull from the public Letterboxd RSS feed. The feed can't be read by a browser on another site (no CORS headers), so it would need a server or proxy, which this static site doesn't have.

## Firestore data model

| Path | Contents | Who can read |
|---|---|---|
| `profiles/{uid}` | `displayName`, `nameLower`, `photoURL` | any signed-in user, one at a time by id (not listable) |
| `users/{uid}/movies/{imdbId}` | `seen`, `rating` (0–5), `review` (≤500 chars), `want` (on the want-to-see list; stored only while true), `updatedAt` | the user and their friends |
| `users/{uid}/friends/{friendUid}` | `since` | the two friends |
| `users/{uid}/settings/prefs` | `filters` (default category, genre, result, years, status, sort), `layout` (`cards`/`compact`) | the user only |
| `friendRequests/{fromUid}_{toEmail}` | `from`, `fromEmail`, `toEmail`, `createdAt` | the sender, and an account with that verified email |
| `pools/{poolId}` | `owner`, `name`, `edition`, `points` (per category), `mode` (`live`/`start`), `locksAt` (show start), `closed` (categories), `invite`, `friendsOnly`, `past`, `showWinners`, `createdAt` | pool members |
| `pools/{poolId}/members/{uid}` | `displayName`, `code`, `picked` (count), `joinedAt` | pool members |
| `pools/{poolId}/votes/{uid}` | `picks` (category → nominee), `updatedAt` | the member; everyone in the pool once the show starts |
| `poolInvites/{code}` | `pool`, `name`, `ownerName`, `edition`, `friendsOnly`, `past` | any signed-in user, by code only (not listable) |
| `users/{uid}/pools/{poolId}` | `name`, `edition`, `past`, `joinedAt` (the user's list of pools) | the user only |

## Design and trademarks

The visual style (white and charcoal surfaces, gold accents, a burgundy top strip, uppercase letter-spaced type) is an original design built from general styling choices. It uses no logos, artwork, photography, page text or fonts from any other site.

- **Typeface:** [Jost](https://fonts.google.com/specimen/Jost), licensed under the SIL Open Font License.
- **Icons:** standard Unicode emoji only (🏆 ★ 👁 🎲). No statuette imagery is used.
- **Name:** "Nominated" deliberately avoids the Academy's marks.

"Oscar®," "Oscars®," "Academy Awards®" and the Oscar® statuette are registered trademarks and service marks of the Academy of Motion Picture Arts and Sciences. This project is not affiliated with, sponsored by or endorsed by the Academy. The marks are used only to describe the awards and their nominees, and the site footer carries this notice. If you rename or rebrand the app, keep the name and logo free of those marks.
