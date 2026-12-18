/**
 * A wordless story of AI growing up, drawn along the bottom edge of the page.
 *
 * Scrolling plays it. A small spark hatches into a robot, learns to walk, grows,
 * builds, and finally hovers over a city it helped raise. The landscape changes
 * with it: a farm becomes a data hut, trees turn their leaves into neurons,
 * buildings rise and light up, birds become drones, the sun comes up.
 *
 * It is drawn by nn-bg.ts into the same canvas as the network, behind the
 * content, at low strength, so it never competes with text.
 */

export interface StoryEnv {
  ctx: CanvasRenderingContext2D;
  W: number; H: number;
  p: number;            // story progress 0..1 (page scroll)
  time: number;         // ms
  scroll: number;       // window.scrollY, drives the walk cycle
  dark: boolean;
  small: boolean;
  level: number;        // 0..8: how many sections the visitor has scrolled through (fractional)
  rowMode: boolean;     // no side margins: the team stands along the bottom edge instead
  charX: number;        // where the character stands: the empty margin left of the content
  fade: number;         // 1 normally, lower over the footer text
  pal: (u: number) => string;   // "r,g,b" from the site palette
}

const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const g = (p: number, a: number, b: number) => smooth((p - a) / (b - a));
const hash = (a: number, b: number, c: number) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

interface Building { wx: number; w: number; th: number; start: number; tall: boolean; id: number; }
interface Tree { wx: number; r: number; id: number; }

export class AiStory {
  private W = 0; private H = 0;
  private worldW = 0;
  private buildings: Building[] = [];
  private trees: Tree[] = [];

  private layout(W: number, H: number, small: boolean) {
    this.W = W; this.H = H;
    this.worldW = W * 2.4;
    let seed = 4242;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    this.buildings = [];
    let x = W * 0.5, id = 0;
    while (x < this.worldW - 30) {
      const w = (small ? 20 : 26) + rnd() * (small ? 20 : 26);
      const th = (0.22 + rnd() * 0.78) * (0.3 + 0.7 * Math.min(1, (x - W * 0.4) / (W * 0.9)));
      this.buildings.push({ wx: x, w, th, start: 0.06 + (x / this.worldW) * 0.58, tall: th > 0.55, id: id++ });
      x += w + 4 + rnd() * 16;
    }
    this.trees = [];
    for (let tx = 60, i = 0; tx < this.worldW; tx += 90 + rnd() * 120, i++) this.trees.push({ wx: tx, r: 0.8 + rnd() * 0.5, id: i });
  }

  draw(e: StoryEnv) {
    const { ctx, W, H, p, time, dark, small, pal } = e;
    if (W !== this.W || H !== this.H) this.layout(W, H, small);

    const bandH = Math.min(H * 0.36, small ? 190 : 310);
    const u = bandH / 300;
    const base = H - (small ? 46 : 68);     // the ground sits above the fixed buttons
    const ink = dark ? '255,255,255' : '14,22,14';
    const master = (dark ? 1 : 0.9) * e.fade;
    const offCity = -p * (this.worldW - W) * 0.86;
    const offFore = -p * (this.worldW - W) * 0.97;
    const phase = e.scroll * 0.05;

    ctx.save();
    ctx.globalAlpha = master;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    // soil under the ground line: the page's own buttons sit in it
    ctx.fillStyle = `rgba(${ink},${dark ? 0.045 : 0.04})`;
    ctx.fillRect(0, base, W, H - base);

    // ── sun: rises as the story goes on ──
    {
      const sx = W * 0.62, sy = base - bandH * (0.08 + 0.7 * g(p, 0, 0.92));
      const r = (14 + 8 * g(p, 0, 1)) * u * 1.4, c = pal(0.92 + p * 0.06);
      const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 4.2);
      gr.addColorStop(0, `rgba(${c},${dark ? 0.3 : 0.26})`); gr.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(sx, sy, r * 4.2, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = `rgba(${c},0.5)`; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = `rgba(${c},0.18)`; ctx.lineWidth = 1;
      for (let k = 0; k < 14; k++) {
        const a = k / 14 * 6.2832 + time * 0.00005;
        ctx.beginPath(); ctx.moveTo(sx + Math.cos(a) * r * 1.35, sy + Math.sin(a) * r * 1.35);
        ctx.lineTo(sx + Math.cos(a) * r * 1.9, sy + Math.sin(a) * r * 1.9); ctx.stroke();
      }
    }

    // ── hills, three layers with parallax ──
    const hillH = [0.3, 0.2, 0.1], hillPar = [0.2, 0.45, 0.8], hillA = dark ? [0.05, 0.07, 0.09] : [0.045, 0.06, 0.075];
    for (let k = 0; k < 3; k++) {
      const off = -p * (this.worldW - W) * hillPar[k];
      ctx.beginPath(); ctx.moveTo(0, base);
      for (let x = 0; x <= W + 12; x += 12) {
        const wx = x - off;
        const y = base - bandH * hillH[k] - bandH * 0.07 * (Math.sin(wx * 0.004 + k * 2) + 0.55 * Math.sin(wx * 0.011 + k));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W + 12, base); ctx.closePath();
      ctx.fillStyle = `rgba(${ink},${hillA[k]})`; ctx.fill();
      ctx.strokeStyle = `rgba(${pal(0.1 + k * 0.2)},0.16)`; ctx.lineWidth = 1; ctx.stroke();
    }

    // ── birds become drones ──
    {
      const bird = 1 - g(p, 0.35, 0.55), drone = g(p, 0.35, 0.55);
      for (let k = 0; k < 5; k++) {
        const x = ((time * (0.014 + k * 0.003) + k * (W / 5)) % (W + 120)) - 60;
        const y = base - bandH * (0.5 + 0.28 * Math.sin(k * 1.7)) + Math.sin(time * 0.002 + k) * 6;
        if (bird > 0.02) {
          const f = Math.sin(time * 0.012 + k * 2) * 4 * u * 1.6;
          ctx.strokeStyle = `rgba(${ink},${0.3 * bird})`; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x - 8 * u * 1.4, y + f); ctx.quadraticCurveTo(x - 3 * u, y - 4 * u, x, y);
          ctx.quadraticCurveTo(x + 3 * u, y - 4 * u, x + 8 * u * 1.4, y + f); ctx.stroke();
        }
        if (drone > 0.02) {
          const c = pal(0.55 + k * 0.1), s = 1.3 * u * 1.4;
          ctx.strokeStyle = `rgba(${ink},${0.4 * drone})`; ctx.lineWidth = 1.2;
          ctx.strokeRect(x - 5 * s, y - 1.5 * s, 10 * s, 3 * s);
          ctx.beginPath(); ctx.moveTo(x - 8 * s, y - 3 * s); ctx.lineTo(x - 2 * s, y - 3 * s); ctx.moveTo(x + 2 * s, y - 3 * s); ctx.lineTo(x + 8 * s, y - 3 * s); ctx.stroke();
          if (Math.sin(time * 0.01 + k) > 0) { ctx.fillStyle = `rgba(${c},${0.9 * drone})`; ctx.beginPath(); ctx.arc(x, y + 3 * s, 1.5, 0, 6.2832); ctx.fill(); }
        }
      }
    }

    // ── city rises, left to right ──
    const roofs: { x: number; y: number; a: number }[] = [];
    for (const b of this.buildings) {
      const sx = b.wx + offCity;
      if (sx < -60 || sx > W + 60) continue;
      const grow = g(p, b.start, b.start + 0.22);
      if (grow < 0.01) continue;
      const bh = b.th * bandH * 0.64 * grow;
      const top = base - bh;
      ctx.fillStyle = `rgba(${ink},${dark ? 0.06 : 0.05})`;
      ctx.fillRect(sx, top, b.w, bh);
      ctx.strokeStyle = `rgba(${pal(b.id * 0.07 + p * 0.3)},0.3)`; ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, top + 0.5, b.w - 1, bh - 1);
      // windows light up as the story goes on
      const cols = Math.max(1, Math.floor((b.w - 6) / 8)), rows = Math.floor((bh - 8) / 11);
      const lit = 0.12 + 0.55 * p;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const h = hash(b.id, c, r);
        if (h > lit) continue;
        const tw = 0.55 + 0.35 * Math.sin(time * 0.002 + h * 40);
        ctx.fillStyle = `rgba(${pal(h + p * 0.4)},${(0.5 * tw * grow).toFixed(3)})`;
        ctx.fillRect(sx + 4 + c * 8, top + 5 + r * 11, 4, 5);
      }
      if (b.tall && grow > 0.85) {
        ctx.strokeStyle = `rgba(${ink},0.25)`; ctx.beginPath(); ctx.moveTo(sx + b.w / 2, top); ctx.lineTo(sx + b.w / 2, top - 9 * u * 1.5); ctx.stroke();
        const pulse = 0.5 + 0.5 * Math.sin(time * 0.004 + b.id);
        ctx.fillStyle = `rgba(${pal(b.id * 0.11 + p * 0.5)},${0.55 + 0.4 * pulse})`;
        ctx.beginPath(); ctx.arc(sx + b.w / 2, top - 9 * u * 1.5, 2 + pulse, 0, 6.2832); ctx.fill();
        roofs.push({ x: sx + b.w / 2, y: top - 9 * u * 1.5, a: grow });
      }
    }
    // the buildings talk to each other: light travels between the antennas
    for (let i = 0; i < roofs.length - 1; i++) {
      const a = roofs[i], b = roofs[i + 1];
      if (b.x - a.x > 260) continue;
      const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - 18 * u * 1.4;
      const al = 0.28 * Math.min(a.a, b.a) * g(p, 0.25, 0.5);
      if (al < 0.01) continue;
      const c = pal(i * 0.09 + p * 0.4);
      ctx.strokeStyle = `rgba(${c},${al})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, b.x, b.y); ctx.stroke();
      const t = (time * 0.0004 + i * 0.37) % 1, it = 1 - t;
      const qx = it * it * a.x + 2 * it * t * mx + t * t * b.x, qy = it * it * a.y + 2 * it * t * my + t * t * b.y;
      ctx.fillStyle = `rgba(${c},${Math.min(1, al * 3)})`; ctx.beginPath(); ctx.arc(qx, qy, 2, 0, 6.2832); ctx.fill();
    }

    // ── foreground: farm, wind turbine, trees that grow neurons ──
    ctx.lineWidth = 1.2;
    const ground = base;
    // farm hut becomes a data hut
    {
      const hx = W * 0.22 + offFore, hutA = 1 - g(p, 0.2, 0.45), dcA = g(p, 0.2, 0.45);
      if (hx > -80 && hx < W + 80) {
        if (hutA > 0.02) {
          ctx.strokeStyle = `rgba(${ink},${0.4 * hutA})`;
          ctx.strokeRect(hx, ground - 20 * u * 1.4, 34 * u * 1.3, 20 * u * 1.4);
          ctx.beginPath(); ctx.moveTo(hx - 4, ground - 20 * u * 1.4); ctx.lineTo(hx + 17 * u * 1.3, ground - 33 * u * 1.4); ctx.lineTo(hx + 34 * u * 1.3 + 4, ground - 20 * u * 1.4); ctx.stroke();
        }
        if (dcA > 0.02) {
          ctx.strokeStyle = `rgba(${ink},${0.4 * dcA})`; ctx.strokeRect(hx, ground - 26 * u * 1.4, 34 * u * 1.3, 26 * u * 1.4);
          for (let r = 0; r < 3; r++) {
            const on = Math.sin(time * 0.006 + r * 2.1) > -0.3;
            ctx.fillStyle = `rgba(${pal(0.5 + r * 0.12)},${(on ? 0.85 : 0.25) * dcA})`;
            ctx.fillRect(hx + 5, ground - 22 * u * 1.4 + r * 7 * u * 1.4, 22 * u * 1.3, 3 * u);
          }
        }
        // crop rows: tiny plants first, sensors later (the farm gets smart)
        for (let k = 0; k < 9; k++) {
          const cx = hx + 52 * u + k * 12;
          ctx.strokeStyle = `rgba(${pal(0.02)},${0.3 * hutA})`; ctx.beginPath(); ctx.moveTo(cx, ground); ctx.lineTo(cx, ground - 7 * u * 1.4); ctx.moveTo(cx - 2.5, ground - 5 * u * 1.4); ctx.lineTo(cx, ground - 7 * u * 1.4); ctx.lineTo(cx + 2.5, ground - 5 * u * 1.4); ctx.stroke();
          if (dcA > 0.02) { ctx.fillStyle = `rgba(${pal(0.3)},${(0.35 + 0.4 * Math.sin(time * 0.004 + k)) * dcA})`; ctx.beginPath(); ctx.arc(cx, ground - 8 * u * 1.4, 1.8, 0, 6.2832); ctx.fill(); }
        }
        // windmill that grows into a wind turbine
        const tx = hx + 190 * u, th = (34 + 56 * g(p, 0.1, 0.65)) * u * 1.4;
        ctx.strokeStyle = `rgba(${ink},0.34)`; ctx.beginPath(); ctx.moveTo(tx, ground); ctx.lineTo(tx, ground - th); ctx.stroke();
        const ang = time * 0.0012 * (1 + 3 * p) + e.scroll * 0.002;
        const bl = (14 + 16 * g(p, 0.1, 0.65)) * u * 1.4;
        ctx.strokeStyle = `rgba(${pal(0.3 + p * 0.3)},0.5)`;
        for (let k = 0; k < 3; k++) { const a = ang + k * 2.0944; ctx.beginPath(); ctx.moveTo(tx, ground - th); ctx.lineTo(tx + Math.cos(a) * bl, ground - th + Math.sin(a) * bl); ctx.stroke(); }
      }
    }
    // ground line, with dashes that stream by as you scroll
    ctx.strokeStyle = `rgba(${ink},0.16)`; ctx.beginPath(); ctx.moveTo(0, ground); ctx.lineTo(W, ground); ctx.stroke();
    ctx.setLineDash([6, 18]); ctx.lineDashOffset = -e.scroll * 0.4;
    ctx.strokeStyle = `rgba(${pal(0.2 + p * 0.5)},0.28)`; ctx.beginPath(); ctx.moveTo(0, ground - 2); ctx.lineTo(W, ground - 2); ctx.stroke();
    ctx.setLineDash([]);

    for (const t of this.trees) {
      const sx = t.wx + offFore;
      if (sx < -40 || sx > W + 40) continue;
      const nf = g(p, 0.22 + 0.4 * (t.wx / this.worldW), 0.5 + 0.4 * (t.wx / this.worldW));
      const h = 22 * u * 1.5 * t.r, r = 11 * u * 1.5 * t.r, cy = ground - h - r * 0.7;
      ctx.strokeStyle = `rgba(${ink},0.3)`; ctx.beginPath(); ctx.moveTo(sx, ground); ctx.lineTo(sx, ground - h); ctx.stroke();
      const pts: [number, number][] = [];
      for (let k = 0; k < 9; k++) { const a = k / 9 * 6.2832 + t.id; const rr = r * (0.55 + 0.45 * hash(t.id, k, 7)); pts.push([sx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.9]); }
      if (nf > 0.02) {
        ctx.strokeStyle = `rgba(${pal(t.id * 0.13 + p * 0.4)},${0.34 * nf})`;
        ctx.beginPath();
        for (let k = 0; k < pts.length; k++) { ctx.moveTo(sx, ground - h); ctx.lineTo(pts[k][0], pts[k][1]); ctx.moveTo(pts[k][0], pts[k][1]); ctx.lineTo(pts[(k + 1) % pts.length][0], pts[(k + 1) % pts.length][1]); ctx.moveTo(pts[k][0], pts[k][1]); ctx.lineTo(pts[(k + 3) % pts.length][0], pts[(k + 3) % pts.length][1]); }
        ctx.stroke();
      }
      for (let k = 0; k < pts.length; k++) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 0.003 + k + t.id);
        ctx.fillStyle = nf > 0.5
          ? `rgba(${pal(t.id * 0.13 + k * 0.03 + p * 0.4)},${0.35 + 0.45 * pulse * nf})`
          : `rgba(${pal(0.02)},${0.3 * (1 - nf) + 0.12})`;
        ctx.beginPath(); ctx.arc(pts[k][0], pts[k][1], (2.2 + 1.2 * nf) * (small ? 0.8 : 1), 0, 6.2832); ctx.fill();
      }
    }

    // ── the team: five AIs that talk, level up with every section, and end in a finale ──
    // (phones have no empty margin for them, so there they stay out of the way)
    if (e.charX >= 56) this.team(e, base, u, (dark ? 1 : 0.92) * (e.rowMode ? 0.4 + 1.2 * (e.fade - 0.5) : 1), ink);   // along the bottom edge it steps back over the footer links   // the margin is empty, so no footer fade here

    ctx.restore();
  }

  // ───────────────────────── the team ─────────────────────────
  private lastFloor = -1;
  private burstT = -1e9;
  /** where the captions beside the two groups go (read by nn-bg.ts every frame) */
  anchor = { lx: 0, rx: 0, y: 0 };

  /** Five small AIs in the empty left margin. They talk in symbols, and every
   *  section of the page makes each of them bigger and better than before. */
  private team(e: StoryEnv, ground: number, k: number, master: number, ink: string) {
    const { ctx, time, charX, dark, pal } = e;
    const lv = Math.max(0, Math.min(8, e.level));
    const floor = Math.floor(lv + 0.0001);
    if (this.lastFloor >= 0 && floor > this.lastFloor) this.burstT = time;
    this.lastFloor = floor;

    const marginW = charX * 2;
    // big from the start: three of them share the left margin, two the right one
    const sEnd = e.rowMode ? Math.max(0.9 * k, Math.min(1.6, e.W / 250, 2.9 * k)) : Math.max(0.9 * k, Math.min(2.9 * k, marginW / 88));
    const sStart = sEnd * (e.rowMode ? 0.5 : 0.38);
    const grow = sStart * Math.pow(sEnd / sStart, lv / 8);      // exponential, section by section
    const bt = (time - this.burstT) / 1000;
    const pop = bt > 0 && bt < 1 ? 1 + 0.17 * Math.sin(bt * Math.PI) : 1;
    const hov = g(lv, 6, 7), wow = g(lv, 7.3, 8);
    const sync = wow * Math.abs(Math.sin(time * 0.005)) * 7;
    this.anchor = { lx: charX, rx: e.W - charX, y: ground - 62 * grow * pop - (e.rowMode ? 78 : 96) };

    // who is who: [kind, x offset in margins, row (0 = back), colour]
    const TEAM: [number, number, number, number, number][] = [
      [1, 0, -0.28, 1, 0.33], [0, 0, 0.0, 0, 0.17], [2, 0, 0.28, 1, 0.0],
      [4, 1, -0.28, 1, 0.67], [3, 1, 0.0, 0, 0.5], [5, 1, 0.28, 1, 0.83],
    ];
    const order = [1, 3, 0, 4, 2, 5];   // they answer each other across the page                                   // turn-taking
    const turn = Math.floor(time / 2300), tt = (time % 2300) / 2300;
    const speaker = order[turn % order.length];
    const pops = smooth(tt / 0.12) * (1 - smooth((tt - 0.82) / 0.14));
    const phase = e.scroll * 0.05;

    const pos = TEAM.map(([kind, side, dx, row, u], i) => {
      const s = grow * (row === 0 ? 0.92 : 1) * pop;
      return { kind, row, u, i, s, x: (side ? e.W - charX : charX) + dx * marginW, side, y: ground - (row === 0 ? 6 * k : 0) - hov * 12 * s - sync * s * 0.4 + Math.sin(time * 0.003 + i) * 1.4 * hov * s };
    });

    // the team is connected: light runs between their heads once they have learned enough
    const linkA = g(lv, 3.5, 5.5);
    if (linkA > 0.02) {
      const heads = pos.map(b => [b.x, b.y - 57 * b.s]);
      ctx.lineWidth = 1;
      for (let a = 0; a < pos.length; a++) for (let b = a + 1; b < pos.length; b++) {
        if (pos[a].side !== pos[b].side) continue;
        const c = pal(0.17 + (a + b) * 0.1);
        ctx.strokeStyle = `rgba(${c},${0.22 * linkA})`;
        ctx.beginPath(); ctx.moveTo(heads[a][0], heads[a][1]); ctx.lineTo(heads[b][0], heads[b][1]); ctx.stroke();
        const t = (time * 0.0006 + (a * 5 + b) * 0.173) % 1;
        ctx.fillStyle = `rgba(${c},${0.8 * linkA})`;
        ctx.beginPath(); ctx.arc(heads[a][0] + (heads[b][0] - heads[a][0]) * t, heads[a][1] + (heads[b][1] - heads[a][1]) * t, 1.5, 0, 6.2832); ctx.fill();
      }
    }

    // ground rings under each group, brighter as they level up
    for (const gx of [charX, e.W - charX]) {
      const a = g(lv, 1, 3) * 0.22 + wow * 0.28;
      for (let r = 0; r < 2; r++) {
        const t = ((time * 0.0004 + r * 0.5) % 1);
        ctx.strokeStyle = `rgba(${pal(0.4 + r * 0.2)},${a * (1 - t)})`; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(gx, ground - 2, marginW * (0.22 + 0.3 * t), 4 + 5 * t, 0, 0, 6.2832); ctx.stroke();
      }
    }

    // back row first, then the front row
    for (const b of [...pos].sort((p, q) => p.row - q.row)) {
      const look = Math.sign(pos[speaker].x - b.x);
      const talking = b.i === speaker ? pops : 0;
      this.bot(ctx, b.kind, pal(b.u), b.x, b.y, b.s, lv, time, phase, look, talking, dark, master, wow, hov, ink);
      if (bt > 0 && bt < 1) {                                        // level-up burst
        ctx.strokeStyle = `rgba(${pal(b.u)},${0.7 * (1 - bt)})`; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(b.x, b.y - 28 * b.s, 10 * b.s + bt * 46 * b.s, 0, 6.2832); ctx.stroke();
        for (let q = 0; q < 6; q++) {
          const a = q * 1.047 + b.i, r0 = 14 * b.s + bt * 38 * b.s;
          ctx.beginPath(); ctx.moveTo(b.x + Math.cos(a) * r0, b.y - 28 * b.s + Math.sin(a) * r0); ctx.lineTo(b.x + Math.cos(a) * (r0 + 6), b.y - 28 * b.s + Math.sin(a) * (r0 + 6)); ctx.stroke();
        }
      }
    }

    // what each one is: the role of whoever is speaking, written under their feet
    {
      const b = pos[speaker];
      if (pops > 0.02) {
        const ROLES = ['Agents', 'Code', 'Security', 'Data', 'Voice', 'Vision'];
        ctx.save(); ctx.globalAlpha = Math.min(1, pops * 1.4) * (e.rowMode ? 0.95 : 1);
        ctx.font = `800 ${e.rowMode ? 10 : 11.5}px system-ui, -apple-system, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = `rgba(${pal(b.u)},1)`;
        ctx.fillText(ROLES[b.kind].toUpperCase().split('').join(String.fromCharCode(8202)), b.x, ground + (e.rowMode ? 11 : 15));
        ctx.restore();
      }
    }

    // the conversation: a symbol bubble above whoever is speaking
    {
      const b = pos[speaker];
      if (pops > 0.02) {
        const groups = [['q', 'dots'], ['bulb', 'gear'], ['code', 'chart'], ['shield', 'link', 'gear'], ['star', 'heart', 'spark']];
        const lst = groups[Math.min(4, Math.floor(lv / 1.7))];
        const name = lst[(turn + b.i) % lst.length];
        const sb = Math.min(2.6, 0.9 + 0.55 * (b.s / k)) * pops;
        const bw = 32 * sb, bh = 25 * sb, c = pal(b.u);
        const by = b.y - 60 * b.s - bh * 0.5 - 7, bx = Math.min(e.W - bw / 2 - 4, Math.max(bw / 2 + 4, b.x));
        ctx.fillStyle = dark ? 'rgba(8,10,8,0.9)' : 'rgba(255,255,255,0.92)';
        ctx.strokeStyle = `rgba(${c},0.85)`; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.roundRect(bx - bw / 2, by - bh / 2, bw, bh, 7 * sb); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.x - 4, by + bh / 2 - 0.5); ctx.lineTo(b.x, by + bh / 2 + 6 * sb); ctx.lineTo(b.x + 4, by + bh / 2 - 0.5); ctx.fillStyle = dark ? 'rgba(8,10,8,0.9)' : 'rgba(255,255,255,0.92)'; ctx.fill(); ctx.stroke();
        ctx.save(); ctx.translate(bx, by); this.icon(ctx, name, 7 * sb, c, time); ctx.restore();
      }
    }

    // the finale: fireworks over the city they raised
    if (wow > 0.02) {
      const spots: [number, number, number][] = [[0.22, 0.9, 0], [0.4, 0.7, 0.33], [0.6, 0.85, 0.66], [0.78, 0.72, 0.15]];
      const bandH = Math.min(e.H * 0.36, 310);
      for (const [fx, fy, off] of spots) {
        const t = ((time * 0.0004 + off) % 1), r = (1 - (1 - t) * (1 - t)) * bandH * 0.62;
        const cx = e.W * fx, cy = ground - bandH * fy;
        for (let q = 0; q < 18; q++) {
          const a = q / 18 * 6.2832 + off * 9;
          ctx.fillStyle = `rgba(${pal(q / 18 + off)},${0.95 * (1 - t) * wow})`;
          ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r + t * t * 16, 2.8 * (1 - t) + 0.8, 0, 6.2832); ctx.fill();
        }
      }
    }
  }

  private icon(ctx: CanvasRenderingContext2D, name: string, u: number, c: string, time: number) {
    ctx.strokeStyle = `rgba(${c},1)`; ctx.fillStyle = `rgba(${c},1)`; ctx.lineWidth = Math.max(1.1, u * 0.2);
    ctx.beginPath();
    switch (name) {
      case 'q': ctx.arc(0, -u * 0.25, u * 0.5, Math.PI * 1.05, Math.PI * 2.4); ctx.lineTo(0, u * 0.35); ctx.stroke(); ctx.beginPath(); ctx.arc(0, u * 0.85, u * 0.1, 0, 6.2832); ctx.fill(); break;
      case 'dots': for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * u * 0.55, 0, u * 0.16 + u * 0.08 * Math.max(0, Math.sin(time * 0.01 + i)), 0, 6.2832); ctx.fill(); } break;
      case 'bulb': ctx.arc(0, -u * 0.2, u * 0.55, 0, 6.2832); ctx.moveTo(-u * 0.25, u * 0.55); ctx.lineTo(u * 0.25, u * 0.55); ctx.moveTo(-u * 0.18, u * 0.85); ctx.lineTo(u * 0.18, u * 0.85); ctx.stroke(); break;
      case 'gear': { ctx.arc(0, 0, u * 0.4, 0, 6.2832); for (let i = 0; i < 8; i++) { const a = i * 0.7854 + time * 0.002; ctx.moveTo(Math.cos(a) * u * 0.55, Math.sin(a) * u * 0.55); ctx.lineTo(Math.cos(a) * u * 0.85, Math.sin(a) * u * 0.85); } ctx.stroke(); break; }
      case 'code': ctx.moveTo(-u * 0.3, -u * 0.5); ctx.lineTo(-u * 0.8, 0); ctx.lineTo(-u * 0.3, u * 0.5); ctx.moveTo(u * 0.3, -u * 0.5); ctx.lineTo(u * 0.8, 0); ctx.lineTo(u * 0.3, u * 0.5); ctx.moveTo(u * 0.12, -u * 0.6); ctx.lineTo(-u * 0.12, u * 0.6); ctx.stroke(); break;
      case 'chart': ctx.rect(-u * 0.75, u * 0.1, u * 0.35, u * 0.6); ctx.rect(-u * 0.17, -u * 0.25, u * 0.35, u * 0.95); ctx.rect(u * 0.4, -u * 0.65, u * 0.35, u * 1.35); ctx.stroke(); break;
      case 'shield': ctx.moveTo(0, -u * 0.8); ctx.lineTo(u * 0.65, -u * 0.5); ctx.lineTo(u * 0.55, u * 0.3); ctx.lineTo(0, u * 0.85); ctx.lineTo(-u * 0.55, u * 0.3); ctx.lineTo(-u * 0.65, -u * 0.5); ctx.closePath(); ctx.moveTo(-u * 0.28, 0); ctx.lineTo(-u * 0.05, u * 0.25); ctx.lineTo(u * 0.3, -u * 0.25); ctx.stroke(); break;
      case 'link': ctx.arc(-u * 0.55, u * 0.3, u * 0.22, 0, 6.2832); ctx.moveTo(u * 0.77, -u * 0.3); ctx.arc(u * 0.55, -u * 0.3, u * 0.22, 0, 6.2832); ctx.moveTo(-u * 0.35, u * 0.2); ctx.lineTo(u * 0.35, -u * 0.2); ctx.stroke(); break;
      case 'heart': ctx.moveTo(0, u * 0.7); ctx.bezierCurveTo(-u * 1.1, -u * 0.1, -u * 0.5, -u * 0.9, 0, -u * 0.3); ctx.bezierCurveTo(u * 0.5, -u * 0.9, u * 1.1, -u * 0.1, 0, u * 0.7); ctx.fill(); break;
      case 'star': for (let i = 0; i < 10; i++) { const r = i % 2 ? u * 0.38 : u * 0.9, a = -1.5708 + i * 0.6283; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); break;
      default: ctx.moveTo(0, -u * 0.9); ctx.quadraticCurveTo(0, 0, u * 0.9, 0); ctx.quadraticCurveTo(0, 0, 0, u * 0.9); ctx.quadraticCurveTo(0, 0, -u * 0.9, 0); ctx.quadraticCurveTo(0, 0, 0, -u * 0.9); ctx.fill();
    }
  }

  /** One robot. kind: 0 spark, 1 coder, 2 guard, 3 data, 4 voice. */
  private bot(ctx: CanvasRenderingContext2D, kind: number, c: string, x: number, y: number, s: number, lv: number, time: number,
              phase: number, look: number, talk: number, dark: boolean, master: number, wow: number, hov: number, ink: string) {
    const line = `rgba(${dark ? '255,255,255' : '14,22,14'},0.74)`;
    const fill = `rgba(${dark ? '255,255,255' : '14,22,14'},0.08)`;
    const body = g(lv, 0.1, 0.8);
    ctx.save();
    ctx.translate(x, y); ctx.scale(s, s);
    ctx.lineWidth = 1.5 / s * (dark ? 1 : 1.1);
    ctx.globalAlpha = master;
    ctx.fillStyle = `rgba(${ink},${0.12 * (1 - hov * 0.6)})`;
    ctx.beginPath(); ctx.ellipse(0, hov * 12 + 1, 10 - hov * 3, 2.2, 0, 0, 6.2832); ctx.fill();

    // before it has a body it is a spark
    if (body < 0.98) {
      const o = 1 - body, pulse = 1 + 0.12 * Math.sin(time * 0.006 + kind);
      const gg = ctx.createRadialGradient(0, -9, 0, 0, -9, 20 * pulse);
      gg.addColorStop(0, `rgba(${c},${0.7 * o})`); gg.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, -9, 26 * pulse, 0, 6.2832); ctx.fill();
      ctx.fillStyle = `rgba(${c},${0.95 * o})`; ctx.beginPath(); ctx.arc(0, -9, 8, 0, 6.2832); ctx.fill();
      ctx.fillStyle = `rgba(0,0,0,${0.7 * o})`; ctx.beginPath(); ctx.arc(-2.2, -9.6, 1.1, 0, 6.2832); ctx.arc(2.2, -9.6, 1.1, 0, 6.2832); ctx.fill();
    }
    if (body > 0.02) {
      ctx.globalAlpha = master * body;
      const aura = g(lv, 3, 5);                                      // from level 3 they glow
      if (aura > 0.02) {
        const ag = ctx.createRadialGradient(0, -26, 4, 0, -26, 40);
        ag.addColorStop(0, `rgba(${c},${0.26 * aura})`); ag.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = ag; ctx.beginPath(); ctx.arc(0, -26, 40, 0, 6.2832); ctx.fill();
      }
      const wingA = g(lv, 7, 8);                                     // the last level: wings of light
      if (wingA > 0.02) {
        const fl = Math.sin(time * 0.006 + kind) * 3;
        for (const d of [-1, 1]) {
          ctx.fillStyle = `rgba(${c},${0.1 * wingA})`; ctx.strokeStyle = `rgba(${c},${0.55 * wingA})`;
          ctx.beginPath(); ctx.moveTo(d * 7, -29); ctx.lineTo(d * 27, -46 + fl); ctx.lineTo(d * 22, -31 + fl * 0.5); ctx.lineTo(d * 25, -19 + fl * 0.3); ctx.lineTo(d * 7, -20); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
      const legA = g(lv, 0.4, 1.2) * (1 - hov * 0.8), walk = Math.sin(phase + kind) * 4;
      ctx.strokeStyle = line;
      if (legA > 0.02) {
        ctx.save(); ctx.globalAlpha = master * body * legA;
        ctx.beginPath(); ctx.moveTo(-3.5, -14); ctx.lineTo(-4.5 + walk, -2); ctx.lineTo(-1 + walk, -1); ctx.moveTo(3.5, -14); ctx.lineTo(4.5 - walk, -2); ctx.lineTo(8 - walk, -1); ctx.stroke();
        ctx.restore();
      }
      const armA = g(lv, 1, 2);                                      // from level 1 they have arms
      if (armA > 0.02) {
        ctx.save(); ctx.globalAlpha = master * body * armA;
        const sw = (talk > 0.05 ? Math.sin(time * 0.012) * 4 : 0) + wow * Math.sin(time * 0.01 + kind) * 5;
        ctx.beginPath(); ctx.moveTo(-7, -29); ctx.lineTo(-12, -20 - walk * 0.4); ctx.moveTo(7, -29); ctx.lineTo(12 + sw * 0.4, -23 - Math.max(0, sw) - hov * 8); ctx.stroke();
        ctx.restore();
      }
      // torso and emblem
      ctx.fillStyle = fill; ctx.strokeStyle = line;
      ctx.beginPath(); ctx.roundRect(-7, -31, 14, 17, 4); ctx.fill(); ctx.stroke();
      const em = g(lv, 2.5, 3.5);                                    // from level 3 the chest shows what it does
      ctx.strokeStyle = `rgba(${c},0.9)`; ctx.fillStyle = `rgba(${c},0.9)`;
      if (em < 0.05) { ctx.beginPath(); ctx.arc(0, -22, 1.8, 0, 6.2832); ctx.fill(); }
      else {
        ctx.globalAlpha = master * body * em; ctx.beginPath();
        if (kind === 0) { ctx.arc(0, -22.5, 3.4, 0, 6.2832); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -22.5, 1.2, 0, 6.2832); ctx.fill(); }
        else if (kind === 1) { ctx.moveTo(-1.8, -26); ctx.lineTo(-4.4, -22.5); ctx.lineTo(-1.8, -19); ctx.moveTo(1.8, -26); ctx.lineTo(4.4, -22.5); ctx.lineTo(1.8, -19); ctx.stroke(); }
        else if (kind === 2) { ctx.moveTo(0, -28.5); ctx.lineTo(4, -26.5); ctx.lineTo(3.2, -21); ctx.lineTo(0, -18.8); ctx.lineTo(-3.2, -21); ctx.lineTo(-4, -26.5); ctx.closePath(); ctx.stroke(); }
        else if (kind === 5) { ctx.ellipse(0, -22.5, 4.6, 2.8, 0, 0, 6.2832); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -22.5, 1.3, 0, 6.2832); ctx.fill(); }
        else if (kind === 3) { ctx.rect(-4, -21, 2, 3.5); ctx.rect(-1, -24, 2, 6.5); ctx.rect(2, -27, 2, 9.5); ctx.fill(); }
        else { const t = time * 0.012; for (let i = -2; i <= 2; i++) { const hgt = 2 + 3 * Math.abs(Math.sin(t * (talk > 0.05 ? 1 : 0.2) + i * 1.3)); ctx.moveTo(i * 2.2, -22.5 - hgt); ctx.lineTo(i * 2.2, -22.5 + hgt); } ctx.stroke(); }
        ctx.globalAlpha = master * body;
      }
      // head: each one is shaped differently
      ctx.fillStyle = fill; ctx.strokeStyle = line;
      const bob = talk > 0.05 ? Math.sin(time * 0.014) * 0.9 : 0;
      ctx.translate(0, bob);
      ctx.beginPath();
      if (kind === 2) { ctx.moveTo(-9, -33); ctx.lineTo(-9, -42); ctx.arc(0, -42, 9, Math.PI, 0); ctx.lineTo(9, -33); ctx.closePath(); }
      else if (kind === 3) ctx.arc(0, -40.5, 8.6, 0, 6.2832);
      else ctx.roundRect(-9, -48, 18, 15, kind === 1 ? 3 : 5);
      ctx.fill(); ctx.stroke();
      const blink = (time + kind * 900) % 4200 < 140 ? 0.15 : 1;
      ctx.fillStyle = `rgba(${c},1)`; ctx.strokeStyle = `rgba(${c},1)`;
      const ex = look * 1.1;
      if (kind === 1) { ctx.fillRect(-6.5 + ex, -41.5, 13, 3 * blink + 0.4); }
      else if (kind === 5) { ctx.beginPath(); ctx.arc(ex, -40.5, 4.6, 0, 6.2832); ctx.stroke(); ctx.beginPath(); ctx.arc(ex * 1.6, -40.5, 2.3 * (0.4 + 0.6 * blink), 0, 6.2832); ctx.fill(); }
      else { ctx.beginPath(); ctx.ellipse(-3.6 + ex, -40.5, 2, 2 * blink, 0, 0, 6.2832); ctx.ellipse(3.6 + ex, -40.5, 2, 2 * blink, 0, 0, 6.2832); ctx.fill(); }
      ctx.strokeStyle = line;
      if (kind === 0 || kind === 3) {                                // antenna
        const top = kind === 3 ? -49 : -48;
        ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(0, top - 6); ctx.stroke();
        const tip = 0.6 + 0.4 * Math.sin(time * 0.005 + kind), ty = top - 7;
        const tg = ctx.createRadialGradient(0, ty, 0, 0, ty, 9);
        tg.addColorStop(0, `rgba(${c},${0.8 * tip})`); tg.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(0, ty, 9, 0, 6.2832); ctx.fill();
        ctx.fillStyle = `rgba(${c},1)`; ctx.beginPath(); if (kind === 3) ctx.rect(-2, ty - 2, 4, 4); else ctx.arc(0, ty, 2.1, 0, 6.2832); ctx.fill();
      } else if (kind === 2) { ctx.beginPath(); ctx.moveTo(0, -51); ctx.lineTo(0, -58); ctx.lineTo(4, -51); ctx.stroke(); }
      else if (kind === 1) { ctx.strokeRect(-11.5, -43, 2.5, 5); ctx.strokeRect(9, -43, 2.5, 5); }
      else if (kind === 5) {                                         // a scanning dish
        const sw = Math.sin(time * 0.004) * 0.5;
        ctx.beginPath(); ctx.moveTo(0, -48); ctx.lineTo(0, -52); ctx.stroke();
        ctx.strokeStyle = `rgba(${c},0.95)`; ctx.beginPath(); ctx.arc(0, -53, 5, Math.PI * 1.1 + sw, Math.PI * 1.9 + sw); ctx.stroke();
        ctx.fillStyle = `rgba(${c},1)`; ctx.beginPath(); ctx.arc(0, -53, 1.4, 0, 6.2832); ctx.fill();
      }
      else if (kind === 4) {                                         // headset
        ctx.strokeStyle = `rgba(${c},0.95)`; ctx.beginPath(); ctx.arc(0, -42, 11, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
        ctx.fillStyle = `rgba(${c},0.95)`; ctx.beginPath(); ctx.arc(-10.5, -41, 2.2, 0, 6.2832); ctx.arc(10.5, -41, 2.2, 0, 6.2832); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-10.5, -39); ctx.quadraticCurveTo(-9, -33, -3, -33.5); ctx.stroke();
      }
      if (kind === 3) { ctx.strokeStyle = `rgba(${c},0.35)`; ctx.beginPath(); ctx.arc(0, -40.5, 8.6, 2.4, 3.9); ctx.stroke(); }
      const halo = g(lv, 5, 6.5);                                    // level 5: a halo
      if (halo > 0.02) {
        ctx.strokeStyle = `rgba(${c},${0.6 * halo})`; ctx.beginPath(); ctx.ellipse(0, -62, 8, 2.4, 0, 0, 6.2832); ctx.stroke();
        const a = time * 0.004 + kind; ctx.fillStyle = `rgba(${c},${halo})`; ctx.beginPath(); ctx.arc(Math.cos(a) * 9.5, -62 + Math.sin(a) * 2.8, 1.3, 0, 6.2832); ctx.fill();
      }
      ctx.translate(0, -bob);
      if (hov > 0.02) {
        const fl = 5 + 3 * Math.sin(time * 0.03 + kind);
        const fg = ctx.createLinearGradient(0, -14, 0, -14 + fl + 8);
        fg.addColorStop(0, `rgba(${c},${0.7 * hov})`); fg.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(-4, -14); ctx.lineTo(4, -14); ctx.lineTo(0, -14 + fl + 8); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }
}
