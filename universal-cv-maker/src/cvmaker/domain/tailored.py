from pydantic import BaseModel, Field

class TailoredBullet(BaseModel):
    source_ids: list[str] = Field(min_length=1)
    text: str

class TailoredEntry(BaseModel):
    id: str
    bullets: list[TailoredBullet] = Field(min_length=1)

class TailoredSkillGroup(BaseModel):
    id: str
    items: list[str]

class InferredMatch(BaseModel):
    requirement_id: str
    candidate_term: str
    evidence_ids: list[str] = Field(min_length=1)

class TailoredContent(BaseModel):
    headline: str
    summary: str
    experience: list[TailoredEntry]
    projects: list[TailoredEntry] = []
    sections: list[TailoredEntry] = []
    skills: list[TailoredSkillGroup]
    inferred_matches: list[InferredMatch] = []
