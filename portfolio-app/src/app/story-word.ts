/**
 * Captions for the story, one beside each group: the team on the left says what
 * the AIs are doing and becoming, the world on the right says what changes
 * around them. One or two words per milestone. They pop in with a burst of
 * sparkles, then settle down so the page stays readable.
 */
export const TEAM_WORDS = ['AI wakes up', 'Learns to walk', 'Lends a hand', 'Finds its role', 'Teams up', 'Earns trust', 'Takes flight', 'Grows wings', 'Changes everything'];
export const WORLD_WORDS = ['Quiet village', 'Clean energy', 'Smart farms', 'Talking buildings', 'Drones fly', 'Thinking trees', 'Smart city', 'New sunrise', 'A new world'];

const CSS = `
.sc{position:fixed;left:0;top:0;z-index:60;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:2px;
  padding:6px 14px 7px;border-radius:14px;opacity:0;will-change:transform;
  background:rgba(8,10,8,.66);border:1px solid rgba(255,255,255,.14);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);
  box-shadow:0 6px 24px -8px rgba(0,0,0,.6);transition:opacity .45s}
.sc.light{background:rgba(255,255,255,.78);border-color:rgba(0,0,0,.1);box-shadow:0 6px 24px -10px rgba(0,0,0,.25)}
.sc.on{opacity:.85}
.sc.pop{opacity:1}
.sc-in{display:flex;flex-direction:column;align-items:center;gap:2px;transform:scale(.9);transition:transform .6s cubic-bezier(.2,.9,.3,1.2)}
.sc.pop .sc-in{transform:scale(1.2)}
.sc-k{font:800 9px/1 system-ui,-apple-system,sans-serif;letter-spacing:.22em;text-transform:uppercase;color:rgba(255,255,255,.6)}
.sc.light .sc-k{color:rgba(0,0,0,.55)}
.sc-w{position:relative;font:800 16px/1.15 'Space Grotesk','Inter',system-ui,sans-serif;letter-spacing:.04em;white-space:nowrap;padding:1px 3px;
  background:linear-gradient(100deg,#6EC63A,#2dd4bf,#60a5fa,#a78bfa,#f472b6,#fbbf24,#6EC63A);background-size:300% 100%;
  -webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:sc-flow 4s linear infinite}
.sc.light .sc-w{filter:saturate(1.25) brightness(.8)}
.sc-st{position:absolute;color:#fff;font-size:11px;line-height:1;opacity:0;animation:sc-tw 1.8s ease-in-out infinite;text-shadow:0 0 6px rgba(110,198,58,.95),0 0 12px rgba(96,165,250,.8);-webkit-text-fill-color:#fff}
.sc.light .sc-st{color:#1F7A0B;-webkit-text-fill-color:#1F7A0B}
.sc-b{position:absolute;left:50%;top:50%;width:5px;height:5px;margin:-2.5px;border-radius:50%;opacity:0}
.sc.pop .sc-b{animation:sc-burst .95s ease-out forwards}
@keyframes sc-flow{to{background-position:300% 0}}
@keyframes sc-tw{0%,100%{opacity:0;transform:scale(.3) rotate(0)}50%{opacity:1;transform:scale(1.15) rotate(45deg)}}
@keyframes sc-burst{0%{opacity:1;transform:translate(0,0) scale(1.2)}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.2)}}
@media (max-width:760px){.sc.on{opacity:.62}.sc.pop{opacity:1}.sc{padding:5px 11px 6px}.sc-w{font-size:13.5px}.sc-k{font-size:8px}}
@media (prefers-reduced-motion:reduce){.sc-w,.sc-st{animation:none}.sc-st{opacity:.9}.sc.pop .sc-b{animation:none}.sc,.sc-in{transition:none}}
`;

function makeCaption(kicker: string, words: string[], css: HTMLStyleElement) {
  void css;
  const root = document.createElement('div');
  root.className = 'sc'; root.setAttribute('aria-hidden', 'true');
  const inner = document.createElement('div'); inner.className = 'sc-in';
  const k = document.createElement('div'); k.className = 'sc-k'; k.textContent = kicker;
  const w = document.createElement('div'); w.className = 'sc-w';
  const label = document.createElement('span'); w.appendChild(label);
  [[-14, 0], [102, -2], [-8, 13], [96, 13], [48, 15]].forEach(([x, y], i) => {
    const s = document.createElement('span'); s.className = 'sc-st'; s.textContent = '✦';
    s.style.left = x + (i % 2 ? '%' : 'px'); s.style.top = y + 'px'; s.style.animationDelay = (i * 0.37) + 's';
    w.appendChild(s);
  });
  inner.append(k, w);
  const hues = ['#6EC63A', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6', '#fbbf24'];
  for (let i = 0; i < 14; i++) {
    const b = document.createElement('span'); b.className = 'sc-b';
    const a = i / 14 * Math.PI * 2, r = 30 + (i % 3) * 12;
    b.style.setProperty('--dx', Math.cos(a) * r * 1.5 + 'px'); b.style.setProperty('--dy', Math.sin(a) * r * 0.8 + 'px');
    b.style.background = hues[i % hues.length]; b.style.boxShadow = `0 0 8px 2px ${hues[i % hues.length]}`;
    root.appendChild(b);
  }
  root.appendChild(inner);
  document.body.appendChild(root);
  let shown = -1, settle = 0;
  return {
    root,
    set(idx: number, visible: boolean, dark: boolean) {
      root.classList.toggle('light', !dark);
      if (!visible) { root.classList.remove('on', 'pop'); shown = -1; return; }
      if (idx !== shown) {
        shown = idx;
        label.textContent = words[idx];
        root.classList.remove('pop'); void root.offsetWidth;        // restart the burst
        root.classList.add('on', 'pop');
        clearTimeout(settle); settle = window.setTimeout(() => root.classList.remove('pop'), 2800);
      } else if (!root.classList.contains('on')) root.classList.add('on');
    },
    place(cx: number, bottom: number, W: number) {
      const w = root.offsetWidth * (root.classList.contains('pop') ? 1.12 : 1), h = root.offsetHeight;
      const x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, cx));
      root.style.transform = `translate(${Math.round(x - root.offsetWidth / 2)}px, ${Math.round(bottom - h)}px)`;
    },
    destroy() { root.remove(); clearTimeout(settle); },
  };
}

export function createStoryWord() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const left = makeCaption('The team', TEAM_WORDS, style);
  const right = makeCaption('The world', WORLD_WORDS, style);
  return {
    /** level 0..8 from the story, where the two groups stand, whether the backdrop is on screen, and the theme */
    update(level: number, a: { lx: number; rx: number; y: number }, W: number, visible: boolean, dark: boolean) {
      const idx = level >= 7.8 ? 8 : Math.max(0, Math.min(7, Math.floor(level + 0.0001)));
      left.set(idx, visible, dark); right.set(idx, visible, dark);
      if (visible) { left.place(a.lx, a.y, W); right.place(a.rx, a.y, W); }
    },
    destroy() { left.destroy(); right.destroy(); style.remove(); },
  };
}
