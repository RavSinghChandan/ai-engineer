"""
Remediation: the fixes that can be applied mechanically and safely.

Only exposed credentials are rewritten: each one is replaced by a ${NAME} reference, and the
names to set are returned (as a .env.example) so the user can put the real values in the
environment. Permission, supply-chain and transport findings change what a server may do, so
they stay a human decision and are only reported.

The original file is never modified; the caller writes the result to a new path.
"""
from __future__ import annotations

import copy
import re
from typing import Any, Dict, List, Tuple

from .scanner import _find_servers
from .secrets import detect


def _var(server: str, key: str) -> str:
    return re.sub(r"[^A-Z0-9]+", "_", f"{server}_{key}".upper()).strip("_")


def remediate_config(config: Any) -> Tuple[Any, Dict[str, str], List[str]]:
    """Return (sanitised copy, {ENV_NAME: ""} to set, human-readable change list)."""
    fixed = copy.deepcopy(config)
    env_names: Dict[str, str] = {}
    changes: List[str] = []
    for _path, name, server in _find_servers(fixed):
        for key, value in list((server.get("env") or {}).items()):
            if detect(str(value), key):
                server["env"][key] = f"${{{key}}}"
                env_names[key] = ""
                changes.append(f"{name}: env {key} -> ${{{key}}}")
        args = server.get("args") or []
        for i, a in enumerate(args):
            if not isinstance(a, str):
                continue
            if a.startswith("--") and "=" in a:
                flag, val = a.split("=", 1)
                if detect(val, flag.lstrip("-")):
                    var = _var(name, flag.lstrip("-"))
                    args[i] = f"{flag}=${{{var}}}"
                    env_names[var] = ""
                    changes.append(f"{name}: argument {flag} -> ${{{var}}}")
            elif i and isinstance(args[i - 1], str) and args[i - 1].startswith("--") and "=" not in args[i - 1] \
                    and detect(a, args[i - 1].lstrip("-")):
                var = _var(name, args[i - 1].lstrip("-"))
                args[i] = f"${{{var}}}"
                env_names[var] = ""
                changes.append(f"{name}: argument after {args[i - 1]} -> ${{{var}}}")
            elif detect(a):
                var = _var(name, f"arg{i}")
                args[i] = f"${{{var}}}"
                env_names[var] = ""
                changes.append(f"{name}: argument {i} -> ${{{var}}}")
        for hkey, hval in list((server.get("headers") or {}).items()):
            if detect(str(hval), hkey):
                var = _var(name, hkey)
                prefix = "Bearer " if str(hval).lower().startswith("bearer ") else ""
                server["headers"][hkey] = f"{prefix}${{{var}}}"
                env_names[var] = ""
                changes.append(f"{name}: header {hkey} -> {prefix}${{{var}}}")
        url = server.get("url")
        if isinstance(url, str) and detect(url):
            var = _var(name, "url_password")
            server["url"] = re.sub(r"(//[^/\s:@]+:)[^/\s@]+@", lambda m: f"{m.group(1)}${{{var}}}@", url)
            if server["url"] != url:
                env_names[var] = ""
                changes.append(f"{name}: url password -> ${{{var}}}")
    return fixed, env_names, changes


def env_example(names: Dict[str, str]) -> str:
    return "".join(f"{n}=\n" for n in sorted(names))
