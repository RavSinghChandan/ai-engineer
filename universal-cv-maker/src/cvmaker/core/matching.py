"""Requirement matching logic."""
from .text import present, keyword_hit

def held_via_term(requirement: dict, profile_text: str) -> bool:
    """Check if requirement term is in profile text."""
    return present(requirement["term"], profile_text)

def held_via_alias(requirement: dict, profile_text: str, synonyms: dict) -> bool:
    """Check via safe aliases from synonyms."""
    term = requirement["term"]
    if term in synonyms:
        for alias in synonyms[term]:
            if present(alias, profile_text):
                return True
    return False

def held_via_alternative(requirement: dict, jd_text: str, profile_text: str) -> bool:
    """Check if an alternative is both in JD and profile."""
    for alt in requirement.get("alternatives", []):
        if present(alt, jd_text) and keyword_hit(alt, profile_text):
            return True
    return False

def is_held(requirement: dict, profile_text: str, jd_text: str, synonyms: dict) -> bool:
    """Decide if a requirement is held."""
    return (
        held_via_term(requirement, profile_text)
        or held_via_alias(requirement, profile_text, synonyms)
        or held_via_alternative(requirement, jd_text, profile_text)
    )
