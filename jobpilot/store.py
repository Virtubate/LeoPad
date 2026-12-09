import json
import sqlite3
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

from .models import Job
from .text import parse_datetime

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL
);
"""


class Store:
    def __init__(self, path: str | Path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.executescript(SCHEMA)

    def upsert(self, jobs: list[Job]) -> set[str]:
        """Saves jobs and returns the keys that were not seen before."""
        now = datetime.now(timezone.utc).isoformat()
        existing = {row[0] for row in self.db.execute("SELECT key FROM jobs")}
        new_keys = set()
        for job in jobs:
            payload = asdict(job)
            payload["posted_at"] = job.posted_at.isoformat() if job.posted_at else None
            data = json.dumps(payload)
            if job.key in existing:
                self.db.execute("UPDATE jobs SET data = ?, last_seen = ? WHERE key = ?", (data, now, job.key))
            else:
                self.db.execute("INSERT INTO jobs VALUES (?, ?, ?, ?)", (job.key, data, now, now))
                new_keys.add(job.key)
        self.db.commit()
        return new_keys

    def active_jobs(self, seen_since: str | None = None) -> list[Job]:
        query, args = "SELECT data FROM jobs", ()
        if seen_since:
            query, args = query + " WHERE last_seen >= ?", (seen_since,)
        jobs = []
        for (data,) in self.db.execute(query, args):
            payload = json.loads(data)
            payload["posted_at"] = parse_datetime(payload.get("posted_at"))
            jobs.append(Job(**payload))
        return jobs
