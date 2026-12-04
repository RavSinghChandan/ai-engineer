"""FastAPI dependencies."""
from fastapi import Depends, Request

def get_tenant_context(request: Request):
    """Extract tenant from request."""
    # Simplified: get from session cookie
    tenant_id = request.cookies.get("tenant_id", "default")
    user_id = request.cookies.get("user_id", None)
    return {"tenant_id": tenant_id, "user_id": user_id}
