from dataclasses import dataclass, field
from pathlib import Path

import yaml


@dataclass
class Profile:
    name: str
    years_experience: float
    target_titles: list[str]
    core_skills: list[str]
    secondary_skills: list[str] = field(default_factory=list)
    exclude_title_terms: list[str] = field(default_factory=list)
    needs_sponsorship: bool = False
    countries: list[str] = field(default_factory=lambda: ["US"])
    preferred_locations: list[str] = field(default_factory=list)
    remote_ok: bool = True
    max_posted_days: int = 30
    min_score: float = 45.0


def load_profile(path: str | Path) -> Profile:
    data = yaml.safe_load(Path(path).read_text())
    search = data.get("search", {})
    skills = data.get("skills", {})
    return Profile(
        name=data["name"],
        years_experience=float(data.get("years_experience", 0)),
        target_titles=search.get("target_titles", []),
        exclude_title_terms=search.get("exclude_title_terms", []),
        core_skills=skills.get("core", []),
        secondary_skills=skills.get("secondary", []),
        needs_sponsorship=bool(data.get("work_authorization", {}).get("needs_sponsorship", False)),
        countries=search.get("countries", ["US"]),
        preferred_locations=search.get("preferred_locations", []),
        remote_ok=search.get("remote_ok", True),
        max_posted_days=int(search.get("max_posted_days", 30)),
        min_score=float(search.get("min_score", 45)),
    )
