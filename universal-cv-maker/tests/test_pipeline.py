"""End to end without the network: the model is replaced by a fake that returns canned answers."""
import hashlib
import subprocess

import pytest

from app import pipeline, tailor
from app.config import MASTER_CV
from app.master import Master

JD = ("We need an engineer with Python, FastAPI, Kafka and LangGraph to build agentic systems. " * 3)


@pytest.fixture(autouse=True)
def outputs(tmp_path, monkeypatch):
    monkeypatch.setattr(pipeline, "OUTPUT_DIR", tmp_path)
    return tmp_path


def fake(slots, keywords=None):
    kws = keywords or [{"term": "Python", "importance": 3, "have": True, "aliases": []},
                       {"term": "Kafka", "importance": 3, "have": True, "aliases": []},
                       {"term": "Rust", "importance": 1, "have": False, "aliases": []}]
    return lambda prompt, retries=2: {"keywords": kws, "slots": slots, "oss_order": [4, 3, 2, 1, 0], "notes": "n"}


def text_of(folder, meta):
    return subprocess.run(["pdftotext", str(folder / meta["folder"] / meta["pdf"]), "-"],
                          capture_output=True, text=True).stdout


def test_tailored_cv_is_one_page_keeps_facts_and_never_touches_the_master(monkeypatch, outputs):
    before = hashlib.sha256(MASTER_CV.read_bytes()).hexdigest()
    monkeypatch.setattr(tailor, "chat_json", fake({
        "headline": "Backend Engineer | Python · Kafka",
        "summary": "Backend engineer with **4+ years** of Python & Kafka services (tested_code, {x}).",
    }))
    meta = pipeline.create_cv("Café & Sons #1", "Backend Engineer", JD)
    assert meta["pages"] == 1
    assert meta["pdf"] == pipeline.file_stem(meta["company"], "Backend Engineer", "4Yrs") + ".pdf"
    txt = text_of(outputs, meta)
    for fact in ("Deloitte USI", "Sep 2026", "Infosys", "Nov 2025", "Texala", "Flyboard Ventures", "CGPA: 8.7",
                 "IIT Patna", "Backend Engineer | Python"):
        assert fact in txt, fact
    assert "tested_code, {x}" in txt            # special characters survive as plain text
    assert hashlib.sha256(MASTER_CV.read_bytes()).hexdigest() == before
    # the layout is the master's: only the changed slots differ
    new_tex = (outputs / meta["folder"] / meta["tex"]).read_text()
    master = Master(MASTER_CV)
    assert new_tex.split("\\begin{document}")[0] == master.raw.split("\\begin{document}")[0]
    assert new_tex.count("\n") == master.raw.count("\n")


def test_invented_claims_are_replaced_by_the_master_wording(monkeypatch, outputs):
    master = Master(MASTER_CV)
    monkeypatch.setattr(tailor, "chat_json", fake({
        "exp:Texala:0": "Built Rust services handling 900K+ requests.",        # Rust is not held; 900K+ is new
        "summary": "Engineer with **9+ years** of experience.",
    }))
    meta = pipeline.create_cv("X", "Y", JD)
    assert meta["warnings"] and not meta["changes"]
    assert meta["ats"]["gaps"] == ["Rust"]
    assert master.slot("exp:Texala:0").plain in text_of(outputs, meta).replace("\n", " ")


def test_a_cv_that_cannot_fit_one_page_is_refused(monkeypatch, outputs):
    monkeypatch.setattr(tailor, "_limits", lambda m: {s.id: 5000 for s in m.slots})
    long = "Python and Kafka services for banking customers across many regions and teams. " * 8
    slots = {s.id: long for s in Master(MASTER_CV).slots if s.kind in ("exp", "proj")}
    monkeypatch.setattr(tailor, "chat_json", fake(slots))
    with pytest.raises(RuntimeError, match="one page"):
        pipeline.create_cv("Big Co", "Engineer", JD)


def test_short_description_is_refused():
    with pytest.raises(ValueError):
        pipeline.create_cv("A", "B", "too short")


def test_company_and_role_are_read_from_the_pasted_posting(monkeypatch, outputs):
    monkeypatch.setattr(tailor, "extract_job", lambda text: {"company": "Sarvam AI", "role": "Applied AI Engineer"})
    monkeypatch.setattr(tailor, "chat_json", fake({}))
    meta = pipeline.create_cv("", "", JD)
    assert (meta["company"], meta["role"]) == ("Sarvam AI", "Applied AI Engineer")
    assert meta["pdf"] == pipeline.file_stem(meta["company"], "Applied AI Engineer", "4Yrs") + ".pdf"


def test_unknown_company_falls_back_instead_of_failing(monkeypatch, outputs):
    monkeypatch.setattr(tailor, "extract_job", lambda text: {"company": "", "role": "Data Engineer"})
    monkeypatch.setattr(tailor, "chat_json", fake({}))
    meta = pipeline.create_cv("", "", JD)
    assert meta["pdf"] == pipeline.file_stem(meta["company"], "Data Engineer", "4Yrs") + ".pdf"


def _fake_cv(root, name, created):
    d = root / name
    d.mkdir()
    (d / "x.pdf").write_bytes(b"%PDF")
    (d / "meta.json").write_text(
        '{"company":"C","role":"R","created":"%s","folder":"%s","pdf":"x.pdf","tex":"x.tex","pages":1,'
        '"ats":{"percent":90,"holdable_percent":95}}' % (created, name), encoding="utf-8")


def test_only_the_newest_three_cvs_are_kept(outputs):
    for i in range(5):
        _fake_cv(outputs, f"cv{i}", f"2026-11-29T10:0{i}:00")
    removed = pipeline.prune()
    assert sorted(removed) == ["cv0", "cv1"]
    assert [h["folder"] for h in pipeline.history()] == ["cv4", "cv3", "cv2"]
    assert not (outputs / "cv0").exists()


def test_prune_leaves_a_run_that_is_still_in_progress(outputs):
    (outputs / "running").mkdir()          # no meta.json yet, but brand new
    assert pipeline.prune() == []
    assert (outputs / "running").exists()


def test_delete_removes_one_cv_and_refuses_anything_else(outputs):
    _fake_cv(outputs, "a", "2026-11-29T10:00:00")
    _fake_cv(outputs, "b", "2026-11-29T10:01:00")
    assert pipeline.delete("a") is True
    assert not (outputs / "a").exists() and (outputs / "b").exists()
    assert pipeline.delete("a") is False            # already gone
    assert pipeline.delete("../a") is False         # path tricks stay inside the outputs folder
    assert pipeline.delete("nope") is False


def test_creating_a_fourth_cv_deletes_the_oldest(monkeypatch, outputs):
    monkeypatch.setattr(tailor, "chat_json", fake({"headline": "Backend Engineer | Python · Kafka"}))
    for i in range(3):
        _fake_cv(outputs, f"old{i}", f"2026-01-0{i + 1}T10:00:00")
    meta = pipeline.create_cv("Acme", "Backend Engineer", JD)
    names = [h["folder"] for h in pipeline.history()]
    assert len(names) == 3 and names[0] == meta["folder"]
    assert "old0" not in names


@pytest.mark.parametrize("role,want", [
    ("Backend Engineer (Java)", "Backend Engineer"),
    ("Senior Software Engineer II \u2013 GenAI Platform", "Senior Software Engineer"),
    ("Software Engineer, AI & Data Platforms", "Software Engineer"),
    ("Applied AI Engineer - Bengaluru | Hybrid", "Applied AI Engineer"),
    ("Machine Learning Engineer III", "Machine Learning Engineer"),
    ("Staff Forward Deployed Software Engineer Platform Security Team", "Staff Forward Deployed Software"),
])
def test_file_name_uses_only_the_short_designation(role, want):
    assert pipeline.short_title(role) == want


def test_years_come_from_the_cv_and_the_name_stays_short():
    assert pipeline.years_of_experience(Master(MASTER_CV)) == "4Yrs"
    assert len(pipeline.slug(pipeline.short_title("Senior Principal Distributed Systems Reliability Engineer"), 32)) <= 32


def test_download_name_is_name_company_position_years():
    assert pipeline.file_stem("SAP", "AI Engineer", "4Yrs") == "C_Kumar_SAP_AI_Engineer_4Yrs"
    assert pipeline.file_stem("HCLTech", "Senior Software Engineer II - Pay", "4Yrs") == "C_Kumar_HCLTech_Senior_Software_Engineer_4Yrs"
