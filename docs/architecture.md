# LeoPad architecture

LeoPad is a multi-user web app (Next.js, Postgres). Each candidate's pipeline is: find jobs, rank them, review the fit, tailor documents, apply, then track what comes back.

```
company boards ──> refresh ──> jobs (shared) ──> keyword rank per user ──> matches ──> AI fit review ──> job_fits
                                                                                                          │
                              good and strong fits form the queue (Backlog) <─────────────────────────────┘
                                        │
   scheduler ──> next job ──> checks ──> answer the form's questions ──> tailor resume + cover letter ──> browser fills and submits
                                        │                                                                  │
                    questions only the user can answer ──> email + Settings, the job waits         apply_attempts, applications
                                                                                                           │
                                             application inbox ──> codes, confirmations, replies ──────────┘
```

## Layout

`src/app/` holds pages and the API routes under `src/app/api/`; `src/components/` holds the client components; `src/proxy.ts` sets the Content-Security-Policy. Everything else lives in `src/lib/`, one folder per part of the product. Inside a folder files import each other relatively; across folders they import `@/lib/<folder>/<file>`.

| Folder | What it holds |
|---|---|
| `core/` | The plumbing every feature uses. `db.ts` is the only database module (Postgres when `DATABASE_URL` is set, a local PGlite folder otherwise). `auth.ts`, `password.ts`: accounts and sessions. `http.ts`: the cross-site and sign-in checks every API route runs, and size-capped body reading. `crypto.ts`: AES-256-GCM encryption and signed links. `quota.ts`: daily allowances. `locks.ts`: database locks. `maintenance.ts`: housekeeping the scheduler runs. `privacy.ts`, `text.ts`, `types.ts`, `client.ts`: small shared helpers. |
| `ai/` | `openrouter.ts`, the one client for the AI models (OpenRouter): a main model for writing and a cheaper review model for screening, fit reviews and short form answers. |
| `jobs/` | `boards.ts`: the company career boards LeoPad watches. `sources.ts`: one parser per applicant tracking system (Greenhouse, Lever, Ashby), all producing `Job`. `refresh.ts`: refreshes stale boards in small batches under a lock and closes jobs that disappear. `filters.ts`, `sponsorship.ts`, `salary.ts`, `logos.ts`: what the Jobs page filters and shows. |
| `matching/` | `match.ts`: pure keyword matching (filters, scoring, merging one role posted in several cities). `matches.ts`: scores the shared jobs for one user and stores the top 1,000. `fit.ts`, `fits.ts`: the AI review of a job against the resume, and the batches that run it. |
| `profile/` | `profile.ts`, `store.ts`: the search profile. `application-profile.ts`, `application-store.ts`: the answers every form asks for, stored encrypted. `settings.ts`: one settings model over both, so matching and form filling never disagree. `resume.ts`, `resume-profile.ts`, `resume-reading.ts`: reading the uploaded resume. `address.ts`: address autocomplete (Geoapify). |
| `answers/` | Everything about answering a form's questions. `rules.ts`: maps a question onto the profile and fits an answer to a form's choices. `engine.ts`: the one place that decides an answer (see "Answering form questions"). `prompts.ts`, `ai.ts`: the two AI passes. `store.ts`: saved questions and answers. `notify.ts`, `question-mail.ts`, `links.ts`: questions by email. `question-groups.ts`: grouping for the Settings page. |
| `documents/` | `tailor.ts`: tailoring prompt and the checks on the reply. `tailoring.ts`: runs it and saves versions. `resume-pdf.ts`: renders the resume and cover letter as PDFs (Carlito, a Calibri-metric font in `assets/fonts`, OFL). `contact-links.ts`: finds the email and web addresses in the contact line, which the PDF and the on-screen resume make clickable (a link sits over the text; the text an ATS reads is unchanged). |
| `apply/` | Auto-apply. `queue.ts`: what gets applied to next. `run.ts`: one application from checks to submission. `schedule.ts`: the scheduled step. `attempts.ts`: the record of every attempt and its proof. `documents.ts`: the files to upload. `rules.ts`: postings that clash with the user's needs. `settings.ts`: the user's auto-apply settings. `browser.ts`: Browserbase, or local Chromium in development. `applications.ts`: statuses and repost detection. `backlog.ts`, `now.ts`, `top.ts`: the Backlog page and "apply now". |
| `apply/forms/` | One adapter per site (`greenhouse.ts`, `ashby.ts`, `lever.ts`), each with two functions: list the form's required questions without a browser, and fill the form in one. `types.ts` is their shared contract, `captcha.ts` the wait for a captcha to clear, `index.ts` picks the adapter for a job. An adapter never decides an answer; it asks the engine. |
| `inbox/` | `inbox.ts`: reads the application inbox over IMAP. `classify.ts`: sorts each email and ties it to an application. |
| `admin/` | `members.ts`: the access list and what the admin sees about each person (Settings, Admin). |
| `agent/` | `status.ts`: what the agent panel shows. `commands.ts`, `ask.ts`: "Ask LeoPad", which turns a typed instruction into actions from a fixed list. `pipeline.ts`: the scheduled discovery run. |

`migrations/` holds SQL migrations, applied at build time by `scripts/migrate.mjs` (additive only). `tests/` holds offline unit tests (`npm test`).

## Data model

- `users`, `sessions`: email and scrypt password hash; sessions are random tokens stored as SHA-256 hashes, sent as an httpOnly cookie. Expired sessions are removed by the scheduler.
- `members`: the access list, keyed by email: full name, the daily limit the admin set, whether the account is turned off, the access period (`access_from`, `access_until`; null means no limit on that side), the person's own invite code (encrypted, cleared once they sign up), when the invite was last emailed, and which line is the admin's (`is_admin`).
- `mail_sender`: the one Gmail account invite emails go out from, with its app password encrypted. A line exists before the person signs up; every account has one.
- `ai_usage`, `browser_usage`: one row per AI call (who it was for, what for, the model, tokens, and what OpenRouter charged) and per browser opened to fill a form (seconds open). Written by `core/usage.ts`.
- `apply_settings`, `apply_attempts`: each user's auto-apply settings (with `stopped_reason`, why scheduled sending can't run right now, and `halted_reason`, set by the watchdog and cleared by its self-check), and every attempt with its status, reason, the answers entered, screenshots and the documents sent.
- `sending_halts`: each time the watchdog paused sending: the application and release that caused it, the self-checks since, and when and by which release it was cleared.
- `profiles`: one per user. `data` holds the search profile; `resume_text` holds the text of the uploaded resume (the PDF itself is not stored).
- `boards`, `jobs`: shared by all users. A board is refreshed when it is more than 6 hours old; refreshes are driven by signed-in users' dashboards, ten boards per request.
- `matches`, `match_runs`: every job that passes a user's filters and minimum score, with its score, and when the list was last brought up to date (`computed_at`) and last rebuilt from every open job (`full_at`). A rebuild runs when the profile changes and once a day from the scheduled run; in between, only jobs first seen since the last run are scored and closed jobs are taken out, so the hourly run doesn't read every description again. The Jobs page lists the best 1,000 plus good fits and jobs already acted on; the AI review works down the whole list.
- `applications`: one row per user and job, with status `saved`, `applied`, `interviewing`, `offer`, `rejected` or `skipped`.
- `application_profiles`: one per user, the application answers as encrypted JSON, plus whether they are complete.
- `application_questions`: questions a form asked that the profile didn't cover, keyed so the same question matches across companies, with the answer (encrypted) and who gave it (`source`: the user, or AI filling a form).
- `question_bank`: every such question across all users (no answers), shown on everyone's Answers page. `question_emails`: which questions, in which order, each questions email listed.
- `job_fits`: per user and job, the full review: fit score, verdict, summary, each requirement with whether the resume meets it and the evidence, and gaps. Cleared when the user uploads a new resume.
- `tailored_documents`: every generated resume and cover letter (JSON), per user, job and focus role, kept as versions.

## Duplicate protection

Marking a job as applied is refused (with an override) when the user already applied to the same company and normalized title under a different posting in the last 180 days, which is what a repost looks like. Reposts of roles already applied to are hidden from the "To review" list and labeled elsewhere. Planned additions for auto-apply: a per-company limit per 30 days, and pausing a company while the candidate interviews there.

## Security

- Sign-up needs an email on the access list and that person's own invite code (see "Access and the admin"). The shared `INVITE_CODE` secret only opens an account that has no personal code: the first account on a new copy (on a local dev server that code is `local`). Passwords are hashed with scrypt, an account locks for 15 minutes after 8 wrong passwords, and an unknown email takes as long to refuse as a wrong password.
- Every API route checks `Sec-Fetch-Site` (or `Origin`) and the session through `guard()`, and every query is scoped to the signed-in user. `tests/api-routes.test.ts` fails when a route has no such check. The scheduler's route takes a bearer secret (`CRON_SECRET`) instead. Request bodies are read with a size cap that stops reading as soon as it is exceeded.
- The application profile, saved answers and the inbox app password are encrypted with AES-256-GCM under a key derived from `LEOPAD_ENCRYPTION_KEY` (8+ characters, stretched with scrypt). Production refuses to save them without the key. The key must never change.
- `src/proxy.ts` gives every page a Content-Security-Policy: scripts only from this site with a per-request nonce, images only from this site and the logo service, no framing by other sites, forms post only here. `next.config.ts` adds `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` and `Cross-Origin-Opener-Policy` to every response.
- The AI never receives contact details: they are removed from the resume before it is sent, and the facts given for form answers leave out the address, email, phone and self-identification answers.

## Access and the admin

LeoPad is invite-only. One account is the admin: the line flagged `members.is_admin` (the oldest account, set by migration 022; no email is written in the code). On a test copy `ADMIN_EMAIL` names one more admin, the made-up test user. Only an admin sees Settings, Admin, and only an admin passes `guardAdmin()`, which answers everyone else with 404.

- **Who gets in.** The admin adds a person to `members` by email, with their name, a daily limit and, optionally, the dates their access starts and ends. Each person gets their own invite code (`newInviteCode()`, twelve letters and digits, stored encrypted); `signUp` accepts only that email with that code, once. `signIn` and `currentUser` refuse an account that is off the list, turned off, or outside its access period (`memberOpen()` in `core/access.ts`), so a session stops working the moment access ends. Turning an account off also deletes the person's sessions.
- **Invites.** `admin/invite-mail.ts` writes the invite: a link that opens the sign-up form with the email and code filled in (`/?invite=<code>&email=<email>`), the code itself, the daily limit and the access dates in the admin's time zone. `admin/invites.ts` sends it through Gmail from the address the admin connected in Settings, Admin (`mail_sender`), on the live copy only; the admin can also copy the same text and send it themselves, or make a new code, which ends the old one. Because the code goes to the invited address, having it shows the person can read that mailbox.
- **The daily limit is the admin's.** For everyone but an admin, `saveApplySettings` writes the limit from `members` whatever the request says, and `updateMember` copies a changed limit into `apply_settings` in the same statement, so the scheduler keeps reading one column. The person sees the number in Auto-apply, the agent panel and onboarding without a control; they can still turn auto-apply on or off and pause it. `ApplySettingsView.limitLocked` tells the UI.
- **Accounts without access cost nothing.** The scheduled send, the discovery run and inbox syncing all skip an account that is turned off or outside its access period (`accountOpen()` in `core/access.ts`). Their data is kept, and extending the dates gives everything back.
- **What the admin sees.** `adminView()` returns, per person: their Activity counts (sent today and in 7 days, submitted, waiting on answers, failed, skipped), their Applications by status, fit reviews, open questions, and 30 days of AI usage by purpose with its cost, plus browser time. Counts only: the admin page shows no resumes, answers or job lists.
- **Usage.** `callOpenRouter` reports each call's tokens and cost to `onUsage`; every caller passes `recordUsage(userId, kind)`. Recording never fails the call. Cost is what OpenRouter charged (`usage.cost`), so it needs no price table. `docs/future-data-analytics.md` lists what this data could answer later.

## Candidate profile rules

The profile and the uploaded resume are the single source of truth about a candidate. Every generated resume, cover letter and form answer must trace back to them. Tailoring may reword a limited number of lines toward a posting, but never adds employers, titles, numbers or skills the resume doesn't have. Form answers never invent schools, employers, numbers or credentials; what isn't known is asked.

## AI use and limits

Nothing is sent to the AI model until the user turns on AI reviews (dashboard, tailor page, or Profile page; stored as `profiles.ai_consent_at`). Contact details (email, phone, street address, LinkedIn and GitHub links) are removed from the resume before it is sent; the tailored resume's contact line is rebuilt locally. Daily allowances (`ai_quota`: 25 tailorings and 120 fit reviews per user) are reserved with one atomic upsert before each call and given back when a call fails, so parallel requests and deleting results can't exceed them.

## Fit review

Keyword ranking (title, skills, seniority) narrows 15,000 jobs to a few hundred. Then each user's top 200 keyword matches get a full review, Greenhouse jobs first since auto-apply can send those: the model reads the job's required and preferred qualifications and its day-to-day work, and compares each with what the resume shows the candidate actually doing (kind of work, domain, tools used hands-on, scope, years). A skill listed without matching experience counts as partial at most, and required qualifications outweigh preferred ones. The dashboard ranks reviewed jobs by this fit score and shows the requirement-by-requirement comparison. Reviews run four at a time from the scheduled discover task and while the dashboard is open, up to 120 per user per day. A verdict is kept until the resume changes, so the good or strong fits form a queue that auto-apply works through at the user's daily limit, best score first. While that queue holds 3 days of applications ready to send (`BACKLOG_DAYS`; a job on hold after a failure or waiting on an answer doesn't count), reviews pause for users with auto-apply on; job collection and keyword matching, which cost nothing, keep running.

## Answering form questions

Before LeoPad applies for anyone, they fill in onboarding (or `/settings`): contact details, links, work authorization and sponsorship, preferences, background, the common yes/no questions, and the voluntary self-identification questions ("I don't wish to answer" by default).

Onboarding asks for the AI's permission on its first step, with the resume, so the AI can read the resume straight away. The screen then polls `GET /api/resume/read` and fills the steps still ahead (current job, years, education, home city) with `fillFromReading`; what the person typed is never replaced. The header's "City, ST ZIP" is read without AI (`contactFromResume`). One optional step connects the application inbox, which Greenhouse's emailed security codes need.

Applications go out with the connected inbox's address. `application-store.ts` puts that address in `contact.email` whenever the profile is read or saved (`withInboxEmail`), so an email typed by hand or read from the resume can't send a site's security code to an inbox LeoPad can't read. Settings and onboarding show the address read-only once an inbox is connected.

Addresses: `AddressInput` suggests full addresses while typing (`GET /api/address?q=`). An address typed by hand is checked a moment after typing stops (`AddressCheckNote`, `GET /api/address?line1=&city=&state=&zip=`, `checkAddress` in `profile/address.ts`): it confirms the address, offers the corrected version ("Use this" or "Keep mine"), or says the house number or street wasn't found. It never blocks the step, because a new building may not be on the map yet, and it shows nothing when there is no Geoapify key or the call fails.

Onboarding's `Field` takes `htmlFor` for a box of tags: inside a `<label>`, a click anywhere presses the first button in it, which removed the first tag.

Place and company boxes suggest as you type (`core/words.ts`: `suggest`, by the start of a word), and the Where filter matches the same way.

The Jobs page filters live in `jobs/filters.ts` (`JobFilters`, `passesFilters`) and are remembered in a cookie. `AllFilters.tsx` is the side panel holding every filter; its changes are a draft, counted live, and apply when "Show N jobs" is pressed.

`answers/engine.ts` answers every question of every form, both before a browser opens and while the page is being filled, so a question gets the same answer either way. It tries, in order:

1. The profile, through the rules in `answers/rules.ts`. A rule's answer is fitted to the form's own choices: "Male" picks "Man", "No" picks "I am not authorized..." when the two choices mirror each other. Contact rules answer field labels only, never a question that merely mentions "LinkedIn" or "phone". The right to work is kept apart from needing sponsorship.
2. The user's saved answers, including a question worded almost the same.
3. For self-identification questions, the decline choice. AI is never asked these.
4. AI, for required questions only. A writer (main model) answers questions that need a paragraph, from the posting, the resume and the user's "About you" notes; those are used for that job only. A second pass (review model) answers choices and short facts from the profile's facts, earlier answers and the resume, and is told what the user already said when it fits none of the choices. Those answers are saved with `source = 'ai'` and shown under Settings, Answers, marked "answered by AI", so the user can correct them and the next form gets the same answer.
5. Nobody. The AI is told to leave alone what only the candidate knows (a GPA, salary, dates, criminal history, clearances). Those questions are recorded, emailed to the user, and the job waits. It returns to the queue when the user answers or edits Settings.

## Tailoring

From a match, "Tailor resume" opens `/tailor/[key]`; auto-apply tailors each job the same way when "tailor my resume" is on. LeoPad sends the resume text (contact details removed) and the job description to the main model, which returns the resume's own sections as JSON with up to ten lines reworded toward the posting (`MAX_REWORDED`), a fresh summary, the posting's key terms, and a cover letter. `checkWording` compares every line with the uploaded resume and drops rewordings that add facts; `unverifiedNumbers` flags numbers that aren't in the resume; `keywordCoverage` records which of the posting's terms the result contains and which the resume lacks. The name and contact line come from the uploaded resume, not from the model. The cover letter is checked for stock phrases (`letterProblems`) and fixed once if it has any. Users get 25 generations a day. Every version is kept in `tailored_documents`.

## Application inbox

Each user connects a Gmail account made for applications, with a Gmail app password (stored encrypted like the answers). `inbox/inbox.ts` reads it over IMAP: the first sync covers 14 days, later syncs continue from the last message id. `inbox/classify.ts` sorts each email (security code, confirmation, interview, assessment, offer, rejection, other) and ties it to an application by company name in the sender, subject and body. Interviews and assessments move an application to interviewing, offers to offer and rejections to rejected; offer and rejected are never overwritten.

## Auto-apply

`apply/run.ts` applies to one job (Greenhouse or Ashby; `apply/form-sources.ts` lists the boards it sends to and the ones that are paused) for one user, under a per-user lock, in this order:

1. Checks: the job is still listed, the profile is complete, the job isn't already applied to or a repost of an applied role, and the posting doesn't clash with the user's sponsorship needs or work arrangements (`rules.ts`). A problem with the job is recorded as a skipped attempt, which keeps it out of the queue for a week. A problem with the user's setup (incomplete settings, a daily allowance used up, the AI account out of credits) is not held against the job; the scheduler saves it as `apply_settings.stopped_reason` and the agent panel shows it until an application gets through.
2. Questions: the adapter lists the form's required questions from the site's API and the answer engine works through them. If any are left for the user, the job waits; nothing has cost a browser yet.
3. Documents (`apply/documents.ts`): with tailoring on, the tailored resume and cover letter as PDFs. A job is tailored once; later tries use that version while it is under 14 days old and the profile hasn't changed since. If tailoring fails, the application is not sent: LeoPad never falls back to the plain resume, since that is a weaker application than the user asked for. An AI reply that can't be used (about one in seven stray too far from the resume's wording and are thrown away) is asked for once more in the same run when there is time left for it and the form; if the second is thrown away too, that counts as a failed attempt for the job. Anything else stops the user's run. Auto-apply may tailor up to 80 jobs a day, which only guards against a runaway loop, since the daily application limit already caps the jobs. With tailoring off: the uploaded resume.
4. Browser: the adapter opens the form in Browserbase, fills every field by asking the engine (so questions that only appear on the page are answered too), uploads the documents and submits. Email security codes are read from the application inbox. A required consent checkbox is ticked only when the engine answers "Yes". A field whose answer is known but which the form won't take (a dropdown that doesn't open, say) ends the attempt as failed, to be retried later; only a question with no answer is put to the user. A captcha that blocks the submission stops the form before it is sent, so the attempt is repeated in a new browser through a residential proxy, which gets a different address each time: once by default, up to four tries on Ashby, which also uses the proxy from the first try (`captcha` on the adapter), as long as the route's time allows. A captcha that blocks every try ends the attempt as failed; when that happens on two attempts, the Backlog lists the job for the user to apply to themselves.
5. Record: every attempt is stored in `apply_attempts` with what was entered (AI-written answers are marked), a screenshot of the filled form and of the result, and the documents sent. A confirmed submission marks the application applied.

### The checklist and the watchdog

An application is complete when the job is open, every required question has an answer, the resume is a PDF tailored for this job (when tailoring is on), and the cover letter is written and uploaded wherever the form has a place for one (when cover letters are on). `apply/checklist.ts` holds these rules as plain functions with no database or browser, and they are applied at three points, each from different facts:

- **Before a browser opens** (`packageProblems`, in `run.ts` after the documents step). The earlier steps already stop for each of these; the gate holds if one of them is changed and stops doing so. An incomplete package is a failed attempt, "Not sent: the application wasn't complete", and costs no browser.
- **On the filled form, before Submit** (`formProblems`, in `fillReport.incomplete()`, which every adapter calls before it submits). The resume must be on the form, and so must the cover letter when the form has a place for one. Three things make this hold:
  - *An upload counts only when the form shows it.* `report.upload()` puts the file in the field and waits for the form to show the file's name there; a field that takes a file and shows nothing has not been proven to hold it. Just before Submit, every document is looked for again, since a site can drop an upload after taking it.
  - *A place for a cover letter is recognised by what it is, not by one name* (`isCoverLetterPlace`): an upload named for a cover letter in any wording, or a long text box that is the letter itself, which gets the letter's text (`report.paste()`). A question that only mentions a cover letter stays a question for the answer engine. Of 261 live forms surveyed in December 2026, Greenhouse forms had either its standard cover letter field or none, 8 of 109 Ashby forms had a cover letter upload, and 1 had a text box; none had a general "additional documents" upload, so those are not treated as a place for the letter.
  - *The job board's own description of the form is read separately* (`forms/places.ts`, before the browser opens). If it lists a place for a cover letter and the adapter filled none, the application isn't sent. This catches a place the adapter doesn't recognise on the page, which the adapter by itself never could. When the board can't be read, the adapter's own finding stands.

  Many forms have no place for a cover letter (Decagon, Snowflake, Lambda, Anthropic and Ramp, for example); those applications are complete without it.
- **After a submission** (`submissionProblems`, by the watchdog in `apply/audit.ts`). It reads the stored attempt back and checks what went out: a resume file was kept, it isn't the uploaded resume, its tailored version belongs to this job, the cover letter is on record if the form had a place for one (by the adapter's finding or the job board's description), and no field was recorded blank. A record that can't be read counts as a problem.

When the watchdog finds a problem, the application has already gone out, so it pauses everything: `haltSending` records the pause in `sending_halts` and sets `apply_settings.halted_reason` for every user (the details for the user it happened to, a short notice for the others), since the cause is most likely in the code. A paused user is left out by the scheduler, `applyToJob` refuses submit mode, and "Send next now" is refused. A pause is different from `stopped_reason`, which is about the user's own setup.

Nobody is asked to resume sending. An incomplete application is LeoPad's fault, and a button would only hand the problem to the user. `apply/recover.ts` runs at the start of every scheduled run while a pause is open:

- It fills a form again as a dry run (nothing is submitted): first the job whose application went out incomplete, which reproduces the problem best, then the next jobs in the queue. The stored record of that fill gets the watchdog's own check (`recordProblems`).
- **Complete:** sending resumes for everyone (`resumeSending`).
- **Still wrong:** sending stays paused and the check repeats hourly, up to four times on one release (`MAX_CHECKS`), then waits for the next release (`core/version.ts`).
- **No verdict** (a captcha, a closed job): it proves nothing, so the check is tried again at the next run, hourly after four in a row.
- **A release that resumed itself and then sent another incomplete application** isn't checked again: its check passed and it was still wrong. It stays paused until a new release, which checks itself straight away. So one release can send at most two incomplete applications.

Every page shows what happened and what the self-check last found (`components/HaltNotice.tsx`), with nothing to press.

`tests/apply-gate.test.ts` sends each kind of incomplete package through the real pipeline with a fake browser and form, and confirms it is refused before a browser opens, that a bad record pauses sending, and that the pause clears by itself under the rules above. When adding a rule, add it to `checklist.ts` and to that test.

`apply/queue.ts` orders the queue: good and strong fits, pinned first, best score first, leaving out jobs skipped in the last 7 days, failed in the last 6 hours (1 hour when a captcha stopped it, since that is decided anew for every browser and the form was never sent; 3 days once a job has failed twice in a week; `HOLD` in `apply/top.ts`), or waiting on the user's answers. Most first failures pass (a captcha, a slow page), so one failure costs a job a few hours and not the user's day. "Move to top" in the Backlog (`pinFit`) works on a job that is on hold too: it sets `pinned_at`, and the queue only counts attempts made after that, so the job goes to the front of Up next at once and is held again if it fails again. It can't get past the checks in `apply/run.ts`. Dry runs (`mode: "dry_run"`, fills the form without submitting) never affect the queue. A dry run ends by checking that Submit could be clicked, without clicking it, so the last step is tested too.

When a submission isn't confirmed, the reason names the fields the form marked wrong. When the browser step throws, the attempt keeps a screenshot of where the page stopped and what it was waiting for.

`/api/cron/run` syncs inboxes, emails new questions, runs maintenance, then calls `apply/schedule.ts`: the user who waited longest gets one application, up to their daily limit, counted over their calendar day (`apply_settings.time_zone`, which the app sets from the browser), so every morning starts with the full limit however late yesterday's applications went out. When a job ends before a browser opens, the step moves on to the next job instead of waiting for the next run, up to five jobs or 45 seconds.

`npm run test:forms -- <jobKey> ...` fills live forms in a local browser with a made-up candidate and never submits. It needs no database or AI, and prints which questions the rules couldn't answer. Run it after changing an adapter.

`/api/cron/run?task=discover` (`agent/pipeline.ts`) does what an open dashboard does, for every user with auto-apply on: refreshes stale boards, re-ranks matches and reviews the next top matches, within a time budget.

## Questions by email

Questions nobody but the user can answer are emailed to the user's application inbox, from that same Gmail account over SMTP, one email per job listing all of its open questions, numbered, with lettered choices and `[LeoPad questions <id>]` in the subject (`answers/notify.ts`, `question-mail.ts`; the id is a `question_emails` row holding the question order). When the inbox sync sees a reply from the inbox's own address, each line like `1: b` or `2: Two weeks` above the quoted message answers that question; questions skipped or matching no choice go into the next email. Replies to the older one-question emails (`[LeoPad question <id>]`) are still read. Each email also carries a button to `/answer/<token>` (`answers/links.ts`): the token is the email's id signed with a key derived from `LEOPAD_ENCRYPTION_KEY`, valid for 30 days, and opens a form for that email's questions only, without a sign-in. Viewing it changes nothing (mail scanners open links); answers are saved only on Submit, and only choices the form offered are accepted. `APP_URL` sets the address the links use. Jobs waiting on a question are retried once it's answered.

Every question recorded for any user is also added to `question_bank` (label and choices only, with a count of how many users' forms asked it). The Answers page lists the bank questions a user hasn't met yet, so anyone can answer them before a form asks.

## Environments

There is one live copy of LeoPad and everything else is a test copy. Two switches keep them apart:

- **Acting on the outside world** (`core/live.ts`). Only a deployment with `LEOPAD_LIVE=1` submits applications and sends email. Every other copy fills forms and stops: `applyToJob` in submit mode returns "This is a test copy of LeoPad" before anything else, and no question emails go out. Production sets the variable; nothing else does.
- **Which database** (`core/db.ts`, the `environment` table). A database says what it is; a new one counts as production. A copy that isn't live refuses to use a production database at its first query, so a dev server or a test started with the wrong `DATABASE_URL` reads and writes nothing. Tests always run on an in-memory database (`vitest.config.mts`).

Development uses the Neon branch `dev`, a copy of production marked 'dev', with auto-apply off for the copied users (`scripts/prepare-dev-db.mjs`; run it again after resetting the branch from production). `.env.local` points at it and `npm run dev` loads that file over whatever the shell has set (`scripts/with-env.mjs`), because a shell can still carry production's `DATABASE_URL` and both Node and Next.js let the shell win. `.env.prod` holds the production connection for read-only checks and `scripts/pause.mjs`; nothing loads it unless a command names it. Migrations are applied to `dev` first (`npm run migrate:dev`, which refuses any database not marked 'dev') and reach production with the deploy, whose build runs them.

Pipeline testing is done as the made-up test user (`scripts/seed-test-user.mjs` creates it on the local server through the app's own routes; its sign-in is in `.leopad-test-user`), never as a real user: a real user's allowances, queue and documents are theirs.

## Known limits

- Picture captchas can't be solved in the browser: Browserbase's solver handles a standard reCAPTCHA box but doesn't act on the invisible captchas these forms run on Submit, and its "Verified" browser needs an Enterprise plan. LeoPad avoids being shown one, and hands the ones that do show to a paid service when its key is set. Measured on live forms in December 2026 with the request that sends the application blocked:
  - Greenhouse: no challenge seen.
  - Ashby: each employer sets a strictness. The strict ones (reCAPTCHA action `job_apply_low`) challenged about 6 in 7 data-center browsers and 4 in 10 residential ones, decided anew per browser; mouse movement, typed input and saved Google cookies changed nothing. Four residential tries get most applications through.
  - Lever (hCaptcha): challenged 9 of 9 browsers at four employers, residential or not. Lever is therefore paused (`PAUSED_SOURCES`): its form adapter stays and `npm run test:forms` still fills Lever forms, but the queue leaves Lever jobs out and the Backlog lists the good fits for the user to send.
  - Captcha service stand-by on Ashby and Greenhouse (`recaptchaRescue` in `forms/captcha.ts`): with `YESCAPTCHA_API_KEY` set, the adapter wraps the page's `grecaptcha.enterprise.execute` right before Submit so the form's request for an answer can also be met from outside. A browser Google trusts still gets Google's own answer and the service is never called. When a picture test shows instead, `waitForOutcome` asks YesCaptcha once (`RecaptchaV3EnterpriseTask`, then the `M1` route if the first gives nothing; about 15 seconds and 20 to 25 points) for the same site key and action, and hands the answer to the waiting form, which sends itself. Checked on live forms with every sending request blocked: on an Ashby form that was shown a picture test, the request that would have gone to Ashby carried the service's answer; on a Greenhouse form with no picture test, Google's own answer went out and the service wasn't asked. Whether Ashby accepts an answer made elsewhere at each employer's strictness is only shown by real applications: the ones that got through say "The captcha service cleared a picture test on the way." in their reason. Two rules keep this from applying twice: once the service's answer is in, the form has been sent, so a missing confirmation is a plain failure and is never retried; and a retry in a fresh browser happens only when the service had no answer or Ashby's page says it turned the form down over the captcha.
  - Lever trial (`TRIAL_SOURCES`): with `YESCAPTCHA_API_KEY` set, `forms/captcha-service.ts` asks YesCaptcha for an hCaptcha answer right before Submit and `lever.ts` puts it in the form's `#hcaptchaResponseInput`. Lever's own script then sends the form at once and never starts its captcha (checked on a live form with every sending request blocked: the form left for Lever carrying the answer, and no captcha request was made). Whether Lever accepts an answer made elsewhere is only shown by a real application, so for now a Lever job is sent only when a person presses "Apply now" (`sendAdapter`); the queue still uses `FORM_SOURCES`. After a confirmed application, move `lever` to `FORM_SOURCES` and drop the trial.
- Employer caps on applications: some employers take only so many applications from one person (Ramp: 2 in 60 days) and Ashby then answers Submit with "We couldn't submit your application" and the employer's explanation. `ashby.ts` reads that explanation: a cap sets the job aside (`employerLimit`, saved as skipped with the employer's words), and `applyToJob` then skips that employer's other jobs for 30 days without opening a browser; a refusal over the captcha is retried in a fresh browser; anything else is reported in Ashby's own words.
- Forms that require an upload other than a resume or cover letter (a portfolio file, a transcript) are skipped.
- Portals that need per-employer accounts (Workday, iCIMS, Taleo) aren't supported yet.
