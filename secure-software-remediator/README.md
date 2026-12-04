# Secure Software Remediator: MCP security scanner

Checks MCP (Model Context Protocol) configs for the two things that go wrong most often:
**tool permissions that are too broad** and **credentials written into the file**. Standard library only.

```bash
python -m mcp_scanner scan ~/.claude.json .mcp.json          # human-readable report
python -m mcp_scanner scan . --json --fail-on high            # CI: exit 1 on high or critical
python -m mcp_scanner scan .mcp.json --fix .mcp.safe.json     # sanitised copy + .mcp.safe.env.example
```

Reads Claude Desktop, Claude Code (`.mcp.json`, `~/.claude.json`, including per-project servers),
Cursor and VS Code configs, plus tool manifests. Never prints a secret in full.

| Area | Checks |
|---|---|
| Credentials | cloud / GitHub / Slack / OpenAI / Anthropic / Stripe keys, private keys, JWTs, URLs with passwords, bearer tokens, high-entropy values in `token` / `secret` / `password` fields; in `env`, `args`, `url`, `headers` |
| Permissions | shell launchers (`bash -c`), filesystem server on `/` or `~`, auto-approved tools (worse when they delete or merge), `--dangerously-skip-permissions`, tools that write or delete without a read-only hint, `command` / `sql` / `path` parameters that accept any string |
| Supply chain | `npx -y` / `uvx` packages not pinned to a version, server code fetched from a URL |
| Transport | plain-http remote servers, remote servers with no auth header |
| Tool poisoning | instructions to the model hidden in a tool description, invisible characters |

Every server gets an Agent Action Risk Score (0-100, same formula as the other projects in this workspace:
permission level, data sensitivity, tool type, action impact). A server that leaks credentials or carries a
poisoned tool is scored up.

`--fix` only rewrites credentials, replacing each with a `${NAME}` reference and listing the names to set.
Permission, supply-chain and transport findings change what a server may do, so they stay a human decision.
It never overwrites the original file. **A credential that was in the file must be rotated.**
`${VAR}` is expanded by Claude Code; clients that don't expand it need the value set another way.

Tests: `python -m pytest tests -q`
