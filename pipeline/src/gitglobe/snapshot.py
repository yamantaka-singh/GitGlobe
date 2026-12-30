"""Export the corpus as one file, so the site can be built without Postgres.

The production site has no database. Everything it shows about a repository is
baked into static files, and this snapshot is what those files are built from.

Format, gzip JSON Lines:

    {"format": 1, "exportedAt": "2026-12-22T10:00:00Z", "count": 198731}
    {"name": "owner/repo", "description": ..., "stars": ..., "checkedAt": "2026-09-03", ...}
    {"name": "owner/gone", "missing": true}

One row per repository on the globe, in globe order. `web/scripts/build-data.ts`
reads it and refuses a file that does not cover the globe exactly.
"""

from __future__ import annotations

import gzip
import json
from collections.abc import Iterable, Sequence
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

SNAPSHOT_FORMAT = 1

#: GitHub's own limit. 398 rows exceed it, one by 229,000 characters, because
#: some accounts paste whole files into the field.
MAX_DESCRIPTION = 350

#: The summary rules match the retired API: a teacher row beats a fill row, and
#: a low-signal README never gets a machine-written sentence.
SNAPSHOT_SQL = """
    SELECT r.full_name, r.description, r.language, r.topics, r.license, r.stars,
           r.pushed_at, r.is_archived, r.fetched_at,
           CASE WHEN r.low_signal THEN NULL ELSE NULLIF(trim(t.summary), '') END AS summary,
           COALESCE(t.onboarding_ease, s.onboarding_ease) AS onboarding_ease
    FROM repo r
    LEFT JOIN LATERAL (
        SELECT summary, onboarding_ease FROM repo_score
        WHERE repo_id = r.id AND source IN (0, 2)
        ORDER BY source ASC LIMIT 1
    ) t ON true
    LEFT JOIN repo_score s ON s.repo_id = r.id AND s.source = 1
    WHERE r.host = 'github' AND r.full_name = ANY($1)
"""


def globe_names(tiles: Path) -> list[str]:
    """Every repository on the globe, in node order."""
    manifest = json.loads((tiles / "manifest.json").read_text(encoding="utf-8"))
    names = [
        name
        for band in manifest["bands"]
        for name in json.loads((tiles / band["names"]).read_text(encoding="utf-8"))
    ]
    if len(names) != manifest["total"]:
        raise ValueError(f"tiles hold {len(names)} names, manifest says {manifest['total']}")
    if len(set(names)) != len(names):
        raise ValueError("tiles hold duplicate names")
    return names


def _day(value: date | datetime | str | None) -> str | None:
    if value is None:
        return None
    return value[:10] if isinstance(value, str) else value.strftime("%Y-%m-%d")


def _description(text: str | None) -> str | None:
    clean = (text or "").strip()
    if len(clean) > MAX_DESCRIPTION:
        clean = clean[: MAX_DESCRIPTION - 1].rstrip() + "…"
    return clean or None


def row_from_db(row: Any) -> dict[str, Any]:
    """One Postgres row. Empty strings become null: absent, not blank."""
    ease = row["onboarding_ease"]
    return {
        "name": row["full_name"],
        "description": _description(row["description"]),
        "language": row["language"] or None,
        "topics": list(row["topics"] or []),
        "license": row["license"] or None,
        "stars": int(row["stars"] or 0),
        "pushedAt": _day(row["pushed_at"]),
        "archived": bool(row["is_archived"]),
        "summary": row["summary"],
        "onboardingEase": None if ease is None else round(float(ease), 1),
        "checkedAt": _day(row["fetched_at"]),
    }


def _issue_count(value: Any) -> int | None:
    if not isinstance(value, dict):
        return None
    count = value.get("totalCount")
    return count if type(count) is int and count >= 0 else None


def _has_contributing(value: Any) -> bool | None:
    if value is None:
        return False
    if isinstance(value, dict):
        path = value.get("resourcePath")
        return bool(isinstance(path, str) and path)
    return None


def row_from_github(name: str, node: dict[str, Any] | None, today: str) -> dict[str, Any]:
    """One GraphQL node, or a `missing` row when the public can no longer see it.

    A repository that went private still answers a token that can read it, and
    must not be published for that.

    Kept under the globe's name even when GitHub reports a rename: the name is
    how tiles and rows are matched, and GitHub redirects the old address.
    """
    if node is None or node["isPrivate"]:
        return {"name": name, "missing": True}
    row: dict[str, Any] = {
        "name": name,
        "description": _description(node.get("description")),
        "language": (node.get("primaryLanguage") or {}).get("name"),
        "topics": [t["topic"]["name"] for t in node["repositoryTopics"]["nodes"]],
        "license": (node.get("licenseInfo") or {}).get("spdxId"),
        "stars": int(node["stargazerCount"]),
        "pushedAt": _day(node.get("pushedAt")),
        "archived": bool(node["isArchived"]),
        "summary": None,
        "onboardingEase": None,
        "checkedAt": today,
    }
    if "goodFirstIssues" in node:
        row["goodFirstIssues"] = _issue_count(node["goodFirstIssues"])
    if "helpWantedIssues" in node:
        row["helpWantedIssues"] = _issue_count(node["helpWantedIssues"])
    if "contributingGuidelines" in node:
        row["hasContributing"] = _has_contributing(node["contributingGuidelines"])
    return row


def write_snapshot(path: Path, rows: Iterable[dict[str, Any]], exported_at: datetime) -> int:
    """Write atomically: a crash leaves the previous snapshot in place."""
    items = list(rows)
    header = {
        "format": SNAPSHOT_FORMAT,
        "exportedAt": exported_at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(items),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".partial")
    # `mtime=0` keeps the bytes identical for identical rows.
    with partial.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as out:
        for item in (header, *items):
            line = json.dumps(item, ensure_ascii=False, separators=(",", ":"))
            out.write(line.encode("utf-8") + b"\n")
    partial.replace(path)
    return len(items)


def assemble(
    names: Sequence[str],
    db_rows: Iterable[Any],
    fetched: dict[str, dict[str, Any] | None],
    today: str,
) -> list[dict[str, Any]]:
    """One row per globe name, in globe order. Raises if any name has no source.

    A fresh lookup beats the stored row, but keeps its summary and score: GitHub
    has neither.
    """
    known = {row["full_name"]: row_from_db(row) for row in db_rows}
    unanswered = [n for n in names if n not in known and n not in fetched]
    if unanswered:
        raise ValueError(f"{len(unanswered)} repositories were never looked up: {unanswered[:3]}")

    def pick(name: str) -> dict[str, Any]:
        if name not in fetched:
            return known[name]
        fresh = row_from_github(name, fetched[name], today)
        if name not in known or fresh.get("missing"):
            return fresh
        kept = {key: known[name][key] for key in ("summary", "onboardingEase")}
        return {**fresh, **kept}

    return [pick(name) for name in names]
