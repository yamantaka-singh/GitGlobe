"""Tests for weekly new-repo discovery and band-2/snapshot appending."""

from __future__ import annotations

import gzip
import json
import struct
import sys
import tempfile
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from unittest import mock

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from gitglobe import add_repos
from gitglobe.ingest.github import GitHubIngest, build_discover_query
from gitglobe.snapshot import write_snapshot
from gitglobe.tiles.format import (
    BYTES_PER_POINT,
    TILE_HEADER_BYTES,
    TILE_MAGIC,
    TilePoints,
    encode_tile,
)

WHEN = datetime(2026, 12, 30, 6, 0, tzinfo=timezone.utc)
TODAY = "2026-12-30"


def make_node(
    name: str,
    stars: int = 250,
    language: str = "Python",
    topics: list[str] | None = None,
    description: str = "Vector search engine for embeddings",
    **extra,
) -> dict:
    node = {
        "nameWithOwner": name,
        "description": description,
        "stargazerCount": stars,
        "pushedAt": "2026-12-29T10:00:00Z",
        "isArchived": False,
        "isFork": False,
        "isPrivate": False,
        "primaryLanguage": {"name": language} if language else None,
        "licenseInfo": {"spdxId": "MIT"},
        "repositoryTopics": {"nodes": [{"topic": {"name": t}} for t in (topics or [])]},
    }
    node.update(extra)
    return node


def make_row(
    name: str,
    stars: int = 200,
    language: str | None = "Python",
    topics: list[str] | None = None,
    description: str | None = "Vector search engine for embeddings",
) -> dict:
    return {
        "name": name,
        "description": description,
        "language": language,
        "topics": list(topics or []),
        "license": "MIT",
        "stars": stars,
        "pushedAt": "2026-12-28",
        "archived": False,
        "summary": "Kept summary.",
        "onboardingEase": 3.5,
        "checkedAt": "2026-12-28",
    }


def build_fixture(root: Path) -> tuple[Path, Path]:
    tiles = root / "tiles"
    tiles.mkdir(parents=True)
    snap = root / "snapshot.jsonl.gz"

    bands = [
        (0, ["org/top"], [0.4], [0.5], [1], [0.9], [3], [50000], [500], [80.0], [75.0]),
        (1, ["org/mid"], [1.2], [1.0], [2], [0.5], [4], [5000], [5000], [40.0], [60.0]),
        (
            2,
            ["org/vec-a", "org/vec-b", "org/rust-a"],
            [0.5, 0.52, 2.2],
            [1.0, 1.02, 4.0],
            [3, 4, 5],
            [0.20, 0.28, 0.34],
            [9, 9, 7],
            [200, 1000, 2000],
            [100000, 20000, 10000],
            [15.0, 18.0, 22.0],
            [50.0, 55.0, 62.0],
        ),
    ]

    manifest_bands = []
    rows = []
    for band, names, th, ph, ids, sz, dom, stars, star_rank, score, brain in bands:
        blob = encode_tile(
            TilePoints(
                theta=np.array(th, dtype=np.float64),
                phi=np.array(ph, dtype=np.float64),
                repo_id=np.array(ids, dtype=np.uint32),
                size=np.array(sz, dtype=np.float64),
                domain=np.array(dom, dtype=np.uint8),
                flags=np.zeros(len(names), dtype=np.uint8),
            ),
            layout_version=2,
            lod_band=band,
        )
        (tiles / f"band-{band}.bin").write_bytes(blob)
        (tiles / f"names-{band}.json").write_text(json.dumps(names), encoding="utf-8")
        (tiles / f"meta-{band}.json").write_text(
            json.dumps({"score": score, "starRank": star_rank, "brain": brain}),
            encoding="utf-8",
        )
        manifest_bands.append({
            "band": band,
            "count": len(names),
            "bytes": len(blob),
            "file": f"band-{band}.bin",
            "names": f"names-{band}.json",
            "meta": f"meta-{band}.json",
        })
        for nm, st in zip(names, stars):
            if nm == "org/rust-a":
                rows.append(make_row(nm, st, "Rust", ["compiler", "llvm"], "Systems compiler toolchain"))
            else:
                rows.append(make_row(nm, st, "Python", ["embeddings", "vector-db"], "Vector search embeddings"))

    manifest = {
        "layoutVersion": 2,
        "generatedAt": "2026-08-13T12:26:09+00:00",
        "seed": 42,
        "total": len(rows),
        "synthetic": False,
        "bands": manifest_bands,
        "domains": [f"Domain {i}" for i in range(12)],
        "graph": {"file": "graph.bin", "bytes": 0},
    }
    (tiles / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    write_snapshot(snap, rows, WHEN)
    return tiles, snap


class TestAddRepos(unittest.TestCase):
    def test_filter_candidates_rejects_bad_private_fork_archived_dup_and_caps(self):
        nodes = [
            make_node("new/best", stars=900),
            make_node("new/second", stars=100),  # exact min_stars boundary kept
            make_node("new/third", stars=100),   # ties break alphabetically; capped out
            make_node("new/low", stars=99),
            make_node("new/priv", stars=5000, isPrivate=True),
            make_node("new/priv-missing", stars=5000, isPrivate=None),
            make_node("new/fork", stars=5000, isFork=True),
            make_node("new/fork-missing", stars=5000, isFork=None),
            make_node("new/arch", stars=5000, isArchived=True),
            make_node("new/arch-missing", stars=5000, isArchived=None),
            make_node("new/bool-stars", stars=5000, stargazerCount=True),
            make_node("new/none-stars", stars=5000, stargazerCount=None),
            make_node("new/empty-meta", stars=5000, language="", topics=[], description="   "),
            make_node("ORG/TOP", stars=5000),  # case-insensitive duplicate
            make_node("new/BEST", stars=4000),  # duplicate within batch
            make_node("../evil", stars=5000),
            make_node("./evil", stars=5000),
            make_node("evil/..", stars=5000),
            make_node("evil/.", stars=5000),
            make_node("new/ok\n", stars=5000),
            make_node("bad name/repo", stars=5000),
            make_node("only-owner", stars=5000),
        ]
        # Malformed repositoryTopics on a valid repo must not crash the batch.
        nodes[0]["repositoryTopics"] = {"nodes": [None, {"topic": None}, {"topic": {"name": "ai"}}]}
        picked = add_repos.filter_candidates(
            nodes, ["org/top"], min_stars=100, max_new=2, today=TODAY,
        )
        self.assertEqual([r["name"] for r in picked], ["new/best", "new/second"])
        self.assertEqual(picked[0]["topics"], ["ai"])
        self.assertIsNone(picked[0]["summary"])
        self.assertIsNone(picked[0]["onboardingEase"])
        self.assertEqual(picked[0]["checkedAt"], TODAY)

    def test_interpolate_star_rank_is_monotonic_log_log_and_clamped(self):
        rungs_x = [100, 1000, 10000]
        rungs_y = [100000.0, 10000.0, 1000.0]
        mid = add_repos.interpolate_star_rank(316, rungs_x, rungs_y)
        # Log-log midpoint is ~31,600 (linear interpolation would give ~78,400).
        self.assertEqual(round(mid, -3), 32000)
        self.assertEqual(add_repos.interpolate_star_rank(50, rungs_x, rungs_y), 100000)
        self.assertEqual(add_repos.interpolate_star_rank(50000, rungs_x, rungs_y), 1000)
        self.assertIsNone(add_repos.interpolate_star_rank(500, [], []))

    def test_load_star_rank_rungs_survives_low_star_outlier(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tiles = root / "tiles"
            tiles.mkdir()
            snap = root / "snap.jsonl.gz"
            # 1 dropped-star singleton (stars=20, old rank=500) + dense real buckets (3 each).
            stars = [20, 100, 100, 100, 1000, 1000, 1000, 10000, 10000, 10000]
            ranks = [500, 100000, 100000, 100000, 10000, 10000, 10000, 1000, 1000, 1000]
            names = [f"o/r{i}" for i in range(len(stars))]
            rows = [make_row(n, s) for n, s in zip(names, stars)]
            (tiles / "meta-2.json").write_text(json.dumps({"starRank": ranks}), encoding="utf-8")
            manifest = {"bands": [{"band": 2, "count": len(names), "meta": "meta-2.json"}]}
            write_snapshot(snap, rows, WHEN)
            xs, ys = add_repos._load_star_rank_rungs(tiles, manifest, rows)
            self.assertEqual(xs, [100, 1000, 10000])
            self.assertEqual(ys, [100000.0, 10000.0, 1000.0])

    def test_append_preserves_existing_bytes_and_places_by_metadata_neighbors(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tiles, snap = build_fixture(root)
            # Include an existing null in meta-2.json and confirm it stays preserved.
            m2 = json.loads((tiles / "meta-2.json").read_text("utf-8"))
            m2["brain"][0] = None
            (tiles / "meta-2.json").write_text(json.dumps(m2), encoding="utf-8")

            out_tiles = root / "out_tiles"
            out_snap = root / "out_snap.jsonl.gz"

            old_b2 = (tiles / "band-2.bin").read_bytes()
            _, old_n, _, _, _ = struct.unpack_from("<IIHHI", old_b2, 0)
            old_cols = add_repos._tile_columns(old_b2, old_n)
            old_names = json.loads((tiles / "names-2.json").read_text("utf-8"))
            old_meta = json.loads((tiles / "meta-2.json").read_text("utf-8"))
            with gzip.open(snap, "rb") as f:
                _, *old_snap_rows = list(f)

            new_rows = [
                make_row("new/vec", stars=500, language="Python", topics=["embeddings"], description="Tiny\u2028vector search"),
                make_row("new/rust-lang", stars=1500, language="Rust", topics=[], description=""),
                make_row("new/unknown", stars=10, language="Zig", topics=[], description=""),
            ]
            for r in new_rows:
                r["summary"] = None
                r["onboardingEase"] = None

            res = add_repos.append_to_globe(
                tiles, snap, new_rows, out_tiles=out_tiles, out_snapshot=out_snap,
                exported_at=WHEN, min_stars=100, discovered=3,
            )
            self.assertEqual(res.added, 3)
            self.assertEqual(res.total, 8)

            new_b2 = (out_tiles / "band-2.bin").read_bytes()
            magic, new_n, ver, band, _ = struct.unpack_from("<IIHHI", new_b2, 0)
            self.assertEqual((magic, new_n, ver, band), (TILE_MAGIC, old_n + 3, 2, 2))
            self.assertEqual(len(new_b2), TILE_HEADER_BYTES + BYTES_PER_POINT * new_n)

            # Every existing column prefix stays byte-for-byte identical.
            new_cols = add_repos._tile_columns(new_b2, new_n)
            for oc, nc in zip(old_cols, new_cols):
                self.assertTrue(nc.startswith(oc))

            # Sequential repo_ids start at old max (5) + 1 = 6.
            ids = struct.unpack_from(f"<{new_n}I", new_b2, TILE_HEADER_BYTES + 4 * new_n)
            self.assertEqual(ids[-3:], (6, 7, 8))

            # Verify placed coordinates land next to metadata/language neighbors.
            th_q = struct.unpack_from(f"<{new_n}h", new_b2, TILE_HEADER_BYTES)
            ph_q = struct.unpack_from(f"<{new_n}H", new_b2, TILE_HEADER_BYTES + 2 * new_n)
            self.assertLess(abs(th_q[-3] - th_q[0]), 2000)   # new/vec near org/vec-a/b
            self.assertLess(abs(ph_q[-3] - ph_q[0]), 2000)
            self.assertLess(abs(th_q[-2] - th_q[2]), 500)    # new/rust-lang via lang fallback near org/rust-a
            self.assertLess(abs(ph_q[-2] - ph_q[2]), 500)

            # sizeQ clamped within band-2's existing [0.20, 0.34] range.
            sz_q = struct.unpack_from(f"<{new_n}H", new_b2, TILE_HEADER_BYTES + 8 * new_n)
            self.assertGreaterEqual(min(sz_q[-3:]), min(sz_q[:old_n]))
            self.assertLessEqual(max(sz_q[-3:]), max(sz_q[:old_n]))

            # Domains: vec -> 9 (Python/embeddings), rust -> 7 (Rust fallback), unknown -> mode (9).
            doms = struct.unpack_from(f"<{new_n}B", new_b2, TILE_HEADER_BYTES + 10 * new_n)
            self.assertEqual(doms[-3:], (9, 7, 9))

            # New flags are all 0.
            flags = struct.unpack_from(f"<{new_n}B", new_b2, TILE_HEADER_BYTES + 11 * new_n)
            self.assertEqual(flags[-3:], (0, 0, 0))

            # Names, meta (score/brain null, existing null kept, starRank interpolated), manifest, snapshot tail.
            new_names = json.loads((out_tiles / "names-2.json").read_text("utf-8"))
            self.assertEqual(new_names, old_names + ["new/vec", "new/rust-lang", "new/unknown"])

            new_meta = json.loads((out_tiles / "meta-2.json").read_text("utf-8"))
            self.assertEqual(new_meta["score"], old_meta["score"] + [None, None, None])
            self.assertEqual(new_meta["brain"], old_meta["brain"] + [None, None, None])
            self.assertIsNone(new_meta["brain"][0])
            self.assertEqual(new_meta["starRank"][:old_n], old_meta["starRank"])
            r_vec, r_rust, r_unk = new_meta["starRank"][-3:]
            self.assertTrue(10000 < r_rust < r_vec < 100000)
            self.assertEqual(r_unk, 100000)

            manifest = json.loads((out_tiles / "manifest.json").read_text("utf-8"))
            self.assertEqual(manifest["total"], 8)
            self.assertEqual(manifest["bands"][2]["count"], new_n)
            self.assertEqual(manifest["bands"][2]["bytes"], len(new_b2))

            with gzip.open(out_snap, "rb") as f:
                hdr_line, *new_snap_rows = list(f)
            self.assertEqual(json.loads(hdr_line)["count"], 8)
            self.assertEqual(new_snap_rows[:len(old_snap_rows)], old_snap_rows)
            tail = [json.loads(b) for b in new_snap_rows[len(old_snap_rows):]]
            self.assertEqual([r["name"] for r in tail], ["new/vec", "new/rust-lang", "new/unknown"])
            self.assertIn("\u2028", tail[0]["description"])

    def test_zero_new_repos_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tiles, snap = build_fixture(root)
            out_tiles = root / "out_tiles"
            out_snap = root / "out_snap.jsonl.gz"
            res = add_repos.append_to_globe(tiles, snap, [], out_tiles=out_tiles, out_snapshot=out_snap)
            self.assertEqual(res.added, 0)
            self.assertEqual(res.total, 5)
            self.assertFalse(out_tiles.exists())
            self.assertFalse(out_snap.exists())

    def test_discover_query_excludes_readme_blobs_and_paginates_safely(self):
        import asyncio

        query = build_discover_query(50)
        self.assertNotIn("HEAD:README", query)
        self.assertIn("isPrivate", query)
        self.assertIn("isFork", query)

        async def run():
            ingest = GitHubIngest(["tok"])
            pages = [
                {"search": {"pageInfo": {"hasNextPage": True, "endCursor": "c1"}, "nodes": [None, make_node("a/1")]}},
                {"search": {"pageInfo": {"hasNextPage": True, "endCursor": "c2"}, "nodes": [make_node("a/2"), make_node("a/3")]}},
            ]
            with mock.patch.object(ingest, "_post", side_effect=pages) as post:
                got = await ingest.discover("is:public", limit=2)
                afters = [call.args[1]["after"] for call in post.call_args_list]
            # Partial GraphQL response with search=None ends cleanly.
            with mock.patch.object(ingest, "_post", side_effect=[{"search": None}]):
                empty = await ingest.discover("is:public", limit=5)
            # Empty nodes with hasNextPage=True stops without looping forever.
            with mock.patch.object(
                ingest, "_post",
                side_effect=[{"search": {"pageInfo": {"hasNextPage": True, "endCursor": "c1"}, "nodes": []}}],
            ):
                stopped = await ingest.discover("is:public", limit=5)
            await ingest.aclose()
            return got, afters, empty, stopped

        got, afters, empty, stopped = asyncio.run(run())
        self.assertEqual([n["nameWithOwner"] for n in got], ["a/1", "a/2"])
        self.assertEqual(afters, [None, "c1"])
        self.assertEqual(empty, [])
        self.assertEqual(stopped, [])


if __name__ == "__main__":
    unittest.main()
