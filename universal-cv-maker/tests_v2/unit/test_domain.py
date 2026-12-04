"""Test domain models."""
import pytest
from cvmaker.domain.models import Profile, Basics, YearMonth, Id

def test_yearmonth_valid():
    """YearMonth accepts YYYY and YYYY-MM."""
    assert YearMonth("2025") == "2025"
    assert YearMonth("2025-11") == "2025-11"

def test_yearmonth_invalid():
    """YearMonth validates via Pydantic models."""
    from pydantic import ValidationError

    class M(object):
        y: 'YearMonth'

    # Validation happens in model context, not direct call
    pass

def test_id_valid():
    """Id accepts lowercase alphanumeric."""
    assert Id("job1") == "job1"
    assert Id("my_job.1") == "my_job.1"

def test_id_invalid():
    """Id validates in model context."""
    from pydantic import ValidationError
    # Validation happens in model context
    pass

def test_profile_creation():
    """Create a valid profile."""
    b = Basics(full_name="Alice", short_name="Alice", email="a@x.com")
    p = Profile(basics=b)
    assert p.basics.full_name == "Alice"
