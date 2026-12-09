# LeoPad architecture

LeoPad is a multi-user web app (Next.js, Postgres). Each candidate's pipeline is: find jobs, rank them, tailor documents, apply, then track what comes back. Finding, ranking and manual application tracking are live; the rest is described here so new code lands in the right place.

```
company boards ──> refresh ──> jobs table (shared) ──> rank per user ──> matches table ──> dashboard
                                                                                │
                                                     applications table <── mark applied / status
                                                                                │
                     tailor resume + cover letter                     [planned] │
                     auto-apply                                       [planned] │
                     candidate inbox ──> reply tracker ─────────────────────────┘  [planned]
                     interview prep                                   [planned]
```

## Layout

| Path | Purpose |
|---|---|
| `src/app/` | Pages (`/`, `/profile`, `/dashboard`, `/applications`) and API routes under `src/app/api/`. |
| `src/components/` | Client components: sign-in form, profile form, match list, applications table. |
| `src/lib/sources.ts` | One parser per applicant tracking system (Greenhouse, Lever, Ashby), all producing `Job`. |
| `src/lib/data/boards.ts` | The company career boards LeoPad watches. |
| `src/lib/match.ts` | Pure matching logic: filters (title, US location), scoring (title, skills, seniority, freshness) and merging one role posted in several cities. |
| `src/lib/sponsorship.ts` | Reads what a posting says about visa sponsorship. |
| `src/lib/jobs.ts` | Refreshes stale boards in small batches under a database lock, and closes jobs that disappear from a board. |
| `src/lib/matches.ts` | Scores the shared jobs for one user and stores the result; recomputes when jobs or the profile change. |
| `src/lib/applications.ts` | Application statuses and repost detection. |
| `src/lib/resume.ts` | PDF text extraction and skill suggestions from a resume. |
| `src/lib/auth.ts`, `password.ts`, `http.ts` | Accounts, sessions, and the CSRF and sign-in checks every API route runs. |
| `src/lib/db.ts` | The only database module: Postgres when `DATABASE_URL` is set, a local PGlite folder otherwise. |
| `migrations/` | SQL migrations, applied at build time by `scripts/migrate.mjs`. Additive only. |
| `tests/` | Offline unit tests (`npm test`). |

## Data model

- `users`, `sessions`: email and scrypt password hash; sessions are random tokens stored as SHA-256 hashes, sent as an httpOnly cookie.
- `profiles`: one per user. `data` holds the search profile; `resume_text` holds the text of the uploaded resume (the PDF itself is not stored).
- `boards`, `jobs`: shared by all users. A board is refreshed when it is more than 6 hours old; refreshes are driven by signed-in users' dashboards, ten boards per request.
- `matches`, `match_runs`: each user's top 1,000 scored jobs and when they were computed.
- `applications`: one row per user and job, with status `saved`, `applied`, `interviewing`, `offer`, `rejected` or `skipped`.

## Duplicate protection

Marking a job as applied is refused (with an override) when the user already applied to the same company and normalized title under a different posting in the last 180 days, which is what a repost looks like. Reposts of roles already applied to are hidden from the "To review" list and labeled elsewhere. Planned additions for auto-apply: a per-company limit per 30 days, and pausing a company while the candidate interviews there.

## Access

Sign-up needs the `INVITE_CODE` secret once deployed (any code works locally). Every API route checks `Sec-Fetch-Site` (or `Origin`) and the session, and every query is scoped to the signed-in user.

## Candidate profile rules

The profile is the single source of truth about a candidate. Every generated resume, cover letter and form answer must trace back to it. Tailoring may reorder, shorten and reword, but never add employers, titles, numbers or skills the profile doesn't contain.

## Planned stages

### Tailoring

Per target role (for example Product Owner versus Finance Systems Analyst), generate a resume and cover letter from the profile and the job description with an LLM (`XAI_API_KEY`), shown for review before use.

### Candidate inbox

Each candidate gets an application address on a LeoPad domain, used on every application. Mail arrives through an inbound email provider as webhooks. The reply tracker matches each message to an application, classifies it (confirmation, verification code, assessment, interview, rejection, offer), updates the application, and notifies the candidate. Verification codes are consumed by the apply stage for portals that require an account.

### Apply

Greenhouse, Lever and Ashby forms first, through a headless browser, with an optional review step before submit. Portals that need per-employer accounts (Workday, iCIMS, Taleo) come later. Work authorization and sponsorship answers always come straight from the profile.
