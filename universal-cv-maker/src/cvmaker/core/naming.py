"""File naming and slug utilities."""
import re
import unicodedata

def to_ascii(s: str) -> str:
    """Convert accented chars to ASCII."""
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")

def file_stem(short_name: str, company: str, position: str, years: int) -> str:
    """Generate filename stem: C_Kumar_SAP_AI_Engineer_4Yrs."""
    parts = [
        to_ascii(short_name).replace(" ", "_"),
        to_ascii(company).replace(" ", "_"),
        to_ascii(position).replace(" ", "_"),
        f"{years}Yrs",
    ]
    stem = "_".join(p for p in parts if p)
    # Ensure starts with letter
    if stem and not stem[0].isalpha():
        stem = "CV_" + stem
    return stem
