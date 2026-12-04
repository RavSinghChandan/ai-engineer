"""Compile a .tex with Tectonic and read back the page count and text."""
import re
import shutil
import subprocess
from pathlib import Path

from app.config import MASTER_CV, TECTONIC


class CompileError(RuntimeError):
    pass


def compile_tex(tex: str, out_dir: Path, stem: str) -> tuple[Path, Path, int, str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    # assets the master refers to sit next to it
    for asset in MASTER_CV.parent.glob("*.png"):
        shutil.copy(asset, out_dir / asset.name)
    tex_path = out_dir / f"{stem}.tex"
    tex_path.write_text(tex, encoding="utf-8")
    proc = subprocess.run([TECTONIC, "--outdir", str(out_dir), str(tex_path)],
                          capture_output=True, text=True, timeout=240)
    pdf = out_dir / f"{stem}.pdf"
    if proc.returncode != 0 or not pdf.exists():
        raise CompileError((proc.stderr or proc.stdout)[-1500:])
    pages = int(re.search(r"Pages:\s+(\d+)", subprocess.run(
        ["pdfinfo", str(pdf)], capture_output=True, text=True).stdout).group(1))
    text = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True, text=True).stdout
    return tex_path, pdf, pages, re.sub(r"ﬁ", "fi", re.sub(r"ﬂ", "fl", text))
