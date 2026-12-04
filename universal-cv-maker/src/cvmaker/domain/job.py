from pydantic import BaseModel, Field
from typing import Literal

class Requirement(BaseModel):
    id: str
    term: str
    kind: Literal["skill", "tool", "certification", "license", "degree", "domain", "method", "language"]
    importance: int = Field(ge=1, le=3)
    aliases: list[str] = []
    alternatives: list[str] = []

class JobAnalysis(BaseModel):
    company: str = ""
    role: str
    seniority: Literal["intern", "entry", "mid", "senior", "lead", "executive", "unknown"] = "unknown"
    requirements: list[Requirement] = Field(min_length=1, max_length=30)
