import logging
import time
from collections.abc import Callable

import requests

from .models import Job
from .text import html_to_text, parse_datetime

log = logging.getLogger(__name__)

USER_AGENT = "jobpilot/0.1 (+job search assistant)"


def fetch_json(url: str, *, retries: int = 3, timeout: float = 20.0):
    for attempt in range(retries):
        try:
            resp = requests.get(url, timeout=timeout, headers={"User-Agent": USER_AGENT})
        except requests.RequestException as exc:
            if attempt == retries - 1:
                raise
            log.debug("retrying %s after %s", url, exc)
        else:
            if resp.status_code == 404:
                return None
            if resp.status_code < 500 and resp.status_code != 429:
                resp.raise_for_status()
                return resp.json()
            if attempt == retries - 1:
                resp.raise_for_status()
        time.sleep(2**attempt)
    return None


def parse_greenhouse(company: str, data: dict) -> list[Job]:
    jobs = []
    for item in data.get("jobs", []):
        departments = item.get("departments") or []
        jobs.append(
            Job(
                source="greenhouse",
                company=company,
                external_id=str(item["id"]),
                title=item.get("title", "").strip(),
                url=item.get("absolute_url", ""),
                apply_url=item.get("absolute_url", ""),
                location=(item.get("location") or {}).get("name", ""),
                description=html_to_text(item.get("content", "")),
                department=departments[0]["name"] if departments else "",
                posted_at=parse_datetime(item.get("first_published") or item.get("updated_at")),
            )
        )
    return jobs


def parse_lever(company: str, data: list) -> list[Job]:
    jobs = []
    for item in data:
        categories = item.get("categories") or {}
        parts = [item.get("descriptionPlain", "")]
        for section in item.get("lists") or []:
            parts.append(section.get("text", ""))
            parts.append(html_to_text(section.get("content", "")))
        parts.append(item.get("additionalPlain", ""))
        salary = item.get("salaryRange") or {}
        jobs.append(
            Job(
                source="lever",
                company=company,
                external_id=item["id"],
                title=item.get("text", "").strip(),
                url=item.get("hostedUrl", ""),
                apply_url=item.get("applyUrl", ""),
                location=categories.get("location", ""),
                description=" ".join(p for p in parts if p).strip(),
                remote=item.get("workplaceType") == "remote",
                department=categories.get("department", ""),
                posted_at=parse_datetime(item.get("createdAt")),
                compensation=(
                    f"{salary.get('min')}-{salary.get('max')} {salary.get('currency', '')}".strip()
                    if salary.get("min")
                    else ""
                ),
            )
        )
    return jobs


def parse_ashby(company: str, data: dict) -> list[Job]:
    jobs = []
    for item in data.get("jobs", []):
        if item.get("isListed") is False:
            continue
        locations = [item.get("location", "")] + [
            loc.get("location", "") for loc in item.get("secondaryLocations") or []
        ]
        comp = item.get("compensation") or {}
        jobs.append(
            Job(
                source="ashby",
                company=company,
                external_id=item["id"],
                title=item.get("title", "").strip(),
                url=item.get("jobUrl", ""),
                apply_url=item.get("applyUrl", ""),
                location="; ".join(loc for loc in locations if loc),
                description=item.get("descriptionPlain") or html_to_text(item.get("descriptionHtml", "")),
                remote=bool(item.get("isRemote")) or item.get("workplaceType") == "Remote",
                department=item.get("department", ""),
                posted_at=parse_datetime(item.get("publishedAt")),
                compensation=comp.get("scrapeableCompensationSalarySummary") or comp.get("compensationTierSummary") or "",
            )
        )
    return jobs


SOURCES: dict[str, tuple[Callable[[str], str], Callable]] = {
    "greenhouse": (
        lambda slug: f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true",
        parse_greenhouse,
    ),
    "lever": (lambda slug: f"https://api.lever.co/v0/postings/{slug}?mode=json", parse_lever),
    "ashby": (
        lambda slug: f"https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true",
        parse_ashby,
    ),
}


def fetch_company(source: str, slug: str, company: str | None = None) -> list[Job]:
    url_for, parse = SOURCES[source]
    data = fetch_json(url_for(slug))
    if data is None:
        log.warning("no %s board found for %s", source, slug)
        return []
    return parse(company or slug, data)
