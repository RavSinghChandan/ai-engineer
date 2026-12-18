/**
 * Neural-network backdrop for the part of the page between Projects and Contact.
 *
 * One fixed canvas behind the content. It draws a layered feed-forward network
 * in 3D, in pure black and white (white ink on the dark theme, black ink on the
 * light one). Scrolling is the forward pass: the camera travels along the layers
 * from input to output while the whole structure turns, so the page feels like
 * you are moving through the model. Signals fire along the edges and cascade
 * from layer to layer; the cursor wakes the neurons it passes.
 *
 * Readability comes first: edges stay faint, the canvas is masked softer behind
 * the text column, and it is clipped to the Projects..Contact range so the hero
 * and footer are untouched.
 */

interface Neuron { x: number; y: number; z: number; layer: number; }
interface Edge { a: number; b: number; }
interface Signal { e: number; t: number; v: number; }

const LAYERS = 16;
const SPAN = 2.5;            // world x runs from -SPAN to +SPAN
const MAX_SIGNALS = 110;

export function initNeuralBackdrop(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  const first = document.getElementById('projects');
  const last = document.getElementById('contact');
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
  let W = 0, H = 0, ink = '255,255,255', dark = true, halo: HTMLCanvasElement | null = null;
  const px = new Float32Array(neurons.length), py = new Float32Array(neurons.length);
  const pd = new Float32Array(neurons.length);        // depth 0 (far) .. 1 (near)
  const ps = new Float32Array(neurons.length);        // perspective scale
  const ebucket = new Uint8Array(edges.length);
  const fire = new Float32Array(neurons.length);
  const cool = new Float32Array(neurons.length);
  let signals: Signal[] = [];
  const mouse = { x: -9999, y: -9999, tx: 0, ty: 0 };
  let progress = 0, progressT = 0, lastScroll = window.scrollY, kick = 0, onScreen = false, raf = 0, t0 = performance.now();
  let spawnClock = 0;

  const makeHalo = () => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${ink},0.55)`);
    grad.addColorStop(0.35, `rgba(${ink},0.14)`);
    grad.addColorStop(1, `rgba(${ink},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    halo = c;
  };

  const readTheme = () => {
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    if (isDark !== dark || !halo) {
      dark = isDark;
      ink = dark ? '255,255,255' : '0,0,0';
      makeHalo();
    }
  };

  const resize = () => {
    W = window.innerWidth; H = window.innerHeight;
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
    mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 8);
    mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 8);

    project(now);
    ctx.clearRect(0, 0, W, H);

    // soft fade near the top/bottom edge of the viewport keeps text areas calm
    const vis = (x: number, y: number) => x > -80 && x < W + 80 && y > -80 && y < H + 80;

    // ── edges: three depth buckets, one stroke each ──
    for (let k = 0; k < edges.length; k++) {
      const e = edges[k], d = (pd[e.a] + pd[e.b]) * 0.5;
      ebucket[k] = !vis(px[e.a], py[e.a]) && !vis(px[e.b], py[e.b]) ? 9 : d < 0.34 ? 0 : d < 0.62 ? 1 : 2;
    }
    const edgeA = dark ? 0.36 : 0.3;
    for (let bucket = 0; bucket < 3; bucket++) {
      ctx.beginPath();
      for (let k = 0; k < edges.length; k++) {
        const e = edges[k];
        if (ebucket[k] !== bucket) continue;
        ctx.moveTo(px[e.a], py[e.a]); ctx.lineTo(px[e.b], py[e.b]);
      }
      ctx.strokeStyle = `rgba(${ink},${(edgeA * (0.28 + bucket * 0.36)).toFixed(3)})`;
      ctx.lineWidth = 0.5 + bucket * 0.3;
      ctx.stroke();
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
      ctx.strokeStyle = `rgba(${ink},${(0.2 + d * 0.22).toFixed(2)})`;
      ctx.lineWidth = 0.8 + d * 0.9;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.fillStyle = `rgba(${ink},${(0.4 + d * 0.3).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x1, y1, 1 + d * 1.2, 0, Math.PI * 2); ctx.fill();
    }

    // ── neurons ──
    for (let i = 0; i < neurons.length; i++) {
      const x = px[i], y = py[i];
      if (!vis(x, y)) continue;
      const d = pd[i], f = fire[i];
      const r = (1.2 + d * 2.0) * ps[i] * (1 + f * 0.9);
      if (f > 0.04 && halo) {
        ctx.globalAlpha = f * (dark ? 0.55 : 0.42);
        const hr = r * 7;
        ctx.drawImage(halo, x - hr, y - hr, hr * 2, hr * 2);
        ctx.globalAlpha = 1;
        // ring that opens as the neuron fires
        ctx.strokeStyle = `rgba(${ink},${(f * 0.22).toFixed(3)})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(x, y, r + (1 - f) * 16, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = `rgba(${ink},${(0.3 + d * 0.38 + f * 0.3).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      // hollow core on the nearest neurons: reads as a node, not a dot
      if (d > 0.6 && f < 0.2) {
        ctx.strokeStyle = `rgba(${ink},${(0.26 * d).toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.arc(x, y, r + 2.4, 0, Math.PI * 2); ctx.stroke();
      }
    }
  };

  const onMove = (e: PointerEvent) => { if (e.pointerType === 'mouse') { mouse.tx = e.clientX; mouse.ty = e.clientY; } };
  const onLeave = () => { mouse.tx = -9999; mouse.ty = -9999; };
  const onResize = () => { resize(); measure(); if (still) frame(performance.now()); };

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
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('resize', onResize);
  };
}
