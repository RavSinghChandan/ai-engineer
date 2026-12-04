"""Test fixtures."""
import pytest
from pathlib import Path
from cvmaker.settings import Settings

@pytest.fixture
def settings():
    """Test settings."""
    s = Settings()
    s.data_dir = Path("/tmp/cvmaker_test")
    s.database_url = "sqlite:///:memory:"
    s.checkpoint_db = ":memory:"
    return s

@pytest.fixture
def scripted_llm():
    """Fake LLM for tests."""
    from cvmaker.llm.fake import ScriptedLLM
    return ScriptedLLM({})

@pytest.fixture
def client(settings):
    """FastAPI test client."""
    from fastapi.testclient import TestClient
    from cvmaker.api.app import create_app
    return TestClient(create_app())

@pytest.fixture
def two_tenants():
    """Two test tenants with users."""
    return {
        "A": {"tenant_id": "t1", "user_id": "u1"},
        "B": {"tenant_id": "t2", "user_id": "u2"},
    }
