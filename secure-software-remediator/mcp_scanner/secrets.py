"""Credential detection. A value is never returned in full: only a redacted preview."""
from __future__ import annotations

import math
import re
from typing import Optional, Tuple

# (name, regex). Order matters: first match names the secret.
PATTERNS = [
    ("aws_access_key_id",   re.compile(r"\b(AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("github_token",        re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b")),
    ("anthropic_api_key",   re.compile(r"\bsk-ant-[A-Za-z0-9_\-]{20,}\b")),
    ("openai_api_key",      re.compile(r"\bsk-(proj-)?[A-Za-z0-9_\-]{32,}\b")),
    ("slack_token",         re.compile(r"\bxox[abprs]-[A-Za-z0-9\-]{10,}\b")),
    ("google_api_key",      re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("stripe_key",          re.compile(r"\b[sr]k_(live|test)_[0-9A-Za-z]{20,}\b")),
    ("private_key_block",   re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("jwt",                 re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b")),
    ("url_with_password",   re.compile(r"[a-z][a-z0-9+.\-]*://[^/\s:@]+:[^/\s@]{3,}@", re.I)),
    ("bearer_token",        re.compile(r"\bBearer\s+[A-Za-z0-9_\-\.=]{20,}", re.I)),
]

# A key whose name says "this is a secret" and whose value is a literal, not a reference.
SECRET_KEY_NAME = re.compile(r"(secret|token|passw(or)?d|passwd|api[_\-]?key|apikey|access[_\-]?key|"
                             r"private[_\-]?key|credential|auth)", re.I)

# ${VAR}, $VAR, %VAR%, "<your-key>", "xxx": a reference or a placeholder, not an exposed secret.
REFERENCE = re.compile(r"^\s*(\$\{[A-Za-z_][A-Za-z0-9_]*(:-[^}]*)?\}|\$[A-Za-z_][A-Za-z0-9_]*|%[A-Za-z_][A-Za-z0-9_]*%)\s*$")
PLACEHOLDER = re.compile(r"^\s*(<[^>]*>|your[_\- ].*|changeme|change-me|xxx+|\*{3,}|todo|none|null|example.*|"
                         r"replace[_\- ].*|\.\.\.)\s*$", re.I)


EMBEDDED_REFERENCE = re.compile(r"\$\{[A-Za-z_][A-Za-z0-9_]*(:-[^}]*)?\}|%[A-Za-z_][A-Za-z0-9_]*%")


def is_reference(value: str) -> bool:
    """A ${VAR} reference or a placeholder, alone ("${TOKEN}") or inside a value ("Bearer ${TOKEN}")."""
    value = re.sub(r"^\s*(Bearer|Basic|Token)\s+", "", value, flags=re.I)
    return bool(REFERENCE.match(value) or PLACEHOLDER.match(value))


def entropy(value: str) -> float:
    if not value:
        return 0.0
    counts = {c: value.count(c) for c in set(value)}
    return -sum(n / len(value) * math.log2(n / len(value)) for n in counts.values())


def redact(value: str) -> str:
    """First 3 and last 2 characters only, so a report is safe to share."""
    v = str(value)
    if len(v) <= 8:
        return "*" * len(v)
    return f"{v[:3]}…{v[-2:]} ({len(v)} chars)"


def detect(value: str, key_name: str = "") -> Optional[Tuple[str, str]]:
    """Return (kind, redacted preview) when the value looks like an exposed credential."""
    if not isinstance(value, str) or not value.strip() or is_reference(value):
        return None
    # Judge what is literally written: "Bearer ${TOKEN}" has nothing left once the reference is
    # removed, while "ghp_<real token>${X}" still shows the token.
    literal = EMBEDDED_REFERENCE.sub("", value)
    for kind, pattern in PATTERNS:
        if pattern.search(literal):
            return kind, redact(value)
    literal = re.sub(r"^\s*(Bearer|Basic|Token)\s+", "", literal, flags=re.I)
    if key_name and SECRET_KEY_NAME.search(key_name) and len(literal) >= 12 and entropy(literal) >= 3.0 \
            and "://" not in literal and not literal.startswith("/"):
        return "secret_in_named_field", redact(value)
    return None
