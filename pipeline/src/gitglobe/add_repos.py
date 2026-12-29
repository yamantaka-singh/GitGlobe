"""Discover new public GitHub repositories and append them to band-2 + snapshot.

Leaves every existing repository coordinate, band-0/band-1 tile, and graph.bin
untouched (`web/src/graph/format.ts` returns empty edges for node >= nodeCount).
New repos are placed at the spherical mean of their top metadata neighbors
(topics + description words + language), given an interpolated `starRank` from
existing `(stars, starRank)` rungs, and left with `score` and `brain` as `null`.
"""

from __future__ import annotations

import json
import math
import re
import struct
from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np

from .ingest.github import GitHubIngest
from .project.cluster import spherical_mean, to_angles, to_unit_vectors
from .rank.global_scale import StarScale, star_magnitude
from .refresh import read_snapshot
from .snapshot import globe_names, row_from_github, write_snapshot
from .tiles.format import (
    BYTES_PER_POINT,
    PHI_QUANT,
    SIZE_QUANT,
    THETA_QUANT,
    TILE_HEADER_BYTES,
    TILE_MAGIC,
    quantise_phi,
    quantise_size,
    quantise_theta,
)

NAME_RE = re.compile(r"^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$")
WORD_RE = re.compile(r"[a-z0-9][a-z0-9+-]{2,}")
STOPWORDS = frozenset({
    "the", "and", "for", "with", "that", "this", "from", "your", "you", "are",
    "was", "were", "have", "has", "had", "not", "but", "into", "via", "over",
    "all", "can", "will", "use", "using", "used", "out", "new", "one", "two",
    "more", "less", "just", "now", "how", "why", "what", "when", "where",
    "which", "their", "our", "its", "his", "her", "tool", "tools", "app",
    "project", "repo", "repository", "library", "framework", "package", "cli",
    "simple", "fast", "easy", "modern", "lightweight", "open", "source",
    "free", "built", "written", "based", "powered", "made", "support",
})

TOP_NEIGHBORS = 5
MAX_DF = 5_000
TOPIC_WEIGHT = 3.0
WORD_WEIGHT = 1.0
LANG_BONUS = 2.0
# ponytail: metadata-only neighbor placement (zero extra secrets/vectors);
# upgrade to saved NVIDIA anchor vectors on a release if placement drifts.


@dataclass(frozen=True)
class AddReposResult:
    added: int
    discovered: int
    total: int
    min_stars: int


def is_valid_repo_name(name: Any) -> bool:
    if not isinstance(name, str) or not NAME_RE.fullmatch(name):
        return False
    owner, repo = name.split("/", 1)
    return owner not in (".", "..") and repo not in (".", "..")


def _safe_lang(row: dict[str, Any]) -> str | None:
    lang = row.get("language")
    return lang.strip().lower() if isinstance(lang, str) and lang.strip() else None


def _tokens(row: dict[str, Any]) -> tuple[set[str], set[str]]:
    topics = {
        t.strip().lower()
        for t in (row.get("topics") or [])
        if isinstance(t, str) and t.strip()
    }
    desc = row.get("description") or ""
    words = {
        w for w in WORD_RE.findall(desc.lower())
        if w not in STOPWORDS and w not in topics
    } if isinstance(desc, str) else set()
    return topics, words


def _read_tile_raw(path: Path) -> tuple[int, int, int, bytes]:
    blob = path.read_bytes()
    if len(blob) < TILE_HEADER_BYTES:
        raise ValueError(f"Tile {path} is truncated")
    magic, n, version, band, _reserved = struct.unpack_from("<IIHHI", blob, 0)
    if magic != TILE_MAGIC:
        raise ValueError(f"Tile {path} has bad magic {magic:#x}")
    expected = TILE_HEADER_BYTES + BYTES_PER_POINT * n
    if len(blob) != expected:
        raise ValueError(f"Tile {path} has {len(blob)} bytes, expected {expected}")
    return n, version, band, blob


def _tile_columns(blob: bytes, n: int) -> tuple[bytes, bytes, bytes, bytes, bytes, bytes]:
    """Raw column slices so existing points remain byte-for-byte identical."""
    o0 = TILE_HEADER_BYTES
    o1 = o0 + 2 * n
    o2 = o1 + 2 * n
    o3 = o2 + 4 * n
    o4 = o3 + 2 * n
    o5 = o4 + n
    o6 = o5 + n
    return blob[o0:o1], blob[o1:o2], blob[o2:o3], blob[o3:o4], blob[o4:o5], blob[o5:o6]


def _load_globe_geometry(
    tiles: Path, manifest: dict[str, Any],
) -> tuple[np.ndarray, np.ndarray, int, float, float, int]:
    """Unit vectors, domains, max repo_id, band-2 normalized size bounds, mode domain."""
    thetas: list[np.ndarray] = []
    phis: list[np.ndarray] = []
    domains: list[np.ndarray] = []
    max_id = 0
    band2_min = 0.17
    band2_max = 0.36

    for entry in manifest["bands"]:
        n, _ver, band, blob = _read_tile_raw(tiles / entry["file"])
        if n != entry["count"]:
            raise ValueError(f"{entry['file']} has {n} points, manifest says {entry['count']}")
        raw_t, raw_p, raw_id, raw_s, raw_d, _raw_f = _tile_columns(blob, n)
        thetas.append(np.frombuffer(raw_t, dtype="<i2").astype(np.float64) / THETA_QUANT * math.pi)
        phis.append(np.frombuffer(raw_p, dtype="<u2").astype(np.float64) / PHI_QUANT * (2.0 * math.pi))
        domains.append(np.frombuffer(raw_d, dtype="<u1"))
        if n:
            max_id = max(max_id, int(np.frombuffer(raw_id, dtype="<u4").max()))
            if band == 2:
                sizes = np.frombuffer(raw_s, dtype="<u2").astype(np.float64) / SIZE_QUANT
                band2_min = float(sizes.min())
                band2_max = float(sizes.max())

    all_theta = np.concatenate(thetas) if thetas else np.zeros(0, dtype=np.float64)
    all_phi = np.concatenate(phis) if phis else np.zeros(0, dtype=np.float64)
    all_domain = np.concatenate(domains) if domains else np.zeros(0, dtype=np.uint8)
    vectors = to_unit_vectors(all_theta, all_phi) if len(all_theta) else np.zeros((0, 3), dtype=np.float64)
    mode_domain = int(np.bincount(all_domain).argmax()) if len(all_domain) else 0
    return vectors, all_domain, max_id, band2_min, band2_max, mode_domain


def _write_atomic(path: Path, data: bytes) -> None:
    partial = path.with_name(path.name + ".partial")
    partial.write_bytes(data)
    partial.replace(path)


def _load_star_rank_rungs(
    tiles: Path, manifest: dict[str, Any], rows: Sequence[dict[str, Any]],
) -> tuple[list[int], list[float]]:
    """Sorted monotonic (stars, starRank) rungs from existing snapshot + meta sidecars."""
    by_stars: dict[int, list[float]] = defaultdict(list)
    offset = 0
    for entry in manifest["bands"]:
        meta = json.loads((tiles / entry["meta"]).read_text(encoding="utf-8"))
        ranks = meta.get("starRank") or []
        for i in range(entry["count"]):
            row = rows[offset + i]
            if row.get("missing") or i >= len(ranks):
                continue
            rank = ranks[i]
            raw_stars = row.get("stars")
            if (
                type(raw_stars) is int
                and raw_stars > 0
                and isinstance(rank, (int, float))
                and not isinstance(rank, bool)
                and math.isfinite(rank)
                and rank > 0
            ):
                by_stars[raw_stars].append(float(rank))
        offset += entry["count"]

    if not by_stars:
        return [], []
    # Drop singleton buckets (e.g. a repo whose stars dropped since calibration)
    # when denser buckets exist.
    min_count = 3 if any(len(vals) >= 3 for vals in by_stars.values()) else 1
    raw_pairs = [
        (stars, sorted(vals)[len(vals) // 2])
        for stars, vals in sorted(by_stars.items())
        if len(vals) >= min_count
    ]
    # Walk from highest stars downward with a running max so a low-star outlier
    # cannot flatten every higher rung.
    thresholds: list[int] = []
    counts: list[float] = []
    running_max = 0.0
    for stars, med in reversed(raw_pairs):
        running_max = max(running_max, med)
        thresholds.append(stars)
        counts.append(running_max)
    thresholds.reverse()
    counts.reverse()
    return thresholds, counts


def interpolate_star_rank(stars: int, thresholds: Sequence[int], counts: Sequence[float]) -> int | None:
    """Log-log linear interpolation via `StarScale.rank_of` (2-rung fallback if needed)."""
    if not thresholds or len(thresholds) != len(counts):
        return None
    if len(thresholds) >= 3:
        return StarScale(thresholds=list(thresholds), counts=list(counts)).rank_of(stars)
    x = max(0.0, float(stars))
    if x <= thresholds[0]:
        return max(1, int(round(counts[0])))
    if x >= thresholds[-1]:
        return max(1, int(round(counts[-1])))
    lx0, lx1, lx = math.log(thresholds[0] + 1), math.log(thresholds[-1] + 1), math.log(x + 1)
    span = lx1 - lx0
    if span <= 0 or counts[0] <= 0 or counts[-1] <= 0:
        return max(1, int(round(counts[0])))
    t = (lx - lx0) / span
    return max(1, int(round(math.exp(math.log(counts[0]) + t * (math.log(counts[-1]) - math.log(counts[0]))))))


class MetadataPlacer:
    """Places new repos at the spherical mean of their top metadata neighbors."""

    def __init__(
        self,
        rows: Sequence[dict[str, Any]],
        vectors: np.ndarray,
        domains: np.ndarray,
        mode_domain: int,
    ) -> None:
        self._vectors = vectors
        self._domains = domains
        self._mode_domain = mode_domain
        self._langs: list[str | None] = []
        topic_post: dict[str, list[int]] = defaultdict(list)
        word_post: dict[str, list[int]] = defaultdict(list)
        lang_ids: dict[str, list[int]] = defaultdict(list)

        for idx, row in enumerate(rows):
            if row.get("missing"):
                self._langs.append(None)
                continue
            lang = _safe_lang(row)
            self._langs.append(lang)
            if lang:
                lang_ids[lang].append(idx)
            topics, words = _tokens(row)
            for t in topics:
                topic_post[t].append(idx)
            for w in words:
                word_post[w].append(idx)

        self._topic_post = {k: v for k, v in topic_post.items() if len(v) <= MAX_DF}
        self._word_post = {k: v for k, v in word_post.items() if len(v) <= MAX_DF}
        self._lang_fallback: dict[str, tuple[float, float, int]] = {}
        for lang, ids in lang_ids.items():
            mean_vec = spherical_mean(vectors[ids])
            th, ph = to_angles(mean_vec.reshape(1, 3))
            dom = int(np.bincount(domains[ids]).argmax())
            self._lang_fallback[lang] = (float(th[0]), float(ph[0]), dom)

    def place(self, row: dict[str, Any]) -> tuple[float, float, int]:
        lang = _safe_lang(row)
        topics, words = _tokens(row)
        scores: Counter[int] = Counter()
        for t in topics:
            for idx in self._topic_post.get(t, ()):
                scores[idx] += TOPIC_WEIGHT
        for w in words:
            for idx in self._word_post.get(w, ()):
                scores[idx] += WORD_WEIGHT

        if scores:
            if lang:
                for idx in list(scores):
                    if self._langs[idx] == lang:
                        scores[idx] += LANG_BONUS
            # Highest score first; smaller index breaks ties deterministically.
            top = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_NEIGHBORS]
            top_ids = [idx for idx, _ in top]
            mean_vec = spherical_mean(self._vectors[top_ids])
            th, ph = to_angles(mean_vec.reshape(1, 3))
            dom_votes: Counter[int] = Counter()
            for idx, weight in top:
                dom_votes[int(self._domains[idx])] += weight
            best_dom = sorted(
                dom_votes.items(),
                key=lambda kv: (-kv[1], kv[0] != int(self._domains[top_ids[0]]), kv[0]),
            )[0][0]
            return float(th[0]), float(ph[0]), int(best_dom)

        if lang and lang in self._lang_fallback:
            return self._lang_fallback[lang]
        return 0.0, 0.0, self._mode_domain


def filter_candidates(
    nodes: Iterable[dict[str, Any]],
    existing_names: Iterable[str],
    *,
    min_stars: int,
    max_new: int,
    today: str,
) -> list[dict[str, Any]]:
    """Keep valid, public, non-fork, non-archived, unseen repos up to `max_new`."""
    seen = {name.lower() for name in existing_names}
    picked: list[dict[str, Any]] = []

    for node in nodes:
        if not isinstance(node, dict):
            continue
        name = node.get("nameWithOwner")
        if not is_valid_repo_name(name):
            continue
        key = name.lower()
        if key in seen:
            continue
        # Fail closed on missing or non-boolean visibility/status flags.
        if (
            node.get("isPrivate") is not False
            or node.get("isFork") is not False
            or node.get("isArchived") is not False
        ):
            continue
        raw_stars = node.get("stargazerCount")
        if type(raw_stars) is not int or raw_stars < min_stars:
            continue
        raw_topics = node.get("repositoryTopics")
        topic_nodes = raw_topics.get("nodes") if isinstance(raw_topics, dict) else None
        clean_topics = [
            {"topic": {"name": t["topic"]["name"]}}
            for t in (topic_nodes if isinstance(topic_nodes, list) else ())
            if isinstance(t, dict)
            and isinstance(t.get("topic"), dict)
            and isinstance(t["topic"].get("name"), str)
        ]
        safe_node = {
            **node,
            "description": node.get("description") if isinstance(node.get("description"), str) else None,
            "primaryLanguage": node.get("primaryLanguage") if isinstance(node.get("primaryLanguage"), dict) else None,
            "licenseInfo": node.get("licenseInfo") if isinstance(node.get("licenseInfo"), dict) else None,
            "repositoryTopics": {"nodes": clean_topics},
            "pushedAt": node.get("pushedAt") if isinstance(node.get("pushedAt"), str) else None,
        }
        row = row_from_github(name, safe_node, today)
        if row.get("missing"):
            continue
        # Skip zero-metadata repos (no description, topics, or language to place them by).
        if not row.get("description") and not row.get("topics") and not row.get("language"):
            continue
        seen.add(key)
        picked.append(row)

    picked.sort(key=lambda r: (-int(r["stars"]), r["name"].lower()))
    return picked[:max_new]


def append_to_globe(
    tiles: Path,
    snapshot: Path,
    new_rows: Sequence[dict[str, Any]],
    *,
    out_tiles: Path | None = None,
    out_snapshot: Path | None = None,
    exported_at: datetime | None = None,
    min_stars: int = 100,
    discovered: int = 0,
) -> AddReposResult:
    """Append `new_rows` to band-2 + snapshot. Writes nothing when `new_rows` is empty."""
    manifest_path = tiles / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not new_rows:
        return AddReposResult(
            added=0, discovered=discovered, total=int(manifest["total"]), min_stars=min_stars
        )

    names = globe_names(tiles)
    rows = read_snapshot(snapshot)
    if len(rows) != len(names):
        raise ValueError(f"snapshot has {len(rows)} rows, tiles have {len(names)} names")
    if [r["name"] for r in rows] != names:
        raise ValueError("snapshot names do not match tile order")

    vectors, domains, max_id, band2_min, band2_max, mode_domain = _load_globe_geometry(tiles, manifest)
    thresholds, counts = _load_star_rank_rungs(tiles, manifest, rows)
    placer = MetadataPlacer(rows, vectors, domains, mode_domain)

    band2_entry = next((b for b in manifest["bands"] if b["band"] == 2), None)
    if band2_entry is None or manifest["bands"][-1]["band"] != 2:
        raise ValueError("manifest must end with band 2")

    n_old, version, band, old_blob = _read_tile_raw(tiles / band2_entry["file"])
    old_t, old_p, old_id, old_s, old_d, old_f = _tile_columns(old_blob, n_old)

    new_theta = np.empty(len(new_rows), dtype=np.float64)
    new_phi = np.empty(len(new_rows), dtype=np.float64)
    new_dom = np.empty(len(new_rows), dtype=np.uint8)
    new_size = np.empty(len(new_rows), dtype=np.float64)
    new_ranks: list[int | None] = []

    for i, row in enumerate(new_rows):
        th, ph, dom = placer.place(row)
        new_theta[i] = th
        new_phi[i] = ph
        new_dom[i] = dom
        new_size[i] = float(np.clip(star_magnitude(row["stars"]), band2_min, band2_max))
        new_ranks.append(interpolate_star_rank(int(row["stars"]), thresholds, counts))

    new_ids = np.arange(max_id + 1, max_id + 1 + len(new_rows), dtype="<u4")
    new_flags = np.zeros(len(new_rows), dtype=np.uint8)

    n_total_band2 = n_old + len(new_rows)
    header = struct.pack("<IIHHI", TILE_MAGIC, n_total_band2, version, band, 0)
    new_blob = b"".join([
        header,
        old_t, quantise_theta(new_theta).astype("<i2").tobytes(),
        old_p, quantise_phi(new_phi).astype("<u2").tobytes(),
        old_id, new_ids.tobytes(),
        old_s, quantise_size(new_size).astype("<u2").tobytes(),
        old_d, new_dom.tobytes(),
        old_f, new_flags.tobytes(),
    ])
    expected_bytes = TILE_HEADER_BYTES + BYTES_PER_POINT * n_total_band2
    if len(new_blob) != expected_bytes:
        raise AssertionError(f"band-2.bin is {len(new_blob)} bytes, expected {expected_bytes}")

    old_names = json.loads((tiles / band2_entry["names"]).read_text(encoding="utf-8"))
    new_names_list = old_names + [r["name"] for r in new_rows]

    old_meta = json.loads((tiles / band2_entry["meta"]).read_text(encoding="utf-8"))
    new_meta = {
        "score": list(old_meta.get("score") or [None] * n_old) + [None] * len(new_rows),
        "starRank": list(old_meta.get("starRank") or [None] * n_old) + new_ranks,
        "brain": list(old_meta.get("brain") or [None] * n_old) + [None] * len(new_rows),
    }

    new_manifest = json.loads(json.dumps(manifest))
    new_manifest["total"] = int(manifest["total"]) + len(new_rows)
    for entry in new_manifest["bands"]:
        if entry["band"] == 2:
            entry["count"] = n_total_band2
            entry["bytes"] = len(new_blob)

    dest_tiles = out_tiles or tiles
    dest_tiles.mkdir(parents=True, exist_ok=True)
    _write_atomic(dest_tiles / band2_entry["file"], new_blob)
    _write_atomic(
        dest_tiles / band2_entry["names"],
        json.dumps(new_names_list, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
    )
    _write_atomic(
        dest_tiles / band2_entry["meta"],
        json.dumps(new_meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
    )
    _write_atomic(
        dest_tiles / "manifest.json",
        json.dumps(new_manifest, indent=2).encode("utf-8"),
    )

    dest_snapshot = out_snapshot or snapshot
    when = exported_at or datetime.now(timezone.utc)
    write_snapshot(dest_snapshot, [*rows, *new_rows], when)

    return AddReposResult(
        added=len(new_rows),
        discovered=discovered,
        total=int(new_manifest["total"]),
        min_stars=min_stars,
    )


async def add_repos(
    snapshot: Path,
    tiles: Path,
    tokens: Sequence[str],
    *,
    min_stars: int = 100,
    max_new: int = 500,
    days: int = 14,
    out_tiles: Path | None = None,
    out_snapshot: Path | None = None,
    today: date | None = None,
) -> AddReposResult:
    """Query GitHub for new repos since `today - days` and append them."""
    if min_stars < 1:
        raise ValueError("min_stars must be at least 1")
    if max_new < 1:
        raise ValueError("max_new must be at least 1")
    if days < 1:
        raise ValueError("days must be at least 1")

    day = today or datetime.now(timezone.utc).date()
    since = (day - timedelta(days=days)).isoformat()
    existing = globe_names(tiles)
    query_limit = min(max_new * 2, 1_000)

    # ponytail: `pushed:>=` sorted by stars hits GitHub's 1,000-result cap on
    # busy weeks and repeats existing repos; shard by star range if needed.
    queries = [
        f"is:public fork:false archived:false stars:>={min_stars} created:>={since} sort:stars-desc",
        f"is:public fork:false archived:false stars:>={min_stars} pushed:>={since} sort:stars-desc",
    ]
    raw_nodes: list[dict[str, Any]] = []
    async with GitHubIngest(tokens) as ingest:
        for q in queries:
            raw_nodes.extend(await ingest.discover(q, limit=query_limit))

    new_rows = filter_candidates(
        raw_nodes,
        existing,
        min_stars=min_stars,
        max_new=max_new,
        today=day.isoformat(),
    )
    return append_to_globe(
        tiles,
        snapshot,
        new_rows,
        out_tiles=out_tiles,
        out_snapshot=out_snapshot,
        min_stars=min_stars,
        discovered=len(raw_nodes),
    )
