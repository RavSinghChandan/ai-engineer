import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MONOREPO = ROOT.parent

# The master CV (structure reference). Never modified by this app.
MASTER_CV = Path(os.environ.get("MASTER_CV", MONOREPO / "cv-tailor" / "backend" / "app" / "base" / "base_cv.tex"))
OUTPUT_DIR = ROOT / "outputs"
MAX_CVS = 3          # only the newest few CVs are kept; older ones are deleted automatically
EXTRA_SKILLS = ROOT / "my_extra_skills.txt"


def _load_env() -> None:
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env()
DEEPSEEK_API_KEY = os.environ.get("DEEPSEEK_API_KEY", "")
DEEPSEEK_URL = os.environ.get("DEEPSEEK_URL", "https://api.deepseek.com/chat/completions")
DEEPSEEK_MODEL = os.environ.get("DEEPSEEK_MODEL", "deepseek-chat")
TECTONIC = os.environ.get("TECTONIC", "/opt/homebrew/bin/tectonic")
