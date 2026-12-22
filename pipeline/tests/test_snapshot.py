"""The snapshot is the only source the production site is built from."""

from __future__ import annotations

import asyncio
import contextlib
import gzip
import io
import json
import logging
import re
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from gitglobe.cli import main
from gitglobe.ingest.github import GitHubIngest, Pace, build_lookup_query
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
    timed out. Only a NOT_FOUND error for that node says it is deleted."""

    def _run(self, answers: list[dict], names: list[str]) -> tuple[dict, list[str]]:
        queries: list[str] = []

        async def fake_post(query, _variables, **_):
            queries.append(query)
            return answers[len(queries) - 1]

        async def go():
            async with GitHubIngest(["t"]) as client:
                client._post = fake_post
                return await client.fetch_by_name(names, pace=0)

        return asyncio.run(go()), queries

    def test_a_null_is_asked_again_and_then_left_out(self):
        found, queries = self._run(
            [{"r0": NODE, "r1": None, "r2": None}, {"r0": NODE, "r1": None}],
            ["a/a", "b/b", "c/c"],
        )
        self.assertEqual(found, {"a/a": NODE, "b/b": NODE})
        self.assertEqual(len(queries), 2)
        self.assertNotIn('"a"', queries[1])

    def test_nothing_is_asked_twice_when_everything_answers(self):
        found, queries = self._run([{"r0": NODE}], ["a/a"])
        self.assertEqual(found, {"a/a": NODE})
        self.assertEqual(len(queries), 1)


def error(kind: str | None, *path: str) -> dict:
    """One entry of a GraphQL `errors` list, without the keys GitHub left out."""
    return {
        "message": f"message for {kind}",
        **({"type": kind} if kind else {}),
        **({"path": list(path)} if path else {}),
    }


class TestPace(unittest.TestCase):
    """GitHub takes about 30 lookups a minute. All at once, the rest of the minute is refused."""

    def _waits(self, moments: list[float], use) -> list[float]:
        """How long `use` sleeps each time, with the clock at `moments` when it is asked."""
        sleep = mock.AsyncMock()
        with (
            mock.patch("gitglobe.ingest.github.asyncio.sleep", sleep),
            mock.patch("gitglobe.ingest.github.time") as clock,
        ):
            clock.monotonic.side_effect = moments
            asyncio.run(use())
        return [round(call.args[0], 3) for call in sleep.await_args_list]

    def test_workers_that_ask_together_start_one_after_the_other(self):
        pace = Pace(2)

        async def use():
            await asyncio.gather(*(pace.turn() for _ in range(4)))

        self.assertEqual(self._waits([100, 100, 100, 100], use), [2, 4, 6])

    def test_nobody_waits_when_github_itself_was_slow_enough(self):
        pace = Pace(2)

        async def use():
            for _ in range(3):
                await pace.turn()

        self.assertEqual(self._waits([100, 103, 104], use), [1])

    def test_a_lookup_keeps_the_pace_across_its_batches(self):
        async def fake_post(*_, **__):
            return {"r0": NODE}

        async def go():
            async with GitHubIngest(["t"]) as client:
                client._post = fake_post
                await client.fetch_by_name(["a/a", "b/b", "c/c"], batch=1, pace=2)

        sleep = mock.AsyncMock()
        with mock.patch("gitglobe.ingest.github.asyncio.sleep", sleep):
            asyncio.run(go())
        waits = [call.args[0] for call in sleep.await_args_list]
        self.assertEqual(len(waits), 2)
        self.assertAlmostEqual(waits[0], 2, delta=0.5)
        self.assertAlmostEqual(waits[1], 4, delta=0.5)


class TestFetchByNameOverHttp(unittest.TestCase):
    """The same lookup through the real `_post`, with only the network faked."""

    TOKEN = "ghp_neverlogthis"

    def _run(self, replies: list, names: list[str], **options) -> dict:
        """`replies` holds one payload, response or exception per request."""
        self.asked: list[list[str]] = []
        self.sent_tokens: list[str] = []
        queue = iter(replies)

        def handler(request: httpx.Request) -> httpx.Response:
            query = json.loads(request.content)["query"]
            pairs = re.findall(r'repository\(owner: "([^"]+)", name: "([^"]+)"\)', query)
            self.asked.append(["/".join(pair) for pair in pairs])
            self.sent_tokens.append(request.headers["Authorization"])
            reply = next(queue)
            if isinstance(reply, Exception):
                raise reply
            return reply if isinstance(reply, httpx.Response) else httpx.Response(200, json=reply)

        async def go():
            async with GitHubIngest([self.TOKEN]) as client:
                await client._client.aclose()
                client._client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
                return await client.fetch_by_name(names, **options)

        with mock.patch("gitglobe.ingest.github.asyncio.sleep", mock.AsyncMock()):
            found = asyncio.run(go())
        self.assertIsNone(next(queue, None), "a reply was never asked for")
        return found

    def test_mixed_errors_in_one_batch_are_told_apart(self):
        first = {
            "data": {"r0": NODE, "r1": None, "r2": None, "r3": None, "r4": None},
            "errors": [error("NOT_FOUND", "r1"), error("FORBIDDEN", "r2"), error(None, "r3")],
        }
        # The aliases are numbered afresh, so r0 is now the blocked repository.
        second = {
            "data": {"r0": None, "r1": NODE, "r2": None},
            "errors": [error("FORBIDDEN", "r0"), error("NOT_FOUND", "r2")],
        }
        names = ["ok/ok", "is/gone", "is/blocked", "timed/out", "gone/later"]
        self.assertEqual(
            self._run([first, second], names),
            {"ok/ok": NODE, "is/gone": None, "timed/out": NODE, "gone/later": None},
        )
        self.assertEqual(self.asked, [names, ["is/blocked", "timed/out", "gone/later"]])

    def test_each_batch_reads_only_its_own_errors(self):
        replies = [
            {"data": {"r0": None}, "errors": [error("NOT_FOUND", "r0")]},
            {"data": {"r0": None}, "errors": [error("FORBIDDEN", "r0")]},
            {"data": {"r0": None}},
        ]
        found = self._run(replies, ["a/a", "b/b"], batch=1, concurrency=1)
        self.assertEqual(found, {"a/a": None})
        self.assertEqual(self.asked, [["a/a"], ["b/b"], ["b/b"]])

    def test_an_error_that_does_not_name_the_repository_proves_nothing(self):
        vague = [
            error("NOT_FOUND"),
            {"type": "NOT_FOUND", "path": None},
            {"type": "NOT_FOUND", "path": "r0"},
            {"type": "NOT_FOUND", "path": []},
            {"type": "NOT_FOUND", "path": [0]},
            {"type": "NOT_FOUND", "path": [["r0"]]},
            error("NOT_FOUND", "r1"),
            error("NOT_FOUND", "r0", "licenseInfo"),
        ]
        for entry in vague:
            with self.subTest(entry=entry):
                reply = {"data": {"r0": None}, "errors": [entry]}
                self.assertEqual(self._run([reply, reply], ["a/a"]), {})

    def test_a_private_repository_our_token_can_read_is_returned_as_private(self):
        private = {**NODE, "isPrivate": True}
        self.assertEqual(self._run([{"data": {"r0": private}}], ["a/a"]), {"a/a": private})

    def test_a_reply_with_errors_and_no_data_still_raises(self):
        with self.assertRaisesRegex(RuntimeError, "GraphQL error"):
            self._run([{"data": None, "errors": [error("NOT_FOUND", "r0")]}], ["a/a"])

    def test_the_token_is_sent_but_never_logged(self):
        replies = [
            httpx.ConnectError("no route"),
            httpx.Response(502),
            httpx.Response(429),
            httpx.Response(200, text="{not json"),
            {"data": {"r0": None}, "errors": [error("NOT_FOUND", "r0")]},
        ]
        with self.assertLogs(level=logging.DEBUG) as logs:
            self.assertEqual(self._run(replies, ["a/a"]), {"a/a": None})
        self.assertEqual(self.sent_tokens, [f"bearer {self.TOKEN}"] * len(replies))
        text = "\n".join(logs.output)
        self.assertIn("no route", text)
        self.assertIn("message for NOT_FOUND", text)
        self.assertNotIn(self.TOKEN, text)


class TestCommand(unittest.TestCase):
    """`gitglobe snapshot` end to end, with Postgres and GitHub's answers faked."""

    def _run(self, names: list[str], db_rows: list[dict], fetched: dict) -> tuple[int, str]:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder = Path(tmp.name)
        (folder / "names-0.json").write_text(json.dumps(names))
        manifest = {"total": len(names), "bands": [{"names": "names-0.json"}]}
        (folder / "manifest.json").write_text(json.dumps(manifest))
        self.out = folder / "snapshot.jsonl.gz"
        self.out.write_bytes(b"previous")

        connection = mock.AsyncMock()
        connection.fetch.return_value = db_rows
        pool = mock.MagicMock()
        pool.acquire.return_value.__aenter__.return_value = connection

        async def fake_with_db(run):
            return await run(SimpleNamespace(pool=pool), SimpleNamespace(github_tokens=["t"]))

        output = io.StringIO()
        with (
            mock.patch("gitglobe.cli._with_db", fake_with_db),
            mock.patch.object(GitHubIngest, "fetch_by_name", mock.AsyncMock(return_value=fetched)),
            contextlib.redirect_stdout(output),
            contextlib.redirect_stderr(output),
        ):
            code = main(["snapshot", "--tiles", str(folder), "--out", str(self.out)])
        return code, output.getvalue()

    def test_an_unanswered_repository_keeps_its_stored_row(self):
        stub = {**DB_ROW, "full_name": "a/stub", "pushed_at": None}
        names = ["pallets/flask", "a/stub", "a/new", "a/gone", "a/private"]
        fetched = {"a/new": NODE, "a/gone": None, "a/private": {**NODE, "isPrivate": True}}
        code, output = self._run(names, [DB_ROW, stub], fetched)

        self.assertEqual(code, 0)
        rows = [json.loads(line) for line in gzip.decompress(self.out.read_bytes()).splitlines()[1:]]
        self.assertEqual([row["name"] for row in rows], names)
        self.assertEqual(rows[1], row_from_db(stub))
        self.assertEqual([row.get("missing", False) for row in rows], [False, False, False, True, True])
        self.assertIn("2 from Postgres, 1 from GitHub, 2 not available on GitHub", output)
        self.assertIn("1 went unanswered", output)

    def test_an_unanswered_repository_with_no_stored_row_is_a_clear_error(self):
        code, output = self._run(["pallets/flask", "a/new"], [DB_ROW], {})
        self.assertEqual(code, 1)
        self.assertIn("a/new", output)
        self.assertIn("did not answer", output)
        self.assertNotIn("Traceback", output)
        self.assertEqual(self.out.read_bytes(), b"previous")


if __name__ == "__main__":
    unittest.main()
