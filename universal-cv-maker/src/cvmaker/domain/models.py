"""Pydantic domain models for CV Maker."""
from pydantic import BaseModel, Field, field_validator
from datetime import date
from typing import Annotated
import re

YearMonth = Annotated[str, Field(pattern=r"^\d{4}(-0[1-9]|1[0-2])?$")]
Id = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_.]{0,40}$")]

class Link(BaseModel):
    label: str
    url: str

class Basics(BaseModel):
    full_name: str
    short_name: str
    email: str
    phone: str = ""
    location: str = ""
    tagline: str = ""
    links: list[Link] = Field(default_factory=list)

class Bullet(BaseModel):
    id: str
    text: str
    rewrite: bool = True
    fact_ids: list[str] = Field(default_factory=list)

class Experience(BaseModel):
    id: str
    employer: str
    title: str
    location: str = ""
    start: YearMonth
    end: YearMonth = "Present"
    kind: str = "full-time"
    bullets: list[Bullet] = Field(default_factory=list)

class Education(BaseModel):
    id: str
    institution: str
    degree: str
    field: str
    start: YearMonth = ""
    end: YearMonth = ""
    status: str = "completed"
    grade: str = ""
    bullets: list[Bullet] = Field(default_factory=list)

class Project(BaseModel):
    id: str
    name: str
    url: str = ""
    subtitle: str = ""
    bullets: list[Bullet] = Field(default_factory=list)

class Skill(BaseModel):
    name: str
    aliases: list[str] = Field(default_factory=list)

class SkillGroup(BaseModel):
    id: str
    label: str
    items: list[Skill] = Field(default_factory=list)

class Certification(BaseModel):
    id: str
    name: str
    issuer: str
    issued: YearMonth = ""
    expires: YearMonth = ""

class Section(BaseModel):
    id: str
    title: str
    intro: str = ""
    intro_link: Link | None = None
    bullets: list[Bullet] = Field(default_factory=list)

class ProfileSettings(BaseModel):
    section_order: list[str] = Field(default_factory=list)
    section_titles: dict[str, str] = Field(default_factory=dict)
    section_notes: dict[str, str] = Field(default_factory=dict)
    max_pages: int = 1
    years_claim: int | None = None
    template: str = "classic"

class Profile(BaseModel):
    basics: Basics
    headline: str = ""
    summary: str = ""
    experience: list[Experience] = Field(default_factory=list)
    education: list[Education] = Field(default_factory=list)
    projects: list[Project] = Field(default_factory=list)
    skills: list[SkillGroup] = Field(default_factory=list)
    certifications: list[Certification] = Field(default_factory=list)
    sections: list[Section] = Field(default_factory=list)
    settings: ProfileSettings = Field(default_factory=ProfileSettings)

class Requirement(BaseModel):
    id: str
    term: str
    kind: str
    importance: int = 1
    aliases: list[str] = Field(default_factory=list)
    alternatives: list[str] = Field(default_factory=list)

class JobAnalysis(BaseModel):
    company: str = ""
    role: str = ""
    seniority: str = ""
    requirements: list[Requirement] = Field(default_factory=list)

class TailoredBullet(BaseModel):
    source_ids: list[str]
    text: str

class TailoredEntry(BaseModel):
    id: str
    bullets: list[TailoredBullet]

class TailoredSkillGroup(BaseModel):
    id: str
    items: list[Skill]

class InferredMatch(BaseModel):
    requirement_id: str
    candidate_term: str
    evidence_ids: list[str] = Field(default_factory=list)

class TailoredContent(BaseModel):
    headline: str = ""
    summary: str = ""
    experience: list[TailoredEntry] = Field(default_factory=list)
    projects: list[TailoredEntry] = Field(default_factory=list)
    sections: list[TailoredEntry] = Field(default_factory=list)
    skills: list[TailoredSkillGroup] = Field(default_factory=list)
    inferred_matches: list[InferredMatch] = Field(default_factory=list)

class Evidence(BaseModel):
    source_id: str
    locator: str
    quote: str

class Fact(BaseModel):
    id: str
    kind: str
    data: dict
    evidence: list[Evidence] = Field(default_factory=list)
    confidence: float = 1.0
    status: str = "proposed"

class AtsReport(BaseModel):
    target: int = 98
    passed: bool = False
    holdable_percent: float = 0.0
    all_percent: float = 0.0
    found: list[str] = Field(default_factory=list)
    missing: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    inferred: list[InferredMatch] = Field(default_factory=list)
    pages: int = 1
    max_pages: int = 1
    format_problems: list[str] = Field(default_factory=list)

class TenantContext(BaseModel):
    tenant_id: str
    user_id: str | None = None

class RunStatus(str):
    __root__: str
    allowed = {"pending", "running", "succeeded", "failed", "below_target"}
