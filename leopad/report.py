import csv
from pathlib import Path

from .match import RankResult

SPONSORSHIP_LABELS = {"yes": "offered", "likely": "likely", "no": "not offered", "unknown": "not stated"}


def to_markdown(result: RankResult, profile_name: str, new_keys: set[str] | None = None, top: int = 30) -> str:
    new_keys = new_keys or set()
    lines = [
        f"# Job matches for {profile_name}",
        "",
        f"{len(result.matches)} jobs passed the filters; {len(result.filtered)} were filtered out.",
        "",
        "| # | Score | Role | Company | Location | Sponsorship | Why |",
        "|---|---|---|---|---|---|---|",
    ]
    for i, m in enumerate(result.matches[:top], 1):
        job = m.job
        flag = " (new)" if job.key in new_keys else ""
        why = ", ".join(m.matched_skills[:6])
        if m.notes:
            why += ("; " if why else "") + "; ".join(m.notes)
        cells = [str(i), f"{m.score:.0f}", f"[{job.title}]({job.url}){flag}", job.company,
                 job.location or "-", SPONSORSHIP_LABELS.get(m.sponsorship, m.sponsorship), why]
        lines.append("| " + " | ".join(c.replace("|", "/") for c in cells) + " |")
    return "\n".join(lines) + "\n"


def to_csv(result: RankResult, path: str | Path) -> None:
    with open(path, "w", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["score", "title", "company", "location", "sponsorship", "matched_skills",
                         "notes", "posted_at", "url", "apply_url", "compensation"])
        for m in result.matches:
            job = m.job
            writer.writerow([
                m.score, job.title, job.company, job.location, m.sponsorship, "; ".join(m.matched_skills),
                "; ".join(m.notes), job.posted_at.date().isoformat() if job.posted_at else "",
                job.url, job.apply_url, job.compensation,
            ])
