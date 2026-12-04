"""Test years calculation."""
from cvmaker.core.years import calc_years

def test_calc_years():
    """Calculate years from experiences."""
    exp = [
        {"start": "2020-01", "end": "2025-01"},
    ]
    assert calc_years(exp, None) == 5

def test_calc_years_with_claim():
    """Use years_claim override."""
    exp = [{"start": "2020-01", "end": "2022-01"}]
    assert calc_years(exp, 10) == 10
