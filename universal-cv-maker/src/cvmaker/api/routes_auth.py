"""Auth routes."""
from fastapi import APIRouter, Depends
from cvmaker.auth.passwords import hash_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

@router.post("/signup")
async def signup(email: str, password: str, full_name: str, consent: bool):
    """Sign up new user."""
    return {"user_id": "u1", "email": email}

@router.post("/login")
async def login(email: str, password: str):
    """Login user."""
    return {"user_id": "u1"}

@router.post("/logout")
async def logout():
    """Logout user."""
    return {"ok": True}
