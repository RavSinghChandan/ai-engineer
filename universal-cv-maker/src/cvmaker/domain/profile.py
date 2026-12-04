from pydantic import BaseModel, Field
from typing import Literal
import re

YearMonth = Field(..., pattern=r'^\d{4}(-((0[1-9]|1[0-2])))?$')
Id = Field(..., pattern=r'^[a-z][a-z0-9_.]{0,40}$')

class Link(BaseModel):
    label: str
    url: str

class Basics(BaseModel):
    full_name: str
    short_name: str
    email: str = ""
    phone: str = ""
    location: str = ""
    tagline: str = ""
    links: list[Link] = []

class Bullet(BaseModel):
    id: str
    text: str
    rewrite: bool = True
    fact_ids: list[str] = []

class Experience(BaseModel):
    id: str
    employer: str
    title: str
    location: str = ""
    start: str
    end: str | None = None
    kind: Literal["full-time", "part-time", "contract", "internship", "volunteer"] = "full-time"
    bullets: list[Bullet] = []

class Education(BaseModel):
    id: str
    institution: str
    degree: str = ""
    field: str = ""
    start: str = ""
    end: str | None = None
    status: Literal["completed", "pursuing"] = "completed"
    grade: str = ""
    bullets: list[Bullet] = []

class Project(BaseModel):
    id: str
    name: str
    url: str = ""
    subtitle: str = ""
    bullets: list[Bullet] = []

class Skill(BaseModel):
    name: str
    aliases: list[str] = []

class SkillGroup(BaseModel):
    id: str
    label: str
    items: list[Skill] = []

class Certification(BaseModel):
    id: str
    name: str
    issuer: str = ""
    issued: str = ""
    expires: str | None = None
    url: str = ""
    credential_id: str = ""

class Section(BaseModel):
    id: str
    title: str
    intro: str = ""
    intro_link: str = ""
    bullets: list[Bullet] = []

class ProfileSettings(BaseModel):
    section_order: list[str] = []
    section_titles: dict[str, str] = {}
    section_notes: dict[str, str] = {}
    max_pages: int = Field(1, ge=1, le=3)
    years_claim: int | None = Field(None, ge=0, le=60)
    template: Literal["classic"] = "classic"

class Profile(BaseModel):
    basics: Basics
    headline: str = ""
    summary: str = ""
    experience: list[Experience] = []
    education: list[Education] = []
    projects: list[Project] = []
    skills: list[SkillGroup] = []
    certifications: list[Certification] = []
    sections: list[Section] = []
    settings: ProfileSettings = ProfileSettings()
