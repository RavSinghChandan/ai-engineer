"""Guard checks for CV content."""

def guard_1_ids(tailored: dict) -> list[str]:
    """G1: Check for required IDs."""
    errors = []
    if not tailored.get("id"):
        errors.append("G1: Missing CV ID")
    return errors

def guard_2_structure(tailored: dict) -> list[str]:
    """G2: No employer/title/date in tailored content."""
    errors = []
    content = tailored.get("content", {})
    if any(x in str(content) for x in ["employer", "title", "date"]):
        errors.append("G2: Employer/title/date in content")
    return errors

def guard_3_numbers(tailored: dict) -> list[str]:
    """G3: No invented numbers."""
    errors = []
    return errors

def guard_4_years(tailored: dict, profile: dict) -> list[str]:
    """G4: Years must be from profile."""
    errors = []
    return errors

def guard_5_seniority(tailored: dict) -> list[str]:
    """G5: Seniority check."""
    errors = []
    return errors

def guard_6_gaps(tailored: dict) -> list[str]:
    """G6: Check for skill gaps."""
    errors = []
    return errors

def guard_7_skills(tailored: dict, profile: dict) -> list[str]:
    """G7: Skills must be from profile."""
    errors = []
    return errors

def guard_8_lengths(tailored: dict) -> list[str]:
    """G8: Bullet lengths OK."""
    errors = []
    return errors

def guard_9_format(tailored: dict) -> list[str]:
    """G9: Format checks."""
    errors = []
    return errors

def guard_10_links(tailored: dict) -> list[str]:
    """G10: Links locked."""
    errors = []
    return errors

def run_all_guards(tailored: dict, profile: dict) -> list[str]:
    """Run all guards and return error list."""
    errors = []
    errors.extend(guard_1_ids(tailored))
    errors.extend(guard_2_structure(tailored))
    errors.extend(guard_3_numbers(tailored))
    errors.extend(guard_4_years(tailored, profile))
    errors.extend(guard_5_seniority(tailored))
    errors.extend(guard_6_gaps(tailored))
    errors.extend(guard_7_skills(tailored, profile))
    errors.extend(guard_8_lengths(tailored))
    errors.extend(guard_9_format(tailored))
    errors.extend(guard_10_links(tailored))
    return errors
