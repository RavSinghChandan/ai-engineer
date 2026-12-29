/**
 * The team of AIs in the side margins of the page.
 *
 * One fixed canvas, drawn above the page but never over the content: the five AIs
 * (ai-story.ts) stand in the empty margin left of the content and the empty margin
 * right of it, and get bigger with every section the visitor scrolls through.
 * There is no network, sky or landscape behind the page any more, and the sections
 * are solid, so reading is never affected.
 *
 * (The file name is kept from the earlier neural-network backdrop.)
 */

import { AiStory } from './ai-story';
import { createStoryWord } from './story-word';

// The site's own colours, in a loop, used to colour the five AIs.
const PALETTE: [number, number, number][] = [
  [110, 198, 58],   // green
  [0, 171, 171],    // teal
  [59, 140, 246],   // blue
  [139, 92, 246],   // violet
  [236, 72, 153],   // pink
  [237, 139, 0],    // amber
];
function paletteAt(u: number): [number, number, number] {
  const n = PALETTE.length;
  const x = ((u % 1) + 1) % 1 * n;
  const i = Math.floor(x), f = x - i;
  const a = PALETTE[i % n], b = PALETTE[(i + 1) % n];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function initNeuralBackdrop(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  const first = document.querySelector('.hero') as HTMLElement | null;
  const last = document.querySelector('footer.ft') as HTMLElement | null;
  if (!ctx || !first || !last) return () => {};

  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const small = window.innerWidth < 760;
  const DPR = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);

  let W = 0, H = 0;
  let progress = 0, progressT = 0, onScreen = false, raf = 0, t0 = performance.now();
  let charX = 60, level = 0, levelT = 0, rowMode = false;
  const story = new AiStory();
  const tabs = ['projects', 'by-numbers', 'experience', 'skills', 'opensource', 'story', 'graph', 'contact']
    .map(id => document.getElementById(id)).filter((x): x is HTMLElement => !!x);

  const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';

  const resize = () => {
    W = window.innerWidth; H = window.innerHeight;
    // the empty margin left of the page content (container box plus its padding)
    const cont = (document.querySelector('#projects .container') || document.querySelector('.container')) as HTMLElement | null;
    const contentLeft = cont ? cont.getBoundingClientRect().left + (parseFloat(getComputedStyle(cont).paddingLeft) || 0) : 0;
    charX = Math.max(42, Math.min(W * 0.3, contentLeft / 2));
    // no empty margin (phones, tablets): nothing is drawn, so nothing can cover the content
    rowMode = contentLeft / 2 < 56;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  };

  const measure = () => {
    const top = first.getBoundingClientRect().top;
    const bottom = last.getBoundingClientRect().bottom;
    const total = bottom - top;
    progressT = Math.min(1, Math.max(0, -top / Math.max(1, total - H)));
    onScreen = top < H && bottom > 0 && !rowMode;
    canvas.style.visibility = onScreen ? 'visible' : 'hidden';
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    measure();
    if (!onScreen) { storyWord.update(level, story.anchor, W, false, true); return; }

    progress += (progressT - progress) * Math.min(1, dt * 4);
    // which tab are we in? each section passed is one level for the team
    {
      let idx = 0, frac = 0;
      for (let i = 0; i < tabs.length; i++) {
        const r = tabs[i].getBoundingClientRect();
        if (r.top < H * 0.5) { idx = i + 1; frac = Math.min(1, Math.max(0, (H * 0.5 - r.top) / Math.max(1, r.height))); }
      }
      levelT = idx === 0 ? 0 : Math.min(8, idx - 1 + frac);      // 0 in the hero, 8 at the end of Contact
    }
    level += (levelT - level) * Math.min(1, dt * 3);

    ctx.clearRect(0, 0, W, H);
    const fr = last.getBoundingClientRect();
    const dark = isDark() || fr.top < H - 120;       // the footer is black in both themes
    const shade = dark ? 1 : 0.8;
    story.draw({
      ctx, W, H, p: progress, time: now, scroll: window.scrollY, dark, small, charX, rowMode, level,
      fade: 1 - 0.5 * Math.min(1, Math.max(0, (H - fr.top) / (H * 0.7))),
      pal: (u: number) => { const c = paletteAt(u); return `${Math.round(c[0] * shade)},${Math.round(c[1] * shade)},${Math.round(c[2] * shade)}`; },
    });
    storyWord.update(level, story.anchor, W, true, isDark());
  };

  const onResize = () => { resize(); measure(); if (still) frame(performance.now()); };

  const storyWord = createStoryWord();
  resize();
  measure();
  progress = progressT;
  window.addEventListener('resize', onResize);

  if (still) {
    // reduced motion: one calm still frame, redrawn only on scroll end / resize
    cancelAnimationFrame(raf);
    const draw = () => { measure(); progress = progressT; frame(performance.now()); cancelAnimationFrame(raf); };
    draw();
    window.addEventListener('scroll', draw, { passive: true });
  } else {
    raf = requestAnimationFrame(frame);
  }

  return () => {
    cancelAnimationFrame(raf);
    storyWord.destroy();
    window.removeEventListener('resize', onResize);
  };
}
