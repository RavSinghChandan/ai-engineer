from app import ats, tailor
from app.config import MASTER_CV
from app.master import Master

M = Master(MASTER_CV)
TEXT = M.text_of() + "\n" + "\n".join(M.oss_plain())


def check(slot_id, new, hold_false=()):
    s = M.slot(slot_id)
    return tailor.check_slot(M, s, new, list(hold_false), set(), TEXT)


def test_matcher_handles_phrases_hyphens_and_plurals():
    t = "spring boot, multi-agent systems, ci/cd, c++, node.js, javascript"
    assert ats.present("Spring Boot", t) and ats.present("multi agent system", t)
    assert ats.present("CI/CD", t) and ats.present("C++", t) and ats.present("Node.js", t)
    assert not ats.present("java", t) and not ats.present("go", t)


def test_score_separates_gaps_from_missing():
    kws = [{"term": "Kafka", "have": True, "importance": 3},
           {"term": "Terraform", "have": False, "importance": 2},
           {"term": "Redis", "have": True, "importance": 1}]
    r = ats.score(kws, "kafka services")
    assert r["found"] == ["Kafka"] and r["missing"] == ["Redis"] and r["gaps"] == ["Terraform"]
    assert r["holdable_percent"] == 75 and r["percent"] == 50


def test_invented_numbers_are_rejected():
    assert check("exp:Nexsys --- Accelya:0", "Built Java microservices handling 900K+ transactions a day.")
    assert check("exp:Nexsys --- Accelya:0", "Built Java microservices handling 500K+ transactions a day.") is None


def test_experience_total_cannot_change():
    assert check("summary", "Engineer with **6+ years** building systems.")
    assert check("summary", "Engineer building systems.") == "dropped 4+ years"


def test_headline_cannot_gain_seniority_or_exceed_length():
    assert "seniority" in check("headline", "Senior AI Engineer | RAG")
    assert check("headline", "Applied AI Engineer | RAG · Agents") is None


def test_unsupported_keywords_are_rejected():
    why = check("exp:Texala:0", "Built Terraform modules and REST APIs.", hold_false=["Terraform"])
    assert why and "Terraform" in why


def test_skill_rows_keep_only_known_items():
    vocab, _ = tailor.vocabulary(M, ["Node.js"])
    row, dropped = tailor.clean_skill_row("Python, Node.js, Terraform, Kafka, Go", vocab)
    assert row == "Python, Node.js, Kafka" and dropped == ["Terraform", "Go"]


def test_the_models_own_have_flag_cannot_lower_the_target_base():
    from app import tailor
    from app.config import MASTER_CV
    from app.master import Master
    m = Master(MASTER_CV)
    out = tailor.apply_answer(m, {"keywords": [
        {"term": "Kafka", "importance": 3, "have": False, "aliases": []},     # in the CV, model says no
        {"term": "Rust", "importance": 3, "have": True, "aliases": []}]}, [])  # not in the CV, model says yes
    have = {k["term"]: k["have"] for k in out["keywords"]}
    assert have == {"Kafka": True, "Rust": False}


def test_fill_missing_places_a_real_skill_without_overflowing_the_row():
    from app import tailor
    from app.config import MASTER_CV
    from app.master import Master
    m = Master(MASTER_CV)
    kws = [{"term": "Model Context Protocol (MCP)", "importance": 3, "have": True, "aliases": ["MCP"]},
           {"term": "LangGraph", "importance": 3, "have": True, "aliases": []}]
    slots = {}
    placed = tailor.fill_missing(m, slots, kws, ["Model Context Protocol (MCP)"], ["Model Context Protocol (MCP)"])
    assert placed == ["Model Context Protocol (MCP)"]
    (sid, text), = slots.items()
    assert "Model Context Protocol (MCP)" in text and len(text) <= tailor._limits(m)[sid]
    assert "LangGraph" in text            # a skill the job asks for is never the one dropped for room


def test_fill_missing_never_writes_a_skill_the_candidate_does_not_have():
    from app import tailor
    from app.config import MASTER_CV
    from app.master import Master
    m = Master(MASTER_CV)
    slots = {}
    assert tailor.fill_missing(m, slots, [{"term": "Golang", "importance": 3, "have": False, "aliases": []}],
                               ["Golang"], []) == []
    assert slots == {}
