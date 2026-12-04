"""Base LLM protocol."""
from dataclasses import dataclass
from typing import Protocol

@dataclass
class Usage:
    """Token usage."""
    prompt: str
    input_tokens: int
    output_tokens: int

class LLMError(Exception):
    """LLM error."""
    pass

class LLM(Protocol):
    """LLM interface."""
    def complete_json(self, prompt: str, system: str, user: str, schema: type) -> dict:
        """Call LLM with JSON output."""
        ...
