"""Tests — Runtime Action Monitor graph and its routes. No LLM, no network."""

import pytest
from fastapi.testclient import TestClient

from app.graphs import action_monitor as am
from app.main import app

client = TestClient(app)

ALL_TOOLS = ["salesforce.read_contact", "salesforce.update_opportunity", "salesforce.export_all_contacts",
             "github.read_repo", "github.open_pull_request", "github.merge_to_main",
             "database.select", "database.update", "database.drop_table"]


@pytest.fixture(autouse=True)
def clean_store():
    am.store.reset()
    yield
    am.store.reset()


def _agent(agent_id="bot", permissions=("read", "write"), tools=None, owner="chandan"):
    return am.store.register_agent(agent_id, owner, list(permissions), tools or ALL_TOOLS)


# ── Graph structure ──────────────────────────────────────────────────────────

def test_graph_has_the_monitoring_nodes_and_three_way_branch():
    g = am.graph_structure()
    assert {"capture_action", "score_risk", "check_policy", "record_allowed", "queue_approval",
            "block_action", "audit_record"} <= set(g["nodes"])
    branches = {e["target"] for e in g["edges"] if e["source"] == "check_policy" and e["conditional"]}
    assert branches == {"record_allowed", "queue_approval", "block_action"}
    # every path ends in the audit record
    for n in ("record_allowed", "queue_approval", "block_action"):
        assert {"source": n, "target": "audit_record", "conditional": False} in g["edges"]


# ── Verdicts ─────────────────────────────────────────────────────────────────

def test_low_risk_read_is_allowed_with_a_trace():
    _agent()
    r = am.monitor_action("bot", "github", "read_repo")
    assert r["verdict"] == "allow" and r["reasons"] == [] and r["risk"]["band"] == "low"
    assert r["trace"][0].startswith("capture bot -> github.read_repo")
    assert any(t.startswith("policy -> allow") for t in r["trace"]) and r["trace"][-1].startswith("audit row")


def test_medium_risk_write_is_allowed():
    _agent()
    r = am.monitor_action("bot", "github", "open_pull_request")
    assert r["verdict"] == "allow" and r["risk"]["band"] == "medium"


def test_high_risk_action_is_held_for_a_human():
    _agent(permissions=("read", "write", "admin"))
    r = am.monitor_action("bot", "github", "merge_to_main")
    assert r["verdict"] == "pending_approval" and r["reasons"] == [f"risk_high:{r['risk']['score']}"]
    assert r["risk"]["score"] == 67
    assert [a["action_id"] for a in am.store.approvals.values()] == [r["action_id"]]


def test_critical_action_is_blocked_even_for_a_superuser():
    _agent(permissions=("superuser",))
    r = am.monitor_action("bot", "database", "drop_table")
    assert r["verdict"] == "blocked" and "risk_critical:100" in r["reasons"]


def test_bulk_export_of_restricted_data_is_critical_and_blocked():
    _agent(permissions=("admin",))
    r = am.monitor_action("bot", "salesforce", "export_all_contacts")
    assert r["verdict"] == "blocked" and r["risk"]["score"] == 77 and r["risk"]["band"] == "critical"


def test_unrated_action_is_scored_as_worst_case_and_blocked():
    _agent(tools=["github.delete_org"], permissions=("superuser",))
    r = am.monitor_action("bot", "github", "delete_org")
    assert r["verdict"] == "blocked" and "unrated_action" in r["reasons"] and r["risk"]["score"] == 100


def test_unknown_agent_tool_not_granted_and_low_permission_are_blocked():
    _agent(tools=["github.read_repo"])
    assert am.monitor_action("ghost", "github", "read_repo")["reasons"] == ["unknown_agent"]
    assert am.monitor_action("bot", "database", "select")["reasons"] == ["tool_not_allowed"]
    _agent("reader", permissions=("read",), tools=["github.open_pull_request"])
    assert am.monitor_action("reader", "github", "open_pull_request")["reasons"] == ["insufficient_permission"]


def test_rate_limit_blocks_a_runaway_agent(monkeypatch):
    monkeypatch.setattr(am, "MAX_ACTIONS_PER_MINUTE", 5)
    _agent()
    verdicts = [am.monitor_action("bot", "github", "read_repo")["verdict"] for _ in range(7)]
    assert verdicts[:5] == ["allow"] * 5 and verdicts[5:] == ["blocked", "blocked"]


# ── Approval flow ────────────────────────────────────────────────────────────

def test_human_approval_is_recorded_and_cannot_be_decided_twice():
    _agent(permissions=("admin",))
    r = am.monitor_action("bot", "github", "merge_to_main")
    done = am.decide_approval(r["action_id"], True, "chandan")
    assert done["status"] == "approved" and done["decided_by"] == "chandan"
    assert am.store.events[-1]["verdict"] == "approved"
    with pytest.raises(ValueError, match="already approved"):
        am.decide_approval(r["action_id"], False, "chandan")
    with pytest.raises(KeyError):
        am.decide_approval("nope", True, "chandan")


# ── Revocation and quarantine ────────────────────────────────────────────────

def test_three_blocks_in_a_row_quarantine_the_agent():
    _agent(tools=["github.read_repo"])
    results = [am.monitor_action("bot", "database", "select") for _ in range(3)]
    assert [r["quarantined"] for r in results] == [False, False, True]
    assert "agent_quarantined" in results[2]["reasons"]
    after = am.monitor_action("bot", "github", "read_repo")        # a perfectly good action
    assert after["verdict"] == "blocked" and after["reasons"] == ["quarantined"]


def test_a_good_action_resets_the_strike_count():
    _agent(tools=["github.read_repo"])
    am.monitor_action("bot", "database", "select")
    am.monitor_action("bot", "database", "select")
    assert am.monitor_action("bot", "github", "read_repo")["verdict"] == "allow"
    am.monitor_action("bot", "database", "select")
    assert am.store.agents["bot"]["status"] == "active"


def test_revoked_agent_is_refused():
    _agent()
    assert am.store.revoke_agent("bot", "key leaked")
    r = am.monitor_action("bot", "github", "read_repo")
    assert r["verdict"] == "blocked" and r["reasons"] == ["revoked"]
    assert not am.store.revoke_agent("ghost", "x")


# ── Audit chain ──────────────────────────────────────────────────────────────

def test_every_action_is_audited_and_tampering_is_detected():
    _agent(tools=["github.read_repo"])
    am.monitor_action("bot", "github", "read_repo")
    am.monitor_action("bot", "database", "select")
    assert [e["verdict"] for e in am.store.events] == ["allow", "blocked"]
    assert am.store.verify_chain() == {"ok": True, "rows": 2}
    am.store.events[1]["verdict"] = "allow"             # an attacker rewrites a denial
    assert am.store.verify_chain() == {"ok": False, "rows": 2, "broken_at": 1}


def test_registration_validation():
    with pytest.raises(ValueError, match="unknown permission"):
        am.store.register_agent("x", "o", ["root"], ["github.read_repo"])
    with pytest.raises(ValueError, match="system.operation"):
        am.store.register_agent("x", "o", ["read"], ["github.*"])


# ── HTTP routes + RBAC ───────────────────────────────────────────────────────

def _auth(user):
    r = client.post("/api/v1/auth/token", data={"username": user, "password": f"{user}123"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_routes_require_a_token_and_the_right_role():
    body = {"agent_id": "bot", "system": "github", "operation": "read_repo"}
    assert client.post("/api/v1/monitor/actions", json=body).status_code == 401
    assert client.post("/api/v1/monitor/actions", json=body, headers=_auth("customer")).status_code == 403
    reg = {"agent_id": "bot", "owner": "o", "permissions": ["read"], "allowed_tools": ["github.read_repo"]}
    assert client.post("/api/v1/monitor/agents", json=reg, headers=_auth("officer")).status_code == 403
    assert client.post("/api/v1/monitor/agents", json=reg, headers=_auth("admin")).status_code == 200


def test_end_to_end_over_http():
    admin, officer = _auth("admin"), _auth("officer")
    reg = {"agent_id": "bot", "owner": "chandan", "permissions": ["read", "write", "admin"],
           "allowed_tools": ["github.read_repo", "github.merge_to_main"]}
    assert client.post("/api/v1/monitor/agents", json=reg, headers=admin).status_code == 200
    assert client.post("/api/v1/monitor/agents", json={**reg, "permissions": ["root"]}, headers=admin).status_code == 400

    ok = client.post("/api/v1/monitor/actions", headers=officer,
                     json={"agent_id": "bot", "system": "github", "operation": "read_repo"}).json()
    assert ok["verdict"] == "allow"
    held = client.post("/api/v1/monitor/actions", headers=officer,
                       json={"agent_id": "bot", "system": "github", "operation": "merge_to_main"}).json()
    assert held["verdict"] == "pending_approval"

    pending = client.get("/api/v1/monitor/approvals", headers=officer).json()
    assert [p["action_id"] for p in pending] == [held["action_id"]]
    assert client.post(f"/api/v1/monitor/approvals/{held['action_id']}/decide", json={"approve": True},
                       headers=officer).status_code == 403
    done = client.post(f"/api/v1/monitor/approvals/{held['action_id']}/decide", json={"approve": True},
                       headers=admin)
    assert done.status_code == 200 and done.json()["decided_by"] == "admin"
    assert client.post(f"/api/v1/monitor/approvals/{held['action_id']}/decide", json={"approve": True},
                       headers=admin).status_code == 409
    assert client.post("/api/v1/monitor/approvals/nope/decide", json={"approve": True},
                       headers=admin).status_code == 404

    events = client.get("/api/v1/monitor/events", headers=officer).json()
    assert [e["verdict"] for e in events] == ["approved", "pending_approval", "allow"]
    assert client.get("/api/v1/monitor/verify", headers=officer).json() == {"ok": True, "rows": 3}
    assert "check_policy" in client.get("/api/v1/monitor/graph", headers=officer).json()["nodes"]

    assert client.post("/api/v1/monitor/agents/bot/revoke", json={"reason": "incident"}, headers=admin).status_code == 200
    assert client.post("/api/v1/monitor/agents/ghost/revoke", json={"reason": "x"}, headers=admin).status_code == 404
    after = client.post("/api/v1/monitor/actions", headers=officer,
                        json={"agent_id": "bot", "system": "github", "operation": "read_repo"}).json()
    assert after["reasons"] == ["revoked"]


def test_reinstate_lifts_a_quarantine_but_not_a_revocation():
    admin, officer = _auth("admin"), _auth("officer")
    _agent(tools=["github.read_repo"])
    for _ in range(3):
        am.monitor_action("bot", "database", "select")
    assert am.store.agents["bot"]["status"] == "quarantined"
    assert client.post("/api/v1/monitor/agents/bot/reinstate", headers=admin).json()["status"] == "active"
    assert am.monitor_action("bot", "github", "read_repo")["verdict"] == "allow"
    am.store.revoke_agent("bot", "leak")
    assert client.post("/api/v1/monitor/agents/bot/reinstate", headers=admin).status_code == 409
    assert client.post("/api/v1/monitor/agents/ghost/reinstate", headers=admin).status_code == 404
