"""ATS scoring."""

def score_requirement(held: bool, importance: int) -> int:
    """Score one requirement: 0 or importance."""
    return importance if held else 0

def calc_ats(requirements: list[dict], held_flags: list[bool]) -> tuple[float, float]:
    """Calculate holdable % and all %.
    
    Returns (holdable_percent, all_percent) using integer arithmetic.
    holdable_percent = sum(w*h for held req) / sum(w for held req) * 100
    all_percent = sum(w*h) / sum(w for all req) * 100
    """
    if not requirements:
        return 100.0, 100.0
    
    total_weight = sum(r["importance"] for r in requirements)
    holdable_weight = sum(r["importance"] for r, h in zip(requirements, held_flags) if r.get("kind") != "gap" or h)
    
    if holdable_weight == 0:
        return 0.0, 0.0
    
    held_weight = sum(r["importance"] for r, h in zip(requirements, held_flags) if h)
    
    holdable_percent = (held_weight * 100) // holdable_weight
    all_percent = (held_weight * 100) // total_weight if total_weight else 0
    
    return float(holdable_percent), float(all_percent)

def meets_gate(holdable_percent: float, target: int = 98) -> bool:
    """Check if holdable_percent >= target using integer comparison."""
    return int(holdable_percent) >= target
