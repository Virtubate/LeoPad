import csv
import re
from pathlib import Path

NEGATIVE_PATTERNS = [
    r"(unable|not able|cannot|can ?not|will not|won'?t|do(es)? not|are not able to|is not able to) (to )?(offer |provide |support |consider )?(visa |immigration |employment )?sponsor",
    r"no (visa |immigration )?sponsorship",
    r"not (be )?eligible for (visa |immigration |employment )?sponsorship",
    r"sponsorship (is )?not (available|offered|provided)",
    r"without (the )?(need for |requiring )?(current or future )?(visa |employer |immigration )?sponsorship",
    r"must be (a )?(u\.?s\.? citizen|united states citizen)",
    r"(active|current) (secret|top secret|ts/sci) (security )?clearance",
]
POSITIVE_PATTERNS = [
    r"(visa|h-?1b|immigration) sponsorship (is )?(available|offered|provided)",
    r"(we|will) (can )?(offer|provide|support) (visa |h-?1b |immigration )?sponsorship",
    r"open to sponsor",
    r"(is|are) eligible for (visa |h-?1b |immigration )?sponsorship",
    r"(we|will) sponsor (visas|h-?1b)",
]

_NEG = [re.compile(p, re.I) for p in NEGATIVE_PATTERNS]
_POS = [re.compile(p, re.I) for p in POSITIVE_PATTERNS]


def description_signal(description: str) -> str:
    """Returns 'no', 'yes' or 'unknown' based on what the posting itself says."""
    if any(p.search(description) for p in _NEG):
        return "no"
    if any(p.search(description) for p in _POS):
        return "yes"
    return "unknown"


def _employer_key(name: str) -> str:
    name = re.sub(r"[^a-z0-9 ]", " ", name.lower())
    name = re.sub(r"\b(inc|llc|ltd|corp|corporation|co|company|technologies|technology|labs|pbc)\b", " ", name)
    return re.sub(r"\s+", " ", name).strip()


class SponsorHistory:
    """H-1B approval counts per employer, from a CSV with `employer,approvals` columns."""

    def __init__(self, counts: dict[str, int] | None = None):
        self.counts = counts or {}

    @classmethod
    def load(cls, path: str | Path | None) -> "SponsorHistory":
        if not path or not Path(path).exists():
            return cls()
        counts: dict[str, int] = {}
        with open(path, newline="") as fh:
            for row in csv.DictReader(fh):
                key = _employer_key(row["employer"])
                counts[key] = counts.get(key, 0) + int(row.get("approvals") or 0)
        return cls(counts)

    def approvals(self, company: str) -> int | None:
        return self.counts.get(_employer_key(company)) if self.counts else None
