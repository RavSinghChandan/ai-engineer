"""Text processing utilities."""
import re
import unicodedata

def _norm(s: str) -> str:
    """Normalize text: lowercase, strip, fold accents, collapse whitespace."""
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = s.lower().strip()
    s = re.sub(r"\s+", " ", s)
    return s

def present(term: str, text: str) -> bool:
    """Check if term is in text (case-insensitive, word-boundary)."""
    if not term or not text:
        return False
    pattern = r"\b" + re.escape(_norm(term)) + r"\b"
    return bool(re.search(pattern, _norm(text)))

def keyword_hit(term: str, text: str) -> bool:
    """Like present but substring match."""
    return _norm(term) in _norm(text)

def slug(name: str) -> str:
    """Convert name to URL-safe slug."""
    s = _norm(name).replace(" ", "-")
    s = re.sub(r"[^a-z0-9-]", "", s)
    return s

def short_title(title: str) -> str:
    """Shorten title: take first few significant words."""
    words = title.split()[:3]
    return " ".join(words)
