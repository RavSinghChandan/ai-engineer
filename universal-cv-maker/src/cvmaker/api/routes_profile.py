"""Profile routes."""
from fastapi import APIRouter

router = APIRouter(prefix="/api/profile", tags=["profile"])

@router.get("/")
async def get_profile():
    """Get active master profile."""
    return {}

@router.post("/build")
async def build_profile():
    """Start profile building."""
    return {"run_id": "run1"}
