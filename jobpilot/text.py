import html
import re
from datetime import datetime, timezone
from functools import lru_cache

_TAG = re.compile(r"<[^>]+>")
_WS = re.compile(r"\s+")


def html_to_text(raw: str) -> str:
    if not raw:
        return ""
    # Greenhouse returns HTML that is itself entity-escaped.
    text = html.unescape(html.unescape(raw))
    text = re.sub(r"<(br|/p|/li|/h\d|/div)[^>]*>", "\n", text, flags=re.I)
    text = _TAG.sub(" ", text)
    return _WS.sub(" ", text).strip()


def normalize(text: str) -> str:
    return _WS.sub(" ", re.sub(r"[^a-z0-9+#&/ ]", " ", text.lower())).strip()


@lru_cache(maxsize=4096)
def _term_pattern(term: str) -> tuple[str, re.Pattern] | None:
    needle = normalize(term)
    if not needle:
        return None
    stem = needle[:-1] if needle.endswith("s") and len(needle) > 3 else needle
    pattern = re.escape(stem) + ("s?" if stem[-1].isalpha() else "")
    return stem, re.compile(rf"(?<![a-z0-9]){pattern}(?![a-z0-9])")


def contains_term(haystack_normalized: str, term: str) -> bool:
    compiled = _term_pattern(term)
    if compiled is None:
        return False
    stem, pattern = compiled
    return stem in haystack_normalized and pattern.search(haystack_normalized) is not None


def parse_datetime(value) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value / 1000, tz=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
