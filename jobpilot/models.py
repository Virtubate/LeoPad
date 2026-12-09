from dataclasses import dataclass, field
from datetime import datetime


@dataclass
class Job:
    source: str
    company: str
    external_id: str
    title: str
    url: str
    apply_url: str
    location: str
    description: str
    remote: bool = False
    department: str = ""
    posted_at: datetime | None = None
    compensation: str = ""

    @property
    def key(self) -> str:
        return f"{self.source}:{self.company}:{self.external_id}"


@dataclass
class Match:
    job: Job
    score: float
    title_score: float
    skill_score: float
    seniority_score: float
    matched_skills: list[str] = field(default_factory=list)
    sponsorship: str = "unknown"
    notes: list[str] = field(default_factory=list)
