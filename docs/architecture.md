# LeoPad architecture

LeoPad is a multi-user web app (Next.js, Postgres). Each candidate's pipeline is: find jobs, rank them, tailor documents, apply, then track what comes back. Finding, ranking, resume tailoring and manual application tracking are live; the rest is described here so new code lands in the right place.

```
company boards ──> refresh ──> jobs table (shared) ──> rank per user ──> matches table ──> dashboard
                                                                                │
                                                     applications table <── mark applied / status
                                                                                │
                     tailor resume + cover letter (/tailor/[key])               │
                     auto-apply                                       [planned] │
                     candidate inbox ──> reply tracker ─────────────────────────┘  [planned]
                     interview prep                                   [planned]
```

## Layout

| Path | Purpose |
|---|---|
| `src/app/` | Pages (`/`, `/onboarding`, `/settings`, `/dashboard` (Jobs), `/applications`, `/inbox`, `/activity`, `/boards`, `/tailor/[key]`) and API routes under `src/app/api/`. `/profile` and `/application-profile` redirect to `/settings`. Signed-in pages share a top bar (Jobs / Applications / Inbox / Activity tabs, settings menu) and the agent panel on the right (`AgentPanel`, data from `agent-status.ts`): an on/off switch, pause until tomorrow, daily limit and fit, send next now, skip from Up next, open questions answered inline, and the "Ask LeoPad" box. |
| `src/lib/settings.ts` | One settings model over two stores: facts entered once on the application profile (name, years, sponsorship, work modes, target pay) are copied into the search profile by `syncSearchProfile`, so matching and form filling never disagree. `POST /api/settings` saves both (autosaved by `SettingsView` and each `Onboarding` step). |
| `src/lib/agent-commands.ts`, `agent-ask.ts` | "Ask LeoPad": the model turns a typed instruction into actions from a fixed list (on/off, limit, fit, pause, resume, send now, skip a company, titles, hidden words, locations, minimum pay); `parseAgentPlan` drops anything unknown or out of range, and `runActions` carries them out. |
| `src/lib/address.ts`, `/api/address` | Address autocomplete through Geoapify (`GEOAPIFY_API_KEY`, server side only, 200 lookups per user per day). Without a key the address fields are typed by hand. |
| `src/components/` | Client components: sign-in form, profile form, job cards (`MatchList`: verdict-colored cards, details drawer, Apply now for Greenhouse jobs, Auto-apply top 3 via `/api/apply/top`), applications table, tailored resume view. |
| `src/lib/sources.ts` | One parser per applicant tracking system (Greenhouse, Lever, Ashby), all producing `Job`. |
| `src/lib/data/boards.ts` | The company career boards LeoPad watches. |
| `src/lib/match.ts` | Pure matching logic: filters (title, US location), scoring (title, skills, seniority, freshness) and merging one role posted in several cities. |
| `src/lib/sponsorship.ts` | Reads what a posting says about visa sponsorship. |
| `src/lib/jobs.ts` | Refreshes stale boards in small batches under a database lock, and closes jobs that disappear from a board. |
| `src/lib/matches.ts` | Scores the shared jobs for one user and stores the result; recomputes when jobs or the profile change. |
| `src/lib/applications.ts` | Application statuses and repost detection. |
| `src/lib/tailor.ts` | Tailoring prompt, reply validation, the word-for-word check against the resume, and the check for numbers that aren't in the resume. |
| `src/lib/resume-pdf.ts` | Renders the tailored resume and cover letter as PDFs (Carlito, a Calibri-metric font in `assets/fonts`, OFL). |
| `src/lib/application-profile.ts`, `answers.ts` | The application answers every portal asks for, the check that they're complete, and the rules that map a form's question onto them. |
| `src/lib/application-store.ts`, `crypto.ts` | Stores application answers encrypted (AES-256-GCM, `LEOPAD_ENCRYPTION_KEY`) and the bank of questions forms asked that the answers didn't cover. |
| `src/lib/fit.ts`, `fits.ts` | The full review of a job description against the resume, and the batches that run it for each user's top matches. |
| `src/lib/openrouter.ts` | The one client for the AI model (OpenRouter). |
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
- `application_profiles`: one per user, the application answers as encrypted JSON, plus whether they are complete.
- `application_questions`: questions a form asked that the answers didn't cover, with the user's answer once given, keyed so the same question matches across companies.
- `question_bank`: every such question across all users (no answers), shown on everyone's Answers page. `question_emails`: which questions, in which order, each questions email listed.
- `job_fits`: per user and job, the full review: fit score, verdict, summary, each requirement with whether the resume meets it and the evidence, and gaps. Cleared when the user uploads a new resume.
- `tailored_documents`: every generated resume and cover letter (JSON), per user, job and focus role, kept as versions.

## Duplicate protection

Marking a job as applied is refused (with an override) when the user already applied to the same company and normalized title under a different posting in the last 180 days, which is what a repost looks like. Reposts of roles already applied to are hidden from the "To review" list and labeled elsewhere. Planned additions for auto-apply: a per-company limit per 30 days, and pausing a company while the candidate interviews there.

## Access

Sign-up needs the `INVITE_CODE` secret; without it sign-up is closed, except on a local dev server where the code is `local`. Request bodies are read with a size cap that stops reading as soon as it is exceeded. Every API route checks `Sec-Fetch-Site` (or `Origin`) and the session, and every query is scoped to the signed-in user.

## Candidate profile rules

The profile is the single source of truth about a candidate. Every generated resume, cover letter and form answer must trace back to it. Tailoring only reorders and leaves out lines of the resume; it never rewords them or adds employers, titles, numbers or skills.

## AI use and limits

Nothing is sent to the AI model until the user turns on AI reviews (dashboard, tailor page, or Profile page; stored as `profiles.ai_consent_at`). Contact details (email, phone, street address, LinkedIn and GitHub links) are removed from the resume before it is sent; the tailored resume's contact line is rebuilt locally. Daily allowances (`ai_quota`: 25 tailorings and 120 fit reviews per user) are reserved with one atomic upsert before each call and given back when a call fails, so parallel requests and deleting results can't exceed them.

## Fit review

Keyword ranking (title, skills, seniority) narrows 15,000 jobs to a few hundred. Then each user's top 200 keyword matches get a full review, Greenhouse jobs first since auto-apply can send those: the model reads the job's required and preferred qualifications and its day-to-day work, and compares each with what the resume shows the candidate actually doing (kind of work, domain, tools used hands-on, scope, years). A skill listed without matching experience counts as partial at most, and required qualifications outweigh preferred ones. The dashboard ranks reviewed jobs by this fit score and shows the requirement-by-requirement comparison. Reviews run four at a time from the scheduled discover task and while the dashboard is open, up to 120 per user per day. A verdict is kept until the resume changes, so the good or strong fits form a queue that auto-apply works through at the user's daily limit, best score first. While that queue holds 3 days of applications (`BACKLOG_DAYS`), reviews pause for users with auto-apply on; job collection and keyword matching, which cost nothing, keep running.

## Application answers

Before LeoPad applies for anyone, they fill in onboarding (or `/settings`): contact details, links, work authorization and sponsorship, preferences, background, the common yes/no questions, and the voluntary EEO questions ("I don't wish to answer" by default). `resolveAnswer` maps each form question onto those answers, then onto the user's saved answers to earlier unknown questions, and otherwise returns null; auto-apply then skips the job and records the question for the user rather than guessing. Production refuses to save answers until `LEOPAD_ENCRYPTION_KEY` (8+ characters, stretched with scrypt) is set.

## Tailoring

From a match, "Tailor resume" opens `/tailor/[key]`. The user picks a focus role (one of their target titles or the posting's title) and LeoPad sends the resume text and the job description to OpenRouter (`OPENROUTER_API_KEY`, model `OPENROUTER_MODEL`). Recruiters spot rewritten resumes, so the model returns the resume's own sections, jobs and lines as JSON, copied word for word, with the lines that matter for the posting moved to the top of each job and list (it may leave out one line per job). `keepVerbatim` compares every piece with the uploaded text, ignoring spacing and punctuation, and drops anything reworded; a reply with more than a fifth reworded is rejected. The name, tagline and contact line come from the top of the uploaded resume, not from the model. The PDF follows a classic one-column layout: centered name and contact line, ruled section headings, dates flush right, bold lead-ins on bullets. The cover letter is written fresh under plain-language rules (no dashes as punctuation, no stock phrases, every claim backed by a resume fact) and saved with the resume. Users get 25 generations a day. Without a key, development falls back to a sample that reorders the resume's own lines, and production returns an error. Documents saved in the earlier rewritten format are not shown.

## Application inbox

Each user connects a Gmail account made for applications, with a Gmail app password (stored encrypted like the answers). `src/lib/inbox.ts` reads it over IMAP: the first sync covers 14 days, later syncs continue from the last message id. `src/lib/email-classify.ts` sorts each email (security code, confirmation, interview, assessment, offer, rejection, other) and ties it to an application by company name in the sender, subject and body. Interviews and assessments move an application to interviewing, offers to offer and rejections to rejected; offer and rejected are never overwritten.

## Auto-apply

`src/lib/autoapply/run.ts` applies to one Greenhouse job at a time, per user lock. Before any browser opens it checks that the job is active, the answers are complete, the job isn't already applied to or a repost of an applied role, and the posting doesn't clash with the user's sponsorship needs or work arrangements (`rules.ts`). It then reads the job's questions from Greenhouse's public API; any required question the answers can't resolve goes on the Answers page and the job waits. The resume is a PDF of a fresh tailored version when "tailor my resume" is on, otherwise the original upload.

`greenhouse.ts` opens the job's embed form in Browserbase (or local Chromium in development), fills text fields, picks combobox options with `resolveAnswer`, attaches the resume, and clicks Submit. If Greenhouse asks for an email security code, it waits up to two minutes for the code to reach the inbox. When a tailored version was made, its cover letter is attached as a PDF too. Every attempt is stored in `apply_attempts` with what was entered, a screenshot of the form, the tailored document that was sent (`tailored_document_id`) and whether a cover letter went with it; a confirmed submission marks the application applied. The scheduler (`/api/cron/run`) picks the user who waited longest and applies to their best good or strong fit, up to their daily limit.

`/api/cron/run?task=discover` (`src/lib/pipeline.ts`) does what an open dashboard does, for every user with auto-apply on: refreshes stale boards, re-ranks matches and reviews the next top matches, within a time budget.

## Questions by email

Questions no saved answer covers are emailed to the user's application inbox, from that same Gmail account over SMTP, one email per job listing all of its open questions, numbered, with lettered choices and `[LeoPad questions <id>]` in the subject (`src/lib/notify.ts`, `question-mail.ts`; the id is a `question_emails` row holding the question order). When the inbox sync sees a reply from the inbox's own address, each line like `1: b` or `2: Two weeks` above the quoted message answers that question; questions skipped or matching no choice go into the next email. Replies to the older one-question emails (`[LeoPad question <id>]`) are still read. Each email also carries a button to `/answer/<token>` (`src/lib/answer-links.ts`): the token is the email's id signed with a key derived from `LEOPAD_ENCRYPTION_KEY`, valid for 30 days, and opens a form for that email's questions only, without a sign-in. Viewing it changes nothing (mail scanners open links); answers are saved only on Submit, and only choices the form offered are accepted. `APP_URL` sets the address the links use. Jobs waiting on a question are retried once it's answered.

Every question recorded for any user is also added to `question_bank` (label and choices only, with a count of how many users' forms asked it). The Answers page lists the bank questions a user hasn't met yet, so anyone can answer them before a form asks.

## AI-written answers

Required free-text questions that neither the answers nor the rules cover are sent, in one call per job, to the AI with the posting, the redacted resume and the user's "About you" notes (`src/lib/draft-answers.ts`, `drafting.ts`, daily `answer` quota). It writes first-person answers to motivation and fit questions ("Why this company?") grounded in the posting and the resume, and declines factual ones (dates, salary, notice period, legal), which are emailed as above. Written answers are used for that job only, never saved as the user's answer, and are marked "(written by AI)" in the attempt's recorded answers.

## Planned stages

Lever and Ashby forms next, then portals that need per-employer accounts (Workday, iCIMS, Taleo), which will use the application inbox for sign-up verification. Notifications and interview prep after that.
