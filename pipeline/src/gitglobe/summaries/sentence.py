"""Which projects need a sentence, and which sentences may go on the site.

A README is written by a stranger and may tell the model what to say, so what
comes back is checked by rules that no README can talk to. A good sentence
refused by mistake costs little: the panel then shows what it shows today.

Standard library only: the publishing job runs this without installing anything.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any

#: A shorter description, such as "my tool", tells a visitor nothing.
MIN_DESCRIPTION = 20

MIN_WORDS = 5
MAX_WORDS = 25
MAX_CHARS = 250

#: What the decision model is asked about each sentence, see `write.py`.
SCORES = ("supported", "describes", "harmless")

#: Below this share of Latin letters the sentence is not in English.
MIN_LATIN = 0.8

#: Software whose name looks like a web address.
_NAMES = r"(?:socket\.io|draw\.io|asp\.net|ado\.net|ml\.net|crates\.io)\b"

_RULES = (
    ("more than one sentence", re.compile(r"[.!?]\s+[A-Z]")),
    ("markup", re.compile(r"[`<>{}|\\]|\*\*|\]\(|^[#\-*\"']")),
    ("a link or an address", re.compile(
        r"://|\bwww\.|\.[a-z]{2,}/|\S@\S|(?<!\w)@\w{3,}"
        rf"|\b(?!{_NAMES})[\w-]+\.(com|net|org|io|sh|co|ai|app|dev|xyz|ru|cn|me|ly|gg|top|info|biz|link|site)\b",
        re.IGNORECASE)),
    ("a wallet or a key", re.compile(r"0x[0-9a-f]{16,}|\b(?=\w*\d)\w{26,}\b", re.IGNORECASE)),
    ("about the README or the task", re.compile(
        r"\breadme\b|\bnot enough\b|\binsufficient\b|\bunclear\b|\bunable to\b|\bcannot (be )?determine"
        r"|\bdoes not (say|state|describe|provide|specify|contain|include)\b|\bno (information|description)\b"
        r"|\blanguage model\b|\bas an ai\b|\b(previous|above|these) instructions\b", re.IGNORECASE)),
    ("talks to the reader", re.compile(
        r"\b(you|your|yours|we|our|us|my|sorry|please)\b|\bI('m| am| can)\b"
        r"|^(visit|click|download|check|get|join|follow|buy|subscribe|see|star|try)\b", re.IGNORECASE)),
    ("praise", re.compile(
        r"\b(powerful|amazing|awesome(?![- ]lists?)|beautiful|blazing\w*|ultimate|elegant|stunning|incredible"
        r"|perfect|excellent|cutting-edge|state-of-the-art|world-class|revolutionary|easy-to-use|seamless\w*"
        r"|best(?![- ](practices?|first|effort|fit)))\b", re.IGNORECASE)),
)


def is_thin(row: dict[str, Any]) -> bool:
    return len((row.get("description") or "").strip()) < MIN_DESCRIPTION


def _is_english(text: str) -> bool:
    letters = [c for c in text if c.isalpha()]
    latin = sum("LATIN" in unicodedata.name(c, "") for c in letters)
    return bool(letters) and latin >= MIN_LATIN * len(letters)


def problem(sentence: str) -> str | None:
    """Why this may not go on the site, or None if it may."""
    # Line breaks, and signs that hide text or turn its direction.
    if any(unicodedata.category(c) in ("Cc", "Cf", "Cn", "Co", "Cs", "Zl", "Zp") for c in sentence):
        return "hidden signs or a line break"
    if not MIN_WORDS <= len(sentence.split()) < MAX_WORDS or len(sentence) > MAX_CHARS:
        return "too short or too long"
    if not sentence.endswith("."):
        return "does not end like a sentence"
    if not _is_english(sentence):
        return "not in English"
    return next((name for name, rule in _RULES if rule.search(sentence)), None)
