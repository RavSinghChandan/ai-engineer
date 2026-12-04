"""
    python -m mcp_scanner scan PATH [PATH ...] [--json] [--fail-on LEVEL]
    python -m mcp_scanner scan PATH --fix OUT.json     # writes a sanitised copy + OUT.env.example

Exit code: 0 clean at the threshold, 1 findings at or above --fail-on (default high), 2 nothing to scan.
"""
import argparse
import json
import sys
from pathlib import Path

from .remediate import env_example, remediate_config
from .scanner import SEVERITIES, scan_path


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="mcp_scanner")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sc = sub.add_parser("scan", help="scan MCP configs for risky permissions and exposed credentials")
    sc.add_argument("paths", nargs="+")
    sc.add_argument("--json", action="store_true", help="machine-readable output")
    sc.add_argument("--fail-on", choices=SEVERITIES[1:], default="high")
    sc.add_argument("--fix", metavar="OUT", help="write a copy with exposed credentials replaced by ${VAR}")
    args = ap.parse_args(argv)

    report = scan_path(*args.paths)
    print(json.dumps(report.to_dict(), indent=2) if args.json else report.to_text())
    if not report.sources:
        return 2

    if args.fix:
        if len(report.sources) != 1:
            print("error: --fix works on one config file at a time", file=sys.stderr)
            return 2
        src, out = Path(report.sources[0]), Path(args.fix)
        if out.resolve() == src.resolve():
            print("error: --fix will not overwrite the original; give a new path", file=sys.stderr)
            return 2
        fixed, names, changes = remediate_config(json.loads(src.read_text()))
        out.write_text(json.dumps(fixed, indent=2) + "\n")
        out.with_suffix(".env.example").write_text(env_example(names))
        print(f"\nwrote {out} ({len(changes)} credential(s) replaced) and {out.with_suffix('.env.example')}", file=sys.stderr)
        print("rotate every credential that was in the original file: it was exposed.", file=sys.stderr)
    return 1 if report.fails(args.fail_on) else 0


if __name__ == "__main__":
    sys.exit(main())
