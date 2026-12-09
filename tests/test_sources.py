from jobpilot.sources import parse_ashby, parse_greenhouse, parse_lever


def test_parse_greenhouse_unescapes_content():
    data = {"jobs": [{
        "id": 1, "title": " Business Systems Analyst ", "absolute_url": "https://x/1",
        "location": {"name": "Remote - USA"}, "content": "&lt;p&gt;Own &amp;amp; ship SQL&lt;/p&gt;",
        "departments": [{"name": "Finance"}], "first_published": "2026-11-01T10:00:00-05:00",
    }]}
    [job] = parse_greenhouse("Acme", data)
    assert job.title == "Business Systems Analyst"
    assert job.description == "Own & ship SQL"
    assert job.department == "Finance"
    assert job.posted_at.isoformat() == "2026-11-01T10:00:00-05:00"
    assert job.key == "greenhouse:Acme:1"


def test_parse_lever_joins_sections_and_salary():
    data = [{
        "id": "abc", "text": "Data Analyst", "hostedUrl": "h", "applyUrl": "a",
        "categories": {"location": "New York, NY", "department": "Ops"},
        "descriptionPlain": "Intro.", "lists": [{"text": "You will", "content": "<li>Write SQL</li>"}],
        "workplaceType": "remote", "createdAt": 1764547200000,
        "salaryRange": {"min": 100000, "max": 130000, "currency": "USD"},
    }]
    [job] = parse_lever("Acme", data)
    assert "Write SQL" in job.description and "You will" in job.description
    assert job.remote is True
    assert job.compensation == "100000-130000 USD"
    assert job.posted_at.year == 2025


def test_parse_ashby_skips_unlisted_and_merges_locations():
    data = {"jobs": [
        {"id": "1", "title": "Product Analyst", "jobUrl": "j", "applyUrl": "a", "location": "San Francisco",
         "secondaryLocations": [{"location": "Remote"}], "descriptionPlain": "SQL", "isListed": True,
         "workplaceType": "Hybrid", "compensation": {"compensationTierSummary": "$120K - $150K"}},
        {"id": "2", "title": "Hidden", "isListed": False},
    ]}
    [job] = parse_ashby("Lambda", data)
    assert job.location == "San Francisco; Remote"
    assert job.compensation == "$120K - $150K"
