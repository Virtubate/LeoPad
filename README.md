# LeoPad

LeoPad is a job-search platform. Each user uploads a resume and sets the roles they want; LeoPad watches the career pages of over 260 companies, scores every opening against that profile, has AI review the best matches against the resume, and applies to the good fits on its own: it tailors the resume and writes a cover letter for each posting, answers the form's questions, submits, and reads the replies. It tracks applications so nobody applies to the same role twice. See [docs/architecture.md](docs/architecture.md).

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000, data kept in .pglite/ (or the database in .env.local)
npm test           # unit tests
npm run typecheck
npm run lint
```

Locally the invite code is `local`, application answers are encrypted with a random key kept in `.leopad-local-key`, and the database is a PGlite folder, so no setup is needed. Sign up, upload a PDF resume, save the profile, and the dashboard collects jobs on first load (about 10 seconds).

## Deployment

- `cursor-app.json` asks the host for a Postgres database, which arrives as `DATABASE_URL`. `npm run build` applies `migrations/` after the Next.js build.
- Set `LEOPAD_LIVE=1` on the production deployment only. Without it LeoPad fills application forms but never submits them, sends no email, and refuses to use a production database, which is what every test copy should do.
- Set the `INVITE_CODE` secret; sign-ups are closed without it.
- Set `LEOPAD_ENCRYPTION_KEY` to a random string (at least 8 characters; longer is better); the application profile, saved answers and the inbox password are encrypted with it and can't be saved without it. Don't change it later, or they become unreadable.
- Set `OPENROUTER_API_KEY` for resume tailoring, and optionally `OPENROUTER_MODEL` (default `x-ai/grok-4.7`) and `OPENROUTER_REVIEW_MODEL` for the title screen and fit reviews (default `anthropic/claude-haiku-5.5`).
- Optionally set `GEOAPIFY_API_KEY` for address autocomplete in onboarding and Settings (free tier: 3,000 lookups a day).
- Set `BROWSERBASE_API_KEY` for auto-apply; LeoPad fills forms in a Browserbase cloud browser. Locally it uses Playwright's Chromium instead (`npx playwright-core install chromium`).
- Optionally set `YESCAPTCHA_API_KEY`: when Ashby or Greenhouse shows the automated browser a picture test, YesCaptcha answers it, and Lever applications can be tried (see "Captcha service stand-by" and "Lever trial" in `docs/architecture.md`).
- Set `CRON_SECRET` and have a scheduler (for example cron-job.org) make two calls with `Authorization: Bearer <CRON_SECRET>`:
  - `POST /api/cron/run?task=discover` every 30 minutes: refreshes stale company boards, re-ranks matches and reviews new top matches for every user with auto-apply on, so nobody has to open the dashboard.
  - `POST /api/cron/run` every 10 to 15 minutes: checks every connected inbox, emails each job's new unanswered form questions to the user in one email, and sends one application (moving on to the next job when one can't be sent).
  - Both answer `202` at once and do the work afterwards (results go to the Vercel logs as `cron discover:` / `cron apply:`), because schedulers such as cron-job.org stop waiting after 30 seconds. Add `&wait=1` (or `?wait=1`) to wait for the result instead.

## Adding companies

Add an entry to `src/lib/jobs/boards.ts` with the slug from the company's careers URL: `boards.greenhouse.io/<slug>`, `jobs.ashbyhq.com/<slug>` or `jobs.lever.co/<slug>`.
