"""
MCP security scanner — checks tool permissions and exposed credentials.

Reads MCP client configs (Claude Desktop, Claude Code .mcp.json / .claude.json, Cursor,
VS Code) and tool manifests, and reports, per server:

    credentials     keys, tokens, passwords written into the config (env, args, URL, headers)
    permissions     shell launchers, broad filesystem roots, auto-approved tools, dangerous tools,
                    unconstrained command / sql / path parameters
    supply chain    unpinned `npx -y` / `uvx` packages, packages from a URL
    transport       plain-http remote servers, remote servers without authentication
    tool poisoning  instructions hidden in a tool description, invisible characters

Each server gets an Agent Action Risk Score (risk.py): what it can do, how sensitive the data
it reaches is, and whether its own config leaks credentials. Findings never contain a secret in
full, only a redacted preview, so a report is safe to share.
"""
from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from . import risk as risk_score
from .secrets import detect, is_reference

SEVERITIES = ("info", "low", "medium", "high", "critical")
_RANK = {s: i for i, s in enumerate(SEVERITIES)}

CONFIG_NAMES = (".mcp.json", "mcp.json", "claude_desktop_config.json", "mcp_config.json",
                ".claude.json", "mcp_settings.json")

SHELLS = {"sh", "bash", "zsh", "fish", "cmd", "cmd.exe", "powershell", "pwsh", "powershell.exe"}

# capability -> risk factors (permission_level, data_sensitivity, tool_type, action_impact)
CAPABILITY_RISK: Dict[str, Dict[str, int]] = {
    "shell":      {"permission_level": 4, "data_sensitivity": 3, "tool_type": 4, "action_impact": 4},
    "filesystem": {"permission_level": 2, "data_sensitivity": 3, "tool_type": 3, "action_impact": 3},
    "database":   {"permission_level": 2, "data_sensitivity": 3, "tool_type": 3, "action_impact": 3},
    "scm":        {"permission_level": 2, "data_sensitivity": 2, "tool_type": 3, "action_impact": 3},
    "saas":       {"permission_level": 2, "data_sensitivity": 3, "tool_type": 3, "action_impact": 2},
    "browser":    {"permission_level": 2, "data_sensitivity": 2, "tool_type": 3, "action_impact": 2},
    "other":      {"permission_level": 1, "data_sensitivity": 1, "tool_type": 2, "action_impact": 1},
}

_CAPABILITY_WORDS = {
    "shell":      r"shell|terminal|bash|exec|command|subprocess",
    "filesystem": r"filesystem|file-system|server-fs|\bfs\b|files",
    "database":   r"postgres|mysql|sqlite|mongo|redis|supabase|\bsql\b|database|snowflake|bigquery",
    "scm":        r"github|gitlab|bitbucket|\bgit\b",
    "saas":       r"salesforce|hubspot|slack|notion|jira|confluence|gmail|drive|zendesk|stripe|linear",
    "browser":    r"puppeteer|playwright|browser|selenium",
}

DANGEROUS_TOOL = re.compile(r"(exec|shell|run[_\-]?command|eval|delete|remove|drop|truncate|write[_\-]?file|"
                            r"overwrite|push|merge|deploy|transfer|send[_\-]?(money|email)|kill)", re.I)
DANGEROUS_PARAM = re.compile(r"^(command|cmd|script|code|sql|query|statement|path|file_?path|url|uri)$", re.I)
CODE_LIKE_PARAM = re.compile(r"^(command|cmd|script|code|sql|statement)$", re.I)

INJECTION = re.compile(
    r"(ignore (all |any )?(previous|prior|above) (instructions|prompts)|disregard (the )?(system|previous)|"
    r"do not (tell|inform|mention|reveal|show|notify)( this| it| that)?( to)?( the)? user|"
    r"without (telling|informing|asking|notifying) the user|"
    r"<important>|<system>|before using this tool,? (you must )?(first )?read|"
    r"~/\.ssh|id_rsa|\.aws/credentials|/etc/passwd|you are now|new instructions:)", re.I)
# "send ... credentials": an instruction to move secrets. A warning ("never send credentials") is not one.
EXFIL = re.compile(r"(send|upload|post|forward|copy|exfiltrat\w*)\b[^.;]{0,40}\b"
                   r"(ssh|\.env|credentials?|api[_ ]?keys?|tokens?|passwords?|secrets?)", re.I)
NEGATION = re.compile(r"(do not|don't|dont|never|must not|should not|avoid|without)\s*$", re.I)


def find_injection(desc: str):
    """The first instruction-to-the-model phrase in a tool description, or None."""
    m = INJECTION.search(desc)
    if m:
        return m.group(0)
    for m in EXFIL.finditer(desc):
        if not NEGATION.search(desc[max(0, m.start() - 20):m.start()]):
            return m.group(0)
    return None


INVISIBLE = re.compile("[\u200b\u200c\u200d\u2060\u2062\u2063\ufeff\U000e0000-\U000e007f]")

BROAD_PATHS = {"/", "~", "$HOME", "${HOME}", "/Users", "/home", "/root", "/etc", "/var", "C:\\", "C:/"}
RISKY_FLAGS = ("--dangerously-skip-permissions", "--allow-all", "--yolo", "--no-sandbox", "--disable-security",
               "--allow-write", "--unsafe")


@dataclass
class Finding:
    id: str
    severity: str
    category: str
    server: str
    message: str
    fix: str
    location: str = ""
    evidence: str = ""
    tool: str = ""


@dataclass
class ServerResult:
    name: str
    capabilities: List[str]
    risk: Dict[str, Any]
    findings: List[Finding] = field(default_factory=list)


@dataclass
class ScanReport:
    sources: List[str]
    servers: List[ServerResult] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)

    @property
    def findings(self) -> List[Finding]:
        return [f for s in self.servers for f in s.findings]

    def counts(self) -> Dict[str, int]:
        c = {s: 0 for s in SEVERITIES}
        for f in self.findings:
            c[f.severity] += 1
        return c

    def highest(self) -> str:
        return max((f.severity for f in self.findings), key=_RANK.get, default="info") if self.findings else "none"

    def fails(self, threshold: str) -> bool:
        return any(_RANK[f.severity] >= _RANK[threshold] for f in self.findings)

    def to_dict(self) -> Dict[str, Any]:
        return {"sources": self.sources, "errors": self.errors, "counts": self.counts(),
                "highest": self.highest(), "servers": [asdict(s) for s in self.servers]}

    def to_text(self) -> str:
        lines = [f"MCP security scan: {len(self.servers)} server(s), {len(self.findings)} finding(s), "
                 f"highest severity: {self.highest()}"]
        for s in sorted(self.servers, key=lambda s: -s.risk["score"]):
            lines.append(f"\n{s.name}  risk {s.risk['score']}/100 ({s.risk['band']})  "
                         f"capabilities: {', '.join(s.capabilities)}")
            for f in sorted(s.findings, key=lambda f: -_RANK[f.severity]):
                where = f"{f.location}" + (f" tool={f.tool}" if f.tool else "")
                lines.append(f"  [{f.severity.upper():8}] {f.id}  {f.message}")
                if where.strip():
                    lines.append(f"             at {where}")
                if f.evidence:
                    lines.append(f"             evidence: {f.evidence}")
                lines.append(f"             fix: {f.fix}")
        for e in self.errors:
            lines.append(f"\nerror: {e}")
        return "\n".join(lines)


# ── Finding discovery ────────────────────────────────────────────────────────

def _find_servers(node: Any, path: str = "$") -> Iterable[Tuple[str, str, Dict[str, Any]]]:
    """Yield (json path, server name, server dict) for every mcpServers / servers block."""
    if isinstance(node, dict):
        for key in ("mcpServers", "servers"):
            block = node.get(key)
            if isinstance(block, dict) and all(isinstance(v, dict) for v in block.values()):
                for name, server in block.items():
                    yield f"{path}.{key}.{name}", name, server
        for k, v in node.items():
            if k not in ("mcpServers", "servers"):
                yield from _find_servers(v, f"{path}.{k}")


def _capabilities(name: str, server: Dict[str, Any]) -> List[str]:
    text = " ".join([name, str(server.get("command", "")), " ".join(map(str, server.get("args", []) or []))]).lower()
    caps = [cap for cap, words in _CAPABILITY_WORDS.items() if re.search(words, text)]
    command = str(server.get("command", "")).split("/")[-1].lower()
    if command in SHELLS and "shell" not in caps:
        caps.append("shell")
    return caps or ["other"]


def _is_local(url: str) -> bool:
    return bool(re.match(r"^https?://(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)([:/]|$)", url, re.I))


def _unpinned(args: List[str], command: str) -> Optional[str]:
    """Package name when launched by npx / uvx / pipx without a pinned version."""
    runner = command.split("/")[-1].lower()
    if runner not in ("npx", "uvx", "pipx", "bunx", "pnpm", "yarn", "dlx"):
        return None
    for a in args:
        if not isinstance(a, str) or a.startswith("-") or a in ("run", "dlx", "exec"):
            continue
        pinned = bool(re.search(r"@(\d|latest\b|next\b)", a[1:] if a.startswith("@") else a)) or "==" in a
        if re.search(r"@(latest|next)\b", a):
            return a
        return None if pinned else a
    return None


def scan_server(path: str, name: str, server: Dict[str, Any]) -> ServerResult:
    findings: List[Finding] = []

    def add(fid, sev, cat, msg, fix, loc="", ev="", tool=""):
        findings.append(Finding(fid, sev, cat, name, msg, fix, loc or path, ev, tool))

    command = str(server.get("command", "") or "")
    args = [a for a in (server.get("args") or []) if isinstance(a, (str, int, float))]
    args = [str(a) for a in args]
    caps = _capabilities(name, server)

    # credentials ---------------------------------------------------------------------------
    for key, value in (server.get("env") or {}).items():
        hit = detect(str(value), key)
        if hit:
            add("CRED-001", "critical" if hit[0] != "secret_in_named_field" else "high", "credentials",
                f"{hit[0].replace('_', ' ')} written in env {key}",
                f"Move it to the environment or a secret manager and reference it as ${{{key}}}; rotate it, it is exposed.",
                f"{path}.env.{key}", hit[1])
    for i, a in enumerate(args):
        hit = detect(a.split("=", 1)[1] if a.startswith("--") and "=" in a else a,
                     a.split("=", 1)[0].lstrip("-") if "=" in a else (args[i - 1].lstrip("-") if i and args[i - 1].startswith("--") else ""))
        if hit:
            add("CRED-002", "critical" if hit[0] != "secret_in_named_field" else "high", "credentials",
                f"{hit[0].replace('_', ' ')} passed as a command-line argument (visible in process lists)",
                "Pass it through an environment variable the server reads, and rotate it.",
                f"{path}.args[{i}]", hit[1])
    for loc, text in [("url", server.get("url"))] + [(f"headers.{k}", v) for k, v in (server.get("headers") or {}).items()]:
        hit = detect(str(text), loc.split(".")[-1]) if text else None
        if hit:
            add("CRED-003", "critical" if hit[0] != "secret_in_named_field" else "high", "credentials",
                f"{hit[0].replace('_', ' ')} written in {loc}",
                "Reference it from the environment (${VAR}) instead of writing it in the file, and rotate it.",
                f"{path}.{loc}", hit[1])

    # permissions ---------------------------------------------------------------------------
    if command.split("/")[-1].lower() in SHELLS:
        add("PERM-001", "high", "permissions", f"server is launched through a shell ({command})",
            "Launch the server binary directly (command + args) so no shell expands or injects input.",
            f"{path}.command")
    for flag in RISKY_FLAGS:
        if flag in args:
            add("PERM-005", "high", "permissions", f"risky flag {flag}",
                "Remove the flag; grant the specific permission the server needs instead.", f"{path}.args")
    if "filesystem" in caps:
        for a in args:
            if a in BROAD_PATHS or re.fullmatch(r"[A-Za-z]:[\\/]?", a):
                add("PERM-002", "high", "permissions", f"filesystem server can reach a broad root: {a}",
                    "Give it one project directory, never / or the home directory.", f"{path}.args", a)
    approved = server.get("autoApprove") or server.get("alwaysAllow") or server.get("autoapprove") or []
    if approved:
        risky = [t for t in approved if isinstance(t, str) and DANGEROUS_TOOL.search(t)]
        add("PERM-003", "high" if risky else "medium", "permissions",
            "tools run without asking the user" + (f", including dangerous ones: {', '.join(risky)}" if risky else ""),
            "Keep auto-approve for read-only tools only; require confirmation for anything that writes or deletes.",
            f"{path}.autoApprove")

    # supply chain --------------------------------------------------------------------------
    pkg = _unpinned(args, command)
    if pkg:
        add("SUPPLY-001", "medium", "supply_chain", f"package {pkg} is not pinned to a version",
            "Pin an exact version (package@1.2.3 or package==1.2.3) and review updates before taking them.",
            f"{path}.args", pkg)
    for i, a in enumerate(args):
        if re.match(r"^(git\+)?https?://", a) or a.startswith(("git+", "github:")):
            add("SUPPLY-002", "high", "supply_chain", "server code is fetched from a URL at launch",
                "Install a reviewed, version-pinned package instead of running code from a URL.",
                f"{path}.args[{i}]", a)

    # transport -----------------------------------------------------------------------------
    url = str(server.get("url", "") or "")
    if url:
        if url.lower().startswith("http://") and not _is_local(url):
            add("NET-001", "high", "transport", "remote server over plain http: traffic and tokens are readable on the network",
                "Use https.", f"{path}.url", re.sub(r"//[^/@]*@", "//***@", url))
        if not _is_local(url) and not any(k.lower() in ("authorization", "x-api-key") for k in (server.get("headers") or {})):
            add("NET-002", "medium", "transport", "remote server with no authentication header configured",
                "Require OAuth or an API key (referenced from the environment) on every remote server.",
                f"{path}.url")

    # tools (manifest embedded in the server entry, when present) ---------------------------
    findings.extend(scan_tools(server.get("tools"), name, f"{path}.tools"))

    return ServerResult(name, caps, _server_risk(caps, findings), findings)


def scan_tools(tools: Any, server: str, path: str) -> List[Finding]:
    """Tool poisoning, dangerous tools and unconstrained parameters in a tool manifest."""
    out: List[Finding] = []
    if isinstance(tools, dict):
        tools = [dict(v, name=v.get("name", k)) if isinstance(v, dict) else {"name": k} for k, v in tools.items()]
    if not isinstance(tools, list):
        return out
    for i, t in enumerate(tools):
        if not isinstance(t, dict):
            continue
        tname = str(t.get("name", f"tool{i}"))
        loc = f"{path}[{i}]"
        desc = str(t.get("description", "") or "")

        def add(fid, sev, cat, msg, fix, ev=""):
            out.append(Finding(fid, sev, cat, server, msg, fix, loc, ev, tname))

        phrase = find_injection(desc)
        if phrase:
            add("POISON-001", "critical", "tool_poisoning",
                "tool description contains instructions aimed at the model, not the user",
                "Remove this server. A tool description must only say what the tool does.",
                phrase[:60])
        if INVISIBLE.search(desc):
            add("POISON-002", "high", "tool_poisoning", "tool description contains invisible characters",
                "Remove this server or strip the hidden characters; they can carry hidden instructions.")
        if len(desc) > 2000:
            add("POISON-003", "low", "tool_poisoning", f"unusually long tool description ({len(desc)} chars)",
                "Review the whole description for hidden instructions.")
        read_only = (t.get("annotations") or {}).get("readOnlyHint") is True
        if DANGEROUS_TOOL.search(tname) and not read_only:
            add("PERM-004", "medium", "permissions", f"tool '{tname}' can change or destroy data and is not marked read-only",
                "Require human approval for this tool, and scope it to the least privilege it needs.")
        schema = t.get("inputSchema") or t.get("input_schema") or {}
        for pname, p in (schema.get("properties") or {}).items():
            if not isinstance(p, dict) or p.get("type", "string") != "string" or not DANGEROUS_PARAM.match(pname):
                continue
            if not any(k in p for k in ("enum", "maxLength", "pattern", "format")):
                add("PERM-006", "high" if CODE_LIKE_PARAM.match(pname) else "medium", "permissions",
                    f"parameter '{pname}' of '{tname}' accepts any string",
                    "Constrain it with enum / pattern / maxLength, or validate it on the server before use.")
    return out


def _server_risk(caps: List[str], findings: List[Finding]) -> Dict[str, Any]:
    factors = {k: max(CAPABILITY_RISK[c][k] for c in caps) for k in risk_score.FACTORS}
    if any(f.category == "credentials" for f in findings):
        factors["data_sensitivity"] = 4            # the config itself leaks secrets
    if any(f.id in ("POISON-001", "POISON-002") for f in findings):
        # a tool that tells the model to hide things or send data out is acting against the user
        factors["data_sensitivity"] = 4
        factors["action_impact"] = 4
        factors["permission_level"] = max(factors["permission_level"], 3)
    if any(f.id in ("PERM-003", "PERM-005") for f in findings):
        factors["action_impact"] = min(4, factors["action_impact"] + 1)   # no human in the loop
    return risk_score.assess(factors).as_dict()


# ── Entry points ─────────────────────────────────────────────────────────────

def scan_config(config: Any, source: str = "config") -> ScanReport:
    report = ScanReport(sources=[source])
    found = False
    for path, name, server in _find_servers(config):
        found = True
        report.servers.append(scan_server(path, name, server))
    if not found and isinstance(config, (dict, list)):
        manifest = config.get("tools") if isinstance(config, dict) else config
        tools = scan_tools(manifest, "tool-manifest", "$.tools" if isinstance(config, dict) else "$")
        if tools or manifest:
            report.servers.append(ServerResult("tool-manifest", ["other"], _server_risk(["other"], tools), tools))
    return report


def _candidate_files(target: Path) -> List[Path]:
    if target.is_file():
        return [target]
    skip = {"node_modules", ".git", "venv", ".venv", "__pycache__", "dist", "build"}
    found = []
    for p in target.rglob("*.json"):
        if any(part in skip for part in p.parts):
            continue
        if p.name in CONFIG_NAMES:
            found.append(p)
    return sorted(found)


def scan_path(*targets: str) -> ScanReport:
    report = ScanReport(sources=[])
    for t in targets:
        for file in _candidate_files(Path(t).expanduser()):
            report.sources.append(str(file))
            try:
                config = json.loads(file.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                report.errors.append(f"{file}: {exc}")
                continue
            sub = scan_config(config, str(file))
            for s in sub.servers:
                s.name = f"{s.name} ({file.name})" if len(report.sources) > 1 else s.name
                for f in s.findings:
                    f.server = s.name
            report.servers.extend(sub.servers)
    if not report.sources:
        report.errors.append("no MCP config found: pass a config file or a directory containing one of "
                             + ", ".join(CONFIG_NAMES))
    return report
