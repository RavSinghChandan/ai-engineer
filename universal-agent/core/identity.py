"""
Agent Identity Registry — who is this agent, who owns it, and what may it do?

Every agent that is allowed to call tools has one identity record:

    agent_id       stable name ("jyoti", "billing-bot")
    owner          the human or team accountable for it
    permissions    "read" < "write" < "admin" < "superuser"
    allowed_tools  the tools it may call, by name (no wildcard: list them)
    expires_at     epoch seconds; after this the identity stops working
    token_hash     sha256 of its secret token (the token itself is shown once, at registration)

Six questions are answered for every tool call (an enterprise-agent security checklist):

    1. identity       authenticate(): is this agent who it says it is?
    2. least privilege allowed_tools + permissions: only what it was granted
    3. per action     authorize(): every single call is checked, not just the login
    4. monitoring     every decision goes to a hash-chained audit log (verify_audit())
    5. human approval an action scored "high" by core/risk.py waits for grant_approval()
    6. revocation     revoke() / revoke_owner() stop an agent at once; incident_report() shows what it did

authorize() order, first failure wins:

    unknown_agent → revoked → expired → tool_not_allowed → insufficient_permission
    → risk "critical" (deny) → risk "high" (require_approval until a human approves)

A decision is written to the audit log before it is returned. If the log can't be
written the call is refused (fail closed).

Everything is opt-in: the identity gate is off unless `identity.enabled: true` in
the agent config, so existing integrations keep working.
"""
from __future__ import annotations

import contextvars
import fcntl
import hashlib
import hmac
import json
import logging
import os
import secrets
import threading
import time
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Mapping, Optional, Sequence

from . import risk as risk_score

logger = logging.getLogger(__name__)

PERMISSION_LEVELS = {"read": 1, "write": 2, "admin": 3, "superuser": 4}

ALLOW, DENY, REQUIRE_APPROVAL = "allow", "deny", "require_approval"

# Default risk factors per tool name: permission_level needed, data_sensitivity,
# tool_type, action_impact (each 1-4, see core/risk.py). A tool that is not here
# and not in the identity's own `tool_risk` is scored as worst case, so a new
# tool is blocked until someone rates it.
DEFAULT_TOOL_RISK: Dict[str, Dict[str, int]] = {
    "calculator":              {"permission_level": 1, "data_sensitivity": 1, "tool_type": 1, "action_impact": 1},
    "get_current_datetime":    {"permission_level": 1, "data_sensitivity": 1, "tool_type": 1, "action_impact": 1},
    "duckduckgo_search":       {"permission_level": 1, "data_sensitivity": 1, "tool_type": 2, "action_impact": 1},
    "tavily_search_results_json": {"permission_level": 1, "data_sensitivity": 1, "tool_type": 2, "action_impact": 1},
    # sends birth details (personal data) to the AstroIntel backend and gets a reading back
    "run_astrointel_reading":  {"permission_level": 1, "data_sensitivity": 3, "tool_type": 2, "action_impact": 2},
}

APPROVAL_TTL_SECONDS = 900


@dataclass
class AgentIdentity:
    agent_id: str
    owner: str
    permissions: List[str]
    allowed_tools: List[str]
    expires_at: Optional[float]
    token_hash: str
    created_at: float = field(default_factory=time.time)
    revoked: bool = False
    revoked_reason: str = ""
    revoked_at: Optional[float] = None
    tool_risk: Dict[str, Dict[str, int]] = field(default_factory=dict)
    approvals: Dict[str, float] = field(default_factory=dict)   # tool -> approval expiry (epoch seconds)

    @property
    def permission_level(self) -> int:
        return max((PERMISSION_LEVELS.get(p, 0) for p in self.permissions), default=0)

    def is_expired(self, now: Optional[float] = None) -> bool:
        return self.expires_at is not None and (time.time() if now is None else now) >= self.expires_at

    def public(self) -> Dict[str, Any]:
        """The record without its token hash — safe to return from an API."""
        d = asdict(self)
        d.pop("token_hash", None)
        d["expired"] = self.is_expired()
        d["status"] = "revoked" if self.revoked else ("expired" if d["expired"] else "active")
        return d


@dataclass(frozen=True)
class AuthzDecision:
    outcome: str
    agent_id: str
    tool_name: str
    reasons: Sequence[str] = ()
    risk: Optional[Mapping[str, Any]] = None
    session_id: str = ""
    decision_id: str = ""

    @property
    def allowed(self) -> bool:
        return self.outcome == ALLOW


class IdentityError(PermissionError):
    pass


# The chat session a tool call belongs to; set by UniversalAgent.chat().
current_session: contextvars.ContextVar[str] = contextvars.ContextVar("ua_session", default="")


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class AgentIdentityRegistry:
    """File-backed identities plus a hash-chained audit log."""

    def __init__(self, identities_path: Optional[Path] = None, audit_path: Optional[Path] = None) -> None:
        base = Path(os.environ.get("UA_IDENTITY_DIR", Path(__file__).parent.parent / "config"))
        self._identities_path = Path(identities_path) if identities_path else base / "agent_identities.json"
        self._audit_path = Path(audit_path) if audit_path else base / "agent_audit.jsonl"
        self._lock = threading.RLock()
        self._mtime = 0.0
        self._identities: Dict[str, AgentIdentity] = {}
        self._refresh()

    # ── Storage ──────────────────────────────────────────────────────────────

    def _refresh(self) -> None:
        """Re-read the identities file when another registry instance or process changed it.
        A revoke made through the admin API must stop an agent that runs in another process."""
        try:
            mtime = self._identities_path.stat().st_mtime
        except FileNotFoundError:
            return
        if mtime == self._mtime:
            return
        with self._lock:
            with open(self._identities_path) as f:
                raw = json.load(f)
            self._identities = {r["agent_id"]: AgentIdentity(**r) for r in raw}
            self._mtime = self._identities_path.stat().st_mtime

    def _save(self) -> None:
        self._identities_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._identities_path.with_suffix(".tmp")
        with open(tmp, "w") as f:
            json.dump([asdict(i) for i in self._identities.values()], f, indent=2)
        os.replace(tmp, self._identities_path)
        self._mtime = self._identities_path.stat().st_mtime

    # ── 1. Identity ──────────────────────────────────────────────────────────

    def register(self, agent_id: str, owner: str, permissions: Sequence[str],
                 allowed_tools: Sequence[str], ttl_days: Optional[float] = 90,
                 tool_risk: Optional[Mapping[str, Mapping[str, int]]] = None,
                 registered_by: str = "system") -> tuple:
        """Create an identity. Returns (identity, token). The token is not stored: keep it."""
        self._refresh()
        if not agent_id or not owner:
            raise ValueError("agent_id and owner are required")
        unknown = [p for p in permissions if p not in PERMISSION_LEVELS]
        if unknown:
            raise ValueError(f"unknown permission(s): {', '.join(unknown)}")
        if "*" in allowed_tools:
            raise ValueError("allowed_tools must name each tool; wildcards are not accepted")
        with self._lock:
            existing = self._identities.get(agent_id)
            if existing and not existing.revoked and not existing.is_expired():
                raise ValueError(f"agent '{agent_id}' is already registered")
            token = "ua_" + secrets.token_urlsafe(32)
            identity = AgentIdentity(
                agent_id=agent_id, owner=owner, permissions=list(permissions),
                allowed_tools=list(allowed_tools),
                expires_at=None if ttl_days is None else time.time() + ttl_days * 86400,
                token_hash=_hash_token(token),
                tool_risk={k: dict(v) for k, v in (tool_risk or {}).items()},
            )
            self._identities[agent_id] = identity
            self._save()
            self._audit("register", agent_id, "", "ok", {"owner": owner, "by": registered_by,
                                                         "permissions": list(permissions),
                                                         "allowed_tools": list(allowed_tools)})
        return identity, token

    def get(self, agent_id: str) -> Optional[AgentIdentity]:
        self._refresh()
        return self._identities.get(agent_id)

    def list(self) -> List[Dict[str, Any]]:
        self._refresh()
        return [i.public() for i in self._identities.values()]

    def authenticate(self, agent_id: str, token: str) -> bool:
        """True only for a known, active identity presenting its own token."""
        self._refresh()
        identity = self._identities.get(agent_id)
        ok = bool(identity and token and not identity.revoked and not identity.is_expired()
                  and hmac.compare_digest(_hash_token(token), identity.token_hash))
        self._audit("authenticate", agent_id, "", "ok" if ok else "failed", {})
        return ok

    # ── 2 + 3 + 5. Per-action authorization ──────────────────────────────────

    def authorize(self, agent_id: str, tool_name: str, session_id: str = "") -> AuthzDecision:
        self._refresh()
        identity = self._identities.get(agent_id)
        reasons: List[str] = []
        assessment: Optional[risk_score.RiskAssessment] = None
        outcome = ALLOW

        if identity is None:
            reasons.append("unknown_agent")
        elif identity.revoked:
            reasons.append("revoked")
        elif identity.is_expired():
            reasons.append("expired")
        elif tool_name not in identity.allowed_tools:
            reasons.append("tool_not_allowed")
        else:
            factors = identity.tool_risk.get(tool_name) or DEFAULT_TOOL_RISK.get(tool_name)
            assessment = risk_score.assess(factors)
            if identity.permission_level < assessment.factors["permission_level"]:
                reasons.append("insufficient_permission")
            elif assessment.blocked:
                reasons.append(f"risk_critical:{assessment.score}")
            elif assessment.needs_approval and not self.has_approval(agent_id, tool_name):
                reasons.append("human_approval_required")
                reasons.append(f"risk_high:{assessment.score}")
                outcome = REQUIRE_APPROVAL
        if reasons and outcome == ALLOW:
            outcome = DENY

        decision = AuthzDecision(outcome, agent_id, tool_name, tuple(reasons),
                                 assessment.as_dict() if assessment else None, session_id,
                                 uuid.uuid4().hex)
        try:
            self._audit("authorize", agent_id, tool_name, outcome,
                        {"reasons": list(reasons), "risk": decision.risk,
                         "session_id": session_id, "decision_id": decision.decision_id})
        except Exception as exc:  # noqa: BLE001 — fail closed
            logger.error("authorization of %s/%s not recorded, refusing: %s", agent_id, tool_name, exc)
            decision = AuthzDecision(DENY, agent_id, tool_name, ("audit_log_unavailable",),
                                     decision.risk, session_id, decision.decision_id)
        return decision

    def grant_approval(self, agent_id: str, tool_name: str, approver: str,
                       ttl_seconds: int = APPROVAL_TTL_SECONDS) -> None:
        """A human lets this agent use this tool for ttl_seconds. Recorded in the audit log."""
        if not approver:
            raise ValueError("an approval needs an approver")
        with self._lock:
            self._refresh()
            identity = self._identities.get(agent_id)
            if identity is None:
                raise ValueError(f"no identity '{agent_id}'")
            identity.approvals[tool_name] = time.time() + ttl_seconds
            self._save()
        self._audit("approval", agent_id, tool_name, "granted", {"approver": approver, "ttl": ttl_seconds})

    def has_approval(self, agent_id: str, tool_name: str) -> bool:
        self._refresh()
        identity = self._identities.get(agent_id)
        return bool(identity and identity.approvals.get(tool_name, 0) > time.time())

    # ── 6. Revocation and incident response ──────────────────────────────────

    def revoke(self, agent_id: str, reason: str, by: str = "system") -> bool:
        with self._lock:
            self._refresh()
            identity = self._identities.get(agent_id)
            if identity is None:
                return False
            identity.revoked, identity.revoked_reason, identity.revoked_at = True, reason, time.time()
            identity.approvals = {}
            self._save()
        self._audit("revoke", agent_id, "", "revoked", {"reason": reason, "by": by})
        return True

    def revoke_owner(self, owner: str, reason: str, by: str = "system") -> List[str]:
        """Incident response: stop every agent that one owner is accountable for."""
        self._refresh()
        ids = [i.agent_id for i in self._identities.values() if i.owner == owner and not i.revoked]
        for agent_id in ids:
            self.revoke(agent_id, reason, by)
        return ids

    def incident_report(self, agent_id: str) -> Dict[str, Any]:
        """What did this agent do? Counts per outcome, per tool, and the riskiest actions."""
        events = [e for e in self.read_audit() if e["agent_id"] == agent_id and e["event"] == "authorize"]
        by_outcome: Dict[str, int] = {}
        by_tool: Dict[str, int] = {}
        for e in events:
            by_outcome[e["outcome"]] = by_outcome.get(e["outcome"], 0) + 1
            by_tool[e["tool_name"]] = by_tool.get(e["tool_name"], 0) + 1
        riskiest = sorted((e for e in events if e["detail"].get("risk")),
                          key=lambda e: e["detail"]["risk"]["score"], reverse=True)[:5]
        self._refresh()
        identity = self._identities.get(agent_id)
        return {
            "agent_id": agent_id,
            "status": identity.public()["status"] if identity else "unknown",
            "owner": identity.owner if identity else None,
            "decisions": len(events),
            "by_outcome": by_outcome,
            "by_tool": by_tool,
            "riskiest": [{"tool": e["tool_name"], "outcome": e["outcome"],
                          "risk": e["detail"]["risk"]["score"], "at": e["timestamp"]} for e in riskiest],
            "audit_chain": self.verify_audit(),
        }

    # ── 4. Audit trail (hash chained, append only) ───────────────────────────

    def _audit(self, event: str, agent_id: str, tool_name: str, outcome: str,
               detail: Mapping[str, Any]) -> None:
        """Append one row. The file is locked while the previous hash is read and the new row
        written, so two processes sharing the log cannot fork the chain."""
        with self._lock:
            self._audit_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self._audit_path, "a+b") as f:
                fcntl.flock(f, fcntl.LOCK_EX)
                try:
                    f.seek(0)
                    lines = f.read().splitlines()
                    prev = json.loads(lines[-1])["row_hash"] if lines else ""
                    row = {"timestamp": round(time.time(), 6), "event": event, "agent_id": agent_id,
                           "tool_name": tool_name, "outcome": outcome, "detail": dict(detail),
                           "prev_hash": prev}
                    row["row_hash"] = _row_hash(row)
                    f.write((json.dumps(row, sort_keys=True) + "\n").encode())
                    f.flush()
                    os.fsync(f.fileno())
                finally:
                    fcntl.flock(f, fcntl.LOCK_UN)

    def read_audit(self, limit: Optional[int] = None) -> List[Dict[str, Any]]:
        if not self._audit_path.exists():
            return []
        with open(self._audit_path) as f:
            rows = [json.loads(line) for line in f if line.strip()]
        return rows[-limit:] if limit else rows

    def verify_audit(self) -> Dict[str, Any]:
        """Recompute the hash chain. {"ok": True, "rows": n} or {"ok": False, "broken_at": row_index}."""
        prev = ""
        rows = self.read_audit()
        for i, row in enumerate(rows):
            body = {k: v for k, v in row.items() if k != "row_hash"}
            if row.get("prev_hash") != prev or _row_hash(body) != row.get("row_hash"):
                return {"ok": False, "rows": len(rows), "broken_at": i}
            prev = row["row_hash"]
        return {"ok": True, "rows": len(rows)}


def _row_hash(row: Mapping[str, Any]) -> str:
    body = {k: v for k, v in row.items() if k != "row_hash"}
    return hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()


# ── Enforcement: wrap the agent's tools so every call is authorized ───────────

def guard_tools(tools: Sequence[Any], registry: AgentIdentityRegistry, agent_id: str,
                session_getter: Callable[[], str] = lambda: current_session.get()) -> List[Any]:
    """
    Return the same tools, but each call first asks registry.authorize().
    A refused call is not run; the model gets a short explanation instead, so it
    can tell the user rather than retry.
    """
    from langchain_core.tools import StructuredTool

    guarded = []
    for t in tools:
        def _run(_tool=t, **kwargs):
            decision = registry.authorize(agent_id, _tool.name, session_getter())
            if not decision.allowed:
                why = ", ".join(decision.reasons)
                logger.warning("tool %s blocked for %s: %s", _tool.name, agent_id, why)
                if decision.outcome == REQUIRE_APPROVAL:
                    return (f"BLOCKED: '{_tool.name}' needs human approval before it can run ({why}). "
                            "Tell the user it is waiting for approval.")
                return f"BLOCKED: this agent is not allowed to use '{_tool.name}' ({why})."
            return _tool.invoke(kwargs)

        guarded.append(StructuredTool(name=t.name, description=t.description,
                                      args_schema=t.args_schema, func=_run))
    return guarded
