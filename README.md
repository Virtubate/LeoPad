# LeoPad

LeoPad is a job-application assistant. It finds open roles on company career boards and ranks them against a candidate profile; later stages will tailor resumes, submit applications, track replies and prepare candidates for interviews. See [docs/architecture.md](docs/architecture.md) for how the pieces fit together.

## What it does today

- Pulls every open job from the public Greenhouse, Lever and Ashby boards listed in `config/companies.yaml` (88 companies, about 15,000 jobs).
- Filters out roles outside the US, titles the candidate excluded, and postings that say they won't sponsor a visa (when the profile needs sponsorship).
- Scores each remaining job out of 100: title fit (40), skill overlap with the profile (45) and seniority fit (15). Stale postings, titles above the candidate's level and roles asking for far more years of experience are ranked lower.
- Merges the same role posted in several cities, and marks jobs that are new since the last fetch.
- Writes a Markdown and CSV report to `reports/`.

## Usage

```bash
python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"
.venv/bin/leopad run --profile profiles/rahul.yaml      # fetch, then rank
.venv/bin/leopad fetch                                    # only download jobs into data/jobs.db
.venv/bin/leopad rank --profile profiles/rahul.yaml --top 50
.venv/bin/pytest
```

## Configuration

- `profiles/<name>.yaml` is the candidate's master profile: target titles, excluded title words, skills, years of experience, sponsorship needs, and the full work history that resume tailoring will draw from.
- `config/companies.yaml` lists the boards to watch. Add a company by taking the slug from its careers URL (`boards.greenhouse.io/<slug>`, `jobs.ashbyhq.com/<slug>`, `jobs.lever.co/<slug>`).
- `data/h1b_sponsors.csv` (optional) is a CSV with `employer,approvals` columns, for example built from the USCIS H-1B Employer Data Hub export. When present, the report shows each company's approval count and marks postings that don't mention sponsorship as "likely".

## Roadmap

1. H-1B sponsor history import from USCIS data.
2. Resume and cover letter tailoring per job, using only facts from the profile.
3. Auto-submit on Greenhouse, Lever and Ashby forms, with review before submit.
4. Reply tracking from a job-search inbox, with notifications.
5. Web app, onboarding and billing.
6. Interview prep briefs.
