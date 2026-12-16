# Future data analytics

An idea logged for later, not built: connect a separate agent to LeoPad's database, read-only, and have it look for patterns that make applications land better and cost less. This note records what data exists now, what it could answer, and what has to be in place before anyone points an agent at it.

## Why now

Until the pilot, the database held one person's search. With several pilot users, each with their own resume, target roles and daily limit, the same job boards and form adapters are exercised from different angles, and LeoPad now records what every AI call cost (`ai_usage`) and how long every browser was open (`browser_usage`). That is enough variety to compare, and enough history building up to be worth keeping from day one.

## What is recorded today

| Table | What it holds | Useful for |
|---|---|---|
| `members`, `users` | Who was invited, when they joined, their daily limit | Cohorts, time from invite to first application |
| `profiles` (`data`) | Target titles, skills, locations, pay floor, years of experience | Segmenting every other question by kind of candidate |
| `jobs`, `boards` | Every posting LeoPad has seen: company, title, location, pay, source, when first and last seen | Supply: which boards produce jobs that fit, how long postings stay open |
| `matches`, `job_screens`, `job_fits` | The keyword score, the quick title screen, and the full AI review with verdict, score, per-requirement evidence and gaps | The funnel from "seen" to "good fit"; where screening is too loose or too strict |
| `tailored_documents` | Every tailored resume and cover letter as JSON, with the changes made and keyword coverage | What tailoring actually changes, and whether it relates to outcomes |
| `apply_attempts` | Every attempt: status, reason, answers entered, documents sent, when | Success rate per site and employer, failure causes, time of day |
| `application_questions`, `question_bank` | Every question a form asked that the profile didn't cover, and who answered it (the user or the AI) | Which questions block the most applications |
| `applications` | Status per job: applied, interviewing, offer, rejected | Outcomes, the thing everything else should be judged against |
| `sending_halts` | Each time the watchdog paused sending, and how it cleared | Reliability over releases |
| `ai_usage` | One row per AI call: user, purpose, model, tokens in and out, cost | Cost per user, per application sent, per purpose, per model |
| `browser_usage` | One row per browser session: user, job, seconds, whether proxied | Browser cost per application, per site, per retry |
| `ai_quota` | Daily use of each allowance | Whether limits are being hit and by whom |

## Questions it could answer

**Cost**
- What does one sent application cost end to end (screening, fit reviews, tailoring, answers, browser time), and how does that vary by person?
- How much is spent on jobs that never get applied to (reviews that came back weak, tailoring for a form that then failed)?
- Would a cheaper model for one purpose change results? Compare cost and downstream outcomes when the model changes.

**Quality and outcomes**
- Which fit scores and verdicts actually lead to interviews? Is "good" worth applying to, or only "strong"?
- Do applications with a cover letter, or with higher keyword coverage, get more replies?
- Which gaps named in fit reviews show up most before a rejection?
- How fast after posting does an application need to go out to get a reply?

**Reliability**
- Which employers and form types fail most, and for what stated reason?
- Which questions most often leave an application waiting on the user, and could a profile field answer them once for everyone?
- How often does a captcha retry succeed, and what does each retry cost?

**Product**
- Who gets fewer than their daily limit, and is the cause supply (few jobs fit), screening, or failures?
- Which boards are worth watching and which never produce a fit for anyone?

## What has to be true before connecting an agent

1. **Read-only, and not the live database.** Give the agent its own Postgres role with `select` only, on a Neon branch of production (or a read replica), never the production connection the app uses. A branch also means a heavy query can't slow sending.
2. **No personal data it doesn't need.** `application_profiles` and saved answers are encrypted and stay that way: the agent gets no key. Build views for it that leave out `users.email`, `profiles.resume_text`, names, and the free-text parts of `apply_attempts.answers`, and that refer to people by an opaque id. Counts, statuses, scores, verdicts, costs and timestamps answer nearly every question above.
3. **Tell the pilot users.** They should know that usage and outcome figures are looked at in aggregate to improve LeoPad. Add it to the AI disclosure before any analysis that goes beyond the admin's own counts.
4. **Answers are suggestions.** The agent reports findings with the query behind each; it never changes settings, limits or prompts itself.

## Gaps to close first

These would make the analysis much stronger and are cheap to start recording:

- **Outcome dates.** `applications` has `applied_at` and a current status but not when the status changed. A small `application_events` table (status, when, how it was learned: inbox or the user) gives time-to-reply and time-to-rejection.
- **Link each AI call to its job.** `ai_usage` has the user and purpose; adding `job_key` where there is one gives true cost per application instead of an average.
- **Which resume version went out.** `apply_attempts.tailored_document_id` exists; keep it populated for every submission so outcomes can be tied to the exact document.
- **Why a job was not applied to.** Screen-outs and queue skips are spread over several tables; one view that gives every seen job its final state per user ("screened out", "weak fit", "queued", "sent", "failed: reason") is the funnel in one place.
- **Model and prompt version on results.** `job_fits.model` is recorded; do the same for tailoring, and add a prompt version, so a change in quality can be traced to a change in wording.

## How it might be wired

A scheduled agent (weekly is enough at pilot size) with the read-only connection and a fixed list of questions, writing a short report into the admin page: what it found, the numbers, and the query. Ad hoc questions from the admin ("why did Pat get only 4 out yesterday?") are the second step, through the same views. Both wait until the points under "What has to be true" are done.
