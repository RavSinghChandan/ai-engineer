"""Session management."""
import secrets
from datetime import datetime, timedelta

def create_session(user_id: str, tenant_id: str, duration_hours: int = 24) -> tuple[str, datetime]:
    """Create session token and expiry."""
    token = secrets.token_urlsafe(32)
    expires = datetime.utcnow() + timedelta(hours=duration_hours)
    return token, expires

def is_session_valid(expires_at: datetime) -> bool:
    """Check if session is still valid."""
    return datetime.utcnow() < expires_at
