"""Source ingestion routes."""
from fastapi import APIRouter

router = APIRouter(prefix="/api/sources", tags=["sources"])

@router.post("/")
async def add_source(kind: str):
    """Add a source."""
    return {"source_id": "src1"}

@router.get("/")
async def list_sources():
    """List user's sources."""
    return []
