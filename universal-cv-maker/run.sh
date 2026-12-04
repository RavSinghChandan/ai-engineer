#!/usr/bin/env bash
# Starts the Universal CV Maker on http://localhost:8765
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi
[ -f .env ] || { echo "Create .env with DEEPSEEK_API_KEY=... (see .env.example)"; exit 1; }
command -v /opt/homebrew/bin/tectonic >/dev/null || { echo "Install the LaTeX compiler first: brew install tectonic"; exit 1; }
echo "Open http://localhost:8765"
exec .venv/bin/uvicorn app.main:app --port 8765
