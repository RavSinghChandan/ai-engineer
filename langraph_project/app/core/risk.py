"""
Agent Action Risk Score — one number (0-100) for "how dangerous is this action?".

Four factors, each rated 1 (lowest) to 4 (highest):

    permission_level   read=1  write=2  admin=3  superuser/delete-anything=4
    data_sensitivity   public=1  internal=2  confidential/PII=3  restricted (secrets, health, payments)=4
    tool_type          llm/compute=1  search/read API=2  write API / database=3  code-exec / shell / money=4
    action_impact      informational=1  reversible=2  costly or customer-visible=3  irreversible / external=4

    score = 100 * weighted_mean(factors rescaled to 0..1)
            weights: permission 0.20, data 0.30, tool 0.20, impact 0.30

Data sensitivity and impact weigh more than the others because they decide how
much damage a wrong action does; permission and tool type decide how likely it is.

Bands and what the guard does with them:

    0-24   low       allow
    25-49  medium    allow, logged
    50-74  high      a human must approve first
    75-100 critical  deny (even with approval — change the policy deliberately instead)

A copy of astro-intel-backend/policy/risk.py: the same weights are used by every project that
enforces agent actions, so a score means the same thing everywhere.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Optional

FACTORS = ("permission_level", "data_sensitivity", "tool_type", "action_impact")

WEIGHTS = {"permission_level": 0.20, "data_sensitivity": 0.30, "tool_type": 0.20, "action_impact": 0.30}

LOW, MEDIUM, HIGH, CRITICAL = "low", "medium", "high", "critical"

# upper bound (exclusive) of each band
_BANDS = ((25, LOW), (50, MEDIUM), (75, HIGH))


@dataclass(frozen=True)
class RiskAssessment:
    score: int
    band: str
    factors: Mapping[str, int]

    @property
    def needs_approval(self) -> bool:
        return self.band == HIGH

    @property
    def blocked(self) -> bool:
        return self.band == CRITICAL

    def as_dict(self) -> dict:
        return {"score": self.score, "band": self.band, "factors": dict(self.factors)}


def band_for(score: float) -> str:
    for upper, name in _BANDS:
        if score < upper:
            return name
    return CRITICAL


def assess(factors: Optional[Mapping[str, Any]]) -> RiskAssessment:
    """Score a set of factors. A missing factor counts as 4: unknown is treated as worst case."""
    rated = {}
    for name in FACTORS:
        value = (factors or {}).get(name, 4)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            value = 4
        rated[name] = int(min(4, max(1, round(value))))
    total = sum(WEIGHTS[n] * (rated[n] - 1) / 3 for n in FACTORS)
    score = int(round(100 * total))
    return RiskAssessment(score=score, band=band_for(score), factors=rated)
