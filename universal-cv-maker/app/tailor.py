"""Asks the model for new wording of the editable slots, then checks every answer.

The model edits words only. Code then rejects anything that would make the CV untrue
(new numbers, new seniority, new technologies it has no basis for, a changed experience
total) and puts the master's own text back for that slot.
"""
import json
import re
import time

import httpx

from app import ats
from app.config import DEEPSEEK_API_KEY, DEEPSEEK_MODEL, DEEPSEEK_URL
from app.master import Master

SYSTEM = """You tailor one existing CV to one job so it passes ATS keyword screening and reads well to a recruiter.
You change WORDS ONLY, inside the slots you are given. You never add content that is not already true of the candidate.

Hard rules:
1. TRUTH. Use only facts in the slots, the read-only context, and the candidate's extra-skills list. Never invent employers, titles, dates, metrics, tools, or outcomes. Never change a number (percentages, counts, 4+ years, 500K+, and so on). Never write a different total of experience than 4+ years.
2. MIRROR THE JOB. Use the job description's exact terms (spelled the way the job spells them) wherever the candidate truly did that work or the extra-skills list says so; every requirement the candidate really has (CV or extra skills) must appear in the CV text in the job's words. Reframe real work in the job's language; lead with what matters most to this job.
3. HEADLINE. Name the target role in the job's own words plus 2-3 specialties from the job. Never add seniority words (Senior, Lead, Principal, Staff, Manager, Director, Architect) and never name an employer.
4. SKILLS rows: reorder so the job's skills come first, and you may rewrite the row, but every item must already appear in the allowed-skills list you are given. Keep each row on one line.
5. LAYOUT. Every slot has max_chars; stay at or under it. Return every slot id you were given, with the same count of bullets. Keep **bold** markers where the original has them (use ** around the words, nothing else). Keep any placeholder like ⟦0⟧ exactly where it is. No new line breaks, no markdown, no emoji, no bullets inside a slot.
6. ATS HYGIENE. Plain words, standard terms, spell out an acronym once if the job does ("Retrieval-Augmented Generation (RAG)"). No tables, no symbols other than the ones already in the slot.
7. WORK, DO NOT COPY. Rewrite the summary, the skills rows and every bullet that can honestly be put in the job's language. Leave a slot as it is only when it already reads in the job's terms. A slot you return unchanged is a missed chance.
8. oss_order: a permutation of the Open Source bullet numbers, most relevant to this job first. Do not rewrite those bullets.

Return ONE JSON object and nothing else:
{
 "keywords": [ {"term": str, "importance": 1|2|3, "have": bool, "aliases": [str]} ],   // 14-24 requirements from the job: tools, languages, frameworks, concepts, domain phrases. have=true only if the candidate's CV text or extra skills show it. aliases = 2-4 other spellings, and ALWAYS the wording the candidate's CV already uses for the same thing (for example "Agentic AI" or "multi-agent" for "agentic workflows"). When the job gives alternatives ("e.g. Hadoop, Kafka, Spark", "or", "such as"), make ONE keyword and put the alternatives in aliases; never list each alternative as its own keyword. Do not list years of experience, degrees or soft skills as keywords.
 "slots": { "<slot id>": "<new text>" },
 "oss_order": [int],
 "notes": "<two sentences: what you emphasised for this job and what the job asks for that the candidate does not have>"
}"""


def _limits(master: Master) -> dict:
    out = {}
    for s in master.slots:
        cap = len(s.plain)
        if s.kind == "headline":
            cap += 24
        elif s.kind == "summary":
            cap = int(cap * 1.04)
        elif s.kind == "skill":
            cap = int(cap * 1.12)
        else:
            cap = int(cap * 1.10)
        out[s.id] = cap
    return out


def build_prompt(master: Master, company: str, role: str, jd: str, notes: str,
                 extras: list[str], allowed_skills: list[str], feedback: str = "",
                 current: dict | None = None) -> str:
    current = current or {}
    slots = {s.id: {"text": current.get(s.id, s.plain), "max_chars": _limits(master)[s.id]}
             for s in master.slots}
    payload = {
        "target": {"company": company, "role": role, "notes_from_candidate": notes},
        "read_only_context": {"employers": master.context,
                              "open_source_bullets": dict(enumerate(master.oss_plain()))},
        "extra_skills_candidate_really_has": extras,
        "allowed_skill_items": allowed_skills,
        "slots": slots,
    }
    msg = (f"JOB DESCRIPTION:\n{jd.strip()[:8000]}\n\nCV DATA:\n"
           f"{json.dumps(payload, ensure_ascii=False, indent=1)}")
    if feedback:
        msg += f"\n\nFIX THESE FROM YOUR LAST ANSWER, KEEP EVERYTHING ELSE:\n{feedback}"
    return msg


EXTRACT_SYSTEM = """You read a pasted job posting (it may include page chrome such as menus, 'Apply now', cookie text).
Return ONE JSON object: {"company": str, "role": str}.
company = the hiring company's name as the posting writes it ("" if the posting truly never names it).
role = the job title as the posting writes it, without the location, level codes like "(L5)" or requisition numbers.
Never guess from outside the text."""


def extract_job(text: str) -> dict:
    """Find the company and the role in a pasted posting."""
    head = text.strip()[:6000]
    out = chat_json(head, system=EXTRACT_SYSTEM)
    clean = lambda v: re.sub(r"\s+", " ", str(v or "")).strip()[:80]
    return {"company": clean(out.get("company")), "role": clean(out.get("role"))}


def chat_json(prompt: str, retries: int = 2, system: str | None = None) -> dict:
    if not DEEPSEEK_API_KEY:
        raise RuntimeError("DEEPSEEK_API_KEY is not set. Put it in universal-cv-maker/.env")
    last = None
    for attempt in range(retries + 1):
        try:
            r = httpx.post(
                DEEPSEEK_URL,
                headers={"Authorization": f"Bearer {DEEPSEEK_API_KEY}"},
                json={"model": DEEPSEEK_MODEL, "temperature": 0.2,
                      "response_format": {"type": "json_object"},
                      "messages": [{"role": "system", "content": system or SYSTEM},
                                   {"role": "user", "content": prompt}]},
                timeout=180,
            )
            r.raise_for_status()
            return json.loads(r.json()["choices"][0]["message"]["content"])
        except (httpx.HTTPError, json.JSONDecodeError, KeyError) as e:
            last = e
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"The model did not answer: {last}")


# ---------------------------------------------------------------- guards
_NUM = re.compile(r"\d[\d,.]*\+?[%KkMm]?")
_YEARS = re.compile(r"(\d+)\s*\+?\s*years?", re.I)
_SENIOR = re.compile(r"\b(senior|sr\.?|lead|principal|staff|manager|director|architect|head of|vp)\b", re.I)
_PLACEHOLDER = re.compile(r"⟦\d+⟧")


def _nums(text: str) -> set[str]:
    return {n.rstrip(".,") for n in _NUM.findall(text)}


def check_slot(master: Master, slot, new: str, hold_false: list[str], vocab: set[str],
               master_text: str) -> str | None:
    """Return a reason to reject ``new`` for ``slot``, or None if it is fine."""
    if not isinstance(new, str) or not new.strip():
        return "empty"
    new = new.strip()
    if "\n" in new:
        return "line break"
    if len(new) > _limits(master)[slot.id] + 6:
        return f"too long ({len(new)} > {_limits(master)[slot.id]})"
    if len(_PLACEHOLDER.findall(new)) != len(_PLACEHOLDER.findall(slot.plain)):
        return "placeholder lost"
    if not _nums(new) <= _nums(master_text):
        return f"new numbers {sorted(_nums(new) - _nums(master_text))}"
    for y in _YEARS.findall(new):
        if y != "4":
            return "changed years of experience"
    if slot.kind == "summary" and "4+ years" in slot.plain and "4+ years" not in new:
        return "dropped 4+ years"
    if slot.kind == "headline" and _SENIOR.search(new) and not _SENIOR.search(slot.plain):
        return "seniority word in headline"
    low = ats._norm(new)
    for term in hold_false:
        if ats.present(term, new) and not ats.present(term, master_text):
            return f"claims '{term}' which is not in your CV or extra skills"
    return None


def _split_items(row: str) -> list[str]:
    return [i.strip() for i in re.split(r",(?![^()]*\))", row) if i.strip()]


def clean_skill_row(new: str, vocab: set[str]) -> tuple[str, list[str]]:
    kept, dropped = [], []
    for item in _split_items(new):
        key = ats._norm(re.sub(r"\s*\(.*?\)\s*", " ", item)).strip()
        base = ats._norm(item).strip()
        if base in vocab or key in vocab or any(ats.present(v, item) for v in vocab if len(v) > 3):
            kept.append(item)
        else:
            dropped.append(item)
    return ", ".join(kept), dropped


def vocabulary(master: Master, extras: list[str]) -> tuple[set[str], list[str]]:
    items: set[str] = set()
    for s in master.slots:
        if s.kind == "skill":
            items |= {ats._norm(i).strip() for i in _split_items(s.plain)}
    items |= {ats._norm(e).strip() for e in extras}
    return items, sorted(items)


def apply_answer(master: Master, answer: dict, extras: list[str]) -> dict:
    """Validate the model's answer. Returns accepted slot text, rejected reasons, keywords."""
    vocab, _ = vocabulary(master, extras)
    keywords = []
    master_text = master.text_of() + "\n" + "\n".join(master.oss_plain()) + "\n" + "\n".join(extras)
    for kw in answer.get("keywords") or []:
        if not isinstance(kw, dict) or not kw.get("term"):
            continue
        aliases = [a for a in kw.get("aliases") or [] if isinstance(a, str)]
        # code, not the model, decides what the candidate holds: the term (or an alias) must be in the CV or extras.
        # (The model's own have flag is ignored, so it cannot move a skill into "gaps" to lift the score.)
        really = any(ats.present(t, master_text) for t in [kw["term"], *aliases])
        have = really
        keywords.append({"term": str(kw["term"]), "importance": kw.get("importance", 2),
                         "have": really, "aliases": aliases})
    hold_false = [k["term"] for k in keywords if not k["have"]]

    accepted, rejected, dropped_items = {}, {}, []
    given = answer.get("slots") or {}
    for s in master.slots:
        new = given.get(s.id)
        if new is None:
            continue
        if s.kind == "skill" and isinstance(new, str):
            new, dropped = clean_skill_row(new, vocab)
            dropped_items += dropped
        reason = check_slot(master, s, new, hold_false, vocab, master_text)
        if reason:
            rejected[s.id] = reason
        else:
            accepted[s.id] = new.strip()

    order = answer.get("oss_order")
    n = len(master.oss_lines)
    if not (isinstance(order, list) and sorted(order) == list(range(n))):
        order = None
    return {"slots": accepted, "rejected": rejected, "keywords": keywords,
            "oss_order": order, "notes": str(answer.get("notes", "")), "dropped_skills": dropped_items}


def fill_missing(master: Master, slots: dict, keywords: list[dict], missing: list[str],
                 extras: list[str]) -> list[str]:
    """Place skills the candidate really has, but the CV text still lacks, into a Skills row.

    This is code, not the model, so the target cannot depend on the model's luck. Only a term that is
    already in the CV or the extra-skills list is written, in the job's spelling when that is true of the
    candidate, otherwise in the spelling the CV already uses. Room is made by dropping skills that no
    requirement of the job asks for. ``slots`` is changed in place; returns the terms that were placed."""
    master_text = master.text_of() + "\n" + "\n".join(master.oss_plain()) + "\n" + "\n".join(extras)
    rows = [sl for sl in master.slots if sl.kind == "skill"]
    if not rows:
        return []
    limits = _limits(master)
    wanted = [t for kw in keywords for t in [kw["term"], *kw.get("aliases", [])]]
    placed = []
    for term in missing:
        kw = next((k for k in keywords if k["term"] == term), None)
        if not kw:
            continue
        spelling = next((t for t in [kw["term"], *kw.get("aliases", [])] if ats.present(t, master_text)), None)
        if not spelling:
            continue
        cur = {r.id: slots.get(r.id, r.plain) for r in rows}
        # the row that already shares the most words with the term; ties go to the roomiest row
        words = set(re.findall(r"[a-z0-9]+", ats._norm(spelling)))
        def fit(r):
            overlap = len(words & set(re.findall(r"[a-z0-9]+", ats._norm(cur[r.id] + " " + r.key))))
            return (overlap, limits[r.id] - len(cur[r.id]))
        for row in sorted(rows, key=fit, reverse=True):
            items = _split_items(cur[row.id])
            need = len(spelling) + 2
            # drop, from the end, items that no requirement of the job asks for, until the term fits
            while len(", ".join(items)) + need > limits[row.id] and items:
                idx = next((i for i in range(len(items) - 1, -1, -1)
                            if not any(ats.present(w, items[i]) or ats.present(items[i], w) for w in wanted)), None)
                if idx is None:
                    break
                items.pop(idx)
            if len(", ".join(items)) + need <= limits[row.id]:
                items.append(spelling)
                slots[row.id] = ", ".join(items)
                placed.append(term)
                break
    return placed
