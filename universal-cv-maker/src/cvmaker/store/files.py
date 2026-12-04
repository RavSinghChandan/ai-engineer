"""File storage with tenant isolation."""
from pathlib import Path

class Storage:
    """Store files with tenant isolation."""
    
    def __init__(self, base_dir: Path):
        self.base_dir = base_dir
        self.base_dir.mkdir(parents=True, exist_ok=True)
    
    def _safe_path(self, tenant_id: str, user_id: str, filename: str) -> Path:
        """Ensure path stays within tenant directory."""
        path = self.base_dir / tenant_id / user_id / filename
        # Prevent directory traversal
        if not str(path).startswith(str(self.base_dir / tenant_id / user_id)):
            raise ValueError("Invalid path")
        path.parent.mkdir(parents=True, exist_ok=True)
        return path
    
    def save(self, tenant_id: str, user_id: str, filename: str, data: bytes) -> str:
        """Save file and return key."""
        path = self._safe_path(tenant_id, user_id, filename)
        path.write_bytes(data)
        return str(path.relative_to(self.base_dir))
    
    def load(self, tenant_id: str, user_id: str, filename: str) -> bytes:
        """Load file."""
        path = self._safe_path(tenant_id, user_id, filename)
        return path.read_bytes() if path.exists() else b""
