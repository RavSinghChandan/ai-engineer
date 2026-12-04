"""Test health endpoint."""

def test_healthz(client):
    """GET /healthz returns ok."""
    resp = client.get("/healthz")
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}
