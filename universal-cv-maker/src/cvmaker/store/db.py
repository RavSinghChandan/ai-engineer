"""Database connection."""
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

def get_engine(url: str):
    return create_engine(url, connect_args={"check_same_thread": False})

def get_session_factory(engine):
    return sessionmaker(bind=engine)
