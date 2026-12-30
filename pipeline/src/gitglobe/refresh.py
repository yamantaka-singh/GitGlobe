"""Recheck part of the snapshot against GitHub, without a database.

A daily job runs this. Each run looks up the seventh of the globe that was
checked longest ago and writes the snapshot back in place. Names and their
order never change, because the tiles find a row by its position.

The snapshot is the only copy of the site's data, so every check runs before
anything is written, and a refused run leaves the file as it was.
"""

from __future__ import annotations

import gzip
import json
import zlib
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from .ingest.github import GitHubIngest
from .snapshot import SNAPSHOT_FORMAT, globe_names, row_from_github, write_snapshot

#: One seventh a day rechecks every repository about once a week.
DAYS_PER_CYCLE = 7

#: More repositories than this newly gone or unanswered in one batch means GitHub
#: or our token is at fault, not the repositories. One that was already missing
#: has nothing left to lose, so it does not count.
MAX_LOST_PERCENT = 2

#: How many of the gone repositories a refusal names, so a person can check them.
EXAMPLES = 10

#: GitHub knows neither, so a refresh carries them over.
KEPT_FIELDS = ("summary", "onboardingEase")

Row = dict[str, Any]


@dataclass(frozen=True)
class RefreshResult:
    looked_up: int
    newly_missing: int
    unanswered: int
    repositories: int
    missing: int
    oldest_check: str | None


def _json_lines(path: Path) -> Iterator[Any]:
    """Split on newline bytes only: a description may hold U+2028."""
    try:
        with gzip.open(path, "rb") as lines:
            for number, line in enumerate(lines, start=1):
                try:
                    yield json.loads(line)
                except ValueError:
                    raise ValueError(f"Snapshot line {number} is not valid JSON") from None
    except (OSError, EOFError, zlib.error):
        raise ValueError(f"Cannot read snapshot {path}: missing or damaged") from None


def _is_day(value: Any) -> bool:
    try:
        return date.fromisoformat(value).isoformat() == value
    except (TypeError, ValueError):
        return False


def _is_row(row: Any) -> bool:
    """Only what a refresh relies on; `build-data.ts` checks every field."""
    if not isinstance(row, dict) or not isinstance(row.get("name"), str) or not row["name"]:
        return False
    if row.get("missing") is True:
        return True
    return _is_day(row.get("checkedAt")) and all(field in row for field in KEPT_FIELDS)


def read_snapshot(path: Path) -> list[Row]:
    """Every row in file order. Raises ValueError unless the file is whole."""
    lines = _json_lines(path)
    header = next(lines, None)
    if not isinstance(header, dict) or header.get("format") != SNAPSHOT_FORMAT:
        raise ValueError(f"Snapshot header format must be {SNAPSHOT_FORMAT}")
    rows: list[Row] = []
    seen: set[str] = set()
    for number, row in enumerate(lines, start=2):
        if not _is_row(row):
            raise ValueError(f"Snapshot line {number} is not a repository row")
        if row["name"] in seen:
            raise ValueError(f"Snapshot line {number} repeats {row['name']}")
        seen.add(row["name"])
        rows.append(row)
    if header.get("count") != len(rows):
        raise ValueError(f"Snapshot header says {header.get('count')} rows but {len(rows)} were read")
    return rows


def pick_batch(rows: Sequence[Row], size: int | None = None) -> list[str]:
    """Names to recheck: missing rows first, then oldest check, ties in globe order."""
    if size is None:
        size = -(-len(rows) // DAYS_PER_CYCLE)  # rounded up
    elif size < 1:
        raise ValueError("The batch must be at least 1")
    # Missing rows carry no date, and "" sorts before every date.
    return [row["name"] for row in sorted(rows, key=lambda row: row.get("checkedAt", ""))[:size]]


def merge(rows: Sequence[Row], fetched: Mapping[str, Row | None], today: str) -> list[Row]:
    """The same names in the same order, with answered rows replaced.

    A row without an answer keeps its old `checkedAt`, so a later run retries it.
    """

    def pick(row: Row) -> Row:
        if row["name"] not in fetched:
            return row
        fresh = row_from_github(row["name"], fetched[row["name"]], today)
        if fresh.get("missing") or row.get("missing"):
            return fresh
        merged = {**fresh, **{field: row[field] for field in KEPT_FIELDS}}
        for signal in ("goodFirstIssues", "hasContributing"):
            if signal not in merged and signal in row:
                merged[signal] = row[signal]
        return merged

    return [pick(row) for row in rows]


def _newly_missing(before: Sequence[Row], after: Sequence[Row]) -> list[str]:
    return [
        new["name"]
        for old, new in zip(before, after, strict=True)
        if "missing" in new and "missing" not in old
    ]


def _check_losses(newly_missing: Sequence[str], unanswered: int, looked_up: int) -> None:
    """Raises ValueError when too many repositories were lost at once.

    `unanswered` leaves out the repositories that were already missing.
    """
    lost = len(newly_missing) + unanswered
    if lost * 100 > MAX_LOST_PERCENT * looked_up:
        examples = ", ".join(newly_missing[:EXAMPLES]) or "none"
        raise ValueError(
            f"{lost:,} of {looked_up:,} repositories were lost at once "
            f"({len(newly_missing):,} newly missing, {unanswered:,} unanswered); "
            f"the limit is {MAX_LOST_PERCENT}%. Snapshot left unchanged. "
            f"Newly missing: {examples}"
        )


def _write_status(path: Path, result: RefreshResult, today: str) -> None:
    status = {
        "date": today,
        "repositories": result.repositories,
        "missing": result.missing,
        "oldestCheck": result.oldest_check,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")


async def refresh(
    snapshot: Path,
    tiles: Path,
    tokens: Sequence[str],
    *,
    batch: int | None = None,
    status: Path | None = None,
) -> RefreshResult:
    """Recheck one batch and rewrite `snapshot`. Raises before writing if anything is off."""
    # The HTTP client quotes an illegal header value in the error it logs.
    if not all(token.isascii() and token.isprintable() for token in tokens):
        raise ValueError("GITHUB_TOKEN holds characters that no token has")
    rows = read_snapshot(snapshot)
    if [row["name"] for row in rows] != globe_names(tiles):
        raise ValueError("Snapshot names do not match the globe tiles, in the same order")

    names = pick_batch(rows, batch)
    async with GitHubIngest(tokens) as github:
        fetched = await github.fetch_by_name(names)

    now = datetime.now(timezone.utc)
    today = now.strftime("%Y-%m-%d")
    merged = merge(rows, fetched, today)
    newly_missing = _newly_missing(rows, merged)
    unanswered = set(names) - fetched.keys()
    already_missing = {row["name"] for row in rows if "missing" in row}
    _check_losses(newly_missing, len(unanswered - already_missing), len(names))
    result = RefreshResult(
        looked_up=len(names),
        newly_missing=len(newly_missing),
        unanswered=len(unanswered),
        repositories=len(merged),
        missing=sum("missing" in row for row in merged),
        oldest_check=min((row["checkedAt"] for row in merged if "missing" not in row), default=None),
    )
    # Status first: if it cannot be written, the snapshot is still untouched.
    if status is not None:
        _write_status(status, result, today)
    write_snapshot(snapshot, merged, now)
    return result
