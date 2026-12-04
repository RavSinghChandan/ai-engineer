"""CV tailoring routes."""
from fastapi import APIRouter

router = APIRouter(prefix="/api/cv", tags=["cv"])

@router.post("/")
async def create_cv(jd: str):
    """Start CV tailoring."""
    return {"run_id": "run1"}

@router.get("/{cv_id}")
async def get_cv(cv_id: str):
    """Get tailored CV details."""
    return {}
