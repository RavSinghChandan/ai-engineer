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
      const sx = W - e.charX, sy = base - bandH * (0.08 + 0.7 * g(p, 0, 0.92));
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

    // ── the character: a spark that hatches, learns to walk, grows up, hovers ──
    // (phones have no empty margin for it, so there it stays out of the way)
    if (!small) {
      const gr = g(p, 0, 1);
      const s = (bandH / 300) * (0.95 + 1.35 * gr);
      const cx = e.charX;   // it stays in the margin and walks on the spot while the world scrolls by
      const hov = g(p, 0.8, 0.95);
      const lift = hov * 12 * s + Math.sin(time * 0.003) * 1.6 * hov * s;
      const body = g(p, 0.05, 0.16);
      const walk = Math.sin(phase) * 4;
      const c = pal(0.45 + p * 0.5);
      ctx.save();
      ctx.translate(cx, ground - 1 - lift); ctx.scale(s, s);
      ctx.lineWidth = 1.5 / s * (dark ? 1 : 1.1);
      const line = `rgba(${dark ? '255,255,255' : '14,22,14'},0.72)`;
      const fill = `rgba(${dark ? '255,255,255' : '14,22,14'},0.07)`;
      // soft shadow on the ground
      ctx.fillStyle = `rgba(${ink},${0.12 * (1 - hov * 0.6)})`; ctx.beginPath(); ctx.ellipse(0, lift / s + 1, 10 - hov * 3, 2.2, 0, 0, 6.2832); ctx.fill();

      // the spark it hatches from
      const orb = 1 - body;
      if (orb > 0.02) {
        const pulse = 1 + 0.12 * Math.sin(time * 0.006);
        const gg = ctx.createRadialGradient(0, -9, 0, 0, -9, 20 * pulse);
        gg.addColorStop(0, `rgba(${c},${0.55 * orb})`); gg.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, -9, 20 * pulse, 0, 6.2832); ctx.fill();
        ctx.fillStyle = `rgba(${c},${0.9 * orb})`; ctx.beginPath(); ctx.arc(0, -9, 6.5, 0, 6.2832); ctx.fill();
        ctx.fillStyle = `rgba(0,0,0,${0.7 * orb})`; ctx.beginPath(); ctx.arc(-2.2, -9.6, 1.1, 0, 6.2832); ctx.arc(2.2, -9.6, 1.1, 0, 6.2832); ctx.fill();
      }
      if (body > 0.02) {
        ctx.globalAlpha = master * body;
        const legA = g(p, 0.1, 0.22) * (1 - hov * 0.8);
        // legs: they only swing while you scroll
        ctx.strokeStyle = line;
        if (legA > 0.02) {
          ctx.globalAlpha = master * body * legA;
          ctx.beginPath();
          ctx.moveTo(-3.5, -14); ctx.lineTo(-4.5 + walk, -2); ctx.lineTo(-1 + walk, -1);
          ctx.moveTo(3.5, -14); ctx.lineTo(4.5 - walk, -2); ctx.lineTo(8 - walk, -1);
          ctx.stroke();
          ctx.globalAlpha = master * body;
        }
        // arms (a tool in the right hand while it builds, a wave at the end)
        const armA = g(p, 0.22, 0.36);
        if (armA > 0.02) {
          ctx.globalAlpha = master * body * armA;
          const wave = g(p, 0.86, 0.95) * Math.sin(time * 0.008);
          ctx.beginPath();
          ctx.moveTo(-7, -29); ctx.lineTo(-12, -20 - walk * 0.4);
          ctx.moveTo(7, -29); ctx.lineTo(12 + wave * 3, -22 - hov * 9 + wave * 4 - walk * 0.4 * (1 - hov));
          ctx.stroke();
          const build = g(p, 0.3, 0.45) * (1 - g(p, 0.72, 0.82));
          if (build > 0.02) {
            for (let k = 0; k < 3; k++) {
              const a = time * 0.008 + k * 2.1, rr = 3 + (time * 0.01 + k * 4) % 7;
              ctx.fillStyle = `rgba(${pal(0.1 + k * 0.2)},${0.7 * build * (1 - rr / 11)})`;
              ctx.beginPath(); ctx.arc(12 + Math.cos(a) * rr * 0.6, -21 + Math.sin(a) * rr * 0.6, 1.2, 0, 6.2832); ctx.fill();
            }
          }
          ctx.globalAlpha = master * body;
        }
        // torso
        ctx.fillStyle = fill; ctx.strokeStyle = line;
        ctx.beginPath(); ctx.roundRect(-7, -31, 14, 17, 4); ctx.fill(); ctx.stroke();
        const sh = g(p, 0.55, 0.7);   // a shield on its chest: it learned to protect
        if (sh > 0.02) {
          ctx.strokeStyle = `rgba(${c},${0.8 * sh})`; ctx.beginPath();
          ctx.moveTo(0, -28.5); ctx.lineTo(4, -26.5); ctx.lineTo(3.2, -21); ctx.lineTo(0, -18.8); ctx.lineTo(-3.2, -21); ctx.lineTo(-4, -26.5); ctx.closePath(); ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${c},0.9)`; ctx.beginPath(); ctx.arc(0, -22, 1.8, 0, 6.2832); ctx.fill();
        }
        // head
        ctx.fillStyle = fill; ctx.strokeStyle = line;
        ctx.beginPath(); ctx.roundRect(-9, -48, 18, 15, 5); ctx.fill(); ctx.stroke();
        const blink = (time % 4200) < 140 ? 0.15 : 1;
        ctx.fillStyle = `rgba(${c},1)`;
        ctx.beginPath(); ctx.ellipse(-3.6, -40.5, 2, 2 * blink, 0, 0, 6.2832); ctx.ellipse(3.6, -40.5, 2, 2 * blink, 0, 0, 6.2832); ctx.fill();
        // antenna with a glowing tip
        ctx.strokeStyle = line; ctx.beginPath(); ctx.moveTo(0, -48); ctx.lineTo(0, -54); ctx.stroke();
        const tip = 0.6 + 0.4 * Math.sin(time * 0.005);
        const tg = ctx.createRadialGradient(0, -55, 0, 0, -55, 9);
        tg.addColorStop(0, `rgba(${c},${0.8 * tip})`); tg.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(0, -55, 9, 0, 6.2832); ctx.fill();
        ctx.fillStyle = `rgba(${c},1)`; ctx.beginPath(); ctx.arc(0, -55, 2.1, 0, 6.2832); ctx.fill();
        // thrusters when it hovers
        if (hov > 0.02) {
          const fl = 5 + 3 * Math.sin(time * 0.03);
          const fg = ctx.createLinearGradient(0, -14, 0, -14 + fl + 8);
          fg.addColorStop(0, `rgba(${c},${0.7 * hov})`); fg.addColorStop(1, `rgba(${c},0)`);
          ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(-4, -14); ctx.lineTo(4, -14); ctx.lineTo(0, -14 + fl + 8); ctx.closePath(); ctx.fill();
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }
}
