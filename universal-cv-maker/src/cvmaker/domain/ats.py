from pydantic import BaseModel
from .tailored import InferredMatch

class AtsReport(BaseModel):
    target: int
    passed: bool
    holdable_percent: float
    all_percent: float
    found: list[str] = []
    missing: list[str] = []
    gaps: list[str] = []
    inferred: list[InferredMatch] = []
    pages: int = 0
    max_pages: int = 1
    format_problems: list[str] = []
