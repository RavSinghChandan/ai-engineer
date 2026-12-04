"""LaTeX compilation to PDF."""
import subprocess
import tempfile
from pathlib import Path

def compile_latex(tex_content: str, output_path: Path, tectonic_bin: str = "tectonic") -> bool:
    """Compile LaTeX to PDF using tectonic."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tex_file = Path(tmpdir) / "main.tex"
        tex_file.write_text(tex_content)
        try:
            subprocess.run(
                [tectonic_bin, "--untrusted", "--outdir", tmpdir, str(tex_file)],
                timeout=60,
                capture_output=True,
                check=True,
            )
            pdf_file = Path(tmpdir) / "main.pdf"
            if pdf_file.exists():
                output_path.write_bytes(pdf_file.read_bytes())
                return True
        except Exception:
            pass
    return False

def extract_text(pdf_path: Path, pdftotext_bin: str = "pdftotext") -> str:
    """Extract text from PDF."""
    try:
        result = subprocess.run(
            [pdftotext_bin, str(pdf_path), "-"],
            timeout=10,
            capture_output=True,
            text=True,
            check=True,
        )
        return result.stdout
    except Exception:
        return ""

def get_page_count(pdf_path: Path, pdfinfo_bin: str = "pdfinfo") -> int:
    """Get page count of PDF."""
    try:
        result = subprocess.run(
            [pdfinfo_bin, str(pdf_path)],
            timeout=10,
            capture_output=True,
            text=True,
            check=True,
        )
        for line in result.stdout.split("\n"):
            if line.startswith("Pages:"):
                return int(line.split(":")[1].strip())
    except Exception:
        pass
    return 0
