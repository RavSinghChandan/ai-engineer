import { initNeuralBackdrop } from './nn-bg';
import { Component, OnInit, signal, computed, HostListener, ElementRef, QueryList, ViewChildren, AfterViewInit, PLATFORM_ID, Inject, ViewChild, inject } from '@angular/core';
import { isPlatformBrowser, CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ChatService } from './chat.service';
import { CkGuide } from './ck-guide';
import { CkJourney } from './ck-journey';
import { LiveMap } from './live-map';
import { Magnetic } from './magnetic';
import { ProofViz, REPO_COLOR } from './proof-viz';
import { HeroBlueprint } from './hero-blueprint';
import { DesignMode } from './design-mode';
import { CityLights, CycleRows, ScrollFill } from './motion';
import { ProjectReel } from './project-reel';
import { BIG_TECH_OWNERS, LiveStatus } from './live-status.service';
import { PROFILE, FACTS, CLAIMS, makeProfile } from './profile';

/** The live products come from profile.json, so a URL is written in one place. */
const productUrl = (name: string): string => PROFILE.products.find(p => p.name === name)!.url;
const productHost = (name: string): string => productUrl(name).replace(/^https?:\/\//, '').replace(/\/$/, '');

/** A node in the interactive knowledge graph. */
interface GraphNode {
  id: string;
  label: string;
  kind: 'system' | 'tech' | 'oss' | 'work' | 'practice';
  detail: string;
  url?: string;
  /** Element id the node scrolls to when clicked (a project card or a section). */
  target?: string;
}

/** Runtime physics state for a graph node. */
interface GraphBody extends GraphNode {
  x: number; y: number;   // position
  vx: number; vy: number; // velocity
  r: number;              // radius
  pinned: boolean;
}

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule, LiveMap, Magnetic, ProofViz, HeroBlueprint, CycleRows, ScrollFill, CityLights, ProjectReel, CkGuide, CkJourney, DesignMode],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit, AfterViewInit {

  // Dark by default; the nav toggle switches to light and remembers the choice.
  theme = signal<'dark' | 'light'>('dark');
  typedText = signal('');
  scrolled = signal(false);
  mobileNavOpen = signal(false);
  scrollProgress = signal(0);       // 0–100, drives the top progress bar
  activeSection = signal('');       // current section id for nav highlight
  showBackToTop = signal(false);    // show back-to-top button after 40% scroll

  toggleMobileNav() { this.mobileNavOpen.update(v => !v); }
  closeMobileNav() { this.mobileNavOpen.set(false); }
  /** The CV dropdown in the top bar: India (default), UK, Europe. */
  cvMenuOpen = signal(false);
  toggleCvMenu() { this.cvMenuOpen.update(v => !v); }
  closeCvMenu() { this.cvMenuOpen.set(false); }
  @HostListener('document:click') onDocClick() { this.cvMenuOpen.set(false); }

  // ── Project tag filtering — Optimisation ─────────────────────────────────
  // Lets visitors filter projects by tech stack tag with a single click.
  // Builds the unique tag list lazily on first access so no maintenance overhead.
  activeTagFilter = signal<string | null>(null);
  tagsExpanded = signal(false);
  readonly tagPreviewCount = 10;

  /** Tags shared by the most projects first; the rest sit behind "+N more". */
  get visibleFilterTags(): string[] {
    const count = (tag: string) =>
      this.projects.filter(p => p.tags.some(t => t.label.toLowerCase() === tag.toLowerCase())).length;
    const ranked = [...this.filterTags].sort((a, b) => count(b) - count(a));
    if (this.tagsExpanded()) return ranked;
    const top = ranked.slice(0, this.tagPreviewCount);
    const active = this.activeTagFilter();
    return active && !top.includes(active) ? [...top, active] : top;
  }

  get filterTags(): string[] {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const project of this.projects) {
      for (const t of project.tags) {
        const norm = t.label.toLowerCase();
        if (!seen.has(norm)) {
          seen.add(norm);
          tags.push(t.label);
        }
      }
    }
    return tags;
  }

  get filteredProjects() {
    const tag = this.activeTagFilter();
    if (!tag) return this.projects;
    const norm = tag.toLowerCase();
    return this.projects.filter(p =>
      p.tags.some(t => t.label.toLowerCase() === norm)
    );
  }

  setTagFilter(tag: string | null) {
    this.activeTagFilter.set(tag === this.activeTagFilter() ? null : tag);
    this.projPage.set(1);
  }

  clearTagFilter() {
    this.activeTagFilter.set(null);
    this.projPage.set(1);
  }

  // ── Projects browser: sort + paginate, same pattern as open source ──────
  //    Each project card is long (challenges + screenshots), so one per page.
  readonly projPageSize = 1;
  /** Flagship order: Aura with Rav (AstroIntel) first, then Bench Resource Optimizer. */
  private readonly featuredOrder = ['01', '02', '08', '09', '05', '06', '03', '04', '07'];
  isFlagship(num: string): boolean { return this.featuredOrder.indexOf(num) < 4; }
  projSort = signal<'featured' | 'newest' | 'oldest' | 'az' | 'tests'>('featured');
  projPage = signal(1);

  private projTests(p: { tags: { label: string }[] }): number {
    const t = p.tags.find(x => /\d+\s+Tests/i.test(x.label));
    return t ? parseInt(t.label, 10) : 0;
  }

  get sortedProjects() {
    const rows = [...this.filteredProjects];
    switch (this.projSort()) {
      case 'featured': return rows.sort((a, b) => this.featuredOrder.indexOf(a.num) - this.featuredOrder.indexOf(b.num));
      case 'oldest': return rows.sort((a, b) => a.num.localeCompare(b.num));
      case 'az':     return rows.sort((a, b) => a.title.localeCompare(b.title));
      case 'tests':  return rows.sort((a, b) => this.projTests(b) - this.projTests(a) || b.num.localeCompare(a.num));
      default:       return rows.sort((a, b) => b.num.localeCompare(a.num));
    }
  }

  get projTotalPages(): number {
    return Math.max(1, Math.ceil(this.filteredProjects.length / this.projPageSize));
  }

  get visibleProjects() {
    const page = Math.min(this.projPage(), this.projTotalPages);
    const start = (page - 1) * this.projPageSize;
    return this.sortedProjects.slice(start, start + this.projPageSize);
  }

  get projPageNumbers(): number[] {
    return Array.from({ length: this.projTotalPages }, (_, i) => i + 1);
  }

  get projRangeLabel(): string {
    const total = this.filteredProjects.length;
    if (!total) return 'No matches';
    const page = Math.min(this.projPage(), this.projTotalPages);
    return `Project ${page} of ${total}`;
  }

  /** "aurawithrav.com" from a URL. */
  hostOf(u: string): string { return u.replace(/^https?:\/\//, '').replace(/\/$/, ''); }
  /** "@ai_with_rav" from a profile URL such as https://www.instagram.com/ai_with_rav/ */
  handleOf(u: string): string { const h = u.replace(/\/$/, '').split('/').pop() ?? ''; return h.startsWith('@') ? h : '@' + h; }

  /** "rav-chandan-kumar-singh" from https://www.linkedin.com/in/rav-chandan-kumar-singh-767374315/ (drops the numeric id). */
  slugOf(u: string): string { return (u.replace(/\/$/, '').split('/').pop() ?? '').replace(/-\d+$/, ''); }
  /** The line under the name on the welcome card. */
  readonly journeyRole = `${PROFILE.role.displayRole} · ${PROFILE.role.team}, ${PROFILE.role.employer.split(' ')[0]}`;

  /** Every project in the flagship order, for the directory next to the constellation. */
  get projectDirectory() {
    return [...this.projects].sort((a, b) => this.featuredOrder.indexOf(a.num) - this.featuredOrder.indexOf(b.num));
  }
  get liveProjectCount(): number { return this.projects.filter(p => p.inProduction).length; }

  /** Show one project from the directory: clear the filter, use the flagship order, scroll to the card. */
  openProject(num: string): void {
    this.activeTagFilter.set(null);
    this.projSort.set('featured');
    const idx = this.projectDirectory.findIndex(p => p.num === num);
    this.projPage.set(idx < 0 ? 1 : idx + 1);
    setTimeout(() => document.getElementById('project-' + num)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  setProjSort(sort: 'featured' | 'newest' | 'oldest' | 'az' | 'tests'): void {
    this.projSort.set(sort);
    this.projPage.set(1);
  }

  goProjPage(n: number): void {
    this.projPage.set(Math.min(Math.max(1, n), this.projTotalPages));
    document.getElementById('projects')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }



  @ViewChildren('fadeEl') fadeEls!: QueryList<ElementRef>;

  private typingLines = [
    'Multi-Agent Orchestration with LangGraph',
    'Hybrid RAG: FAISS + BM25 + HyDE + CRAG',
    'G1–G5 production guardrails, built and running',
    'SSE Streaming · Kafka · Redis · JWT Auth',
    `${FACTS.tests.total} tests passing in under ${FACTS.tests.seconds} s`,
  ];
  private li = 0; private ci = 0; private deleting = false;

  projects = [
    {
      num: '01', accent: 'purple',
      liveUrl: productUrl('Aura with Rav'),
      inProduction: true,
      title: 'Aura with Rav',
      subtitle: `Live · ${productHost('Aura with Rav')}`,
      story: [
        { k: 'Problem', v: 'People want numerology and astrology readings in plain language, without jargon, and they want to ask their own questions.' },
        { k: 'Constraint', v: 'It is a public product: real sign-ups, untrusted input, AI cost and speed, and readings that must not make up facts.' },
        { k: 'Decision', v: 'Angular on Vercel, and a Docker FastAPI + LangGraph backend on Render. Every reading passes security checks, expert agents, a fact check, a grammar check and a human approval before release.' },
        { k: 'Result', v: `Live at ${productHost('Aura with Rav')} on its own domain, with HTTPS, sign-up and health monitoring. I own it end to end, from the first idea to keeping it running.` },
      ],
      desc: `${FACTS.agents.inGraph} AI agents write a personal reading in ${FACTS.languages.aura} Indian languages.`,
      github: PROFILE.links.github,
      tags: [
        { label: 'Python', cls: 'tag-purple' }, { label: 'FastAPI', cls: 'tag-purple' },
        { label: 'LangGraph', cls: 'tag-purple' }, { label: 'DeepSeek LLM', cls: 'tag-purple' },
        { label: 'Multi-Agent', cls: 'tag-purple' }, { label: 'Angular 17', cls: 'tag-cyan' },
        { label: 'JWT Auth', cls: 'tag-green' }, { label: `${FACTS.tests.aura} Tests`, cls: 'tag-amber' }, { label: 'G1–G5 Guardrails', cls: 'tag-red' },
      ],
      challenges: [
        { p: `${FACTS.agents.inGraph} agents working together without conflicts`, s: 'LangGraph runs the agents as a graph: each agent is a node, and the edges decide what runs next' },
        { p: 'Multi-tenant SaaS — 3 roles (USER / ADMIN / SUPERADMIN)', s: 'JWT Bearer + X-API-Key dual auth, role-based route guards, 76 auth tests' },
        { p: 'Finding the right facts for spiritual questions', s: 'Hybrid RAG with multi-query expansion, so unclear questions still find the right facts' },
        { p: 'The AI making things up in sensitive predictions', s: 'G1–G5 guardrails: rate limit, injection detection, PII filter, faithfulness gate' },
        { p: `Reports in ${FACTS.languages.aura} Indian languages`, s: 'Language-aware prompt templating + dynamic PDF rendering per locale' },
        { p: 'Reliable tests that do not call the real LLM', s: `${FACTS.tests.aura} tests that finish in seconds, not minutes. They cover the full stack with a mock LLM and never fail at random` },
      ],
      permissions: {
        source: 'fde/config.py → PERMISSION_MATRIX, checked by fde/permissions.py',
        note: 'Default deny: anything not granted is refused, and every check is counted and logged. No agent can read a customer\'s email, phone or sign-in data.',
        rows: [
          { who: 'Question agent', human: false, read: ['user question'], create: ['normalized questions'], update: [], approve: [] },
          { who: '5 domain agents', human: false, detail: 'astrology, numerology, palmistry, tarot, vastu', read: ['birth profile', 'normalized questions', 'module inputs'], create: ['domain readings'], update: [], approve: [] },
          { who: 'Meta agent', human: false, detail: 'never sees raw birth details', read: ['domain readings'], create: ['consolidated insights'], update: [], approve: [] },
          { who: 'Remedy agent', human: false, read: ['consolidated insights'], create: ['remedies'], update: [], approve: [] },
          { who: 'Admin review agent', human: false, read: ['consolidated insights', 'remedies', 'past corrections'], create: ['review draft'], update: [], approve: [] },
          { who: 'Holistic agent', human: false, detail: 'the 14-chapter 360° report', read: ['birth profile'], create: ['review draft'], update: [], approve: [] },
          { who: 'Report agent', human: false, read: ['review draft', 'remedies'], create: ['final report'], update: [], approve: [], gate: 'final report needs a human first' },
          { who: 'Grammar agent', human: false, detail: 'wording only, may not change facts', read: ['final report'], create: [], update: ['final report'], approve: [] },
          { who: 'Translation agent', human: false, read: ['final report'], create: ['translated report'], update: [], approve: [] },
          { who: 'Human reviewer', human: true, read: ['everything'], create: ['past corrections'], update: ['review draft', 'final report'], approve: ['final report'] },
        ],
      },
      imgSrc: 'project-aura.png',
    },
    {
      num: '08', accent: 'green',
      liveUrl: productUrl('Aaina'),
      inProduction: true,
      title: 'Aaina',
      subtitle: `Live · ${productHost('Aaina')}`,
      story: [
        { k: 'Problem', v: 'Salons pick haircuts by guesswork, and customers cannot picture a cut on their own face before it is done.' },
        { k: 'Constraint', v: 'A public app on free hosting: unknown visitors using a paid AI key, photo privacy, no GPU, and a server that sleeps when idle.' },
        { k: 'Decision', v: 'Angular on Vercel, and a Docker FastAPI backend on Render. Seven agents run as a YAML-defined DAG with schema checks and rule-based fallbacks. Face shape is measured on the phone. Salons register, I approve them, and they sign in with a signed tenant key.' },
        { k: 'Result', v: `Live at ${productHost('Aaina')} in ${FACTS.languages.aaina} languages. Tests against the live model found that it ignored a customer\'s dislikes in 3 of 15 consultations. The code now enforces that rule, and every check passes at 100% on each build.` },
      ],
      desc: 'AI mirror for salons: one selfie, three haircuts, a care plan.',
      github: PROFILE.links.github,
      tags: [
        { label: 'Python', cls: 'tag-green' }, { label: 'FastAPI', cls: 'tag-green' },
        { label: 'DeepSeek LLM', cls: 'tag-green' }, { label: 'Agent DAG harness', cls: 'tag-green' },
        { label: 'Angular 21', cls: 'tag-cyan' }, { label: 'MediaPipe on-device', cls: 'tag-cyan' },
        { label: 'Docker + Render', cls: 'tag-amber' }, { label: 'Multi-tenant auth', cls: 'tag-red' }, { label: 'Evals in CI', cls: 'tag-red' }, { label: '55 Tests', cls: 'tag-amber' },
      ],
      challenges: [
        { p: 'New features without touching core code', s: 'Agents, workflows and the intake form are YAML manifests; the engine runs any DAG in parallel' },
        { p: 'An LLM recommending cuts that do not exist', s: 'Answers are grounded in a style catalog with an audience filter, schema-checked, and fall back to rules' },
        { p: 'The model ignoring "never give me a fade"', s: 'Live evals caught it in 20% of answers; the catalog is now narrowed to what the customer allows before the model sees it, checked after, with one repair retry: 100%' },
        { p: 'Knowing how the agents behave in production', s: 'Ops panel: per agent step, how often the AI answer was kept, repaired or replaced, with p50 / p95 latency' },
        { p: 'The text model cannot see the photo', s: 'Face shape, hair color, length and beard are measured on the phone with MediaPipe and sent as data' },
        { p: 'Many salons on one paid AI key', s: 'Multi-tenant: register, owner approval, HMAC-signed tenant key + username; each salon isolated; daily caps; fails closed' },
        { p: 'Photo privacy for real customers', s: 'Explicit consent, measurement on the device, and the photo is never stored on the server' },
        { p: 'Free hosting that sleeps when idle', s: 'The app wakes the API as soon as someone lands, so it is ready by the last step' },
      ],
      imgSrc: 'project-aaina.png',
    },
    {
      num: '09', accent: 'amber',
      liveUrl: productUrl('Poultry 360'),
      inProduction: true,
      title: 'Poultry 360',
      subtitle: `Live · ${productHost('Poultry 360')}`,
      story: [
        { k: 'Problem', v: 'Small poultry farmers in India count birds by hand, guess the feed, and get advice that is not in their language and has no source.' },
        { k: 'Constraint', v: 'Farmers use cheap phones in a shed and read Bengali or Hindi. The app is public, on free hosting, with a CPU-only vision model and a paid AI key.' },
        { k: 'Decision', v: 'One Docker image on Render: FastAPI serves the API and the Angular app. A YOLO11 ONNX model counts birds from a photo or video on the CPU. Every feed number comes from a published table, and the AI only explains it. Farms register, I approve them, and they sign in with a signed tenant key.' },
        { k: 'Result', v: `Live at ${productHost('Poultry 360')} in ${FACTS.languages.poultry} Indian languages, with read-aloud. Tests on 40 farmer questions found that problem reports in Hinglish went to the wrong place (only 5 of 13 were right). I fixed that to 100%, and raised the guard against made-up feed numbers from ${FACTS.latency.beforeSeconds}% to 100%.` },
      ],
      desc: 'AI farm assistant: flock count, feed plans, health checks.',
      github: `${PROFILE.links.github}/poultry-360`,
      tags: [
        { label: 'Python', cls: 'tag-amber' }, { label: 'FastAPI', cls: 'tag-amber' },
        { label: 'YOLO11 ONNX vision', cls: 'tag-amber' }, { label: 'DeepSeek LLM', cls: 'tag-green' },
        { label: 'Angular 17', cls: 'tag-cyan' }, { label: `${FACTS.languages.poultry} Indian languages`, cls: 'tag-cyan' },
        { label: 'Docker + Render', cls: 'tag-amber' }, { label: 'Multi-tenant auth', cls: 'tag-red' }, { label: 'Evals in CI', cls: 'tag-red' }, { label: '230 Tests', cls: 'tag-amber' },
      ],
      challenges: [
        { p: 'An AI telling a farmer a wrong feed number', s: 'Numbers come only from NRC and BIS tables with the source shown; the LLM explains them and never originates one' },
        { p: 'Counting birds without a GPU', s: 'YOLO11n exported to ONNX runs on the CPU in one 630 MB image; video samples frames and reports the best one' },
        { p: 'A count from the model that people trust blindly', s: 'Every bird is boxed as clear or uncertain, a likely range is shown, and the farmer confirms the number that is recorded' },
        { p: 'Farmers who do not read English', s: `${FACTS.languages.poultry} Indian languages with read-aloud and picture-first screens; English first, each language falls back cleanly` },
        { p: 'Farmers texting in Hinglish', s: 'A router eval on English, Hindi and Hinglish questions runs in CI; it caught sick-flock reports sent to the chart path and fixed them' },
        { p: 'Many farms on one paid AI key and CPU', s: 'Multi-tenant: register, owner approval, HMAC-signed tenant key; daily caps per farm, per network and overall; fails closed on deploy' },
        { p: 'Free hosting that sleeps when idle', s: 'One-click sign-in link keeps retrying while the server wakes, and approved farms survive restarts with no database' },
      ],
      imgSrc: 'project-poultry.png',
    },
    {
      num: '02', accent: 'amber',
      liveUrl: 'demo',
      title: 'Bench Resource Optimizer',
      subtitle: 'Enterprise HR',
      story: [
        { k: 'Problem', v: 'Skilled engineers sit idle between projects (on the "bench"), while projects struggle to find people with the right skills.' },
        { k: 'Constraint', v: 'Skills are vague, CVs cannot be trusted, and every AI call adds delay, cost and a chance of failure.' },
        { k: 'Decision', v: 'Hybrid RAG (FAISS + BM25, HyDE, CRAG) with multi-agent planning, Redis caching, Kafka, SSE streaming and G1–G5 guardrails.' },
        { k: 'Result', v: `${FACTS.tests.bench} tests · semantic caching · circuit breakers · injection detection · live streaming · memory that survives restarts.` },
      ],
      desc: 'Matches idle engineers to open roles and plans their upskilling.',
      github: PROFILE.links.github,
      tags: [
        { label: 'Python', cls: 'tag-amber' }, { label: 'FastAPI', cls: 'tag-amber' },
        { label: 'FAISS + BM25', cls: 'tag-amber' }, { label: 'HyDE + CRAG', cls: 'tag-amber' },
        { label: 'Kafka', cls: 'tag-cyan' }, { label: 'Redis', cls: 'tag-cyan' },
        { label: 'Angular 17', cls: 'tag-cyan' }, { label: 'SQLite WAL', cls: 'tag-green' },
        { label: 'SSE Streaming', cls: 'tag-green' }, { label: `${FACTS.tests.bench} Tests`, cls: 'tag-amber' },
      ],
      challenges: [
        { p: 'Accurate skill-to-role matching at scale', s: 'FAISS + BM25 + RRF + HyDE + CRAG + cross-encoder reranker — full hybrid stack' },
        { p: 'Repeated LLM calls drive up cost and delay', s: 'Semantic cache L1 (exact <1ms) + L2 (cosine ≥ 0.92) backed by Redis' },
        { p: 'CV text cannot be trusted and may hide attacks', s: 'G2 injection detection scans every CV before any LLM call reaches the model' },
        { p: 'One failing agent makes users wait until they time out', s: 'Circuit breaker: 5 failures → opens → graceful fallback in milliseconds' },
        { p: 'Agent memory is lost on every server restart', s: 'Write-through episodic memory to SQLite WAL — survives restarts' },
        { p: 'Slow plan writing freezes the screen', s: 'SSE streaming — Angular EventSource renders tokens live, TTFT under 1.5s' },
        { p: 'Role data is stuck in hard-coded JSON', s: 'Admin CRUD API + async FAISS/BM25 rebuild — live updates, zero downtime' },
        { p: 'Testing the whole enterprise stack', s: `${FACTS.tests.bench} tests that finish in seconds, not minutes, with no outside services needed in CI` },
      ],
      permissions: {
        source: 'backend/fde/config.py → PERMISSION_MATRIX, checked by fde/permissions.py',
        note: 'Default deny: anything not granted is refused, and every check is counted and logged. An agent can recommend a person for a role, but only HR decides staffing.',
        rows: [
          { who: 'CV parser agent', human: false, read: ['CV text'], create: ['profile'], update: [], approve: [] },
          { who: 'Role mapping agent', human: false, read: ['profile', 'role catalog', 'search index', 'memory'], create: ['role match'], update: ['memory'], approve: [], gate: 'staffing decision needs HR' },
          { who: 'Planning agent', human: false, read: ['profile', 'role match'], create: ['learning plan'], update: [], approve: [] },
          { who: 'Tracking agent', human: false, detail: 'rule-based', read: ['learning plan', 'progress'], create: [], update: ['progress', 'readiness score', 'memory'], approve: [] },
          { who: 'LLM judge', human: false, detail: 'scores quality, changes nothing else', read: ['role match', 'learning plan', 'evaluation input'], create: ['quality scores'], update: [], approve: [] },
          { who: 'HR admin', human: true, read: ['everything'], create: ['roles', 'staffing decision'], update: ['role catalog', 'search index'], approve: ['staffing decision'] },
        ],
      },
      imgSrc: 'project-bench.png',
    },
    {
      num: '03', accent: 'cyan',
      liveUrl: 'demo',
      title: 'Agentic Growth OS',
      subtitle: 'Marketing agents',
      desc: 'Drag-and-drop AI agents that run marketing campaigns.',
      github: PROFILE.links.github,
      tags: [
        { label: 'Python', cls: 'tag-cyan' }, { label: 'FastAPI', cls: 'tag-cyan' },
        { label: 'LangGraph', cls: 'tag-cyan' }, { label: 'Multi-Agent', cls: 'tag-cyan' },
        { label: 'Learning Engine', cls: 'tag-green' }, { label: 'Angular 17', cls: 'tag-purple' },
        { label: 'SVG Canvas', cls: 'tag-purple' }, { label: 'Feedback Loops', cls: 'tag-amber' },
      ],
      challenges: [
        { p: 'Marketing agents must work together without overwriting shared data', s: 'LangGraph StateGraph — 5 agents as nodes, conditional edges, immutable state mutations' },
        { p: 'The system must get better with every run', s: 'Learning engine: similarity match past campaigns, apply rule-based improvements, log ROI delta' },
        { p: 'Non-technical users need to design agent pipelines by drawing them', s: 'SVG drag-and-drop canvas with animated edges showing live agent data flow' },
        { p: 'Campaign memory must be saved and searchable across runs', s: 'JSON campaign store with similarity matching — retrieves closest past run on new execution' },
      ],
      imgSrc: 'project-agentic.png',
    },
    {
      num: '04', accent: 'amber',
      liveUrl: 'demo',
      title: 'AI Content Factory',
      subtitle: 'YouTube automation',
      desc: 'Topic in, finished YouTube video out. 11 agents.',
      github: `${PROFILE.links.github}/ai-engineer`,
      tags: [
        { label: 'Python', cls: 'tag-amber' }, { label: 'FastAPI', cls: 'tag-amber' },
        { label: 'LangGraph', cls: 'tag-amber' }, { label: 'DeepSeek LLM', cls: 'tag-amber' },
        { label: 'Kokoro TTS (free)', cls: 'tag-green' }, { label: 'FFmpeg', cls: 'tag-green' },
        { label: 'Angular 20', cls: 'tag-cyan' }, { label: 'WebSocket Live', cls: 'tag-cyan' },
        { label: 'Creator Profiles', cls: 'tag-purple' }, { label: 'Zero-Cost Stack', cls: 'tag-red' },
      ],
      challenges: [
        { p: '11 production stages must run as one reliable pipeline', s: 'LangGraph StateGraph — conditional entry (own-script bypasses research/review), review loop with revision budget, per-agent runs persisted with live WebSocket events' },
        { p: 'Voice APIs charge per character, so daily videos get expensive', s: 'Kokoro ONNX neural TTS runs fully on-device: model downloads once (~330MB), unlimited natural narration at ₹0 forever' },
        { p: 'Plain slide videos bore viewers', s: 'LLM designs a content-specific diagram for every slide (flow / steps / pillars / comparison) from that slide\'s own words — rendered locally with Pillow, synced to narration' },
        { p: 'The creator is hard-coded into the pipeline', s: 'Creator Profiles: per-person voice + avatar + photo, selectable per project. In-app training studio records audio/video in the browser — no external dashboards' },
        { p: 'Long renders with zero visibility — did it crash or is it working?', s: 'Every agent event persisted to SQLite AND broadcast over WebSocket — page refresh replays history then continues live, gap-free' },
        { p: 'Thumbnails looked amateur next to real YouTube videos', s: 'LLM designs headline / kicker / colors honoring creator instructions; Pillow composites the creator\'s photo with a soft fade — real CTR-grade thumbnails' },
      ],
      imgSrc: 'project-content-factory.png',
    },
    {
      num: '05', accent: 'green',
      liveUrl: 'https://portfolio-quyi2c8kj-ravsinghchandans-projects.vercel.app',
      title: 'RunbookAI',
      subtitle: 'IT incident response',
      story: [
        { k: 'Problem', v: 'During an outage, engineers need the right commands, in the right order, under pressure.' },
        { k: 'Constraint', v: 'A made-up kubectl command in the middle of an outage is worse than no answer at all.' },
        { k: 'Decision', v: 'No RAG: commands are pulled out once, when a document is added, and returned word for word from SQLite. A NetworkX DAG keeps the steps in a safe order. Internal and official docs are ranked and checked for conflicts.' },
        { k: 'Result', v: 'Zero made-up commands · safe step order · automatic conflict detection · 137 tests.' },
      ],
      desc: 'Incident answers with zero made-up commands.',
      github: `${PROFILE.links.github}/ai-engineer`,
      tags: [
        { label: 'Python', cls: 'tag-green' }, { label: 'FastAPI', cls: 'tag-green' },
        { label: 'LangGraph', cls: 'tag-green' }, { label: 'NetworkX DAG', cls: 'tag-green' },
        { label: 'SQLite WAL', cls: 'tag-cyan' }, { label: 'Angular 21', cls: 'tag-cyan' },
        { label: 'K8s Docs Scraper', cls: 'tag-purple' }, { label: 'Conflict Detection', cls: 'tag-amber' },
        { label: 'RAGless', cls: 'tag-red' }, { label: '137 Tests', cls: 'tag-amber' },
      ],
      challenges: [
        { p: 'An LLM making up kubectl commands during an outage', s: 'RAGless architecture: LLM extracts commands once at ingest, SQL returns them verbatim at query time — commands_source: "database" on every response' },
        { p: 'Step order is lost when documents are split up for RAG', s: 'NetworkX DiGraph built from depends_on links — topological sort guarantees safe execution order every time' },
        { p: 'Engineers do not know whether to follow the company runbook or the official K8s docs', s: 'Three-panel response: Internal (Priority 1) → Combined agreed steps (Priority 2) → Official fallback (Priority 3) — ranked, color-coded and flagged for conflicts' },
        { p: 'Number conflicts between internal and official docs go unnoticed', s: 'Conflict detector scans VALUE_CONFLICT, ORDER_CONFLICT, MISSING_STEP, EXTRA_STEP via regex — populates runbook_conflicts table, surfaced in UI with severity + recommendation' },
        { p: 'Official Kubernetes docs are outside the system', s: 'K8s docs scraper pulls 10 pages from kubernetes/website GitHub raw markdown, LLM extracts steps, stored as source_type=official — 22 total runbooks' },
        { p: 'Engineers run every step one by one, even when some could run together', s: 'NetworkX parallel_groups finds the steps that can run at the same time (for example, Steps 4 and 5) and shows them in the Execution Graph tab' },
      ],
      imgSrc: 'project-runbookai.png',
    },
    {
      num: '06', accent: 'blue',
      liveUrl: 'demo',
      title: 'Universal Agent',
      subtitle: 'Any app, one config',
      story: [
        { k: 'Problem', v: 'Every app needed its own chatbot, so the same agent code was copied across four products.' },
        { k: 'Constraint', v: 'Different stacks (FastAPI, Angular, React, plain HTML), different domains, and no lock-in to one LLM provider.' },
        { k: 'Decision', v: 'One agent core; domain, persona and tools set in YAML; an LLM abstraction layer; SDKs for each frontend.' },
        { k: 'Result', v: 'Build once, configure per domain: one engine serves four apps, and switching LLM providers takes one line of config.' },
      ],
      desc: 'One AI agent that plugs into any app.',
      github: `${PROFILE.links.github}/ai-engineer`,
      tags: [
        { label: 'Python', cls: 'tag-blue' }, { label: 'FastAPI', cls: 'tag-blue' },
        { label: 'LangGraph ReAct', cls: 'tag-blue' }, { label: 'DeepSeek', cls: 'tag-blue' },
        { label: 'Claude / GPT-4', cls: 'tag-purple' }, { label: 'Angular SDK', cls: 'tag-cyan' },
        { label: 'React SDK', cls: 'tag-cyan' }, { label: 'JS Widget', cls: 'tag-cyan' },
        { label: 'YAML Config', cls: 'tag-green' }, { label: '20 Tests', cls: 'tag-amber' },
      ],
      challenges: [
        { p: `Every project needs its own chatbot, so agent code is copied across ${FACTS.apps} apps`, s: 'Single universal agent core — swap domain persona via YAML only. AstroIntel, Bench, RunbookAI, Agentic Growth OS all share the same engine' },
        { p: 'Locked to one LLM provider: switching from GPT-4 to DeepSeek means rewriting code', s: 'LLM abstraction layer: change one line in config.yaml to switch providers. No code changes. Tested with DeepSeek, Claude, GPT-4, Ollama' },
        { p: 'Frontend teams need a chat UI but cannot set up a backend', s: 'JS SDK: one <script> tag in any HTML page. Angular service adapter. React hook + widget. All pointing at the same FastAPI backend' },
        { p: 'The agent needs domain knowledge without a full RAG pipeline', s: 'YAML extra_facts inject structured knowledge directly into system prompt. Optional FAISS knowledge base for heavy document use cases' },
        { p: 'Chat history is lost on every page reload', s: 'Per-session in-process memory store with TTL. Sessions auto-expire, history carried across messages within session' },
        { p: 'Multi-app deployment — each app needs its own persona and tools', s: '5 pre-built configs: astrointel, bench, runbookai, agentic, universal. Each sets name, persona, tools, CORS origins independently' },
      ],
      imgSrc: 'project-universal-agent.png',
    },
    {
      num: '07', accent: 'blue',
      liveUrl: 'https://ai-blueprint-rust.vercel.app',
      title: 'AI System Design Blueprint',
      subtitle: 'P1–P15 patterns',
      desc: '15 production AI patterns as interactive diagrams.',
      github: `${PROFILE.links.github}/ai-engineer`,
      tags: [
        { label: 'Angular 17', cls: 'tag-indigo' }, { label: 'TypeScript', cls: 'tag-indigo' },
        { label: '15 Patterns', cls: 'tag-purple' }, { label: 'FastAPI', cls: 'tag-indigo' },
        { label: 'LangGraph', cls: 'tag-indigo' }, { label: 'RAG', cls: 'tag-cyan' },
        { label: 'Multi-Agent', cls: 'tag-cyan' }, { label: 'GDPR', cls: 'tag-green' },
        { label: 'Vercel', cls: 'tag-amber' },
      ],
      challenges: [
        { p: '15 complex flow diagrams that must all look the same', s: 'Single PatternFlowComponent driven by a data service — one template renders all 15 patterns identically' },
        { p: 'Code must be easy to read when shared on YouTube', s: 'White background, dark text, light syntax highlight — no solid fills, diamond nodes use saturated tint backgrounds' },
        { p: 'Drag-to-resize must work the same way on all 15 patterns', s: 'Shared HostListener mousemove/mouseup on the component — pixel-perfect symmetry guaranteed by a single implementation' },
        { p: 'An AI assistant must explain any pattern in context', s: 'Aarav FAB on every page — LangGraph ReAct agent at localhost:8000, per-session memory, answers questions scoped to P1–P15' },
      ],
      imgSrc: '',
    },
  ];

  // ── 6 proof cards — each one a gut-punch stat readable in 2 seconds ──
  private readonly proofStatsRaw = [
    {
      tag:   'SHIPPED',
      stat:  'LIVE',
      title: '{{liveProductsWord}} AI products live.',
      sub:   'Real users, cost limits, health checks.',
      askQuestion: 'How did Chandan take Aura with Rav to production?',
      aaravImg: 'guide-chandan-happy.svg',
      aaravSay: 'Live right now — go try it! 🚀',
      link: productUrl('Aura with Rav'),
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="24" cy="24" r="16" stroke="currentColor" stroke-width="2"/>
        <path d="M8 24h32M24 8c5 5 5 27 0 32M24 8c-5 5-5 27 0 32" stroke="currentColor" stroke-width="1.5" opacity="0.6"/>
        <circle cx="38" cy="10" r="5" fill="#1F7A0B"/>
      </svg>`,
    },
    {
      tag:   'INTEGRATED',
      link:  '',
      stat:  '4 → 1',
      title: `${FACTS.apps} apps, 1 engine.`,
      sub:   'FastAPI, Angular, React, HTML. No rewrites.',
      askQuestion: 'How does one Universal Agent engine serve four different apps?',
      aaravImg: 'guide-chandan-happy.svg',
      aaravSay: 'Build once, plug in anywhere! 🔌',
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="24" cy="24" r="6" stroke="currentColor" stroke-width="2"/>
        <rect x="4" y="6" width="10" height="8" rx="1.5" stroke="#1F7A0B" stroke-width="2"/>
        <rect x="34" y="6" width="10" height="8" rx="1.5" stroke="#1F7A0B" stroke-width="2"/>
        <rect x="4" y="34" width="10" height="8" rx="1.5" stroke="#1F7A0B" stroke-width="2"/>
        <rect x="34" y="34" width="10" height="8" rx="1.5" stroke="#1F7A0B" stroke-width="2"/>
        <path d="M14 12l6 7M34 12l-6 7M14 36l6-7M34 36l-6-7" stroke="currentColor" stroke-width="1.5" opacity="0.6"/>
      </svg>`,
    },
    {
      tag:   'TRUSTED',
      link:  '',
      stat:  '{{claimPRs}}',
      title: 'PRs merged by maintainers.',
      sub:   'pypdf, fpdf2, fontTools, Pillow, txtai, kornia and more.',
      askQuestion: 'What kind of open-source contributions has Chandan merged?',
      aaravImg: 'guide-chandan-wow.svg',
      aaravSay: '{{claimPRs}} merged, all reviewed! ✅',
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="14" cy="10" r="4" stroke="currentColor" stroke-width="2"/>
        <circle cx="14" cy="38" r="4" stroke="currentColor" stroke-width="2"/>
        <circle cx="34" cy="20" r="4" stroke="#1F7A0B" stroke-width="2"/>
        <path d="M14 14v20M34 24c0 8-8 8-16 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M29 36l3 3 6-6" stroke="#1F7A0B" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    },
    {
      tag:   'FAST',
      link:  '',
      stat:  `${FACTS.latency.beforeSeconds}s → ${FACTS.latency.afterSeconds}s`,
      title: `${FACTS.latency.cutPercent}% faster.`,
      sub:   '3-level cache and parallel agents.',
      askQuestion: `How did Chandan reduce latency from ${FACTS.latency.beforeSeconds} seconds to ${FACTS.latency.afterSeconds} seconds?`,
      aaravImg: 'guide-chandan-thinking.svg',
      aaravSay: `${FACTS.latency.beforeSeconds}s → ${FACTS.latency.afterSeconds}s. Ask me how! ⚡`,
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="24" cy="24" r="16" stroke="currentColor" stroke-width="2" opacity="0.3"/>
        <path d="M24 12v12l7 4" stroke="#1F7A0B" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8 24h4M36 24h4M24 8v4M24 40v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.4"/>
        <path d="M10 38 L20 28" stroke="#ef4444" stroke-width="2" stroke-linecap="round" opacity="0.6"/>
        <path d="M38 10 L28 20" stroke="#046A38" stroke-width="2" stroke-linecap="round" opacity="0.6"/>
        <circle cx="24" cy="24" r="3" fill="#1F7A0B"/>
      </svg>`,
    },
    {
      tag:   'AFFORDABLE',
      link:  '',
      stat:  `$${FACTS.costPerAnalysis}`,
      title: 'Per AI analysis.',
      sub:   '500× cheaper than GPT-4o.',
      askQuestion: `How did Chandan achieve $${FACTS.costPerAnalysis} per AI analysis cost?`,
      aaravImg: 'guide-chandan-happy.svg',
      aaravSay: '500× cheaper than GPT-4o! 💰',
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M24 6 L28 18 L40 18 L30 26 L34 38 L24 30 L14 38 L18 26 L8 18 L20 18 Z" stroke="#ED8B00" stroke-width="2" stroke-linejoin="round" fill="rgba(237,139,0,0.1)"/>
        <path d="M24 13 L26 19 L32 19 L28 23 L29 29 L24 25 L19 29 L20 23 L16 19 L22 19 Z" fill="#ED8B00" opacity="0.4"/>
        <text x="24" y="44" text-anchor="middle" font-size="7" font-weight="700" style="fill: var(--amber)" font-family="monospace">COST</text>
      </svg>`,
    },
    {
      tag:   'SAFE',
      link:  '',
      stat:  '0',
      title: 'Made-up commands.',
      sub:   'Commands come verbatim from a database.',
      askQuestion: 'How does RunbookAI achieve zero hallucinated commands?',
      aaravImg: 'guide-chandan-wow.svg',
      aaravSay: 'Zero hallucinations. Real. 🎯',
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="24" cy="24" r="16" stroke="#046A38" stroke-width="2"/>
        <path d="M17 24l5 5 9-10" stroke="#046A38" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M10 10 L38 38" stroke="#ef4444" stroke-width="1.5" stroke-linecap="round" opacity="0.3" stroke-dasharray="3 2"/>
        <rect x="13" y="20" width="10" height="3" rx="1" stroke="currentColor" stroke-width="1" opacity="0.25"/>
        <rect x="13" y="25" width="7" height="3" rx="1" stroke="currentColor" stroke-width="1" opacity="0.25"/>
      </svg>`,
    },
    {
      tag:   'SECURE',
      link:  '',
      stat:  'G1–G5',
      title: `${FACTS.guardrailLayers} guardrail layers.`,
      sub:   'Rate limit, injection, PII, faithfulness, output.',
      askQuestion: 'What are the G1 to G5 production guardrails Chandan built?',
      aaravImg: 'guide-chandan-thinking.svg',
      aaravSay: 'G1–G5 means battle-tested! 🛡️',
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M24 4 L38 10 L38 24 C38 32 32 39 24 42 C16 39 10 32 10 24 L10 10 Z" stroke="#ef4444" stroke-width="2" stroke-linejoin="round" fill="rgba(239,68,68,0.08)"/>
        <path d="M18 24l4 4 8-8" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M17 18h14M17 22h10M17 26h12" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity="0.3"/>
      </svg>`,
    },
    {
      tag:   'RELIABLE',
      link:  '',
      stat:  `${FACTS.tests.total}`,
      title: `Tests, under ${FACTS.tests.seconds} s.`,
      sub:   'Fast enough for every change.',
      askQuestion: `How does Chandan keep ${FACTS.tests.total} tests under ${FACTS.tests.secondsWord} seconds?`,
      aaravImg: 'guide-chandan-wow.svg',
      aaravSay: `${FACTS.tests.total} tests, zero flakes! 🤩`,
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect x="6" y="10" width="36" height="28" rx="4" stroke="currentColor" stroke-width="2"/>
        <path d="M14 22l4 4 8-8" stroke="#046A38" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M30 20h6M30 24h4M30 28h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <circle cx="38" cy="36" r="7" fill="#09090b" stroke="#046A38" stroke-width="2"/>
        <path d="M35 36l2 2 4-4" stroke="#046A38" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    },
    {
      tag:   'ORCHESTRATED',
      link:  '',
      stat:  `${FACTS.agents.production}+`,
      title: 'AI agents live.',
      sub:   'Parallel agents, human approval.',
      askQuestion: `How does Chandan coordinate ${FACTS.agents.inGraph} AI agents without conflicts?`,
      aaravImg: 'guide-chandan.svg',
      aaravSay: `${FACTS.agents.inGraph} agents, zero conflicts! 🤖`,
      svgIcon: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="24" cy="10" r="5" stroke="#1F7A0B" stroke-width="2"/>
        <circle cx="10" cy="34" r="5" stroke="#0D8390" stroke-width="2"/>
        <circle cx="38" cy="34" r="5" stroke="#046A38" stroke-width="2"/>
        <circle cx="24" cy="34" r="5" stroke="#ED8B00" stroke-width="2"/>
        <path d="M24 15 L10 29M24 15 L38 29M24 15 L24 29" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2" opacity="0.5"/>
        <path d="M15 34 L19 34M29 34 L33 34" stroke="currentColor" stroke-width="1.5" opacity="0.4"/>
      </svg>`,
    },
  ];

  /** Opens chatbot and sends a pre-filled question about the clicked stat */
  askAarav(question: string): void {
    if (!this.cbOpen()) {
      this.cbToggle();
    }
    // Small delay so panel opens first, then send
    setTimeout(() => this.cbSend(question), 350);
  }

  // Safe: svgIcon strings are hardcoded in this component — never user input
  safeIcon(svg: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(svg);
  }

  // ── Open Source: merged PRs into major libraries. Append a new entry per merge; the
  //    portfolio auto-counts and renders them (scales as more get merged over time). ──
  openSource = [
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: read a percentage line-height',
      desc: 'writehtml() ignored a percentage line-height on paragraphs and lists, such as line-height: 150%. It is now read as in CSS, where 150% is the same as 1.5. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2519',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: apply style declarations marked !important',
      desc: 'writehtml() ignored a style declaration marked !important, such as line-height: 2 !important, color: #00f!important or break-before: page !important. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2517',
      merged: 'Jan 2027',
    },
    {
      repo: 'meta/ThreatExchange',
      logo: 'threatexchange-logo.jpg',
      org: 'meta',
      stars: '1.4k★',
      title: '[pytx] Match ThreatExchange indicator tags exactly',
      desc: 'mergerecordforsignaltype used t in tag, a substring test, so an opinion tagged video counted as mediatypevideo. It now checks tag in o.tags. Merged by Dcallies.',
      pr: 'https://github.com/meta/ThreatExchange/pull/2200',
      merged: 'Jan 2027',
    },
    {
      repo: 'meta/ThreatExchange',
      logo: 'threatexchange-logo.jpg',
      org: 'meta',
      stars: '1.4k★',
      title: '[pytx] Fix TypeError converting URL indicators from ThreatExchange',
      desc: '[pytx] Fix TypeError converting URL indicators from ThreatExchange. Merged by Dcallies.',
      pr: 'https://github.com/meta/ThreatExchange/pull/2197',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: reject a negative length in stroke-dasharray',
      desc: 'stroke-dasharray="-1" wrote [-1] 0 d into the PDF, which is not a valid dash array. It now raises a ValueError, like a negative stroke-width. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2518',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Recognize SVG files with an uppercase extension and SVG URLs with a query',
      desc: 'FPDF.image() failed with PIL.UnidentifiedImageError for LOGO.SVG, and for URLs such as badge.svg?branch=main. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2480',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'set_page_background(): accept a Path, bytes or a binary file',
      desc: 'setpagebackground() raised TypeError for a Path, bytes or an open file, which image() accepts. A file is read at once, so that unbreakable() can still copy the document. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2481',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html(): start a new line for a <div>',
      desc: '<div>one</div><div>two</div> was written as onetwo. A <div> now starts a new line, like in browsers. This changes the layout of documents that use <div>. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2479',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Render SVG data given as a binary file object in FPDF.image()',
      desc: 'pdf.image(open("logo.svg", "rb")) failed with PIL.UnidentifiedImageError, while a PNG passed the same way works. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2474',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Fix RecursionError from unbreakable() in footer()',
      desc: 'unbreakable() in footer() raised RecursionError when its content was in the bottom margin. There is now no page break in a footer, as in willpagebreak(). Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2483',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Render write_html() and text_columns() text in the footer() bottom margin',
      desc: 'After sety(-15) in footer(), writehtml() and textcolumns() wrote nothing, while cell() works. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2482',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Allow write_html() inside an unbreakable() block',
      desc: 'writehtml() always failed inside unbreakable() with cannot create a local context inside an unbreakable() code block, even for writehtml("a"). Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2478',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Keep clipping balanced across an automatic page break',
      desc: 'An automatic page break inside rectclip(), ellipticclip() or roundclip() left unbalanced q/Q operators, so the page content was invalid. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2473',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: keep the non-breaking spaces of a table cell',
      desc: '<td>&nbsp;&nbsp;item</td> lost its indentation: non-breaking spaces at the start and end of a table cell were removed, unlike in browsers and in paragraphs. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2449',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html(): center blocks nested in <center>',
      desc: 'Paragraphs, headings, text and images nested inside <center> were not centered. A reference PDF test is added. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2472',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Recognize SVG data starting with a comment or DOCTYPE in FPDF.image()',
      desc: 'FPDF.image() failed with PIL.UnidentifiedImageError for SVG given as bytes or BytesIO that starts with a comment or <!DOCTYPE svg>, as many exported files do. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2471',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'FlexTemplate: treat a None font, align or wrapmode as absent',
      desc: 'A FlexTemplate element with font, align or wrapmode set to None (for example null in JSON) crashed render() or splitmulticell() with AttributeError or TypeError. None now behaves like a missing key. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2470',
      merged: 'Jan 2027',
    },
    {
      repo: 'yukinarit/pyserde',
      logo: 'pyserde-logo.jpg',
      org: 'yukinarit',
      stars: '857★',
      title: 'Read NewType dict keys from JSON as the type they are made of',
      desc: 'With UserId = NewType("UserId", int), a dict[UserId, str] could be written to JSON but not read back: the key stayed the string "1", so fromjson failed the type check (at the top level it silently returned string keys). Merged by yukinarit.',
      pr: 'https://github.com/yukinarit/pyserde/pull/885',
      merged: 'Jan 2027',
    },
    {
      repo: 'meta/ThreatExchange',
      logo: 'threatexchange-logo.jpg',
      org: 'meta',
      stars: '1.4k★',
      title: '[pytx] Keep a later "://" when normalizing a URL without a scheme',
      desc: '[pytx] Keep a later "://" when normalizing a URL without a scheme. Merged by Dcallies.',
      pr: 'https://github.com/meta/ThreatExchange/pull/2185',
      merged: 'Jan 2027',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Draw the cell borders given as lowercase letters',
      desc: 'cell(border="lrtb") and multicell(border="l") silently drew no border, while align letters are accepted in any case. Lowercase border letters are now drawn. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2452',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Template: render a barcode whose text is None as an empty one',
      desc: 'A BC or C39 element with "text": null in a JSON template, or set to None, for instance from a missing database value, failed with TypeError or AttributeError. Other element types already accept None. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2451',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Accept v_align="top", "middle" and "bottom" in any case',
      desc: 'pdf.table(valign="bottom") raised ValueError: bottom is not a valid VAlign, while "BOTTOM", "b" and lowercase textalign values are accepted. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2450',
      merged: 'Dec 2026',
    },
    {
      repo: 'jax-ml/jax',
      logo: 'jax-logo.jpg',
      org: 'jax-ml',
      stars: '36.9k★',
      title: 'Fix unformatted placeholders in symbolic constraint errors',
      desc: 'Fix unformatted placeholders in symbolic constraint errors. Merged by copybara-service[bot].',
      pr: 'https://github.com/jax-ml/jax/pull/43796',
      merged: 'Dec 2026',
    },
    {
      repo: 'PyThaiNLP/pythainlp',
      logo: 'pythainlp-logo.jpg',
      org: 'PyThaiNLP',
      stars: '1.2k★',
      title: 'longest tokenizer: keep the case of Latin words',
      desc: 'The longest engine lowercases the Latin letters and digits it finds, so wordtokenize("ABC def", engine="longest") returns ["abc", " ", "def"] and "Love Python" comes back as "love python". Merged by wannaphong.',
      pr: 'https://github.com/PyThaiNLP/pythainlp/pull/1633',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: give cells the alignment of their table row',
      desc: 'fix: give cells the alignment of their table row. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/179',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Type typeddict crash',
      desc: 'A TypedDict can\'t be used with issubclass(), so checking against type[SomeTypedDict] raised TypeError, even for the class itself. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/693',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the signature of functions against callback protocols',
      desc: 'Check the signature of functions against callback protocols. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/721',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Accept standard library I/O classes for type[IO], type[TextIO] and type[BinaryIO]',
      desc: 'Accept standard library I/O classes for type[IO], type[TextIO] and type[BinaryIO]. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/722',
      merged: 'Dec 2026',
    },
    {
      repo: 'meta/ThreatExchange',
      logo: 'threatexchange-logo.jpg',
      org: 'meta',
      stars: '1.4k★',
      title: '[pytx] Fill in the placeholders of two log and error messages',
      desc: 'Two messages were printed with a literal %s: - fetch logged "Skipping %s, disabled" without the collab name. Merged by Dcallies.',
      pr: 'https://github.com/meta/ThreatExchange/pull/2171',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Userlist contents',
      desc: 'No checker was registered for UserList, so the item type was dropped and UserList([1]) passed as UserList[str]. Items are now checked. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/692',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: read the left padding of the CSS padding shorthand',
      desc: 'Only padding-left was applied, so padding: 0 0 0 4em had no effect, and <ul style="padding: 0"> kept the default list indentation. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/178',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Fix protocol checks crashing on methods stored on the object',
      desc: 'Checking a value against a protocol raised AttributeError or TypeError when a method was stored on the object itself: a function in a module, an instance attribute, a slot or getattr. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/691',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: read the top and bottom margin of the CSS margin shorthand',
      desc: 'style="margin: 0" was ignored: only margin-top and margin-bottom were read. A browser renders <p style="margin:0"> with no gap, but inscriptis kept the default blank lines around it. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/162',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Scale the line height of a template W element',
      desc: 'FlexTemplate.render(scale=...) scaled the font of a W element but not its 5 mm line height, so wrapped lines overlapped when the template was enlarged. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2437',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: link #top to the top of the document',
      desc: 'A "Back to top" link, <a href="#top">, without any element of this id, made output() fail with FPDFException. As in browsers, it now goes to the top of the document. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2436',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: do not fail for a zero viewBox when only w or h is given',
      desc: 'FPDF.image() of an SVG with viewBox="0 0 0 0" and only w or h failed with ZeroDivisionError. A zero viewBox disables rendering, so nothing is drawn. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2435',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: ignore an invalid align on <table>',
      desc: '<table align="middle"> or align="justify" made writehtml() fail with ValueError, while <p> and <td> ignore an invalid align. The table is now centered, as by default. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2434',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: apply a percentage width of <img>',
      desc: '<img width="50%"> was silently ignored and the image was inserted at its natural size, while <hr> and <table> accept percentages. Outside tables, the width is now a percentage of the page width. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2433',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Leave the title out of the URL of a markdown link',
      desc: 'In [docs](https://py-pdf.github.io/fpdf2/ "Documentation"), the whole of https://py-pdf.github.io/fpdf2/ "Documentation" became the link target, so the link did not work. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2432',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Read a short #rgb colour in FlexTemplate.parse_json()',
      desc: 'FlexTemplate.parsejson() read #f00 as 0x000F00, so red was silently drawn blue-green. The short form is now expanded as in CSS. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2419',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read the custom properties declared on :root',
      desc: 'Rules with a :root selector were ignored, so CSS custom properties declared there could not be used with var(). :root now matches the <svg> element. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2417',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: a <use> of a <symbol> without a size fills the viewport',
      desc: 'A <use> of a <symbol> with no width or height was drawn at the size of the viewBox. It now takes 100% of the viewport, as in browsers. Percentages on <use> are also read. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2416',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: support transform-origin',
      desc: 'transform-origin was ignored, so rotated or scaled shapes were drawn in the wrong place. Lengths, percentages and keywords are now read, relative to the view box. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2414',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Resolve percentages in the coordinates of userSpaceOnUse SVG gradients against the viewport',
      desc: '<!-- Thanks for your interest in the project. Bugs filed and PRs submitted are appreciated! Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2283',
      merged: 'Dec 2026',
    },
    {
      repo: 'google/bumble',
      logo: 'bumble-logo.jpg',
      org: 'google',
      stars: '613★',
      title: 'rtk: show the ROM version when no firmware patch matches',
      desc: 'The warning logged by downloadforrtl8723b when no patch matches printed {romversion} literally, because the string was missing its f prefix. Merged by zxzxwu.',
      pr: 'https://github.com/google/bumble/pull/1079',
      merged: 'Dec 2026',
    },
    {
      repo: 'getsentry/sentry-python',
      logo: 'sentry-python-logo.jpg',
      org: 'getsentry',
      stars: '2.2k★',
      title: 'fix(dsn): Handle IPv6 hosts and secret keys when rendering a DSN',
      desc: 'fix(dsn): Handle IPv6 hosts and secret keys when rendering a DSN. Merged by alexander-alderman-webb.',
      pr: 'https://github.com/getsentry/sentry-python/pull/8626',
      merged: 'Dec 2026',
    },
    {
      repo: 'elastic/apm-agent-python',
      logo: 'apm-agent-python-logo.jpg',
      org: 'elastic',
      stars: '431★',
      title: 'Pass the missing arguments to three Django debug logs',
      desc: '## What does this pull request do? Merged by xrmx.',
      pr: 'https://github.com/elastic/apm-agent-python/pull/2819',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: ignore an <img> with an empty src',
      desc: '<img src=""> made writehtml() fail with FileNotFoundError. It is now ignored, like an <img> without src. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2438',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: ignore a relative <font size> instead of using 2 pt',
      desc: '<font size="+2">, which makes text larger in browsers, set a size of 2 points, so the text was unreadable. It is now ignored, like size="-2" already is. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2431',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Keep underline and strikethrough after use_font_face(), tables and titles',
      desc: 'Keep underline and strikethrough after use_font_face(), tables and titles. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2430',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Template: return None for an element without default text',
      desc: '"title" in template was True, but template["title"] raised KeyError: \'text\' for an element with no default text, such as one with an empty text column in a CSV file. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2429',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Keep the current dash pattern after dashed_line()',
      desc: 'dashedline() reset the dash pattern, so a pattern set with setdashpattern() was lost and later lines were solid. The previous pattern is now restored. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2418',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: accept percentages in stroke-width and stroke-dasharray',
      desc: 'A percentage in stroke-width or stroke-dasharray raised a ValueError. It is now resolved against the normalized diagonal of the viewport, as SVG defines it. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2415',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read the CSS font shorthand',
      desc: 'style="font: bold 12px sans-serif", the form Matplotlib writes, was ignored, so text was drawn with the default size and weight. The shorthand is now expanded to the longhand properties. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2413',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: honour the preserveAspectRatio alignment of <image>',
      desc: 'preserveAspectRatio="xMinYMin meet" and the other alignments were ignored: the image was always centred. They are now applied. slice is still unsupported and still warns. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2412',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: accept percentages for the x and y of <use>',
      desc: '<use x="50%"> raised a ValueError. Percentages in x and y are now resolved against the viewport, as for shapes. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2411',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Gradients: keep a background given as the grey level 0',
      desc: 'Gradients: keep a background given as the grey level 0. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2393',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Table numeric cell text',
      desc: 'row.cell(0) printed an empty cell, and row.cell(5) raised AttributeError: \'int\' object has no attribute \'encode\'. int, float and Decimal values are now converted to text. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2386',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: accept percentages for the position and size of <image>',
      desc: '<image width="100%">, and percentages in height, x or y, raised a ValueError. They are now resolved against the viewport, as for shapes. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2410',
      merged: 'Dec 2026',
    },
    {
      repo: 'aws/aws-parallelcluster',
      logo: 'aws-parallelcluster-logo.jpg',
      org: 'aws',
      stars: '885★',
      title: 'Format the checksum mismatch error in sync_buckets',
      desc: '### Description of changes The checksum mismatch error in util/syncbuckets.py passed both checksums to Exception instead of formatting them. Merged by hanwen-cluster.',
      pr: 'https://github.com/aws/aws-parallelcluster/pull/7763',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: apply the transform of a <clipPath>',
      desc: 'The transform attribute of a <clipPath> element was ignored, so the clip was drawn in the wrong place. It is now applied after the transform of the child shape. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2409',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Keep the bold, italic and underline of the font after write_html()',
      desc: 'writehtml() dropped the bold, italic, underline and strikethrough of the current font, so text written after it had none of them. They are now restored. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2408',
      merged: 'Dec 2026',
    },
    {
      repo: 'GoogleCloudPlatform/professional-services-data-validator',
      logo: 'professional-services-data-validator-logo.jpg',
      org: 'GoogleCloudPlatform',
      stars: '540★',
      title: 'fix: show the file name when --allow-list-file cannot be found',
      desc: '## Description of changes The ValueError raised for a missing --allow-list-file printed {allowlistfile} instead of the file name, because the string was missing its f prefix. Merged by nj1973.',
      pr: 'https://github.com/GoogleCloudPlatform/professional-services-data-validator/pull/1962',
      merged: 'Dec 2026',
    },
    {
      repo: 'GoogleCloudPlatform/cluster-toolkit',
      logo: 'cluster-toolkit-logo.jpg',
      org: 'GoogleCloudPlatform',
      stars: '373★',
      title: 'OFE: show the path in the blob download Not Found log',
      desc: 'gcsfetchfile logged Attempt failed (Not Found) to download {path} literally, so the log did not say which object was missing. The path is now passed as a logging argument. Merged by Neelabh94.',
      pr: 'https://github.com/GoogleCloudPlatform/cluster-toolkit/pull/6954',
      merged: 'Dec 2026',
    },
    {
      repo: 'meta/ThreatExchange',
      logo: 'threatexchange-logo.jpg',
      org: 'meta',
      stars: '1.4k★',
      title: '[pytx] Collapse repeated characters in normalize_string',
      desc: 'normalizestring is meant to collapse repeated characters (w0000000t => w00t), but its re.sub patterns were not raw strings, so \\1 was the control character \\x01 and nothing was ever collapsed. Merged by Dcallies.',
      pr: 'https://github.com/meta/ThreatExchange/pull/2169',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html(): keep the link of an image in a table cell',
      desc: 'write_html(): keep the link of an image in a table cell. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2396',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Markdown: allow brackets in the text of a link',
      desc: 'Markdown: allow brackets in the text of a link. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2395',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html(): make a single outline entry for a heading with inline tags',
      desc: 'write_html(): make a single outline entry for a heading with inline tags. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2394',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'table(): fill the cells with black for cell_fill_color=0',
      desc: 'table(): fill the cells with black for cell_fill_color=0. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2392',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'TableOfContents: keep the default indentation the same in every unit',
      desc: 'TableOfContents: keep the default indentation the same in every unit. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2390',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'embed_file(): accept a date without a timezone',
      desc: 'embed_file(): accept a date without a timezone. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2389',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'TextStyle.replace(): apply a color given as the grey level 0',
      desc: 'TextStyle.replace(): apply a color given as the grey level 0. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2388',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'template: render numeric values of text elements',
      desc: 'Setting a text element to a number, e.g. template["total"] = 5, raised AttributeError: \'int\' object has no attribute \'startswith\', and 0 was silently left blank. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2385',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Annotations: accept a color given as a hex string',
      desc: 'Annotations: accept a color given as a hex string. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2391',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Text columns zero gutter',
      desc: 'FPDF.textcolumns(gutter=0) used a gutter of 10, because of gutter or 10. TextColumns itself accepts any gutter equal or greater than 0, so only None now falls back to the default. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2387',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the contents of deque annotations',
      desc: 'Check the contents of deque annotations. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/572',
      merged: 'Dec 2026',
    },
    {
      repo: 'Breakthrough/PySceneDetect',
      logo: 'pyscenedetect-logo.jpg',
      org: 'Breakthrough',
      stars: '5.9k★',
      title: '[output] Pad scene numbers to four digits with exactly 1000 scenes',
      desc: '[output] Pad scene numbers to four digits with exactly 1000 scenes. Merged by Breakthrough.',
      pr: 'https://github.com/Breakthrough/PySceneDetect/pull/661',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'FlexTemplate: keep the position of W elements the same in every unit',
      desc: 'A W element of a template is written with pdf.write(5, ...), a line height of 5 document units. That suits mm, but with unit="in" the line is 5 inches high, so the text lands about 2.5 inches below y1. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2383',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Unwrap Annotated in type[...] annotations',
      desc: 'Unwrap Annotated in type[...] annotations. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/648',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: keep the hard edge of gradient stops with the same offset',
      desc: 'In SVG, a stop whose offset is lower than the previous one is clamped up to it, and two stops at the same offset make a hard edge. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2279',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the contents of Collection and Reversible annotations',
      desc: 'Check the contents of Collection and Reversible annotations. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/649',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the contents of UserDict and MappingProxyType annotations',
      desc: 'Check the contents of UserDict and MappingProxyType annotations. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/650',
      merged: 'Dec 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Accept None in type[...] annotations',
      desc: 'Accept None in type[...] annotations. Merged by eldertek.',
      pr: 'https://github.com/agronholm/typeguard/pull/647',
      merged: 'Dec 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '677★',
      title: 'Read outlines whose destination is /Fit, /FitH, /FitR and the other types',
      desc: 'getoutlines() only reads destinations of the form [page /XYZ left top zoom]. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/130',
      merged: 'Dec 2026',
    },
    {
      repo: 'jax-ml/jax',
      logo: 'jax-logo.jpg',
      org: 'jax-ml',
      stars: '36.9k★',
      title: 'Add missing f prefix to three error messages',
      desc: 'Three error messages were missing the f prefix, so they printed placeholders such as {platform} instead of the value: in jax2tf/calltf.py, sparse/transform.py and sparse/bcoo.py. Merged by copybara-service[bot].',
      pr: 'https://github.com/jax-ml/jax/pull/43777',
      merged: 'Dec 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '677★',
      title: ' Capture the highlighted text on rotated pages and pages whose MediaBox is offset',
      desc: ' Capture the highlighted text on rotated pages and pages whose MediaBox is offset. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/134',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'split_multicell: use the default font and size of the element',
      desc: 'split_multicell: use the default font and size of the element. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2382',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Keep at least 1 pixel when downscaling a thin image',
      desc: 'Keep at least 1 pixel when downscaling a thin image. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2381',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: keep the space below headings the same in every unit',
      desc: 'write_html: keep the space below headings the same in every unit. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2380',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: clip with the clip-rule of the shapes of a clipPath',
      desc: 'The shapes of a <clipPath> clip with their clip-rule in browsers, and clip-rule was not read at all. A star with clip-rule="evenodd" clipped to a filled star, without its hole. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2227',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'write_html: ignore an invalid color or bgcolor attribute',
      desc: '<font color="#12"> or <td bgcolor="n/a"> makes writehtml() raise ValueError. Invalid CSS colors on headings are already ignored with a warning (#2075), so this does the same for the attributes. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2378',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: apply the clip-path of a group, a switch, a link and a use',
      desc: 'The clip-path of a <g>, <switch>, <a> or <use>, or of the root <svg>, was ignored: only shapes, paths, texts and images were clipped. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2226',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: keep the stroke-width of the ancestors for a shape that sets a s…',
      desc: 'A shape that sets its own stroke, but no stroke-width, was drawn with a width of 1, even when its group, its <use> or the <svg> sets a stroke-width: <g stroke-width="6"><rect stroke="red" .../></g> drew a line of width 1. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2224',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'set_encryption: accept the name of the encryption method',
      desc: 'setencryption() documents encryptionmethod as fpdf.enums.EncryptionMethod, str, but a string was never converted to the enum. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2379',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: place text on its dominant-baseline',
      desc: 'dominant-baseline was ignored, so text was always drawn on its alphabetic baseline. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2209',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: resolve percentages in shapes against the viewport',
      desc: 'A percentage in the size or position of a <rect>, <circle>, <ellipse> or <line> is a percentage of the viewport in SVG. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2208',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: draw the stroke under the fill for paint-order stroke',
      desc: 'Inkscape writes paint-order="markers stroke fill" on shapes whose stroke should be drawn under the fill, as in the pyproj logo. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2203',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: apply CSS rules with id, compound and descendant selectors',
      desc: 'Mermaid styles flowcharts with rules such as #mermaid-svg .node rect { fill: #ECECFF; stroke: #9370DB }. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2201',
      merged: 'Dec 2026',
    },
    {
      repo: 'Breakthrough/PySceneDetect',
      logo: 'pyscenedetect-logo.jpg',
      org: 'Breakthrough',
      stars: '5.9k★',
      title: '[common] Return float seconds for whole-second timecode strings',
      desc: 'FrameTimecode("00:00:10", 25.0).seconds returns the int 10, not a float. Merged by Breakthrough.',
      pr: 'https://github.com/Breakthrough/PySceneDetect/pull/660',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'rect: draw a rounded rectangle without width or height as a plain one',
      desc: 'rect(x, y, w, h, roundcorners=True) failed with ZeroDivisionError: float division by zero when w or h is 0, for example the bar of a chart for the value 0. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2341',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read the CSS-wide keywords unset and initial of the paint and stroke properties',
      desc: 'fill="unset" or fill="initial" (also stroke, fill-opacity, stroke-opacity, opacity, fill-rule, stroke-width, stroke-dasharray, stroke-dashoffset, stroke-linecap, stroke-linejoin and stroke-miterlimit), in an attribute or in a style, made the SVG fail with a ValueError, for example unsupported color specification unset. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2237',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: use the fallback paint of a url() that references no gradient or pattern',
      desc: 'fill="url(#missing) blue" painted nothing: the paint after a url() was ignored, so a reference to an element that does not exist, or that is not a gradient or a pattern, drew no fill or stroke. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2275',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Paint a degenerate SVG gradient with the colour of its last stop',
      desc: '<radialGradient r="0"> and a <linearGradient> whose start and end points are equal are degenerate. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2280',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read a stop-color of currentColor in a gradient',
      desc: '<stop stop-color="currentColor"> was treated as black. It should use the color property of the stop, which inherits from the gradient and its ancestors. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2281',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Don\'t draw an SVG shape, text, image or use with visibility hidden.',
      desc: 'visibility="hidden" (or collapse) was ignored: the element was drawn as if it were visible, whether the property was an attribute, a style or a class, and whether it was set on the element or on a group around it. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2284',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Give an invalid SVG gradient stop offset the initial value 0 instead of raising',
      desc: 'A gradient <stop> whose offset is not a number or a percentage, such as offset="abc", "0.5px", "0,5" or an empty value, made the whole SVG fail with ValueError: could not convert string to float. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2282',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Template: skip the byte order mark of a UTF-8 CSV or JSON file',
      desc: 'Excel writes a byte order mark in "CSV UTF-8" files. parsecsv() kept it in the name of the first element, so tmpl["company"] = ... Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2296',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Raise a clear error when the PDF has fewer pages than the page asked for',
      desc: 'readpdf() on a file that is not a PDF (a .csv, for example) fails with "IndexError: list index out of range" from inside playa. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/930',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: ' Template: accept an empty list of elements',
      desc: 'Template(elements=[]) and FlexTemplate(pdf, elements=[]) skipped loadelements() because an empty list is falsy, so render() and in failed with AttributeError: \'FlexTemplate\' object has no attribute \'elements\'. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2340',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'start_section: add a section of a level without a section title style to the outline',
      desc: 'After setsectiontitlestyles(level0), calling startsection("Subtitle", level=1) raises KeyError: 1, although the docstring of setsectiontitlestyles() says the styles of the other levels are optional. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2304',
      merged: 'Dec 2026',
    },
    {
      repo: 'pygments/pygments',
      logo: 'pygments-logo.jpg',
      org: 'pygments',
      stars: '2.2k★',
      title: 'TNT: keep the rule of the last line of a text',
      desc: 'A last line that ends with a rule and has no line marker after it, such as a=a premise, lost the rule and the newline: the lexer returned a=a for a=a premise\\n. Merged by birkenfeld.',
      pr: 'https://github.com/pygments/pygments/pull/3757',
      merged: 'Dec 2026',
    },
    {
      repo: 'pygments/pygments',
      logo: 'pygments-logo.jpg',
      org: 'pygments',
      stars: '2.2k★',
      title: 'R console: keep a prompt line without any code',
      desc: 'R console: keep a prompt line without any code. Merged by birkenfeld.',
      pr: 'https://github.com/pygments/pygments/pull/3460',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'TableOfContents: use its own text style for a level without a section…',
      desc: 'TableOfContents(usesectiontitlestyles=True) raises KeyError when pdf.sectiontitlestyles has no entry for the level of a section, for example when setsectiontitlestyles() was never called. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2303',
      merged: 'Dec 2026',
    },
    {
      repo: 'thewh1teagle/kokoro-onnx',
      logo: 'kokoro-onnx-logo.jpg',
      org: 'thewh1teagle',
      stars: '3k★',
      title: 'fix: treat a quote or bracket after a mark as part of the sentence',
      desc: 'The pause after a batch is chosen from its last character. Merged by thewh1teagle.',
      pr: 'https://github.com/thewh1teagle/kokoro-onnx/pull/235',
      merged: 'Dec 2026',
    },
    {
      repo: 'thewh1teagle/kokoro-onnx',
      logo: 'kokoro-onnx-logo.jpg',
      org: 'thewh1teagle',
      stars: '3k★',
      title: 'Allow Python 3.14 (bump requires-python upper bound)',
      desc: 'Allow Python 3.14 (bump requires-python upper bound). Merged by thewh1teagle.',
      pr: 'https://github.com/thewh1teagle/kokoro-onnx/pull/195',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Make the line break tests set their own font',
      desc: 'Four tests of testlinebreak.py only passed because an earlier test had set a font on the shared gsnormal graphics state: testtwowordstwolinesbreakbyspacejustify, testfourwordstwolinesbreakbyspace, testfourwordstwolinesbreakbyspacejustify and testlinebreaknoinitialnewline. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2298',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Sort the names of the embedded files in the name tree',
      desc: 'ISO 32000-1 7.9.6 requires the keys of a name tree to be sorted, but /EmbeddedFiles listed the files in the order they were added, so a reader doing a binary search may not find one. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2297',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Template: skip the blank rows of a CSV file',
      desc: 'Template.parsecsv() failed with FPDFException: Mandatory value \'name\' missing in csv data on a blank line, or on a row of empty fields such as ,,,,, which spreadsheets often export after the data. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2295',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'Clamp the out-of-range channels of an SVG rgb() color with commas ins…',
      desc: 'fill="rgb(300, 0, 0)" or rgb(-5, 0, 255) made the whole SVG fail with ValueError: 1.176 not in range [0.0, 1.0]. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2285',
      merged: 'Dec 2026',
    },
    {
      repo: 'ocrmypdf/OCRmyPDF',
      logo: 'ocrmypdf-logo.png',
      org: 'ocrmypdf',
      stars: '35.6k★',
      title: 'Treat --jobs 0 as all the CPU cores, as without --jobs',
      desc: 'ocrmypdf --jobs 0 in.pdf out.pdf fails with AssertionError: Not multithreadable (exit code 15), while --jobs 0 is accepted by the option (the range is 0 to 256) and the rest of the pipeline already reads 0 as all the CPU cores (options.jobs or availablecpucount()). Merged by jbarlow83.',
      pr: 'https://github.com/ocrmypdf/OCRmyPDF/pull/1796',
      merged: 'Dec 2026',
    },
    {
      repo: 'google/textfsm',
      logo: 'textfsm-logo.jpg',
      org: 'google',
      stars: '1.3k★',
      title: 'fix: accept a list of template names in CliTable.ParseCmd',
      desc: 'The docstring of ParseCmd says templates is a string list, but a list or tuple fails with AttributeError: \'list\' object has no attribute \'split\', because the names are always split on \':\'. Merged by harro.',
      pr: 'https://github.com/google/textfsm/pull/164',
      merged: 'Dec 2026',
    },
    {
      repo: 'facebookresearch/nevergrad',
      logo: 'nevergrad-logo.jpg',
      org: 'facebookresearch',
      stars: '4.3k★',
      title: 'Fix the error message of Choice when it receives no options',
      desc: 'Choice([]) raises a ValueError whose text is the literal string "{self.class.name} received an empty list of options." The string is not an f-string and class is misspelled. Merged by bottler.',
      pr: 'https://github.com/facebookresearch/nevergrad/pull/1752',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Create the output directory when exporting tables',
      desc: 'TableList.export("out/dir/tables.csv") and the -o option of the command line fail when out/dir does not exist, with a different error for each format (OSError, FileNotFoundError, sqlite OperationalError). Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/924',
      merged: 'Dec 2026',
    },
    {
      repo: 'mikedh/trimesh',
      logo: 'trimesh-logo.jpg',
      org: 'mikedh',
      stars: '3.8k★',
      title: 'fix comment_strip repeating lines before a comment',
      desc: 'util.commentstrip duplicated earlier lines whenever a comment did not start the text. Merged by mikedh.',
      pr: 'https://github.com/mikedh/trimesh/pull/2723',
      merged: 'Dec 2026',
    },
    {
      repo: 'pikepdf/pikepdf',
      logo: 'pikepdf-logo.png',
      org: 'pikepdf',
      stars: '2.8k★',
      title: 'fix: read a PDF date that ends with whitespace',
      desc: 'decodepdfdate("D:20240102030405 ") raises ValueError, so the date is not copied to the XMP metadata. A trailing null byte is already accepted. Merged by jbarlow83.',
      pr: 'https://github.com/pikepdf/pikepdf/pull/781',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Accept a page number as an int in the pages argument',
      desc: 'camelot.readpdf("foo.pdf", pages=2) fails with AttributeError: \'int\' object has no attribute \'split\', because the pages argument is only handled as a string. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/923',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Write no workbook or database when exporting an empty TableList',
      desc: 'Write no workbook or database when exporting an empty TableList. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/915',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'let --prediction-folder win over the deprecated --save_predictions in mteb evaluate',
      desc: 'mteb evaluate --savepredictions --prediction-folder preds writes the predictions to the output folder and ignores preds: the deprecated flag overwrote the folder that was passed explicitly. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6327',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read transform numbers that have no separator between them',
      desc: 'SVG lets numbers follow each other without a space or comma when a sign or a second decimal point separates them. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2261',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read the units of a length and an angle without regard to case',
      desc: 'SVG: read the units of a length and an angle without regard to case. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2245',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Write the JSON of a table as UTF-8',
      desc: 'Write the JSON of a table as UTF-8 Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/907',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'require --model in mteb evaluate',
      desc: 'require --model in mteb evaluate. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6314',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'name real task categories in the --categories help',
      desc: 'The help of --categories (mteb available-tasks, mteb evaluate) gave s2s, p2p as example categories. Those values no longer exist: categories are now t2t, i2t, and so on. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6307',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: read a bare GPU index in mock-run --device as cuda:<index>',
      desc: 'fix: read a bare GPU index in mock-run --device as cuda:<index>. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6290',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: hide the fallback content of audio and video elements',
      desc: 'fix: hide the fallback content of audio and video elements Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/161',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'End a link destination at whitespace after a backslash',
      desc: 'End a link destination at whitespace after a backslash. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/362',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'End a thematic break only with spaces and tabs',
      desc: 'A line of "", "---" or "" followed by a no-break space, an ideographic space or another Unicode space was taken as a thematic break, because the trailing whitespace of the pattern matched any whitespace. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/363',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'End a closing code fence only with spaces and tabs',
      desc: 'A line of backticks or tildes followed by a no-break space or another Unicode space closed a fenced code block, because the trailing whitespace of the closing pattern matched any whitespace. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/365',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: fit the viewBox of a symbol in a use with its preserveAspectRatio',
      desc: 'A <use> of a <symbol> with a viewBox scaled the viewBox to the width and height of the <use> on each axis, so a symbol drawn in a <use> that is not as wide as it is high was stretched: with viewBox="0 0 10 10" in a width="60" height="80", a circle became an ellipse. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2240',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read a stroke-width in em and ex',
      desc: 'A stroke-width in em or ex (stroke-width="0.1em", or stroke-width: 1.5em in a style) made the SVG fail with ValueError: 1.5em uses unsupported relative length em. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2223',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Strip tags comparisons',
      desc: 'striptags(\'a < b > c\') returned \'a c\', and \'1<2 and 3>2\' returned \'12\'. As in HTML, a < now starts a tag only before a letter, /, ! or ?. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/539',
      merged: 'Dec 2026',
    },
    {
      repo: 'Python-Markdown/markdown',
      logo: 'python-markdown-logo.png',
      org: 'Python-Markdown',
      stars: '4.3k★',
      title: 'Find abbreviations that begin or end with a symbol, such as C++',
      desc: 'With [C++]: A defined, C++ on its own was not marked up, while C++x was, because \\b next to + requires a word character. An abbreviation now matches when there is no word character on either side. Merged by waylan.',
      pr: 'https://github.com/Python-Markdown/markdown/pull/1744',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Raise an error for an unknown export format',
      desc: 'tables.export("out.xlsx", f="xlsx") writes nothing and returns without an error, as do f="CSV" and f="md". Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/902',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: hide a dialog element that is not open',
      desc: 'The text of a <dialog> without the open attribute, such as a login or cookie popup, was part of the output, although browsers do not show it. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/159',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: reject a step that is zero, empty or not a number',
      desc: 'A broken step is described as if it were valid: / gives "Every minutes", /0 gives "Every 0 minutes" and /x gives "Every x minutes". Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/158',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: read language, script and eval split iterators once in get_tasks',
      desc: 'Passing a generator (or map/filter) to languages, script or evalsplits of gettasks gave a different result than a list, with no error: the first task used it up. For example, script= returned no tasks. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6267',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Align text split by a tspan as a whole with text-anchor',
      desc: 'With text-anchor="middle" or "end", text such as ab<tspan fill="red">cd</tspan>ef had each part aligned on its own, so the parts moved apart or overlapped. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/647',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Paint a stroke that refers to a gradient with one stop',
      desc: 'stroke="url(#g)" was not drawn, even when the gradient has a single stop and is therefore a solid color (Inkscape writes its swatches this way). Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/648',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Apply the transform of a clipPath to its shapes',
      desc: 'Apply the transform of a clipPath to its shapes. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/645',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: do not repeat the mteb tag when a model card is regenerated',
      desc: 'Running create-model-results --from-existing on a card that already has the mteb tag added it a second time. It is now added only when missing. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6264',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: render hr as a block and do not render template, datalist, rp and noframes',
      desc: 'Browsers draw a horizontal rule on its own line, so a<hr>b was run together as ab; it is now a\\nb, like the innerText of Chrome. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/157',
      merged: 'Dec 2026',
    },
    {
      repo: 'yukinarit/pyserde',
      logo: 'pyserde-logo.jpg',
      org: 'yukinarit',
      stars: '855★',
      title: 'Pass skip_none through to_pickle and to_msgpack',
      desc: 'Pass skip_none through to_pickle and to_msgpack. Merged by yukinarit.',
      pr: 'https://github.com/yukinarit/pyserde/pull/879',
      merged: 'Dec 2026',
    },
    {
      repo: 'Python-Markdown/markdown',
      logo: 'python-markdown-logo.png',
      org: 'Python-Markdown',
      stars: '4.3k★',
      title: 'Leave an empty attribute list with a colon as text',
      desc: 'With attrlist, # Heading {: } produced <h1 :>Heading</h1>: the colon was read as an attribute name. { } is already left as text, and {: } and {:} now are too. Merged by waylan.',
      pr: 'https://github.com/Python-Markdown/markdown/pull/1734',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: add the results table for --benchmarks in create-model-results',
      desc: 'fix: add the results table for --benchmarks in create-model-results. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6252',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Sort in descending order for "desc" in order_by',
      desc: 'orderby(items, ["a", "b"], ["asc", "desc"]), the lodash form, sorts both keys in ascending order without an error, because "desc" is read as true. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/533',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Do not render the content of a viewBox without width or height',
      desc: 'Do not render the content of a viewBox without width or height. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/646',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Leave hidden children out of a clipPath',
      desc: 'Leave hidden children out of a clipPath. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/644',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Size a nested svg without width or height like its parent viewport',
      desc: 'Size a nested svg without width or height like its parent viewport. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/643',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: load saved results that hold the loader by name',
      desc: 'Results from ResultCache.loadresults() can be saved with todisk, but fromdisk then fails with modelmeta.loader Input should be callable. This affects ModelResult and BenchmarkResults. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6248',
      merged: 'Dec 2026',
    },
    {
      repo: 'yukinarit/pyserde',
      logo: 'pyserde-logo.jpg',
      org: 'yukinarit',
      stars: '855★',
      title: 'Read float dict keys from JSON when the dict is not in a class',
      desc: 'Read float dict keys from JSON when the dict is not in a class. Merged by yukinarit.',
      pr: 'https://github.com/yukinarit/pyserde/pull/875',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Collapse white space across the tspans of a text',
      desc: 'a <tspan> b </tspan> c is drawn with two spaces between the letters, because each fragment collapses its spaces on its own. Browsers draw one. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/642',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Draw a numeric font-weight of 600 or more in bold',
      desc: 'font-weight="700" and bolder are drawn with the regular face. Browsers draw them bold. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/641',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore a negative font-size',
      desc: 'font-size="-3" was used as it is, which draws mirrored text. It is invalid, so browsers ignore it and the size is inherited. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/640',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: raise TypeError when the properties of a task table is a single string',
      desc: 'todataframe, tomarkdown and tolatex read properties as a list of names. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6232',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Read the color property of the element for currentColor',
      desc: '<rect color="blue" fill="currentColor"/> is painted black, and inside a group it takes the group\'s color. Browsers use the element\'s own color. Only the ancestors were read. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/639',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Read the px and angle units of the CSS transform property',
      desc: 'A style="transform: rotate(45deg)" or translate(30px, 40px) could not be parsed ("Unable to parse transform expression"), so the element was drawn without its transform. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/637',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Skip None sources in assign and defaults',
      desc: 'merge accepts a None source, but assign({"a": 1}, None) raises TypeError and defaults({"a": 1}, None) raises AttributeError. This happens with optional settings, such as defaults(options, useroptions). Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/529',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: reject an invalid L or W day of the month when describing',
      desc: 'fix: reject an invalid L or W day of the month when describing. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/152',
      merged: 'Dec 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Reject a NaN coordinate in a table area',
      desc: 'Reject a NaN coordinate in a table area. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/889',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Return a large float unchanged from round_ when the scaled value cannot hold it',
      desc: 'round scales the number by 10precision, rounds and divides back. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/525',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Apply the transform-origin of an element',
      desc: 'transform-origin was ignored, so transform="rotate(45)" transform-origin="50 50" turned the element around the origin of the user space instead of its point. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/638',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Clip an element by the clip-path of its clipPath too',
      desc: 'Clip an element by the clip-path of its clipPath too. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/633',
      merged: 'Dec 2026',
    },
    {
      repo: 'pikepdf/pikepdf',
      logo: 'pikepdf-logo.png',
      org: 'pikepdf',
      stars: '2.8k★',
      title: 'fix: read a PDF date that ends with a null byte',
      desc: 'decodepdfdate("D:20180101010101Z\\0") raised ValueError. Some producers write the terminating null byte into the string, so trailing null bytes are now ignored. Merged by jbarlow83.',
      pr: 'https://github.com/pikepdf/pikepdf/pull/767',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Return False from includes for a target that cannot be in a string',
      desc: 'Return False from includes for a target that cannot be in a string. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/521',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Use the size of a symbol for a use that has none',
      desc: 'Use the size of a symbol for a use that has none. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/635',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Paint the stroke under the fill with paint-order',
      desc: 'SVG\'s paint-order property was ignored, so a shape with paint-order="stroke" (or "stroke fill") always came out with the stroke on top of the fill. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/636',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: raise TypeError when a result filter is a single string',
      desc: 'fix: raise TypeError when a result filter is a single string. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6050',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Apply the rules of a style element to the root svg element',
      desc: 'Apply the rules of a style element to the root svg element. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/634',
      merged: 'Dec 2026',
    },
    {
      repo: 'narwhals-dev/narwhals',
      logo: 'narwhals-logo.svg',
      org: 'narwhals-dev',
      stars: '1.8k★',
      title: 'fix: align `DataFrame.row` indexing across backends and add `OutOfBoundsError`',
      desc: 'df.row(-1) returned the last row on Polars and pandas, but raised ArrowIndexError on PyArrow, because the PyArrow backend built the row with take, which does not count from the end. Merged by FBruzzesi.',
      pr: 'https://github.com/narwhals-dev/narwhals/pull/4271',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Clip the content of a symbol to the viewport of its use',
      desc: 'Clip the content of a symbol to the viewport of its use. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/626',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Apply the fill-opacity and opacity of text',
      desc: 'Apply the fill-opacity and opacity of text. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/622',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore an invalid baseline-shift',
      desc: '<tspan baseline-shift="x"> failed the whole conversion with ValueError: Can\'t convert \'x\' to length. The same happened for x%, and 1 2 gave a list. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/615',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Keep the whole URL of a Project-URL header that contains a comma.',
      desc: 'A Project-URL is label, url, but the value was split at every comma. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/324',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Read and write every Dynamic header of legacy metadata.',
      desc: 'PEP 643 says Dynamic is repeated, once for each field that is dynamic. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/323',
      merged: 'Dec 2026',
    },
    {
      repo: 'yukinarit/pyserde',
      logo: 'pyserde-logo.jpg',
      org: 'yukinarit',
      stars: '855★',
      title: 'Keep a flattened Optional dataclass when one of its fields is None',
      desc: 'Keep a flattened Optional dataclass when one of its fields is None. Merged by yukinarit.',
      pr: 'https://github.com/yukinarit/pyserde/pull/853',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Read requires.txt and top_level.txt of a zipped egg independently of each other',
      desc: 'For a zipped .egg, requires.txt and toplevel.txt were read in the same try, with the except IOError setting requires = None. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/322',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: read each token of a bool *args as one value',
      desc: 'fix: read each token of a bool *args as one value. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1132',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: hide the elements with the hidden attribute',
      desc: 'Elements with the HTML hidden attribute were converted like any other element, so a<span hidden>X</span>b gave aXb and a hidden <li> kept its bullet. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/153',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Expand the wildcards before ** in iglob() instead of matching nothing.',
      desc: 'iglob() splits a pattern at the first and walks the directory in front of it with os.walk(), taking that text as a literal path. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/321',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Read an empty Keywords or Platform value as an empty list.',
      desc: 'LegacyMetadata.writefile() always writes a Keywords: header, and an empty one is written when there are no keywords. Reading it back gives [\'\'], because \'\'.split(\',\') is [\'\']. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/320',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Include the earlier macOS releases in the compatible tags.',
      desc: 'compatibletags() only generated macOS platform tags for the minor versions of the running release, so a wheel built for an earlier release was reported as incompatible. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/318',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read var() with the CSS custom properties or the fallback',
      desc: 'Figma writes colors as fill="var(--fill-0, #171D25)" when they are variables, and VS Code extensions write fill="var(--vscode-foreground, #808080)" in their walkthrough images, as in the Python and Jupyter extensions. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2200',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.6k★',
      title: 'SVG: read the context-fill and context-stroke paints',
      desc: 'The icons of Firefox set fill="context-fill" fill-opacity="context-fill-opacity" on the root <svg>, as in the icons of Firefox-UI-Fix. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2198',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: read the align and valign attributes in any case',
      desc: '<td align="RIGHT"> and valign="Bottom" were ignored, because the value is looked up case-sensitively. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/148',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: reject a weekday occurrence outside 1-5 when describing',
      desc: 'fix: reject a weekday occurrence outside 1-5 when describing. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/151',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore a fill or stroke that is not a paint, as if it was not set',
      desc: 'Ignore a fill or stroke that is not a paint, as if it was not set. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/620',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '69★',
      title: 'Reject a variable or a string alone as a marker',
      desc: 'Reject a variable or a string alone as a marker. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/316',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: accept ranges in a day of the month list in the validator',
      desc: 'The day-of-month validator only accepted a comma list of single numbers. 0 0 1-5,10-15 , 1,10-15 and 1-5,10 raised FormatError. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/146',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Draw a path up to a character that is not part of a number',
      desc: 'Draw a path up to a character that is not part of a number. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/621',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Limit the radii of a rect after copying the missing one',
      desc: 'Limit the radii of a rect after copying the missing one. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/619',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '68★',
      title: 'Match the release of a version, not its text, in prefix and compatible-release comparisons',
      desc: 'Match the release of a version, not its text, in prefix and compatible-release comparisons. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/314',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.5k★',
      title: '[datasets] Give an image without words polygons of shape (0, 4, 2) in OCRDataset',
      desc: 'OCRDataset(usepolygons=True) gives the boxes of an image with words the shape (N, 4, 2), but an image without any word got (0, 4), so the targets of one dataset had two different box formats. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2268',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore an invalid startOffset on a textPath',
      desc: '<textPath startOffset="x"> failed the whole conversion with ValueError: Can\'t convert \'x\' to length. The same happened for x%, and 1 2 gave a list that failed later. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/614',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore several numbers in an attribute that takes one length',
      desc: '<rect width="1 2"> failed the whole conversion with TypeError: \'<\' not supported between instances of \'list\' and \'int\', and <circle cx="1,2"> with AttributeError: Illegal assignment of [1.0, 2.0] to cx. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/613',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore a negative stroke-width as browsers do',
      desc: 'A negative stroke-width such as stroke-width="-2" was kept as it was, so the drawing got a negative line width, which PDF does not allow. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/610',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Read the keywords of fill-rule, stroke-linecap and stroke-linejoin in any case',
      desc: 'The values of fill-rule, stroke-linecap and stroke-linejoin were only recognised in one exact spelling. They are now read in any case, with surrounding spaces ignored. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/611',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Drop the minus sign when number_format rounds a negative number to zero',
      desc: 'Drop the minus sign when number_format rounds a negative number to zero. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/520',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Remove a whole HTML comment in strip_tags',
      desc: 'striptags("a<!-- <b>old</b> -->c") returned "aold -->c" or similar leftovers, because a comment was matched only up to its first >. A comment is now removed as a whole. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/519',
      merged: 'Dec 2026',
    },
    {
      repo: 'mkdocstrings/griffe',
      logo: 'griffe-logo.jpg',
      org: 'mkdocstrings',
      stars: '711★',
      title: 'fix: Strip parameter names written with a space before the colon in Google docstrings',
      desc: 'In a Google docstring, foo : Description. produced the parameter name "foo " (reported as missing from the signature, with no type), and foo (int) : Description. produced the name "foo (int) ". Merged by pawamoy.',
      pr: 'https://github.com/mkdocstrings/griffe/pull/522',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.5k★',
      title: '[utils] Leave a query string after the file name out of download_from_url',
      desc: '…urlFor a URL such as https://host/model.pt?download=true, the cached file was named model.pt?download=true, and a / in the query string gave a name taken from the query. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2266',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.5k★',
      title: '[datasets] Apply the EXIF orientation in crop_bboxes_from_image',
      desc: 'The image readers apply the EXIF orientation of a photo, but cropbboxesfromimage did not, so for a rotated JPEG the recognition crops were cut from the unrotated image. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2263',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '68★',
      title: 'Accept a wildcard in == and != comparisons of version markers',
      desc: 'interpret() compares pythonversion, pythonfullversion and implementationversion as plain versions, so a . prefix is never matched. pythonversion == "3.13." is False on 3.13, and != is True. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/312',
      merged: 'Dec 2026',
    },
    {
      repo: 'yukinarit/pyserde',
      logo: 'pyserde-logo.jpg',
      org: 'yukinarit',
      stars: '855★',
      title: 'Deserialize an OrderedDict field as an OrderedDict',
      desc: 'Deserialize an OrderedDict field as an OrderedDict. Merged by yukinarit.',
      pr: 'https://github.com/yukinarit/pyserde/pull/843',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Count a tab after the space of a block quote marker as the columns it spans',
      desc: 'Count a tab after the space of a block quote marker as the columns it spans. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/360',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a setext underline from being the destination of a link reference definition',
      desc: 'Keep a setext underline from being the destination of a link reference definition. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/361',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'End a setext underline only with spaces and tabs',
      desc: 'A line of "=" or "-" under a paragraph, followed by a no-break space or another Unicode space, was taken as a setext heading underline, because the trailing whitespace of the pattern matched any whitespace. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/364',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a line that starts a block from being the destination of a link reference definition',
      desc: 'Keep a line that starts a block from being the destination of a link reference definition. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/353',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep an indented HTML block after a list out of the list when re-rendering Markdown',
      desc: 'An HTML block keeps the spaces before its first tag. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/354',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Read a heading only when the # is followed by a space or a tab',
      desc: 'CommonMark ends the opening # of a heading with a space or a tab, and strips the content of spaces and tabs only. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/355',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Open a code span after a backtick that a backslash escapes',
      desc: 'A backslash escapes the backtick after it, so that backtick is text and is not part of the run that opens a code span. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/356',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Leave the brackets inside a code span out of the pairing of link text',
      desc: 'A bracket inside a code span is code, not a bracket of the link text. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/357',
      merged: 'Dec 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep the spaces of a hard line break after a delimiter when re-rendering Markdown',
      desc: 'A "" or "" at the end of a line that has a hard line break of two spaces is text, because the spaces after it stop it from opening an emphasis. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/350',
      merged: 'Dec 2026',
    },
    {
      repo: 'PyCQA/docformatter',
      logo: 'docformatter-logo.svg',
      org: 'PyCQA',
      stars: '601★',
      title: 'fix: read standard input with its declared encoding',
      desc: 'A Latin-1 file with a # -- coding: latin-1 -- comment is formatted when given as a file, but docformatter - < file.py can crash with a Unicode error, depending on the locale. Merged by weibullguy.',
      pr: 'https://github.com/PyCQA/docformatter/pull/433',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '68★',
      title: 'Accept a file:/// URL in a requirement',
      desc: 'parserequirement(\'a @ file:///path/to/a.tar.gz\') raised SyntaxError: Invalid URL, because a file URL usually has an empty netloc. Such URLs are now accepted. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/311',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: raise FormatError for an unknown name in a list',
      desc: 'ExpressionValidator().validate(" MON,XXX") or " FOO,JAN " raised a bare KeyError instead of FormatError. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/144',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Take the other radius for a radius of auto on an ellipse',
      desc: 'An ellipse with ry="auto" read the radius as 0 and was not drawn. A radius of auto now takes the value of the other radius. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/612',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Read a percentage in r, rx, ry and stroke-width as a part of the viewport',
      desc: 'A circle with r="10%" got a radius of 10 whatever the size of the viewport. A percentage is now read as a part of the viewport. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/609',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '374★',
      title: 'Ignore an image with invalid data in a data URI instead of failing the conversion',
      desc: 'One image with broken base64 data stopped the whole conversion with an error. That image is now skipped and the rest is drawn. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/608',
      merged: 'Dec 2026',
    },
    {
      repo: 'yukinarit/pyserde',
      logo: 'pyserde-logo.jpg',
      org: 'yukinarit',
      stars: '855★',
      title: 'Fix serializing a flattened Optional field that is None',
      desc: 'A flattened Optional dataclass field set to None could not be serialized. It is now written as an empty value. Merged by yukinarit.',
      pr: 'https://github.com/yukinarit/pyserde/pull/833',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: convert a TypeVar by its bound or constraints',
      desc: 'A parameter typed with a TypeVar failed with "object is not callable". It is now converted by its bound, or by the union of its constraints. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1127',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Split an emoji from the words around it in words and the case functions',
      desc: 'words and the case functions did not separate an emoji from the text around it. They now split it as Lodash does. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/513',
      merged: 'Dec 2026',
    },
    {
      repo: 'Python-Markdown/markdown',
      logo: 'python-markdown-logo.png',
      org: 'Python-Markdown',
      stars: '4.3k★',
      title: 'Match the mailto scheme of an auto-mail link in any case',
      desc: 'An auto-mail link written with MAILTO: got the prefix twice. The scheme is now matched in any case. Merged by waylan.',
      pr: 'https://github.com/Python-Markdown/markdown/pull/1733',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.5k★',
      title: '[io] Accept a bytearray or memoryview in DocumentFile.from_files',
      desc: 'from_files failed on a bytearray or memoryview that from_pdf and from_images accept. It now reads them. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2261',
      merged: 'Dec 2026',
    },
    {
      repo: 'weblyzard/inscriptis',
      logo: 'inscriptis-logo.png',
      org: 'weblyzard',
      stars: '345★',
      title: 'fix: honour inline CSS declarations marked !important',
      desc: 'Text hidden with display: none !important appeared in the output. Declarations marked !important are now applied. Merged by AlbertWeichselbraun.',
      pr: 'https://github.com/weblyzard/inscriptis/pull/144',
      merged: 'Dec 2026',
    },
    {
      repo: 'PyCQA/docformatter',
      logo: 'docformatter-logo.svg',
      org: 'PyCQA',
      stars: '601★',
      title: 'fix: format standard input that starts with a byte order mark',
      desc: 'Text piped in with a byte order mark was returned unformatted without a message. It is now formatted and keeps the mark. Merged by weibullguy.',
      pr: 'https://github.com/PyCQA/docformatter/pull/430',
      merged: 'Dec 2026',
    },
    {
      repo: 'pikepdf/pikepdf',
      logo: 'pikepdf-logo.png',
      org: 'pikepdf',
      stars: '2.8k★',
      title: 'fix: report /Separation as the colorspace of a Separation image',
      desc: 'Reading the colorspace of a spot colour image raised NotImplementedError. It now returns /Separation. Merged by jbarlow83.',
      pr: 'https://github.com/pikepdf/pikepdf/pull/758',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Recognize PDF bytes that start with a byte order mark in from_files',
      desc: 'PDF bytes with a byte order mark were taken for an image. They are now read as a PDF. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2262',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: infer the type of a bare typing.Final field from its default',
      desc: 'A dataclass field annotated with a bare Final failed. Its type now comes from the default. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1125',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: apply a gradient set on a <use>',
      desc: 'A gradient set on a use element in an SVG was not applied to the referenced shapes. It is now applied. Merged by py-pdf.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2220',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Accept a PDF as a bytearray or memoryview in PDFSource',
      desc: 'A PDF held in a bytearray or memoryview failed with an invalid input type error. Both are now accepted. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2260',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Accept an image as a bytearray or memoryview in ImageSource',
      desc: 'An image held in a bytearray or memoryview was rejected when building a document. Both are now accepted. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2259',
      merged: 'Dec 2026',
    },
    {
      repo: 'PyCQA/docformatter',
      logo: 'docformatter-logo.svg',
      org: 'PyCQA',
      stars: '601★',
      title: 'fix: split the summary on the first run when the second line starts a new sentence',
      desc: 'The summary is now split on the first run, so a second run no longer changes the file again. Merged by weibullguy.',
      pr: 'https://github.com/PyCQA/docformatter/pull/425',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '68★',
      title: 'Keep the case of entry point names in read_exports() and write_exports()',
      desc: 'Entry point names are case-sensitive, but they came back in lower case. They are now kept as written. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/310',
      merged: 'Dec 2026',
    },
    {
      repo: 'pypa/distlib',
      logo: 'distlib-logo.svg',
      org: 'pypa',
      stars: '68★',
      title: 'Exclude only post-releases and pre-releases of V in >V and <V',
      desc: 'A requirement such as >1.7 rejected 1.7.1. It now follows PEP 440. Merged by vsajip.',
      pr: 'https://github.com/pypa/distlib/pull/292',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: reject a W without a day in the day of the month',
      desc: 'A day of the month field with W but no day was accepted by the validator. It is now rejected. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/143',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Remove the characters that XML does not allow from the text of the hOCR export',
      desc: 'A control character in the OCR text gave an hOCR file that could not be parsed. These characters are now removed from the exported text. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2255',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: read typing.Final[X] as X',
      desc: 'A dataclass field annotated Final[int] could not be given a value and failed with "Cannot instantiate". It is now read as the type inside Final. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1114',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Read an image from a bytearray or memoryview in read_img_as_numpy',
      desc: 'An image held in a bytearray or a memoryview failed with a TypeError. Both are now accepted like bytes. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2256',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Read CSS property names in any case',
      desc: 'A style such as FILL: red was ignored because property names were compared in lowercase only. They are now read in any case, custom properties excepted. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/605',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Honour !important in CSS declarations',
      desc: 'The !important flag of a declaration was not used, so a rule marked important could lose to a normal one. It is now honoured. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/603',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: accept a month name in any case in the validator',
      desc: 'The validator rejected a month name such as jan or Jan. Names in any case are now accepted. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/139',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Skip a style rule with an invalid selector instead of failing the conversion',
      desc: 'One style rule with an invalid selector, such as an undefined namespace prefix, failed the whole file. The rule is now skipped with a warning and the other rules still apply. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/606',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Draw a polygon or polyline up to a value of points that is not a number',
      desc: 'A value in points that is not a number failed the whole file. The points are now used up to that value, with a warning. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/607',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: treat typing.LiteralString as str',
      desc: 'A parameter annotated typing.LiteralString could not be given a value and failed with "Cannot instantiate". It is now read as a str, also inside list, Optional and Annotated. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1112',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Scale a 32-bit integer or float image to 8 bits in the Pillow readers',
      desc: 'A 32-bit integer or float image was converted to 8 bits without scaling, so it came out as a wrong, mostly white or black picture. It is now scaled to the 8-bit range like the other depths. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2246',
      merged: 'Dec 2026',
    },
    {
      repo: 'google/sentencepiece',
      logo: 'sentencepiece-logo.png',
      org: 'google',
      stars: '12.2k★',
      title: 'fix(python): accept a tuple of texts as a batch in encode and normalize',
      desc: 'A tuple of texts was treated as one text and failed, while the same texts in a list were encoded as a batch. A tuple is now a batch, like a list, in encode and normalize. Merged by google.',
      pr: 'https://github.com/google/sentencepiece/pull/1399',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Decode with Pillow an image that OpenCV does not read in read_img_as_numpy',
      desc: 'Some image files that OpenCV cannot read, such as certain formats, made read_img_as_numpy fail. They are now decoded with Pillow instead. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2240',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Ignore an invalid font-size instead of failing the conversion',
      desc: 'One invalid font-size, such as abc, made the whole file fail. It is now ignored with a warning and the size of the parent is used. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/604',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Skip a switch child with an empty requiredExtensions or systemLanguage',
      desc: 'A child of a switch with an empty requiredExtensions or systemLanguage was chosen, but browsers skip it. It is now skipped. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/602',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: parse a UTC offset into datetime.timezone',
      desc: 'A datetime.timezone option could not be given a value. It now reads offsets such as +02:00 and -0530, and UTC or Z. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1109',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Use href instead of xlink:href when an element has both',
      desc: 'When an element had both href and xlink:href, the old xlink:href won. The plain href now wins, as in browsers. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/601',
      merged: 'Dec 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'ROB: Read a null /Rotate as no rotation',
      desc: 'A page with /Rotate set to null made the page rotation raise an error. A null value now counts as a missing key, so the page is not rotated. Merged by the pypdf maintainers.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4564',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Read rgb() and hsl() colors in the CSS Color 4 syntax',
      desc: 'Colors written with spaces and a slash, such as rgb(0 128 255 / 50%), were not read. They now work like the comma form. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/599',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Do not draw a rect, circle or ellipse with a negative size',
      desc: 'A shape with a negative width, height or radius was drawn. It is now left out, as SVG says. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/600',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: parse a time of day into datetime.time',
      desc: 'A datetime.time option could not be given a value. It now uses time.fromisoformat like date and datetime. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1108',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: treat only negated Flag members as an explicit empty value',
      desc: 'Giving only negated members of a Flag option, such as --perms.no-read, crashed or kept the default. It now means an empty flag value. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1107',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: reject a step of 0 in the validator',
      desc: 'The validator accepted a step of 0 such as */0, which has no meaning. A step must now be at least 1 in every field. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/137',
      merged: 'Dec 2026',
    },
    {
      repo: 'google/sentencepiece',
      logo: 'sentencepiece-logo.png',
      org: 'google',
      stars: '12.2k★',
      title: 'fix(python): accept bytes-like serialized protos',
      desc: 'Loading a model or a proto from a bytes-like object such as a bytearray or a memoryview failed. They are now accepted like bytes. Merged by google.',
      pr: 'https://github.com/google/sentencepiece/pull/1394',
      merged: 'Dec 2026',
    },
    {
      repo: 'dgilland/pydash',
      logo: 'pydash-logo.svg',
      org: 'dgilland',
      stars: '1.4k★',
      title: 'Keep the letters of an ordinal in lower case in camel_case',
      desc: 'camel_case turned an ordinal such as 1st into 1St. The letters after a number are now kept in lower case. Merged by dgilland.',
      pr: 'https://github.com/dgilland/pydash/pull/512',
      merged: 'Dec 2026',
    },
    {
      repo: 'pytest-dev/pyfakefs',
      logo: 'pyfakefs-logo.png',
      org: 'pytest-dev',
      stars: '758★',
      title: 'Raise ENOTDIR in chmod, utime and truncate for a file path with a trailing separator',
      desc: 'The fake file system accepted a file path with a trailing separator in chmod, utime and truncate. It now raises ENOTDIR like the real one. Merged by pytest-dev.',
      pr: 'https://github.com/pytest-dev/pyfakefs/pull/1384',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: read a negative fraction such as -1/2 as a value, not an option',
      desc: 'A negative Fraction value was taken for an option and failed. It is now read as a value like other negative numbers. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1106',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Do not draw the text of a hidden tspan',
      desc: 'Text in a tspan with display none or visibility hidden was drawn. Hidden text now keeps its space but is not drawn. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/598',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Give an svg that a use refers to the size of the use',
      desc: 'The width and height of a use that refers to an svg were ignored, so it could fill the whole viewport. They now apply, as in browsers. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/594',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: reject a weekday occurrence of 0 in the validator',
      desc: 'The validator accepted a 0th Monday such as MON#0, which does not exist. The weekday occurrence must now be 1 to 5. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/136',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Keep the symbols, dashes and ellipses of the text in the AsciiDoc export',
      desc: 'The AsciiDoc export changed text such as (C), -- and ... into other characters when rendered. The OCR text is now kept as it is. Merged by mindee.',
      pr: 'https://github.com/mindee/doctr/pull/2244',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Ignore an invalid length instead of failing the conversion',
      desc: 'One invalid length made the whole file fail. It is now ignored with a warning, and units are read in any case. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/597',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: convert the elements of a deque like those of a list',
      desc: 'A deque[int] parameter returned strings and rejected a repeated option. It now follows the same rules as list. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1105',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Draw a path up to the first command that lacks numbers',
      desc: 'A path with a command that lacks numbers made the whole file fail. As in browsers, it is now drawn up to that command. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/596',
      merged: 'Dec 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'fix: report an unknown time zone as a coercion error',
      desc: 'An unknown ZoneInfo value crashed the command line app with a traceback. It is now reported as a normal invalid value error. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1099',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Draw a polygon or polyline with an odd number of coordinates',
      desc: 'Such a shape was left out completely, also inside a clipPath. As in browsers, only the unpaired last coordinate is now dropped. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/595',
      merged: 'Dec 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'fix: describe a list with a step of 1 without "every 1 hours"',
      desc: 'A step of 1 inside a list was described literally. It is now simplified, keeping how Cronie combines the day of month and the day of week. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/134',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Leave out a path that does not start with a moveto',
      desc: 'One path with data that did not start with a moveto made the whole file fail. Such a path is now skipped with a warning, as in browsers. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/593',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'fix: raise TypeError when a model or benchmark filter is a single string',
      desc: 'Passing one string, such as model_types="dense", silently returned no models, and other filters failed with errors about single letters. Both functions now raise a TypeError. Merged by embeddings-benchmark.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6045',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Use the other radius of an ellipse for a missing or auto one',
      desc: 'An ellipse with only one radius was not drawn. As in SVG 2 and Chrome, the missing radius now takes the value of the other one. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/592',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Read the fallback color of a url() paint',
      desc: 'A paint such as fill="url(#a) blue" was not painted at all, even when the gradient existed. The gradient is now painted, and the fallback is used when the reference is missing, for fill and stroke. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/591',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Read the stop-opacity of a gradient stop as a percentage and limit it to 0 to 1',
      desc: 'A stop-opacity of 50% was read as fully opaque, and values such as 2 or -1 were kept as they were. It is now read like the other opacities; today this shows in gradients with no extent. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/590',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Start a command after z at the start of the closed subpath',
      desc: 'In a path, a command after z was applied from the last point before it, so relative commands and H and V drew in the wrong place. It now starts at the start of the closed subpath; the bounds of 7 test paths match Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/589',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Leave out an element with a transform that cannot be inverted',
      desc: 'An element with transform="scale(0)" or another matrix with no inverse made drawing the result raise ZeroDivisionError, so one hidden element made the whole file fail. The element is now left out, as it should not be rendered. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/588',
      merged: 'Dec 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Read numbers without a separator in points and transform',
      desc: 'SVG needs no separator where a sign or a decimal point starts the next number. A polygon with points="10-10 ..." made the whole file fail and transform="translate(50-5)" was ignored. Both are now read as Chrome reads them. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/587',
      merged: 'Dec 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Escape the tildes of the text in the Markdown export',
      desc: 'Markdown reads ~~~ at the start of a line as a code block and ~~text~~ as struck-through text, so OCR text could change how the exported page rendered. The tilde is now escaped like the other Markdown characters. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2243',
      merged: 'Dec 2026',
    },
    {
      repo: 'embeddings-benchmark/mteb',
      logo: 'mteb-logo.png',
      org: 'embeddings-benchmark',
      stars: '3.5k★',
      title: 'Raise TypeError when a task filter is a single string',
      desc: 'get_tasks read a single string such as task_types="Retrieval" as a list of letters, so it silently returned no task or failed with a confusing error. It now raises a TypeError that names the parameter and shows the list form to use. Merged by Samoed.',
      pr: 'https://github.com/embeddings-benchmark/mteb/pull/6008',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Start the dashes of a stroke at its stroke-dashoffset',
      desc: 'The stroke-dashoffset was never read, so a line that an animated icon hides with it was drawn in full and offset dashes were in the wrong place. The dash pattern now starts at the offset, including inherited, styled and negative values. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/586',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '373★',
      title: 'Paint a gradient fill with the fill-opacity and the opacity of its shape',
      desc: 'The fill-opacity and opacity of a shape were ignored for a gradient fill, so overlays and glossy highlights in SVG logos were painted fully opaque. Linear and radial gradients now use the opacity of the shape and its groups, matching Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/585',
      merged: 'Nov 2026',
    },
    {
      repo: 'lmcinnes/umap',
      logo: 'umap-logo.png',
      org: 'lmcinnes',
      stars: '8.3k★',
      title: 'Raise a ValueError for labels that are a pandas categorical of strings',
      desc: 'UMAP.fit with labels given as a pandas categorical of strings failed deep inside numba with a TypingError. It now raises a ValueError that explains the problem and how to convert the labels to numbers. Merged by lmcinnes.',
      pr: 'https://github.com/lmcinnes/umap/pull/1373',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Draw a stroke of currentColor in black when no color is set',
      desc: 'A stroke of currentColor was not drawn when no color was set, so icons such as the Feather and Lucide sets, which put stroke="currentColor" on the root, came out with no lines. It is now black, as in browsers and as a fill already was. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/584',
      merged: 'Nov 2026',
    },
    {
      repo: 'pytest-dev/pyfakefs',
      logo: 'pyfakefs-logo.png',
      org: 'pytest-dev',
      stars: '758★',
      title: 'Raise ENOTDIR for a path below a regular file in open, rename and link',
      desc: 'For a path below a regular file, the real filesystem raises NotADirectoryError for open and for the source of os.rename or os.link, but the fake filesystem of pyfakefs raised FileNotFoundError, and os.access raised instead of returning False. It now behaves like the real one, with the new tests also run against the real filesystem. Merged by mrbean-bremen.',
      pr: 'https://github.com/pytest-dev/pyfakefs/pull/1381',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Scale a symbol to the viewport of the use that references it',
      desc: 'The viewBox of a <symbol> was ignored, so a <use> with a width and a height drew it at its own size and icon sprites were not scaled. The viewBox is now fitted to the viewport of the <use>, with preserveAspectRatio, checked against Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/583',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Clip the content of a nested svg to its viewport',
      desc: 'Content outside the viewport of a nested <svg> was drawn over the rest of the drawing. It is now clipped as in browsers unless overflow is visible or auto, and drawings that already fit are left unchanged. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/582',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Move the viewBox of a nested svg to the corner of its viewport',
      desc: 'The x and y of the viewBox of a nested <svg> were ignored, so a viewBox of "10 10 30 30" drew its content shifted by 10 in both directions and out of its viewport. The content is now moved by minus x and y, for every preserveAspectRatio, checked against Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/581',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Scale every viewport of a page and accept an empty /VP in scale()',
      desc: 'PageObject.scale() read only the first entry of /VP. An empty array, written by some real PDF tools, raised IndexError, an indirect viewport raised TypeError, and the boxes of other viewports kept the old coordinates. Every viewport is now scaled and unusable entries are skipped. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4491',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Read a null /AcroForm or /Annots as missing in update_page_form_field_values() and xfa',
      desc: 'PdfWriter.update_page_form_field_values() and PdfReader.xfa failed with TypeError: NullObject is not iterable when a PDF had a null /AcroForm or /Annots. A null entry, or a reference to the null object, is now read as missing, so each gives the same error, warning or None as a file without the entry. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4548',
      merged: 'Nov 2026',
    },
    {
      repo: 'narwhals-dev/narwhals',
      logo: 'narwhals-logo.svg',
      org: 'narwhals-dev',
      stars: '1.8k★',
      title: 'Return typed empty columns from Series.hist with no bins',
      desc: 'Series.hist() with bin_count=0, or with one bin edge or none, returned zero rows with the wrong dtypes: Float64 for the count on pandas-like backends and Unknown on PyArrow. The empty result now has the same Float64 breakpoint and Int64 count columns as a result with data. Merged by MarcoGorelli.',
      pr: 'https://github.com/narwhals-dev/narwhals/pull/4214',
      merged: 'Nov 2026',
    },
    {
      repo: 'narwhals-dev/narwhals',
      logo: 'narwhals-logo.svg',
      org: 'narwhals-dev',
      stars: '1.8k★',
      title: 'Return True from Series.is_sorted on PyArrow for fewer than two values',
      desc: 'On the PyArrow backend, Series.is_sorted() returned None instead of a bool for a series of zero or one values, because there is nothing to compare. Polars and pandas return True. PyArrow now returns True as well, and longer series are unchanged. Merged by MarcoGorelli.',
      pr: 'https://github.com/narwhals-dev/narwhals/pull/4242',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[io] Escape the named character references of the text in the Markdown export',
      desc: 'Markdown reads a named character reference as the character it names, so the OCR text "&copy; 2024" of a page was exported as "© 2024" and "&lt;div&gt;" as "<div>". The Markdown export now escapes the ampersand of a real HTML5 reference, while "R&D", "AT&T" and a lone ampersand are kept as they are. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2241',
      merged: 'Nov 2026',
    },
    {
      repo: 'Salamek/cron-descriptor',
      logo: 'cron-descriptor-logo.svg',
      org: 'Salamek',
      stars: '187★',
      title: 'Describe a step of 1 without saying "every 1 minutes"',
      desc: 'A cron expression with a step of 1 was described as "Every 1 hours" or "every 1 minutes". A step of 1 now uses the same wording as a star for that field, so the text reads "Every hour, starting at 01:00". It reuses existing strings, so no new translations were needed. Merged by Salamek.',
      pr: 'https://github.com/Salamek/cron-descriptor/pull/132',
      merged: 'Nov 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'Treat a path with a name that is too long as not existing in validators.Path',
      desc: 'validators.Path called path.exists(), which raises OSError (ENAMETOOLONG) for a name longer than the file system allows, so a long value gave a traceback instead of a validation error. A name that is too long cannot exist, so it is now reported like any other missing path, and other OSErrors still propagate. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1098',
      merged: 'Nov 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check Pattern and Match annotations',
      desc: 'Correctness: Pattern and Match had no checker, so the str or bytes argument was ignored: re.compile(b\'x\') passed as Pattern[str], and a compiled pattern passed as Match[str]. The checker now verifies the kind of object and the str or bytes flavour the pattern was compiled from. Merged by jaraco.',
      pr: 'https://github.com/agronholm/typeguard/pull/576',
      merged: 'Nov 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the contents of Counter annotations',
      desc: 'Correctness: Counter had no checker registered, so a plain dict passed as Counter[str] and Counter({1: 2}) passed as Counter[str] too. Counter gets its own checker with a single key argument, since its values are always counts and not the two arguments check_mapping unpacks. Merged by jaraco.',
      pr: 'https://github.com/agronholm/typeguard/pull/575',
      merged: 'Nov 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the contents of ChainMap, defaultdict and OrderedDict annotations',
      desc: 'Correctness: ChainMap, defaultdict and OrderedDict had no checkers registered, so their key and value types were dropped, and a plain dict passed as OrderedDict[str, int] or as a DefaultDict. The concrete types are now looked up through check_mapping, which already covers the contents, so one code path serves all three. Merged by jaraco.',
      pr: 'https://github.com/agronholm/typeguard/pull/574',
      merged: 'Nov 2026',
    },
    {
      repo: 'agronholm/typeguard',
      logo: 'typeguard-logo.svg',
      org: 'agronholm',
      stars: '1.8k★',
      title: 'Check the contents of dictionary view annotations',
      desc: 'Correctness: KeysView, ValuesView and ItemsView had no checkers, so their arguments were dropped and d.items() passed as ItemsView[int, str], the exact reverse of the real types. The views are now checked element by element like the other collections, and ItemsView reports the key and the value separately as check_mapping does. Merged by jaraco.',
      pr: 'https://github.com/agronholm/typeguard/pull/573',
      merged: 'Nov 2026',
    },
    {
      repo: 'lmcinnes/umap',
      logo: 'umap-logo.png',
      org: 'lmcinnes',
      stars: '8.3k★',
      title: 'Accept scipy sparse arrays as input',
      desc: 'fit, transform and update kept a csr_array, csc_array or coo_array as it was, and the sparse code then failed in numba with a TypingError, while the same data as a csr_matrix worked. The validated sparse input is now converted to a csr_matrix at the three check_array(accept_sparse="csr") sites, so dense and csr_matrix input take the same path as before. Merged by lmcinnes.',
      pr: 'https://github.com/lmcinnes/umap/pull/1369',
      merged: 'Nov 2026',
    },
    {
      repo: 'BrianPugh/cyclopts',
      logo: 'cyclopts-logo.png',
      org: 'BrianPugh',
      stars: '1.3k★',
      title: 'Report an invalid Decimal or Fraction value as a coercion error',
      desc: 'A Decimal option given something that is not a number (--price=abc) showed a traceback: Decimal("abc") raises decimal.InvalidOperation and Fraction("3/0") raises ZeroDivisionError, and neither is a ValueError, so the scalar conversion let them escape instead of reporting a CoercionError as it does for an invalid int. Both are ArithmeticError, like the OverflowError already handled there, so the CLI now exits with code 2 and names the token and the type. Merged by BrianPugh.',
      pr: 'https://github.com/BrianPugh/cyclopts/pull/1097',
      merged: 'Nov 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Place text without width in a column without width',
      desc: 'The stream parser raised ZeroDivisionError in get_table_index() when every glyph on a page had no width, because the only column then had no width and the overlap of a text line is divided by it (pypdf test file issue3156.pdf). A text line that lies on a column without width now counts as covering it, as calculate_assignment_error() already does, so the table is returned with an accuracy of 100. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/888',
      merged: 'Nov 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Skip a table area without text in the stream parser',
      desc: 'The stream parser failed when the area it found for a table had no text or only whitespace: ValueError: max() iterable argument is empty in _join_rows(), or TypeError: cannot unpack non-iterable NoneType object when the text was outside the area. 10 of 1,764 PDFs of other projects hit it. Such an area now gets the existing "No tables found in table area" warning and is skipped. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/886',
      merged: 'Nov 2026',
    },
    {
      repo: 'google/sentencepiece',
      logo: 'sentencepiece-logo.png',
      org: 'google',
      stars: '12.2k★',
      title: 'Accept path-like objects for model_file and rule_tsv in the Python wrapper',
      desc: 'SentencePieceProcessor (model_file=, Load(), LoadFromFile(), from_file()) and SentencePieceNormalizer (model_file=, rule_tsv=) passed the value straight to the C++ extension, which only takes str, so a pathlib.Path raised TypeError, although SentencePieceTrainer.Train() already accepted one. The three call sites now convert with os.fsdecode(os.fspath(...)), as ConvertToFlatbuffer() does. Merged by taku910.',
      pr: 'https://github.com/google/sentencepiece/pull/1393',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Read a null /AcroForm, /Fields or /Annots as missing in reattach_fields()',
      desc: 'PdfWriter.reattach_fields() only treated absent keys as missing. A real file with an /AcroForm that points to an object that does not exist, and one written by Ruby CombinePDF with /Annots null, failed with TypeError: NullObject is not subscriptable or iterable. A null entry, or a reference to the null object, is now read as missing, so the widgets are still reattached. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4492',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Follow a chain of gradients that refer to each other with href',
      desc: 'A gradient that referred with href to one that referred to another took the attributes of the first one only, because the merged gradient kept the href of the gradient that referred to it, which was already visited. The gradient at the end of such a chain had no stops and was not painted at all. The whole chain is now followed, and a cycle of hrefs still ends. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/578',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read the percentages of a gradient when its units are known',
      desc: 'A percentage in the geometry of a gradient was resolved against the units of the element that wrote it, so a gradient that only added x2=50% to one in userSpaceOnUse read it as 0.5 user units and was a flat color. The percentages are now kept as fractions and resolved against the viewport once the gradients are merged. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/577',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Stretch a clipPath in the units of the bounding box with the element',
      desc: 'A clipPath with clipPathUnits objectBoundingBox has coordinates that are fractions of the bounding box of the element it clips. They were read as user units, so the clip was a tiny shape at the origin and the element disappeared. The clip is now stretched to the bounding box of a shape or a group, as in browsers. Against Chrome the pixels that differ went from 79% to under 1%. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/576',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Indent the blocks of a footnote after the first one when re-rendering Markdown',
      desc: 'A footnote with more than one block, such as a second paragraph, a quote or a code block, was written with all the blocks after the first at the start of the line, so they were outside the footnote when the output was parsed again. They are now indented by four spaces, as the ones of a list item are, with the same prefix handling, in a list or a quote too. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/352',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Stretch a gradient in the units of the bounding box with the box',
      desc: 'A gradient in the units of the bounding box is in the space of the box and is stretched with it. On a shape that is not square svglib drew it in the user space, so a radial gradient was a circle where browsers draw an ellipse, and the lines of a slanted linear gradient were perpendicular to the axis. It is now painted with the matrix of the box, the one gradientTransform already uses, and a square box or an axis along x or y is unchanged. Against Chrome the pixels that differ went from 17% and 16% to 1% and 0%. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/572',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Align the viewBox of a nested svg to the top for yMin and to the bottom for yMax',
      desc: 'The preserveAspectRatio of a nested svg with yMin or yMax put the viewBox at the wrong edge: xMidYMin meet put it at the bottom and xMidYMax meet at the top, because the vertical alignment was written for the PDF space of the outermost svg, with y upward, but a nested viewport is in the space of its parent, where y goes downward. With the change all the bounds match Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/571',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read the percentages of a gradient in user space units as percentages of the viewport',
      desc: 'A gradient with gradientUnits userSpaceOnUse and a percentage in x1, y1, x2, y2, cx, cy, fx, fy or r, such as x2=50%, read it as a fraction of 1 user unit, so the gradient was a flat color over the whole shape. In user space a percentage is of the viewport, as in browsers: of its width for the x values, of its height for the y values and of the normalized diagonal for r. Against Chrome none of 4 gradients differ now; before, 17% to 80% of the pixels did. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/570',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape a block marker that starts a continuation line inside a link or image title',
      desc: 'A link or image title can span several lines, and a line of it that started with a block marker was written without an escape. When the output was parsed again the dash or hash began a list or heading of its own and the link was cut short. The lines of a title after the first one are now escaped like the continuation lines of the text around it, for links and images; a title with a quote in it, or whose second line is not a marker, is written as before. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/351',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape a block marker that starts a continuation line inside an emphasis, link or image',
      desc: 'Only the children of a paragraph escaped a block marker at the start of a continuation line. Inside an emphasis, a link or an image the line was written without the escape, so a dash, a hash, a quote marker or a fence began a list, heading, quote or code block of its own when the output was parsed again. The paragraph loop is now a shared helper that emphasis, links and images use too, so each continuation line gets the same escape. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/349',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read the CSS-wide keywords of the font-family and font-size',
      desc: 'A font-family of inherit made the SVG fail with KeyError: No suitable font for family=inherit, and a font-size of unset or initial failed with ValueError: Unable to parse unset as a length. Inherit and unset are now the font of the parent, as the font is inherited, and initial is the default font family and the medium font size, 16px, on a text and on a tspan, in an attribute or in a style. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2238',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape a block marker on the line after an escaped backslash when re-rendering Markdown',
      desc: 'The line break after an escaped backslash stayed inside the text, because the backslash of the escape was also read as the start of a hard line break that was then dropped as overlapping it. A marker such as a dash or a hash at the start of the next line began a list or a heading when the output was parsed again. LineBreak.find() now skips a backslash that is itself escaped, so only the newline is left and it parses as a soft line break, which the renderer already escapes. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/347',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape the whole run of delimiters that starts a continuation line when re-rendering Markdown',
      desc: 'A continuation line that starts with an indented run of delimiters, such as three asterisks, was written back with only its first character escaped, so the rest of the run still paired with the emphasis opened on the line before and changed the text. MarkdownRenderer now escapes the whole run, for asterisks and underscores alike, and the expectations for the old output were updated. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/348',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep the marker of a list item that starts with an empty quote when re-rendering Markdown',
      desc: 'A list item that starts with an empty quote (a dash followed by a lone greater-than sign) lost its marker when MarkdownRenderer wrote it back and came out as an indented quote. The empty quote renders as a blank line, which wrote the prefix of the following lines instead of the first line of the item. render_blank_line() now writes the prefix of the line it is on, so the marker stays, also for a nested item and an ordered one. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/345',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Start the next list item after a link reference definition that takes the first line of an item',
      desc: 'A link reference definition as the first line of a list item left the item with the prefix of its first line, so the marker of the next item was read as part of the item and the two items became one, where cmark gives an empty item followed by one with the text. LinkRefDef.parse() now leaves the position where the next item can start, also for an ordered list with alike markers. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/344',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: accept a polyline in a clipPath',
      desc: 'A <polyline> in a <clipPath> failed with TypeError: ShapeBuilder.polyline() takes 2 positional arguments but 3 were given, because polyline() did not take the clipping_path argument of the other shape builders. It now clips with the area it encloses, as a polygon does, whether or not its last point is the first. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2228',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Apply the gradientTransform of a gradient',
      desc: 'The gradientTransform of a linear or radial gradient was ignored, so a gradient rotated or scaled by Figma or Illustrator ran in the wrong direction. It is now applied, in the units of the bounding box and in user space, and taken from the gradient it refers to by href; a radial gradient scaled by it is an ellipse, spreadMethod periods are counted in the gradient space, and a transform that cannot be inverted paints nothing, as in Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/568',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Paint a gradient with no extent in the color of its last stop',
      desc: 'A linear gradient whose two ends were in the same place, or a radial gradient with a radius of 0, was painted in the first color or in black. As the specification says, it is now one color, with the color and opacity of its last stop, in both units. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/569',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Repeat a gradient with spreadMethod reflect or repeat past its ends',
      desc: 'A gradient with spreadMethod="reflect" or "repeat" was painted black past its ends. Its stops are now laid one period after the other over the shape, every other period back to front for reflect, along the axis for a linear gradient and the radius for a radial one; a gradient that would need more than 200 periods or 10,000 stops is padded. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/567',
      merged: 'Nov 2026',
    },
    {
      repo: 'ocrmypdf/OCRmyPDF',
      logo: 'ocrmypdf-logo.png',
      org: 'ocrmypdf',
      stars: '35.4k★',
      title: 'Warn when --pages names pages beyond the end of the document',
      desc: 'ocrmypdf --pages 7 in.pdf out.pdf on a 6-page file ran to the end, exited 0 and OCRed nothing, with no hint that page 7 does not exist; --pages 5-8 quietly dropped 7 and 8. It now logs which pages the file does not have, still processes the ones it has and keeps the exit code. Merged by jbarlow83.',
      pr: 'https://github.com/ocrmypdf/OCRmyPDF/pull/1785',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read an opacity of inherit',
      desc: 'opacity="inherit" made the SVG fail with ValueError: could not convert string to float, while fill-opacity and stroke-opacity already accepted it. The keyword is now read, in any letter case, in an attribute or in a style, and the element keeps the opacity of its parent. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2222',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: complete the dash pattern of the content of a pattern',
      desc: 'A stroke-dasharray without a stroke-dashoffset, or the reverse, on a shape inside a <pattern> made the PDF fail with TypeError: cannot produce PDF representation for value Ellipsis. The tile style now starts with the same dash pattern and phase as the rest of the drawing. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2221',
      merged: 'Nov 2026',
    },
    {
      repo: 'narwhals-dev/narwhals',
      logo: 'narwhals-logo.svg',
      org: 'narwhals-dev',
      stars: '1.8k★',
      title: 'Return an integer count from Series.hist on empty or all-null data',
      desc: 'On pandas, Series.hist() returned count as Int64 when the series had data, but as Float64 when it was empty or all-null, because the zeros were made without a dtype. The count is now int64 in both cases, and on polars older than 1.15 an all-null series no longer crashes bin_count=. Merged by FBruzzesi.',
      pr: 'https://github.com/narwhals-dev/narwhals/pull/4047',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read hwb() colors',
      desc: 'hwb() colors of CSS Color 4 were not read and the shape was not drawn. They are now converted to sRGB with the algorithm of the specification: the hue in deg, grad, rad or turn, whiteness and blackness as percentages or numbers, none, the opacity after a slash, and the gray of a whiteness plus blackness of 100% or more. I compared 30 values with the colors Chrome computes. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/560',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read currentColor as the stop-color of a gradient stop',
      desc: 'stop-color: currentColor made svg2rlg() fail with an AttributeError, because the color was a string and the stop code called clone() on it. It is now the color of the stop, inherited from its ancestors as in browsers, or black when none is set, with the keyword in either case and with important. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/559',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Apply CSS rules to the stops of a gradient',
      desc: 'The stop-color and stop-opacity of a stop were read from its attributes and style attribute only, so a stop styled by a CSS rule was black. Illustrator exports gradients this way, with a class for each stop. The rules of every style element are now known before the gradients are read, and a style element applies to the whole document. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/558',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a backslash before a line break from joining the line break when re-rendering Markdown',
      desc: 'A backslash in the text at the end of a line (foo backslash, a space, a newline) was written next to the line break, so the two joined into a hard line break and the text changed. The backslash is now escaped. Found by round-tripping random documents. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/340',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Indent the lists that are next to a list before an indented code block when re-rendering Markdown',
      desc: 'Only the last list before an indented code block was indented, so a list of another kind before it read the indented one as a sublist and the structure changed. All the lists of the run are now indented. Found by round-tripping random documents. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/342',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Limit the offset of a gradient stop to 0 to 1 and to at least the previous one',
      desc: 'A gradient stop with an offset above 1, below 0 or before the previous stop was placed where the offset said, so the colors ran backwards or past the end of the gradient. The offset is now kept between 0 and 1 and is at least the offset of the previous stop, as in the specification. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/564',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Take the attributes a gradient does not set from the gradient it refers to',
      desc: 'A gradient that refers to another one with href did not take its coordinates, units and spread method from it, so a gradient that only added stops lost its direction. Each attribute the gradient does not set is now taken from the one it refers to, and the ones it sets are kept. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/563',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read var() in the stop-color and stop-opacity of a gradient stop',
      desc: 'Figma writes the colors of a gradient as stop-color var(--fill-0, #171D25), and svglib did not read var() in a stop, so the stop and the whole gradient were black. The var() is now replaced by the custom property of the stop or of an ancestor, or by its fallback. I compared 6 gradients with Chrome. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/562',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape a block marker that starts a continuation line of a multi-line setext heading when re-rendering Markdown',
      desc: 'A continuation line of a heading written over several lines lost its indentation when written back, so a line starting with a dash, a hash or a quote mark became a list, a heading or a quote of its own and cut the heading short. Those lines are now escaped. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/341',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep an HTML tag that starts a paragraph continuation line in the paragraph when re-rendering Markdown',
      desc: 'A paragraph line that started with an HTML tag such as a comment or a div ended the paragraph when it was written without its indentation, so the text was split into a block of its own. Found in a sentence-transformers template. The line is now indented, or its less-than sign escaped. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/339',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape an asterisk in the text of emphasis when re-rendering Markdown',
      desc: 'A star in the text of emphasis (written __*nix__ or _*_) joined the star that MarkdownRenderer writes around it, so the bold word *nix came back as a star followed by bold text. The star in the text is now escaped. Found in the Python-Markdown docs. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/338',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a numbered continuation line in its list item or quote when re-rendering Markdown',
      desc: 'A paragraph line inside a list item or quote that started with a number such as 2026. was written without indentation and read as a new list, which split the item. Found in the release notes of pikepdf and OCRmyPDF. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/337',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a list that starts a list item inside it when re-rendering Markdown',
      desc: 'When a list item starts with another list, MarkdownRenderer wrote the marker of the outer item before every item of the inner list, so one nested list broke into separate outer items. The inner list now stays inside the first item. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/330',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep an indented code block after a list out of the list when re-rendering Markdown',
      desc: 'An indented code block can follow a list only when the content of its items starts past column 4, but the markers were written without that indentation, so the code was read as a paragraph of the last item (the build commands of the Liberation fonts README ended up in a list item). The markers are now indented when a code block follows. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/322',
      merged: 'Nov 2026',
    },
    {
      repo: 'jawah/charset_normalizer',
      logo: 'charset-normalizer-logo.jpg',
      org: 'jawah',
      stars: '811★',
      title: 'Fix --normalize output name for files without an extension',
      desc: 'normalizer --normalize put the detected encoding before the last dot-separated part of the file name, which for a file without an extension is the whole name, so README became cp1252.README while sample.txt gave sample.cp1252.txt. The name is now split with os.path.splitext(), so README gives README.cp1252 and a dotfile no longer gets the encoding in front. Merged by Ousret.',
      pr: 'https://github.com/jawah/charset_normalizer/pull/838',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read var() with the custom property or its fallback',
      desc: 'Figma and VS Code write colors that a theme can change, such as fill="var(--fill-0, #171D25)", and svglib did not read var(): the shape was not drawn. It is now the custom property of the element or an ancestor, set in a style attribute or a CSS rule, or else its fallback. One substitution is limited in replacements, in length and in work, as the review found that a small SVG could otherwise make it take exponential time. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/554',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read oklch() and oklab() colors',
      desc: 'oklch() and oklab() of CSS Color 4, which appear in the SVG of design tools and in social preview images, were not read: the shape was not drawn. They are converted to sRGB with the matrices of Björn Ottosson, with the lightness as a number or a percentage, the hue with deg, grad, rad or turn units, none as 0 and an opacity after the slash. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/555',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Clip away the elements of a clipPath without shapes',
      desc: 'A <clipPath> without any shape clips everything away in browsers, because its clip region is empty. svglib returned no clipping path for it, so clip-path="url(#clip)" drew the whole element. Such an element is now clipped away. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/553',
      merged: 'Nov 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Reject a reversed page range in the pages spec',
      desc: 'A reversed range such as pages="3-1" selected no page, so read_pdf() returned an empty TableList without any error, while the other mistakes in a pages spec raise. "5-end" on a 3-page PDF did the same. A range that ends before it starts now raises a ValueError, and the first page of the range is checked against the page count first. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/878',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'BUG: Ignore a missing or null normal appearance when collecting fonts',
      desc: '_get_fonts_walk() read the normal appearance /AP /N with ["/N"].get_object(), so an annotation whose appearance dictionary only had /D raised KeyError, and a widget with /N pointing to the free object 0 (test_4614.pdf from the PyMuPDF test files) raised AttributeError. A missing or null /N now collects nothing and anything else logs a warning, while the fonts of the annotation itself are still collected. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4442',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'ROB: Read an ICC profile without /N with the known number of components',
      desc: 'The stream of an /ICCBased color space must have /N, but pdf-bad-color-space.pdf from the unstructured example files has a profile with only /Filter, so page.images failed with KeyError: \'/N\'. The profile is now read with the number of components already known from the image (3 for the JPEG of that file), and an /N that is given still wins. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4443',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: apply the transforms of a userSpaceOnUse gradient from the inner group outwards',
      desc: 'A userSpaceOnUse gradient on a shape inside nested transformed groups got the transforms of the groups in the wrong order, so with scale(2) around translate(10 0) its /Matrix moved by 10 instead of 20 and the gradient was misaligned with its shape. It now uses the same order as the shape itself, as bounding-box gradients and pattern cells already do. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2218',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: place a bounding-box gradient with the transforms of its ancestors',
      desc: 'A gradient in objectBoundingBox units (the default) on a shape inside a transformed group was placed as if the group had no transform, which is how Graphviz draws every graph, so its radial gradient nodes came out as a single color. The same transforms that a userSpaceOnUse gradient already got are now applied to the bounding box. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2212',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Read SVG and percent-encoded data: URIs in image()',
      desc: 'WordPress puts a placeholder data:image/svg+xml,%3Csvg... in the src of every lazy-loaded image, and write_html() and pdf.image() failed on it with NotImplementedError. Percent-encoded data: URIs are now read as RFC 2397 says, together with the SVG ones. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2190',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: apply the letter-spacing of text',
      desc: 'The labels of spaCy\'s displaCy diagrams use letter-spacing: 2px and Inkscape writes it on every text, but fpdf2 ignored it. It is now applied with the PDF character spacing operator, inherited, with em and ex relative to the font size, and kept in the widths so text-anchor stays right. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2204',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read rgb() with channels that are not integers',
      desc: 'Mermaid writes its theme colors as rgb(45,179.9999999999,184.5), and an rgb() with a channel that is not an integer failed with ValueError. It is now read as in CSS Color 4, while integers and percentages still use fpdf2\'s own parser and malformed values are rejected. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2207',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: apply a gradient that is not in a <defs>',
      desc: 'Gradients were only found in a <defs>, so shapes using one anywhere else got no fill or stroke. Mermaid writes one in the group of each link of a Sankey diagram, so every link was missing. A gradient is now parsed the first time a url() refers to it. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2210',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: draw a solid line for a stroke-dasharray of zeros',
      desc: 'stroke-dasharray: 0 was written as a PDF dash array of zeros, which is invalid and made viewers draw nothing. Mermaid gives all its solid edges that value, so every edge of its flowcharts and class, state and ER diagrams was missing. All-zero values now mean a solid line, as in SVG. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2211',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: place the viewBox in the unit of the document once',
      desc: 'draw_to_page() on a document in mm, cm or in converted the origin and the alignment of the viewBox to the unit of the document twice, so drawings were shifted or fell outside the page. The transforms are now composed in user units, with the conversion last, and give the same place in every unit. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2216',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: size a percentage width or height in the units of the document',
      desc: 'On a document in mm, an SVG with width="50%" drawn with draw_to_page() came out 2.8 times too small, 33 mm instead of 95 mm on A4, because the percentage of the page was converted to the unit of the document twice. It is now sized in points like the other sizes. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2217',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Use the color property for currentColor in any case',
      desc: 'fill="currentcolor", "CURRENTCOLOR" or "currentColor !important" drew the shape black instead of in the color of its parent. The value is now stripped first and compared without regard to case, so it reaches the color lookup. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/548',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read width and height auto like no width and height',
      desc: 'Figma exports write width="auto" height="auto" with a viewBox, as the country flags of the ProtonVPN apps do, and svg2rlg() failed with ValueError: Can\'t convert \'auto\' to length. auto is the initial value in SVG 2, so it now gives the same result as a missing attribute. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/550',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read the x and y of a <use> as lengths',
      desc: '<use href="#r" x="20px" y="1in"/> drew the element at the origin, because the units made the translate unreadable and it was dropped. The x and y are now converted as lengths first, so units, percentages and em work as for other positions. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/551',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: give currentColor the color property when the SVG sets one',
      desc: 'currentColor was always read as inherit, so the color property never reached it, and icon sets written with fill="currentColor" came out black. The color is now carried down like the font properties, and also given to the fill or stroke of groups, paths, shapes and text. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2184',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'BUG: Label a page that lies between the /Limits of two page label kids',
      desc: 'In a /PageLabels number tree, a page between the /Limits of two kids got its page number and a warning, because /Limits only bound the keys of each kid. It belongs to the range started by the last key before it. On tika-982336.pdf, page 59 is now labelled 4-5-2 instead of 60. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4385',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'BUG: Collect the fonts of an appearance stream without /Type and of each appearance state',
      desc: '_get_fonts_walk() took an appearance stream without the optional /Type for a dictionary of states and walked its keys, so page._get_fonts() failed with TypeError on germanfields.pdf. It now reads the stream itself, and the fonts of every state of a dictionary of appearances. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4399',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: resolve em and ex lengths of shapes against their font size',
      desc: 'A <rect>, <circle>, <ellipse> or <line> sized in em or ex, as in svglib\'s units.svg sample, failed with ValueError. As in CSS, these shapes now resolve em and ex against their own inherited font size (16px when none is set), like text already did. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2175',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: apply the CSS rules for a light color scheme',
      desc: 'Rules inside @media blocks were applied whatever the query, so dark-mode rules won: the overpass-turbo logo was drawn white on the white page. Only the @media blocks that match a light color scheme, the browser default, now apply, found in one linear pass. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2194',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Explain that a font without a head table is not supported',
      desc: 'The bitmap-only NISC18030.ttf that ships with macOS has no head table, and add_font() failed with a bare KeyError: \'head\'. It now raises NotImplementedError saying the font is not supported and why, like the existing error for fonts without a usable cmap. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2202',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: clip away an element whose clipPath is empty',
      desc: 'A clip-path pointing at an empty <clipPath>, or at something that is not a clipPath, failed with KeyError, as in several resvg test files. An empty clipping path now clips the element away as the SVG spec says, and a wrong reference is ignored with a warning, as in browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2205',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: accept a <line> in a <clipPath>',
      desc: 'A <line> inside a <clipPath> failed with TypeError because its shape builder did not take the clipping-path argument the other shapes take. It does now; a line has no area, so it clips everything away, as browsers do (checked with Poppler). Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2206',
      merged: 'Nov 2026',
    },
    {
      repo: 'camelot-dev/camelot',
      logo: 'camelot-logo.png',
      org: 'camelot-dev',
      stars: '3.9k★',
      title: 'Reject page numbers outside the PDF in the pages spec',
      desc: 'pages="0" became index -1 and silently returned the tables of the last page, labelled with that page\'s number; a page past the end failed later with a bare IndexError. Both now raise a ValueError naming the page and the page count before any page is parsed. Merged by bosd.',
      pr: 'https://github.com/camelot-dev/camelot/pull/866',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read rgb() with a fractional or percentage alpha',
      desc: 'Mermaid writes stroke="rgb(0,0,0, 0.5)" around the blocks of sequence diagrams, which failed with ValueError. A fraction or a percentage after three commas is now the 0-1 alpha of CSS Color 4, while an integer alpha keeps fpdf2\'s 0-255 scale. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2197',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: draw a <use> that references another <use>, or a later element',
      desc: 'Inkscape writes clones of clones, and browsers draw a <use> of an element defined later in the file. Both failed or drew nothing. A <use> now registers itself so it can be referenced, and forward references are built on demand. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2193',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: skip at-rules without a block, such as @import, in a <style>',
      desc: 'An @import of a Google Font at the start of a <style> hid the CSS rule after it, and a ";" in its URL broke parsing. At-rules without a block are now skipped by a linear scanner that knows quotes, escapes, parentheses and declarations. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2178',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read oklch() and oklab() colors',
      desc: "oklch() and oklab() colors of CSS Color 4, as in the social preview images of react-window, failed with ValueError. They are now converted to sRGB with Ottosson's matrices, with components clamped as CSS does. Merged by andersonhc.",
      pr: 'https://github.com/py-pdf/fpdf2/pull/2199',
      merged: 'Nov 2026',
    },
    {
      repo: 'facelessuser/soupsieve',
      logo: 'soupsieve-logo.svg',
      org: 'facelessuser',
      stars: '272★',
      title: 'Sanitize the value of an input in :placeholder-shown',
      desc: 'Browsers match :placeholder-shown on the sanitized value of an input: line breaks are removed, and a number, email or URL value that is not valid counts as empty. Soup Sieve used the raw value, so it disagreed with Chrome, Firefox and Safari. Merged by facelessuser.',
      pr: 'https://github.com/facelessuser/soupsieve/pull/363',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: draw the SVG 2 line joins miter-clip and arcs as miter',
      desc: 'stroke-linejoin="miter-clip" and "arcs", which SVG 2 added and the JPEXS Flash decompiler writes, failed with ValueError. PDF has no such joins, so they are now drawn as miter, as browsers that do not support them do. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2195',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'write_html: make href="#" a link to the top of the document',
      desc: 'A "Back to top" link with href="#", common in web pages, made output() fail with "Named destination \'\' was referenced but never set". It now links to the top of the document, as in browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2189',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Drop Apple bitmap tables when subsetting a font',
      desc: 'Fonts with Apple bitmap tables, such as the Geneva.ttf and Cochin.ttc of macOS, made output() fail with struct.error. Their bdat and bloc tables are now dropped when subsetting, like the EBDT and EBLC tables they correspond to. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2192',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept fonts without an OS/2 table in add_font()',
      desc: "The OS/2 table is optional in Apple fonts such as the Courier.ttc and LastResort.otf of macOS, but add_font() failed with KeyError: 'OS/2'. The weight now comes from head.macStyle, and strikethrough is drawn as for the core fonts. Merged by andersonhc.",
      pr: 'https://github.com/py-pdf/fpdf2/pull/2191',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: draw nothing for a <use> of an id that is not defined',
      desc: 'A <use> of an id the SVG does not define, as in the matplotlib charts of the RapidFuzz documentation, failed the whole image. It now draws nothing with a warning, like browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2188',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: draw a path up to an error in its data',
      desc: 'Path data with an error after a correct start, such as numbers after a closepath or an arc without all its numbers, failed with ValueError. The path is now drawn up to the error, as the SVG specification and browsers do. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2177',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: use the sRGB color of a paint with an ICC color',
      desc: 'Inkscape writes colors such as fill="#094491 icc-color(sRGB, ...)", as in the icon of Deluge, which failed with ValueError. The sRGB color before the ICC color is now used, as SVG 1.1 specifies for viewers without color management. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2196',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read the width and height auto of an <image> like missing ones',
      desc: 'An <image> with width="auto" or height="auto", the initial value in SVG 2, failed with ValueError. It now takes the size of the image, or the size that keeps its ratio, as when the attribute is missing. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2183',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read transforms with units, and transform as a CSS property',
      desc: 'A transform with units, such as rotate(45deg), translate(5px, 5px) or scale(50%), was silently ignored, as was transform given in CSS. Both are now applied, as in browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2182',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: apply CSS rules with a universal or element selector',
      desc: 'Every SVG that matplotlib writes starts with *{stroke-linejoin: round; stroke-linecap: butt}, and rules such as rect { fill: red } were ignored too. Universal and element selectors now apply, after presentation attributes and before class rules and inline styles, as in browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2181',
      merged: 'Nov 2026',
    },
    {
      repo: 'facelessuser/soupsieve',
      logo: 'soupsieve-logo.svg',
      org: 'facelessuser',
      stars: '272★',
      title: 'Fix :in-range and :out-of-range for range inputs',
      desc: 'An <input type="range"> is always clamped between its minimum and maximum, so browsers never match it with :out-of-range. Soup Sieve matched it when its value was outside min and max; it now resolves the bounds (0 and 100 by default) as Chrome, Firefox and Safari do. Merged by facelessuser.',
      pr: 'https://github.com/facelessuser/soupsieve/pull/362',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read the CSS font-size keywords',
      desc: 'font-size="large", "x-small", "larger" or "smaller" failed with ValueError. The absolute keywords now use the CSS Fonts scale around medium, and larger and smaller scale the inherited size by 1.2, as browsers do. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2179',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Resolve em and ex in shape geometry against the font size',
      desc: 'em and ex in the geometry of a shape always used 16px, so <rect width="2em"> inside font-size="10px" was 32 units wide instead of 20. They now use the font size of the element, as in browsers. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/549',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Map the CSS Fonts 4 generic families to core fonts',
      desc: 'font-family="system-ui", as in the social preview image of react-window, failed with KeyError. system-ui and the other CSS Fonts 4 generic families now map to core fonts, in SVG text and in write_html(). Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2180',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read the x and y of a <use> as lengths',
      desc: 'A <use> placed with units, such as x="20px" y="1in", failed with ValueError, also inside a <clipPath>. Its x and y are now read as lengths, like those of <svg>, <text> and <image>. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2176',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: size a root <svg> with width or height auto like one without',
      desc: 'Figma exports write width="auto" height="auto" on the root <svg>, as in the country flags of the ProtonVPN apps, and pdf.image() failed on them. auto is now read like a missing size, so the image keeps the shape of its viewBox. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2174',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read hsl() and hsla() colors',
      desc: 'Colors written as hsl() or hsla(), common in Mermaid diagrams and CSS themes, failed with ValueError. They are now read, with commas or spaces, an optional alpha and hue units such as turn. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2171',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read rgba() colors and the space-separated rgb() syntax',
      desc: 'rgba() colors and the CSS Color 4 syntax rgb(255 0 0 / 50%) failed with ValueError. Both are now read, with the alpha drawn as opacity. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2170',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: inherit the stops and attributes of the gradient an href references',
      desc: 'Inkscape writes every gradient as one that holds the stops and another that points to it with href, so such gradients were drawn wrong or not at all. The stops and attributes are now inherited along href chains, and a cycle resolves the same way whatever the order of the definitions. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2169',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep code blocks as written when re-rendering Markdown',
      desc: 'MarkdownRenderer put a space between CJK characters and latin letters inside code blocks too, so re-rendering changed code such as print("opensearch产品文档"). Fenced and indented code blocks are now kept as written, while paragraphs keep the spacing. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/321',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read stroke-dasharray and stroke-dashoffset lengths with a unit',
      desc: 'Plotly writes every dotted or dashed line as stroke-dasharray: 3px,3px, so any Plotly figure with a dashed line failed in pdf.image(). Dash lengths with a unit are now read like stroke-width, while NaN and infinity keep their own errors. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2173',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read style declarations marked !important',
      desc: 'A style marked !important broke the color parser, and the CSS cascade ignored it. !important is now read in style attributes and CSS rules, wins over normal declarations, and a property declared twice keeps its important value. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2172',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: draw nothing for a <circle> without r or a <polyline> or <polygon> without points',
      desc: 'A <circle> without r, or a <polyline> or <polygon> without points, made pdf.image() fail with KeyError. As in browsers, such a shape now simply draws nothing, so the rest of the drawing still renders. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2168',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read a missing coordinate of a <line> as 0',
      desc: 'A <line> without x1, y1, x2 or y2 made pdf.image() fail with KeyError, although 0 is the initial value of each in the SVG specification and browsers draw such lines. A missing coordinate is now 0. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2167',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: resolve a relative font-size against the inherited one',
      desc: 'font-size="2em" or "50%" in SVG text was read against the 16px default instead of the parent font size, so nested text came out at the wrong size, also inside <pattern> tiles. Each relative size is now resolved against the size inherited so far, as in browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2155',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: "Draw an SVG referenced by an <image> in the image's viewport",
      desc: 'An <image> pointing at an SVG file drew it at its own size, ignoring the width and height of the <image> (issue #237). The SVG is now fitted into that viewport with its own preserveAspectRatio, as browsers and Inkscape do. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/547',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read a light-dark() color as its light color',
      desc: 'draw.io writes light-dark() colors in its SVG exports, and svglib could not read them, so shapes lost their fill or stroke (the outline of Python-Markdown\'s docs icon vanished). The first, light color is now used, as CSS does without a dark color-scheme. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/546',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep an email autolink without mailto: when re-rendering Markdown',
      desc: 'MarkdownRenderer wrote <foo@bar.example.com> back as <mailto:foo@bar.example.com>, which changed the visible link text. Email autolinks, common in AUTHORS and CODE_OF_CONDUCT files, now round-trip unchanged. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/320',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Look for a link after a closing bracket in linear time',
      desc: 'Long runs of brackets made parsing quadratic: 16,000 bytes took 2.7 s. The link after a ] is now looked for before the bracket pairing check, so the work no longer grows with every bracket, with every result unchanged. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/319',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: do not draw an element with display="none"',
      desc: 'display="none" was ignored, so hidden Inkscape layers and hidden <tspan>s were printed. An element, group or root <svg> hidden by attribute, style or CSS class is now skipped, while a <use> can still draw a hidden element. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2158',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read hsl() hues that have a CSS angle unit',
      desc: 'fill="hsl(120deg, 100%, 50%)" was drawn black instead of green: the hue only accepted a plain number. deg, grad, rad and turn are now read, as in CSS Color 4. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/543',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: support <use> in <clipPath> and <clipPath> outside <defs>, as Illustrator writes them',
      desc: 'Adobe Illustrator writes a <clipPath> outside <defs> with a <use> of the clipping shape, as in the icons of the PyMuPDF docs, and fpdf2 failed with KeyError or clipped nothing. Both forms now clip, also when the <clipPath> comes after the element it clips. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2145',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'write_html: make an id or <a name> a target for href="#..." links, like browsers',
      desc: 'Internal links like <a href="#intro"> raised "Named destination was referenced but never set". An id, or the name of an <a>, is now a named destination set where it is rendered: an inline target on its own line, an image at its top, a table row or cell at its row, also after a page break. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2048',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'drawing: do not fail on an arc whose scaled-up radii look too small after rounding',
      desc: 'Font Awesome\'s instagram.svg failed with "math domain error": the radii of an arc, scaled up to reach its end point, looked slightly too small again after rounding. That case is now handled. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2163',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Match the space after a block quote marker without backtracking',
      desc: 'A line nested in many block quotes made the parser try about 2^n ways before failing, so 26 levels took 5 seconds and each level doubled it. The space after > is now taken whenever it is there, so parsing is linear. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/317',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Escape block markers on paragraph continuation lines with the GFM extension too',
      desc: 'The escaping of #310 was skipped with extensions=["gfm"], because GFM renders paragraphs itself to write task list checkboxes, so an indented # line still became a heading. GFM paragraphs now get the same escaping. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/316',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[models] Raise a clear error for an empty crop in RecognitionPredictor',
      desc: 'An empty crop (zero height, width or channels) failed deep in preprocessing with ZeroDivisionError. RecognitionPredictor now raises a clear ValueError with the bad shape. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2221',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read the x, y, width and height of an <image> as lengths, so that they may have a unit',
      desc: 'An <image> with width="342px", as in the narwhals logo, failed with "could not convert string to float". Its position and size are now read as lengths with units, like the other shapes. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2161',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVGObject.from_file: use the encoding the file declares',
      desc: 'from_file() always decoded as UTF-8, so an SVG declaring iso-8859-1 failed with UnicodeDecodeError while pdf.image() read it fine. The XML parser now uses the declared encoding. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2157',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read a gradient <stop> without offset as offset 0',
      desc: 'A <stop> without offset was skipped, so the Hugging Face Hub logo on spaCy\'s website came out flat black instead of navy to black. A missing offset is now read as 0, its initial value. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2164',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: resolve an em or ex width or height of the root <svg>',
      desc: 'Icon sets write <svg width="1em" height="1em"> so icons scale with text, and fpdf2 failed with "unsupported relative length em". The root size is now resolved against its font-size, 16px by default, as in browsers. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2159',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read a light-dark() color as its light color',
      desc: 'draw.io exports write fill="light-dark(rgb(...), rgb(...))", which failed as an unsupported color. The first (light) color is now used, as browsers do without a dark color-scheme. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2156',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: raise FPDFUnicodeEncodingException for text a core font cannot encode',
      desc: 'SVG text with an en dash or euro sign in a core font failed with a bare KeyError from the width lookup. It now raises the same clear FPDFUnicodeEncodingException as pdf.cell(), suggesting a Unicode font. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2154',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep indented paragraph continuation lines in the paragraph when re-rendering Markdown',
      desc: 'An indented paragraph line starting with - , # , *** or 1. , as in docstrings, turned into a list, heading or rule when the Markdown was re-rendered. Such markers are now escaped, so the HTML stays the same. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/310',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a link reference definition in its list item or quote when re-rendering Markdown',
      desc: 'A link reference definition inside a list item or block quote was written outside it, which split the list in two or emptied the quote. It now keeps its container prefix. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/315',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep emphasis nested directly in emphasis when re-rendering Markdown',
      desc: 'Re-rendering turned the common bold italic **_foo_** into ***foo***, which Markdown reads as italic around bold, and *_foo_* into bold. Nested emphasis now uses the other delimiter, so the HTML stays the same. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/312',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read definitions in a <defs> nested in another <defs>',
      desc: 'Wikipedia\'s Berlin location map keeps its clip paths in a <defs> inside another <defs>, which fpdf2 skipped, so the map failed with a KeyError. Nested definitions are now read. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2146',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read currentColor and inherit regardless of case',
      desc: 'Font Awesome icons in WordPress pages use fill="currentcolor", which failed as an unsupported color because only the exact spelling currentColor was recognized. CSS keywords are now read in any case. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2160',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: build every clip path reference the way browsers do',
      desc: 'clip-path="none", which Inkscape writes, crashed with an AssertionError, and a clip path id containing - or . was cut short, so url(#clip-1) silently clipped with another path or failed. Any url(#id) reference now finds its clip path. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2143',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: handle empty path data like a path without d',
      desc: 'PyMuPDF and ezdxf write <path d=""/>, which made fpdf2 fail with "Path does not start with move item". SVG says empty path data just disables rendering, so such paths are now skipped. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2144',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: accept a gray text color in a styled <tspan>',
      desc: 'Inkscape writes every text inside a styled <tspan>, and black or gray text there failed with an AssertionError, so SVGs from Pillow and tox docs could not be drawn. Gray text colors are now accepted. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2153',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Do not crash on merging pages whose resources are not a dictionary',
      desc: 'merge_page() raised TypeError when a page from a malformed file had /Resources that was a number, array, string or null. Malformed resources are now logged and treated as empty, and the other page still merges. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4350',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep the delimiter of ordered list markers when re-rendering Markdown',
      desc: 'Re-rendering turned every 1) list into a 1. list, so a ) list that followed a . list merged into it and the HTML changed. The delimiter is now kept. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/305',
      merged: 'Nov 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '674★',
      title: 'Ignore only the outline whose named destination is not defined',
      desc: 'One outline naming a destination the PDF does not define stopped the outline loop, so every outline after it was lost too (a 132-page file kept 70 of its 530). Only that outline is now skipped, with a warning, and 520 are kept. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/129',
      merged: 'Nov 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '674★',
      title: 'Skip /Annots entries that have no valid /Subtype',
      desc: 'A published paper whose page lists a link action dictionary among its annotations stopped the whole extraction with an AssertionError. Entries that are not real annotations are now skipped. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/128',
      merged: 'Nov 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '674★',
      title: 'Ignore outlines whose target page is not in the document',
      desc: 'Page excerpts that kept the bookmarks of the larger PDF (9 of the 67 ICDAR 2013 table PDFs) were read to the end and then failed, printing nothing. Outlines pointing outside the document are now ignored. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/127',
      merged: 'Nov 2026',
    },
    {
      repo: 'pymupdf/PyMuPDF',
      logo: 'pymupdf-logo.svg',
      org: 'pymupdf',
      stars: '11.1k★',
      title: 'Continue letter page labels with AA, BB, ... after Z, as the PDF spec says',
      desc: 'Page labels in the letter styles (/S /A and /S /a) went on with punctuation after Z instead of AA, BB, ... as the PDF specification defines. Fixed and approved by JorjMcKie, who wrote the original function. Merged by the PyMuPDF team.',
      pr: 'https://github.com/pymupdf/PyMuPDF/pull/5264',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep a multi-line setext heading setext when re-rendering Markdown',
      desc: 'Re-rendering Markdown turned every setext heading into a one-line ATX heading, so a heading over several lines lost all but its first line to a new paragraph. Multi-line headings now stay setext. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/304',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep empty list items when re-rendering Markdown',
      desc: 'MarkdownRenderer dropped empty list items, so a checklist lost its blank entries and a list with only an empty item disappeared. The renderer now writes the marker of an empty item itself. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/306',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: skip an unsupported tag in an image without xmlns instead of failing',
      desc: 'An SVG without an xmlns declaration, common in older and hand-written files, crashed with "substring not found" on any unsupported tag such as <title> or <script>. A one-word fix (index to find) lets it skip the tag with the usual warning. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2142',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'text: raise a clear error for a NaN or infinite position',
      desc: 'pdf.text(x=nan) wrote nan into the page content, which is not a valid PDF number. text() now uses the same coordinate check as set_xy() and raises a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2141',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'RadialGradient: raise a clear error for a negative or non-finite radius',
      desc: 'A negative, NaN or infinite radius was written straight into the shading dictionary, producing an invalid PDF. RadialGradient now raises a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2135',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'LinearGradient/RadialGradient: raise a clear error for bounds outside [0, 1] or decreasing',
      desc: 'Gradient bounds outside [0, 1] or out of order produced an invalid stitching function that viewers reject. They now raise a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2134',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Annotations: raise a clear error for a negative or non-finite border_width',
      desc: 'A negative or NaN border_width was written into the annotation border array. Annotations now raise a clear ValueError, like the other annotation checks. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2133',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read clip-path from style and CSS rules, and quoted url() references',
      desc: 'A clip-path set in CSS or written as url("#clip") was silently ignored, so Illustrator exports and svgo-optimized matplotlib charts lost their clipping (18 clip paths per chart in rapidfuzz\'s docs). It now reuses the parser gradient fills already use. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/544',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Treat a page /Contents that is not a stream or an array as missing',
      desc: 'page.get_contents() raised AttributeError when a malformed page had a number, string or plain dictionary as /Contents, and so did compress_content_streams(), scale_by(), merge_page() and remove_text(). It now logs a warning and treats the contents as missing, like extract_text() already did. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4376',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: "Don't apply the px-to-pt factor twice to a nested <svg> viewport",
      desc: 'Content of a nested <svg viewBox> was drawn at 75% of the size its width and height ask for, because the px-to-pt factor was applied a second time. It now fills its viewport, as in browsers. deeplook reproduced it and merged after asking for a clear changelog note.',
      pr: 'https://github.com/deeplook/svglib/pull/540',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read the CSS named colors that ReportLab lacks or defines differently',
      desc: 'fill="rebeccapurple" or "lightgray" left the shape without a fill, because ReportLab lacks those CSS colors, and darkseagreen came out in ReportLab\'s slightly different shade. svglib now checks a small CSS color table first. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/542',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'ink_annotation: raise a clear error for NaN or infinite coordinates',
      desc: 'A NaN or infinite point in ink_annotation() was written into the PDF as an invalid number. It now raises a clear ValueError, and any iterable of points (an iterator too) still works. Merged by andersonhc after one review round.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2130',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'drawing: omit an arc whose end point is its start point, like SVG',
      desc: 'An SVG arc whose end point equals its start point was drawn as a full circle. The SVG specification says to omit such an arc, and fpdf2 now does. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2132',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: '[metrics] Raise a clear error for self-intersecting ground truth boxes',
      desc: 'A self-intersecting ground-truth polygon crashed the detection metrics deep inside GEOS. The metrics now raise a clear ValueError naming the broken boxes, so the dataset can be fixed instead of the error being hidden. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2219',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep the container prefix on every line of an HTML block when re-rendering Markdown',
      desc: 'Re-rendering Markdown put the quote marker or list indent only on the first line of an HTML block, so a <details> block in a quote or a <table> in a list item fell out of its container. Every line now keeps the prefix. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/303',
      merged: 'Nov 2026',
    },
    {
      repo: 'frostming/marko',
      logo: 'marko-logo.svg',
      org: 'frostming',
      stars: '470★',
      title: 'Keep the quote markers on blank lines when re-rendering Markdown',
      desc: 'Re-rendering Markdown wrote blank lines inside a block quote without their ">", so a quote with two paragraphs came back as two separate quotes and different HTML. Blank lines and loose-list separators now keep the quote markers. Merged by frostming.',
      pr: 'https://github.com/frostming/marko/pull/302',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read color keywords and function names regardless of case',
      desc: 'fill="White" or stroke="RED" left the shape without a fill or stroke, because color names were looked up case-sensitively. CSS keywords and function names such as RGB(...) are now read in any case, as browsers do. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/541',
      merged: 'Nov 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '674★',
      title: 'Normalize PDF rectangles given by their other two corners',
      desc: 'A real resume PDF whose page box lists its corners top-left and bottom-right, which the PDF spec allows, crashed the whole annotation extraction before anything was read. Page boxes and annotation rectangles are now normalized. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/126',
      merged: 'Nov 2026',
    },
    {
      repo: 'trentm/python-markdown2',
      logo: 'markdown2-logo.svg',
      org: 'trentm',
      stars: '2.8k★',
      title: 'Don\'t add an empty footnotes block when no footnote is referenced',
      desc: 'With the footnotes extra on, a document that defined footnotes but referenced none still got an empty footnotes block, which renders as a stray horizontal rule at the end of the page. The block is now left out. Merged by nicholasserra.',
      pr: 'https://github.com/trentm/python-markdown2/pull/758',
      merged: 'Nov 2026',
    },
    {
      repo: 'deeplook/svglib',
      logo: 'svglib-logo.svg',
      org: 'deeplook',
      stars: '371★',
      title: 'Read CSS font-size keywords such as large and smaller',
      desc: 'font-size="large" or a font shorthand like "bold x-large serif" made svg2rlg() fail with ValueError, so the whole drawing was lost. Absolute keywords now use the CSS Fonts scale for a 16px medium, and larger/smaller scale by 1.2. Merged by deeplook.',
      pr: 'https://github.com/deeplook/svglib/pull/537',
      merged: 'Nov 2026',
    },
    {
      repo: '0xabu/pdfannots',
      logo: 'pdfannots-logo.svg',
      org: '0xabu',
      stars: '674★',
      title: 'Resolve an annotation\'s /Subtype and /Contents when they are indirect objects',
      desc: 'A PDF annotation whose /Contents or /Subtype was stored as an indirect object crashed the whole extraction run. Both are now resolved with resolve1(), like the other entries the extractor already read. Merged by 0xabu.',
      pr: 'https://github.com/0xabu/pdfannots/pull/125',
      merged: 'Nov 2026',
    },
    {
      repo: 'mozman/ezdxf',
      logo: 'ezdxf-logo.svg',
      org: 'mozman',
      stars: '1.5k★',
      title: 'Apply in-plane scaling and mirroring in MLine.transform()',
      desc: 'A multiline (MLINE) inside a scaled, rotated or mirrored block reference was regenerated with the wrong geometry: 2D scales and rotate-plus-scale kept the old scale factor, and mirrors put one-sided elements on the wrong side. It now uses the same OCS transform as CIRCLE and ARC. Fixes issue #1457. Merged by mozman.',
      pr: 'https://github.com/mozman/ezdxf/pull/1463',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'add_page/set_page_label: also reject a NaN or infinite label_start',
      desc: 'set_page_label(label_start=float("nan")) passed the below-1 check and wrote /St nan into the page labels. add_page() had the same gap. Both now raise the existing ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2129',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'rect: raise a clear error for a NaN or infinite corner_radius',
      desc: 'A rounded rect() with corner_radius=inf wrote inf and nan coordinates into the page, and NaN crashed with "cannot convert float NaN to integer". Both now raise a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2128',
      merged: 'Nov 2026',
    },
    {
      repo: 'pikepdf/pikepdf',
      logo: 'pikepdf-logo.png',
      org: 'pikepdf',
      stars: '2.8k★',
      title: 'Take an ICC image\'s mode from its profile when /N is missing',
      desc: 'Some PDFs omit the required /N on an ICC profile stream, so PdfImage.mode and as_pil_image() raised KeyError. The mode now comes from the colour space the profile itself records. The maintainer extended it into a shared icc_ncomponents() helper. Merged by jbarlow83.',
      pr: 'https://github.com/pikepdf/pikepdf/pull/751',
      merged: 'Nov 2026',
    },
    {
      repo: 'pikepdf/pikepdf',
      logo: 'pikepdf-logo.png',
      org: 'pikepdf',
      stars: '2.8k★',
      title: 'Warn instead of raising KeyError for an unknown page label style',
      desc: 'Reading page.label raised KeyError when a page label used a style name outside D, R, r, A, a. An unknown style now warns and keeps the prefix, like other invalid styles, so one malformed label no longer stops code that lists page labels. Merged to main by jbarlow83.',
      pr: 'https://github.com/pikepdf/pikepdf/pull/749',
      merged: 'Nov 2026',
    },
    {
      repo: 'pikepdf/pikepdf',
      logo: 'pikepdf-logo.png',
      org: 'pikepdf',
      stars: '2.8k★',
      title: 'Decode a Cal colour space without its dictionary as the device space',
      desc: 'An image with /ColorSpace [/CalRGB] and no parameter dictionary failed in as_pil_image() with IndexError. It now falls back to the device colour space, as a missing /WhitePoint already did. Merged to main by jbarlow83.',
      pr: 'https://github.com/pikepdf/pikepdf/pull/750',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'arc: raise a clear error for a zero or non-finite axis or angle',
      desc: 'arc() and solid_arc() crashed with ZeroDivisionError for a zero-size arc and with "cannot convert float NaN to integer" for a NaN size or angle. They now raise a clear ValueError naming the axes or angles. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2127',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Annotations: raise a clear error for a NaN or infinite position or size',
      desc: 'link(), text_annotation(), free_text_annotation() and the other annotation methods wrote /Rect [nan ...] into the page for a NaN position or size. The shared annotation class now raises a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2126',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'write_html: ignore a NaN or infinite line-height, like an invalid one',
      desc: '<p line-height="inf"> made write_html() hang forever, and line-height="nan" dropped list items. A non-finite line-height on <p>, <ul> and <ol> is now ignored like an invalid one. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2125',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'write_html: handle a NaN or infinite percentage width like an invalid one',
      desc: 'A width="nan%" or "inf%" on a table, cell or <hr> wrote nan coordinates. It is now handled like any invalid percentage width. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2119',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: read a NaN or infinite gradient coordinate as 0, like an invalid one',
      desc: 'An unparseable SVG gradient coordinate is read as 0 with a warning, but float() accepts nan and inf, so <linearGradient x1="nan"> wrote /Coords [nan 0 1 0] into the PDF. NaN and infinite coordinates are now handled like any invalid one. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2118',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'GraphicsStyle: reject a NaN or infinite stroke dash pattern or phase',
      desc: 'An SVG with stroke-dasharray="nan 2" wrote [nan 2] 0 d into the page, and stroke-dashoffset="inf" an infinite phase. Both, in SVG and on GraphicsStyle directly, now raise a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2117',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: raise a clear error for a NaN or infinite stroke-miterlimit',
      desc: 'stroke-miterlimit="nan" passed the below-1 check and wrote /ML nan into the PDF graphics state, which is not a valid PDF number. NaN and infinity now raise a clear ValueError, like a value below 1. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2116',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'SVG: raise a clear error for a NaN or infinite viewBox',
      desc: 'An SVG with viewBox="0 0 nan 100" passed the negative-size check and its drawing was written with nan coordinates. A NaN or infinite viewBox now raises a clear error, and <svg>, <symbol> and <pattern> share one check. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2115',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'table: also reject a NaN or infinite width or gutter',
      desc: 'table(width=float("nan")) passed the width check and wrote nan coordinates for every cell; a NaN or infinite col_widths, gutter_height or gutter_width got through the same way. They now raise a clear ValueError naming the parameter. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2111',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'text_columns: also reject a NaN or infinite gutter',
      desc: 'text_columns(ncols=2, gutter=float("nan")) passed the negative-gutter check and silently dropped the text: 80 words came out as a single line. A NaN or infinite gutter now raises a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2110',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'add_page: also reject a NaN or infinite duration',
      desc: 'add_page(duration=float("nan")) passed the negative-duration check and wrote /Dur nan into the page, which is not a valid PDF number. NaN and infinity now raise a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2109',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'set_char_spacing: raise a clear error for NaN or infinity',
      desc: 'set_char_spacing(float("nan")) wrote "nan Tc" into the page before every following cell, which is not a valid PDF number. It now raises a clear ValueError; negative spacing is still allowed. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2108',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Do not crash on removing annotations when they are not an array',
      desc: 'writer.remove_annotations() and remove_links() raised TypeError or AttributeError when a page\'s /Annots was a number or a string, or held an entry that is not a dictionary. A malformed /Annots is now logged and left as is, like page.annotations does. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4349',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Scale a 16-bit image to 8 bits when reading it as a tensor',
      desc: 'A 16-bit grayscale PNG came out almost all white from read_img_as_tensor and decode_img_as_tensor, because Pillow clips each value to 255 instead of scaling it. The values are now shifted to 8 bits like cv2.imdecode does, so both image readers give the same pixels. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2217',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'set_margins/set_auto_page_break: also reject NaN and infinity',
      desc: 'set_left_margin(float("nan")) passed the negative-margin check, and every cell was then written with nan coordinates, which is not a valid PDF number. The margin setters and set_auto_page_break() now raise a clear ValueError for NaN or infinity. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2107',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Keep the shape of the mask in RandomRotate',
      desc: 'RandomRotate turned a (H, W) mask into (1, H, W) while every other transform kept it 2D, so batches mixing rotated and unrotated samples failed in torch.stack. The mask now keeps its shape. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2215',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Rotate an image without any box in rotate_sample',
      desc: 'rotate_sample crashed on an image without any box (np.max of an empty array). The image is now rotated and an empty array of polygons is returned, like crop_detection does. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2216',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'set_font/set_stretching: also reject NaN and infinity',
      desc: 'set_font_size(inf) and set_stretching(nan) wrote "inf Tf" and "nan Tz" into the page, which are not valid PDF numbers. They now raise a clear ValueError, and write_html ignores an infinite font size. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2104',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'set_line_width/set_dash_pattern: also reject NaN and infinity',
      desc: 'set_line_width(nan) wrote "nan w" into the page and an infinite dash length got through set_dash_pattern. Both now raise their ValueError for NaN or infinity. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2103',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a unit of zero or below',
      desc: 'FPDF(unit=0) raised ZeroDivisionError and a negative unit pointed the error at the margin. A unit that is zero, negative, NaN or infinite now raises "Unit must be a positive number". Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2099',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'set_page_background: raise a clear error for an invalid color',
      desc: 'An invalid background color only failed on the next add_page(), sometimes with a misleading message. It is now checked when it is set, like set_fill_color(). Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2101',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'rect: round the corners named in round_corners',
      desc: 'rect() rounded the opposite corner of the one named in round_corners, left and right being swapped (also visible in the documentation image). The named corners are now rounded. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2098',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Do not crash on removing objects when the resources are not a dictionary',
      desc: 'remove_images() and remove_text() raised TypeError or AttributeError when a page\'s /Resources or /XObject was a number, array or string. They now skip it like page.images does. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4329',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Add outline items when the outlines are not an indirect dictionary',
      desc: 'add_outline_item() raised TypeError or AttributeError when /Outlines was a number, array, null or a direct dictionary. Such outlines are now replaced or stored indirectly, so items can be added. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4305',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'table: raise a clear error for a negative width or column width',
      desc: 'table(width=-50) or a negative value in col_widths failed with an unrelated "Not enough horizontal space" error. table() now raises a ValueError naming the invalid width or col_widths. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2096',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'add_link/set_link: raise a clear error for a negative page',
      desc: 'A negative page other than -1 was counted from the end of the document, so add_link(page=-2) silently pointed to the wrong page, or crashed at output(). It now raises a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2095',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Keep the shadow base corner when it is rounded onto the tip corner',
      desc: 'RandomShadow sometimes crashed with a bare ValueError: after rotating and rounding to pixels, a corner of the shadow base could land on the tip corner, leaving a line with no direction. That corner is now kept, so augmentation no longer fails at random. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2212',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Keep at least one pixel per side when RandomResize scales a small image',
      desc: 'RandomResize rounded a side under 4 pixels down to 0, so Resize raised a RuntimeError or ZeroDivisionError on thin crops such as a dash or a dot. Each side is now kept at least one pixel. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2213',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Detach the scores of an empty list of pages in detach_scores',
      desc: 'detach_scores([]) raised a ValueError from unpacking an empty zip. It now returns ([], []), matching what a page without any box already gives. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2214',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Encode an empty batch of sequences in encode_sequences',
      desc: 'Without a fixed target_size, encode_sequences([]) crashed on max() of an empty list. It now returns an empty (0, 1) array, like the fixed-size case already returns an empty array. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2210',
      merged: 'Nov 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'set_margins: raise a clear error for a negative margin',
      desc: 'set_margins() and the single-side setters accepted a negative margin, so text was written past the edge of the page. They now raise a clear ValueError, and set_margins() checks every margin before changing any. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2094',
      merged: 'Nov 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Invert an empty list or dict in invert_data_structure',
      desc: 'invert_data_structure([]) raised an IndexError and invert_data_structure({}) complained about lists of different lengths when there were no lists at all. An empty list now gives an empty dict and an empty dict an empty list. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2211',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Only read a real hash from the file name in download_from_url',
      desc: 'A URL ending in checkpoint-10.pt or model-face.pt had "10" or "face" read as its hash, so a correct download was deleted and reported as corrupted. The pattern now needs the 8+ hex digits docTR file names actually use. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2209',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Download to a temporary file, so an interrupted download leaves no truncated file',
      desc: 'An interrupted download left a truncated file at the final path, and later calls reused it, so loading failed until it was deleted by hand. Downloads now go to a .part file that is moved into place only when complete. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2204',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Do not crash on images when the resources are not a dictionary',
      desc: 'page.images raised a TypeError when a page\'s /Resources was a number, array or string instead of a dictionary. It now logs a warning and treats the page as having no XObject images, so inline images are still listed. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4272',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Handle an invalid percentage width like any other invalid width',
      desc: 'write_html raised a ValueError for width="x%" on tables, cells and horizontal rules. An invalid percentage is now read as 0, exactly like width="invalid", and the tests check the output is identical. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2091',
      merged: 'Oct 2026',
    },
    {
      repo: 'JoshData/python-email-validator',
      logo: 'email-validator-logo.svg',
      org: 'JoshData',
      stars: '1.5k★',
      title: 'Accept the IPv6 tag of a domain literal in any case',
      desc: 'With domain literals allowed, me@[IPv6:::1] was accepted but me@[ipv6:::1] and me@[IPV6:::1] were rejected, although RFC 5321 defines the tag as a case-insensitive ABNF literal. The tag is now matched in any case. Merged by JoshData.',
      pr: 'https://github.com/JoshData/python-email-validator/pull/183',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a negative page display duration',
      desc: 'add_page(duration=-1) wrote /Dur -1 into the page, a display duration with no meaning. It now raises a clear ValueError before the page is added, like an invalid label_start. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2090',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Encode a float crop like the same crop in uint8',
      desc: 'encode_crop wrote a float crop with values in [0, 1] as an almost black image, because OpenCV expects 8-bit pixels. Float crops are now scaled to uint8 first, so they give the same bytes as the uint8 crop. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2205',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Give a grayscale image a channel axis in tensor_from_numpy',
      desc: 'tensor_from_numpy turned an (H, W) grayscale image into a (1, H, W) tensor in float32 but crashed for uint8 and float16. Every dtype now gets the channel axis. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2201',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Estimate the orientation of a float image',
      desc: 'estimate_orientation gave a wrong angle for a float page with values in [0, 1], because its OpenCV steps expect 8-bit pixels. Float images are now scaled to uint8 first, so they get the same angle as the uint8 page. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2206',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Check the word length range of WordGenerator upfront',
      desc: 'WordGenerator accepted min_chars above max_chars or below 1, and only failed later while sampling words. It now raises a ValueError naming both values when it is created. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2203',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Raise a clear error for a line or block without any content',
      desc: 'Block() and Line([]) crashed with a bare IndexError while resolving their geometry from a first child that did not exist. They now raise a ValueError saying the geometry has to be passed. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2202',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Crop only the visible part of a box that goes past the image edge',
      desc: 'extract_crops sliced with negative coordinates, so a box starting before the image gave an empty crop, and one entirely outside gave the wrong region. Coordinates are now clamped, so the visible part is cropped, and nothing for a box fully outside. Merged by felixdittrich92 after one review round.',
      pr: 'https://github.com/mindee/doctr/pull/2200',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Remap integer boxes without truncating them to zero',
      desc: 'remap_boxes wrote fractional coordinates into an integer copy of the input, so a whole-page box came back as all zeros. Boxes are now remapped in floating point. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2199',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a negative gap between table rows or columns',
      desc: 'table() accepted a negative gutter_height or gutter_width and silently drew rows or columns on top of each other. It now raises a clear ValueError, and write_html() ignores a negative cellspacing. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2089',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Stop polygon_patch from overwriting the geometry it is given',
      desc: 'polygon_patch scaled the polygon to pixels in place, so drawing a rotated word with create_obj_patch replaced its relative geometry with pixel coordinates, and a second call scaled it again. The patch is now built from a scaled copy. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2198',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a negative gap between text columns',
      desc: 'text_columns() accepted a negative gutter and silently laid out overlapping columns whose text was printed on top of each other. It now raises a clear ValueError, like it does for fewer than one column. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2088',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a negative font size',
      desc: 'set_font() and set_font_size() accepted a negative size: the text came out mirrored and each line of multi_cell() moved up the page, above the top margin. They now raise a clear ValueError, like set_line_width() does for a negative width. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2083',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Crop an image that has no text boxes',
      desc: 'crop_detection and crop_boxes crashed with a ValueError on an image without any box (e.g. a page with no text), because they read the largest coordinate of an empty array. Empty box arrays are now returned as is and the image is still cropped. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2191',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Rotate integer coordinates correctly',
      desc: 'rotate_abs_points and rotate_boxes built the rotation matrix in the input dtype, so integer coordinates got a matrix truncated to 0 and 1 and collapsed onto the origin or the page center. The matrix is now built in floating point. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2193',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Straighten grayscale pages',
      desc: 'straighten_page crashed on any grayscale page because its padding assumed a colour channel. Grayscale and single-channel pages are now straightened like each channel of a colour page, keeping their shape. Merged by felixdittrich92 after one review round.',
      pr: 'https://github.com/mindee/doctr/pull/2197',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Rotate and expand grayscale images',
      desc: 'rotate_image crashed on a grayscale image with expand=True, and single-channel images silently lost their channel axis. Both now rotate like each channel of a colour image, in every mode. Merged by felixdittrich92 after one review round.',
      pr: 'https://github.com/mindee/doctr/pull/2195',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Give a block with only pictures a real confidence score instead of NaN',
      desc: 'A document block holding only artefacts (QR codes, pictures) got an objectness score of NaN, so the JSON export was invalid and score thresholds never matched. It now takes the confidence of its artefacts. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2196',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Keep boxes without any area in non-max suppression',
      desc: 'nms divided 0 by 0 for boxes collapsed to a point or a line, so it suppressed them even when they were far apart: three separate boxes came back as one. Their overlap is now 0, like box_iou already does. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2194',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Reject negative character indices when decoding a sequence',
      desc: 'decode_sequence read a negative index from the end of the vocab, so the default end-of-string marker (-1) came back silently as the last character of the vocab. Negative indices now raise the same clear error as indices that are too large, for arrays and lists. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2189',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Return an F1 of 0 for table cells when nothing matches',
      desc: 'TableCellMetric gave a recall and precision of 0 but an F1 of None when no predicted cell matched, so the table training script reported an empty dataset that was not empty. The F1 is now 0, and stays None only when it is truly undefined. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2192',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Return exactly the requested number of colors',
      desc: 'get_colors(161) returned 162 colors because of a float step, and get_colors(0) crashed, so a KIE page without prediction classes failed to render. It now returns exactly num_colors evenly spaced hues. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2190',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Return the corners of a box in order around it',
      desc: 'bbox_to_polygon returned the four corners crossed (top-left, top-right, bottom-left, bottom-right), so the polygon drawn from it was a bow-tie with zero area. They now go around the box, like the polygons of the doctr dataset loaders. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2188',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a negative bottom margin before an automatic page break',
      desc: 'set_auto_page_break(True, margin=-20) put the page break below the bottom edge of the page, so the last lines before each break were written off the page and lost. It now raises a clear ValueError, and set_margin() checks the value before changing any margin. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2084',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Fall back to the page position when the page labels number tree is not an array',
      desc: 'reader.page_labels crashed with a TypeError when the /Nums entry of the page labels was a number, dictionary or string instead of an array. It now logs a warning and falls back to the page position, like other malformed page labels. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4271',
      merged: 'Oct 2026',
    },
    {
      repo: 'mindee/doctr',
      logo: 'doctr-logo.png',
      org: 'mindee',
      stars: '6.4k★',
      title: 'Resolve the geometry of a document block that only has artefacts',
      desc: 'A Block built with artefacts (such as a logo or signature) but no text lines crashed with IndexError, because its box shape was read from the first line. It now falls back to the first artefact, and the exporters already handle such blocks. Merged by felixdittrich92.',
      pr: 'https://github.com/mindee/doctr/pull/2187',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a text stretching that is not positive',
      desc: 'set_stretching(0) or a negative value gave text no width: justified text collapsed onto one line and other text failed with an unrelated "Not enough horizontal space" error. It now raises a clear ValueError. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2082',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a negative or non-numeric display zoom',
      desc: 'set_display_mode(-50) wrote a negative zoom into the PDF, and set_display_mode(None) only failed later inside output(). Both now raise a clear FPDFException, like an unknown zoom name. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2079',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a ValueError for an unknown table borders_layout',
      desc: 'table(borders_layout="BOGUS") crashed with a bare AttributeError because the coercion caught the wrong exception. It now raises its intended ValueError, like cell_fill_mode and v_align. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2078',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Ignore an invalid CSS color on an HTML heading, like browsers',
      desc: 'write_html() crashed with a ValueError on <h1 style="color: nope">. The invalid declaration is now ignored with a warning, so the heading keeps its color attribute or default color, as browsers do. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2075',
      merged: 'Oct 2026',
    },
    {
      repo: 'adbar/trafilatura',
      logo: 'trafilatura-logo.png',
      org: 'adbar',
      stars: '7.0k★',
      title: 'Find feed links whose rel is not exactly "alternate"',
      desc: 'Feed discovery matched rel="alternate" exactly, so a page declaring its feed as rel="Alternate" or rel="alternate feed" had no feed found at all. rel is now read as case-insensitive keywords, as HTML defines it; stylesheets are still ignored. Merged by adbar.',
      pr: 'https://github.com/adbar/trafilatura/pull/1013',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a page format width or height that is not positive',
      desc: 'A custom page format such as (0, 297) or (-210, 297) was accepted and wrote an invalid MediaBox into the PDF. It now raises a clear FPDFPageFormatException that names the bad size. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2077',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error in set_line_width() for a negative width',
      desc: 'set_line_width() accepted a negative width and wrote it into the PDF, which the specification does not allow. It now raises a clear ValueError that names the bad value. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2076',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error in regular_polygon() for numSides below 1',
      desc: 'regular_polygon(numSides=0) silently wrote a broken path with no points into the PDF. It now raises a clear ValueError that names the bad value. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2069',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Compute an ink annotation\'s rectangle from the x coordinates',
      desc: 'ink_annotation() built the left edge of the annotation rectangle from a y coordinate, so the rectangle did not enclose the drawn path and could even lie outside the page. The rectangle now uses the smallest x, and the reference PDFs were regenerated. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2068',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error for a page label start below 1',
      desc: 'set_page_label() and add_page() accepted label_start=0 or a negative number and wrote an invalid /St value, which the PDF specification requires to be 1 or more. They now raise a clear ValueError before changing anything. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2067',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error in star() for corners below 1',
      desc: 'star(corners=0) crashed with a ZeroDivisionError, and a negative value silently drew nothing. Both now raise a clear ValueError that names the bad value. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2066',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Skip an embedded file specification that is not a dictionary',
      desc: 'reader.attachments crashed with a TypeError when an entry in the embedded files list pointed to something that is not a dictionary, such as a number. Such an entry is now reported with a warning and skipped (or raises PdfReadError in strict mode), like the levels above it. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4256',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Keep the text state when a text state operator has no operand in layout mode',
      desc: 'In layout mode, a Tc, Tw, Tz, TL or Ts operator with no operand made extract_text() crash with IndexError. Plain mode already ignored these. Now the setting keeps its current value and the text around it is still extracted, using one shared number conversion for layout mode. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4232',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error in text_columns() for ncols below 1',
      desc: 'text_columns(ncols=0) crashed with a ZeroDivisionError, or with an unrelated "Not enough horizontal space" error while rendering. It now raises a clear ValueError that names the bad value. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2063',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Treat a repeated font style letter as the same style',
      desc: 'set_font("helvetica", style="BB") failed with "Undefined font: helveticaBB" instead of using bold. A repeated letter now means the same style, so "BB" is bold and "BIB" is bold italic. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2062',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Report an out-of-range color component as given',
      desc: 'set_text_color(300) failed with a confusing "1.1764705882352942 not in range [0.0, 1.0]" message, showing a value the user never typed. The error now names the value given: "color component 300 not in range [0, 255]". Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2061',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Reject hex color strings that contain non-hexadecimal characters',
      desc: 'A hex color such as "#GG0000" was accepted and turned into a wrong color without any error. fpdf2 now raises a clear ValueError naming the bad string. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2060',
      merged: 'Oct 2026',
    },
    {
      repo: 'adbar/trafilatura',
      logo: 'trafilatura-logo.png',
      org: 'adbar',
      stars: '7.0k★',
      title: 'Keep the item links of an RSS feed whose HTML contains <link> tags',
      desc: 'An RSS feed whose article HTML contained a <link> tag (a stylesheet, for example) was read as an Atom feed, so only that stylesheet URL came back and every article link was lost. RSS feeds are now read as RSS first. Reworked after CodeQL flagged a backtracking regex, replaced by a linear scan; merged by adbar.',
      pr: 'https://github.com/adbar/trafilatura/pull/1002',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Treat a BT inside a text object as a text matrix reset in layout mode',
      desc: 'A BT operator inside a text object (a missing ET in a malformed PDF) made layout-mode extract_text() print the text twice, or lose it entirely when the nested BT took the only ET. Text objects cannot be nested, so a BT inside one now only resets the text matrix, as plain mode does. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4242',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a ValueError for an internal link that add_link() did not create',
      desc: 'A link number that add_link() never returned, such as cell(link=999), failed with a bare AssertionError, or a KeyError when Python runs with -O. It now raises a clear ValueError, like the neighbouring check for a link without a page. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2059',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Treat a table colspan below 1 as spanning one column',
      desc: 'A table cell with colspan=0 crashed with ZeroDivisionError or broke the column layout, and colspan=-1 crashed too. It now spans one column, just as a rowspan below 1 already spans one row. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2058',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Raise a clear error when a table text_align has too few values',
      desc: 'FPDF.table() takes one text_align value per column. With fewer values than columns, it crashed with a bare IndexError. It now raises a clear ValueError naming the column, like col_widths already does. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2056',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Keep the default bullet for an empty or unknown <ul type> in write_html()',
      desc: 'An empty or misspelled <ul type>, such as type="" or type="disk", made write_html() raise NotImplementedError. Like browsers, and like <ol> already does, it now keeps the default bullet; a bad bullet setting from the developer still raises. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2055',
      merged: 'Oct 2026',
    },
    {
      repo: 'adbar/trafilatura',
      logo: 'trafilatura-logo.png',
      org: 'adbar',
      stars: '7.0k★',
      title: 'Keep an inline <q> quotation in its sentence',
      desc: 'An inline <q> was converted like a <blockquote>, so "He said <q>hello</q> loudly." came out as two paragraphs in every output format. The element is now unwrapped and the sentence stays in one piece. Reworked after adbar asked to drop the added quotation marks, since many sites already put their own; merged by adbar.',
      pr: 'https://github.com/adbar/trafilatura/pull/997',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Treat all HTML void elements as having no end tag in write_html()',
      desc: 'write_html() warned about a "missing end tag" for <meta>, <link>, <col>, <wbr> and the other HTML void elements, which never have one, so the <head> of every HTML email produced bogus warnings. They are now handled like <br>, and real mismatches are still reported. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2053',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Say that a table nested in a table cell is unsupported in write_html()',
      desc: 'A <table> inside a <td> or <th>, common in HTML emails, crashed write_html() with a bare AssertionError and no message. It now raises the same clear NotImplementedError as other unsupported tags inside a cell, naming the cell and <table>. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2052',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Let table cells without a width share the rest in write_html()',
      desc: 'A table whose first row gave a width to only some cells, such as <td width="50%">, made write_html() raise ValueError. Like browsers, the cells without a width now share the space that is left. Reworked after andersonhc found two cases in review (a colspan in the first row, and cellspacing); merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2035',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Handle a TD operator with a missing or non-numeric ty',
      desc: 'A TD operator with a name instead of a number made extract_text() raise TypeError in both plain and layout mode, and a TD with too few operands raised IndexError in layout mode. The text spacing is now only changed when the value is a number, so the rest of the page is still extracted. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4233',
      merged: 'Oct 2026',
    },
    {
      repo: 'adbar/trafilatura',
      logo: 'trafilatura-logo.png',
      org: 'adbar',
      stars: '7.0k★',
      title: 'Indent a list nested in a numbered item to the item text in Markdown output',
      desc: 'A list inside a numbered item was indented by 2 spaces, but Markdown needs it to line up with the item text (3 spaces after "1. "). Renderers showed the nested items as siblings. The indent now matches the width of the parent marker, so the Markdown nests exactly like the HTML. Merged by adbar, the author of trafilatura.',
      pr: 'https://github.com/adbar/trafilatura/pull/984',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Do not render the content of <style> and <script> in write_html()',
      desc: 'write_html() wrote the content of <style> and <script> elements into the PDF as text, so an HTML page or email with a <style> block came out with its CSS printed at the top. The parser now skips their content, as it already does for <title>, like browsers; inline style attributes are unaffected. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2044',
      merged: 'Oct 2026',
    },
    {
      repo: 'docling-project/docling-core',
      logo: 'docling-logo.png',
      org: 'docling-project',
      stars: '294★',
      title: 'Cap section header depth at six heading levels in the Markdown serializer',
      desc: 'A section header at level 6 or deeper was written with seven or more #, which Markdown renders as plain text starting with hashes instead of a heading. The count is now capped at six, like the HTML serializer already caps at <h6>; the docstring documents the cap for subclasses, as the reviewer asked. Approved and merged by ceberam.',
      pr: 'https://github.com/docling-project/docling-core/pull/872',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Read a CSS font-size with its unit in write_html()',
      desc: 'A CSS font-size on <font> with a unit, such as style="font-size: 14pt" or "12px", was silently ignored. Like browsers, write_html() now reads the unit; a number without one is still in points. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2034',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Treat a non-numeric text-state operand as missing in layout mode',
      desc: 'A name or other non-number as the operand of Tc, Tw, Tz, TL, Ts, Td or Tm made layout-mode extract_text() raise. Such an operand now leaves the parameter unchanged and the text around it is kept, matching plain mode. Reworked after Stefan asked to merge two nearly identical float conversions into one helper; approved and merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4214',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Handle a Tf operator with a missing size or no operands in layout mode',
      desc: 'A Tf operator without its size, or with no operands at all, made layout-mode extract_text() raise IndexError. A missing size now keeps the current one and a missing font name falls back to the same placeholder font as an unknown one, so the rest of the page is extracted, as in plain mode. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4228',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Support <li value> in ordered lists in write_html()',
      desc: 'write_html() ignored the value attribute of a list item, so <li value="10"> was numbered by its position. Like browsers, the item now takes that number and the following items continue from it, in every list type; an invalid value is ignored and unordered lists are unaffected. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2032',
      merged: 'Oct 2026',
    },
    {
      repo: 'pydantic/pydantic-extra-types',
      logo: 'pydantic-logo.png',
      org: 'pydantic',
      stars: '339★',
      title: 'Accept any letter case and surrounding whitespace in ISO 15924 script codes',
      desc: 'ISO_15924 accepted only the exact form "Latn": "latn", "LATN" and " Latn " were all rejected, unlike the country, currency and language codes beside it. It now strips surrounding whitespace and normalises the case to the canonical initial capital; whitespace inside a code is still rejected. Follow-up to #451, merged by yezz123 the same day.',
      pr: 'https://github.com/pydantic/pydantic-extra-types/pull/454',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.3k★',
      title: 'Show no text for a \' or " operator without a string in layout mode',
      desc: 'A \' or " operator with no string to show made layout-mode extract_text() raise TypeError, and a bare \' raised IndexError. The line move is still applied and only the text is skipped, matching plain mode. Reworked after Stefan\'s review into a small helper with a plain condition; approved and merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4203',
      merged: 'Oct 2026',
    },
    {
      repo: 'lepture/mistune',
      logo: 'mistune-logo.svg',
      org: 'lepture',
      stars: '3.1k★',
      title: 'Render strikethrough, mark and insert in MarkdownRenderer',
      desc: 'With the strikethrough, mark or insert plugin enabled, MarkdownRenderer raised "No renderer \'strikethrough\'", because these plugins only registered an HTML renderer. It now writes them back with their delimiters (~~, ==, ^^), nested formatting included, and re-parsing the output gives the same HTML. Merged by lepture, the author of mistune.',
      pr: 'https://github.com/lepture/mistune/pull/501',
      merged: 'Oct 2026',
    },
    {
      repo: 'pydantic/pydantic-extra-types',
      logo: 'pydantic-logo.png',
      org: 'pydantic',
      stars: '339★',
      title: 'Allow whitespace around currency, country and language codes',
      desc: 'The code types accepted any letter case but rejected " USD " or "India\\n", and for currencies the message was a misleading "at most 3 characters". Ten currency, country and language types now strip surrounding whitespace, the way PaymentCardNumber already did; whitespace inside a code is still rejected. Merged by yezz123.',
      pr: 'https://github.com/pydantic/pydantic-extra-types/pull/451',
      merged: 'Oct 2026',
    },
    {
      repo: 'tox-dev/tox',
      logo: 'tox-logo.png',
      org: 'tox-dev',
      stars: '4k★',
      title: 'Accept export in set_env env files',
      desc: 'A set_env env file line like "export DATABASE_URL=..." set a variable named "export DATABASE_URL" and never DATABASE_URL itself. dotenv and Docker Compose, which tox follows for env files, both drop a leading export, so tox now does too; keys that are literally export or only start with it are unchanged. Merged by gaborbernat within hours.',
      pr: 'https://github.com/tox-dev/tox/pull/4161',
      merged: 'Oct 2026',
    },
    {
      repo: 'python-pillow/Pillow',
      logo: 'pillow-logo.png',
      org: 'python-pillow',
      stars: '13.9k★',
      title: 'Support invert, posterize and solarize on P images in ImageOps',
      desc: 'ImageOps.invert(), posterize() and solarize() raised "mode P support coming soon" for a palette image, from a FIXME in _lut(). These three change each pixel on its own, so the lookup table can be applied to the palette instead; the result matches the RGB image and alpha is left alone. autocontrast and equalize still raise, since their tables depend on pixel counts. radarhere merged it.',
      pr: 'https://github.com/python-pillow/Pillow/pull/10174',
      merged: 'Oct 2026',
    },
    {
      repo: 'kornia/kornia',
      logo: 'kornia-logo.png',
      org: 'kornia',
      stars: '11.4k★',
      title: 'Sharpen integer images in float32 in unsharp_mask',
      desc: 'unsharp_mask raised "expected dtype float for end but got dtype unsigned char" for a uint8 image, because torch.lerp mixed the float32 blur with the integer input. The image is now promoted with the existing _to_floating helper first, like guided_blur, and returned as float32; floating images are unchanged. Merged by ducha-aiki.',
      pr: 'https://github.com/kornia/kornia/pull/5946',
      merged: 'Oct 2026',
    },
    {
      repo: 'neuml/txtai',
      logo: 'txtai-logo.png',
      org: 'neuml',
      stars: '13k★',
      title: 'Keep lists inside a blockquote as Markdown lists in HTMLToMarkdown',
      desc: 'A list inside a blockquote lost its formatting: with compact HTML the items merged into one word ("> FirstSecond"). It is now formatted with the existing list handler and then quoted, so ordered lists keep their numbers, in article mode too. Follow-up to my paragraph fix; merged by the project lead.',
      pr: 'https://github.com/neuml/txtai/pull/1422',
      merged: 'Oct 2026',
    },
    {
      repo: 'neuml/txtai',
      logo: 'txtai-logo.png',
      org: 'neuml',
      stars: '13k★',
      title: 'Keep the paragraphs of a blockquote on separate lines in HTMLToMarkdown',
      desc: 'block() used node.text, which joins child paragraphs with nothing between them, so compact HTML such as <blockquote><p>First</p><p>Second</p></blockquote> became "> FirstSecond". Each paragraph now starts on its own line, so compact and pretty-printed HTML agree. Merged by the project lead.',
      pr: 'https://github.com/neuml/txtai/pull/1408',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Stop a rowspan past the last row at the last row in write_html()',
      desc: 'A <td rowspan="99"> near the end of a table, as many HTML generators write, made write_html() raise "Rowspan extends beyond end of table". The HTML spec ends such a rowspan at the last row, which is what browsers draw, so write_html() now applies that before rendering; Table itself still raises for tables built directly. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2031',
      merged: 'Oct 2026',
    },
    {
      repo: 'authlib/authlib',
      logo: 'authlib-logo.svg',
      org: 'Authlib',
      stars: '5.4k★',
      title: 'Return an empty list for an empty query string in extract_params',
      desc: 'extract_params documents that an empty string, dict or list all give back []. The dict and list cases did; the empty string fell through a truthiness guard and returned None instead, which every caller treats as "stop", not "empty". Merged by the project lead.',
      pr: 'https://github.com/authlib/authlib/pull/926',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Support <ul type="none"> in write_html(), like browsers',
      desc: '<ul type="none"> raised NotImplementedError, though browsers render it as a plain indented list with no marker. ul_prefix() now returns an empty bullet for it, and after review the item spacing matches a normal list exactly. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2013',
      merged: 'Oct 2026',
    },
    {
      repo: 'pydantic/pydantic-extra-types',
      logo: 'pydantic-logo.png',
      org: 'pydantic',
      stars: '338★',
      title: 'Add rebeccapurple, the CSS Color Level 4 named color',
      desc: 'Color("rebeccapurple") was rejected although every current browser supports it as a CSS named color. It now parses, and Color("#663399").as_named() returns "rebeccapurple". Merged by yezz123.',
      pr: 'https://github.com/pydantic/pydantic-extra-types/pull/447',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Use the first available font of a <font face> list in write_html()',
      desc: '<font face="Arial, Helvetica, sans-serif">, the usual way fonts are written in older HTML and email templates, raised Undefined font. The first available font is now used, like browsers do. After andersonhc\'s review it also keeps the PDF/A embedded-font check and respects bold and italic. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2009',
      merged: 'Oct 2026',
    },
    {
      repo: 'pydantic/pydantic-extra-types',
      logo: 'pydantic-logo.png',
      org: 'pydantic',
      stars: '338★',
      title: 'Allow whitespace around a color name',
      desc: 'Color(" 777 ") and Color(" rgba(0, 0, 128, 0.6) ") were accepted, but a named color with surrounding whitespace such as Color("red ") was rejected. Names and transparent now accept whitespace like every other format. Merged by yezz123.',
      pr: 'https://github.com/pydantic/pydantic-extra-types/pull/442',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Fit an HTML table wider than the page to the page width',
      desc: '<table width="150%"> or width="1000px" made write_html() raise ValueError, and a negative width raised too. The table is now drawn at the page width with a warning, and a negative width is ignored like browsers do. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2017',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Skip TJ array items that are neither strings nor numbers',
      desc: 'A name, nested array or dictionary inside a TJ array made layout-mode extract_text() raise TypeError, and plain mode printed a name as text. Such items are now skipped in both modes. Approved and merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4186',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Treat a non-numeric text operand as missing in extract_text()',
      desc: 'A name or other non-number as the operand of Td, TL, Tz or Tw made extract_text() raise. It is now treated as missing and the text around it is kept; reworked after Stefan\'s review to check the type instead of catching exceptions. Merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4175',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Ignore a transparent color or bgcolor in write_html(), like browsers',
      desc: 'bgcolor="transparent" or <font color="transparent"> raised ValueError. Like browsers, it is now ignored and the inherited text or row background color is kept, which andersonhc asked for in review. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2010',
      merged: 'Oct 2026',
    },
    {
      repo: 'pydantic/pydantic-extra-types',
      logo: 'pydantic-logo.png',
      org: 'pydantic',
      stars: '338★',
      title: 'Accept hyphens and spaces in ISBNs',
      desc: 'ISBNs are printed with hyphens on almost every book (978-3-16-148410-0), but the ISBN type rejected them with a length error, and a hyphenated ISBN-10 was checked as an ISBN-13. Hyphens and spaces are now removed before validating. Approved and merged by yezz123.',
      pr: 'https://github.com/pydantic/pydantic-extra-types/pull/440',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Extract text drawn with a font size of zero in layout mode',
      desc: 'Layout-mode extract_text() divided by a zero width when text used a font size of 0, and the page failed. That text is now extracted. Approved and merged by Stefan.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4174',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Number an <ol> with an unknown type 1, 2, 3 in write_html()',
      desc: '<ol type="disc"> or any type other than 1, a, A, i and I raised NotImplementedError. Like browsers, an unknown type now gives a numbered list. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2011',
      merged: 'Oct 2026',
    },
    {
      repo: 'joblib/joblib',
      logo: 'joblib-logo.svg',
      org: 'joblib',
      stars: '4.1k★',
      title: 'Reject a pre_dispatch below one',
      desc: 'A pre_dispatch of 0 or a negative expression dispatched no tasks at all and returned an empty result, silently, instead of reporting the invalid value. joblib powers parallelism across scikit-learn and the ML stack.',
      pr: 'https://github.com/joblib/joblib/pull/1839',
      merged: 'Sep 2026',
    },
    {
      repo: 'joblib/joblib',
      logo: 'joblib-logo.svg',
      org: 'joblib',
      stars: '4.1k★',
      title: 'accept any os.PathLike in dump() and load()',
      desc: 'Bug fix: joblib.dump()/load() now accept os.PathLike subclasses (not just str/pathlib.Path), matching open() semantics. joblib powers parallelism & caching across scikit-learn and the ML stack.',
      pr: 'https://github.com/joblib/joblib/pull/1812',
      merged: 'Jul 2026',
    },
    {
      repo: 'joblib/joblib',
      logo: 'joblib-logo.svg',
      org: 'joblib',
      stars: '4.1k★',
      title: 'add missing docstrings to time-format helpers',
      desc: 'Documented format_time, short_format_time and pformat in joblib’s logging utilities.',
      pr: 'https://github.com/joblib/joblib/pull/1811',
      merged: 'Jul 2026',
    },
    {
      repo: 'huggingface/sentence-transformers',
      logo: 'huggingface-logo.svg',
      org: 'Hugging Face',
      stars: '18.9k★',
      title: 'add tests for append_to_last_row',
      desc: 'Regression tests for an untested CSV utility in the embeddings/reranking library used across the ML ecosystem.',
      pr: 'https://github.com/huggingface/sentence-transformers/pull/3855',
      merged: 'Jul 2026',
    },
    {
      repo: 'huggingface/sentence-transformers',
      logo: 'huggingface-logo.svg',
      org: 'Hugging Face',
      stars: '18.9k★',
      title: 'add missing docstring to to_scipy_coo',
      desc: 'Documented the sparse-tensor → SciPy COO conversion used by the sparse embedding pipeline, with a runnable example matching the library’s docstring conventions.',
      pr: 'https://github.com/huggingface/sentence-transformers/pull/3843',
      merged: 'Aug 2026',
    },
    {
      repo: 'nltk/nltk',
      logo: 'nltk-logo.svg',
      org: 'NLTK',
      stars: '14.7k★',
      title: 'add tests for transitive_closure',
      desc: 'Regression tests for an untested graph-closure utility in NLTK — covers chains, reflexive closure, cycles, empty graphs, and pins the guarantee that the input graph is never mutated.',
      pr: 'https://github.com/nltk/nltk/pull/3703',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Decode low-bit DeviceRGB images as RGB instead of palette',
      desc: 'Bug fix: 2- and 4-bit-per-component DeviceRGB images were forced to a palette mode, leaving an unrecognized Pillow mode that broke image extraction. Now unpacks the interleaved color components and scales them to full range.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3929',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Expand low-bit samples for images without a filter',
      desc: 'Follow-up bug fix: the low-bit expansion only ran for FlateDecode images, so an unfiltered or inline image passed a raw "4bits" mode straight to Pillow and raised "unrecognized image mode". Extracted the dispatch so every decode path gets it.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3938',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Keep the Adobe CMYK inversion when an explicit /Decode is present',
      desc: 'Bug fix: Adobe writes CMYK JPEGs with inverted component values. An explicit /Decode array replaced that inversion instead of combining with it, so an identity /Decode left every extracted image colour-inverted. Now the two are composed by swapping each min/max pair.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3943',
      merged: 'Aug 2026',
    },
    {
      repo: 'authlib/authlib',
      logo: 'authlib-logo.svg',
      org: 'Authlib',
      stars: '5.4k★',
      title: 'correct protocol name in InsecureTransportError description',
      desc: 'Bug fix: the OAuth1 InsecureTransportError carried the description string from its OAuth2 counterpart, so an OAuth 1.0a client hitting an http:// endpoint was told "OAuth 2 MUST utilize https." Merged by the project lead. Authlib is the OAuth/OIDC layer behind a large share of Python auth.',
      pr: 'https://github.com/authlib/authlib/pull/919',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type pages as a Sequence rather than a list',
      desc: 'Bug fix: PdfDocCommon.pages was annotated list[PageObject] but returns a lazily-evaluated _VirtualList, with the mismatch suppressed by a type: ignore. A type checker therefore accepted reader.pages.append(page), which raises at runtime. Also cleared 16 typeguard failures in the test suite.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3957',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Always define PdfWriter._reader',
      desc: 'Bug fix: PdfWriterProtocol declares _reader, but PdfWriter only assigned it in incremental mode — so a writer built the normal way did not satisfy the protocol it gets passed as. Cleared 62 runtime type-check failures across the test suite.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3960',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type _id_translated to match what it holds',
      desc: 'Bug fix: the writer\'s object-translation table is declared int-to-int, but each entry also stores the source document under a "PreventGC" key to keep it alive. Two type: ignore comments hid the mismatch and a runtime protocol check rejected the writer outright.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3970',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Detect minor version bumps in the release script',
      desc: 'Release tooling: the version bump always assumed a patch release, so every release containing an enhancement had to be corrected by hand. Now it reads the generated changelog sections — verified against all 39 releases in the project history.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3969',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Default decode_parms to a DictionaryObject',
      desc: 'Bug fix: a stream without an explicit /DecodeParms handed every filter a plain dict, but the decoders are typed for a DictionaryObject. Static checking missed it because the value flows through a stream lookup that returns Any.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3971',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Collect the fonts declared in the AcroForm /DR dictionary',
      desc: 'Bug fix: iterating a PDF dictionary yields its keys, so the AcroForm font walk was passing font names where font objects were expected and silently collecting nothing. Form fields inheriting their font from the document resources came back with an empty font set.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3983',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Accept an ArrayObject when constructing a RectangleObject',
      desc: 'RectangleObject was typed to accept only a tuple or another RectangleObject, but every caller inside pypdf hands it an ArrayObject read from the PDF. Widened to the sequence it actually consumes, which cleared thirteen runtime type-check failures and a now-dead type: ignore.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3984',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Return None from remove_objects_from_page',
      desc: 'The early return handed back two empty lists from a function annotated to return None, suppressed with a type: ignore. Returning None matches the annotation and the other exit in the same function.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3985',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type the annotation list as holding PdfObject',
      desc: 'The annotations parameter was declared as a list of DictionaryObject, but the list read back from a page holds IndirectObject references. Typed to the base class both actually satisfy.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3986',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Accept any sequence of fit arguments in Fit',
      desc: 'Fit was typed to take a tuple, but the destination builder unpacks the PDF array and hands over a list, and the writer passes the list stored under /fit_args. Typed as the sequence the constructor actually iterates.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3990',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Accept any sequence as the annotation border',
      desc: 'The Link annotation and add_link declared the border as an ArrayObject, but the documented usage is a plain list and the argument is only sliced and indexed.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3991',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type the XMP stream as StreamObject rather than ContentStream',
      desc: 'XmpInformation is built from the /Metadata stream, a DecodedStreamObject. ContentStream is a sibling of that class rather than a parent, so the annotation could never hold. The class only calls get_data, set_data and write_to_stream, all on the shared base.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3995',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type character widths as float',
      desc: 'The /W array in a CIDFont may hold real numbers, and both parsing branches store the entry as read. A font with a width of 443.35938 put a float into a mapping annotated dict[str, int].',
      pr: 'https://github.com/py-pdf/pypdf/pull/3996',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type the xref stream as StreamObject rather than ContentStream',
      desc: 'A compressed cross-reference stream is read as an EncodedStreamObject, which is a sibling of ContentStream rather than a subclass, so the declared type could never hold. Typed to the base class the reader actually works with.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3972',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type the destination and field trees as DictionaryObject',
      desc: 'Both name-tree walks cast to TreeObject on objects that are plain dictionaries at runtime, and neither function calls anything TreeObject adds. Sixteen runtime type-check failures across the reader, writer and form tests.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3988',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type the second argument of mult as the mapping it accepts',
      desc: 'The layout-mode text extractor passes a ChainMap into a function annotated for two lists, suppressed with a type: ignore. Narrowed the key type to a Literal so the suppression could go.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3989',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Use the AnnotationFlag enum instead of a plain int',
      desc: 'The documentation set annotation.flags = 4 directly under a comment telling the reader to see AnnotationFlag for the other options, so it pointed at the enum while demonstrating a magic number.',
      pr: 'https://github.com/py-pdf/pypdf/pull/3997',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Note why the entity declaration flag is typed as a bool',
      desc: 'expat passes an int for is_parameter_entity, documented in expat.h and unchanged since 2003, but typeshed declares the handler with a bool. Records why the annotation stays as it is so the next reader does not repeat the detour.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4000',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Resolve the font resource before building a Font from it',
      desc: 'Two callers handed the raw /Font entry to a function that reads it as a dictionary. It only worked because IndirectObject forwards unknown attributes to the object it points at, so the lookups landed on the resolved dictionary by accident.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4002',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Reject a non-positive number when building a Roman numeral',
      desc: 'number2uppercase_roman_numeral(-1) returned CMXCIX: the loop subtracts each value it emits and stops once the remainder reaches zero, which a negative input satisfies after one pass. The letter styles beside it already refused non-positive input.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4005',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Reject a page range with a zero stride',
      desc: 'PageRange("::0") was accepted and PageRange.valid("::0") returned True, but slice() only raises once the range is applied, far from the string that caused it. Through PdfWriter.append the same input surfaced as a TypeError about the pages argument.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4004',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Use the FfBits enum instead of a plain integer for form flags',
      desc: 'update_page_form_field_values documents its flags as FieldDictionaryAttributes.FfBits, but the tests passed a bare 1 in five places. FfBits(1) is ReadOnly, so spelling it out says what the call is asking for.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4003',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'List the valid layouts in the page layout warning',
      desc: 'The warning passed a set built from an empty string and every layout joined with no separator, so it read as one run-on blob. page_mode next to it already joins its values with a comma.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4010',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Reject too few values when setting a page box',
      desc: 'page.mediabox = ArrayObject([0, 0]) was accepted, but reading the box back raised ValueError, so a page could be written with a box that could not be read. The getter still tolerates more than four values for backwards compatibility.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4009',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Check the value assigned to print_scaling',
      desc: '/PrintScaling was declared with an empty list of acceptable values, so any name was written through and the generated docstring read "Acceptable values: []". The spec allows /None and /AppDefault.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4011',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Reject an odd-length print page range',
      desc: '/PrintPageRange holds first/last page pairs, so an array with an odd number of entries leaves a range without its end. It was written through unchecked.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4013',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Reject a negative number of copies',
      desc: '/NumCopies was written through without a check, so a negative value was stored just as readily as a real count and no reader can interpret it. Zero stays allowed, since the spec gives no lower bound.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4012',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Check the box names assigned to the area and clip preferences',
      desc: '/ViewArea, /ViewClip, /PrintArea and /PrintClip were each declared with an empty list of acceptable values, so any name was written through. All four name one of the five page boundaries.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4014',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Report an out-of-range page number when adding a destination or URI',
      desc: 'add_named_destination and add_uri index the kids array with the page number directly, so a number past the end surfaced as a bare IndexError with nothing pointing at the argument that caused it.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4016',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Check the page label style and type it as the strings it accepts',
      desc: 'set_page_label never validated its style, so an unknown one was written into /S and then dropped on the way back out, leaving the caller with plain page numbers and a log line. PageLabelStyle is now a StrEnum.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4017',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the AcroForm fields entry is not an array',
      desc: 'get_fields casts /Fields to an ArrayObject and iterates it, so a file where that entry holds a number, a string or a dictionary brought down the whole read with a raw TypeError.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4019',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the viewer preferences are not a dictionary',
      desc: 'The property hands whatever /ViewerPreferences holds to a constructor that calls .items() on it, so a malformed entry raised AttributeError instead of being treated as absent.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4021',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash on a form field entry that is not a dictionary',
      desc: 'Building the field map tested /T membership on each entry of /Fields, so an array holding a number, a string or an array raised a TypeError instead of skipping the malformed entry.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4031',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the AcroForm entry is not a dictionary',
      desc: 'Reading the form fields looked for /Fields inside /AcroForm without checking it was a dictionary, so a number, a string or an array there raised a TypeError instead of returning None the way a missing /AcroForm already did.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4029',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the XObject resources are not a dictionary',
      desc: 'Collecting the images on a page iterated the /XObject resources without checking they were a dictionary, so a number, a string or an array there raised a TypeError instead of reporting no images.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4030',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Type read_object as the PdfObject it always returns',
      desc: 'The core object parser was annotated to return an int or a str it can never produce, so every caller worked around the phantom types; narrowing it removed six suppressions across three functions, including the last bare type: ignore in the package.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4038',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Reject a page box that is not an array',
      desc: 'A /MediaBox that was not an array fell through to a length check behind a type: ignore and failed with an error naming neither the box nor the problem; it now raises a ValueError naming the box, matching the existing too-few-values message.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4041',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when a destination tree node entry is not an array',
      desc: 'A name tree node holds its entries under /Names or /Kids, both read without a type check, so a malformed file crashed named_destinations on len() or iteration instead of reporting no destinations.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4039',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the annotations are not an array',
      desc: 'The annotations property cast the /Annots entry to an array and returned it unchecked, so a page whose /Annots was a number, a string or a dictionary crashed as soon as anything iterated it.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4046',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when a page tree entry is not a dictionary',
      desc: 'The page tree walk guarded the /Kids array but not the entries inside it, so a child that was a number, a string or an array crashed the whole document instead of being skipped.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4048',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the page resources are not a dictionary',
      desc: 'extract_text cast the inherited /Resources to a dictionary and then tested "/Font" in it, so a page whose /Resources was a number, a string or an array crashed instead of returning no text.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4054',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the font encoding differences are not an array',
      desc: 'A font /Encoding whose /Differences was a number, string or dictionary was cast to an array and iterated, so text extraction raised TypeError. Layout mode propagated it; the default mode silently dropped the font and returned wrong glyphs.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4058',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the XFA entry is not a well-formed array',
      desc: 'reader.xfa walked /XFA in tag/value pairs after a bare cast, so a non-array entry raised TypeError and an odd-length array raised StopIteration straight out of the property.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4064',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not look up a page size that does not exist yet',
      desc: 'insert_blank_page read an existing page\'s size before checking the caller supplied one, so on a writer with no pages it failed on the lookup instead of raising the documented PageSizeNotDefinedError.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4069',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Parse a string rect for add_uri into a rectangle',
      desc: 'add_uri documents a string rect in the form "[ xLL yLL xUR yUR ]", but wrapped it in a single NumberObject, which cannot parse that — the annotation /Rect became 0, leaving the link with no clickable area.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4074',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash on an outline action without a type',
      desc: 'An outline item whose /A action omits the required /S subtype raised a bare KeyError while reading the outline, so one malformed entry made the whole document unreadable. The entry is now reported and the item kept.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4098',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the font resources are not a dictionary',
      desc: 'A /Font entry that was a number, string or array made extract_text() fail with a TypeError, in plain and layout mode alike. Font resources are now read through one helper: a null entry counts as missing, anything else malformed is reported and treated as empty.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4138',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Keep the text shown before a change of direction',
      desc: 'A 6.19.0 regression: when Arabic or Persian text switched direction mid-line, extract_text() dropped everything shown before the switch, so digits and Latin words beside right-to-left text vanished. The completed runs are now kept and reach the visitor once.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4155',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the font /FirstChar is not a number',
      desc: 'A /FirstChar of null, a name or a string made layout-mode extract_text() fail with a TypeError. It is now reported and the widths are skipped, the same way a negative /FirstChar was already handled.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4163',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept six hex digits without # as an HTML color',
      desc: 'bgcolor="eeeeee" or <font color="ff0000">, which browsers and many email templates use, made write_html() raise ValueError. Six hex digits without the # are now read as that color, like browsers do. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2003',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept <ul type> keywords in any case in write_html()',
      desc: '<ul type="CIRCLE"> raised NotImplementedError because only lowercase keywords matched. Like browsers, the keywords are now case-insensitive, and a one-letter custom bullet keeps its case. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2002',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept css percentages in rgb() colors',
      desc: 'rgb(100%, 0%, 50%) made SVG import and write_html() raise ValueError. Percentages are now read (100% is 255), with whitespace stripped and values clamped to 0-100% after andersonhc\'s review. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2001',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Draw SVG polygon and polyline points up to the first error',
      desc: 'A <polygon> or <polyline> with an odd number of coordinates or empty points crashed SVG import with IndexError. It now draws up to the last complete point before the first error, as the SVG spec says. andersonhc pointed to the spec\'s stop-at-the-first-error rule, which I added before he merged it.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/2000',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept opacity percentages and clamp an out-of-range opacity in SVG import',
      desc: 'SVG 2 allows opacity="50%", and the spec clamps out-of-range opacities, but both raised ValueError. Percentages are now read as fractions, and opacity is clamped to 0-1 like fill-opacity and stroke-opacity already were. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1998',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept transparent and case-insensitive color keywords in SVG import',
      desc: 'SVGs exported by design tools often use fill="transparent", and color keywords are case-insensitive, but both made SVG import raise ValueError. transparent now paints nothing like none, and keywords are matched in any case. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1997',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Ignore an unsupported align value on table cells in write_html()',
      desc: '<td align="middle">, a common mix-up with valign, raised ValueError. Unsupported values are now ignored like <p> does. Review caught that <th> lost its centered default; fixed and tested before merge by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1992',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Accept css rgb() colors in write_html() color and bgcolor',
      desc: 'HTML from editors and email tools often writes colors as rgb(255, 0, 0), which made write_html() raise ValueError. Those values now go through fpdf2\'s existing rgb() parser instead of new code. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1991',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Read table colspan / rowspan like browsers in write_html()',
      desc: 'colspan="x" raised ValueError and colspan="-1" ZeroDivisionError. Spans are now read from their leading integer, and a missing, invalid or zero value means 1. Review caught a "+2" regression, fixed with 36 test cases. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1990',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Support <ul type="square"> in write_html()',
      desc: 'square is one of the three standard HTML bullet types, but write_html() raised NotImplementedError for it. It now renders like circle does: ▪ with Unicode fonts, and the closest Windows-1252 bullet with core fonts. Merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1989',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Continue lettered list markers past z in write_html()',
      desc: 'Any <ol type="a"> list with more than 26 items crashed write_html() with IndexError. Markers now continue like browsers: a … z, aa, ab. On review I moved the loop into the shared int_to_letters() helper, replacing its recursive version. Approved and merged by andersonhc.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1987',
      merged: 'Oct 2026',
    },
    {
      repo: 'python-pillow/Pillow',
      logo: 'pillow-logo.png',
      org: 'python-pillow',
      stars: '13.9k★',
      title: 'Fix KeyError on missing Interop or MakerNote IFD',
      desc: 'Exif.get_ifd() raised KeyError for the Interop or MakerNote IFD whenever an image did not have one, which is most images (151 of the test images). It now returns an empty dict, like the other IFDs. radarhere tightened the test and merged it.',
      pr: 'https://github.com/python-pillow/Pillow/pull/10177',
      merged: 'Oct 2026',
    },
    {
      repo: 'python-pillow/Pillow',
      logo: 'pillow-logo.png',
      org: 'python-pillow',
      stars: '13.9k★',
      title: 'Raise ValueError for posterize bits outside 1-8',
      desc: 'ImageOps.posterize() documents bits as 1-8 but never checked it: 9 crashed with a TypeError and 0 silently returned a black image. It now raises a clear ValueError. radarhere polished the message and merged it.',
      pr: 'https://github.com/python-pillow/Pillow/pull/10173',
      merged: 'Oct 2026',
    },
    {
      repo: 'python-pillow/Pillow',
      logo: 'pillow-logo.png',
      org: 'python-pillow',
      stars: '13.9k★',
      title: 'Raise OSError for truncated or corrupt gzip FITS data',
      desc: 'Opening a damaged gzip-compressed FITS image raised a raw zlib.error or EOFError, so code catching OSError, as Pillow documents for broken images, missed it. Both are now raised as OSError, like the BLP decoder already does. Merged by radarhere.',
      pr: 'https://github.com/python-pillow/Pillow/pull/10146',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/fpdf2',
      logo: 'fpdf2-logo.png',
      org: 'py-pdf',
      stars: '1.5k★',
      title: 'Render an <a> without href as plain text in write_html()',
      desc: 'write_html() crashed with KeyError: \'href\' on a named anchor such as <a name="intro">. An <a> without href marks a spot, it is not a link, so its text is now printed as plain text. Approved and merged by andersonhc, who added me to the project\'s contributors.',
      pr: 'https://github.com/py-pdf/fpdf2/pull/1984',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Raise a clear error for a non-ASCII OS/2 Vendor',
      desc: 'A feature file with Vendor "éé" compiled, then saving the font crashed with a bare UnicodeEncodeError and no line number. A vendor ID is four ASCII characters, so feaLib now rejects it at the line. Follow-up to my #4259; merged by anthrotype.',
      pr: 'https://github.com/fonttools/fonttools/pull/4269',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Raise a clear error for a STAT axis location with no or too many values',
      desc: 'A STAT location takes 1, 2 or 3 values. With none or four, feaLib accepted it, silently skipped the record and then crashed in otlLib with a bare KeyError. The parser now rejects it at the right line. Merged by anthrotype.',
      pr: 'https://github.com/fonttools/fonttools/pull/4268',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Raise a clear error for a name string that cannot be encoded or decoded',
      desc: 'An unpaired surrogate such as \\d800 in a Windows name, or an emoji in a Mac Roman name, crashed feaLib with a bare UnicodeError and no line number. It now raises FeatureLibError at the string. Reviewed and merged by anthrotype after one round.',
      pr: 'https://github.com/fonttools/fonttools/pull/4267',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Raise a clear error for a UnicodeRange bit outside 0-127',
      desc: 'A feature file with UnicodeRange 200 was accepted by the parser and then failed while building with a bare ValueError and no line number. The parser now checks each bit and raises FeatureLibError at the right line. Merged by anthrotype.',
      pr: 'https://github.com/fonttools/fonttools/pull/4266',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Raise a clear error for a BASE script list without a matching tag list',
      desc: 'A feature file with a BaseScriptList before its BaseTagList crashed feaLib with UnboundLocalError, and a default baseline missing from the tag list failed later with a bare ValueError. Both now raise FeatureLibError with the line number. Merged by anthrotype.',
      pr: 'https://github.com/fonttools/fonttools/pull/4263',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Skip a Tj operator whose operand is not a string',
      desc: 'A Tj text operator with a number instead of a string made extract_text() raise a TypeError, in plain and layout mode alike. Such a Tj is now skipped and the text around it is kept. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4171',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Skip a TJ operator whose operand is not an array',
      desc: 'A TJ text operator with a number instead of an array made extract_text() raise a TypeError, in plain and layout mode alike. Such a TJ is now skipped and the text around it is kept. Merged by stefan6419846.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4166',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Skip a Do operator without an operand in extract_text',
      desc: 'A content stream with a bare Do operator made extract_text() raise an IndexError, from inside its own warning. A Do without an operand is now skipped, as the image extraction loop already did, and the text around it is kept.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4165',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Pad a short OS/2 Vendor ID with spaces in feaLib',
      desc: 'A feature file with a short vendor ID such as Vendor "AB" was written as AB followed by two NUL bytes, while the OpenType spec pads a Tag with spaces. feaLib now pads the vendor ID to four characters with spaces, as the fontTools maintainers settled in #3280. Approved and merged by anthrotype.',
      pr: 'https://github.com/fonttools/fonttools/pull/4259',
      merged: 'Oct 2026',
    },
    {
      repo: 'fonttools/fonttools',
      logo: 'fonttools-logo.svg',
      org: 'fonttools',
      stars: '5.3k★',
      title: 'Read CFF font names as latin-1, like the compiler writes them',
      desc: 'fontTools could save a CFF font with a non-ASCII name but not read it back: the Name INDEX was decoded as ASCII while the compiler writes latin-1, so reopening the file made the whole CFF table unreadable. Names are now read the way they are written. Approved and merged by anthrotype.',
      pr: 'https://github.com/fonttools/fonttools/pull/4253',
      merged: 'Oct 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Raise a clear error for a rectangle without four values',
      desc: 'RectangleObject asserted its length, so a malformed box failed with a bare AssertionError carrying no values — and vanished entirely under python -O. It now raises a ValueError naming the count and the sequence it was given.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4123',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash on a composite font without descendant fonts',
      desc: 'from_font_resource read /DescendantFonts directly on the composite-font branch, with a comment stating the entry need not be tested for. That holds for the subtype, not the entry: a /Type0 font omitting it raised a bare KeyError out of extract_text().',
      pr: 'https://github.com/py-pdf/pypdf/pull/4119',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the font widths are not an array',
      desc: 'A /Widths entry holding a string was iterated character by character and passed to int(), raising ValueError out of extract_text(). The entry is now checked and an unreadable width table is reported and skipped.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4118',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the page label kids are not an array',
      desc: 'index2label cast the /Kids entry of a number tree to a list of dictionaries and iterated it, so a file storing a string there raised AttributeError from reader.page_labels.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4102',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Use the page top for a named destination instead of a fixed value',
      desc: 'add_named_destination built its /FitH destination with a hardcoded top of 826, a value matching no real page size. On US Letter it pointed 34 units above the page, so the viewer scrolled past the content instead of to it; it now reads the page mediabox.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4099',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Raise a clear TypeError for an unsupported page_number',
      desc: 'add_outline_item only assigned page_ref for three accepted types; anything else fell through unassigned, so the next line raised UnboundLocalError instead of naming the bad argument.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4080',
      merged: 'Sep 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the outlines entry is not a dictionary',
      desc: 'The outline reader cast the catalog /Outlines entry to a DictionaryObject and subscripted it, so a file storing a number or an array there brought down the read with a TypeError.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4023',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the page labels are not a dictionary',
      desc: 'index2label casts /PageLabels to a DictionaryObject and tests membership on the result, so a malformed entry raised a TypeError rather than falling back to the page position.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4022',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash on an outline node that is not a dictionary',
      desc: 'The outline walk casts /First to a DictionaryObject and subscripts it, so a file where that entry holds a number, a string or an array brought down the whole read with a raw TypeError. The same loop already warns and stops on a cycle.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4018',
      merged: 'Aug 2026',
    },
    {
      repo: 'py-pdf/pypdf',
      logo: 'pypdf-logo.svg',
      org: 'py-pdf',
      stars: '10.1k★',
      title: 'Do not crash when the destination tree is not a dictionary',
      desc: '_get_named_destinations casts /Dests and /Names to a DictionaryObject and then tests membership on the result, so a file where either holds a number, a string or an array brought down the whole read with a raw TypeError.',
      pr: 'https://github.com/py-pdf/pypdf/pull/4020',
      merged: 'Aug 2026',
    },
    // Next merges go here — e.g. pypdf #3972, uvicorn #3062 (in review).
  ];

  // ── Open-source browser: filter by library, sort, paginate ──────────────
  //    56 cards at once is a wall. Show 9, let people narrow it down.
  readonly ossPageSize = 9;
  ossLibrary = signal<string>('all');
  ossSort = signal<'newest' | 'oldest' | 'stars' | 'library'>('newest');
  ossPage = signal(1);

  /** The big-tech names the work is shown under, in this order. Same owners as the
   *  GitHub profile README (github-profile/tools/refresh_bigtech.py), so the numbers agree. */
  private readonly bigTechCompanies = [
    { key: 'google', name: 'Google', logo: 'google-g.svg', owners: BIG_TECH_OWNERS['google'] },
    { key: 'googlecloud', name: 'Google Cloud', logo: 'google-cloud.svg', owners: BIG_TECH_OWNERS['googlecloud'] },
    { key: 'meta', name: 'Meta', logo: 'meta-logo.svg', owners: BIG_TECH_OWNERS['meta'] },
    { key: 'aws', name: 'AWS', logo: 'aws-parallelcluster-logo.jpg', owners: BIG_TECH_OWNERS['aws'] },
    { key: 'huggingface', name: 'Hugging Face', logo: 'huggingface-logo.svg', owners: BIG_TECH_OWNERS['huggingface'] },
  ];
  private bigTechOf(repo: string): string {
    const owner = repo.split('/')[0].toLowerCase();
    return this.bigTechCompanies.find(c => c.owners.includes(owner))?.key ?? '';
  }

  /** Merged and under-review counts per big-tech company: the merged side comes from the cards on this
   *  page, the under-review side is an exact count from the live GitHub read (shown only once it has arrived). */
  readonly bigTech = computed(() => {
    const open = this.live.openBigTech();
    return this.bigTechCompanies.map(c => {
      const merged = new Map<string, number>();
      for (const o of this.openSource) if (this.bigTechOf(o.repo) === c.key) merged.set(o.repo, (merged.get(o.repo) ?? 0) + 1);
      const repos = [...merged.entries()].map(([repo, n]) => ({ repo, name: repo.split('/')[1].replace('professional-services-', ''), n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
      return {
        key: c.key, name: c.name, logo: c.logo,
        merged: repos.reduce((t, r) => t + r.n, 0),
        repos,
        underReview: open[c.key] ?? 0,
        url: 'https://github.com/pulls?q=' + encodeURIComponent('is:pr author:RavSinghChandan is:merged ' + c.owners.map(w => `org:${w}`).join(' ')),
      };
    }).filter(c => c.merged > 0);
  });

  /** Library tiles with counts: Google, then Meta, then the rest, biggest first. */
  readonly ossLibraries = computed(() => {
    const counts = new Map<string, { org: string; logo: string; n: number }>();
    for (const o of this.openSource) {
      const e = counts.get(o.repo) ?? { org: o.org, logo: o.logo, n: 0 };
      e.n++;
      counts.set(o.repo, e);
    }
    const rank = (bt: string) => { const i = this.bigTechCompanies.findIndex(c => c.key === bt); return i < 0 ? 99 : i; };
    return [...counts.entries()]
      .map(([repo, v]) => ({
        repo,
        ...v,
        // Slug from the repo name: the `org` field is free text
        // ('Hugging Face', 'NLTK'), so it cannot key a CSS selector.
        slug: repo.split('/')[1].toLowerCase(),
        bt: this.bigTechOf(repo),
        btName: this.bigTechCompanies.find(c => c.key === this.bigTechOf(repo))?.name ?? '',
      }))
      .sort((a, b) => rank(a.bt) - rank(b.bt) || b.n - a.n);
  });

  private starValue(s: string): number {
    const v = s.replace('★', '').trim();
    return v.endsWith('k') ? parseFloat(v) * 1000 : parseFloat(v);
  }

  /** PR number is the only reliable chronology — the merged label is month-level. */
  private prNumber(url: string): number {
    return Number(url.split('/').pop() ?? 0);
  }

  readonly ossFiltered = computed(() => {
    const lib = this.ossLibrary();
    const rows = lib === 'all'
      ? [...this.openSource]
      : this.openSource.filter(o => o.repo === lib);

    switch (this.ossSort()) {
      case 'oldest':
        return rows.sort((a, b) => this.prNumber(a.pr) - this.prNumber(b.pr));
      case 'stars':
        return rows.sort((a, b) =>
          this.starValue(b.stars) - this.starValue(a.stars) ||
          this.prNumber(b.pr) - this.prNumber(a.pr));
      case 'library':
        return rows.sort((a, b) =>
          a.repo.localeCompare(b.repo) || this.prNumber(b.pr) - this.prNumber(a.pr));
      default:
        return rows.sort((a, b) => this.prNumber(b.pr) - this.prNumber(a.pr));
    }
  });

  readonly ossTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.ossFiltered().length / this.ossPageSize)));

  readonly ossVisible = computed(() => {
    // Clamp: a filter change can leave us past the last page.
    const page = Math.min(this.ossPage(), this.ossTotalPages());
    const start = (page - 1) * this.ossPageSize;
    return this.ossFiltered().slice(start, start + this.ossPageSize);
  });

  readonly ossPageNumbers = computed(() =>
    Array.from({ length: this.ossTotalPages() }, (_, i) => i + 1));

  readonly ossRangeLabel = computed(() => {
    const total = this.ossFiltered().length;
    if (!total) return 'No matches';
    const page = Math.min(this.ossPage(), this.ossTotalPages());
    const from = (page - 1) * this.ossPageSize + 1;
    return `${from}\u2013${Math.min(from + this.ossPageSize - 1, total)} of ${total}`;
  });

  setOssLibrary(repo: string): void {
    this.ossLibrary.set(repo);
    this.ossPage.set(1);
  }

  /** From the Google / Meta panel: show that library's merged PRs and bring the list into view. */
  showOssLibrary(repo: string): void {
    this.setOssLibrary(repo);
    setTimeout(() => document.querySelector('.oss-controls')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  setOssSort(sort: 'newest' | 'oldest' | 'stars' | 'library'): void {
    this.ossSort.set(sort);
    this.ossPage.set(1);
  }

  goOssPage(n: number): void {
    this.ossPage.set(Math.min(Math.max(1, n), this.ossTotalPages()));
    document.getElementById('opensource')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }


  // ── Interactive knowledge graph (hero section below the fold) ──────────────
  //    Nodes are the real things on this page; edges are how they actually
  //    connect. Physics runs in a canvas — see initGraph() further down.
  graphNodes: GraphNode[] = [];
  graphEdges: [string, string][] = [];

  /** The technologies on the cage, matched against each project's and job's own text. */
  private readonly GRAPH_TECH: { id: string; label: string; detail: string; match: RegExp }[] = [
    { id: 'python',    label: 'Python',          detail: 'Primary language for all AI work',              match: /python|fastapi|pytest/i },
    { id: 'langgraph', label: 'LangGraph',       detail: 'Stateful multi-agent orchestration',            match: /langgraph/i },
    { id: 'langchain', label: 'LangChain',       detail: 'LLM chains, tools, retrievers',                 match: /langchain/i },
    { id: 'llm',       label: 'LLMs',            detail: 'DeepSeek, OpenAI and Claude behind one interface', match: /\bllms?\b|deepseek|openai|gpt|claude|gemini/i },
    { id: 'rag',       label: 'RAG',             detail: 'Hybrid retrieval · HyDE · CRAG · RRF fusion',   match: /\brag\b|faiss|bm25|retriev/i },
    { id: 'vision',    label: 'Computer vision', detail: 'YOLO11 on CPU · MediaPipe on the phone',        match: /vision|yolo|mediapipe|onnx/i },
    { id: 'fastapi',   label: 'FastAPI',         detail: 'Async Python APIs',                             match: /fastapi/i },
    { id: 'angular',   label: 'Angular',         detail: 'This portfolio, and every project UI',          match: /angular/i },
    { id: 'java',      label: 'Java/Spring',     detail: '4 years of production backend',                 match: /java\b|spring/i },
    { id: 'kafka',     label: 'Kafka',           detail: 'Async jobs, DLQ, event streaming',              match: /kafka/i },
    { id: 'cloud',     label: 'Docker · Cloud',  detail: 'Docker, Render, Vercel, AWS, CI/CD',            match: /docker|render|vercel|aws|kubernetes|ci\/cd/i },
    { id: 'security',  label: 'AI security',     detail: 'Guardrails, injection and PII checks, evals',   match: /guardrail|security|injection|pii|hallucinat/i },
    { id: 'auth',      label: 'Multi-tenant auth', detail: 'Signed tenant keys, JWT, roles, daily caps',  match: /tenant|jwt|rbac|\bauth/i },
  ];

  private readonly GRAPH_LIBRARY_NAMES: Record<string, string> = {
    'sentence-transformers': 'Sentence Transformers', nltk: 'NLTK', authlib: 'Authlib', fonttools: 'fontTools', fpdf2: 'fpdf2', Pillow: 'Pillow', txtai: 'txtai', kornia: 'kornia', tox: 'tox', 'pydantic-extra-types': 'pydantic-extra-types',
  };

  /** Short hover lines for the projects; anything else falls back to its subtitle. */
  private readonly GRAPH_PROJECT_DETAIL: Record<string, string> = {
    '01': `Live · ${FACTS.agents.inGraph} agents · ${FACTS.tests.aura} tests · ${FACTS.languages.aura} languages`,
    '08': 'Live · 7 agents · multi-tenant · 34 tests',
    '09': 'Live · on-CPU vision · 3 languages · 211 tests',
    '02': `Hybrid RAG + multi-agent · G1–G5 guardrails · ${FACTS.tests.bench} tests`,
  };

  /**
   * Everything on this page as nodes on the cage, built from the page's own data so
   * it never drifts: every project, every job, each open-source library with its live
   * merge count, the technologies, and the six steps of how I work. Edges are real:
   * a project or job links to a technology only when its own text names it.
   */
  private buildGraph(): void {
    const nodes: GraphNode[] = [];
    const edges: [string, string][] = [];
    const textOf = (...parts: unknown[]) => JSON.stringify(parts);

    for (const t of this.GRAPH_TECH) nodes.push({ id: t.id, label: t.label, kind: 'tech', detail: t.detail });

    for (const p of this.projects) {
      const id = `project-${p.num}`;
      nodes.push({
        id, label: p.title, kind: 'system',
        detail: this.GRAPH_PROJECT_DETAIL[p.num] ?? p.subtitle,
        target: id,
      });
      const text = textOf(p.title, p.subtitle, p.desc, p.tags, p.challenges);
      for (const t of this.GRAPH_TECH) if (t.match.test(text)) edges.push([id, t.id]);
      if (p.inProduction) edges.push([id, 'step-4'], [id, 'step-3']);   // live: shipped and demoed
    }

    this.experience.forEach((e, i) => {
      const id = `work-${i}`;
      nodes.push({ id, label: e.company.split(' — ')[0], kind: 'work', detail: `${e.role} · ${e.company}`, target: 'experience' });
      const text = textOf(e);
      for (const t of this.GRAPH_TECH) if (t.match.test(text)) edges.push([id, t.id]);
      if (i > 0) edges.push([id, `work-${i - 1}`]);                     // the career path, in order
    });
    edges.push(['work-0', 'step-0']);                                     // forward deployed at Deloitte: embedded with the team

    const libs = new Map<string, number>();
    for (const o of this.openSource) libs.set(o.repo, (libs.get(o.repo) ?? 0) + 1);
    for (const [repo, count] of [...libs].sort((a, b) => b[1] - a[1])) {
      const name = repo.split('/')[1];
      const id = `oss-${name.toLowerCase()}`;
      nodes.push({
        id, label: this.GRAPH_LIBRARY_NAMES[name] ?? name, kind: 'oss',
        detail: `${count} PR${count === 1 ? '' : 's'} merged by its maintainers`,
        url: `https://github.com/${repo}/pulls?q=is%3Apr+author%3A${PROFILE.links.githubHandle}+is%3Amerged`,
      });
      edges.push([id, 'python'], [id, 'step-3']);                        // open source here is testing and hardening Python libraries
    }

    this.deployCards.forEach((s, i) => {
      nodes.push({ id: `step-${i}`, label: s.name, kind: 'practice', detail: `How I work · ${s.is}`, target: 'skills' });
      edges.push([`step-${i}`, `step-${(i + 1) % this.deployCards.length}`]);
    });

    this.graphNodes = nodes;
    this.graphEdges = edges;
  }

  /** Open what a node stands for: its PR list, its project card or its section. */
  private openGraphNode(node: GraphNode): void {
    if (node.url) {
      window.open(node.url, '_blank', 'noopener');
      return;
    }
    if (!node.target) return;
    if (node.target.startsWith('project-')) {
      this.clearTagFilter();
      const index = this.sortedProjects.findIndex(p => `project-${p.num}` === node.target);
      if (index < 0) return;
      this.projPage.set(index + 1);
      // the card renders on the next change detection; scroll to it, not the section top
      setTimeout(() => document.getElementById(node.target!)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      return;
    }
    document.getElementById(node.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  graphHover = signal<GraphNode | null>(null);
  graphReady = signal(false);

  // ── Forward deployed engineering: how I work + what I bring, with evidence ──
  // The five stages of a forward-deployed project, one card each: what the stage is,
  // what I did, one number that backs it. Every figure is a claim the portfolio already
  // makes elsewhere (proof-viz, skills, the design blueprint).
  readonly deployCards: { n: string; name: string; scene: string; color: string; title: string; is: string; did: string; from?: number; to: number; unit: string }[] = [
    { n: '01', name: 'Discover',  scene: 'discover',  color: '#6EC63A', title: 'Understand',  is: 'Find the real problem',      did: 'Built for farmers',    to: 13,      unit: 'Indian languages' },
    { n: '02', name: 'Architect', scene: 'architect', color: '#6EC63A', title: 'Plan',      is: 'Pick the tools and plan',    did: 'Wrote down the pros and cons', to: 15,      unit: 'design patterns' },
    { n: '03', name: 'Build',     scene: 'build',     color: '#6EC63A', title: 'Build',                     is: 'A working first version, fast',       did: 'Connected the AI agents',   to: 16,      unit: 'agents' },
    { n: '04', name: 'Ship',      scene: 'ship',      color: '#6EC63A', title: 'Launch',         is: 'Connect, test and launch', did: 'Plugged in with SDKs',    to: FACTS.tests.total,     unit: `tests, under ${FACTS.tests.seconds} s` },
    { n: '05', name: 'Demo',      scene: 'demo',      color: '#6EC63A', title: 'Demo',             is: 'Show real results',       did: 'Gave live demos',   from: FACTS.latency.beforeSeconds, to: FACTS.latency.afterSeconds, unit: 's per answer' },
  ];

  // The stage cards come alive while on screen (all motion is CSS, toggled by .how-live),
  // and their proof numbers count up once the first time they are seen.
  howProgress = signal(0);
  howNum(c: { from?: number; to: number }): string {
    const p = this.howProgress();
    if (c.from === undefined) return String(Math.round(c.to * p));
    return `${c.from} → ${Math.round(c.from + (c.to - c.from) * p)}`;
  }
  /** Stage cards lean toward the pointer, with a soft glare under it. */
  howTilt(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', `${(x * 8).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  }
  howTiltReset(e: PointerEvent): void {
    const el = e.currentTarget as HTMLElement;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  }
  private initHowLive(): void {
    const grid = document.querySelector('.how-grid');
    if (!grid) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver === 'undefined') {
      this.howProgress.set(1);
      return;
    }
    let counted = false;
    new IntersectionObserver(entries => {
      entries.forEach(e => {
        grid.classList.toggle('how-live', e.isIntersecting);
        if (e.isIntersecting && !counted) { counted = true; this.countHow(); }
      });
    }, { threshold: 0.15 }).observe(grid);
  }
  private countHow(): void {
    const start = performance.now(), dur = 1500;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      this.howProgress.set(1 - Math.pow(1 - t, 3));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** What a finished project leaves behind (the strip under the cards). */
  readonly deliverables = [
    { icon: 'github', title: 'GitHub Repository', sub: 'Clean code and a README',          href: PROFILE.links.github, external: true },
    { icon: 'demo',   title: 'Live Demo',         sub: 'Try the apps',         href: '#projects',   external: false },
    { icon: 'docs',   title: 'Documentation',     sub: 'How each one is built',       href: '#projects',   external: false },
    { icon: 'skills', title: 'Real-World Skills', sub: 'Building and explaining',  href: '#experience', external: false },
    { icon: 'trophy', title: 'Open to FDE Roles', sub: 'Let\'s talk',                  href: '#contact',    external: false },
  ];

  readonly live = inject(LiveStatus);

  // ── Profile: one source of truth (profile.json). Counts follow openSource; copy follows the JSON. ──
  readonly profile = PROFILE;
  readonly pf = makeProfile(this.openSource);
  readonly education = PROFILE.education;
  readonly academicStatus = PROFILE.education.graduate.status;
  readonly proofStats = this.proofStatsRaw.map(c => ({
    ...c, stat: this.pf.t(c.stat), title: this.pf.t(c.title), sub: this.pf.t(c.sub), aaravSay: this.pf.t(c.aaravSay),
  }));
  readonly prTrack = ['opened', 'review', 'CI', 'merged'];

  /** Built for Forward Deployed Work: each card acts out its skill. */
  private readonly fdeSteps: Record<string, { labels: string[]; caption: string; live: boolean }> = {
    'Discover & Scope': { labels: ['problem', 'constraint', 'decision', 'result'], caption: 'problem → result', live: false },
    'Full-Stack Delivery': { labels: ['UI', 'API', 'DB', 'API', 'UI'], caption: 'UI to database', live: false },
    'Enterprise Integration': { labels: ['Spring', 'Kafka', 'consumer', 'Postgres'], caption: 'fits existing systems', live: false },
    'Production Engineering': { labels: ['build', 'test', 'docker', 'deploy', 'health'], caption: 'live', live: true },
    'Communication & Ownership': { labels: ['brief', 'demo', 'handover'], caption: 'docs and demos', live: false },
  };
  fdeViz(title: string) { return this.fdeSteps[title] ?? null; }

  /** Proof cards: a soft light follows the pointer across the card. */
  spot(e: PointerEvent): void {
    const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  }

  readonly stackLayers = [
    { layer: 'AI & Agents', items: 'LangGraph · LangChain · RAG · Tool calling · Evals' },
    { layer: 'Backend',     items: 'Python · Java · FastAPI · Spring Boot' },
    { layer: 'Frontend',    items: 'Angular · React · TypeScript' },
    { layer: 'Data',        items: 'PostgreSQL · Redis · Kafka · FAISS' },
    { layer: 'Ship & Run',  items: 'Docker · Kubernetes · AWS · CI/CD' },
    { layer: 'Security',    items: 'Guardrails · PII · Injection defense' },
  ];

  skills = [
    { title: 'Discover & Scope', color: 'cyan', items: ['md','figma'],
      what: 'Turn an unclear request into a clear, well-reasoned plan before writing any code.',
      evidence: 'Each main project is written up as Problem → Constraint → Decision → Result. RunbookAI dropped RAG after I found the real risk: a made-up command during an outage.',
      labels: ['Problem framing','System design','Trade-off analysis','Build vs buy','Risk mapping'] },
    { title: 'Cyber AI Engineering', color: 'purple', items: ['python','pytorch','fastapi'],
      what: 'AI agents that plan, use tools and recover from mistakes. Not just chat.',
      evidence: `${FACTS.agents.production}+ agents in production-ready systems, with ${FACTS.agents.inGraph} working together in one LangGraph graph, plus hybrid RAG with HyDE, CRAG and reranking.`,
      labels: ['LangGraph','LangChain','Multi-agent','Tool calling','RAG','AI evaluation','Prompt engineering'] },
    { title: 'Full-Stack Delivery', color: 'blue', items: ['angular','react','typescript','fastapi'],
      what: 'From the server to the screen: something a real person can open and use.',
      evidence: 'Every system ships with its own UI: Angular dashboards, live SSE/WebSocket pipeline views, and Angular, React and plain-JS SDKs for Universal Agent.',
      labels: ['Angular','React','TypeScript','FastAPI','Spring Boot','SSE','WebSockets'] },
    { title: 'Enterprise Integration', color: 'green', items: ['java','spring','kafka','postgres'],
      what: 'Fit into the systems a customer already runs, instead of asking them to change.',
      evidence: `One agent engine runs inside ${FACTS.apps} apps through SDKs and YAML. Multi-tenant JWT sign-in with 3 roles. Kafka pipelines for Bank of America. The LLM provider changes with one config line.`,
      labels: ['REST APIs','SDKs','JWT / RBAC','Multi-tenant','Kafka','Event-driven','LLM abstraction'] },
    { title: 'Production Engineering', color: 'amber', items: ['docker','kubernetes','aws','githubactions'],
      what: 'Fast, low-cost, easy to monitor and hard to break when real users arrive.',
      evidence: `${FACTS.tests.total} tests that run in under ${FACTS.tests.seconds} s. Wait time cut from ${FACTS.latency.beforeSeconds} s to ${FACTS.latency.afterSeconds} s. $${FACTS.costPerAnalysis} per analysis. Circuit breakers and two-level semantic caching.`,
      labels: ['Testing','Caching','Circuit breakers','Observability','Cost control','Docker','Kubernetes','AWS','CI/CD'] },
    { title: 'AI Security', color: 'red', items: ['regex','linux','python'],
      what: 'AI agents that a security team will approve.',
      evidence: 'G1–G5 guardrails: rate limiting, injection detection, PII filtering, a faithfulness check and output validation. I now use this in my Cyber AI and Security work at Deloitte USI.',
      labels: ['Prompt-injection defense','PII protection','Output validation','Secure tool use','Threat modeling'] },
    { title: 'Communication & Ownership', color: 'cyan', items: ['github','md','linkedin'],
      what: 'Explain the system to engineers, leaders and reviewers, and own the result.',
      evidence: this.pf.t('{{claimPRs}} PRs merged after review by other projects\' maintainers. I teach AI on YouTube (AI with Rav) and wrote the AI System Design Blueprint, which explains 15 production patterns.'),
      labels: ['Technical writing','Demos','Stakeholder updates','Code review','Teaching'] },
  ];
  /** The skill cards on the page: the four that set me apart. The stack strip and the five steps cover the rest. */
  readonly skillsShown = this.skills.filter(k => ['Cyber AI Engineering', 'AI Security', 'Enterprise Integration', 'Production Engineering'].includes(k.title));


  experience = [
    {
      company: PROFILE.role.employer,
      logo: PROFILE.logos.deloitte,
      role: `${PROFILE.role.title} · ${PROFILE.role.focus}`,
      location: PROFILE.role.location,
      short: 'Deloitte',
      start: PROFILE.role.since,
      end: 'Present',
      period: `${PROFILE.role.since} – Present`,
      color: 'purple',
      isPresent: true,
      points: [
        'AI agents for engineering and security teams.',
        'Enterprise agent platform, built to be safe.',
      ],
      companyBadge: '',
    },
    {
      company: 'Infosys — Bank of America',
      logo: PROFILE.logos.infosys,
      companyLogo: 'https://skillicons.dev/icons?i=azure',
      logoAlt: 'Infosys',
      role: 'Senior Software Engineer',
      location: 'Pune, India',
      short: 'Infosys',
      start: 'Nov 2025',
      end: 'Sep 2026',
      period: 'Nov 2025 – Sep 2026',
      color: 'cyan',
      isPresent: false,
      points: [
        'LLM automation for banking workflows.',
        'Kafka microservices, 40% more efficient.',
      ],
      companyBadge: 'https://img.shields.io/badge/Infosys-007CC3?style=flat-square&logo=infosys&logoColor=white',
    },
    {
      company: 'Nexsys — Accelya',
      logo: PROFILE.logos.nexsys,
      role: 'Software Engineer',
      location: 'Mumbai, India',
      short: 'Nexsys',
      start: 'Dec 2023',
      end: 'Oct 2025',
      period: 'Dec 2023 – Oct 2025',
      color: 'green',
      isPresent: false,
      points: [
        'Airline systems, 500K+ transactions a day.',
        'Real-time pipelines and REST services.',
      ],
      companyBadge: 'https://img.shields.io/badge/Accelya-1a1a2e?style=flat-square&logoColor=white',
    },
    {
      company: 'Texala',
      logo: PROFILE.logos.texala,
      role: 'Software Engineer',
      location: 'Pune, India',
      short: 'Texala',
      start: 'May 2023',
      end: 'Dec 2023',
      period: 'May 2023 – Dec 2023',
      color: 'amber',
      isPresent: false,
      points: [
        'Java and Spring Boot microservices.',
        'Faster backends under heavy API load.',
      ],
      companyBadge: 'https://img.shields.io/badge/Texala-10b981?style=flat-square&logoColor=white',
    },
    {
      company: 'Flyboard Ventures',
      logo: PROFILE.logos.flyboard,
      role: 'Software Engineer',
      location: 'Chandigarh, India',
      short: 'Flyboard',
      start: 'Aug 2022',
      end: 'May 2023',
      period: 'Aug 2022 – May 2023',
      color: 'amber',
      isPresent: false,
      points: [
        'E-commerce, healthcare and e-learning apps.',
        'APIs serving thousands of users.',
      ],
      companyBadge: 'https://img.shields.io/badge/Flyboard-f59e0b?style=flat-square&logoColor=white',
    },
  ];

  /** Months since year 0 for a "Mon YYYY" label; "Present" is this month. */
  private monthIndex(label: string): number {
    const d = /present/i.test(label) ? new Date() : new Date(`1 ${label}`);
    return d.getFullYear() * 12 + d.getMonth();
  }

  /**
   * One line for the gap between two jobs, from their own dates: where one role ended and the next began.
   * `experience` is newest first, so job i + 1 is the role before job i.
   */
  handoff(i: number): string {
    const newer = this.experience[i], older = this.experience[i + 1];
    if (!older) return '';
    const gap = this.monthIndex(newer.start) - this.monthIndex(older.end);
    const note = gap === 0 ? 'same month' : gap === 1 ? 'next month' : `${gap} months later`;
    return `${older.short} ended ${older.end} · ${newer.short} started ${newer.start} (${note})`;
  }

  // ── FLOATING GUIDE CHARACTER — AARAV ────────────────────────────
  fgVisible = signal(false);
  fgIntro   = signal(false);   // true only during the intro slide
  fgImg     = signal('guide-chandan-happy.svg');
  fgQuote   = signal('');
  fgSub     = signal('');
  fgEntry   = signal('from-bottom-left');

  private _fgTimer: ReturnType<typeof setTimeout> | undefined;
  private _fgSection = '';

  // Entry directions cycle per section so character always comes from a new corner
  private _fgDirs = ['from-left','from-right','from-top-left','from-top-right','from-bottom-left','from-bottom-right'];
  private _fgDirIdx = 0;

  private readonly _fgScript: Record<string, { img: string; quote: string; sub: string }[]> = {
    hero:       { img: 'guide-chandan-happy.svg',   quote: 'Right person! 😄',    sub: 'Ships. For real.' },
    skills:     { img: 'guide-chandan.svg',          quote: 'All in prod. 💪',     sub: 'Zero tutorials.' },
    projects:   { img: 'guide-chandan-wow.svg',      quote: '5 systems! 🤩',       sub: 'Click Live Demo ↗' },
    experience: { img: 'guide-chandan-thinking.svg', quote: 'Self-made. 🎯',       sub: '5 companies. Real.' },
    story:      { img: 'guide-chandan-happy.svg',    quote: 'His why. ✨',         sub: 'Read this one.' },
    contact:    { img: 'guide-chandan-wow.svg',      quote: "Let's build! 🚀",     sub: 'Reach out now.' },
  } as any;

  initFloatingGuide() {
    if (!isPlatformBrowser(this.platformId)) return;

    // ── INTRO: Aarav introduces himself 1.2s after page load ──────
    this._fgTimer = setTimeout(() => {
      this.fgIntro.set(true);
      this.fgImg.set('guide-chandan-happy.svg');
      this.fgQuote.set("Namaste! 🙏 I'm Aarav");
      this.fgSub.set("Chandan's AI guide. Let's go!");
      this.fgEntry.set('from-bottom-left');
      this.fgVisible.set(true);
      this._fgSection = 'intro'; // block section observer briefly

      // After 3.5s switch to hero script
      this._fgTimer = setTimeout(() => {
        this.fgIntro.set(false);
        this.fgVisible.set(false);
        this._fgTimer = setTimeout(() => {
          const hero = (this._fgScript as any)['hero'];
          this.fgImg.set(hero.img);
          this.fgQuote.set(hero.quote);
          this.fgSub.set(hero.sub);
          this.fgEntry.set('from-left');
          this.fgVisible.set(true);
          this._fgSection = 'hero';
          this._fgDirIdx = 1; // start cycling from next direction
          this._fgTimer = setTimeout(() => this.fgVisible.set(false), 5000);
        }, 300);
      }, 3500);
    }, 1200);

    // ── Section observer: fires on scroll ─────────────────────────
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const sec = (e.target as HTMLElement).dataset['guide'];
        if (!sec || sec === this._fgSection) continue;
        this._fgSection = sec;
        const item = (this._fgScript as any)[sec];
        if (!item) continue;

        const dir = this._fgDirs[this._fgDirIdx % this._fgDirs.length];
        this._fgDirIdx++;

        this.fgVisible.set(false);
        clearTimeout(this._fgTimer);
        this._fgTimer = setTimeout(() => {
          this.fgIntro.set(false);
          this.fgImg.set(item.img);
          this.fgQuote.set(item.quote);
          this.fgSub.set(item.sub);
          this.fgEntry.set(dir);
          this.fgVisible.set(true);
          this._fgTimer = setTimeout(() => this.fgVisible.set(false), 5500);
        }, 200);
      }
    }, { threshold: 0.25 });

    document.querySelectorAll('section[data-guide]').forEach(s => obs.observe(s));
  }

  // ── INLINE GUIDE BANNERS (appear between sections) ──────────────
  // Each guide banner is always in the DOM inside its section; CSS
  // handles the walk-in animation when the element enters the viewport.
  // No signals needed — pure CSS scroll-driven animations.

  // ── Welcome card (Step 0): who I am in one line, and what each of the seven steps has to show.
  //    The PR and library counts follow openSource, so they update with every merge. ──
  readonly introFacts = [
    `${this.pf.ctx['claimPRs']} PRs merged`,
    `${this.pf.ctx['claimLibs']} libraries`,
    `${this.pf.ctx['liveProducts']} AI apps live`,
    `${this.pf.ctx['yearsPlus']} yrs`,
    `${PROFILE.education.graduate.institutionShort} ${PROFILE.education.graduate.degreeShort}`,
  ];
  /** What each step has achieved, bottom flag first; the flags rise up that step's pole. */
  readonly stepWins: string[][] = [
    [`${this.pf.ctx['liveProducts']} live`],
    [`${this.pf.ctx['claimPRs']} PRs merged`],
    [`${this.pf.ctx['yearsPlus']} years`],
    ['AI Security team', `${PROFILE.education.graduate.institutionShort} ${PROFILE.education.graduate.degreeShort}`],
    [`${this.pf.ctx['claimPRs']} PRs merged`, `in ${this.pf.ctx['claimLibs']} repos`],
    ['Banks', 'Airlines', 'Now AI'],
    [PROFILE.person.email, PROFILE.person.phone],
  ];

  readonly guideBanners = [
    {
      id: 'gb-hero',
      img: 'guide-chandan-happy.svg',
      dir: 'left',
      quote: "Right person! 👋 An engineer who takes AI past the demo.",
      sub:   `${this.pf.ctx['yearsPlus']} years · ${FACTS.tests.total} tests · Zero shortcuts`,
    },
    {
      id: 'gb-skills',
      img: 'guide-chandan.svg',
      dir: 'right',
      quote: "Every skill here? Battle-tested in production. No fluff. 💪",
      sub:   "LangGraph · FAISS · Kafka · Redis · Angular · FastAPI",
    },
    {
      id: 'gb-p01',
      img: 'guide-chandan-wow.svg',
      dir: 'left',
      quote: `${FACTS.agents.inGraph} AI agents, ${FACTS.languages.aura} languages, ${FACTS.tests.aura} tests. Real engineering. 🔮`,
      sub:   "Project 01 · Aura with Rav",
    },
    {
      id: 'gb-p02',
      img: 'guide-chandan-thinking.svg',
      dir: 'right',
      quote: "Hybrid RAG + circuit breaker + episodic memory. Done right. ⚡",
      sub:   "Project 02 · Bench Resource Optimizer",
    },
    {
      id: 'gb-p03',
      img: 'guide-chandan-happy.svg',
      dir: 'left',
      quote: "5 agents. Auto-learning. ROI improves every run. 🚀",
      sub:   "Project 03 · Agentic Growth OS",
    },
    {
      id: 'gb-p04',
      img: 'guide-chandan.svg',
      dir: 'right',
      quote: "RAGless SQL + dependency graph. Zero vectors. Zero hallucinations. 🧠",
      sub:   "Project 04 · RunbookAI",
    },
    {
      id: 'gb-exp',
      img: 'guide-chandan-thinking.svg',
      dir: 'left',
      quote: "Kolkata → Masai bootcamp → 4 companies → Deloitte. 🏆",
      sub:   "Self-made. Every role levelled up the craft.",
    },
    {
      id: 'gb-story',
      img: 'guide-chandan-happy.svg',
      dir: 'right',
      quote: "From 'you can't spell console' to AI systems at scale. ✨",
      sub:   "The person behind the code",
    },
    {
      id: 'gb-contact',
      img: 'guide-chandan-wow.svg',
      dir: 'left',
      quote: "You're here. That means you're serious. So is Chandan. 🤝",
      sub:   "Let's build something real together.",
    },
  ];

  // ── DEMO MODAL ──────────────────────────────────────────────────
  demoOpen   = signal(false);
  demoSlide  = signal(0);
  demoProject = signal<null | {
    num: string; title: string; accent: string;
    slides: { img: string; caption: string; label: string; guide?: string; speech?: string }[];
  }>(null);

  readonly demoData: Record<string, { img: string; caption: string; label: string; guide?: string; speech?: string }[]> = {
    '09': [
      { img: 'poultry-step1-welcome.png', label: '☸️ Step 1 — Every flow is a chakra', caption: 'The welcome page: getting access is four steps around one wheel, and each tool shows its own steps, in Bengali, Hindi or English.' },
      { img: 'poultry-step2-admin.png', label: '🔑 Step 2 — I approve, the farm gets a key', caption: 'A farm registers. On the owner page, I approve it and get a signed tenant key, a username and a one-click sign-in link to send on WhatsApp.' },
      { img: 'poultry-step3-count.png', label: '📷 Step 3 — Signed in, ready to count', caption: 'The farm is signed in under its own name. The chakra shows step 1 of the count: take a photo or a video of the shed.' },
      { img: 'poultry-step4-counted.png', label: '🐔 Step 4 — Every bird boxed', caption: 'YOLO11 on the CPU finds each bird, marks it clear or uncertain, gives a likely range, and the farmer confirms the number that is kept.' },
      { img: 'poultry-step5-feed.png', label: '🌾 Step 5 — Feed from a published table', caption: 'The exact ration for the birds\' age, with protein, energy and kilograms for today, each traced to NRC and BIS standards.' },
    ],
    '08': [
      { img: 'aaina-step1-home.png', label: '🪞 Step 1 — Eight steps, one chakra', caption: 'The landing page: the consultation is eight steps around one wheel, and each step fills in as you go.' },
      { img: 'aaina-step2-photo.png', label: '📏 Step 2 — Measured on your phone', caption: 'One selfie. MediaPipe finds 478 face points on the device and measures face shape, hair color and length; the photo is never stored.' },
      { img: 'aaina-step3-agents.png', label: '⚙️ Step 3 — Seven agents at work', caption: 'Spin the chakra: the profile, haircut, hair-care and face-care agents run as a DAG, each one lighting up as it finishes.' },
      { img: 'aaina-step4-looks.png', label: '✂️ Step 4 — Three cuts that suit you', caption: 'Your real photo next to the three best cuts, each drawn in your face shape, skin tone, hair color and beard, with why it suits you.' },
      { img: 'aaina-step5-routines.png', label: '🗓️ Step 5 — Routines and a calendar', caption: 'Hair and face routines and a care calendar, written by DeepSeek and checked against a schema before they reach you.' },
    ],
    '01': [
      {
        img: 'aura-step1-login.png',
        label: '🔐 Step 1 — Login Page',
        caption: 'The Aura with Rav sign-in page. It has secure JWT login, with tabs to sign in, create an account or use a one-time code (OTP).',
        guide: 'guide-chandan.svg',
        speech: 'Welcome! 👋 This is the AURA platform I built. Let me show you the whole journey!',
      },
      {
        img: 'aura-step2-credentials.png',
        label: '✏️ Step 2 — Enter Credentials',
        caption: 'The admin email (admin@aura.local) and password are filled in. One click on Sign In starts the session.',
        guide: 'guide-chandan.svg',
        speech: 'See? I\'m typing in the credentials right now. Email + Password → Sign In! Easy! 😄',
      },
      {
        img: 'aura-step3-form-empty.png',
        label: '📋 Step 3 — Birth Profile Form',
        caption: 'After sign-in, the AI form opens. You enter your name, date of birth, place of birth and a question. Five reading modules use these details.',
        guide: 'guide-chandan-thinking.svg',
        speech: `Hmm... now let me fill in my birth details. This powers ALL ${FACTS.agents.inGraph} agents! 🔮`,
      },
      {
        img: 'aura-step4-form-filled.png',
        label: '✅ Step 4 — Form Filled',
        caption: 'A sample profile: Chandan Kumar, 15/08/1990, Patna, Bihar, India. The question is "Will my career in AI engineering grow in 2026?" and the "Laser Sharp" report style is chosen.',
        guide: 'guide-chandan-happy.svg',
        speech: 'Done! All fields filled. Numerology selected. Laser Sharp mode. Let\'s GO! 🚀',
      },
      {
        img: 'aura-step5-reading-started.png',
        label: '🤖 Step 5 — AI Review (Findings)',
        caption: 'The agents finish their work. The admin review panel lists what the AI found, tagged HIGH or MEDIUM priority. For example, numerology sees "a growth-oriented and positive period".',
        guide: 'guide-chandan-wow.svg',
        speech: 'WOW! The AI agents found insights! Life Path 33, Destiny 33 — this is REAL AI! 🤩',
      },
      {
        img: 'aura-step7-review.png',
        label: '📊 Step 6 — Review & Approve',
        caption: 'The admin review screen has Approve All and Generate Report buttons. Tabs for the agent log, raw JSON, astrology and translations show exactly what happened.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'Now reviewing agent findings before generating the PDF report. Quality gate! 🎯',
      },
      {
        img: 'aura-step8-pipeline.png',
        label: '🔬 Step 7 — Agent Pipeline Graph',
        caption: 'The live agent graph has 16 steps, including the user profile, the questions, the prompt style and the tenant persona. 3 of 7 optional features are on.',
        guide: 'guide-chandan-wow.svg',
        speech: 'This is my LangGraph pipeline! Every node is an AI agent working together! 🧠⚡',
      },
    ],
    '02': [
      {
        img: 'bench-step1-login.png',
        label: '🔐 Step 1 — Enterprise Login',
        caption: 'Bench Resource Optimizer, an AI platform for HR teams. JWT sign-in has two roles, USER and ADMIN, and attack checks run from the very first request.',
        guide: 'guide-chandan.svg',
        speech: 'Welcome to Bench! This is the enterprise HR AI platform I built. Let me show you the whole story! ⚡',
      },
      {
        img: 'bench-step2-credentials.png',
        label: '✏️ Step 2 — Admin Signs In',
        caption: 'The admin signs in with the user ID "admin" and a password. The sign-in token lasts 24 hours. No passwords are written into the code; they all come from settings.',
        guide: 'guide-chandan.svg',
        speech: 'See the "ADMIN" badge? Role-based access control kicks in immediately after login! 🛡️',
      },
      {
        img: 'bench-step3-upload.png',
        label: '📄 Step 3 — Upload Employee CV',
        caption: 'Step 1 of 3: drag and drop a PDF resume. The AI pulls out skills, years of experience and seniority, all on the server. The file itself is deleted right away, and the G2 attack check is on.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'Drop a CV here... AI will parse it with injection-hardened prompts. No raw data leaves the server! 🔒',
      },
      {
        img: 'bench-step4-mapping.png',
        label: '🎯 Step 4 — Role Mapping (Hybrid RAG)',
        caption: 'Step 2: choose an open role. The AI compares the employee\'s skills with what the role needs, using a full hybrid search: FAISS, BM25, HyDE, CRAG and a reranker.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'First upload CV (step 1), then AI maps skills to open roles using 5-layer hybrid RAG! No shortcuts! 🧠',
      },
      {
        img: 'bench-step7-graph.png',
        label: '🤖 Step 5 — Agent Pipeline Graph',
        caption: 'Four layers of security sit at the top: an attack guard, a hardened prompt, a leak check on the output and an audit log. The graph shows the flow: employee CV → role needs → security check → CV reader agent.',
        guide: 'guide-chandan-wow.svg',
        speech: 'WOW! Look at this — Security Gate Node 0 runs BEFORE any LLM sees data. L1+L2+L3+L4 all firing! 🔥',
      },
      {
        img: 'bench-step6-memory.png',
        label: '🧠 Step 6 — Episodic Memory',
        caption: 'Module 4 shows the agent\'s memory: recent events, long-term memory and added context. Memory is saved in SQLite, so it survives restarts, and the agent remembers which roles you looked at last time.',
        guide: 'guide-chandan-happy.svg',
        speech: 'The agent REMEMBERS you! Past sessions, explored roles, readiness score — all injected into LLM context! 🎉',
      },
      {
        img: 'bench-step8-admin.png',
        label: '🔒 Step 7 — HR Admin Knowledge Base',
        caption: 'Private company training documents are split into pieces and indexed on the company\'s own servers with Hugging Face models. The LLM only sees skill names and short text pieces, never full CVs or personal data.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'Only HR admins see this. Internal docs embedded locally — ZERO data sent to external APIs! 🏢',
      },
      {
        img: 'bench-step9-metrics.png',
        label: '📊 Step 8 — Production Metrics',
        caption: 'Live production numbers: how long requests take, how often the cache helps (exact matches in under 1 ms, plus similar-meaning matches), how often each guardrail fires, the circuit breaker state, and how fast the first word streams back.',
        guide: 'guide-chandan-wow.svg',
        speech: `${FACTS.tests.bench} tests, seconds not minutes, zero shortcuts — and now you can see it all live in production metrics! 🚀`,
      },
    ],
    '03': [
      {
        img: 'agentic-step1-workflow.png',
        label: '🎨 Step 1 — Workflow Builder Canvas',
        caption: 'A drag-and-drop LangGraph canvas with the agents ready, including the Audience, Ad Copy, Budget Optimizer and Campaign agents. Auto-learning is on.',
        guide: 'guide-chandan.svg',
        speech: 'Welcome to Agentic Growth OS! This drag-and-drop canvas lets you build autonomous marketing workflows! 🚀',
      },
      {
        img: 'agentic-step2-demo-loaded.png',
        label: '⚡ Step 2 — Demo Campaign Loaded',
        caption: 'One click loads a sample real estate campaign, "Premium Residences Launch", for the Skyline Heights brand, with a ₹50,000 budget on Google Ads. Every agent shows ✓ Completed.',
        guide: 'guide-chandan-happy.svg',
        speech: 'Quick Load Demo Campaign — BOOM! Real campaign data filled automatically. All 5 agents ready to fire! 🎯',
      },
      {
        img: 'agentic-step3-executing.png',
        label: '🤖 Step 3 — Agents Executing',
        caption: 'LangGraph runs the agents one after another: Audience → Ad Copy → Budget Optimizer → Campaign. Each one does its job and shows ✓ Completed.',
        guide: 'guide-chandan-wow.svg',
        speech: 'WOW! Watch the agents fire one by one — each node completes before passing to the next! Pure LangGraph! ⚡',
      },
      {
        img: 'agentic-step4-dashboard.png',
        label: '📊 Step 4 — Campaign Dashboard',
        caption: 'The campaign dashboard shows live numbers from the last run, on simulated Google Ads and Meta Ads. The LangGraph engine is running, with 5 agents ready and auto-learning on.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'The dashboard shows ROI from every run. Run it again — the learning engine kicks in! 🧠',
      },
      {
        img: 'agentic-step5-learning.png',
        label: '🧠 Step 5 — Auto-Learning Engine',
        caption: 'How auto-learning works: collect → compare → analyze → improve. Each run saves the campaign details and the agents\' decisions. The system finds similar past campaigns, and a rule engine applies improvements on its own.',
        guide: 'guide-chandan-wow.svg',
        speech: 'This is the magic! The system LEARNS from every campaign run and improves the next one automatically! 🤩',
      },
      {
        img: 'agentic-step6-config.png',
        label: '⚙️ Step 6 — Agent Config + LangGraph Flow',
        caption: 'The campaign settings sit next to the live agent graph: name, type, brand, budget, audience and platform. You can turn auto-learning on or off, then run the workflow to start all the agents.',
        guide: 'guide-chandan-happy.svg',
        speech: 'Configure any campaign here, hit Execute — and watch all 5 AI agents do the work for you! 40–80% ROI lift! 🎊',
      },
    ],
    '04': [
      {
        img: 'acf-step1-thumbnail.png',
        label: '🎨 Step 1 — AI-Designed Thumbnail',
        caption: 'The thumbnail agent picks the headline, a small badge and the colors from the script and the creator\'s notes. Then it adds the creator\'s photo with Pillow. The result is a click-worthy YouTube thumbnail, made in seconds.',
        guide: 'guide-chandan.svg',
        speech: 'Welcome to my AI Content Factory! 🎬 Topic in → finished YouTube video out. Look at this AI-designed thumbnail!',
      },
      {
        img: 'acf-step2-comparison.png',
        label: '📊 Step 2 — Content-Adaptive Diagram Slides',
        caption: 'Every slide gets its own diagram, designed by the LLM from that slide\'s words. Here, the chunking section became a "Fixed Size vs Semantic" comparison. There is no fixed template.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'See this? The LLM read my script about chunking and drew a Bad-vs-Good comparison. Every slide, a unique diagram! 🧠',
      },
      {
        img: 'acf-step3-flow.png',
        label: '🔀 Step 3 — A Different Diagram Every Slide',
        caption: 'The retrieval section became a flow chart: Vector Search → Keyword Search → Rerank. Slides change exactly in time with the narration, which Kokoro reads. Kokoro is a free voice model that runs on the computer. Cost per video: only DeepSeek tokens.',
        guide: 'guide-chandan-wow.svg',
        speech: 'Same video, different slide — now it\'s a flow chart! And the voice is a FREE neural TTS running on-device. ₹0! 🤩',
      },
      {
        img: 'acf-step4-avatar.png',
        label: '🧑‍💼 Step 4 — Optional Talking Avatar',
        caption: 'Creator profiles let you choose who appears. With one photo, HeyGen\'s talking-photo mode shows the creator speaking the narration. Each profile has its own voice, avatar and photo, so adding a new person means adding a row, not changing code.',
        guide: 'guide-chandan-happy.svg',
        speech: 'And this is ME presenting — generated from one photo + my cloned voice. Avatar mode is one dropdown away! 🚀',
      },
    ],
    '05': [
      {
        img: 'runbook-step1-dashboard.png',
        label: '📋 Step 1 — Command Center',
        caption: 'The RunbookAI dashboard: 22 runbooks in 1 category (Kubernetes), with 3 severity levels (P1 to P3). It uses no RAG and no vectors, only SQL and a graph of which step depends on which.',
        guide: 'guide-chandan.svg',
        speech: 'Welcome to RunbookAI — enterprise incident response. No vectors, no RAG. Just SQL + graphs! 📋',
      },
      {
        img: 'runbook-step2-list.png',
        label: '📚 Step 2 — Runbooks Library',
        caption: 'The 22 runbooks are labeled by source: [Official] Kubernetes docs collected from GitHub, next to the company\'s own runbooks. Each one shows its source, category, severity (P1, P2 or P3), number of steps, time needed and tags.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'See the "Official" badges? Those are real Kubernetes docs scraped from GitHub — live knowledge! 🔍',
      },
      {
        img: 'runbook-step3-detail.png',
        label: '🔧 Step 3 — Runbook Steps Detail',
        caption: 'Numbered steps with the exact commands, the expected output, and notes like "Depends on: step N". This example clears a full etcd database: compact → defragment → turn off the NOSPACE alarm.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'Every step has a dependency chain! Step 4 depends on steps 1,2 — this is a GRAPH, not a flat list! 🔗',
      },
      {
        img: 'runbook-step4-ingest.png',
        label: '📥 Step 4 — Ingest New Runbook',
        caption: 'Upload a PDF runbook. The system pulls out the steps, commands, severity and dependencies, and saves them straight into SQLite with links between the steps. No vectors are used.',
        guide: 'guide-chandan-happy.svg',
        speech: 'Drop any incident PDF here and the AI extracts structured steps automatically. Zero vectors needed! 😄',
      },
      {
        img: 'runbook-step5-query-empty.png',
        label: '🔍 Step 5 — Query Interface',
        caption: 'Describe any incident in plain English. SQL and the step graph find the right runbook, with no RAG. Examples include CrashLoopBackOff, PostgreSQL connection problems, an unstable network and a stuck CI/CD pipeline.',
        guide: 'guide-chandan.svg',
        speech: 'Plain English → instant runbook. No cosine similarity, no embeddings. SQL + graph! Type your incident... ⌨️',
      },
      {
        img: 'runbook-step6-query-typed.png',
        label: '⌨️ Step 6 — Incident Described',
        caption: '"Kubernetes pods keep crashing after a deployment. We need to roll back now." This is a real-world P1 incident. The AI matches it to runbooks and checks the sources for conflicts.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'A real P1 incident! Pods crashlooping post-deploy. Let\'s see what runbook the AI finds for us... 🚨',
      },
      {
        img: 'runbook-step7-results.png',
        label: '✅ Step 7 — Results + Conflict Flag',
        caption: 'A match: the [Official] HorizontalPodAutoscaler walkthrough. It is P2, a HIGH match, about 20 minutes and 8 steps, with ⚠️ 2 conflicts found. Tabs show a summary, the steps, the step graph and all sources.',
        guide: 'guide-chandan-wow.svg',
        speech: 'It found a match AND flagged 2 conflicts between internal and official docs! That\'s enterprise-grade! 🤩',
      },
      {
        img: 'runbook-step8-multi.png',
        label: '🔀 Step 8 — Multi-Runbook Reasoning',
        caption: 'The multi-runbook page merges runbooks, finds conflicts between sources and handles incidents that need more than one runbook. It works across all 22 runbooks at once.',
        guide: 'guide-chandan-happy.svg',
        speech: 'One incident, multiple runbooks merged — conflict detection across ALL 22 sources at once! This is the magic! 🎊',
      },
    ],
    '06': [
      {
        img: 'ua-step1-landing.png',
        label: '🚀 Step 1 — Landing: What It Is',
        caption: 'The Universal Agent home page: "One agent. Any domain. Any application. Configure once, plug in anywhere." It shows how to add the agent to FastAPI (3 lines of code) or to a web page (1 script tag), with live stats: 4 LLM providers, 3 lines to integrate and 20 tests passing.',
        guide: 'guide-chandan.svg',
        speech: 'Welcome to Universal Agent! I built this so ANY app — portfolio, SaaS, enterprise — can have AI in 3 lines of code! 🚀',
      },
      {
        img: 'ua-step2-widget-open.png',
        label: '💬 Step 2 — Widget Opens',
        caption: 'The chat widget opens from the bottom-right corner. The header shows the agent\'s name, "Aarav", from config.yaml. One <script> tag adds the widget; no frontend framework is needed.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'See this chat bubble? It appeared from just ONE script tag. No React, no Angular needed — just HTML! 🎯',
      },
      {
        img: 'ua-step3-first-response.png',
        label: '🤖 Step 3 — First AI Response',
        caption: `The agent knows all 4 platforms well: AstroIntel (${FACTS.agents.inGraph} agents, G1–G5 guardrails), Bench (hybrid RAG, ${FACTS.tests.bench} tests), RunbookAI (SQL, no RAG) and Agentic Growth OS (auto-learning). One configured agent covers them all.`,
        guide: 'guide-chandan-wow.svg',
        speech: 'WOW — the agent knows ALL 4 of my platforms! AstroIntel, Bench, RunbookAI, Agentic — one brain, four domains! 🤩',
      },
      {
        img: 'ua-step4-integration-response.png',
        label: '⚡ Step 4 — FastAPI Integration',
        caption: 'The agent explains, live, how to add it to a FastAPI app. The answer comes from the LLM, guided by the persona and the facts in the YAML file. No answers are written into the code.',
        guide: 'guide-chandan-happy.svg',
        speech: 'The agent explains its own integration! It knows the exact 3-line FastAPI code because I put it in the config! 😄',
      },
      {
        img: 'ua-step5-llm-providers.png',
        label: '🔌 Step 5 — Multi-LLM Support',
        caption: 'The agent explains which LLMs it supports: Claude, GPT-4, Gemini, DeepSeek and Ollama. To switch, change one line in config.yaml, for example provider: "claude" → provider: "openai". No code changes are needed.',
        guide: 'guide-chandan-thinking.svg',
        speech: 'Claude, GPT-4, Gemini, Ollama — switch providers by changing ONE line in YAML. No code, no redeploy! 🔄',
      },
      {
        img: 'ua-step6-swagger.png',
        label: '📚 Step 6 — REST API (Swagger)',
        caption: 'The full REST API is documented at /docs: POST /agent/chat sends a message and gets a reply, DELETE /agent/clear resets the chat, and GET /agent/health reports the status, model, tools and RAG state. Any frontend can call these directly.',
        guide: 'guide-chandan-wow.svg',
        speech: 'Full Swagger docs! /agent/chat, /agent/clear, /agent/health — any frontend can call this REST API directly! 🔥',
      },
    ],
  };

  openDemo(project: { num: string; title: string; accent: string }) {
    this.demoProject.set({ ...project, slides: this.demoData[project.num] || [] });
    this.demoSlide.set(0);
    this.demoOpen.set(true);
    document.body.style.overflow = 'hidden';
  }

  closeDemo() {
    this.demoOpen.set(false);
    this.demoProject.set(null);
    document.body.style.overflow = '';
  }

  demoNext() {
    const proj = this.demoProject();
    if (!proj) return;
    this.demoSlide.set((this.demoSlide() + 1) % proj.slides.length);
  }

  demoPrev() {
    const proj = this.demoProject();
    if (!proj) return;
    this.demoSlide.set((this.demoSlide() - 1 + proj.slides.length) % proj.slides.length);
  }

  // ── COMMUNITY RECOGNITION: full-size screenshot ─────────────────
  shotOpen = signal(false);
  // the screenshot shown: the contributor wall of the announcement, or the recommendation
  shotKind = signal<'wall' | 'recommendation'>('wall');

  /** Slide captions stay short on screen: the first sentence, capped at 18 words. */
  brief(text: string): string {
    const first = text.split(/(?<=[.!?])\s/)[0];
    const words = first.split(/\s+/);
    return words.length > 18 ? words.slice(0, 18).join(' ') + '…' : first;
  }

  openShot(kind: 'wall' | 'recommendation' = 'wall') {
    this.shotKind.set(kind);
    this.shotOpen.set(true);
    document.body.style.overflow = 'hidden';
  }

  closeShot() {
    this.shotOpen.set(false);
    document.body.style.overflow = '';
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(e: KeyboardEvent) {
    if (this.shotOpen() && e.key === 'Escape') { this.closeShot(); return; }
    if (!this.demoOpen()) return;
    if (e.key === 'Escape')     { this.closeDemo(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); this.demoNext(); }
    if (e.key === 'ArrowLeft')  { e.preventDefault(); this.demoPrev(); }
  }

  // ── SKILL BARS VISIBILITY (scroll-triggered) ─────────────────────
  skillsVisible = signal(false);

  // ── ANIMATED STAT COUNTERS ───────────────────────────────────────
  statOss    = signal(0);
  statTests  = signal(0);
  statAgents = signal(0);
  statProjects = signal(0);
  statYears  = signal(0);
  private statsAnimated = false;

  private readonly chatSvc = inject(ChatService);

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private sanitizer: DomSanitizer
  ) {
    // The live GitHub count searches exactly the libraries listed in openSource.
    this.live.setRepos(this.openSource.map(o => o.repo));
  }

  private initNeuralCanvas() {
    if (!isPlatformBrowser(this.platformId)) return;
    const canvas = document.getElementById('neural-canvas') as HTMLCanvasElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);

    // ── tuning ──────────────────────────────────────────────────────────────
    const baseCount       = 96;   // neurons (scaled by viewport area)
    const CLUSTER_COUNT   = 6;    // cortical-region clusters
    const AXON_PER_NODE   = 3;    // sparse: each neuron connects to at most N
    const MAX_AXON_LEN    = 300;  // long-range fibres
    const DRIFT_SPEED     = 0.10; // slow ambient drift
    const SIGNAL_SPEED    = 0.014;// fraction of edge per frame
    const SIGNAL_INTERVAL = 42;   // frames between spontaneous firings
    const MOUSE_RADIUS    = 190;  // cursor influence radius
    const PARALLAX        = 14;    // px of depth parallax from cursor
    // ────────────────────────────────────────────────────────────────────────

    const rgb = (hex: string) => ({
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16),
    });

    interface Cluster { cx: number; cy: number; color: string; }
    // luminous violet→cyan spectrum, tuned for additive glow on dark bg
    const CLUSTER_COLORS = ['#1F7A0B', '#0D8390', '#6366f1', '#2dd4bf', '#a855f7', '#3b82f6'];

    let W = 0, H = 0;
    let clusters: Cluster[] = [];
    const buildClusters = () => {
      clusters = Array.from({ length: CLUSTER_COUNT }, (_, i) => ({
        cx: (0.12 + 0.76 * Math.random()) * W,
        cy: (0.12 + 0.76 * Math.random()) * H,
        color: CLUSTER_COLORS[i % CLUSTER_COLORS.length],
      }));
    };

    interface Neuron {
      x: number; y: number; hx: number; hy: number; // home + live pos
      vx: number; vy: number; r: number; z: number;  // z = depth 0..1
      clusterId: number; glow: number; glowDir: number;
      fire: number; // 0..1 activation flash when a signal arrives
    }
    let neurons: Neuron[] = [];

    interface Axon { from: number; to: number; heat: number; } // heat = recent-signal glow
    let axons: Axon[] = [];

    interface Signal { axonIdx: number; t: number; }
    let signals: Signal[] = [];
    let frameCount = 0;

    // pointer state (smoothed)
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, active: false };

    let NODE_COUNT = baseCount;

    const resize = () => {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * DPR; canvas.height = H * DPR;
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      // scale node count to viewport area so it never looks sparse/crowded
      NODE_COUNT = Math.round(baseCount * Math.min(1.4, Math.max(0.55, (W * H) / (1440 * 900))));
      buildClusters();
      init();
    };

    const init = () => {
      neurons = Array.from({ length: NODE_COUNT }, (_, i) => {
        const cid = i % CLUSTER_COUNT;
        const cl = clusters[cid];
        const spread = 70 + Math.random() * 150;
        const angle = Math.random() * Math.PI * 2;
        const x = cl.cx + Math.cos(angle) * spread * Math.random();
        const y = cl.cy + Math.sin(angle) * spread * Math.random();
        const z = Math.random(); // depth: near nodes bigger/brighter/parallax more
        return {
          x, y, hx: x, hy: y,
          vx: (Math.random() - 0.5) * DRIFT_SPEED,
          vy: (Math.random() - 0.5) * DRIFT_SPEED,
          r: (1 + Math.random() * 2) * (0.6 + z * 0.9),
          z, clusterId: cid,
          glow: Math.random(), glowDir: Math.random() > 0.5 ? 1 : -1,
          fire: 0,
        };
      });

      axons = [];
      for (let i = 0; i < neurons.length; i++) {
        const candidates: { j: number; d: number }[] = [];
        for (let j = 0; j < neurons.length; j++) {
          if (i === j) continue;
          const dx = neurons[i].x - neurons[j].x;
          const dy = neurons[i].y - neurons[j].y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < MAX_AXON_LEN) candidates.push({ j, d });
        }
        candidates.sort((a, b) => a.d - b.d);
        const same = candidates.filter(c => neurons[c.j].clusterId === neurons[i].clusterId);
        const diff = candidates.filter(c => neurons[c.j].clusterId !== neurons[i].clusterId);
        const chosen = [...same.slice(0, AXON_PER_NODE - 1), ...diff.slice(0, 1)].slice(0, AXON_PER_NODE);
        for (const c of chosen) axons.push({ from: i, to: c.j, heat: 0 });
      }
      signals = [];
    };

    // pre-index outgoing axons per neuron for fast cascades
    const outgoingOf = (nodeIdx: number) => {
      const out: number[] = [];
      for (let i = 0; i < axons.length; i++) if (axons[i].from === nodeIdx) out.push(i);
      return out;
    };

    const onMove = (e: MouseEvent) => { mouse.tx = e.clientX; mouse.ty = e.clientY; mouse.active = true; };
    const onLeave = () => { mouse.active = false; };
    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseout', onLeave, { passive: true });
    resize();

    const spawnSignal = (axonIdx: number) => { if (axons[axonIdx]) { signals.push({ axonIdx, t: 0 }); axons[axonIdx].heat = 1; } };

    const draw = () => {
      frameCount++;

      // trail/afterglow: fade previous frame instead of hard clear (bloom look)
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(8, 9, 20, 0.22)';
      ctx.fillRect(0, 0, W, H);

      // smooth pointer
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;
      const pxOff = mouse.active ? (mouse.x / W - 0.5) * PARALLAX : 0;
      const pyOff = mouse.active ? (mouse.y / H - 0.5) * PARALLAX : 0;

      // physics
      for (const n of neurons) {
        n.hx += n.vx; n.hy += n.vy;
        if (n.hx < 20) n.vx += 0.02; if (n.hx > W - 20) n.vx -= 0.02;
        if (n.hy < 20) n.vy += 0.02; if (n.hy > H - 20) n.vy -= 0.02;
        // gentle damping so drift stays calm
        n.vx *= 0.996; n.vy *= 0.996;

        // depth parallax
        let x = n.hx + pxOff * (0.3 + n.z);
        let y = n.hy + pyOff * (0.3 + n.z);

        // cursor repulsion (nodes lean away, like a field)
        if (mouse.active) {
          const dx = x - mouse.x, dy = y - mouse.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < MOUSE_RADIUS * MOUSE_RADIUS) {
            const d = Math.sqrt(d2) || 1;
            const force = (1 - d / MOUSE_RADIUS) * 14;
            x += (dx / d) * force; y += (dy / d) * force;
          }
        }
        n.x = x; n.y = y;

        n.glow += n.glowDir * 0.005;
        if (n.glow > 1) { n.glow = 1; n.glowDir = -1; }
        if (n.glow < 0) { n.glow = 0; n.glowDir = 1; }
        if (n.fire > 0) n.fire -= 0.03;
      }

      // spontaneous firing (+ a burst near the cursor for responsiveness)
      if (!prefersReduced && frameCount % SIGNAL_INTERVAL === 0 && axons.length) {
        spawnSignal(Math.floor(Math.random() * axons.length));
      }
      if (mouse.active && !prefersReduced && frameCount % 10 === 0) {
        // find nearest neuron to cursor and fire one of its axons
        let best = -1, bd = 1e9;
        for (let i = 0; i < neurons.length; i++) {
          const dx = neurons[i].x - mouse.x, dy = neurons[i].y - mouse.y;
          const d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = i; }
        }
        if (best >= 0 && bd < MOUSE_RADIUS * MOUSE_RADIUS) {
          const out = outgoingOf(best);
          if (out.length) spawnSignal(out[Math.floor(Math.random() * out.length)]);
        }
      }

      // advance signals + cascade
      const done: number[] = [];
      for (let s = 0; s < signals.length; s++) {
        signals[s].t += SIGNAL_SPEED;
        const ax = axons[signals[s].axonIdx];
        if (ax) ax.heat = Math.max(ax.heat, 1 - Math.abs(signals[s].t - 0.5));
        if (signals[s].t >= 1) {
          done.push(s);
          if (ax) {
            neurons[ax.to].fire = 1; // flash the arrival neuron
            const out = outgoingOf(ax.to);
            if (out.length && Math.random() > 0.32) {
              spawnSignal(out[Math.floor(Math.random() * out.length)]);
            }
          }
        }
      }
      for (let i = done.length - 1; i >= 0; i--) signals.splice(done[i], 1);
      if (signals.length > 80) signals.splice(0, signals.length - 80);

      // ADDITIVE pass — everything glowing blends luminously
      ctx.globalCompositeOperation = 'lighter';

      // axons (base dim + heat brighten as signals pass)
      for (const ax of axons) {
        const a = neurons[ax.from], b = neurons[ax.to];
        const cl = clusters[a.clusterId];
        const { r, g, b: bl } = rgb(cl.color);
        const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.14;
        const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.14;
        const base = 0.05 + 0.14 * ((a.z + b.z) / 2);
        const alpha = base + ax.heat * 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, b.x, b.y);
        ctx.strokeStyle = `rgba(${r},${g},${bl},${alpha})`;
        ctx.lineWidth = 0.5 + ax.heat * 1.4;
        ctx.stroke();
        ax.heat *= 0.92; // cool down
      }

      // travelling signals — comet head + soft glow
      for (const sig of signals) {
        const ax = axons[sig.axonIdx]; if (!ax) continue;
        const a = neurons[ax.from], b = neurons[ax.to];
        const t = sig.t;
        const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.14;
        const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.14;
        const px = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mx + t * t * b.x;
        const py = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * my + t * t * b.y;
        const { r, g, b: bl } = rgb(clusters[a.clusterId].color);
        const sg = ctx.createRadialGradient(px, py, 0, px, py, 9);
        sg.addColorStop(0, `rgba(${r},${g},${bl},0.95)`);
        sg.addColorStop(0.35, `rgba(${r},${g},${bl},0.35)`);
        sg.addColorStop(1, `rgba(${r},${g},${bl},0)`);
        ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fillStyle = sg; ctx.fill();
        ctx.beginPath(); ctx.arc(px, py, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.98)'; ctx.fill();
      }

      // soma — halo scales with depth, glow-breathe, and fire flash
      for (const n of neurons) {
        const { r, g, b: bl } = rgb(clusters[n.clusterId].color);
        const fire = n.fire > 0 ? n.fire : 0;
        const haloR = n.r * (3.4 + fire * 3);
        const gAlpha = 0.10 + n.glow * 0.20 + fire * 0.5;
        const sg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, haloR);
        sg.addColorStop(0, `rgba(${r},${g},${bl},${gAlpha})`);
        sg.addColorStop(1, `rgba(${r},${g},${bl},0)`);
        ctx.beginPath(); ctx.arc(n.x, n.y, haloR, 0, Math.PI * 2); ctx.fillStyle = sg; ctx.fill();
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${Math.min(255, r + fire * 120)},${Math.min(255, g + fire * 120)},${Math.min(255, bl + fire * 120)},${0.7 + fire * 0.3})`;
        ctx.fill();
      }

      requestAnimationFrame(draw);
    };
    // paint a solid base once so the fade-trail has something to fade from
    ctx.fillStyle = '#080914'; ctx.fillRect(0, 0, W, H);
    draw();
  }

  ngOnInit() {
    if (isPlatformBrowser(this.platformId)) {
      let saved: string | null = null;
      try { saved = localStorage.getItem('ck-theme'); } catch { /* storage blocked */ }
      this.applyTheme(saved === 'light' ? 'light' : 'dark');
      this.tickClock();
      setInterval(() => this.tickClock(), 20000);
    }
  }

  ngAfterViewInit() {
    if (!isPlatformBrowser(this.platformId)) return;
    const observer = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) e.target.classList.add('visible'); });
    }, { threshold: 0.08 });
    this.fadeEls.forEach(el => observer.observe(el.nativeElement));
    this.initHowLive();
    this.initFooterJourney();
    const nnCanvas = document.getElementById('nn-bg') as HTMLCanvasElement | null;
    if (nnCanvas) initNeuralBackdrop(nnCanvas);

    // Section diagrams animate only while their section is on screen.
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const geoIo = new IntersectionObserver(entries => {
        entries.forEach(e => e.target.querySelector('.sec-geo')?.classList.toggle('geo-live', e.isIntersecting));
      }, { threshold: 0.05 });
      document.querySelectorAll('section').forEach(sec => { if (sec.querySelector(':scope > .sec-geo')) geoIo.observe(sec); });
    }
    this.fadeEls.changes.subscribe((list: QueryList<ElementRef>) => {
      list.forEach(el => observer.observe(el.nativeElement));
    });

    // Knowledge graph — only start the animation loop once it is on screen,
    // and stop it again when it scrolls away, so it costs nothing otherwise.
    const kg = document.getElementById('kg-canvas');
    if (kg) {
      let started = false;
      const kgObs = new IntersectionObserver(entries => {
        for (const e of entries) {
          if (e.isIntersecting) {
            if (!started) { started = true; this.initGraph(); }
            else if (!this.gRaf) this.stepGraph();
          } else if (started) {
            this.stopGraph(); this.gRaf = 0;
          }
        }
      }, { threshold: 0.05 });
      kgObs.observe(kg);
    }

    // Animate stat counters when hero scrolls into view
    const heroEl = document.querySelector('.hero-stats');
    if (heroEl) {
      const statsObs = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting && !this.statsAnimated) {
          this.statsAnimated = true;
          this.animateCount(this.statOss,      CLAIMS.mergedPRs, 1200);
          this.animateCount(this.statTests,    FACTS.tests.total, 1400);
          this.animateCount(this.statAgents,    FACTS.agents.production,  900);
          this.animateCount(this.statProjects, this.projects.length, 600);
          this.animateCount(this.statYears,       parseInt(PROFILE.role.yearsExperience, 10),  600);
        }
      }, { threshold: 0.5 });
      statsObs.observe(heroEl);
    }

    this.initFloatingGuide();

    // Trigger skill bars when the orbit section scrolls into view
    const skillsEl = document.querySelector('.skills-orbit-wrap');
    if (skillsEl) {
      const skillsObs = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting) { this.skillsVisible.set(true); skillsObs.disconnect(); }
      }, { threshold: 0.2 });
      skillsObs.observe(skillsEl);
    }
  }

  private animateCount(sig: ReturnType<typeof signal<number>>, target: number, duration: number) {
    const steps = 40;
    const interval = duration / steps;
    let current = 0;
    const step = () => {
      current++;
      sig.set(Math.round((target * current) / steps));
      if (current < steps) setTimeout(step, interval);
    };
    setTimeout(step, interval);
  }

  toggleTheme() {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    this.applyTheme(next);
    try { localStorage.setItem('ck-theme', next); } catch { /* storage blocked */ }
  }

  private applyTheme(t: 'dark' | 'light') {
    this.theme.set(t);
    document.documentElement.setAttribute('data-theme', t);
    document.body.setAttribute('data-theme', t);
    document.body.style.background = t === 'dark' ? '#000000' : '#ffffff';
    document.body.style.color = t === 'dark' ? '#ffffff' : '#000000';
    // Force chat panel to repaint with new CSS vars if open
    if (this.cbOpen()) {
      this.cbOpen.set(false);
      setTimeout(() => this.cbOpen.set(true), 10);
    }
  }

  @HostListener('window:scroll')
  onScroll() {
    const sy = window.scrollY;
    this.scrolled.set(sy > 40);
    // scroll progress bar
    const docH = document.documentElement.scrollHeight - window.innerHeight;
    this.scrollProgress.set(docH > 0 ? Math.round((sy / docH) * 100) : 0);
    // back-to-top threshold
    this.showBackToTop.set(sy > document.documentElement.scrollHeight * 0.35);
    // active nav section
    const sections = ['projects','by-numbers','experience','skills','opensource','story','contact'];
    let current = '';
    for (const id of sections) {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top <= 100) current = id;
    }
    this.activeSection.set(current);
  }

  scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── Footer: live local time, copy-email, and the links (all from profile.json / the page's own sections) ──
  readonly year = new Date().getFullYear();
  // Footer name: the transformation photos show through the letters, one after another.
  readonly journeyPhotos = PROFILE.person.journeyPhotos;
  readonly journeyIdx = signal(0);
  readonly journeyLive = signal(false);     // photos are fetched only once the footer is near the screen
  readonly journeyPlaying = signal(false);  // and they move only while it is on screen
  private journeyTimer?: ReturnType<typeof setInterval>;
  private initFooterJourney() {
    const el = document.querySelector('footer.ft');
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const stop = () => { clearInterval(this.journeyTimer); this.journeyTimer = undefined; this.journeyPlaying.set(false); };
    new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) {
          this.journeyLive.set(true);
          if (still) { this.journeyIdx.set(this.journeyPhotos.length - 1); continue; }
          if (!this.journeyTimer) {
            this.journeyPlaying.set(true);
            this.journeyTimer = setInterval(() => this.journeyIdx.update(i => (i + 1) % this.journeyPhotos.length), 6500);
          }
        } else stop();
      }
    }, { rootMargin: '300px 0px', threshold: 0 }).observe(el);
  }

  readonly istTime = signal('');
  readonly emailCopied = signal(false);
  readonly footerNav = [
    { id: 'projects', label: 'Projects' }, { id: 'by-numbers', label: 'Proof' }, { id: 'experience', label: 'Experience' },
    { id: 'skills', label: 'How I Work' }, { id: 'opensource', label: 'Open Source' }, { id: 'story', label: 'Story' }, { id: 'contact', label: 'Contact' },
  ];
  private tickClock() {
    this.istTime.set(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()));
  }
  async copyEmail() {
    const email = PROFILE.person.email;
    try { await navigator.clipboard.writeText(email); }
    catch { window.location.href = 'mailto:' + email; return; }
    this.emailCopied.set(true);
    setTimeout(() => this.emailCopied.set(false), 1800);
  }

  private startTyping() {
    const lines = this.typingLines;
    const tick = () => {
      const line = lines[this.li];
      if (!this.deleting) {
        this.ci++;
        this.typedText.set(line.slice(0, this.ci));
        if (this.ci === line.length) { this.deleting = true; setTimeout(tick, 2000); return; }
      } else {
        this.ci--;
        this.typedText.set(line.slice(0, this.ci));
        if (this.ci === 0) { this.deleting = false; this.li = (this.li + 1) % lines.length; }
      }
      setTimeout(tick, this.deleting ? 25 : 55);
    };
    tick();
  }

  getSkillIconUrl(icons: string[]): string {
    return `https://skillicons.dev/icons?i=${icons.join(',')}`;
  }

  // ── AARAV CHATBOT ─────────────────────────────────────────────────
  @ViewChild('cbScroll') cbScrollEl!: ElementRef;

  cbOpen    = signal(false);
  cbTyping  = signal(false);
  cbUnread  = signal(0);
  cbDraft   = '';
  cbMessages = signal<{ role: 'bot'|'user'; html: string; safeHtml?: SafeHtml; followups?: string[] }[]>([]);

  // Rate limit — 10 questions per session
  private readonly CB_LIMIT = 10;
  cbQCount  = signal(0);
  cbLimited = signal(false);

  // Session ID for log grouping
  private readonly _cbSession = Math.random().toString(36).slice(2, 10);

  // Track asked topics to detect rephrasing abuse
  private _cbAskedTopics = new Set<string>();

  private _cbGetTopic(q: string): string { return this.chatSvc.getTopic(q); }

  // Log webhook — replace with your Google Apps Script deployment URL
  private readonly _logUrl = 'https://script.google.com/macros/s/AKfycbzXfq_SmxwgQm-6z2TZBCky5UkGGWwERDGCw64uyWkpBIWAjg35Cef4UaeY09iaoYBuwA/exec';

  private _cbLog(question: string, answer: string, limitHit = false) {
    if (!isPlatformBrowser(this.platformId)) return;
    if (!this._logUrl || this._logUrl.includes('PASTE_YOUR')) return;
    const payload = {
      session:   this._cbSession,
      qNum:      this.cbQCount(),
      question:  question.slice(0, 500),
      answer:    answer.replace(/<[^>]+>/g, ' ').slice(0, 300),
      limitHit,
      theme:     this.theme(),
      timestamp: new Date().toISOString(),
      ua:        navigator.userAgent.slice(0, 120),
    };
    const body = JSON.stringify(payload);
    const send = (attempt: number) => {
      fetch(this._logUrl, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, mode: 'no-cors' })
        .catch(() => { if (attempt < 2) setTimeout(() => send(attempt + 1), 1500 * attempt); });
    };
    send(1);
  }

  // Panel resize
  cbPanelW  = signal(380);
  cbPanelH  = signal(560);
  private _cbResizing = false;
  private _cbResizeStartX = 0;
  private _cbResizeStartY = 0;
  private _cbResizeStartW = 380;
  private _cbResizeStartH = 560;

  cbResizeStart(e: MouseEvent) {
    this._cbResizing = true;
    this._cbResizeStartX = e.clientX;
    this._cbResizeStartY = e.clientY;
    this._cbResizeStartW = this.cbPanelW();
    this._cbResizeStartH = this.cbPanelH();
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      if (!this._cbResizing) return;
      const dw = this._cbResizeStartX - ev.clientX;
      const dh = this._cbResizeStartY - ev.clientY;
      this.cbPanelW.set(Math.max(300, Math.min(700, this._cbResizeStartW + dw)));
      this.cbPanelH.set(Math.max(360, Math.min(900, this._cbResizeStartH + dh)));
    };
    const onUp = () => {
      this._cbResizing = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  readonly cbQuickPrompts = [
    '👋 Who is Chandan?',
    '🚀 What projects did he build?',
    '🧠 How does LangGraph work here?',
    '📞 How to contact?',
  ];


  // Intent matching and follow-ups delegated to ChatService
  private _normalize(q: string): string { return this.chatSvc.normalize(q); }
  private _match(q: string): string     { return this.chatSvc.match(q); }
  private _followups(q: string): string[] { return this.chatSvc.followups(q); }


  cbToggle() {
    this.cbOpen.update(v => !v);
    if (this.cbOpen()) {
      this.cbUnread.set(0);
      this._cbResetSession();
    }
  }

  cbNewSession() {
    this._cbResetSession();
    setTimeout(() => this._scrollChat(), 50);
  }

  private _cbResetSession() {
    this.cbQCount.set(0);
    this.cbLimited.set(false);
    this._cbAskedTopics.clear();
    const greet = `Namaste! 👋 I'm <strong style="color:var(--cb-head-color)">Aarav</strong> — Chandan's AI guide.<br><br>` +
      `You have <strong style="color:var(--cb-head-color)">10 free questions</strong> this session. Ask anything about his skills, projects, career, or how to hire him!`;
    // Safe: greet is a hardcoded string — no user input involved
    this.cbMessages.set([{ role: 'bot', html: greet, safeHtml: this.sanitizer.bypassSecurityTrustHtml(greet) }]);
    setTimeout(() => this._scrollChat(), 50);
  }

  cbSend(text: string) {
    const q = (text || '').trim();
    if (!q || this.cbLimited()) return;
    this.cbDraft = '';

    // Topic-aware rate limit — rephrase of same topic doesn't cost extra question
    const topic = this._cbGetTopic(q);
    const isRephrase = this._cbAskedTopics.has(topic);
    if (!isRephrase) this._cbAskedTopics.add(topic);

    // Only count NEW topics against the limit
    const newCount = isRephrase ? this.cbQCount() : this.cbQCount() + 1;
    if (!isRephrase) this.cbQCount.set(newCount);

    if (newCount > this.CB_LIMIT) {
      this.cbLimited.set(true);
      this._cbLog(q, 'RATE_LIMIT_HIT', true);
      const limitHtml = `<div style="text-align:center;padding:0.5rem 0">
<div style="font-size:1.4rem;margin-bottom:0.5rem">🔒</div>
<div style="font-weight:800;color:var(--cb-text);font-size:0.9rem;margin-bottom:0.35rem">Session limit reached</div>
<div style="color:var(--cb-text2);font-size:0.78rem;margin-bottom:0.8rem">You've used all <strong style="color:var(--cb-head-color)">10 free questions</strong> this session.</div>
<div style="color:var(--cb-text2);font-size:0.78rem;margin-bottom:0.9rem">Want to know more? Reach Chandan directly:</div>
<a href="mailto:${PROFILE.person.email}" style="display:inline-block;margin:0.2rem;padding:0.3rem 0.9rem;border-radius:6px;background:var(--cb-btn-bg);color:var(--cb-btn-color);font-size:0.75rem;font-weight:700;text-decoration:none;border:1px solid var(--cb-btn-border)">📧 Email Chandan</a>
<a href="${PROFILE.links.linkedin}" target="_blank" style="display:inline-block;margin:0.2rem;padding:0.3rem 0.9rem;border-radius:6px;background:var(--cb-btn-bg);color:var(--cb-btn-color);font-size:0.75rem;font-weight:700;text-decoration:none;border:1px solid var(--cb-btn-border)">💼 LinkedIn</a>
</div>`;
      // Safe: limitHtml is a hardcoded template — q is only displayed as plain text in user bubble
      this.cbMessages.update(m => [...m, { role: 'user', html: q }, { role: 'bot', html: limitHtml, safeHtml: this.sanitizer.bypassSecurityTrustHtml(limitHtml) }]);
      setTimeout(() => this._scrollChat(), 50);
      return;
    }

    // Add user message
    this.cbMessages.update(m => [...m, { role: 'user', html: q }]);
    this.cbTyping.set(true);
    setTimeout(() => this._scrollChat(), 30);

    // Simulate thinking delay
    const delay = 400 + Math.random() * 500;
    setTimeout(() => {
      const reply = this._match(q);
      const followups = this.cbQCount() < this.CB_LIMIT ? this._followups(this._normalize(q)) : [];
      // Warn on question 8 — 2 left
      const remaining = this.CB_LIMIT - this.cbQCount();
      const warningHtml = remaining === 2
        ? `${reply}<div style="margin-top:0.6rem;padding:0.3rem 0.6rem;border-radius:6px;background:var(--cb-head-bg);border-left:3px solid #C26E00;color:var(--cb-text);font-size:0.72rem;font-style:italic">⚠️ <strong style="color:var(--cb-head-color)">2 questions remaining</strong> in this session</div>`
        : remaining === 1
        ? `${reply}<div style="margin-top:0.6rem;padding:0.3rem 0.6rem;border-radius:6px;background:var(--cb-head-bg);border-left:3px solid #dc2626;color:var(--cb-text);font-size:0.72rem;font-style:italic">🔴 <strong style="color:var(--cb-head-color)">Last question</strong> in this session — make it count!</div>`
        : reply;
      const finalHtml = warningHtml;
      this.cbTyping.set(false);
      // Safe: finalHtml comes from ChatService hardcoded responses, never from raw user input
      this.cbMessages.update(m => [...m, { role: 'bot', html: finalHtml, safeHtml: this.sanitizer.bypassSecurityTrustHtml(finalHtml), followups }]);
      this._cbLog(q, reply);
      if (!this.cbOpen()) this.cbUnread.update(n => n + 1);
      setTimeout(() => this._scrollChat(), 50);
    }, delay);
  }

  private _scrollChat() {
    if (this.cbScrollEl?.nativeElement) {
      const el = this.cbScrollEl.nativeElement;
      el.scrollTop = el.scrollHeight;
    }
  }

  // ── Interactive knowledge graph — a C60 buckminsterfullerene ───────────────
  //  The real nodes (see buildGraph) are carried on the vertices of a truncated icosahedron:
  //  60 vertices, 90 edges, 12 pentagons and 20 hexagons — the actual buckyball.
  //  It rotates in 3D; drag to spin it, hover a carried vertex to trace what it
  //  touches, click a green one to open the merged PR.
  //
  //  Geometry: a truncated icosahedron is the icosahedron with each vertex cut
  //  off. Its 60 vertices are the even permutations of
  //      (0, ±1, ±3φ) · (±1, ±(2+φ), ±2φ) · (±2, ±(1+2φ), ±φ)
  //  with φ the golden ratio. Two vertices share an edge iff they sit at the
  //  minimum separation (2), which is what gives the hexagon/pentagon mesh.

  private gBodies: GraphBody[] = [];
  private gCtx: CanvasRenderingContext2D | null = null;
  private gCanvas: HTMLCanvasElement | null = null;
  private gRaf = 0;
  private gDrag: GraphBody | null = null;
  private gPointer = { x: -9999, y: -9999, down: false };
  private gHoverId: string | null = null;
  private gNeighbours = new Map<string, Set<string>>();

  // buckyball state
  private bVerts: { x: number; y: number; z: number }[] = [];   // unit-sphere vertices
  private bBonds: [number, number][] = [];                      // the 90 C–C bonds
  private bProj: { x: number; y: number; z: number; s: number }[] = [];
  private bCarrier: number[] = [];        // which vertex carries graphNodes[i]
  private bRotX = -0.35;                  // current orientation
  private bRotY = 0.6;
  private bSpinX = 0;                     // idle spin
  private bSpinY = 0.0022;
  private bDragging = false;
  private bLast = { x: 0, y: 0 };
  private bRadius = 200;

  private readonly G_COLORS: Record<GraphNode['kind'], string> = {
    system: '#00ABAB',  // teal       — things I built
    tech:   '#62B5E5',  // light blue — technologies
    oss:    '#6EC63A',  // green      — merged open source
    work:   '#FFB81C',  // gold       — experience
    practice: '#C4D600', // lime      — how I work
  };

  //  The cage carries seven colours, one per family: the four node kinds above,
  //  with the open-source vertices split by the library they landed in so a
  //  glance shows the spread rather than one wall of green.
  private readonly OSS_COLORS: Record<string, string> = {
    pypdf:    '#6EC63A',  // Deloitte green
    joblib:   '#fb7185',  // rose
    'sentence-transformers': '#f472b6', // pink
    nltk:     '#E3E48D',  // pale lime
    authlib:  '#A0DCFF',  // sky
    fonttools: '#7C9CFF', // periwinkle
    fpdf2:    '#F87171',  // coral, from its logo
    Pillow:   '#FB923C',  // orange, from its logo
    'pydantic-extra-types': '#E92063', // magenta, from its logo
    txtai:    '#34D399',  // green, from its logo
    kornia:   '#3B82F6',  // blue, from its logo
    tox:      '#C9C96A',  // olive gold, from its globe
    trafilatura: '#FACC15', // amber
    mistune:  '#E879F9',  // fuchsia, apart from sentence-transformers pink
    'docling-core': '#818CF8', // indigo
    doctr:    '#22D3EE',  // cyan
    'python-email-validator': '#2DD4BF', // teal
    pikepdf:  '#84CC16',  // pike green
    ezdxf:    '#38BDF8',  // sky blue, from its logo
    pdfannots: '#A78BFA', // violet
    svglib:   '#E0A96D',  // tan
    'python-markdown2': '#CBD5E1', // silver, like the Markdown mark
    marko:    '#67E8F9',  // light cyan
    PyMuPDF:  '#F59E0B',  // amber, from its logo
  };

  /** Colour for a node: open-source vertices are keyed by library. */
  // Deeper versions of the same hues, readable on the light theme's white stage.
  private readonly G_COLORS_LIGHT: Record<GraphNode['kind'], string> = {
    system: '#0D8390', tech: '#007CB0', oss: '#1F7A0B', work: '#C26E00', practice: '#6B7A00',
  };
  private readonly OSS_COLORS_LIGHT: Record<string, string> = {
    pypdf: '#1F7A0B', joblib: '#E11D48', 'sentence-transformers': '#DB2777', nltk: '#A16207', authlib: '#0369A1', fonttools: '#3B5BDB', fpdf2: '#DC2626', Pillow: '#C2410C', 'pydantic-extra-types': '#BE185D', txtai: '#059669', kornia: '#2563EB', tox: '#8A8A2E', trafilatura: '#B45309', mistune: '#C026D3', 'docling-core': '#4F46E5', doctr: '#0891B2', 'python-email-validator': '#0F766E', pikepdf: '#4D7C0F', ezdxf: '#0284C7', pdfannots: '#7C3AED', svglib: '#9A6B3F', 'python-markdown2': '#475569', marko: '#0E7490', PyMuPDF: '#B45309',
  };

  /** libColor bound for child components (the merged-PR squares and month bars). */
  readonly libColorOf = (repo: string): string => this.libColor(repo);

  /** Library colour for the open-source chips and cards: the graph's hue, so pypdf and fpdf2 never look alike. */
  libColor(repo: string): string {
    const name = repo.split('/')[1];
    return (this.theme() === 'light' ? this.OSS_COLORS_LIGHT : this.OSS_COLORS)[name] ?? REPO_COLOR[repo] ?? '#6EC63A';
  }

  private nodeColor(n: GraphNode): string {
    const light = this.theme() === 'light';
    if (n.kind === 'oss') {
      const library = n.id.replace(/^oss-/, '');
      return (light ? this.OSS_COLORS_LIGHT : this.OSS_COLORS)[library] ?? (light ? this.G_COLORS_LIGHT : this.G_COLORS).oss;
    }
    return (light ? this.G_COLORS_LIGHT : this.G_COLORS)[n.kind];
  }

  /** Build the 60 vertices + 90 bonds of a truncated icosahedron. */
  private buildBuckyball() {
    const P = (1 + Math.sqrt(5)) / 2;              // golden ratio
    const raw: number[][] = [];
    // even cyclic permutations of the three coordinate triples, all sign combos
    const seeds = [
      [0, 1, 3 * P],
      [1, 2 + P, 2 * P],
      [2, 1 + 2 * P, P],
    ];
    const cyc = (t: number[]) => [
      [t[0], t[1], t[2]],
      [t[1], t[2], t[0]],
      [t[2], t[0], t[1]],
    ];
    for (const seed of seeds) {
      for (const p of cyc(seed)) {
        for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
          const v = [p[0] * sx, p[1] * sy, p[2] * sz];
          // skip duplicates produced when a component is 0
          if (!raw.some(o => Math.abs(o[0] - v[0]) < 1e-9 && Math.abs(o[1] - v[1]) < 1e-9 && Math.abs(o[2] - v[2]) < 1e-9)) {
            raw.push(v);
          }
        }
      }
    }
    // normalise onto the unit sphere
    const norm = Math.hypot(raw[0][0], raw[0][1], raw[0][2]);
    this.bVerts = raw.map(v => ({ x: v[0] / norm, y: v[1] / norm, z: v[2] / norm }));

    // bonds = pairs at the minimum separation
    let min = Infinity;
    for (let i = 0; i < this.bVerts.length; i++) {
      for (let j = i + 1; j < this.bVerts.length; j++) {
        const d = this.v3dist(this.bVerts[i], this.bVerts[j]);
        if (d < min) min = d;
      }
    }
    this.bBonds = [];
    for (let i = 0; i < this.bVerts.length; i++) {
      for (let j = i + 1; j < this.bVerts.length; j++) {
        if (this.v3dist(this.bVerts[i], this.bVerts[j]) < min * 1.12) this.bBonds.push([i, j]);
      }
    }
  }

  private v3dist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  /**
   * Spread the real nodes over the sphere so no two land adjacent — a greedy
   * farthest-point pick, grouped by kind so each colour reads as a cluster.
   */
  private assignCarriers() {
    // The buckyball has 60 vertices, so at most 60 nodes can be carried.
    const n = Math.min(this.graphNodes.length, this.bVerts.length);
    const chosen: number[] = [];
    // start from the vertex nearest the +Y pole for a stable, repeatable layout
    let start = 0, bestY = -Infinity;
    this.bVerts.forEach((v, i) => { if (v.y > bestY) { bestY = v.y; start = i; } });
    chosen.push(start);
    while (chosen.length < n) {
      let best = -1, bestD = -Infinity;
      for (let i = 0; i < this.bVerts.length; i++) {
        if (chosen.includes(i)) continue;
        let d = Infinity;
        for (const c of chosen) d = Math.min(d, this.v3dist(this.bVerts[i], this.bVerts[c]));
        if (d > bestD) { bestD = d; best = i; }
      }
      chosen.push(best);
    }
    // order carriers so same-kind nodes end up near each other on the sphere
    const order = [...this.graphNodes.keys()].sort((a, b) => {
      const rank = { system: 0, oss: 1, tech: 2, work: 3, practice: 4 } as Record<string, number>;
      return rank[this.graphNodes[a].kind] - rank[this.graphNodes[b].kind];
    }).slice(0, n);
    this.bCarrier = new Array(n);
    order.forEach((nodeIdx, k) => { this.bCarrier[nodeIdx] = chosen[k]; });
  }

  private initGraph() {
    const canvas = document.getElementById('kg-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    this.gCanvas = canvas;
    this.gCtx = canvas.getContext('2d');
    if (!this.gCtx) return;

    this.buildGraph();

    // adjacency, used for hover highlighting
    this.gNeighbours = new Map(this.graphNodes.map(n => [n.id, new Set<string>()]));
    for (const [a, b] of this.graphEdges) {
      this.gNeighbours.get(a)?.add(b);
      this.gNeighbours.get(b)?.add(a);
    }

    this.buildBuckyball();
    this.assignCarriers();

    // Bodies now just mirror their carrier vertex each frame; x/y are filled in
    // by the projection step before anything reads them.
    this.gBodies = this.graphNodes.map(n => ({
      ...n,
      x: 0, y: 0, vx: 0, vy: 0,
      r: n.kind === 'system' ? 13 : n.kind === 'oss' ? 12 : 10,
      pinned: false,
    }));

    this.resizeGraph();
    this.bindGraphEvents(canvas);
    this.graphReady.set(true);
    this.stepGraph();
  }

  private resizeGraph() {
    const canvas = this.gCanvas, ctx = this.gCtx;
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private bindGraphEvents(canvas: HTMLCanvasElement) {
    const pos = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    // Generous grab radius, and when two nodes overlap pick the nearest one —
    // aiming at a 6px dot with a mouse is not a fair ask.
    const hit = (x: number, y: number) => {
      let best: GraphBody | null = null;
      let bestD = Infinity;
      for (const b of this.gBodies) {
        const d = Math.hypot(b.x - x, b.y - y);
        if (d < b.r + 22 && d < bestD) { bestD = d; best = b; }
      }
      return best;
    };

    let downAt = { x: 0, y: 0 };
    let moved = 0;
    let downOn: GraphBody | null = null;

    canvas.addEventListener('pointermove', e => {
      const p = pos(e);
      this.gPointer.x = p.x; this.gPointer.y = p.y;
      if (this.bDragging) {
        // Drag anywhere spins the ball; vertical drag tilts, horizontal turns.
        const dx = p.x - this.bLast.x, dy = p.y - this.bLast.y;
        this.bRotY += dx * 0.006;
        this.bRotX -= dy * 0.006;
        this.bRotX = Math.max(-1.4, Math.min(1.4, this.bRotX));
        this.bLast = { x: p.x, y: p.y };
        moved += Math.abs(dx) + Math.abs(dy);
        // hand the spin back as momentum when released
        this.bSpinY = dx * 0.0012;
        this.bSpinX = -dy * 0.0012;
        return;
      }
      const h = hit(p.x, p.y);
      const id = h?.id ?? null;
      if (id !== this.gHoverId) {
        this.gHoverId = id;
        this.graphHover.set(h ? this.graphNodes.find(n => n.id === id) ?? null : null);
        canvas.style.cursor = h && (h.url || h.target) ? 'pointer' : 'grab';
      }
    });

    canvas.addEventListener('pointerdown', e => {
      const p = pos(e);
      downAt = p; moved = 0;
      // Remember what was under the cursor at press time: the ball keeps
      // rotating, so by pointerup a different atom may have moved into place.
      downOn = hit(p.x, p.y);
      this.bDragging = true;
      this.bLast = { x: p.x, y: p.y };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    });

    const release = () => {
      this.bDragging = false;
      downOn = null;
      // settle back to the idle drift rather than stopping dead
      if (Math.abs(this.bSpinY) < 0.0004) this.bSpinY = 0.0022;
      canvas.style.cursor = this.gHoverId ? 'grab' : 'grab';
    };
    canvas.addEventListener('pointerup', e => {
      // A click (press and release in the same spot) on a lit atom opens what it
      // stands for: a library's merged PRs, a project card or a section. Distance from the press point is the only test that matters --
      // `moved` accumulates across the preceding hover sweep too.
      const p = pos(e);
      const wasClick = Math.hypot(p.x - downAt.x, p.y - downAt.y) < 6;
      if (wasClick && downOn) this.openGraphNode(downOn);
      downOn = null;
      release();
    });
    canvas.addEventListener('pointercancel', release);
    // Double-click anywhere releases every pinned node back into the layout.
    canvas.addEventListener('dblclick', () => {
      for (const b of this.gBodies) b.pinned = false;
    });
    canvas.addEventListener('pointerleave', () => {
      this.gPointer.x = -9999; this.gPointer.y = -9999;
      this.gHoverId = null; this.graphHover.set(null);
      release();
    });
    window.addEventListener('resize', () => this.resizeGraph());
  }

  /** No twinkling for visitors who asked for reduced motion. */
  private readonly gStill = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /** Mostly 0, rising to 1 in a short flash now and then: a star's twinkle. */
  private twinkle(seed: number, now: number): number {
    if (!now) return 0;
    const s = Math.sin(now / 1000 * (0.45 + (seed % 7) * 0.06) + seed * 2.399);
    return s > 0 ? s ** 18 : 0;
  }

  /** A four-point star of light centred on (x, y). */
  private glint(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha: number) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha);
    ctx.fillStyle = color;
    ctx.beginPath();
    const w = size * 0.13;
    for (let k = 0; k < 4; k++) {
      const dx = Math.cos(k * Math.PI / 2), dy = Math.sin(k * Math.PI / 2);
      ctx.moveTo(x + dx * size, y + dy * size);
      ctx.lineTo(x - dy * w, y + dx * w);
      ctx.lineTo(x + dy * w, y - dx * w);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  private stepGraph() {
    const ctx = this.gCtx, canvas = this.gCanvas;
    if (!ctx || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const W = rect.width, H = rect.height;
    const cx = W / 2, cy = H / 2;
    const light = this.theme() === 'light';
    const now = this.gStill ? 0 : performance.now();

    // ---- rotate ----
    if (!this.bDragging) { this.bRotX += this.bSpinX; this.bRotY += this.bSpinY; }
    const sx = Math.sin(this.bRotX), cxr = Math.cos(this.bRotX);
    const sy = Math.sin(this.bRotY), cyr = Math.cos(this.bRotY);
    // Fit to the smaller axis, leaving room for the perspective bulge, the node
    // glow and the labels that sit above the top-most atoms.
    this.bRadius = Math.min(W, H) * 0.385;

    // ---- project all 60 vertices ----
    this.bProj = this.bVerts.map(v => {
      // rotate about Y then X
      const x1 = v.x * cyr + v.z * sy;
      const z1 = -v.x * sy + v.z * cyr;
      const y2 = v.y * cxr - z1 * sx;
      const z2 = v.y * sx + z1 * cxr;
      const persp = 1 / (1 - z2 * 0.28);        // gentle perspective
      return {
        x: cx + x1 * this.bRadius * persp,
        y: cy + y2 * this.bRadius * persp,
        z: z2,
        s: persp,
      };
    });

    // mirror carrier positions onto the real nodes so hit-testing/tooltips work
    this.gBodies.forEach((b, i) => {
      const p = this.bProj[this.bCarrier[i]];
      if (p) { b.x = p.x; b.y = p.y; }
    });

    // ---- draw ----
    ctx.clearRect(0, 0, W, H);
    const hovered = this.gHoverId;
    const near = hovered ? this.gNeighbours.get(hovered) : null;
    const carrierOf = new Map(this.gBodies.map((b, i) => [this.bCarrier[i], b]));

    // 1. the cage: 90 C–C bonds, depth-sorted so the far side sits behind
    const bonds = this.bBonds
      .map(([i, j]) => ({ i, j, z: (this.bProj[i].z + this.bProj[j].z) / 2 }))
      .sort((a, b) => a.z - b.z);
    for (const { i, j, z } of bonds) {
      const A = this.bProj[i], B = this.bProj[j];
      const depth = (z + 1) / 2;                       // 0 back … 1 front
      const a = 0.14 + depth * 0.62;
      const grad = ctx.createLinearGradient(A.x, A.y, B.x, B.y);
      if (light) {
        grad.addColorStop(0, `rgba(31, 122, 11,${a})`);
        grad.addColorStop(0.5, `rgba(13,131,144,${Math.min(1, a * 1.15)})`);
        grad.addColorStop(1, `rgba(0,124,176,${a})`);
      } else {
        grad.addColorStop(0, `rgba(110, 198, 58,${a})`);         // Deloitte green
        grad.addColorStop(0.5, `rgba(0,171,171,${a * 1.15})`);  // teal
        grad.addColorStop(1, `rgba(98,181,229,${a})`);         // light blue
      }
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      ctx.lineTo(B.x, B.y);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 0.7 + depth * 2.0;
      // front-facing bonds get a soft bloom so the cage reads as lit glass
      if (depth > 0.62) {
        ctx.shadowColor = light ? `rgba(31, 122, 11,${(depth - 0.62) * 0.35})` : `rgba(110, 198, 58,${(depth - 0.62) * 0.9})`;
        ctx.shadowBlur = 7;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 2. bare lattice vertices (the carbons that carry nothing)
    for (let i = 0; i < this.bProj.length; i++) {
      if (carrierOf.has(i)) continue;
      const p = this.bProj[i];
      const depth = (p.z + 1) / 2;
      const tw = this.twinkle(i, now);
      ctx.beginPath();
      ctx.arc(p.x, p.y, (1.8 + depth * 2.4) * (1 + tw * 0.5), 0, Math.PI * 2);
      ctx.fillStyle = light ? `rgba(83,86,90,${0.18 + depth * 0.5 + tw * 0.3})` : `rgba(186,209,232,${0.22 + depth * 0.62 + tw * 0.3})`;
      ctx.fill();
      if (tw > 0.05) this.glint(ctx, p.x, p.y, (5 + depth * 5) * tw, light ? '#1F7A0B' : '#ffffff', tw * (0.35 + depth * 0.65));
    }

    // 3. relationship chords between real nodes, drawn across the sphere
    for (const [a, c] of this.graphEdges) {
      const ia = this.gBodies.findIndex(b => b.id === a);
      const ic = this.gBodies.findIndex(b => b.id === c);
      if (ia < 0 || ic < 0) continue;
      const A = this.bProj[this.bCarrier[ia]], B = this.bProj[this.bCarrier[ic]];
      if (!A || !B) continue;
      const lit = !!hovered && (a === hovered || c === hovered);
      if (!lit && (A.z < -0.15 || B.z < -0.15)) continue;   // hide far-side clutter
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      // bow the chord outward so it reads as wrapping the sphere
      const mx = (A.x + B.x) / 2 - cx, my = (A.y + B.y) / 2 - cy;
      const bow = 1.18;
      ctx.quadraticCurveTo(cx + mx * bow, cy + my * bow, B.x, B.y);
      ctx.strokeStyle = lit ? (light ? 'rgba(31, 122, 11,0.9)' : 'rgba(154, 219, 107,0.9)') : (light ? 'rgba(83,86,90,0.14)' : 'rgba(148,163,184,0.16)');
      ctx.lineWidth = lit ? 2 : 0.7;
      ctx.stroke();
    }

    // 4. the real nodes, painted back-to-front
    const drawOrder = this.gBodies
      .map((b, i) => ({ b, p: this.bProj[this.bCarrier[i]] }))
      .filter(m => !!m.p)
      .sort((m, n) => m.p.z - n.p.z);

    for (const { b, p } of drawOrder) {
      const isHover = b.id === hovered;
      const isNear = !!near?.has(b.id);
      const dim = !!hovered && !isHover && !isNear;
      const color = this.nodeColor(b);
      const depth = (p.z + 1) / 2;
      const r = b.r * (0.62 + depth * 0.55);
      const tw = dim ? 0 : this.twinkle(this.bCarrier[this.gBodies.indexOf(b)] + 61, now);

      ctx.globalAlpha = dim ? 0.18 : 0.35 + depth * 0.65;

      // glow
      const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
      halo.addColorStop(0, color + (light ? '55' : 'cc'));
      halo.addColorStop(0.45, color + (light ? '18' : '33'));
      halo.addColorStop(1, color + '00');
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * (3.4 + tw * 1.6), 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();

      // the atom
      const body = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.35, r * 0.1, p.x, p.y, r);
      body.addColorStop(0, '#ffffff');
      body.addColorStop(0.35, color);
      body.addColorStop(1, color + 'bb');
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = body;
      ctx.fill();
      // sparkle: a four-point star of light in the atom's own colour
      if (tw > 0.05) {
        this.glint(ctx, p.x, p.y, r * 2.6 * tw, color, tw);
        this.glint(ctx, p.x, p.y, r * 1.5 * tw, '#ffffff', tw);
      }

      if (isHover) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 8, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // labels: front-facing systems always, others on hover/neighbour
      if (((b.kind === 'system' || b.kind === 'oss') && p.z > -0.1) || isHover || isNear) {
        ctx.font = `${isHover ? 600 : 500} ${isHover ? 12.5 : 11}px ui-sans-serif, system-ui, sans-serif`;
        ctx.fillStyle = isHover ? color : (light ? 'rgba(0,0,0,0.85)' : 'rgba(226,232,240,0.95)');
        ctx.textAlign = 'center';
        ctx.shadowColor = light ? 'rgba(255,255,255,0.95)' : 'rgba(2,6,23,0.9)';
        ctx.shadowBlur = 6;
        // keep the label inside the canvas: a centred label on a rim atom
        // otherwise runs off the edge and gets clipped
        const half = ctx.measureText(b.label).width / 2 + 4;
        const lx = Math.max(half, Math.min(W - half, p.x));
        ctx.fillText(b.label, lx, p.y - r - 9);
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;
    }

    this.gRaf = requestAnimationFrame(() => this.stepGraph());
  }

  stopGraph() {
    if (this.gRaf) cancelAnimationFrame(this.gRaf);
  }
}
