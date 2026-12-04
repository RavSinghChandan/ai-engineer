"""Test requirement matching."""
from cvmaker.core.matching import is_held

def test_held_via_term():
    """Requirement held via direct term match."""
    req = {"term": "Python", "importance": 1}
    profile = "5+ years Python experience"
    assert is_held(req, profile, "", {})

def test_held_via_alternative():
    """Requirement held via alternative in JD and profile."""
    req = {"term": "React", "importance": 1, "alternatives": ["Vue"]}
    profile = "Vue.js framework"
    jd = "Must know Vue or React"
    assert is_held(req, profile, jd, {})

def test_gap():
    """Requirement not held."""
    req = {"term": "Rust", "importance": 1}
    profile = "Python and Java only"
    assert not is_held(req, profile, "", {})
