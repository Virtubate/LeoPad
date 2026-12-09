# LeoPad architecture

LeoPad runs one pipeline per candidate: find jobs, rank them, tailor documents, apply, then track what comes back. Only the first two stages exist today; the rest are described here so new code lands in the right place.

```
company boards ──> fetch ──> jobs store ──> rank ──> report
                                              │
                                              ├──> tailor (resume, cover letter)      [planned]
                                              ├──> apply ──> applications store       [planned]
                                              │                     ▲
                       candidate inbox ──> reply tracker ───────────┘                 [planned]
                                                                    └──> notify, interview prep [planned]
```

## Layout

| Path | Purpose |
|---|---|
| `leopad/sources.py` | One parser per applicant tracking system (Greenhouse, Lever, Ashby), all producing `Job`. |
| `leopad/models.py` | `Job` and `Match` dataclasses shared by every stage. |
| `leopad/match.py` | Filters (title, location) and scoring (title, skills, seniority, freshness), plus merging of one role posted in several cities. |
| `leopad/sponsorship.py` | Visa sponsorship signals: what the posting says, and an optional employer H-1B history table. |
| `leopad/store.py` | SQLite storage. Remembers every job seen and when, which is how new jobs are detected. |
| `leopad/report.py` | Markdown and CSV reports. |
| `leopad/cli.py` | `leopad fetch`, `rank` and `run`. |
| `config/companies.yaml` | Boards to watch. |
| `profiles/` | Candidate master profiles. `rahul.yaml` is the test candidate; in the hosted product, profiles move to the database. |
| `tests/` | Offline tests; no test touches the network. |

## Candidate profile

The profile is the single source of truth about a candidate: work history, skills, education, work authorization and search preferences. Every generated resume, cover letter and form answer must trace back to it. Tailoring may reorder, shorten and reword, but never add employers, titles, numbers or skills the profile doesn't contain.

A candidate can run several searches at once (for example Product Owner and Finance Systems Analyst), each with its own target titles and resume emphasis.

## Planned stages

### Applications and duplicate protection

An `applications` table records every submission: job key, company, normalized title, resume version, date and status. Before applying, LeoPad skips a job when any of these hold:

- the same job key was already applied to;
- the same company and normalized title was applied to recently (companies repost roles under new IDs);
- the per-company limit for the last 30 days is reached;
- the candidate is interviewing with that company.

### Candidate inbox

Each candidate gets an application address on a LeoPad domain, used on every application. Mail arrives through an inbound email provider as webhooks. The reply tracker matches each message to an application, classifies it (confirmation, verification code, assessment, interview, rejection, offer), updates the application, and notifies the candidate about anything that needs them. Verification codes are consumed by the apply stage for portals that require an account.

### Apply

Greenhouse, Lever and Ashby forms first, through a headless browser, with an optional review step before submit. Portals that need per-employer accounts (Workday, iCIMS, Taleo) come later. Work authorization and sponsorship answers always come straight from the profile.
