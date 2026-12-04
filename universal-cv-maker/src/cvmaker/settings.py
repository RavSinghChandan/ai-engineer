"""Application settings from environment."""
import os
from pathlib import Path


class Settings:
    """Config loaded from environment variables."""

    def __init__(self):
        self.deepseek_api_key = os.getenv("DEEPSEEK_API_KEY", "")
        self.deepseek_model = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")
        self.data_dir = Path(os.getenv("CVM_DATA_DIR", "data"))
        self.database_url = os.getenv("CVM_DATABASE_URL", "sqlite:///data/app.db")
        self.checkpoint_db = os.getenv("CVM_CHECKPOINT_DB", "data/checkpoints.db")
        self.ats_target = int(os.getenv("CVM_ATS_TARGET", "98"))
        self.max_rounds = int(os.getenv("CVM_MAX_ROUNDS", "4"))
        self.workers = int(os.getenv("CVM_WORKERS", "2"))
        self.tailor_per_day = int(os.getenv("CVM_TAILOR_PER_DAY", "20"))
        self.build_per_day = int(os.getenv("CVM_BUILD_PER_DAY", "5"))
        self.max_cvs_per_user = int(os.getenv("CVM_MAX_CVS_PER_USER", "20"))
        self.github_token = os.getenv("CVM_GITHUB_TOKEN", "")
        self.tectonic_bin = os.getenv("CVM_TECTONIC_BIN", "/opt/homebrew/bin/tectonic")
        self.pdftotext_bin = os.getenv("CVM_PDFTOTEXT_BIN", "/opt/homebrew/bin/pdftotext")
        self.pdfinfo_bin = os.getenv("CVM_PDFINFO_BIN", "/opt/homebrew/bin/pdfinfo")
        self.tectonic_only_cached = os.getenv("CVM_TECTONIC_ONLY_CACHED", "0") == "1"
        self.env = os.getenv("CVM_ENV", "dev")

        self.data_dir.mkdir(parents=True, exist_ok=True)


def get_settings() -> Settings:
    """Return the global settings object."""
    return Settings()
