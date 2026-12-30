import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * Live checks made from the visitor's own browser, shared by the hero's deploy
 * line and the live proof panel: the production API's health, and the merged
 * PR count, latest merge and last push straight from GitHub. Every request is
 * logged with its real status code and timing so the page can show its working.
 */
export type CheckState = 'checking' | 'ok' | 'slow' | 'down';
export interface Merge { title: string; repo: string; number: number; url: string; at: string; }
export interface RequestLog { label: string; status: number | 'cache' | 'error'; ms: number; }
export interface OpenPr { title: string; repo: string; number: number; url: string; at: string; }

const API_HEALTH = 'https://astro-intel-api.onrender.com/health';
/** Every live product's health endpoint, keyed by project number. Aura's is API_HEALTH above. */
const PRODUCT_HEALTH: Record<string, { url: string; label: string; cors: boolean }> = {
  '08': { url: 'https://aaina-api.onrender.com/api/health', label: 'Aaina', cors: false },
  '09': { url: 'https://poultry-360.onrender.com/api/health', label: 'Poultry 360', cors: true },
};
/**
 * The GitHub search for merged PRs in the given repositories. The live map passes
 * the repositories of app.ts's `openSource` list, so a newly merged library is
 * counted without a second list to keep in step (a hand-kept list missed tox and
 * mistune and showed 114 for 116).
 */
export function ghQuery(repos: Iterable<string>): string {
  const unique = [...new Set(repos)].sort();
  return 'is:pr author:RavSinghChandan is:merged ' + unique.map(r => `repo:${r}`).join(' ');
}
/** PRs still in review, in other people's repositories (not my own projects). */
const OPEN_QUERY = 'is:pr is:open archived:false author:RavSinghChandan -user:RavSinghChandan';
/**
 * PRs a maintainer landed by pushing the commits to main themselves, so GitHub
 * shows them as "closed", not "merged", and the search above never finds them.
 * Each one is confirmed by the maintainer's closing comment on the PR.
 */
export const MANUALLY_MERGED = [
  'facelessuser/soupsieve#362', // facelessuser: "I manually merged your fix locally and pushed it"
  'pikepdf/pikepdf#749',        // jbarlow83: "merged to main as 6beda634"
  'pikepdf/pikepdf#750',        // jbarlow83: "merged to main as 65519f80"
  'JoshData/python-email-validator#183', // landed as commit 4ac100e; the repo has since disabled PRs
];
/** GitHub owners counted as Google, Google Cloud, Meta, AWS and Hugging Face. Same list as github-profile/tools/refresh_bigtech.py. */
export const BIG_TECH_OWNERS: Record<string, string[]> = {
  google: ['google', 'google-deepmind', 'google-research', 'googleapis', 'jax-ml', 'abseil', 'tensorflow'],
  googlecloud: ['googlecloudplatform'],
  meta: ['facebookresearch', 'facebook', 'meta-llama', 'meta-pytorch', 'meta'],
  aws: ['aws', 'awslabs', 'aws-samples', 'amazon-science', 'boto'],
  huggingface: ['huggingface'],
};
const CACHE_KEY = 'live-proof-v14';
const CACHE_MS = 15 * 60_000;

@Injectable({ providedIn: 'root' })
export class LiveStatus {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly apiState = signal<CheckState>('checking');
  readonly apiMs = signal(0);
  readonly ghState = signal<CheckState>('checking');
  readonly liveCount = signal<number | null>(null);
  readonly latest = signal<Merge | null>(null);
  readonly lastPush = signal<{ repo: string; at: string } | null>(null);
  readonly openCount = signal<number | null>(null);
  readonly openPrs = signal<OpenPr[]>([]);
  /** Exact count of my open PRs in Google and in Meta repositories (the list above holds only the newest 12). */
  readonly openBigTech = signal<Record<string, number>>({});
  readonly checkedAt = signal<number | null>(null);
  readonly busy = signal(false);
  readonly apiLog = signal<RequestLog | null>(null);
  readonly searchLog = signal<RequestLog | null>(null);
  readonly eventsLog = signal<RequestLog | null>(null);
  readonly now = signal(Date.now());
  private readonly products = signal<Record<string, { state: CheckState; ms: number }>>({});
  private started = false;

  readonly checkedLabel = computed(() => {
    const t = this.checkedAt();
    if (t === null) return 'checking…';
    const s = Math.max(0, Math.round((this.now() - t) / 1000));
    return s < 5 ? 'checked just now' : s < 60 ? `checked ${s}s ago` : `checked ${Math.round(s / 60)} min ago`;
  });

  /** The search the GitHub count runs. App sets it from the curated PR list. */
  query = ghQuery([]);

  /** Count merged PRs in these repositories. Called by App before any check starts. */
  setRepos(repos: Iterable<string>) {
    this.query = ghQuery(repos);
  }

  /** Runs once per page, however many components ask. */
  start() {
    if (!this.browser || this.started) return;
    this.started = true;
    setInterval(() => this.now.set(Date.now()), 5000);
    this.refresh(true);
  }

  async refresh(useCache = false) {
    if (!this.browser || this.busy()) return;
    this.busy.set(true);
    await Promise.all([this.checkApi(), this.checkGitHub(useCache), ...Object.keys(PRODUCT_HEALTH).map(n => this.checkProduct(n))]);
    this.checkedAt.set(Date.now());
    this.now.set(Date.now());
    this.busy.set(false);
  }

  ago(iso: string): string {
    const s = (this.now() - new Date(iso).getTime()) / 1000;
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    const d = Math.round(s / 86400);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }

  private async timed(url: string, init?: RequestInit): Promise<{ r: Response | null; ms: number }> {
    const t0 = performance.now();
    try {
      const r = await fetch(url, init);
      return { r, ms: Math.round(performance.now() - t0) };
    } catch {
      return { r: null, ms: Math.round(performance.now() - t0) };
    }
  }

  private async checkApi() {
    this.apiState.set('checking');
    this.apiLog.set(null);
    let r: Response | null = null, ms = 0;
    for (let attempt = 0; attempt < 2; attempt++) {              // one retry: hosting edges blip now and then
      if (attempt) await new Promise(res => setTimeout(res, 2000));
      const ctrl = new AbortController();
      const kill = setTimeout(() => ctrl.abort(), 45000);        // a free-tier API can take ~30 s to wake
      ({ r, ms } = await this.timed(API_HEALTH, { signal: ctrl.signal, cache: 'no-store' }));
      clearTimeout(kill);
      if (r?.ok) break;
    }
    const body = r ? await r.json().catch(() => ({})) : {};
    this.apiMs.set(ms);
    this.apiLog.set({ label: 'GET aurawithrav API /health', status: r ? r.status : 'error', ms });
    this.apiState.set(r?.ok && body?.status === 'ok' ? (ms > 8000 ? 'slow' : 'ok') : 'down');
  }

  /** One product's live state; Aura uses the main API check so the hero and its card agree. */
  stateOf(num: string): { state: CheckState; ms: number } {
    if (num === '01') return { state: this.apiState(), ms: this.apiMs() };
    return this.products()[num] ?? { state: 'checking', ms: 0 };
  }

  private async checkProduct(num: string) {
    const { url, cors } = PRODUCT_HEALTH[num];
    const set = (state: CheckState, ms: number) => this.products.update(m => ({ ...m, [num]: { state, ms } }));
    set('checking', 0);
    let r: Response | null = null, ms = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise(res => setTimeout(res, 2000));
      const ctrl = new AbortController();
      const kill = setTimeout(() => ctrl.abort(), 45000);
      // An API that only allows its own site still answers; no-cors proves it is up without reading the body.
      ({ r, ms } = await this.timed(url, { signal: ctrl.signal, cache: 'no-store', mode: cors ? 'cors' : 'no-cors' }));
      clearTimeout(kill);
      if (r && (r.ok || r.type === 'opaque')) break;
    }
    const up = !!r && (r.type === 'opaque' || (r.ok && (await r.json().catch(() => ({})))?.status === 'ok'));
    set(up ? (ms > 8000 ? 'slow' : 'ok') : 'down', ms);
  }

  private async checkGitHub(useCache: boolean) {
    this.ghState.set('checking');
    this.searchLog.set(null);
    this.eventsLog.set(null);
    // GitHub allows anonymous visitors 60 calls an hour, so keep the result for 15
    // minutes across tabs and visits unless the visitor asks to check again.
    const cached = this.readCache();
    if (useCache) {
      try {
        const c = cached;
        if (c && c.q === this.query && Date.now() - c.t < CACHE_MS) {
          this.apply(c);
          this.searchLog.set({ label: 'GET api.github.com/search/issues', status: 'cache', ms: 0 });
          this.eventsLog.set({ label: 'GET api.github.com/users/…/events', status: 'cache', ms: 0 });
          this.ghState.set('ok');
          return;
        }
      } catch { /* storage unavailable */ }
    }
    const h = { headers: { Accept: 'application/vnd.github+json' } };
    const btKeys = Object.keys(BIG_TECH_OWNERS);
    const [search, events, open, ...btOpen] = await Promise.all([
      this.timed(`https://api.github.com/search/issues?q=${encodeURIComponent(this.query)}&sort=updated&per_page=20`, h),
      this.timed('https://api.github.com/users/RavSinghChandan/events/public?per_page=30', h),
      this.timed(`https://api.github.com/search/issues?q=${encodeURIComponent(OPEN_QUERY)}&sort=created&order=desc&per_page=12`, h),
      ...btKeys.map(k => this.timed(`https://api.github.com/search/issues?q=${encodeURIComponent(OPEN_QUERY + ' ' + BIG_TECH_OWNERS[k].map(w => `org:${w}`).join(' '))}&per_page=1`, h)),
    ]);
    this.searchLog.set({ label: 'GET api.github.com/search/issues', status: search.r ? search.r.status : 'error', ms: search.ms });
    this.eventsLog.set({ label: 'GET api.github.com/users/…/events', status: events.r ? events.r.status : 'error', ms: events.ms });
    if (!search.r?.ok) {
      if (cached && cached.q === this.query) this.apply(cached);  // last known values, labelled as such
      this.ghState.set('down');
      return;
    }
    try {
      const s = await search.r.json();
      const items: any[] = s.items ?? [];
      const top = items.filter(i => i.closed_at).sort((a, b) => b.closed_at.localeCompare(a.closed_at))[0];
      const ev: any[] = events.r?.ok ? await events.r.json() : [];
      const push = ev.find(e => e.type === 'PushEvent');
      const o = open.r?.ok ? await open.r.json() : null;
      const openBigTech: Record<string, number> = { ...(cached?.openBigTech ?? {}) };
      for (let i = 0; i < btKeys.length; i++) {
        const r = btOpen[i].r;
        if (r?.ok) openBigTech[btKeys[i]] = (await r.json()).total_count as number;
      }
      const data = {
        t: Date.now(),
        q: this.query,
        count: (s.total_count as number) + MANUALLY_MERGED.length,
        latest: top ? {
          title: top.title.replace(/^[A-Z]{2,5}:\s*/, ''), repo: top.repository_url.split('/').slice(-2).join('/'),
          number: top.number, url: top.html_url, at: top.closed_at,
        } : null,
        push: push ? { repo: push.repo.name, at: push.created_at } : (cached?.push ?? null),
        openCount: o ? (o.total_count as number) : (cached?.openCount ?? null),
        openPrs: o ? (o.items ?? []).map((i: any) => ({
          title: i.title.replace(/^[A-Z]{2,5}:\s*/, ''), repo: i.repository_url.split('/').slice(-2).join('/'),
          number: i.number, url: i.html_url, at: i.created_at,
        })) : (cached?.openPrs ?? []),
        openBigTech,
      };
      this.apply(data);
      this.ghState.set('ok');
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
    } catch {
      this.ghState.set('down');
    }
  }

  private readCache(): { t: number; q?: string; count: number; latest: Merge | null; push: { repo: string; at: string } | null; openCount?: number | null; openPrs?: OpenPr[]; openBigTech?: Record<string, number> } | null {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; }
  }

  private apply(d: { count: number; latest: Merge | null; push: { repo: string; at: string } | null; openCount?: number | null; openPrs?: OpenPr[]; openBigTech?: Record<string, number> }) {
    this.liveCount.set(d.count);
    this.latest.set(d.latest);
    this.lastPush.set(d.push);
    this.openCount.set(d.openCount ?? null);
    this.openPrs.set(d.openPrs ?? []);
    this.openBigTech.set(d.openBigTech ?? {});
  }

  /** GitHub's own list of my open PRs in other people's repositories. */
  readonly openSearchUrl = 'https://github.com/pulls?q=' + encodeURIComponent(OPEN_QUERY);
}
