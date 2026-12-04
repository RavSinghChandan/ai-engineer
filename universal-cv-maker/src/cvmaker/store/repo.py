"""Repository for data access."""

class Repository:
    """Data access layer."""
    
    def __init__(self, session, tenant_ctx):
        self.session = session
        self.tenant_ctx = tenant_ctx
    
    def get_user(self, user_id: str):
        """Get user by ID, check tenant."""
        pass
    
    def create_user(self, email: str, password_hash: str, name: str):
        """Create user in tenant."""
        pass
    
    def get_sources(self, user_id: str):
        """List user's sources."""
        pass
    
    def save_source(self, source_id: str, kind: str, data: dict):
        """Save source."""
        pass
    
    def get_facts(self, user_id: str):
        """List user's facts."""
        pass
    
    def save_facts(self, facts: list):
        """Save facts."""
        pass
    
    def get_master_profile(self, user_id: str):
        """Get active master profile."""
        pass
    
    def save_master_profile(self, user_id: str, data: dict):
        """Save master profile as new version."""
        pass
    
    def get_tailored_cv(self, cv_id: str):
        """Get tailored CV."""
        pass
    
    def save_run(self, run_id: str, status: str, current_node: str = ""):
        """Save or update run."""
        pass
    
    def get_run(self, run_id: str):
        """Get run status."""
        pass
