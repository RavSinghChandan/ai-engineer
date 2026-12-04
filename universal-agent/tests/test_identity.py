"""
Tests for the Agent Identity Registry (core/identity.py) and its risk-scored authorization.
No API keys needed. Run: pytest tests/test_identity.py -v
"""
import json
import time

import pytest

from core.identity import (ALLOW, DENY, REQUIRE_APPROVAL, AgentIdentityRegistry, current_session,
                           guard_tools)
from core.tools import calculator, get_current_datetime

HIGH_RISK = {"permission_level": 3, "data_sensitivity": 3, "tool_type": 3, "action_impact": 3}
CRITICAL = {"permission_level": 4, "data_sensitivity": 4, "tool_type": 4, "action_impact": 4}


@pytest.fixture
def reg(tmp_path):
    return AgentIdentityRegistry(tmp_path / "ids.json", tmp_path / "audit.jsonl")


def _register(reg, **kw):
    args = dict(agent_id="bot", owner="chandan", permissions=["read"],
                allowed_tools=["calculator"], ttl_days=1)
    args.update(kw)
    return reg.register(**args)


# ── 1. identity and authentication ───────────────────────────────────────────

def test_register_returns_token_once_and_stores_only_its_hash(reg, tmp_path):
    identity, token = _register(reg)
    assert token.startswith("ua_") and len(token) > 30
    stored = (tmp_path / "ids.json").read_text()
    assert token not in stored and identity.token_hash in stored
    assert "token_hash" not in identity.public()


def test_authenticate_accepts_only_the_right_token(reg):
    _, token = _register(reg)
    assert reg.authenticate("bot", token)
    assert not reg.authenticate("bot", token + "x")
    assert not reg.authenticate("bot", "")
    assert not reg.authenticate("ghost", token)


def test_registration_validates_input(reg):
    with pytest.raises(ValueError, match="required"):
        _register(reg, owner="")
    with pytest.raises(ValueError, match="unknown permission"):
        _register(reg, permissions=["root"])
    with pytest.raises(ValueError, match="wildcards"):
        _register(reg, allowed_tools=["*"])
    _register(reg)
    with pytest.raises(ValueError, match="already registered"):
        _register(reg)


def test_a_revoke_made_by_another_instance_stops_the_agent_at_once(reg, tmp_path):
    """The admin API and the running agent are different registry objects (or processes)."""
    _register(reg)
    admin = AgentIdentityRegistry(tmp_path / "ids.json", tmp_path / "audit.jsonl")
    assert reg.authorize("bot", "calculator").allowed
    admin.revoke("bot", "incident")
    assert reg.authorize("bot", "calculator").reasons == ("revoked",)


def test_an_approval_granted_by_another_instance_is_seen(reg, tmp_path):
    _register(reg, permissions=["admin"], allowed_tools=["t"], tool_risk={"t": HIGH_RISK})
    admin = AgentIdentityRegistry(tmp_path / "ids.json", tmp_path / "audit.jsonl")
    assert reg.authorize("bot", "t").outcome == REQUIRE_APPROVAL
    admin.grant_approval("bot", "t", approver="chandan")
    assert reg.authorize("bot", "t").allowed
    assert reg.verify_audit()["ok"]


def test_identities_survive_a_restart(reg, tmp_path):
    _, token = _register(reg)
    again = AgentIdentityRegistry(tmp_path / "ids.json", tmp_path / "audit.jsonl")
    assert again.authenticate("bot", token)


# ── 2 + 3. least privilege, per-action authorization ─────────────────────────

def test_listed_low_risk_tool_is_allowed(reg):
    _register(reg)
    d = reg.authorize("bot", "calculator", "s1")
    assert d.outcome == ALLOW and d.allowed
    assert d.risk["band"] == "low" and d.risk["score"] == 0


def test_unknown_agent_and_unlisted_tool_are_denied(reg):
    _register(reg)
    assert reg.authorize("ghost", "calculator").reasons == ("unknown_agent",)
    d = reg.authorize("bot", "get_current_datetime")
    assert d.outcome == DENY and d.reasons == ("tool_not_allowed",)


def test_permission_level_is_enforced_per_tool(reg):
    _register(reg, allowed_tools=["deploy"], tool_risk={
        "deploy": {"permission_level": 3, "data_sensitivity": 1, "tool_type": 1, "action_impact": 1}})
    assert reg.authorize("bot", "deploy").reasons == ("insufficient_permission",)
    reg.revoke("bot", "test")
    _register(reg, permissions=["read", "admin"], allowed_tools=["deploy"], tool_risk={
        "deploy": {"permission_level": 3, "data_sensitivity": 1, "tool_type": 1, "action_impact": 1}})
    assert reg.authorize("bot", "deploy").allowed


def test_unrated_tool_is_treated_as_worst_case_and_blocked(reg):
    _register(reg, permissions=["superuser"], allowed_tools=["mystery_tool"])
    d = reg.authorize("bot", "mystery_tool")
    assert d.outcome == DENY and d.reasons == ("risk_critical:100",)


def test_expired_identity_stops_working(reg):
    _register(reg, ttl_days=-1)
    assert reg.authorize("bot", "calculator").reasons == ("expired",)
    assert not reg.authenticate("bot", "anything")


def test_identity_without_expiry_never_expires(reg):
    _register(reg, ttl_days=None)
    assert reg.get("bot").expires_at is None and reg.authorize("bot", "calculator").allowed


# ── 5. human approval for high-impact operations ─────────────────────────────

def test_high_risk_action_waits_for_a_human(reg):
    _register(reg, permissions=["admin"], allowed_tools=["export_customers"],
              tool_risk={"export_customers": HIGH_RISK})
    d = reg.authorize("bot", "export_customers", "s1")
    assert d.outcome == REQUIRE_APPROVAL
    assert d.reasons[0] == "human_approval_required" and d.reasons[1].startswith("risk_high:")
    reg.grant_approval("bot", "export_customers", approver="chandan")
    assert reg.authorize("bot", "export_customers", "s1").allowed


def test_approval_expires(reg):
    _register(reg, permissions=["admin"], allowed_tools=["t"], tool_risk={"t": HIGH_RISK})
    reg.grant_approval("bot", "t", approver="a", ttl_seconds=1)
    assert reg.authorize("bot", "t").allowed
    time.sleep(1.1)
    assert reg.authorize("bot", "t").outcome == REQUIRE_APPROVAL


def test_approval_needs_an_approver(reg):
    _register(reg)
    with pytest.raises(ValueError):
        reg.grant_approval("bot", "calculator", approver="")


def test_critical_risk_is_denied_even_with_approval(reg):
    _register(reg, permissions=["superuser"], allowed_tools=["wipe"], tool_risk={"wipe": CRITICAL})
    reg.grant_approval("bot", "wipe", approver="chandan")
    d = reg.authorize("bot", "wipe")
    assert d.outcome == DENY and d.reasons == ("risk_critical:100",)


# ── 6. revocation and incident response ──────────────────────────────────────

def test_revoke_stops_the_agent_and_clears_its_approvals(reg):
    _, token = _register(reg, permissions=["admin"], allowed_tools=["t"], tool_risk={"t": HIGH_RISK})
    reg.grant_approval("bot", "t", approver="a")
    assert reg.revoke("bot", "key leaked", by="soc")
    assert reg.authorize("bot", "t").reasons == ("revoked",)
    assert not reg.authenticate("bot", token)
    assert not reg.has_approval("bot", "t")
    assert reg.get("bot").revoked_reason == "key leaked" and reg.list()[0]["status"] == "revoked"
    assert not reg.revoke("ghost", "x")


def test_revoke_owner_stops_every_agent_of_that_owner(reg):
    _register(reg, agent_id="a1", owner="team-x")
    _register(reg, agent_id="a2", owner="team-x")
    _register(reg, agent_id="a3", owner="team-y")
    assert sorted(reg.revoke_owner("team-x", "incident 42")) == ["a1", "a2"]
    assert reg.authorize("a1", "calculator").reasons == ("revoked",)
    assert reg.authorize("a3", "calculator").allowed
    assert reg.revoke_owner("team-x", "again") == []


def test_incident_report_summarises_what_the_agent_did(reg):
    _register(reg, permissions=["admin"], allowed_tools=["calculator", "t"], tool_risk={"t": HIGH_RISK})
    reg.authorize("bot", "calculator")
    reg.authorize("bot", "t")
    reg.authorize("bot", "get_current_datetime")
    rep = reg.incident_report("bot")
    assert rep["decisions"] == 3
    assert rep["by_outcome"] == {"allow": 1, "require_approval": 1, "deny": 1}
    assert rep["riskiest"][0]["tool"] == "t" and rep["audit_chain"]["ok"]
    assert reg.incident_report("ghost")["status"] == "unknown"


# ── 4. audit trail ───────────────────────────────────────────────────────────

def test_every_decision_is_audited_and_the_chain_verifies(reg):
    _register(reg)
    reg.authorize("bot", "calculator", "s1")
    reg.authorize("bot", "nope", "s1")
    events = [(r["event"], r["outcome"]) for r in reg.read_audit()]
    assert events == [("register", "ok"), ("authorize", "allow"), ("authorize", "deny")]
    assert reg.verify_audit() == {"ok": True, "rows": 3}


def test_editing_the_audit_log_is_detected(reg, tmp_path):
    _register(reg)
    reg.authorize("bot", "calculator")
    reg.authorize("bot", "nope")
    path = tmp_path / "audit.jsonl"
    rows = [json.loads(l) for l in path.read_text().splitlines()]
    rows[2]["outcome"] = "allow"      # an attacker turns a denial into an allow
    path.write_text("\n".join(json.dumps(r, sort_keys=True) for r in rows) + "\n")
    assert reg.verify_audit() == {"ok": False, "rows": 3, "broken_at": 2}


def test_deleting_an_audit_row_is_detected(reg, tmp_path):
    _register(reg)
    reg.authorize("bot", "calculator")
    reg.authorize("bot", "calculator")
    path = tmp_path / "audit.jsonl"
    lines = path.read_text().splitlines()
    path.write_text("\n".join([lines[0], lines[2]]) + "\n")
    assert reg.verify_audit()["ok"] is False


def test_unwritable_audit_log_fails_closed(reg, monkeypatch):
    _register(reg)

    def boom(*a, **k):
        raise OSError("disk full")
    monkeypatch.setattr(reg, "_audit", boom)
    d = reg.authorize("bot", "calculator")
    assert d.outcome == DENY and d.reasons == ("audit_log_unavailable",)


# ── Enforcement on real tools ────────────────────────────────────────────────

def test_guarded_tools_run_only_when_authorized(reg):
    _register(reg, allowed_tools=["calculator"])
    calc, clock = guard_tools([calculator, get_current_datetime], reg, "bot")
    assert calc.name == "calculator" and calc.description == calculator.description
    assert calc.invoke({"expression": "6*7"}) == "42"
    blocked = clock.invoke({"timezone_name": "UTC"})
    assert blocked.startswith("BLOCKED") and "tool_not_allowed" in blocked
    assert reg.incident_report("bot")["by_outcome"] == {"allow": 1, "deny": 1}


def test_guarded_tool_stops_the_moment_the_agent_is_revoked(reg):
    _register(reg)
    (calc,) = guard_tools([calculator], reg, "bot")
    assert calc.invoke({"expression": "1+1"}) == "2"
    reg.revoke("bot", "incident")
    assert "revoked" in calc.invoke({"expression": "1+1"})


def test_guarded_tool_records_the_chat_session(reg):
    _register(reg)
    (calc,) = guard_tools([calculator], reg, "bot")
    current_session.set("sess-42")
    calc.invoke({"expression": "1+1"})
    assert reg.read_audit()[-1]["detail"]["session_id"] == "sess-42"


def test_high_risk_tool_message_tells_the_model_it_is_waiting_for_approval(reg):
    _register(reg, permissions=["admin"], allowed_tools=["calculator"], tool_risk={"calculator": HIGH_RISK})
    (calc,) = guard_tools([calculator], reg, "bot")
    out = calc.invoke({"expression": "1+1"})
    assert "needs human approval" in out
    reg.grant_approval("bot", "calculator", approver="chandan")
    assert calc.invoke({"expression": "1+1"}) == "2"


def test_identity_gate_is_off_by_default_and_needs_an_agent_id():
    from unittest.mock import MagicMock, patch
    from core.agent import UniversalAgent
    from core.config_loader import AgentConfig, IdentityConfig
    assert AgentConfig().identity.enabled is False
    with patch("core.agent.build_llm", return_value=MagicMock()):
        with pytest.raises(ValueError, match="agent_id"):
            UniversalAgent(AgentConfig(identity=IdentityConfig(enabled=True)))


def test_agent_with_identity_gate_wraps_its_tools(tmp_path, monkeypatch):
    """The real UniversalAgent: tools come out guarded and obey the registry."""
    from unittest.mock import MagicMock, patch
    from core.agent import UniversalAgent
    from core.config_loader import AgentConfig, IdentityConfig
    monkeypatch.setenv("UA_IDENTITY_DIR", str(tmp_path))
    registry = AgentIdentityRegistry()
    registry.register("jyoti", "chandan", ["read"], ["calculator"], ttl_days=1)
    llm = MagicMock()
    llm.bind_tools.return_value = llm
    with patch("core.agent.build_llm", return_value=llm):
        agent = UniversalAgent(AgentConfig(identity=IdentityConfig(enabled=True, agent_id="jyoti")))
    by_name = {t.name: t for t in agent._tools}
    assert by_name["calculator"].invoke({"expression": "2+2"}) == "4"
    assert by_name["get_current_datetime"].invoke({"timezone_name": "UTC"}).startswith("BLOCKED")
    registry.revoke("jyoti", "test")
    assert "revoked" in by_name["calculator"].invoke({"expression": "2+2"})


# ── Admin HTTP API ───────────────────────────────────────────────────────────

@pytest.fixture
def api(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from adapters.fastapi_adapter import _add_identity_routes
    monkeypatch.setenv("UA_IDENTITY_DIR", str(tmp_path))
    monkeypatch.setenv("UA_ADMIN_KEY", "admin-secret")
    app = FastAPI()
    _add_identity_routes(app)
    return TestClient(app), {"X-Admin-Key": "admin-secret"}


def test_admin_api_is_disabled_without_an_admin_key(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from adapters.fastapi_adapter import _add_identity_routes
    monkeypatch.setenv("UA_IDENTITY_DIR", str(tmp_path))
    monkeypatch.delenv("UA_ADMIN_KEY", raising=False)
    app = FastAPI()
    _add_identity_routes(app)
    assert TestClient(app).get("/identities", headers={"X-Admin-Key": "x"}).status_code == 503


def test_admin_api_rejects_a_missing_or_wrong_key(api):
    client, _ = api
    assert client.get("/identities").status_code == 401
    assert client.get("/identities", headers={"X-Admin-Key": "nope"}).status_code == 401
    assert client.post("/identities/bot/revoke", json={"reason": "x"}).status_code == 401


def test_admin_api_full_lifecycle(api):
    client, h = api
    body = {"agent_id": "bot", "owner": "chandan", "permissions": ["read"],
            "allowed_tools": ["calculator"], "ttl_days": 30}
    r = client.post("/identities", json=body, headers=h)
    assert r.status_code == 200 and r.json()["token"].startswith("ua_")
    assert "token_hash" not in r.text
    assert client.post("/identities", json=body, headers=h).status_code == 400          # duplicate
    assert client.post("/identities", json={**body, "agent_id": "x", "allowed_tools": ["*"]},
                       headers=h).status_code == 400                                     # wildcard

    assert [i["agent_id"] for i in client.get("/identities", headers=h).json()] == ["bot"]
    assert client.post("/identities/ghost/approve", json={"tool": "t", "approver": "a"},
                       headers=h).status_code == 404
    ok = client.post("/identities/bot/approve", json={"tool": "calculator", "approver": "chandan"}, headers=h)
    assert ok.status_code == 200

    assert client.post("/identities/bot/revoke", json={"reason": "leak"}, headers=h).json()["status"] == "revoked"
    assert client.post("/identities/ghost/revoke", json={"reason": "x"}, headers=h).status_code == 404
    assert client.get("/identities", headers=h).json()[0]["status"] == "revoked"

    report = client.get("/identities/bot/incident", headers=h).json()
    assert report["status"] == "revoked" and report["audit_chain"]["ok"]
    audit = client.get("/identities/audit", headers=h).json()
    assert [r["event"] for r in audit] == ["register", "approval", "revoke"]
    assert client.get("/identities/audit/verify", headers=h).json() == {"ok": True, "rows": 3}


def test_admin_api_revoke_owner(api):
    client, h = api
    for aid in ("a1", "a2"):
        client.post("/identities", json={"agent_id": aid, "owner": "team-x", "permissions": ["read"],
                                         "allowed_tools": ["calculator"]}, headers=h)
    r = client.post("/identities/revoke-owner", json={"owner": "team-x", "reason": "incident"}, headers=h)
    assert sorted(r.json()["revoked"]) == ["a1", "a2"]
