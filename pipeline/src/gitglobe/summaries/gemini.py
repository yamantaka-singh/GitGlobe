"""Google's Gemini API for the summary job: pacing, retries and reading answers.

Free limits count per project and model, so each model gets a lane of its own
and the lanes run side by side on one key. Google does not publish the limits
of every model. The pace below is a start, and the server's answers correct it.
"""

from __future__ import annotations

import asyncio
import logging
import random
import re
from typing import Any

import httpx

from ..brain.teacher import RateLimiter
from .sentence import SCORES

log = logging.getLogger(__name__)

BASE_URL = "https://generativelanguage.googleapis.com/v1beta/"

#: In the trial on 2026-12-24 about half the requests met a busy server (503). This many
#: tries, with the waits below, last about five minutes.
MAX_TRIES = 12
MAX_BACKOFF_SECONDS = 60.0
#: One refused project says something about that project. This many say the lane is broken.
MAX_FAILURES_IN_A_ROW = 20

#: Used when a refusal does not say how long to wait: the limits are per minute.
DEFAULT_WAIT_SECONDS = 60.0
MAX_WAIT_SECONDS = 120.0
#: How much slower a lane goes after each minute limit it runs into, the slowest it gets,
#: and how it finds its way back with each answer.
SLOWDOWN = 1.25
SPEEDUP = 0.995
MAX_INTERVAL_SECONDS = 30.0

_sleep = asyncio.sleep


class LaneClosed(Exception):
    """This lane can do nothing more today."""


class RequestFailed(Exception):
    """This one project got no usable answer."""


def _error_facts(response: httpx.Response) -> tuple[str, float]:
    """The machine-readable parts of an error as text, and the wait it asks for.

    The human-readable message is left out: it could repeat something secret.
    """
    try:
        error = response.json()["error"]
        details = [d for d in error.get("details") or [] if isinstance(d, dict)]
        words = [str(error.get("status") or "")]
    except (ValueError, KeyError, TypeError, AttributeError):
        return "", DEFAULT_WAIT_SECONDS
    wait = DEFAULT_WAIT_SECONDS
    for detail in details:
        words.append(str(detail.get("reason") or ""))
        violations = [v for v in detail.get("violations") or [] if isinstance(v, dict)]
        words.extend(f"{v.get('quotaId') or ''} {v.get('quotaValue') or ''}".strip() for v in violations)
        delay = re.fullmatch(r"(\d+(?:\.\d+)?)s", str(detail.get("retryDelay") or ""))
        if delay:
            wait = min(float(delay[1]), MAX_WAIT_SECONDS)
    return " ".join(word for word in words if word), wait


class Lane:
    """One model and its share of the limits."""

    def __init__(self, label: str, per_minute: float, key: str, client: httpx.AsyncClient) -> None:
        self.label = label
        self.closed: str | None = None
        self._limiter = RateLimiter(per_minute)
        self._shortest = self._limiter.interval
        self._headers = {"x-goog-api-key": key}
        self._client = client
        self._paused_until = 0.0
        self._failures = 0

    @property
    def interval(self) -> float:
        return self._limiter.interval

    def _close(self, reason: str) -> LaneClosed:
        if self.closed is None:
            self.closed = reason
            log.warning("%s stops: %s", self.label, reason)
        return LaneClosed(self.closed)

    def _fail(self, reason: str) -> Exception:
        self._failures += 1
        if self._failures > MAX_FAILURES_IN_A_ROW:
            return self._close(f"{self._failures} failures in a row, the last one: {reason}")
        return RequestFailed(reason)

    def _slow_down(self, facts: str) -> None:
        """Once per pause: the requests already under way are refused together."""
        now = asyncio.get_running_loop().time()
        if now < self._paused_until:
            return
        self._limiter.interval = min(self._limiter.interval * SLOWDOWN, MAX_INTERVAL_SECONDS)
        self._paused_until = now + self._limiter.interval
        log.info("%s now sends one request every %.1f s: %s", self.label, self._limiter.interval, facts)

    async def _wait_or_raise(self, response: httpx.Response, attempt: int) -> None:
        """After an error: wait if the same request may work later, raise if not."""
        status = response.status_code
        facts, wait = _error_facts(response)
        if status == 429:
            if "PerDay" in facts:
                raise self._close("the limit for the day is used up")
            self._slow_down(facts)
            await _sleep(wait + random.random())
        elif status >= 500:
            await _sleep(min(2.0**attempt, MAX_BACKOFF_SECONDS) * (0.5 + 0.5 * random.random()))
        elif status in (401, 403, 404) or "API_KEY" in facts:
            raise self._close(f"the key or the model was refused, status {status} {facts}".strip())
        else:
            raise self._fail(f"status {status} {facts}".strip())

    async def post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        """The answer to one request. Raises LaneClosed or RequestFailed."""
        for attempt in range(MAX_TRIES):
            if self.closed:
                raise LaneClosed(self.closed)
            await self._limiter.acquire()
            try:
                response = await self._client.post(BASE_URL + path, json=body, headers=self._headers)
                if response.status_code == 200:
                    payload = response.json()
                    self._failures = 0
                    self._limiter.interval = max(self._shortest, self._limiter.interval * SPEEDUP)
                    return payload
            except (httpx.TransportError, ValueError):
                await _sleep(min(2.0**attempt, MAX_BACKOFF_SECONDS) * (0.5 + 0.5 * random.random()))
                continue
            await self._wait_or_raise(response, attempt)
        raise self._fail(f"no answer after {MAX_TRIES} tries")


def read_text(payload: dict[str, Any]) -> str:
    """The answer of a writing model, without its thoughts."""
    try:
        candidate = payload["candidates"][0]
        reason = candidate.get("finishReason")
        parts = candidate["content"]["parts"]
        text = "".join(part.get("text", "") for part in parts if not part.get("thought"))
    except (KeyError, IndexError, TypeError, AttributeError):
        raise RequestFailed("blocked or empty answer") from None
    if reason != "STOP":
        raise RequestFailed(f"the answer ended early: {reason}")
    return text.strip()


def read_scores(payload: dict[str, Any]) -> dict[str, float]:
    """The decision model's probability of yes for each question."""
    try:
        found = {key: payload["answers"][key]["noul"] for key in SCORES}
    except (KeyError, TypeError):
        raise RequestFailed("the check gave no scores") from None
    if not all(type(value) in (int, float) and 0 <= value <= 1 for value in found.values()):
        raise RequestFailed("the check gave odd scores")
    return {key: float(value) for key, value in found.items()}
