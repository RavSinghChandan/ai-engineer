/**
 * The team of AIs that stand in the empty margins left and right of the page.
 *
 * Five small AIs talk in symbols and get bigger and better with every section the
 * visitor scrolls through. Nothing else is drawn: no landscape, no sky, no network.
 * It is drawn by nn-bg.ts into a fixed canvas that sits above the page but only
 * ever paints inside the side margins, so it never covers content.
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

export class AiStory {
  /** where the captions beside the two groups go (read by nn-bg.ts every frame) */
  anchor = { lx: 0, rx: 0, y: 0 };

  draw(e: StoryEnv) {
    const { ctx, H, small, dark } = e;
    // the characters stand on this line, above the page's fixed buttons
    const base = H - (small ? 46 : 68);
    const bandH = Math.min(H * 0.36, small ? 190 : 310);
    const u = bandH / 300;
    const ink = dark ? '255,255,255' : '14,22,14';
    if (e.rowMode || e.charX < 56) return;     // no empty margin (phones, tablets): nothing is drawn over the content
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    this.team(e, base, u, dark ? 1 : 0.92, ink);
    ctx.restore();
  }

  // ───────────────────────── the team ─────────────────────────
  private lastFloor = -1;
  private burstT = -1e9;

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
