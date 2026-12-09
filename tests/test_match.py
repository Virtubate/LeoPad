from datetime import datetime, timedelta, timezone

import pytest

from jobpilot.match import is_us_location, rank, required_years, score_job, title_score
from jobpilot.models import Job
from jobpilot.profile import Profile
from jobpilot.sponsorship import SponsorHistory, description_signal
from jobpilot.text import contains_term, normalize

NOW = datetime(2026, 12, 9, tzinfo=timezone.utc)


def make_profile(**overrides) -> Profile:
    defaults = dict(
        name="Test", years_experience=4.5,
        target_titles=["Business Systems Analyst", "Internal Tools Analyst", "Product Analyst"],
        core_skills=["SQL", "requirements", "dashboards", "workflows", "ERP"],
        secondary_skills=["Jira", "Snowflake"],
        exclude_title_terms=["engineer", "intern"],
        needs_sponsorship=True, min_score=40,
    )
    defaults.update(overrides)
    return Profile(**defaults)


def make_job(title="Business Systems Analyst", location="San Francisco, CA", description="", **kw) -> Job:
    return Job(source="ashby", company=kw.pop("company", "Acme"), external_id=kw.pop("id", title),
               title=title, url="u", apply_url="a", location=location,
               description=description or "Gather requirements, write SQL, build dashboards and workflows in the ERP.",
               posted_at=kw.pop("posted_at", NOW - timedelta(days=3)), **kw)


def test_title_score_prefers_close_titles():
    targets = ["Internal Tools Analyst", "Business Systems Analyst"]
    assert title_score("Internal Tools & Data Product Analyst", targets) > 0.8
    assert title_score("Senior Business Systems Analyst", targets) == 1.0
    assert title_score("Account Executive", targets) == 0.0


@pytest.mark.parametrize("location,expected", [
    ("San Francisco, CA", True),
    ("Remote - US: Select locations", True),
    ("US-CA-Menlo Park", True),
    ("SEA, SF, NYC, CHI", True),
    ("Chicago, IL; Atlanta, GA; Toronto, Canada", True),
    ("San Jose, CR", False),
    ("London", False),
    ("Remote", None),
    ("", None),
])
def test_is_us_location(location, expected):
    assert is_us_location(location) is expected


def test_required_years():
    assert required_years("You have 7+ years of experience in analytics") == 7
    assert required_years("3-5 years experience; 10 years of history at the company") == 3
    assert required_years("We were founded 12 years ago") is None


def test_contains_term_handles_plurals_and_word_boundaries():
    text = normalize("Identify where an AI agent could help; SQL-heavy role")
    assert contains_term(text, "AI agents")
    assert contains_term(text, "SQL")
    assert not contains_term(normalize("NoSQL databases"), "SQL")


@pytest.mark.parametrize("text,expected", [
    ("Please note that this position is not eligible for visa sponsorship.", "no"),
    ("We are unable to sponsor visas for this role.", "no"),
    ("Candidates must be authorized to work without sponsorship.", "no"),
    ("Visa sponsorship is available for this position.", "yes"),
    ("Great benefits and snacks.", "unknown"),
])
def test_description_signal(text, expected):
    assert description_signal(text) == expected


def test_sponsor_history_matches_company_suffixes(tmp_path):
    path = tmp_path / "sponsors.csv"
    path.write_text("employer,approvals\nLambda Labs Inc,12\nStripe Inc.,300\n")
    history = SponsorHistory.load(path)
    assert history.approvals("Lambda") == 12
    assert history.approvals("stripe") == 300
    assert history.approvals("Unknown Co") is None


def test_sponsor_history_marks_unstated_postings_likely():
    history = SponsorHistory({"acme": 40})
    match = score_job(make_job(), make_profile(), history, NOW)
    assert match.sponsorship == "likely"
    assert "40 H-1B approvals on record" in match.notes


def test_score_penalizes_senior_and_stale_postings():
    profile = make_profile()
    base = score_job(make_job(), profile, now=NOW).score
    senior = score_job(make_job(title="Principal Business Systems Analyst"), profile, now=NOW)
    stale = score_job(make_job(posted_at=NOW - timedelta(days=200)), profile, now=NOW)
    years = score_job(make_job(description="SQL requirements dashboards. 10+ years of experience."), profile, now=NOW)
    assert senior.score < base and "title is above your level" in senior.notes
    assert stale.score < base and any("days ago" in n for n in stale.notes)
    assert "asks for 10+ years" in years.notes


def test_rank_filters_and_merges_duplicate_postings():
    jobs = [
        make_job(id="1", location="New York, NY"),
        make_job(id="2", location="Seattle, WA"),
        make_job(id="3", title="Software Engineer"),
        make_job(id="4", location="London"),
        make_job(id="5", title="Product Analyst", description="SQL. We cannot sponsor visas."),
        make_job(id="6", title="Office Coordinator", description="Order snacks."),
    ]
    result = rank(jobs, make_profile(), now=NOW)
    assert len(result.matches) == 1
    merged = result.matches[0]
    assert merged.job.location == "New York, NY; Seattle, WA"
    assert "2 postings" in merged.notes
    reasons = sorted(f.reason.split(" (")[0] for f in result.filtered)
    assert reasons == ["location outside US", "posting says no visa sponsorship",
                       "score 15.0 below 40", "title contains 'engineer'"]
