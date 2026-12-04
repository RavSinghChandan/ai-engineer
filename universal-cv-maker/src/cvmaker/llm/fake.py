"""Fake LLM for testing."""
from .base import Usage

class ScriptedLLM:
    """Replay recorded LLM responses."""
    
    def __init__(self, answers: dict[str, list[dict]]):
        self.answers = answers
        self.calls: list[str] = []
        self.usage: list[Usage] = []
    
    def complete_json(self, prompt: str, system: str, user: str, schema: type) -> dict:
        """Return scripted answer."""
        self.calls.append(prompt)
        if prompt not in self.answers or not self.answers[prompt]:
            raise AssertionError(f"Unexpected prompt: {prompt}")
        response = self.answers[prompt].pop(0)
        self.usage.append(Usage(prompt, 100, 50))
        return response
