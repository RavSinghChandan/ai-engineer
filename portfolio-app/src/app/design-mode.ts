import { Component, HostListener, OnDestroy, signal } from '@angular/core';

/**
 * Design mode: a Figma-style inspector laid over the live page. Press D (or use the pill).
 * It shows a 12-column grid, margin and padding of whatever the pointer is on, the real
 * font, size, colour and contrast ratio, and the palette and type scale as computed from
 * the page itself, so every number is something a visitor can check.
 */
interface Probe {
  tag: string; w: number; h: number; x: number; y: number;
  mt: number; mr: number; mb: number; ml: number;
  pt: number; pr: number; pb: number; pl: number;
  font: string; size: string; weight: string; lh: string;
  fg: string; bg: string; ratio: number; grade: string; grad: boolean;
  place: { left: number; top: number };
}
interface Swatch { name: string; hex: string; on: string; ratio: number; }
interface Scale { label: string; px: string; family: string; }

const rgba = (s: string): [number, number, number, number] => {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 0];
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 1];
};
const hex = (c: [number, number, number, number]) =>
  '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
const lum = (c: number[]) => {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const px = (v: string) => Math.round(parseFloat(v) || 0);

@Component({
  selector: 'design-mode',
  standalone: true,
  template: `
    <button type="button" class="dm-pill" [class.on]="on()" [class.away]="!on() && !past()" [attr.aria-pressed]="on()" [attr.tabindex]="!on() && !past() ? -1 : 0" (click)="toggle()"
            aria-label="Design mode: inspect the grid, spacing, colour and type of this page. Shortcut: D">
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      <span>Design mode</span><kbd>D</kbd>
    </button>

    @if (on()) {
      <div class="dm-root" aria-hidden="true">
        @if (grid()) {
          <div class="dm-grid" [style.left.px]="gridBox().left" [style.width.px]="gridBox().width">
            @for (c of cols; track c) { <i></i> }
          </div>
        }
        @if (p(); as q) {
          <div class="dm-m" [style.left.px]="q.x - q.ml" [style.top.px]="q.y - q.mt"
               [style.width.px]="q.w + q.ml + q.mr" [style.height.px]="q.h + q.mt + q.mb"
               [style.border-width]="q.mt + 'px ' + q.mr + 'px ' + q.mb + 'px ' + q.ml + 'px'"></div>
          <div class="dm-b" [style.left.px]="q.x" [style.top.px]="q.y" [style.width.px]="q.w" [style.height.px]="q.h"></div>
          <div class="dm-p" [style.left.px]="q.x" [style.top.px]="q.y" [style.width.px]="q.w" [style.height.px]="q.h"
               [style.border-width]="q.pt + 'px ' + q.pr + 'px ' + q.pb + 'px ' + q.pl + 'px'"></div>
          <div class="dm-tip" [style.left.px]="q.place.left" [style.top.px]="q.place.top">
            <div class="dm-t1"><b>{{ q.tag }}</b><span>{{ q.w }} × {{ q.h }}</span></div>
            <div class="dm-t2">{{ q.font }} · {{ q.size }} / {{ q.lh }} · {{ q.weight }}</div>
            <div class="dm-t3">
              @if (q.grad) {
                <i class="g"></i>gradient text <em>on</em><i [style.background]="q.bg"></i>{{ q.bg }}
              } @else {
                <i [style.background]="q.fg"></i>{{ q.fg }}
                <em>on</em><i [style.background]="q.bg"></i>{{ q.bg }}
                <strong [class.bad]="q.ratio < 4.5">{{ q.ratio.toFixed(1) }}:1 {{ q.grade }}</strong>
              }
            </div>
            <div class="dm-t4"><span class="m">margin {{ q.mt }} {{ q.mr }} {{ q.mb }} {{ q.ml }}</span><span class="p">padding {{ q.pt }} {{ q.pr }} {{ q.pb }} {{ q.pl }}</span></div>
          </div>
        }
        <aside class="dm-panel" [class.right]="side() === 'right'">
          <header><b>Design system</b><label><input type="checkbox" [checked]="grid()" (change)="grid.set(!grid())" tabindex="-1"/> 12-col grid</label></header>
          <div class="dm-sw">
            @for (s of swatches(); track s.name) {
              <div class="dm-s" [style.background]="s.hex" [style.color]="s.on">
                <b>{{ s.name }}</b><span>{{ s.hex }}</span><small>{{ s.ratio.toFixed(1) }}:1</small>
              </div>
            }
          </div>
          <div class="dm-ty">
            @for (t of scale(); track t.label) {
              <div><span>{{ t.label }}</span><em>{{ t.px }}</em><small>{{ t.family }}</small></div>
            }
          </div>
          <footer>Hover anything. Every value is read live from this page. <kbd>Esc</kbd> to leave.</footer>
        </aside>
      </div>
    }
  `,
  styles: [`
    :host { --dm: #FF3D8B; --dm2: #19C2D8; --dm3: #FFB020; }
    .dm-pill {
      position: fixed; left: 1.25rem; bottom: 1.25rem; z-index: 900; display: inline-flex; align-items: center; gap: .5rem;
      padding: .55rem .8rem .55rem .7rem; border-radius: 999px; cursor: pointer;
      font: 600 .78rem/1 inherit; letter-spacing: .02em; color: #fff; background: rgba(12,12,12,.82);
      border: 1px solid rgba(255,255,255,.22); backdrop-filter: blur(10px);
      transition: transform .2s, background .2s, border-color .2s;
    }
    .dm-pill.away { opacity: 0; pointer-events: none; transform: translateY(8px); }
    .dm-pill:hover { transform: translateY(-2px); border-color: var(--dm); }
    .dm-pill:focus-visible { outline: 2px solid var(--dm2); outline-offset: 3px; }
    .dm-pill.on { background: var(--dm); border-color: var(--dm); }
    .dm-pill kbd, .dm-panel kbd {
      font: 600 .66rem/1 ui-monospace, Menlo, monospace; padding: .2rem .35rem; border-radius: 4px;
      border: 1px solid currentColor; opacity: .7;
    }
    @media (hover: none), (max-width: 760px) { .dm-pill { display: none; } }
    @media (prefers-reduced-motion: no-preference) { .dm-pill { animation: dm-in .6s .8s backwards; } }
    @keyframes dm-in { from { opacity: 0; transform: translateY(10px); } }

    .dm-root { position: fixed; inset: 0; z-index: 890; pointer-events: none; font-family: ui-monospace, Menlo, Consolas, monospace; }
    .dm-grid { position: absolute; top: 0; bottom: 0; display: flex; gap: 24px; }
    .dm-grid i { flex: 1; background: rgba(25,194,216,.09); border-inline: 1px solid rgba(25,194,216,.28); }
    .dm-m, .dm-p { position: absolute; box-sizing: border-box; border-style: solid; border-color: transparent; }
    .dm-m { border-color: rgba(255,176,32,.38); }
    .dm-p { border-color: rgba(110,198,58,.42); }
    .dm-b { position: absolute; box-sizing: border-box; outline: 1.5px solid var(--dm); background: rgba(255,61,139,.06); }
    .dm-tip {
      position: absolute; width: max-content; max-width: 340px; padding: .55rem .7rem; border-radius: 8px;
      background: #0B0B0C; color: #EDEDED; border: 1px solid rgba(255,255,255,.18); box-shadow: 0 10px 30px rgba(0,0,0,.45);
      font-size: .68rem; line-height: 1.5;
    }
    .dm-t1 { display: flex; gap: .7rem; justify-content: space-between; }
    .dm-t1 b { color: var(--dm); } .dm-t1 span { color: #9aa; }
    .dm-t3 { display: flex; align-items: center; gap: .35rem; flex-wrap: wrap; margin-top: .15rem; }
    .dm-t3 i { width: .8rem; height: .8rem; border-radius: 3px; border: 1px solid rgba(255,255,255,.35); display: inline-block; }
    .dm-t3 i.g { background: linear-gradient(90deg, #6EC63A, #00ABAB); }
    .dm-t3 em { color: #889; font-style: normal; }
    .dm-t3 strong { margin-left: auto; color: #6EC63A; } .dm-t3 strong.bad { color: #FF6B6B; }
    .dm-t4 { display: flex; gap: .8rem; margin-top: .2rem; }
    .dm-t4 .m { color: var(--dm3); } .dm-t4 .p { color: #6EC63A; }

    .dm-panel {
      position: absolute; left: 1.25rem; bottom: 4.2rem; width: 268px; padding: .8rem; border-radius: 12px;
      background: rgba(11,11,12,.94); color: #EDEDED; border: 1px solid rgba(255,255,255,.16);
      backdrop-filter: blur(12px); font-size: .68rem; pointer-events: auto;
    }
    .dm-panel.right { left: auto; right: 1.25rem; bottom: 6.5rem; }
    @media (prefers-reduced-motion: no-preference) { .dm-panel { transition: opacity .2s; } }
    .dm-panel header { display: flex; justify-content: space-between; align-items: center; margin-bottom: .6rem; }
    .dm-panel header b { letter-spacing: .08em; text-transform: uppercase; font-size: .64rem; color: var(--dm); }
    .dm-panel label { display: flex; gap: .3rem; align-items: center; color: #aab; cursor: pointer; }
    .dm-sw { display: grid; grid-template-columns: repeat(3, 1fr); gap: .35rem; }
    .dm-s { border-radius: 7px; padding: .4rem .45rem; border: 1px solid rgba(255,255,255,.14); display: grid; gap: .05rem; }
    .dm-s b { font-size: .6rem; } .dm-s span { font-size: .6rem; opacity: .9; } .dm-s small { font-size: .56rem; opacity: .75; }
    .dm-ty { margin-top: .6rem; display: grid; gap: .25rem; }
    .dm-ty div { display: grid; grid-template-columns: 2.2rem 3rem 1fr; gap: .4rem; align-items: baseline; }
    .dm-ty span { color: var(--dm2); } .dm-ty small { color: #889; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dm-ty em { font-style: normal; }
    .dm-panel footer { margin-top: .6rem; color: #889; line-height: 1.45; }
  `],
})
export class DesignMode implements OnDestroy {
  readonly on = signal(false);
  /** The pill waits until the hero is behind you, so it never sits on the front page's blueprint. */
  readonly past = signal(false);
  readonly grid = signal(true);
  readonly p = signal<Probe | null>(null);
  readonly side = signal<'left' | 'right'>('left');
  readonly swatches = signal<Swatch[]>([]);
  readonly scale = signal<Scale[]>([]);
  readonly gridBox = signal({ left: 0, width: 0 });
  readonly cols = Array.from({ length: 12 }, (_, i) => i);

  private last = { x: -1, y: -1 };
  private raf = 0;

  toggle() { this.on() ? this.off() : this.open(); }

  private open() {
    this.on.set(true);
    this.measure();
  }
  private off() { this.on.set(false); this.p.set(null); }

  @HostListener('window:keydown', ['$event'])
  key(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (e.key === 'Escape' && this.on()) { this.off(); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'd' || e.key === 'D') {
      if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) return;
      this.toggle();
    }
  }

  @HostListener('window:pointermove', ['$event'])
  move(e: PointerEvent) {
    if (!this.on()) return;
    if ((e.target as HTMLElement | null)?.closest?.('design-mode')) { this.p.set(null); return; }
    this.last = { x: e.clientX, y: e.clientY };
    const want = e.clientX < window.innerWidth * 0.42 ? 'right' : e.clientX > window.innerWidth * 0.58 ? 'left' : this.side();
    if (want !== this.side()) this.side.set(want);
    this.schedule();
  }
  @HostListener('window:scroll')
  scrolled() {
    this.past.set(window.scrollY > window.innerHeight * 0.7);
    if (this.on()) this.schedule();
  }
  @HostListener('window:resize')
  resized() { if (this.on()) { this.measure(); this.schedule(); } }

  private schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.probe(); });
  }

  private probe() {
    const { x, y } = this.last;
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!el || el === document.documentElement || el === document.body || el.closest('design-mode')) { this.p.set(null); return; }
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const fill = rgba(cs.getPropertyValue('-webkit-text-fill-color'));
    const grad = fill[3] === 0 && cs.getPropertyValue('-webkit-text-fill-color') !== '';
    const fgc = rgba(cs.color);
    const bgc = this.backdrop(el);
    const ratio = contrast(fgc, bgc);
    const family = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '';
    const tipW = 330, tipH = 112;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - tipW - 8);
    const top = r.top - tipH - 10 > 8 ? r.top - tipH - 10 : Math.min(r.bottom + 10, window.innerHeight - tipH - 8);
    this.p.set({
      tag: el.tagName.toLowerCase() + cls, w: Math.round(r.width), h: Math.round(r.height), x: r.left, y: r.top,
      mt: px(cs.marginTop), mr: px(cs.marginRight), mb: px(cs.marginBottom), ml: px(cs.marginLeft),
      pt: px(cs.paddingTop), pr: px(cs.paddingRight), pb: px(cs.paddingBottom), pl: px(cs.paddingLeft),
      font: family, size: Math.round(parseFloat(cs.fontSize)) + 'px', weight: cs.fontWeight,
      lh: cs.lineHeight === 'normal' ? 'normal' : Math.round(parseFloat(cs.lineHeight)) + 'px',
      fg: hex(fgc), bg: hex(bgc), ratio, grad,
      grade: ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA large' : 'fail',
      place: { left, top },
    });
  }

  /** The first opaque background behind the element, walking up the tree. */
  private backdrop(el: HTMLElement): [number, number, number, number] {
    for (let n: HTMLElement | null = el; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] > 0.6) return c;
    }
    return rgba(getComputedStyle(document.body).backgroundColor).slice(0, 4) as [number, number, number, number];
  }

  private measure() {
    const c = document.querySelector('.container') as HTMLElement | null;
    const r = c?.getBoundingClientRect();
    const cs = c ? getComputedStyle(c) : null;
    const padL = cs ? px(cs.paddingLeft) : 0, padR = cs ? px(cs.paddingRight) : 0;
    this.gridBox.set(r ? { left: r.left + padL, width: Math.max(0, r.width - padL - padR) } : { left: 24, width: window.innerWidth - 48 });

    const probe = document.createElement('i');
    probe.style.cssText = 'position:fixed;left:-9px;top:-9px;width:1px;height:1px;visibility:hidden';
    document.body.appendChild(probe);
    const bodyBg = rgba(getComputedStyle(document.body).backgroundColor);
    const read = (name: string, v: string): Swatch => {
      probe.style.color = `var(${v})`;
      const c4 = rgba(getComputedStyle(probe).color);
      const on = lum(c4) > 0.4 ? '#000' : '#fff';
      return { name, hex: hex(c4), on, ratio: contrast(c4, bodyBg) };
    };
    this.swatches.set([
      read('accent', '--accent'), read('text', '--text'), read('text-2', '--text2'),
      read('cyan', '--cyan'), read('amber', '--amber'), read('muted', '--text3'),
    ]);
    probe.remove();

    const sample = (label: string, sel: string): Scale | null => {
      const e = document.querySelector(sel) as HTMLElement | null;
      if (!e) return null;
      const s = getComputedStyle(e);
      return { label, px: Math.round(parseFloat(s.fontSize)) + 'px', family: s.fontFamily.split(',')[0].replace(/["']/g, '').trim() };
    };
    this.scale.set([
      sample('h1', 'h1'), sample('h2', 'h2'), sample('h3', 'h3'), sample('body', 'p'),
    ].filter((x): x is Scale => !!x));
  }

  ngOnDestroy() { if (this.raf) cancelAnimationFrame(this.raf); }
}
