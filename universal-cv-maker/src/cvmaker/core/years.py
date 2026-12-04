"""Years of experience calculation."""
from .dates import parse_date, months_between

def calc_years(experiences: list[dict], claim: int | None) -> int:
    """Calculate years from experience list or use years_claim override."""
    if claim is not None:
        return claim
    
    if not experiences:
        return 0
    
    total_months = 0
    for exp in experiences:
        start = parse_date(exp.get("start", ""))
        end = parse_date(exp.get("end", ""))
        if start and end:
            months = months_between(start, end)
        elif start:
            months = months_between(start, None)
        else:
            months = 0
        
        # Exclude internships (< 3 months)
        if months >= 3:
            total_months += months
    
    return max(1, round(total_months / 12))
