"""Date parsing and formatting."""
import re
from datetime import date

MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
}

def parse_date(s: str) -> tuple[int, int | None]:
    """Parse 'Nov 2025', '11/2025', '2025-11', '2025', 'Present', 'Current'.
    Returns (year, month) where month is None for year-only."""
    if not s:
        return None
    s = s.strip().lower()
    if s in ("present", "current", "now"):
        return None
    
    # Try YYYY-MM
    m = re.match(r"(\d{4})-(\d{2})", s)
    if m:
        return (int(m.group(1)), int(m.group(2)))
    
    # Try MM/YYYY
    m = re.match(r"(\d{2})/(\d{4})", s)
    if m:
        return (int(m.group(2)), int(m.group(1)))
    
    # Try MMM YYYY or YYYY MMM
    m = re.match(r"([a-z]+)\s+(\d{4})", s)
    if m:
        month_name = m.group(1)[:3]
        if month_name in MONTHS:
            return (int(m.group(2)), MONTHS[month_name])
    
    m = re.match(r"(\d{4})\s+([a-z]+)", s)
    if m:
        month_name = m.group(2)[:3]
        if month_name in MONTHS:
            return (int(m.group(1)), MONTHS[month_name])
    
    # Try YYYY only
    m = re.match(r"(\d{4})", s)
    if m:
        return (int(m.group(1)), None)
    
    raise ValueError(f"Cannot parse date: {s}")

def format_date(year: int, month: int | None) -> str:
    """Format as 'Nov 2025' or '2025'."""
    rev_months = {v: k.capitalize() for k, v in MONTHS.items()}
    if month:
        return f"{rev_months[month]} {year}"
    return str(year)

def months_between(start: tuple, end: tuple) -> int:
    """Count months between (year, month) tuples. Present/None = current."""
    if end is None:
        end = (date.today().year, date.today().month)
    s_y, s_m = start
    if s_m is None:
        s_m = 1
    e_y, e_m = end
    if e_m is None:
        e_m = 12
    return (e_y - s_y) * 12 + (e_m - s_m)
