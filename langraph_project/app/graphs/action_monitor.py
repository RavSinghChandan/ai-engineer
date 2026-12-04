"""
Runtime Action Monitor — a LangGraph graph that every agent action passes through.

An agent that can reach Salesforce, GitHub and internal databases must not act on
its own say-so. Before an action runs it is sent here, and this graph decides.

Graph flow:

  capture_action        stamp the action with an id and a time
        │
  score_risk            Agent Action Risk Score 0-100 (permission, data, tool, impact)
        │
  check_policy          known agent? revoked? tool allowed? permission enough?
        │               too many actions per minute?   → verdict
        │
  [conditional edge] ── allow   ──▶ record_allowed ─────────┐
                     ── approve ──▶ queue_approval ──────────┤
                     ── block   ──▶ block_action ────────────┤
                                       (3 blocks in a row    │
                                        quarantine the agent)│
                                                             ▼
                                                       audit_record ──▶ END

Every action ends in audit_record: one row in a hash-chained log, so a deleted or
edited row is detected by verify_chain().

Verdicts:
    allow             score below 50 and policy satisfied: the caller may run the action
    pending_approval  score 50-74: a human must approve it (approve_action / reject_action)
    blocked           unknown / revoked / quarantined agent, tool not granted, permission too low,
                      rate limit, or risk score 75+ (critical)
"""
from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
import uuid
from collections import defaultdict, deque
from typing import Any, Deque, Dict, List, Literal, Optional

from langgraph.graph import END, StateGraph
from typing_extensions import TypedDict

from app.core import risk as risk_score

logger = logging.getLogger(__name__)

PERMISSION_LEVELS = {"read": 1, "write": 2, "admin": 3, "superuser": 4}

# Risk factors per kind of action. permission_level is what the agent must hold.
# Key: (system, operation). An action that is not in the table is scored as worst case.
ACTION_PROFILES: Dict[tuple, Dict[str, int]] = {
    ("salesforce", "read_contact"):      {"permission_level": 1, "data_sensitivity": 3, "tool_type": 2, "action_impact": 1},
    ("salesforce", "update_opportunity"): {"permission_level": 2, "data_sensitivity": 3, "tool_type": 3, "action_impact": 2},
    ("salesforce", "export_all_contacts"): {"permission_level": 3, "data_sensitivity": 4, "tool_type": 3, "action_impact": 3},
    ("github", "read_repo"):             {"permission_level": 1, "data_sensitivity": 2, "tool_type": 2, "action_impact": 1},
    ("github", "open_pull_request"):     {"permission_level": 2, "data_sensitivity": 2, "tool_type": 3, "action_impact": 2},
    ("github", "merge_to_main"):         {"permission_level": 3, "data_sensitivity": 2, "tool_type": 3, "action_impact": 4},
    ("database", "select"):              {"permission_level": 1, "data_sensitivity": 3, "tool_type": 3, "action_impact": 1},
    ("database", "update"):              {"permission_level": 2, "data_sensitivity": 3, "tool_type": 3, "action_impact": 3},
    ("database", "drop_table"):          {"permission_level": 4, "data_sensitivity": 4, "tool_type": 4, "action_impact": 4},
}

MAX_ACTIONS_PER_MINUTE = 30
QUARANTINE_AFTER_BLOCKS = 3

Verdict = Literal["allow", "pending_approval", "blocked"]


class MonitorState(TypedDict, total=False):
    agent_id: str
    system: str
    operation: str
    detail: Dict[str, Any]
    action_id: str
    timestamp: float
    risk: Dict[str, Any]
    required_permission: int
    verdict: Verdict
    reasons: List[str]
    quarantined: bool
    trace: List[str]


# ── State that outlives one graph run ────────────────────────────────────────

class MonitorStore:
    """Agent policies, recent action times, strikes, the approval queue and the audit chain."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.reset()

    def reset(self) -> None:
        with self.lock:
            self.agents: Dict[str, Dict[str, Any]] = {}
            self.recent: Dict[str, Deque[float]] = defaultdict(deque)
            self.strikes: Dict[str, int] = defaultdict(int)
            self.approvals: Dict[str, Dict[str, Any]] = {}
            self.events: List[Dict[str, Any]] = []

    # agents ------------------------------------------------------------------

    def register_agent(self, agent_id: str, owner: str, permissions: List[str],
                       allowed_tools: List[str]) -> Dict[str, Any]:
        bad = [p for p in permissions if p not in PERMISSION_LEVELS]
        if bad:
            raise ValueError(f"unknown permission(s): {', '.join(bad)}")
        for tool in allowed_tools:
            if "." not in tool or tool.startswith("*") or tool.endswith("*"):
                raise ValueError(f"allowed tool '{tool}' must look like 'system.operation'")
        with self.lock:
            self.agents[agent_id] = {"agent_id": agent_id, "owner": owner, "permissions": list(permissions),
                                     "allowed_tools": list(allowed_tools), "status": "active",
                                     "reason": "", "registered_at": time.time()}
            self.strikes[agent_id] = 0
            return dict(self.agents[agent_id])

    def revoke_agent(self, agent_id: str, reason: str, status: str = "revoked") -> bool:
        with self.lock:
            agent = self.agents.get(agent_id)
            if agent is None:
                return False
            agent["status"], agent["reason"] = status, reason
            return True

    # audit chain -------------------------------------------------------------

    def append_event(self, row: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            prev = self.events[-1]["row_hash"] if self.events else ""
            row = {**row, "prev_hash": prev}
            row["row_hash"] = _hash(row)
            self.events.append(row)
            return row

    def verify_chain(self) -> Dict[str, Any]:
        with self.lock:
            prev = ""
            for i, row in enumerate(self.events):
                body = {k: v for k, v in row.items() if k != "row_hash"}
                if row["prev_hash"] != prev or _hash(body) != row["row_hash"]:
                    return {"ok": False, "rows": len(self.events), "broken_at": i}
                prev = row["row_hash"]
            return {"ok": True, "rows": len(self.events)}


def _hash(row: Dict[str, Any]) -> str:
    body = {k: v for k, v in row.items() if k != "row_hash"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, default=str).encode()).hexdigest()


store = MonitorStore()


# ── Nodes ────────────────────────────────────────────────────────────────────

def capture_action(state: MonitorState) -> MonitorState:
    return {"action_id": uuid.uuid4().hex[:12], "timestamp": time.time(), "reasons": [],
            "trace": [f"capture {state['agent_id']} -> {state['system']}.{state['operation']}"]}


def score_risk(state: MonitorState) -> MonitorState:
    profile = ACTION_PROFILES.get((state["system"], state["operation"]))
    assessment = risk_score.assess(profile)          # unknown action = worst case
    reasons = list(state.get("reasons", []))
    if profile is None:
        reasons.append("unrated_action")
    return {"risk": assessment.as_dict(), "required_permission": assessment.factors["permission_level"],
            "reasons": reasons,
            "trace": state["trace"] + [f"score {assessment.score} ({assessment.band})"]}


def check_policy(state: MonitorState) -> MonitorState:
    reasons = list(state["reasons"])
    agent = store.agents.get(state["agent_id"])
    tool = f"{state['system']}.{state['operation']}"
    quarantined = False

    if agent is None:
        reasons.append("unknown_agent")
    elif agent["status"] != "active":
        reasons.append(agent["status"])                       # "revoked" or "quarantined"
    elif tool not in agent["allowed_tools"]:
        reasons.append("tool_not_allowed")
    else:
        level = max((PERMISSION_LEVELS[p] for p in agent["permissions"]), default=0)
        if level < state["required_permission"]:
            reasons.append("insufficient_permission")
        now = state["timestamp"]
        with store.lock:
            window = store.recent[state["agent_id"]]
            while window and now - window[0] > 60:
                window.popleft()
            window.append(now)
            if len(window) > MAX_ACTIONS_PER_MINUTE:
                reasons.append("rate_limit")

    band = state["risk"]["band"]
    if band == risk_score.CRITICAL:
        reasons.append(f"risk_critical:{state['risk']['score']}")

    if reasons:
        verdict: Verdict = "blocked"
    elif band == risk_score.HIGH:
        reasons.append(f"risk_high:{state['risk']['score']}")
        verdict = "pending_approval"
    else:
        verdict = "allow"

    if verdict == "blocked" and agent is not None and agent["status"] == "active":
        with store.lock:
            store.strikes[state["agent_id"]] += 1
            if store.strikes[state["agent_id"]] >= QUARANTINE_AFTER_BLOCKS:
                store.revoke_agent(state["agent_id"],
                                   f"{QUARANTINE_AFTER_BLOCKS} blocked actions in a row", "quarantined")
                quarantined = True
                reasons.append("agent_quarantined")
    elif verdict == "allow" and agent is not None:
        with store.lock:
            store.strikes[state["agent_id"]] = 0
    return {"verdict": verdict, "reasons": reasons, "quarantined": quarantined,
            "trace": state["trace"] + [f"policy -> {verdict}" + (f" [{', '.join(reasons)}]" if reasons else "")]}


def route_verdict(state: MonitorState) -> str:
    return {"allow": "record_allowed", "pending_approval": "queue_approval"}.get(state["verdict"], "block_action")


def record_allowed(state: MonitorState) -> MonitorState:
    return {"trace": state["trace"] + ["allowed: the caller may run the action"]}


def queue_approval(state: MonitorState) -> MonitorState:
    with store.lock:
        store.approvals[state["action_id"]] = {
            "action_id": state["action_id"], "agent_id": state["agent_id"],
            "system": state["system"], "operation": state["operation"], "risk": state["risk"],
            "status": "pending", "requested_at": state["timestamp"], "decided_by": ""}
    return {"trace": state["trace"] + ["held: waiting for a human to approve"]}


def block_action(state: MonitorState) -> MonitorState:
    note = "blocked"
    if state.get("quarantined"):
        note += "; agent quarantined, every later action is refused until an admin reinstates it"
    logger.warning("action %s blocked for %s: %s", state["action_id"], state["agent_id"], state["reasons"])
    return {"trace": state["trace"] + [note]}


def audit_record(state: MonitorState) -> MonitorState:
    row = store.append_event({
        "action_id": state["action_id"], "timestamp": round(state["timestamp"], 6),
        "agent_id": state["agent_id"], "system": state["system"], "operation": state["operation"],
        "verdict": state["verdict"], "reasons": state["reasons"], "risk": state["risk"],
        "detail": state.get("detail") or {}})
    return {"trace": state["trace"] + [f"audit row {row['row_hash'][:10]}"]}


# ── Graph ────────────────────────────────────────────────────────────────────

def build_monitor_graph():
    g = StateGraph(MonitorState)
    for name, fn in [("capture_action", capture_action), ("score_risk", score_risk),
                     ("check_policy", check_policy), ("record_allowed", record_allowed),
                     ("queue_approval", queue_approval), ("block_action", block_action),
                     ("audit_record", audit_record)]:
        g.add_node(name, fn)
    g.set_entry_point("capture_action")
    g.add_edge("capture_action", "score_risk")
    g.add_edge("score_risk", "check_policy")
    g.add_conditional_edges("check_policy", route_verdict,
                            {"record_allowed": "record_allowed", "queue_approval": "queue_approval",
                             "block_action": "block_action"})
    for name in ("record_allowed", "queue_approval", "block_action"):
        g.add_edge(name, "audit_record")
    g.add_edge("audit_record", END)
    return g.compile()


_graph = build_monitor_graph()


def graph_structure() -> Dict[str, Any]:
    """Nodes and edges of the compiled graph, for the Graph Visualizer."""
    drawable = _graph.get_graph()
    return {
        "nodes": [n for n in drawable.nodes],
        "edges": [{"source": e.source, "target": e.target, "conditional": bool(e.conditional)}
                  for e in drawable.edges],
    }


def monitor_action(agent_id: str, system: str, operation: str,
                   detail: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Run one action through the monitor graph and return the verdict with its trace."""
    out = _graph.invoke({"agent_id": agent_id, "system": system, "operation": operation,
                         "detail": detail or {}})
    return {"action_id": out["action_id"], "verdict": out["verdict"], "reasons": out["reasons"],
            "risk": out["risk"], "quarantined": out["quarantined"], "trace": out["trace"]}


def decide_approval(action_id: str, approve: bool, decided_by: str) -> Dict[str, Any]:
    """A human approves or rejects a held action. The decision is audited like any other."""
    with store.lock:
        item = store.approvals.get(action_id)
        if item is None:
            raise KeyError(action_id)
        if item["status"] != "pending":
            raise ValueError(f"action already {item['status']}")
        item["status"] = "approved" if approve else "rejected"
        item["decided_by"] = decided_by
        store.append_event({
            "action_id": action_id, "timestamp": round(time.time(), 6), "agent_id": item["agent_id"],
            "system": item["system"], "operation": item["operation"],
            "verdict": "approved" if approve else "rejected", "reasons": [f"decided_by:{decided_by}"],
            "risk": item["risk"], "detail": {}})
        return dict(item)
