"""Test API endpoints."""
import pytest
from fastapi.testclient import TestClient

def test_auth_signup(client):
    """POST /api/auth/signup creates user."""
    resp = client.post("/api/auth/signup", json={
        "email": "test@example.com",
        "password": "securepass123",
        "full_name": "Test User",
        "consent": True,
    })
    assert resp.status_code == 201
    assert "user_id" in resp.json()

def test_profile_get(client):
    """GET /api/profile returns profile."""
    resp = client.get("/api/profile")
    assert resp.status_code == 200

def test_cv_post(client):
    """POST /api/cv starts tailoring run."""
    resp = client.post("/api/cv", json={"jd": "Senior Python Engineer"})
    assert resp.status_code == 202
    assert "run_id" in resp.json()

def test_runs_get(client):
    """GET /api/runs/{id} returns run status."""
    # First create a run
    run_resp = client.post("/api/cv", json={"jd": "test"})
    run_id = run_resp.json()["run_id"]
    
    # Get run status
    resp = client.get(f"/api/runs/{run_id}")
    assert resp.status_code == 200
    assert "status" in resp.json()

def test_sources_list(client):
    """GET /api/sources lists user sources."""
    resp = client.get("/api/sources")
    assert resp.status_code == 200
    assert isinstance(resp.json(), list)
