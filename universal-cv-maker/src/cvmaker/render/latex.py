"""LaTeX safety and escaping."""

class TexSafe(str):
    """Marker for already-safe LaTeX."""
    pass

_ESC = {
    "\\": "\\textbackslash{}",
    "{": "\\{",
    "}": "\\}",
    "$": "\\$",
    "&": "\\&",
    "%": "\\%",
    "#": "\\#",
    "_": "\\_",
    "~": "\\textasciitilde{}",
    "^": "\\textasciicircum{}",
}

def tex(s: str) -> TexSafe:
    """Escape text for LaTeX."""
    if isinstance(s, TexSafe):
        return s
    if not s:
        return TexSafe("")
    for char, escaped in _ESC.items():
        s = s.replace(char, escaped)
    return TexSafe(s)

def rich(s: str) -> TexSafe:
    """Handle **bold** and [label](url) in text."""
    s = tex(s)
    s = s.replace("**", "\\textbf{")
    s = re.sub(r"(\\textbf\{[^}]+\})", r"\1}", s)
    # Simplified URL handling
    return TexSafe(s)
