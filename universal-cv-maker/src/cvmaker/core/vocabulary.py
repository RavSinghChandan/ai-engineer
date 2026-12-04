"""Vocabulary and synonyms."""
from pathlib import Path

def load_synonyms(path: Path) -> dict[str, list[str]]:
    """Load synonyms from plain text file."""
    syns = {}
    if path.exists():
        for line in path.read_text().split("\n"):
            line = line.strip()
            if line and not line.startswith("#"):
                parts = line.split("|")
                main = parts[0].strip()
                aliases = [p.strip() for p in parts[1:]]
                syns[main] = aliases
    return syns

def is_safe_variant(term: str, candidate: str) -> bool:
    """Check if candidate is a safe spelling variant of term."""
    from .text import _norm
    n_term = _norm(term)
    n_cand = _norm(candidate)
    
    # Exact match
    if n_term == n_cand:
        return True
    
    # Acronym: BLS = Basic Life Support
    term_words = n_term.split()
    if len(term_words) > 1:
        acronym = "".join(w[0] for w in term_words)
        if acronym == n_cand:
            return True
    
    return False
