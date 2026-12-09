import argparse
import logging
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml

from .match import rank
from .models import Job
from .profile import load_profile
from .report import to_csv, to_markdown
from .sources import SOURCES, fetch_company
from .sponsorship import SponsorHistory
from .store import Store

log = logging.getLogger("jobpilot")


def load_companies(path: str | Path) -> list[tuple[str, str, str]]:
    """Returns (source, slug, display name) for every board in the config."""
    data = yaml.safe_load(Path(path).read_text()) or {}
    boards = []
    for source, entries in data.items():
        if source not in SOURCES:
            raise SystemExit(f"unknown source '{source}' in {path}; expected one of {sorted(SOURCES)}")
        for entry in entries or []:
            if isinstance(entry, str):
                boards.append((source, entry, entry.title()))
            else:
                boards.append((source, entry["slug"], entry.get("name", entry["slug"].title())))
    return boards


def fetch_all(boards: list[tuple[str, str, str]], workers: int = 8) -> tuple[list[Job], list[str]]:
    jobs: list[Job] = []
    failures: list[str] = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fetch_company, s, slug, name): (s, slug) for s, slug, name in boards}
        for future in as_completed(futures):
            source, slug = futures[future]
            try:
                found = future.result()
            except Exception as exc:
                failures.append(f"{source}/{slug}: {exc}")
                continue
            if not found:
                failures.append(f"{source}/{slug}: no jobs")
            jobs.extend(found)
    return jobs, failures


def cmd_fetch(args) -> list[str]:
    boards = load_companies(args.companies)
    jobs, failures = fetch_all(boards)
    new_keys = Store(args.db).upsert(jobs)
    print(f"Fetched {len(jobs)} jobs from {len(boards) - len(failures)}/{len(boards)} boards; {len(new_keys)} new.")
    for failure in failures:
        print(f"  skipped {failure}", file=sys.stderr)
    return sorted(new_keys)


def cmd_rank(args, new_keys: set[str] | None = None) -> None:
    profile = load_profile(args.profile)
    history = SponsorHistory.load(args.sponsors) if args.sponsors else None
    since = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
    jobs = Store(args.db).active_jobs(seen_since=since)
    if not jobs:
        raise SystemExit("No jobs in the database yet. Run `jobpilot fetch` first.")
    result = rank(jobs, profile, history)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d")
    md_path, csv_path = out / f"matches-{stamp}.md", out / f"matches-{stamp}.csv"
    md_path.write_text(to_markdown(result, profile.name, new_keys, top=args.top))
    to_csv(result, csv_path)
    print(f"{len(result.matches)} matches out of {len(jobs)} jobs. Report: {md_path} and {csv_path}")
    for i, m in enumerate(result.matches[: min(args.top, 10)], 1):
        print(f"{i:>2}. {m.score:>5.1f}  {m.job.title} - {m.job.company} ({m.job.location})")


def cmd_run(args) -> None:
    new_keys = set(cmd_fetch(args))
    cmd_rank(args, new_keys)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="jobpilot", description="Find and rank jobs for a candidate profile.")
    parser.add_argument("-v", "--verbose", action="store_true")
    sub = parser.add_subparsers(dest="command", required=True)

    def common(p, fetch=False, ranking=False):
        p.add_argument("--db", default="data/jobs.db")
        if fetch:
            p.add_argument("--companies", default="config/companies.yaml")
        if ranking:
            p.add_argument("--profile", required=True)
            p.add_argument("--sponsors", default="data/h1b_sponsors.csv",
                           help="CSV of employer,approvals; skipped if the file is missing")
            p.add_argument("--out", default="reports")
            p.add_argument("--top", type=int, default=30)

    common(sub.add_parser("fetch", help="download current jobs from every board"), fetch=True)
    common(sub.add_parser("rank", help="score stored jobs against a profile"), ranking=True)
    common(sub.add_parser("run", help="fetch, then rank"), fetch=True, ranking=True)
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.WARNING, format="%(levelname)s %(message)s")
    {"fetch": cmd_fetch, "rank": cmd_rank, "run": cmd_run}[args.command](args)


if __name__ == "__main__":
    main()
