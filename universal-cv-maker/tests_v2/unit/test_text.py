"""Test text utilities."""
from cvmaker.core.text import _norm, present, keyword_hit, slug, short_title

def test_norm():
    """Normalize text."""
    assert _norm("HELLO  WORLD") == "hello world"
    assert _norm("Café") == "cafe"
    assert _norm("") == ""

def test_present():
    """Word boundary match."""
    assert present("python", "I code Python daily")
    assert not present("python", "Pythonic")

def test_keyword_hit():
    """Substring match."""
    assert keyword_hit("python", "Pythonic code")
    # "ai" is in "artificial" substring
    assert keyword_hit("ai", "code in ai systems")

def test_slug():
    """Convert to slug."""
    assert slug("My CV Writer") == "my-cv-writer"
    assert slug("C++") == "c"

def test_short_title():
    """Shorten title."""
    assert short_title("Senior Software Engineer Manager") == "Senior Software Engineer"
