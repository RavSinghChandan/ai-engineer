"""LLM prompt management."""
from pathlib import Path

def load_prompts(prompt_dir: Path) -> dict[str, str]:
    """Load prompt files."""
    prompts = {}
    for f in prompt_dir.glob("*.md"):
        prompts[f.stem] = f.read_text()
    return prompts
