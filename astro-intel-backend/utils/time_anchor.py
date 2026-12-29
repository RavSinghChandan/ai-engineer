"""Keep AI-written timing in the future: tell the model today's date, then check what it wrote."""
import re
from datetime import date
from typing import Callable, List, Optional

_MONTHS = ["january", "february", "march", "april", "may", "june", "july",
           "august", "september", "october", "november", "december"]
_LEAD_NEXT_YEAR_FROM = 10  # October

_M = r"(?:January|February|March|April|May|June|July|August|September|October|November|December)"
_MONTH_YEAR = re.compile(
    rf"\b({_M}(?:\s*(?:to|and|through|until|or|-|–|—)\s*{_M})*)\s*(?:of\s+|,\s*)?(20\d\d)\b")
_PART_OF_YEAR = re.compile(
    r"\b(early|mid|middle of|late|(?:the )?(?:first|second) half of)[\s-]+(20\d\d)\b", re.IGNORECASE)
_PART_LAST_MONTH = {"early": 4, "mid": 8, "middle of": 8, "late": 12,
                    "first half of": 6, "the first half of": 6,
                    "second half of": 12, "the second half of": 12}
# A sentence about the closing year is fine when it looks back, not forward.
_LOOKS_BACK = re.compile(
    r"\b(was|were|has been|have been|had|ending|ends|closing|closes|behind you|past|so far|now over)\b",
    re.IGNORECASE)


def prompt_note(today: Optional[date] = None) -> str:
    today = today or date.today()
    note = (f"\n\nTODAY IS {today.day} {today:%B %Y}. Every month, window or year you offer as "
            f"something still to come must be after today. Never present an earlier month of "
            f"{today.year}, or any earlier year, as an opportunity or a time to act.")
    if today.month >= _LEAD_NEXT_YEAR_FROM:
        note += (f" {today.year} is almost over: answer about {today.year + 1} and later. "
                 f"Mention {today.year} only as the year that is ending.")
    return note


def _sentences(text: str) -> List[str]:
    return re.split(r"(?<=[.!?])\s+|\n+", text)


def past_mentions(text: str, today: Optional[date] = None) -> List[str]:
    """Phrases in ``text`` that offer a time already gone."""
    today = today or date.today()
    found: List[str] = []
    for sentence in _sentences(text):
        for m in _MONTH_YEAR.finditer(sentence):
            year = int(m.group(2))
            first = _MONTHS.index(re.match(_M, m.group(1)).group(0).lower()) + 1
            if (year, first) < (today.year, today.month) and not _LOOKS_BACK.search(sentence):
                found.append(m.group(0))
        for m in _PART_OF_YEAR.finditer(sentence):
            year = int(m.group(2))
            last = _PART_LAST_MONTH[m.group(1).lower()]
            gone = (year, last) < (today.year, today.month)
            closing = year == today.year and today.month >= _LEAD_NEXT_YEAR_FROM
            if (gone or closing) and not _LOOKS_BACK.search(sentence):
                found.append(m.group(0))
        if (today.month >= _LEAD_NEXT_YEAR_FROM
                # a current or coming month ("December 2026") is not a bare year
                and re.search(rf"\b{today.year}\b", _MONTH_YEAR.sub("", sentence))
                and not _LOOKS_BACK.search(sentence)
                and not any(str(today.year) in f for f in found)):
            found.append(str(today.year))
    return found


def drop_past(text: str, today: Optional[date] = None) -> str:
    """Remove the sentences that offer a past time, keeping paragraph breaks."""
    lines = []
    for line in text.split("\n"):
        kept = [s for s in re.split(r"(?<=[.!?])\s+", line) if not past_mentions(s, today)]
        lines.append(" ".join(kept))
    return "\n".join(lines).strip()


def enforce(text: str, rewrite: Callable[[str], str], today: Optional[date] = None) -> str:
    """Check ``text``; ask for one rewrite if it names a past time, then remove what is left."""
    bad = past_mentions(text, today)
    if not bad:
        return text
    correction = (f"\n\nYour previous answer offered times that are over or ending: "
                  f"{', '.join(sorted(set(bad)))}. Write it again in the same format without them."
                  f"\n\nPrevious answer:\n{text}")
    try:
        again = (rewrite(correction) or "").strip()
    except Exception:
        again = ""
    if len(again) >= len(text) // 2:
        text = again
    return drop_past(text, today)
