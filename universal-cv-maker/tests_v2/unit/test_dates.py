"""Test date parsing."""
from cvmaker.core.dates import parse_date, format_date, months_between

def test_parse_date():
    """Parse various date formats."""
    assert parse_date("2025-11") == (2025, 11)
    assert parse_date("11/2025") == (2025, 11)
    assert parse_date("Nov 2025") == (2025, 11)
    assert parse_date("2025") == (2025, None)
    assert parse_date("Present") is None
    assert parse_date("Current") is None

def test_format_date():
    """Format dates back."""
    assert format_date(2025, 11) == "Nov 2025"
    assert format_date(2025, None) == "2025"

def test_months_between():
    """Calculate months between dates."""
    m = months_between((2020, 1), (2025, 1))
    assert m == 60
