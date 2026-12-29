#!/usr/bin/env python3
"""One command for "update my portfolio and GitHub" (the thrice-a-day job).

    python3 portfolio-app/scripts/oss_sync.py scan                # what is new? (read-only)
    python3 portfolio-app/scripts/oss_sync.py run --dry-run       # edit files, no commit/push/deploy
    python3 portfolio-app/scripts/oss_sync.py run                 # everything, end to end
    python3 portfolio-app/scripts/oss_sync.py run --no-deploy     # commit + push, skip Vercel
    python3 portfolio-app/scripts/oss_sync.py reviews [--days 2]  # maintainer feedback on open PRs
    python3 portfolio-app/scripts/oss_sync.py entry <pr-url>      # print the portfolio entry for one PR

What `run` does (see UPDATE_RUNBOOK.md): new merges -> openSource entries in app.ts (+ logo)
-> `npm run profile:cv` (derived.json, SEO block, CV .tex and PDF) -> github-profile stats
(gen_profile_extra.py + README alt text) -> build -> commit exact files in both repos -> push
-> vercel deploy -> re-point BOTH pinned aliases -> verify the live bundle, CV and profile.
"""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

ME = "RavSinghChandan"
HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)                       # portfolio-app
ROOT = os.path.dirname(APP)                       # ai-engineer monorepo
PROFILE = os.path.join(ROOT, "github-profile")
APP_TS = os.path.join(APP, "src/app/app.ts")
DERIVED = os.path.join(APP, "src/app/derived.json")
GEN = os.path.join(PROFILE, "tools/gen_profile_extra.py")
README = os.path.join(PROFILE, "README.md")
CV_PDF = "portfolio-app/public/Chandan_Kumar_Forward_Deployed_Engineer_Resume.pdf"
# the UK and Europe CVs are rebuilt by the same `npm run profile:cv`, so they are committed with it
CV_VARIANT_PDFS = ["portfolio-app/public/Chandan_Kumar_UK_CV.pdf", "portfolio-app/public/Chandan_Kumar_Europe_CV.pdf"]
ALIASES = ["chandan-kumar-ai-engineer.vercel.app", "chandankumar-engineer.vercel.app"]
SINCE = "2026-07-01"                              # earlier merges are college projects
NOISE = {"coveralls", "codecov-commenter", "codecov", "github-actions", "pre-commit-ci"}
IGNORE_REPOS = {"AdarshKhandare/Zoomcar", "SumitB1412/overstock-clone"}


def sh(cmd, cwd=None, check=True, quiet=False):
    r = subprocess.run(cmd, cwd=cwd, shell=isinstance(cmd, str), text=True, capture_output=True, env=ENV)
    if check and r.returncode:
        sys.exit(f"FAILED: {cmd}\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}")
    if not quiet and r.stdout.strip():
        print(r.stdout.rstrip())
    return r.stdout


def _env():
    env = dict(os.environ)
    nodes = sorted(glob.glob(os.path.expanduser("~/.nvm/versions/node/v*/bin")))
    extra = ([nodes[-1]] if nodes else []) + ["/opt/homebrew/bin"]
    env["PATH"] = ":".join(extra + [env.get("PATH", "")])
    return env


ENV = _env()


def gh(path, **params):
    args = ["gh", "api", "-X", "GET", path]
    for k, v in params.items():
        args += ["-f", f"{k}={v}"]
    return json.loads(sh(args, quiet=True) or "null")


# ── scanning ──────────────────────────────────────────────────────────────────────────────
def merged_prs():
    out, page = [], 1
    while True:
        r = gh("search/issues", q=f"author:{ME} type:pr is:merged -user:{ME}", per_page=100, page=page)
        out += r["items"]
        if len(r["items"]) < 100 or page >= 10:
            return out
        page += 1


def known_urls():
    return set(re.findall(r"pr: '(https://github\.com/[^']+/pull/\d+)'", open(APP_TS).read()))


def new_prs():
    have = known_urls()
    found = []
    for it in merged_prs():
        repo = it["repository_url"].split("repos/")[1]
        url = f"https://github.com/{repo}/pull/{it['number']}"
        if repo in IGNORE_REPOS or url in have or (it["closed_at"] or "")[:10] < SINCE:
            continue
        found.append((it["closed_at"], repo, it["number"], url))
    return sorted(found, reverse=True)           # newest first


# ── one portfolio entry ───────────────────────────────────────────────────────────────────
def stars_label(n):
    return (f"{n / 1000:.1f}".rstrip("0").rstrip(".") + "k★") if n >= 1000 else f"{n}★"


def ts_str(s):
    return s.replace("\\", "\\\\").replace("'", "\\'")


def describe(title, body):
    text = re.sub(r"```.*?```", " ", body or "", flags=re.S)
    text = re.sub(r"(?m)^(\s{4}.*)$", " ", text)                       # indented code
    para = next((p for p in re.split(r"\n\s*\n", text) if len(p.strip()) > 30), "")
    para = re.sub(r"[`*_]", "", para)
    para = re.sub(r"\s+", " ", para).strip()
    sents = re.split(r"(?<=[.!?])\s+", para)
    desc = ""
    for s in sents:
        if len(desc) + len(s) > 200 and desc:
            break
        desc = (desc + " " + s).strip()
    if not desc or desc.rstrip().endswith(":"):      # the paragraph introduces a code sample
        desc = title.rstrip(".") + "."
    return desc


def logo_for(repo, owner_avatar):
    src = open(APP_TS).read()
    m = re.search(r"repo: '%s',\s*logo: '([^']+)'" % re.escape(repo), src)
    if m:
        return m.group(1), False
    name = repo.split("/")[1].lower() + "-logo.jpg"
    dest = os.path.join(APP, "public", name)
    with urllib.request.urlopen(owner_avatar + ("&" if "?" in owner_avatar else "?") + "s=160") as r:
        open(dest, "wb").write(r.read())
    return name, True


def entry_for(url):
    repo, num = re.match(r"https://github\.com/(.+)/pull/(\d+)", url).groups()
    pr = gh(f"repos/{repo}/pulls/{num}")
    meta = gh(f"repos/{repo}")
    logo, fetched = logo_for(repo, meta["owner"]["avatar_url"])
    merged = dt.datetime.fromisoformat(pr["merged_at"].replace("Z", "+00:00"))
    maintainer = (pr.get("merged_by") or {}).get("login", meta["owner"]["login"])
    desc = f"{describe(pr['title'], pr['body'])} Merged by {maintainer}."
    block = (
        "    {\n"
        f"      repo: '{repo}',\n      logo: '{logo}',\n      org: '{meta['owner']['login']}',\n"
        f"      stars: '{stars_label(meta['stargazers_count'])}',\n"
        f"      title: '{ts_str(re.sub(r"\s*\(#\d+\)$", "", pr['title']))}',\n      desc: '{ts_str(desc)}',\n"
        f"      pr: '{url}',\n      merged: '{merged.strftime('%b %Y')}',\n    }},\n"
    )
    return block, logo if fetched else None, merged.strftime("%b")


# ── run ───────────────────────────────────────────────────────────────────────────────────
def cmd_scan(_):
    new = new_prs()
    print(f"portfolio lists {len(known_urls())}; {len(new)} new merged PR(s)")
    for closed, repo, num, _u in new:
        print(f"  {closed[:16]}  {repo}#{num}")


def cmd_entry(a):
    print(entry_for(a.url)[0])


def cmd_run(a):
    new = new_prs()
    if not new:
        sys.exit("Nothing new: the portfolio already lists every merged PR. Stopping.")
    if sh("git status --short portfolio-app/src/app/app.ts", cwd=ROOT, quiet=True).strip():
        print("WARNING: app.ts already has uncommitted edits; they will be committed with this update.")
    blocks, logos = "", []
    for _c, repo, num, url in new:
        b, logo, _mon = entry_for(url)
        blocks += b
        if logo:
            logos.append(logo)
        print(f"+ {repo}#{num}")
    src = open(APP_TS).read()
    marker = "  openSource = [\n"
    assert marker in src, "openSource array not found in app.ts"
    open(APP_TS, "w").write(src.replace(marker, marker + blocks, 1))

    print("== profile:cv (derived.json, SEO block, CV tex + PDF)")
    sh("npm run profile:cv", cwd=APP, quiet=True)
    d = json.load(open(DERIVED))
    merged, libs = d["prs"], d["libs"]
    pages = sh(["pdfinfo", os.path.join(ROOT, CV_PDF)], quiet=True)
    assert re.search(r"Pages:\s+1\b", pages), "the CV is no longer one page"
    print(f"   {merged} merged, {libs} libraries, CV one page")

    print("== github-profile stats")
    g = open(GEN).read()
    g = re.sub(r"MERGED, LIBS = \d+, \d+", f"MERGED, LIBS = {merged}, {libs}", g)
    mm = re.search(r"MONTHS = \[(.*?)\]", g)
    # Count from the list itself: adding to the old totals let them drift.
    listed = re.findall(r"merged: '(\w{3} \d{4})'", open(APP_TS).read())
    ordered = sorted(set(listed), key=lambda k: dt.datetime.strptime(k, "%b %Y"))
    counts = {k.split()[0]: listed.count(k) for k in ordered}
    months_txt = ", ".join(f'("{m}", {n})' for m, n in counts.items())
    g = g.replace(mm.group(0), f"MONTHS = [{months_txt}]", 1)
    open(GEN, "w").write(g)
    sh(["python3", "tools/refresh_bigtech.py"], cwd=PROFILE, quiet=True)
    sh(["python3", "tools/gen_profile_extra.py"], cwd=PROFILE, quiet=True)
    alt = f"{merged} merged pull requests across {libs} libraries, per month: " + ", ".join(
        f"{m} {n}" for m, n in counts.items())
    rd = open(README).read()
    rd2 = re.sub(r"\d+ merged pull requests across \d+ libraries, per month: [^\"]*", alt, rd, count=1)
    assert rd2 != rd or alt in rd, "README alt text not found"
    open(README, "w").write(rd2)

    print("== build")
    sh("npm run build", cwd=APP, quiet=True)

    if a.dry_run:
        print("DRY RUN: files edited and built; nothing committed, pushed or deployed.")
        return
    repos = ", ".join(sorted({r.split("/")[1] for _c, r, _n, _u in new}))
    files = ["portfolio-app/src/app/app.ts", "portfolio-app/src/app/derived.json",
             "portfolio-app/src/index.html", CV_PDF, *CV_VARIANT_PDFS] + [f"portfolio-app/public/{l}" for l in logos]
    sh(["git", "add"] + files, cwd=ROOT)
    sh(["git", "commit", "-q", "-m", f"portfolio: {merged} merged ({repos})"], cwd=ROOT)
    sh(["git", "push", "origin", "light-ui"], cwd=ROOT, quiet=True)
    sh(["git", "add", "README.md", "assets/oss-stats.svg", "assets/bigtech.svg", "tools/gen_profile_extra.py",
        "tools/refresh_bigtech.py", "tools/bigtech.json"], cwd=PROFILE)
    sh(["git", "commit", "-q", "-m", f"stats: {merged} merged across {libs} libraries"], cwd=PROFILE)
    sh(["git", "push", "origin", "HEAD"], cwd=PROFILE, quiet=True)
    print("== committed and pushed (portfolio light-ui, profile main)")

    if a.no_deploy:
        return
    out = sh("npx vercel deploy --prod --yes 2>&1", cwd=APP, quiet=True)
    deployed = re.findall(r"Production\s+(https://\S+\.vercel\.app)", out)
    assert deployed, "could not read the deployment URL"
    for alias in ALIASES:
        sh(f"npx vercel alias set {deployed[-1]} {alias}", cwd=APP, quiet=True)
    print(f"== deployed {deployed[-1]} and re-pointed both aliases")
    verify(new[0][3], merged, libs)


def http(url):
    req = urllib.request.Request(url, headers={"Cache-Control": "no-cache"})
    return urllib.request.urlopen(req, timeout=30).read()


def verify(newest_url, merged, libs):
    marker = newest_url.split("github.com/")[1]
    ok = False
    for _ in range(6):                                    # the CDN can lag a few seconds
        time.sleep(8)
        try:
            bundles = {}
            for alias in ALIASES:
                html = http(f"https://{alias}/?x={time.time()}").decode()
                main = re.search(r"main-[A-Z0-9]+\.js", html).group(0)
                bundles[alias] = marker in http(f"https://{alias}/{main}").decode()
            if all(bundles.values()):
                ok = True
                break
        except Exception as e:                            # noqa: BLE001
            print("   retrying:", e)
    print(f"   live bundles contain {marker}: {ok}")
    pdf = http(f"https://{ALIASES[1]}/Chandan_Kumar_Forward_Deployed_Engineer_Resume.pdf?x={time.time()}")
    tmp = os.path.join("/tmp", "cv_live_check.pdf")
    open(tmp, "wb").write(pdf)
    text = sh(["pdftotext", tmp, "-"], quiet=True)
    print("   live CV:", re.search(r"\d+\+ merged pull requests across \d+\+ libraries", text).group(0))
    readme = http("https://raw.githubusercontent.com/RavSinghChandan/RavSinghChandan/main/README.md").decode()
    print("   live profile README has the new count:", f"{merged} merged pull requests across {libs} libraries" in readme)
    if not ok:
        sys.exit("VERIFY FAILED: the live bundle is stale. Re-run the alias step (see UPDATE_RUNBOOK.md).")


# ── maintainer feedback (read-only, compact) ──────────────────────────────────────────────
def _feedback(it, since):
    repo = it["repository_url"].split("repos/")[1]
    n = it["number"]
    rows = set()
    for path, when in ((f"repos/{repo}/issues/{n}/comments", "created_at"),
                       (f"repos/{repo}/pulls/{n}/reviews", "submitted_at"),
                       (f"repos/{repo}/pulls/{n}/comments", "created_at")):
        for c in gh(path, per_page=100) or []:
            u = c["user"]
            if u["login"] == ME or u["type"] == "Bot" or u["login"] in NOISE or (c.get(when) or "") < since:
                continue
            if not (c.get("body") or "").strip() and c.get("state") in ("COMMENTED", ""):
                continue
            rows.add((c[when][:16], u["login"], c.get("state", ""), re.sub(r"\s+", " ", c.get("body") or "")[:150]))
    return [f"{repo}#{n} {w} {who} {st} | {t}" for w, who, st, t in sorted(rows)]


def cmd_reviews(a):
    from concurrent.futures import ThreadPoolExecutor
    since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=a.days)).strftime("%Y-%m-%dT%H:%M")
    items = gh("search/issues", q=f"author:{ME} type:pr is:open -user:{ME}", per_page=100)["items"]
    recent = [i for i in items if i["updated_at"] >= since]
    print(f"{len(items)} open PRs, {len(recent)} updated since {since}; feedback from others:")
    with ThreadPoolExecutor(8) as ex:
        for lines in ex.map(lambda i: _feedback(i, since), recent):
            if lines:
                print("\n".join(lines))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("scan").set_defaults(fn=cmd_scan)
    e = sub.add_parser("entry"); e.add_argument("url"); e.set_defaults(fn=cmd_entry)
    r = sub.add_parser("run")
    r.add_argument("--dry-run", action="store_true"); r.add_argument("--no-deploy", action="store_true")
    r.set_defaults(fn=cmd_run)
    v = sub.add_parser("reviews"); v.add_argument("--days", type=int, default=2); v.set_defaults(fn=cmd_reviews)
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
