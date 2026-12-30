"""The daily refresh rewrites the only copy of the site's data, so most of these
tests are about when it must not."""

from __future__ import annotations

import contextlib
import gzip
import io
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from gitglobe.cli import main
from gitglobe.ingest.github import GitHubIngest
from gitglobe.refresh import merge, pick_batch, read_snapshot
from gitglobe.snapshot import write_snapshot

WHEN = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
TODAY = "2026-12-22"
SECRET = "ghp_neverprintthis"
#: GitHub gave no answer, so `fetch_by_name` leaves the name out.
UNANSWERED = object()


def full(name: str, checked: str = "2026-09-01", **changes) -> dict:
    return {
        "name": name,
        "description": "old text",
        "language": "C",
        "topics": ["old"],
        "license": "MIT",
        "stars": 1,
        "pushedAt": "2026-08-01",
        "archived": False,
        "summary": "Kept sentence.",
        "onboardingEase": 81.3,
        "checkedAt": checked,
        **changes,
    }


def gone(name: str) -> dict:
    return {"name": name, "missing": True}


def node(**changes) -> dict:
    return {
        "description": "new text",
        "stargazerCount": 99,
        "pushedAt": "2026-12-20T10:00:00Z",
        "isArchived": True,
        "isPrivate": False,
        "primaryLanguage": {"name": "Rust"},
        "licenseInfo": {"spdxId": "Apache-2.0"},
        "repositoryTopics": {"nodes": [{"topic": {"name": "new"}}]},
        **changes,
    }


class TempDir(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.snapshot = self.dir / "snapshot.jsonl.gz"


class TestReadSnapshot(TempDir):
    def _write(self, *lines: object) -> Path:
        text = "".join(json.dumps(line, ensure_ascii=False) + "\n" for line in lines)
        self.snapshot.write_bytes(gzip.compress(text.encode()))
        return self.snapshot

    def test_reads_back_what_the_exporter_wrote(self):
        # U+2028 and U+0085 are line breaks to str.splitlines, not to JSON Lines.
        rows = [full("a/a", description="one\u2028two\u0085three"), gone("b/b")]
        write_snapshot(self.snapshot, rows, WHEN)
        self.assertEqual(read_snapshot(self.snapshot), rows)

    def test_rejects_a_wrong_format_or_count(self):
        for header, message in (
            ({"format": 2, "count": 1}, "format"),
            ({"count": 1}, "format"),
            ([], "format"),
            ({"format": 1, "count": 2}, "says 2 rows but 1"),
            ({"format": 1}, "says None rows but 1"),
        ):
            with self.subTest(header=header), self.assertRaisesRegex(ValueError, message):
                read_snapshot(self._write(header, gone("a/a")))

    def test_rejects_a_repeated_name(self):
        with self.assertRaisesRegex(ValueError, "line 3 repeats a/a"):
            read_snapshot(self._write({"format": 1, "count": 2}, gone("a/a"), full("a/a")))

    def test_rejects_rows_it_could_not_sort_or_merge(self):
        no_summary = {k: v for k, v in full("a/a").items() if k != "summary"}
        for row in ("text", {}, gone(""), {"name": 7, "missing": True}, no_summary,
                    full("a/a", None), full("a/a", "20260901"), full("a/a", "2026-13-01")):
            with self.subTest(row=row), self.assertRaisesRegex(ValueError, "line 2"):
                read_snapshot(self._write({"format": 1, "count": 1}, row))

    def test_a_file_that_is_absent_damaged_or_not_a_snapshot_says_so(self):
        good = gzip.compress(b'{"format":1,"count":0}\n')
        cases = (None, b"plain", good[:-9], b"", gzip.compress(b""), gzip.compress(b"{not json\n"),
                 gzip.compress(b"\xff\n"))
        for data in cases:
            self.snapshot.unlink(missing_ok=True)
            if data is not None:
                self.snapshot.write_bytes(data)
            with self.subTest(data=data), self.assertRaisesRegex(ValueError, "[Ss]napshot"):
                read_snapshot(self.snapshot)


class TestPickBatch(unittest.TestCase):
    def test_missing_rows_then_oldest_then_globe_order(self):
        rows = [full("new/1", "2026-12-01"), full("old/1", "2026-08-01"), full("old/2", "2026-08-01"),
                gone("gone/1"), full("mid/1", "2026-09-01"), gone("gone/2")]
        self.assertEqual(
            pick_batch(rows, 5), ["gone/1", "gone/2", "old/1", "old/2", "mid/1"]
        )

    def test_the_default_is_a_seventh_rounded_up(self):
        for total, expected in ((1, 1), (7, 1), (8, 2), (15, 3)):
            with self.subTest(total=total):
                rows = [full(f"a/{i}") for i in range(total)]
                self.assertEqual(len(pick_batch(rows)), expected)

    def test_a_batch_below_one_is_an_error(self):
        for size in (0, -1):
            with self.subTest(size=size), self.assertRaisesRegex(ValueError, "at least 1"):
                pick_batch([full("a/a")], size)


class TestMerge(unittest.TestCase):
    def test_every_github_field_is_updated_and_the_model_fields_are_kept(self):
        [row] = merge([full("a/a")], {"a/a": node()}, TODAY)
        self.assertEqual(row, {
            "name": "a/a",
            "description": "new text",
            "language": "Rust",
            "topics": ["new"],
            "license": "Apache-2.0",
            "stars": 99,
            "pushedAt": "2026-12-20",
            "archived": True,
            "summary": "Kept sentence.",
            "onboardingEase": 81.3,
            "checkedAt": TODAY,
        })

    def test_contributor_signals_are_parsed_from_github_nodes(self):
        from gitglobe.ingest.github import build_lookup_query, GitHubIngest
        import asyncio
        from unittest import mock

        query = build_lookup_query(["a/a"])
        self.assertIn('issues(states: OPEN, filterBy: {labels: ["good first issue"], assignee: null}) { totalCount }', query)
        self.assertIn("contributingGuidelines { resourcePath }", query)
        self.assertNotIn("helpWantedIssues", query)

        with_signals = node(
            goodFirstIssues={"totalCount": 3},
            contributingGuidelines={"resourcePath": "/a/a/blob/main/CONTRIBUTING.md"},
        )
        [got] = merge([full("a/a")], {"a/a": with_signals}, TODAY)
        self.assertEqual(got["goodFirstIssues"], 3)
        self.assertIs(got["hasContributing"], True)

        for bad_gfi in ({"totalCount": True}, {"totalCount": -2}, {"totalCount": 1.5}, {"totalCount": "3"}, "bad", None):
            with self.subTest(bad_gfi=bad_gfi):
                [res] = merge([full("a/a")], {"a/a": node(goodFirstIssues=bad_gfi)}, TODAY)
                self.assertIsNone(res["goodFirstIssues"])

        [zero] = merge([full("a/a")], {"a/a": node(goodFirstIssues={"totalCount": 0})}, TODAY)
        self.assertEqual(zero["goodFirstIssues"], 0)

        for bad_cg, expected in (
            (None, False),
            ({"resourcePath": ""}, False),
            ({"resourcePath": None}, False),
            ("invalid", None),
        ):
            with self.subTest(bad_cg=bad_cg):
                [res] = merge([full("a/a")], {"a/a": node(contributingGuidelines=bad_cg)}, TODAY)
                self.assertIs(res["hasContributing"], expected)

        # Prior contributor signals survive when a partial GraphQL response omits them.
        prev = full("a/a", goodFirstIssues=4, hasContributing=True)
        [kept] = merge([prev], {"a/a": node()}, TODAY)
        self.assertEqual(kept["goodFirstIssues"], 4)
        self.assertIs(kept["hasContributing"], True)

        # fetch_by_name strips field-level GraphQL errors so null doesn't wipe prior values.
        async def run_fetch():
            ingest = GitHubIngest(["tok"])
            payload = {
                "r0": node(goodFirstIssues=None, contributingGuidelines=None),
            }
            async def fake_post(_q, _v, errors=None):
                errors.extend([
                    {"path": ["r0", "goodFirstIssues"], "message": "timeout"},
                    {"path": ["r0", "contributingGuidelines"], "message": "timeout"},
                ])
                return payload
            with mock.patch.object(ingest, "_post", side_effect=fake_post):
                out = await ingest.fetch_by_name(["a/a"], batch=2, concurrency=1, pace=0)
            await ingest.aclose()
            return out

        fetched = asyncio.run(run_fetch())
        self.assertNotIn("goodFirstIssues", fetched["a/a"])
        self.assertNotIn("contributingGuidelines", fetched["a/a"])

    def test_names_order_and_unasked_rows_do_not_change(self):
        rows = [full("c/c"), gone("a/a"), full("b/b")]
        merged = merge(rows, {"b/b": node(nameWithOwner="renamed/b")}, TODAY)
        self.assertEqual([row["name"] for row in merged], ["c/c", "a/a", "b/b"])
        self.assertEqual(merged[:2], rows[:2])
        self.assertEqual(merged[2]["stars"], 99)

    def test_a_deleted_or_private_repository_becomes_missing(self):
        merged = merge(
            [full("a/a"), full("b/b")], {"a/a": None, "b/b": node(isPrivate=True)}, TODAY
        )
        self.assertEqual(merged, [gone("a/a"), gone("b/b")])

    def test_a_repository_that_returns_becomes_a_full_row(self):
        [row] = merge([gone("a/a")], {"a/a": node()}, TODAY)
        self.assertNotIn("missing", row)
        self.assertEqual(row.keys(), full("a/a").keys())
        self.assertEqual((row["stars"], row["checkedAt"]), (99, TODAY))
        self.assertIsNone(row["summary"])


class TestCommand(TempDir):
    """`gitglobe refresh` end to end, with only GitHub's answers faked."""

    def _run(self, rows, answers, *args, tiles=None, env=None):
        names = [row["name"] for row in rows] if tiles is None else tiles
        (self.dir / "names-0.json").write_text(json.dumps(names))
        manifest = {"total": len(names), "bands": [{"names": "names-0.json"}]}
        (self.dir / "manifest.json").write_text(json.dumps(manifest))
        write_snapshot(self.snapshot, rows, WHEN)
        self.before = self.snapshot.read_bytes()
        self.asked: list[str] = []

        async def fake_fetch(_client, wanted):
            self.asked.extend(wanted)
            if isinstance(answers, Exception):
                raise answers
            replies = {name: answers.get(name, node()) for name in wanted}
            return {name: reply for name, reply in replies.items() if reply is not UNANSWERED}

        output = io.StringIO()
        with (
            mock.patch.dict(os.environ, {"GITHUB_TOKEN": SECRET} if env is None else env, clear=True),
            mock.patch("gitglobe.settings.load_dotenv"),
            mock.patch("gitglobe.db.Database.connect", side_effect=AssertionError("used Postgres")),
            mock.patch.object(GitHubIngest, "fetch_by_name", fake_fetch),
            contextlib.redirect_stdout(output),
            contextlib.redirect_stderr(output),
        ):
            code = main(["refresh", "--tiles", str(self.dir), "--snapshot", str(self.snapshot), *args])
        self.assertNotIn(SECRET, output.getvalue())
        return code, output.getvalue()

    def _assert_refused(self, result, message: str):
        code, output = result
        self.assertEqual(code, 1)
        self.assertIn(message, output)
        self.assertEqual(self.snapshot.read_bytes(), self.before)

    def test_rechecks_the_oldest_and_writes_the_snapshot_and_status(self):
        rows = [full("a/a", "2026-11-01"), full("b/b", "2026-08-01"), gone("c/c"), gone("d/d")]
        status = self.dir / "new" / "data-status.json"
        start = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        code, _ = self._run(rows, {"d/d": None}, "--batch", "3", "--status", str(status))
        end = datetime.now(timezone.utc).strftime("%Y-%m-%d")

        self.assertEqual(code, 0)
        self.assertEqual(self.asked, ["c/c", "d/d", "b/b"])
        after = read_snapshot(self.snapshot)
        self.assertEqual([row["name"] for row in after], ["a/a", "b/b", "c/c", "d/d"])
        self.assertEqual(after[0], rows[0])
        self.assertEqual([row.get("stars") for row in after], [1, 99, 99, None])
        written = json.loads(status.read_text())
        self.assertIn(written.pop("date"), {start, end})
        self.assertEqual(written, {"repositories": 4, "missing": 1, "oldestCheck": "2026-11-01"})

    def test_the_default_batch_is_a_seventh(self):
        code, _ = self._run([full(f"a/{i}") for i in range(15)], {})
        self.assertEqual((code, self.asked), (0, ["a/0", "a/1", "a/2"]))

    def test_refuses_before_asking_github_when_the_globe_differs(self):
        rows = [full("a/a"), full("b/b")]
        for tiles in (["b/b", "a/a"], ["a/a"], ["a/a", "b/b", "c/c"], ["a/a", "x/x"]):
            with self.subTest(tiles=tiles):
                self._assert_refused(self._run(rows, {}, tiles=tiles), "do not match the globe")
                self.assertEqual(self.asked, [])

    def test_two_percent_newly_missing_is_accepted_and_more_is_refused(self):
        rows = [full(f"a/{i}") for i in range(100)]
        status = self.dir / "data-status.json"
        args = ("--batch", "100", "--status", str(status))
        self._assert_refused(self._run(rows, dict.fromkeys(["a/1", "a/2", "a/3"]), *args), "3 of 100")
        self.assertFalse(status.exists())
        code, _ = self._run(rows, dict.fromkeys(["a/1", "a/2"]), *args)
        self.assertEqual(code, 0)
        self.assertEqual(sum("missing" in row for row in read_snapshot(self.snapshot)), 2)

    def test_the_limit_is_a_share_of_the_batch_not_of_the_globe(self):
        rows = [full(f"a/{i}") for i in range(100)]
        self._assert_refused(self._run(rows, {"a/0": None}, "--batch", "10"), "1 of 10")

    def test_an_unanswered_repository_keeps_its_row_and_is_first_in_the_next_run(self):
        # Both known, so both count: exactly the 2% that is allowed.
        rows = [full("a/a", "2026-08-01"), full("b/b", "2026-07-01"),
                *(full(f"c/{i}") for i in range(98))]
        answers = {"a/a": UNANSWERED, "b/b": UNANSWERED}
        code, output = self._run(rows, answers, "--batch", "100")
        self.assertEqual(code, 0)
        self.assertIn("2 went unanswered", output)
        after = read_snapshot(self.snapshot)
        self.assertEqual(after[:2], rows[:2])
        self.assertEqual({row["stars"] for row in after[2:]}, {99})
        self.assertEqual(pick_batch(after, 2), ["b/b", "a/a"])

    def test_gone_and_unanswered_count_together_and_are_told_apart(self):
        rows = [full(f"a/{i}") for i in range(100)]
        lost = {"a/1": None, "a/2": UNANSWERED, "a/3": node(isPrivate=True)}
        result = self._run(rows, lost, "--batch", "100")
        self._assert_refused(result, "2 newly missing, 1 unanswered")
        self._assert_refused(self._run(rows, dict.fromkeys(["a/1", "a/2", "a/3"], UNANSWERED),
                                       "--batch", "100"), "0 newly missing, 3 unanswered")

        code, output = self._run(rows, {"a/2": UNANSWERED, "a/3": node(isPrivate=True)}, "--batch", "100")
        self.assertEqual(code, 0)
        self.assertIn("1 newly missing", output)
        self.assertIn("1 went unanswered", output)
        after = read_snapshot(self.snapshot)
        self.assertEqual(after[2:4], [rows[2], gone("a/3")])

    def test_an_unanswered_repository_that_was_already_missing_is_not_lost(self):
        rows = [*(gone(f"g/{i}") for i in range(50)), *(full(f"a/{i}") for i in range(50))]
        silent = dict.fromkeys([f"g/{i}" for i in range(50)], UNANSWERED)
        code, output = self._run(rows, silent | {"a/0": UNANSWERED, "a/1": None}, "--batch", "100")
        self.assertEqual(code, 0)
        self.assertIn("51 went unanswered", output)
        after = read_snapshot(self.snapshot)
        self.assertEqual(after[:52], [*rows[:51], gone("a/1")])

        lost = silent | {"a/0": UNANSWERED, "a/1": None, "a/2": UNANSWERED}
        self._assert_refused(self._run(rows, lost, "--batch", "100"),
                             "3 of 100 repositories were lost at once (1 newly missing, 2 unanswered)")

    def test_a_refusal_names_some_of_the_repositories_that_are_gone(self):
        rows = [gone("g/g"), *(full(f"a/{i}") for i in range(30))]
        lost = dict.fromkeys(["g/g", *(f"a/{i}" for i in range(12))])
        result = self._run(rows, lost, "--batch", "31")
        self._assert_refused(result, "Newly missing: " + ", ".join(f"a/{i}" for i in range(10)))
        self.assertNotIn("a/10", result[1])
        self.assertNotIn("g/g", result[1])

    def test_repositories_already_missing_do_not_count_as_newly_missing(self):
        code, _ = self._run([gone("a/a"), gone("b/b")], {"a/a": None, "b/b": None}, "--batch", "2")
        self.assertEqual(code, 0)

    def test_a_failed_lookup_leaves_the_snapshot_alone(self):
        for error in (httpx.ConnectError("no route"), RuntimeError("GraphQL error: ['down']")):
            with self.subTest(error=error):
                self._assert_refused(self._run([full("a/a")], error), str(error))

    def test_an_unwritable_status_path_leaves_the_snapshot_alone(self):
        (self.dir / "file").write_text("")
        result = self._run([full("a/a")], {}, "--status", str(self.dir / "file" / "status.json"))
        self._assert_refused(result, "refresh:")

    def test_a_missing_token_is_a_clear_error(self):
        self._assert_refused(self._run([full("a/a")], {}, env={}), "Set GITHUB_TOKEN")
        self.assertEqual(self.asked, [])

    def test_a_malformed_token_is_refused_without_being_quoted(self):
        # The HTTP client quotes an illegal header value in the error it logs.
        env = {"GITHUB_TOKEN": f"{SECRET}\nsecond-line"}
        self._assert_refused(self._run([full("a/a")], {}, env=env), "GITHUB_TOKEN")
        self.assertEqual(self.asked, [])


if __name__ == "__main__":
    unittest.main()
