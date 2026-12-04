"""Dependencies for graph nodes."""
from dataclasses import dataclass

@dataclass
class Deps:
    """Injected dependencies."""
    llm: object
    renderer: object
    repo: object
    storage: object
    settings: object
    max_rounds: int = 4
