"""Test ATS scoring."""
from cvmaker.core.ats import calc_ats, meets_gate

def test_calc_ats():
    """Calculate ATS scores."""
    reqs = [
        {"importance": 3},
        {"importance": 3},
        {"importance": 2},
    ]
    held = [True, True, False]
    h, a = calc_ats(reqs, held)
    # 6/8 = 75%, 6/8 = 75%
    assert h == 75.0
    assert a == 75.0

def test_meets_gate_pass():
    """Gate passes at 98+."""
    assert meets_gate(98.0, 98)
    assert meets_gate(99.5, 98)

def test_meets_gate_fail():
    """Gate fails below 98."""
    assert not meets_gate(97.9, 98)
    assert not meets_gate(50.0, 98)
