"""Put the written sentences into the snapshot.

    python -m gitglobe.summaries.merge OLD SUMMARIES NEW --least 0.7

Standard library only. The job that runs this may write to the repository, so it
installs nothing and trusts nothing: every sentence is checked again, and every
row that gets none is copied byte for byte.
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
from pathlib import Path
from typing import Any

from .sentence import SCORES, is_thin, problem


def _is_line(line: Any) -> bool:
    return (
        isinstance(line, dict)
        and isinstance(line.get("name"), str)
        and isinstance(line.get("summary"), str)
        and problem(line["summary"]) is None
        and all(type(line.get(key)) in (int, float) and 0 <= line[key] <= 1 for key in SCORES)
    )


def read_summaries(path: Path) -> dict[str, dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}
    for number, text in enumerate(path.read_bytes().splitlines(), start=1):
        line = json.loads(text)
        if not _is_line(line) or line["name"] in found:
            raise ValueError(f"Summary line {number} is not one the writing job makes")
        found[line["name"]] = line
    return found


def _new_line(text: bytes, line: dict[str, Any] | None, least: float) -> bytes:
    if line is None or min(line[key] for key in SCORES) < least:
        return text
    row = json.loads(text)
    # The nightly refresh may have changed the row since the sentence was written.
    if row.get("missing") or row["summary"] or not is_thin(row):
        return text
    new = {**row, "summary": line["summary"]}
    return json.dumps(new, ensure_ascii=False, separators=(",", ":")).encode() + b"\n"


def merge(old: Path, summaries: Path, new: Path, least: float) -> int:
    """How many rows got a sentence. Raises ValueError and writes nothing if anything is off; returns 0 without writing if none qualified."""
    if not 0 <= least <= 1:
        raise ValueError("The least score must be between 0 and 1")
    found = read_summaries(summaries)
    with gzip.open(old, "rb") as file:
        header, *rows = list(file)
    names = [json.loads(row)["name"] for row in rows]
    unknown = found.keys() - set(names)
    if unknown:
        raise ValueError(f"{len(unknown)} summaries are for projects that are not on the globe")
    merged = [_new_line(row, found.get(name), least) for name, row in zip(names, rows, strict=True)]
    added = sum(before != after for before, after in zip(rows, merged, strict=True))
    if not added:
        return 0
    new.write_bytes(gzip.compress(b"".join([header, *merged]), mtime=0))
    return added


def main() -> int:
    parser = argparse.ArgumentParser(description="Put written summaries into the snapshot")
    for name in ("old", "summaries", "new"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--least", type=float, required=True, help="leave out sentences that score lower")
    args = parser.parse_args()
    try:
        added = merge(args.old, args.summaries, args.new, args.least)
    except (ValueError, OSError, EOFError) as exc:
        print(f"merge: {exc}", file=sys.stderr)
        return 1
    print(f"{added:,} projects got a summary")
    return 0


if __name__ == "__main__":
    sys.exit(main())
