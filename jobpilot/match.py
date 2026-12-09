import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from .models import Job, Match
from .profile import Profile
from .sponsorship import SponsorHistory, description_signal
from .text import contains_term, normalize

TITLE_WEIGHT = 40.0
SKILL_WEIGHT = 45.0
SENIORITY_WEIGHT = 15.0
# Weighted skill hits needed for a full skill score (core skills count double).
SKILL_SATURATION = 18.0

_TITLE_NOISE = {"sr", "senior", "jr", "junior", "i", "ii", "iii", "iv", "&", "and", "of", "the", "-", "/", "lead"}
_TOO_SENIOR = re.compile(r"\b(principal|staff|director|head of|vp|vice president|chief|distinguished)\b", re.I)
_YEARS = re.compile(r"(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?\+?\s*years?", re.I)

US_STATES = (
    "alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho "
    "illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota "
    "mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah "
    "vermont virginia washington wisconsin wyoming"
).split() + ["new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota",
             "rhode island", "south carolina", "south dakota", "west virginia", "district of columbia"]
US_ABBREVS = {
    "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY",
    "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND",
    "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
}
US_CITIES = [
    "san francisco", "san jose", "san diego", "los angeles", "seattle", "bellevue", "new york", "nyc",
    "boston", "austin", "chicago", "denver", "atlanta", "dallas", "houston", "miami", "portland",
    "palo alto", "mountain view", "menlo park", "sunnyvale", "redwood city", "oakland", "irvine",
    "salt lake city", "phoenix", "pittsburgh", "philadelphia", "washington dc", "raleigh", "nashville",
]
US_MARKERS = ["united states", "usa", "u s", "us remote", "remote us", "remote usa", "north america", "americas"]


@dataclass
class Filtered:
    job: Job
    reason: str


@dataclass
class RankResult:
    matches: list[Match] = field(default_factory=list)
    filtered: list[Filtered] = field(default_factory=list)


def _title_tokens(title: str) -> set[str]:
    return {t for t in normalize(title).replace("/", " ").split() if t not in _TITLE_NOISE}


def title_score(title: str, targets: list[str]) -> float:
    job_tokens = _title_tokens(title)
    if not job_tokens or not targets:
        return 0.0
    best = 0.0
    for target in targets:
        target_tokens = _title_tokens(target)
        if not target_tokens:
            continue
        overlap = len(job_tokens & target_tokens)
        recall = overlap / len(target_tokens)
        precision = overlap / len(job_tokens)
        best = max(best, 0.7 * recall + 0.3 * precision)
    return best


def _is_us_part(part: str) -> bool | None:
    lowered = normalize(part)
    if not lowered:
        return None
    if any(re.search(rf"\b{re.escape(m)}\b", lowered) for m in US_MARKERS):
        return True
    if any(re.search(rf"\b{re.escape(s)}\b", lowered) for s in US_STATES):
        return True
    trailing_code = re.search(r",\s*([A-Z]{2})\s*$", part.strip())
    if trailing_code:
        return trailing_code.group(1) in US_ABBREVS
    if any(re.search(rf"(?:,|\s|^){a}\b", part) for a in US_ABBREVS - {"IN", "OR", "ME", "HI"}):
        return True
    if any(c in lowered for c in US_CITIES):
        return True
    if lowered in {"remote", "anywhere", "remote anywhere", "hybrid"}:
        return None
    return False


def is_us_location(location: str, remote: bool = False) -> bool | None:
    """True if any listed location is in the US, False if all are elsewhere, None if it can't tell."""
    parts = [p for p in re.split(r"[;|•]", location or "") if p.strip()]
    verdicts = [_is_us_part(p) for p in parts]
    if any(v is True for v in verdicts):
        return True
    if verdicts and all(v is False for v in verdicts):
        return False
    return None


def required_years(description: str) -> int | None:
    found = []
    for m in _YEARS.finditer(description):
        context = description[m.end(): m.end() + 60].lower()
        if "experience" in context or "of " in context[:4]:
            years = int(m.group(1))
            if 0 < years <= 20:
                found.append(years)
    return min(found) if found else None


def score_job(job: Job, profile: Profile, history: SponsorHistory | None = None,
              now: datetime | None = None) -> Match:
    notes: list[str] = []
    stale_penalty = 0.0
    if job.posted_at and profile.max_posted_days:
        age = (now or datetime.now(timezone.utc)) - job.posted_at
        # Old postings are often still open, so they are ranked lower rather than dropped.
        if age > timedelta(days=profile.max_posted_days):
            stale_penalty = 5.0
            notes.append(f"posted {age.days} days ago")
    t = title_score(job.title, profile.target_titles)

    haystack = normalize(f"{job.title} {job.description}")
    core_hits = [s for s in profile.core_skills if contains_term(haystack, s)]
    secondary_hits = [s for s in profile.secondary_skills if contains_term(haystack, s)]
    weighted = 2 * len(core_hits) + len(secondary_hits)
    s = min(weighted / SKILL_SATURATION, 1.0)

    seniority = 1.0
    if _TOO_SENIOR.search(job.title):
        seniority -= 0.7
        notes.append("title is above your level")
    years = required_years(job.description)
    if years is not None and years > profile.years_experience + 2:
        seniority -= 0.5
        notes.append(f"asks for {years}+ years")
    seniority = max(seniority, 0.0)

    sponsorship = description_signal(job.description)
    if sponsorship == "no":
        notes.append("posting says no visa sponsorship")
    if history is not None:
        approvals = history.approvals(job.company)
        if approvals:
            notes.append(f"{approvals} H-1B approvals on record")
            if sponsorship == "unknown":
                sponsorship = "likely"
        elif approvals is not None:
            notes.append("no H-1B approvals on record")

    total = TITLE_WEIGHT * t + SKILL_WEIGHT * s + SENIORITY_WEIGHT * seniority - stale_penalty
    if profile.preferred_locations and any(
        normalize(loc) in normalize(job.location) for loc in profile.preferred_locations
    ):
        total += 3
        notes.append("preferred location")

    return Match(
        job=job,
        score=round(min(total, 100.0), 1),
        title_score=round(t, 2),
        skill_score=round(s, 2),
        seniority_score=round(seniority, 2),
        matched_skills=core_hits + secondary_hits,
        sponsorship=sponsorship,
        notes=notes,
    )


def filter_reason(job: Job, profile: Profile, now: datetime | None = None) -> str | None:
    title = normalize(job.title)
    for term in profile.exclude_title_terms:
        if contains_term(title, term):
            return f"title contains '{term}'"
    if "US" in profile.countries:
        us = is_us_location(job.location, job.remote)
        if us is False:
            return f"location outside US ({job.location})"
        if us is None and not (profile.remote_ok and job.remote):
            if job.location:
                return f"location unclear ({job.location})"
    return None


def rank(jobs: list[Job], profile: Profile, history: SponsorHistory | None = None,
         now: datetime | None = None) -> RankResult:
    result = RankResult()
    for job in jobs:
        reason = filter_reason(job, profile, now)
        if reason:
            result.filtered.append(Filtered(job, reason))
            continue
        match = score_job(job, profile, history, now)
        if profile.needs_sponsorship and match.sponsorship == "no":
            result.filtered.append(Filtered(job, "posting says no visa sponsorship"))
            continue
        if match.score < profile.min_score:
            result.filtered.append(Filtered(job, f"score {match.score} below {profile.min_score}"))
            continue
        result.matches.append(match)
    result.matches = _merge_duplicate_postings(result.matches)
    result.matches.sort(key=lambda m: m.score, reverse=True)
    return result


def _merge_duplicate_postings(matches: list[Match]) -> list[Match]:
    """Companies often post one role once per city; keep the best one and list every location."""
    groups: dict[tuple[str, str], list[Match]] = {}
    for m in matches:
        groups.setdefault((m.job.company.lower(), normalize(m.job.title)), []).append(m)
    merged = []
    for group in groups.values():
        best = max(group, key=lambda m: m.score)
        if len(group) > 1:
            locations = list(dict.fromkeys(m.job.location for m in group if m.job.location))
            best.job.location = "; ".join(locations)
            best.notes.append(f"{len(group)} postings")
        merged.append(best)
    return merged
