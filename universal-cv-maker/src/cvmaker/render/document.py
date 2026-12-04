"""Rendered document."""
from dataclasses import dataclass

@dataclass
class Rendered:
    """Result of rendering a profile."""
    text: str
    pages: int
    tex_key: str = ""
    pdf_key: str = ""
    errors: list[str] = None
    
    def __post_init__(self):
        if self.errors is None:
            self.errors = []
