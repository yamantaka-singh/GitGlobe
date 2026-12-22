"""The snapshot is the only source the production site is built from."""

from __future__ import annotations

import asyncio
import gzip
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from gitglobe.ingest.github import GitHubIngest, build_lookup_query
from gitglobe.snapshot import (
    MAX_DESCRIPTION,
    assemble,
    globe_names,
    row_from_db,
    row_from_github,
    write_snapshot,
)

DB_ROW = {
    "full_name": "pallets/flask",
    "description": "  Web framework ",
    "language": "Python",
    "topics": ["web", "wsgi"],
    "license": "BSD-3-Clause",
    "stars": 70000,
    "pushed_at": datetime(2026, 8, 30, 23, 59, tzinfo=timezone.utc),
    "is_archived": False,
    "fetched_at": datetime(2026, 9, 3, 8, 0, tzinfo=timezone.utc),
    "summary": "Builds web apps.",
    "onboarding_ease": 81.26,
}

NODE = {
    "description": "Fast thing",
    "stargazerCount": 12,
    "pushedAt": "2026-12-01T10:00:00Z",
    "isArchived": True,
    "isPrivate": False,
    "primaryLanguage": None,
    "licenseInfo": None,
    "repositoryTopics": {"nodes": [{"topic": {"name": "fast"}}]},
}


class TestRows(unittest.TestCase):
    def test_database_row_keeps_every_field_the_panel_needs(self):
        self.assertEqual(row_from_db(DB_ROW), {
            "name": "pallets/flask",
            "description": "Web framework",
            "language": "Python",
            "topics": ["web", "wsgi"],
            "license": "BSD-3-Clause",
            "stars": 70000,
            "pushedAt": "2026-08-30",
            "archived": False,
            "summary": "Builds web apps.",
            "onboardingEase": 81.3,
            "checkedAt": "2026-09-03",
        })

    def test_blank_licence_and_language_become_null(self):
        # 50,431 rows store "" for "no licence". The old filter tested IS NOT
        # NULL, so it called all of them licensed.
        row = row_from_db({**DB_ROW, "license": "", "language": "", "onboarding_ease": None})
        self.assertIsNone(row["license"])
        self.assertIsNone(row["language"])
        self.assertIsNone(row["onboardingEase"])

    def test_oversized_description_is_cut_to_the_github_limit(self):
        row = row_from_db({**DB_ROW, "description": "x" * 229_789})
        self.assertEqual(len(row["description"]), MAX_DESCRIPTION)
        self.assertTrue(row["description"].endswith("…"))

    def test_github_node_is_dated_today_and_kept_under_the_globe_name(self):
        row = row_from_github("old/name", {**NODE, "nameWithOwner": "new/name"}, "2026-12-22")
        self.assertEqual(row["name"], "old/name")
        self.assertEqual(row["checkedAt"], "2026-12-22")
        self.assertEqual(row["pushedAt"], "2026-12-01")
        self.assertEqual(row["topics"], ["fast"])
        self.assertTrue(row["archived"])
        self.assertIsNone(row["license"])

    def test_deleted_repository_is_marked_missing(self):
        self.assertEqual(
            row_from_github("a/gone", None, "2026-12-22"), {"name": "a/gone", "missing": True}
        )

    def test_a_repository_gone_private_is_missing_even_if_our_token_can_read_it(self):
        self.assertEqual(
            row_from_github("a/secret", {**NODE, "isPrivate": True}, "2026-12-22"),
            {"name": "a/secret", "missing": True},
        )


class TestLookupQuery(unittest.TestCase):
    def test_each_name_gets_its_own_alias(self):
        query = build_lookup_query(["a/b", "c-d/e.f"])
        self.assertIn('r0: repository(owner: "a", name: "b")', query)
        self.assertIn('r1: repository(owner: "c-d", name: "e.f")', query)

    def test_names_that_could_break_out_of_the_query_are_refused(self):
        for bad in ('a/b") { id } x: repository(owner: "c', "noslash", "a/b/c", "a/b\n"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                build_lookup_query([bad])


class TestAssemble(unittest.TestCase):
    def test_rows_follow_globe_order_whatever_order_postgres_returned(self):
        other = {**DB_ROW, "full_name": "b/b"}
        rows = assemble(["x/new", "b/b", "pallets/flask"], [DB_ROW, other], {"x/new": NODE}, "2026-12-22")
        self.assertEqual([r["name"] for r in rows], ["x/new", "b/b", "pallets/flask"])

    def test_a_fresh_lookup_replaces_a_stub_but_keeps_its_summary_and_score(self):
        stub = {**DB_ROW, "pushed_at": None, "license": "", "topics": []}
        node = {**NODE, "licenseInfo": {"spdxId": "MIT"}}
        [row] = assemble(["pallets/flask"], [stub], {"pallets/flask": node}, "2026-12-22")
        self.assertEqual(row["license"], "MIT")
        self.assertEqual(row["pushedAt"], "2026-12-01")
        self.assertEqual(row["checkedAt"], "2026-12-22")
        self.assertEqual(row["summary"], "Builds web apps.")
        self.assertEqual(row["onboardingEase"], 81.3)

    def test_a_stub_that_github_no_longer_has_is_missing(self):
        rows = assemble(["pallets/flask"], [DB_ROW], {"pallets/flask": None}, "2026-12-22")
        self.assertEqual(rows, [{"name": "pallets/flask", "missing": True}])

    def test_a_name_nobody_looked_up_is_an_error_not_a_missing_row(self):
        with self.assertRaisesRegex(ValueError, "never looked up"):
            assemble(["pallets/flask", "x/new"], [DB_ROW], {}, "2026-12-22")


class TestFiles(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def _tiles(self, bands: list[list[str]], total: int) -> Path:
        for i, names in enumerate(bands):
            (self.dir / f"names-{i}.json").write_text(json.dumps(names))
        manifest = {"total": total, "bands": [{"names": f"names-{i}.json"} for i in range(len(bands))]}
        (self.dir / "manifest.json").write_text(json.dumps(manifest))
        return self.dir

    def test_globe_names_joins_the_bands_in_order(self):
        self.assertEqual(globe_names(self._tiles([["a/a"], ["b/b", "c/c"]], 3)), ["a/a", "b/b", "c/c"])

    def test_globe_names_rejects_a_short_or_duplicated_world(self):
        with self.assertRaisesRegex(ValueError, "manifest says 3"):
            globe_names(self._tiles([["a/a"], ["b/b"]], 3))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            globe_names(self._tiles([["a/a"], ["a/a"]], 2))

    def test_snapshot_reads_back_and_is_byte_stable(self):
        when = datetime(2026, 12, 22, 10, 0, tzinfo=timezone.utc)
        rows = [{"name": "a/a", "description": "héllo 你好"}, {"name": "b/b", "missing": True}]
        path = self.dir / "out" / "snapshot.jsonl.gz"
        self.assertEqual(write_snapshot(path, rows, when), 2)
        first = path.read_bytes()
        write_snapshot(path, rows, when)
        self.assertEqual(path.read_bytes(), first)
        lines = [json.loads(line) for line in gzip.decompress(first).decode().splitlines()]
        self.assertEqual(lines[0], {"format": 1, "exportedAt": "2026-12-22T10:00:00Z", "count": 2})
        self.assertEqual(lines[1:], rows)

    def test_a_failed_write_leaves_the_previous_snapshot_alone(self):
        path = self.dir / "snapshot.jsonl.gz"
        path.write_bytes(b"previous")
        with self.assertRaises(TypeError):
            write_snapshot(path, [{"name": object()}], datetime.now(timezone.utc))
        self.assertEqual(path.read_bytes(), b"previous")


class TestFetchByName(unittest.TestCase):
    """GitHub answers null both for a deleted repository and for a node that
    timed out. Only a second null counts as deleted."""

    def _run(self, answers: list[dict], names: list[str]) -> tuple[dict, list[str]]:
        queries: list[str] = []

        async def fake_post(query, _variables, **_):
            queries.append(query)
            return answers[len(queries) - 1]

        async def go():
            async with GitHubIngest(["t"]) as client:
                client._post = fake_post
                return await client.fetch_by_name(names)

        return asyncio.run(go()), queries

    def test_a_null_is_asked_again_before_it_counts_as_missing(self):
        found, queries = self._run(
            [{"r0": NODE, "r1": None, "r2": None}, {"r0": NODE, "r1": None}],
            ["a/a", "b/b", "c/c"],
        )
        self.assertEqual(found, {"a/a": NODE, "b/b": NODE, "c/c": None})
        self.assertEqual(len(queries), 2)
        self.assertNotIn('"a"', queries[1])

    def test_nothing_is_asked_twice_when_everything_answers(self):
        found, queries = self._run([{"r0": NODE}], ["a/a"])
        self.assertEqual(found, {"a/a": NODE})
        self.assertEqual(len(queries), 1)


if __name__ == "__main__":
    unittest.main()
