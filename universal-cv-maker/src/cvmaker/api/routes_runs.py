"""Run tracking routes."""
from fastapi import APIRouter

router = APIRouter(prefix="/api/runs", tags=["runs"])

@router.get("/{run_id}")
async def get_run(run_id: str):
    """Get run status."""
    return {"status": "running", "current_node": "write"}

@router.post("/{run_id}/retry")
async def retry_run(run_id: str):
    """Retry failed run."""
    return {"run_id": run_id}
