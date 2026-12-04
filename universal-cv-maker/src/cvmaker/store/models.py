"""SQLAlchemy ORM models."""
from sqlalchemy import Column, String, Integer, DateTime, Text, JSON
from sqlalchemy.ext.declarative import declarative_base

Base = declarative_base()

class Tenant(Base):
    __tablename__ = "tenants"
    tenant_id = Column(String, primary_key=True)
    name = Column(String)

class User(Base):
    __tablename__ = "users"
    user_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    email = Column(String, unique=True)
    password_hash = Column(String)
    created_at = Column(DateTime)

class Session(Base):
    __tablename__ = "sessions"
    session_id = Column(String, primary_key=True)
    user_id = Column(String)
    tenant_id = Column(String)
    expires_at = Column(DateTime)

class Source(Base):
    __tablename__ = "sources"
    source_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    user_id = Column(String)
    kind = Column(String)
    data = Column(JSON)

class Fact(Base):
    __tablename__ = "facts"
    fact_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    user_id = Column(String)
    source_id = Column(String)
    kind = Column(String)
    data = Column(JSON)
    confidence = Column(Integer)
    status = Column(String)

class MasterProfile(Base):
    __tablename__ = "master_profiles"
    profile_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    user_id = Column(String)
    version = Column(Integer)
    data = Column(JSON)
    active = Column(Integer)

class Job(Base):
    __tablename__ = "jobs"
    job_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    user_id = Column(String)
    jd_text = Column(Text)
    jd_sha256 = Column(String)
    analysis = Column(JSON)

class TailoredCV(Base):
    __tablename__ = "tailored_cvs"
    cv_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    user_id = Column(String)
    job_id = Column(String)
    file_stem = Column(String)
    holdable_percent = Column(Integer)
    status = Column(String)

class Run(Base):
    __tablename__ = "runs"
    run_id = Column(String, primary_key=True)
    tenant_id = Column(String)
    user_id = Column(String)
    status = Column(String)
    current_node = Column(String)
    result_id = Column(String)
