/**
 * Neural-network backdrop for the whole page, from the hero to the footer.
 *
 * One fixed canvas behind the content. It draws a layered feed-forward network
 * in 3D, in the site colours (a green-teal-blue-violet-pink-amber loop that drifts along the
 * layers and over time, deeper on the white theme). Scrolling is the forward pass: the camera travels along the layers
 * from input to output while the whole structure turns, so the page feels like
 * you are moving through the model. Signals fire along the edges and cascade
 * from layer to layer; the cursor wakes the neurons it passes.
 *
 * A wordless story of AI growing up is drawn along the bottom edge (ai-story.ts),
 * played by the same scroll progress.
 *
 * Readability comes first: edges stay faint, the canvas is masked softer behind
 * the text column and turned down further behind the hero and the footer name.
 */

import { AiStory } from './ai-story';
import { createStoryWord } from './story-word';

interface Neuron { x: number; y: number; z: number; layer: number; }
interface Edge { a: number; b: number; }
interface Signal { e: number; t: number; v: number; }

const LAYERS = 16;
const SPAN = 2.5;            // world x runs from -SPAN to +SPAN
const MAX_SIGNALS = 110;

// The site's own colours, in a loop. Hue runs along the layers (input to output)
// and slowly drifts with time and scroll, so the network is colourful without
// any one colour sitting still behind a piece of text.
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
  // the network runs behind the whole page: from the hero to the end of the footer
  const first = document.querySelector('.hero') as HTMLElement | null;
  const last = document.querySelector('footer.ft') as HTMLElement | null;
  if (!ctx || !first || !last) return () => {};

  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const small = window.innerWidth < 760;
  const DPR = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);

  // ── build the network (seeded so every visit draws the same structure) ──
  let seed = 90210;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const perLayer = small ? 11 : 17;
  const neurons: Neuron[] = [];
  const byLayer: number[][] = [];
  for (let l = 0; l < LAYERS; l++) {
    byLayer.push([]);
    const x0 = -SPAN + (2 * SPAN * l) / (LAYERS - 1);
    // the middle of the network is wider than its ends, like a real model
    const width = 0.55 + 0.45 * Math.sin((Math.PI * l) / (LAYERS - 1));
    const n = Math.round(perLayer * (0.7 + 0.3 * Math.sin((Math.PI * l) / (LAYERS - 1))));
    for (let i = 0; i < n; i++) {
      const ang = rnd() * Math.PI * 2, rad = Math.sqrt(rnd());
      neurons.push({
        x: x0 + (rnd() - 0.5) * 0.18,
        y: Math.sin(ang) * rad * width,
        z: Math.cos(ang) * rad * width,
        layer: l,
      });
      byLayer[l].push(neurons.length - 1);
    }
  }

  const edges: Edge[] = [];
  const out: number[][] = neurons.map(() => []);
  const has = new Set<string>();
  const link = (a: number, b: number) => {
    const k = a + '>' + b;
    if (has.has(k)) return;
    has.add(k);
    out[a].push(edges.length);
    edges.push({ a, b });
  };
  const near = (i: number, pool: number[], count: number) =>
    pool
      .map(j => ({ j, d: (neurons[i].y - neurons[j].y) ** 2 + (neurons[i].z - neurons[j].z) ** 2 }))
      .sort((p, q) => p.d - q.d)
      .slice(0, count)
      .map(p => p.j);
  for (let l = 0; l < LAYERS - 1; l++) {
    for (const i of byLayer[l]) near(i, byLayer[l + 1], 3).forEach(j => link(i, j));
    // every neuron of the next layer receives at least one connection
    for (const j of byLayer[l + 1]) near(j, byLayer[l], 1).forEach(i => link(i, j));
    // a few skip connections, as in residual networks
    if (l < LAYERS - 2) for (const i of byLayer[l]) if (rnd() < 0.1) link(i, byLayer[l + 2][Math.floor(rnd() * byLayer[l + 2].length)]);
  }

  // ── state ──
  let W = 0, H = 0, dark = true;
  const lc: string[] = new Array(LAYERS).fill('255,255,255');   // layer colours this frame
  const px = new Float32Array(neurons.length), py = new Float32Array(neurons.length);
  const pd = new Float32Array(neurons.length);        // depth 0 (far) .. 1 (near)
  const ps = new Float32Array(neurons.length);        // perspective scale
  const story = new AiStory();
  const ebucket = new Uint8Array(edges.length);
  const edgesByLayer: number[][] = Array.from({ length: LAYERS }, () => []);
  edges.forEach((e, k) => edgesByLayer[neurons[e.a].layer].push(k));
  const fire = new Float32Array(neurons.length);
  const cool = new Float32Array(neurons.length);
  let signals: Signal[] = [];
  const mouse = { x: -9999, y: -9999, tx: 0, ty: 0 };
  let progress = 0, progressT = 0, lastScroll = window.scrollY, kick = 0, onScreen = false, raf = 0, t0 = performance.now();
  let spawnClock = 0, charX = 60, level = 0, levelT = 0, rowMode = false;
  const tabs = ['projects', 'by-numbers', 'experience', 'skills', 'opensource', 'story', 'graph', 'contact']
    .map(id => document.getElementById(id)).filter((x): x is HTMLElement => !!x);

  const readTheme = () => {
    dark = document.documentElement.getAttribute('data-theme') !== 'light';
  };

  const colourLayers = (time: number) => {
    const shade = dark ? 1 : 0.8;     // a touch deeper on the white theme so it stays visible
    const phase = time * 0.000012 + progress * 0.3;
    for (let l = 0; l < LAYERS; l++) {
      const c = paletteAt(l / (LAYERS * 1.15) + phase);
      lc[l] = `${Math.round(c[0] * shade)},${Math.round(c[1] * shade)},${Math.round(c[2] * shade)}`;
    }
  };

  const resize = () => {
    W = window.innerWidth; H = window.innerHeight;
    // the empty margin left of the page content (container box plus its padding)
    const cont = (document.querySelector('#projects .container') || document.querySelector('.container')) as HTMLElement | null;
    const contentLeft = cont ? cont.getBoundingClientRect().left + (parseFloat(getComputedStyle(cont).paddingLeft) || 0) : 0;
    charX = Math.max(42, Math.min(W * 0.3, contentLeft / 2));
    // no empty margin (phones, tablets): the team stands along the bottom edge, three on the left, two on the right
    rowMode = contentLeft / 2 < 56;
    if (rowMode) charX = W * 0.25;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  };

  const measure = () => {
    const top = first.getBoundingClientRect().top;
    const bottom = last.getBoundingClientRect().bottom;
    const total = bottom - top;
    const scrolled = -top;                       // px of the range already scrolled past
    progressT = Math.min(1, Math.max(0, scrolled / Math.max(1, total - H)));
    onScreen = top < H && bottom > 0;
    // clip to the range so the hero and the footer never show the network
    const cTop = Math.max(0, top), cBottom = Math.max(0, H - bottom);
    canvas.style.clipPath = `inset(${cTop}px 0 ${cBottom}px 0)`;
    canvas.style.visibility = onScreen ? 'visible' : 'hidden';
  };

  const fireNeuron = (i: number, spread: number) => {
    fire[i] = 1;
    cool[i] = 1.2;
    const o = out[i];
    if (!o.length) return;
    const n = Math.min(o.length, 1 + (Math.random() < spread ? 1 : 0) + (Math.random() < spread * 0.5 ? 1 : 0));
    const pick = o.slice().sort(() => Math.random() - 0.5).slice(0, n);
    for (const e of pick) if (signals.length < MAX_SIGNALS) signals.push({ e, t: 0, v: 0.55 + Math.random() * 0.5 });
  };

  const project = (time: number) => {
    // camera flies along the layers while the model slowly turns
    const camX = -SPAN * 0.62 + progress * SPAN * 1.24;
    const yaw = -0.34 + progress * 0.68 + Math.sin(time * 0.00007) * 0.08 + (mouse.tx / Math.max(W, 1) - 0.5) * 0.14;
    const pitch = 0.12 + Math.sin(time * 0.00005) * 0.05 + (mouse.ty / Math.max(H, 1) - 0.5) * 0.12;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const sx = Math.max(W * 0.4, H * 0.5), sh = Math.min(H * 0.5, W * 0.9);
    for (let i = 0; i < neurons.length; i++) {
      const n = neurons[i];
      const x = n.x - camX;
      const x1 = x * cy + n.z * sy, z1 = -x * sy + n.z * cy;
      const y1 = n.y * cp - z1 * sp, z2 = n.y * sp + z1 * cp;
      const persp = 1 / (1.35 + z2 * 0.55);
      ps[i] = persp * 1.35;
      px[i] = W * 0.5 + x1 * sx * persp * 1.35;
      py[i] = H * 0.5 + y1 * sh * persp * 1.35;
      pd[i] = Math.min(1, Math.max(0, 0.5 - z2 * 0.55));
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    measure();
    if (!onScreen) return;
    readTheme();

    // scroll is the forward pass; its speed feeds the signals
    const sy = window.scrollY;
    kick = Math.min(1, kick * 0.92 + Math.min(1, Math.abs(sy - lastScroll) / 60) * 0.35);
    lastScroll = sy;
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
    mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 8);
    mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 8);

    colourLayers(now);
    project(now);
    ctx.clearRect(0, 0, W, H);

    // soft fade near the top/bottom edge of the viewport keeps text areas calm
    const vis = (x: number, y: number) => x > -80 && x < W + 80 && y > -80 && y < H + 80;

    // ── edges: one stroke per (layer, depth bucket), coloured by layer ──
    for (let k = 0; k < edges.length; k++) {
      const e = edges[k], d = (pd[e.a] + pd[e.b]) * 0.5;
      ebucket[k] = !vis(px[e.a], py[e.a]) && !vis(px[e.b], py[e.b]) ? 9 : d < 0.34 ? 0 : d < 0.62 ? 1 : 2;
    }
    const edgeA = dark ? 0.4 : 0.46;
    for (let l = 0; l < LAYERS - 1; l++) {
      for (let bucket = 0; bucket < 3; bucket++) {
        ctx.beginPath();
        for (const k of edgesByLayer[l]) {
          if (ebucket[k] !== bucket) continue;
          const e = edges[k];
          ctx.moveTo(px[e.a], py[e.a]); ctx.lineTo(px[e.b], py[e.b]);
        }
        ctx.strokeStyle = `rgba(${lc[l]},${(edgeA * (0.28 + bucket * 0.36)).toFixed(3)})`;
        ctx.lineWidth = 0.5 + bucket * 0.3;
        ctx.stroke();
      }
    }

    // ── signals ──
    if (!still) {
      spawnClock += dt;
      const gap = 0.12 - kick * 0.08;
      if (spawnClock > gap) {
        spawnClock = 0;
        for (let k = 0; k < 14; k++) {
          const i = Math.floor(Math.random() * neurons.length);
          if (neurons[i].layer > 3 && Math.random() < 0.6) continue;
          if (vis(px[i], py[i]) && cool[i] <= 0) { fireNeuron(i, 0.7); break; }
        }
      }
      for (let k = signals.length - 1; k >= 0; k--) {
        const s = signals[k];
        s.t += dt * s.v * (1.1 + kick);
        if (s.t >= 1) {
          const b = edges[s.e].b;
          signals.splice(k, 1);
          fire[b] = 1;
          if (Math.random() < 0.82) fireNeuron(b, 0.5);
        }
      }
      // the cursor wakes the neurons it passes
      if (mouse.tx > -1000) {
        for (let i = 0; i < neurons.length; i++) {
          if (cool[i] > 0) continue;
          const dx = px[i] - mouse.x, dy = py[i] - mouse.y;
          if (dx * dx + dy * dy < 46 * 46) fireNeuron(i, 0.9);
        }
      }
    }
    for (let i = 0; i < neurons.length; i++) { fire[i] = Math.max(0, fire[i] - dt * 0.9); cool[i] = Math.max(0, cool[i] - dt); }

    // pulses: a bright head with a short fading tail
    ctx.lineCap = 'round';
    for (const s of signals) {
      const e = edges[s.e];
      const t1 = s.t, t0_ = Math.max(0, s.t - 0.16);
      const x1 = px[e.a] + (px[e.b] - px[e.a]) * t1, y1 = py[e.a] + (py[e.b] - py[e.a]) * t1;
      const x0 = px[e.a] + (px[e.b] - px[e.a]) * t0_, y0 = py[e.a] + (py[e.b] - py[e.a]) * t0_;
      if (!vis(x1, y1)) continue;
      const d = (pd[e.a] + pd[e.b]) * 0.5;
      const col = lc[neurons[e.a].layer];
      ctx.strokeStyle = `rgba(${col},${(0.3 + d * 0.28).toFixed(2)})`;
      ctx.lineWidth = 0.9 + d * 1.0;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.fillStyle = `rgba(${col},${(0.55 + d * 0.3).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x1, y1, 1.1 + d * 1.3, 0, Math.PI * 2); ctx.fill();
    }

    // ── neurons ──
    for (let i = 0; i < neurons.length; i++) {
      const x = px[i], y = py[i];
      if (!vis(x, y)) continue;
      const d = pd[i], f = fire[i], col = lc[neurons[i].layer];
      const r = (1.2 + d * 2.0) * ps[i] * (1 + f * 0.9);
      if (f > 0.04) {
        // soft coloured glow that fades as the neuron settles
        const hr = r * 7;
        const g = ctx.createRadialGradient(x, y, 0, x, y, hr);
        g.addColorStop(0, `rgba(${col},${(f * (dark ? 0.5 : 0.4)).toFixed(3)})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, hr, 0, Math.PI * 2); ctx.fill();
        // ring that opens as the neuron fires
        ctx.strokeStyle = `rgba(${col},${(f * 0.3).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.arc(x, y, r + (1 - f) * 16, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = `rgba(${col},${(0.42 + d * 0.36 + f * 0.2).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      // a bright core while firing
      if (f > 0.3 && dark) {
        ctx.fillStyle = `rgba(255,255,255,${(f * 0.5).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, Math.PI * 2); ctx.fill();
      }
      // hollow core on the nearest neurons: reads as a node, not a dot
      if (d > 0.6 && f < 0.2) {
        ctx.strokeStyle = `rgba(${col},${(0.34 * d).toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.arc(x, y, r + 2.4, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // Behind the hero (name, photo, live panel) and the footer name the network
    // is turned down, so it frames them instead of competing with them.
    const hr = first.getBoundingClientRect(), fr = last.getBoundingClientRect();
    ctx.globalCompositeOperation = 'destination-out';
    if (W >= 760) {
      // softer behind the middle text column, full strength at the sides
      const side = ctx.createLinearGradient(0, 0, W, 0);
      side.addColorStop(0, 'rgba(0,0,0,0)');
      side.addColorStop(0.24, 'rgba(0,0,0,0.38)');
      side.addColorStop(0.76, 'rgba(0,0,0,0.38)');
      side.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = side;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, hr.top, W, hr.height);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(0, fr.top, W, fr.height);
    // the wordless story along the bottom edge: scrolling plays it
    ctx.globalCompositeOperation = 'source-over';
    {
      const inFooter = fr.top < H - 120;          // the footer (black in both themes) fills the bottom
      const sd = dark || inFooter;
      const shade = sd ? 1 : 0.8;
      story.draw({
        ctx, W, H, p: progress, time: now, scroll: window.scrollY, dark: sd, small, charX, rowMode, level,
        fade: 1 - 0.5 * Math.min(1, Math.max(0, (H - fr.top) / (H * 0.7))),
        pal: (u: number) => { const c = paletteAt(u); return `${Math.round(c[0] * shade)},${Math.round(c[1] * shade)},${Math.round(c[2] * shade)}`; },
      });
    }
    if (!dark) {
      // the footer is a black band in both themes; the canvas paints that black
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, fr.top - 1, W, fr.height + 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    storyWord.update(level, story.anchor, W, onScreen, dark);
  };

  const onMove = (e: PointerEvent) => { if (e.pointerType === 'mouse') { mouse.tx = e.clientX; mouse.ty = e.clientY; } };
  const onLeave = () => { mouse.tx = -9999; mouse.ty = -9999; };
  const onResize = () => { resize(); measure(); if (still) frame(performance.now()); };

  const storyWord = createStoryWord();
  resize();
  readTheme();
  measure();
  progress = progressT;
  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);
  window.addEventListener('resize', onResize);

  if (still) {
    // reduced motion: one calm still frame, redrawn only on scroll end / resize / theme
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
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('resize', onResize);
  };
}
