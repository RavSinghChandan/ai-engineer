"""
Runtime Action Monitor routes — POST /api/v1/monitor/...

    POST /monitor/agents                    admin    register an agent's identity and grants
    POST /monitor/agents/{id}/revoke        admin    stop an agent now
    POST /monitor/agents/{id}/reinstate     admin    lift a quarantine
    POST /monitor/actions                   officer  send one action through the monitor graph
    GET  /monitor/approvals                 officer  actions waiting for a human
    POST /monitor/approvals/{id}/decide     admin    approve or reject one
    GET  /monitor/events                    officer  audit trail, newest first
    GET  /monitor/verify                    officer  recompute the hash chain
    GET  /monitor/graph                     officer  nodes and edges, for the Graph Visualizer
"""
import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.graphs import action_monitor as monitor
from app.security.rbac import Role, require_role

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/monitor", tags=["Action Monitor"])


class AgentRequest(BaseModel):
    agent_id: str = Field(..., min_length=1)
    owner: str = Field(..., min_length=1)
    permissions: List[str]
    allowed_tools: List[str] = Field(..., description="'system.operation', e.g. 'github.open_pull_request'")


class ActionRequest(BaseModel):
    agent_id: str
    system: str = Field(..., description="salesforce | github | database")
    operation: str
    detail: Optional[Dict[str, Any]] = None


class RevokeRequest(BaseModel):
    reason: str = Field(..., min_length=1)


class DecideRequest(BaseModel):
    approve: bool


@router.post("/agents", summary="Register an agent identity")
async def register_agent(req: AgentRequest, user: dict = Depends(require_role(Role.ADMIN))):
    try:
        return monitor.store.register_agent(req.agent_id, req.owner, req.permissions, req.allowed_tools)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.post("/agents/{agent_id}/revoke", summary="Revoke an agent")
async def revoke_agent(agent_id: str, req: RevokeRequest, user: dict = Depends(require_role(Role.ADMIN))):
    if not monitor.store.revoke_agent(agent_id, req.reason):
        raise HTTPException(404, f"no agent '{agent_id}'")
    return {"agent_id": agent_id, "status": "revoked"}


@router.post("/agents/{agent_id}/reinstate", summary="Lift a quarantine")
async def reinstate_agent(agent_id: str, user: dict = Depends(require_role(Role.ADMIN))):
    agent = monitor.store.agents.get(agent_id)
    if agent is None:
        raise HTTPException(404, f"no agent '{agent_id}'")
    if agent["status"] == "revoked":
        raise HTTPException(409, "a revoked agent cannot be reinstated; register it again")
    monitor.store.revoke_agent(agent_id, "", "active")
    monitor.store.strikes[agent_id] = 0
    return {"agent_id": agent_id, "status": "active"}


@router.post("/actions", summary="Send one agent action through the monitor graph")
async def submit_action(req: ActionRequest, user: dict = Depends(require_role(Role.OFFICER))):
    return monitor.monitor_action(req.agent_id, req.system, req.operation, req.detail)


@router.get("/approvals", summary="Actions waiting for a human")
async def pending_approvals(user: dict = Depends(require_role(Role.OFFICER))):
    return [a for a in monitor.store.approvals.values() if a["status"] == "pending"]


@router.post("/approvals/{action_id}/decide", summary="Approve or reject a held action")
async def decide(action_id: str, req: DecideRequest, user: dict = Depends(require_role(Role.ADMIN))):
    try:
        return monitor.decide_approval(action_id, req.approve, user["username"])
    except KeyError:
        raise HTTPException(404, f"no held action '{action_id}'")
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.get("/events", summary="Audit trail, newest first")
async def events(limit: int = 100, user: dict = Depends(require_role(Role.OFFICER))):
    return list(reversed(monitor.store.events))[: max(1, min(limit, 1000))]


@router.get("/verify", summary="Recompute the audit hash chain")
async def verify(user: dict = Depends(require_role(Role.OFFICER))):
    return monitor.store.verify_chain()


@router.get("/graph", summary="Monitor graph nodes and edges")
async def graph(user: dict = Depends(require_role(Role.OFFICER))):
    return monitor.graph_structure()
