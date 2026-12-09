from datetime import datetime, timezone

from jobpilot.cli import load_companies
from jobpilot.models import Job
from jobpilot.profile import load_profile
from jobpilot.store import Store


def _job(job_id: str) -> Job:
    return Job(source="lever", company="Acme", external_id=job_id, title="Analyst", url="u", apply_url="a",
               location="Remote", description="SQL", posted_at=datetime(2026, 12, 1, tzinfo=timezone.utc))


def test_store_reports_only_new_jobs(tmp_path):
    store = Store(tmp_path / "jobs.db")
    assert store.upsert([_job("1"), _job("2")]) == {"lever:Acme:1", "lever:Acme:2"}
    assert store.upsert([_job("2"), _job("3")]) == {"lever:Acme:3"}
    jobs = {j.key: j for j in store.active_jobs()}
    assert len(jobs) == 3
    assert jobs["lever:Acme:1"].posted_at == datetime(2026, 12, 1, tzinfo=timezone.utc)


def test_load_companies_accepts_strings_and_mappings(tmp_path):
    path = tmp_path / "companies.yaml"
    path.write_text("greenhouse:\n  - stripe\nashby:\n  - {slug: lambda, name: Lambda}\n")
    assert load_companies(path) == [("greenhouse", "stripe", "Stripe"), ("ashby", "lambda", "Lambda")]


def test_bundled_config_and_profile_load():
    boards = load_companies("config/companies.yaml")
    assert ("ashby", "lambda", "Lambda") in boards
    profile = load_profile("profiles/rahul.yaml")
    assert profile.needs_sponsorship is True
    assert "Internal Tools Analyst" in profile.target_titles
