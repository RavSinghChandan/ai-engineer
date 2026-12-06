# "Update my portfolio and GitHub": the 1-minute runbook

Chandan asks for this about three times a day. Do NOT scan the project. Run the script.

## The command
```
python3 portfolio-app/scripts/oss_sync.py scan            # read-only: how many new merges?
python3 portfolio-app/scripts/oss_sync.py run             # everything, end to end (about 1 minute)
```
`run` stops with "Nothing new" if there is nothing to do. Flags: `--dry-run` (edit + build only),
`--no-deploy` (commit and push only).

## What `run` does (so nobody has to read the code)
1. Finds merged PRs not yet in `openSource` (app.ts); ignores the 2022 college repos.
2. Adds one entry per PR at the top of `openSource` (repo, logo, org, stars, title, desc, pr, merged).
   A new library gets its logo from the owner's avatar into `public/<name>-logo.jpg`.
3. `npm run profile:cv`: derived.json, SEO block in index.html, both CV .tex and the CV PDF (must stay one page).
4. github-profile: `MERGED, LIBS, MONTHS` in `tools/gen_profile_extra.py`, regenerates `assets/oss-stats.svg`,
   fixes the README alt text.
5. Builds the Angular app, commits exact files in both repos, pushes (portfolio `light-ui`, profile `main`).
6. `vercel deploy --prod`, re-points BOTH pinned aliases, then verifies: live bundle has the newest PR,
   live CV says the new count, live profile README has the new count.

## After `run`: the model's part (the only part that needs thinking)
- Read the generated descriptions once (they come from the PR body; a code-sample PR falls back to the title).
  Reword any that read badly and re-run `run` is NOT needed: edit app.ts, build, deploy by hand.
- Standing rule: N merged or approved in a repo means N new PRs in that same repo, same day.
- Feedback: `python3 portfolio-app/scripts/oss_sync.py reviews --days 2` prints only new maintainer comments (6 s).

## If something fails
- Stale live site: the alias was not re-pointed. `npx vercel alias set <deployment-url> <alias>` for both aliases
  (chandan-kumar-ai-engineer.vercel.app, chandankumar-engineer.vercel.app). The CDN can lag a few seconds.
- Count off by one: college PRs are excluded in `IGNORE_REPOS` at the top of the script.
- `npm`/`npx` not found: the script picks the newest `~/.nvm/versions/node/v*`.
