from datetime import date

from utils import time_anchor as ta

DEC = date(2026, 12, 29)
MAY = date(2026, 5, 10)


def test_prompt_names_today_and_moves_to_next_year_in_december():
    note = ta.prompt_note(DEC)
    assert "29 December 2026" in note and "2027 and later" in note
    assert "2027 and later" not in ta.prompt_note(MAY)


def test_the_reported_sentences_are_caught():
    for text in ("A contract could crystallise between July and November 2026.",
                 "Use 2026 to prepare and sort your documents.",
                 "The real shift begins in late 2026."):
        assert ta.past_mentions(text, DEC), text


def test_future_and_looking_back_are_allowed():
    for text in ("Your window runs from March to July 2027.",
                 "2026 was your Personal Year 6.",
                 "December 2026 is a quiet month."):
        assert not ta.past_mentions(text, DEC), text
    assert not ta.past_mentions("An offer is likely between July and November 2026.", MAY)


def test_enforce_uses_the_rewrite_then_drops_what_is_left():
    bad = "Apply in July 2026. Your window opens in March 2027."
    assert ta.enforce(bad, lambda _: "Apply in January 2027. It opens in March 2027.", DEC).startswith("Apply in January")
    assert ta.enforce(bad, lambda _: bad, DEC) == "Your window opens in March 2027."
