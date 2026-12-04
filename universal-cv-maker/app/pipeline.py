"""One request: job description in, tailored one-page PDF out."""
import json
import re
import shutil
import time
import unicodedata
from datetime import datetime
from pathlib import Path

from app import ats, tailor
from app.build import compile_tex
from app.config import EXTRA_SKILLS, MASTER_CV, MAX_CVS, OUTPUT_DIR
from app.latexmap import to_plain
from app.master import Master

TARGET = 98          # the CV is reworked until this share of the requirements you really have is covered
MAX_ROUNDS = 4


def load_extras() -> list[str]:
    if not EXTRA_SKILLS.exists():
        return []
    return [l.strip() for l in EXTRA_SKILLS.read_text().splitlines()
            if l.strip() and not l.strip().startswith("#")]


def slug(text: str, limit: int = 44) -> str:
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    t = re.sub(r"[^A-Za-z0-9]+", "_", t).strip("_")
    if len(t) > limit:                      # cut at a word boundary, not mid-word
        t = t[:limit].rsplit("_", 1)[0] if "_" in t[:limit] else t[:limit]
    return t.strip("_") or "CV"


def short_title(role: str, words: int = 4) -> str:
    """The designation only, short: no brackets, location, team or level number ("Backend Engineer (Java) - Pay" -> Backend Engineer)."""
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", role)
    t = re.split(r"\s[-\u2013\u2014|@:/]\s|,|\s(?:at|for|in|with)\s", t, maxsplit=1)[0]
    parts = [w for w in t.split() if not re.fullmatch(r"(?i)[ivx]+|\d+|l\d+", w)]
    return " ".join(parts[:words]) or role


def years_of_experience(master: Master) -> str:
    """The total the CV itself states ("4+ years" -> "4Yrs"); empty if the CV does not state one."""
    m = re.search(r"(\d+)\+?\s*years", master.text_of("summary"))
    return f"{m.group(1)}Yrs" if m else ""


def file_stem(company: str, role: str, years: str) -> str:
    """Short download name: C_Kumar_<company>_<position>_<years>, e.g. C_Kumar_SAP_AI_Engineer_4Yrs."""
    return "_".join(p for p in ("C_Kumar", slug(company, 14), slug(short_title(role, 3), 24), years) if p)


def create_cv(company: str, role: str, jd: str, notes: str = "") -> dict:
    """``company`` and ``role`` may be empty: they are then read from the pasted posting."""
    company, role, jd = company.strip(), role.strip(), jd.strip()
    if len(jd) < 80:
        raise ValueError("Paste the whole job description (what you pasted is too short to tailor against).")
    if not company or not role:
        found = tailor.extract_job(jd)
        company, role = company or found["company"], role or found["role"]
    company, role = company or "Company", role or "Role"

    master = Master(MASTER_CV)
    extras = load_extras()
    _, allowed = tailor.vocabulary(master, extras)

    state = {"slots": {}, "oss_order": None, "keywords": [], "notes": "", "dropped_skills": []}
    rejected: dict[str, str] = {}
    feedback, rounds, tex_pages = "", 0, 1
    stem = file_stem(company, role, years_of_experience(master))
    folder = OUTPUT_DIR / f"{datetime.now():%Y-%m-%d_%H%M%S}_{slug(company, 24)}_{slug(role, 24)}"

    while rounds < MAX_ROUNDS:
        rounds += 1
        answer = tailor.chat_json(tailor.build_prompt(master, company, role, jd, notes, extras, allowed,
                                                      feedback, current=state["slots"]))
        got = tailor.apply_answer(master, answer, extras)
        if rounds == 1 or got["keywords"]:
            state["keywords"] = got["keywords"] or state["keywords"]
        state["slots"].update(got["slots"])
        state["oss_order"] = got["oss_order"] or state["oss_order"]
        state["notes"] = got["notes"] or state["notes"]
        state["dropped_skills"] += got["dropped_skills"]
        rejected = got["rejected"]

        tex = master.render(state["slots"], state["oss_order"])
        tex_path, pdf, tex_pages, text = compile_tex(tex, folder, stem)
        result = ats.score(state["keywords"], text)
        if rounds == 1:
            before = ats.score(state["keywords"], master.text_of() + "\n" + "\n".join(master.oss_plain()))

        if result["missing"] and result["holdable_percent"] < TARGET:
            # the model did not place everything: put the rest in by code, then measure again
            if tailor.fill_missing(master, state["slots"], state["keywords"], result["missing"], extras):
                tex = master.render(state["slots"], state["oss_order"])
                tex_path, pdf, tex_pages, text = compile_tex(tex, folder, stem)
                result = ats.score(state["keywords"], text)

        problems = []
        if tex_pages > 1:
            problems.append("The CV is now more than one page. Shorten the longest bullets by about 10% "
                            "(keep every keyword you can) so that it fits on one page.")
        for sid, why in rejected.items():
            problems.append(f"Slot {sid} was rejected: {why}. Return it again, fixed.")
        if result["missing"] and result["holdable_percent"] < TARGET:
            problems.append("These requirements the candidate really has are still missing from the CV text: "
                            f"{result['missing']}. Work them into the summary, skills and the most relevant bullets.")
        if not problems:
            break
        feedback = "\n".join(problems)

    if tex_pages > 1:
        raise RuntimeError("Could not fit the tailored CV on one page; nothing was saved as final. "
                           "Try a shorter job description or fewer notes.")

    changes = []
    for s in master.slots:
        new = state["slots"].get(s.id)
        if new is not None and new.strip() != s.plain.strip():
            changes.append({"id": s.id, "section": s.kind, "where": (to_plain(s.key)[0] + (f" · bullet {s.id.rsplit(':', 1)[1]}" if s.kind in ("exp", "proj") else "")) if s.key else s.kind,
                            "before": s.plain, "after": new.strip()})
    warnings = [f"{sid}: kept your original wording ({why})" for sid, why in rejected.items()]
    warnings += [f"Skill not in your CV, left out: {d}" for d in dict.fromkeys(state["dropped_skills"])]

    if result["holdable_percent"] < TARGET:
        warnings.insert(0, f"Below the {TARGET}% target after {rounds} rounds: these skills you have could not be placed "
                           f"without breaking the one-page limit or the facts: {', '.join(result['missing'])}.")

    meta = {
        "company": company, "role": role, "created": datetime.now().isoformat(timespec="seconds"),
        "pdf": f"{stem}.pdf", "tex": f"{stem}.tex", "folder": folder.name, "pages": tex_pages,
        "ats": result, "ats_before": {"percent": before["percent"], "holdable_percent": before["holdable_percent"]},
        "keywords": state["keywords"], "notes": state["notes"],
        "changes": changes, "warnings": warnings, "rounds": rounds,
        "target": TARGET, "target_met": result["holdable_percent"] >= TARGET,
        "jd": jd, "candidate_notes": notes,
    }
    (folder / "meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    prune()
    return meta


def _cv_folders() -> list:
    """Finished CV folders (the ones with a meta.json), newest first."""
    found = []
    for d in OUTPUT_DIR.glob("*/meta.json"):
        try:
            found.append((json.loads(d.read_text(encoding="utf-8"))["created"], d.parent))
        except (OSError, ValueError, KeyError):
            continue
    return [f for _, f in sorted(found, key=lambda x: (x[0], x[1].name), reverse=True)]


def prune(keep: int = MAX_CVS) -> list[str]:
    """Delete everything but the newest ``keep`` CVs, and leftovers of failed runs. Returns the removed names."""
    removed = []
    for d in _cv_folders()[keep:]:
        shutil.rmtree(d, ignore_errors=True)
        removed.append(d.name)
    for d in OUTPUT_DIR.glob("*"):   # a run that failed half way leaves a folder with no meta.json
        if d.is_dir() and not (d / "meta.json").exists() and time.time() - d.stat().st_mtime > 3600:
            shutil.rmtree(d, ignore_errors=True)
            removed.append(d.name)
    return removed


def delete(folder: str) -> bool:
    """Delete one CV by its folder name. False when there is no such CV."""
    d = OUTPUT_DIR / Path(folder).name
    if d.parent.resolve() != OUTPUT_DIR.resolve() or not (d / "meta.json").is_file():
        return False
    shutil.rmtree(d)
    return True


def history() -> list[dict]:
    out = []
    for d in _cv_folders():
        m = json.loads((d / "meta.json").read_text(encoding="utf-8"))
        out.append({k: m[k] for k in ("company", "role", "created", "folder", "pdf", "tex", "pages")}
                   | {"percent": m["ats"]["percent"], "holdable_percent": m["ats"]["holdable_percent"]})
    return out
