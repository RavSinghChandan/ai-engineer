"""Keyword coverage, measured by code (not self-reported by the model)."""
import re


def _norm(s: str) -> str:
    s = s.lower().replace("‑", "-")
    return re.sub(r"\s+", " ", s)


def present(term: str, text: str) -> bool:
    t = _norm(term).strip()
    if not t:
        return False
    # whole-term match; allows a plural 's' and ' / - ' written either way
    parts = [re.escape(x) for x in re.split(r"[\s\-/]+", t) if x]
    pat = r"[\s\-/]*".join(parts)
    return re.search(rf"(?<![a-z0-9]){pat}s?(?![a-z0-9])", _norm(text)) is not None


def keyword_hit(kw: dict, text: str) -> bool:
    return any(present(t, text) for t in [kw["term"], *kw.get("aliases", [])])


def score(keywords: list[dict], text: str) -> dict:
    """Weighted coverage. ``holdable`` counts only keywords the candidate genuinely has."""
    found, missing, gaps = [], [], []
    w_all = w_hit = w_hold = w_hold_hit = 0
    for kw in keywords:
        w = {1: 1, 2: 2, 3: 3}.get(int(kw.get("importance", 2)), 2)
        hit = keyword_hit(kw, text)
        w_all += w
        w_hit += w if hit else 0
        if kw.get("have"):
            w_hold += w
            w_hold_hit += w if hit else 0
            (found if hit else missing).append(kw["term"])
        else:
            (found if hit else gaps).append(kw["term"])
    pct = round(100 * w_hit / w_all) if w_all else 0
    pct_hold = round(100 * w_hold_hit / w_hold) if w_hold else 100
    return {"percent": pct, "holdable_percent": pct_hold, "found": found,
            "missing": missing, "gaps": gaps}
