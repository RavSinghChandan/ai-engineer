from pydantic import BaseModel, Field
from typing import Literal

class Evidence(BaseModel):
    source_id: str
    locator: str
    quote: str = Field(max_length=300)

class Fact(BaseModel):
    id: str
    kind: Literal["experience", "education", "project", "skill", "certification", "section_item", "headline", "summary"]
    data: dict
    evidence: list[Evidence] = Field(min_length=1)
    confidence: float = Field(ge=0, le=1)
    status: Literal["proposed", "confirmed", "rejected"] = "proposed"
