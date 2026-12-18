/**
 * One sparkling word per milestone of the AI story, so the pictures are readable.
 * A small glass pill under the nav: nine dots (the nine steps) and the current word.
 * When the team reaches a new milestone the word pops in with a burst of sparkles,
 * then the pill settles down so it never gets in the way of the page.
 */
export const STORY_WORDS = ['Curious', 'Learning', 'Working', 'Skilled', 'Sharing', 'Reasoning', 'Connected', 'Trusted', 'Wow'];

const CSS = `
.sw{position:fixed;top:66px;left:50%;z-index:60;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:5px;
  padding:7px 16px 8px;border-radius:999px;transform:translateX(-50%) scale(.86);transform-origin:50% 0;opacity:0;
  transition:opacity .5s,transform .6s cubic-bezier(.2,.9,.3,1.2);background:rgba(8,10,8,.62);border:1px solid rgba(255,255,255,.14);
  -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 6px 24px -8px rgba(0,0,0,.6)}
.sw.light{background:rgba(255,255,255,.72);border-color:rgba(0,0,0,.1);box-shadow:0 6px 24px -10px rgba(0,0,0,.25)}
.sw.on{opacity:.82}
.sw.pop{opacity:1;transform:translateX(-50%) scale(1.22)}
.sw-word{position:relative;font:800 17px/1 'Space Grotesk','Inter',system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;white-space:nowrap;
  padding:2px 4px;background:linear-gradient(100deg,#6EC63A,#2dd4bf,#60a5fa,#a78bfa,#f472b6,#fbbf24,#6EC63A);background-size:300% 100%;
  -webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:sw-flow 4s linear infinite}
.sw.light .sw-word{filter:saturate(1.25) brightness(.8)}
.sw-dots{display:flex;gap:5px}
.sw-dots i{width:5px;height:5px;border-radius:50%;background:rgba(128,128,128,.45);transition:background .3s,transform .3s}
.sw-dots i.done{background:rgba(110,198,58,.85)}
.sw-dots i.now{background:#fff;transform:scale(1.5);box-shadow:0 0 8px 2px rgba(110,198,58,.9)}
.sw.light .sw-dots i.now{background:#1F7A0B}
.sw-st{position:absolute;color:#fff;font-size:11px;line-height:1;opacity:0;animation:sw-tw 1.8s ease-in-out infinite;text-shadow:0 0 6px rgba(110,198,58,.95),0 0 12px rgba(96,165,250,.8)}
.sw.light .sw-st{color:#1F7A0B}
.sw-b{position:absolute;left:50%;top:40%;width:5px;height:5px;margin:-2.5px;border-radius:50%;opacity:0;pointer-events:none}
.sw.pop .sw-b{animation:sw-burst .95s ease-out forwards}
@keyframes sw-flow{to{background-position:300% 0}}
@keyframes sw-tw{0%,100%{opacity:0;transform:scale(.3) rotate(0)}50%{opacity:1;transform:scale(1.15) rotate(45deg)}}
@keyframes sw-burst{0%{opacity:1;transform:translate(0,0) scale(1.2)}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.2)}}
@media (max-width:760px){.sw{top:64px;padding:6px 14px 7px}.sw-word{font-size:15px}}
@media (prefers-reduced-motion:reduce){.sw-word,.sw-st{animation:none}.sw-st{opacity:.9}.sw.pop .sw-b{animation:none}.sw{transition:none}}
`;

export function createStoryWord() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'sw';
  root.setAttribute('aria-hidden', 'true');
  const word = document.createElement('div'); word.className = 'sw-word';
  const label = document.createElement('span'); word.appendChild(label);
  const dots = document.createElement('div'); dots.className = 'sw-dots';
  const dotEls = STORY_WORDS.map(() => { const d = document.createElement('i'); dots.appendChild(d); return d; });
  // twinkling stars around the word and a burst of sparks for each new milestone
  [[-12, -9], [100, -10], [-4, 14], [92, 15], [48, -13]].map(([x, y], k) => {
    const s = document.createElement('span'); s.className = 'sw-st'; s.textContent = '✦';
    s.style.left = x + (k % 2 ? '%' : 'px'); s.style.top = y + 'px'; s.style.animationDelay = (k * 0.37) + 's';
    word.appendChild(s);
  });
  const sparks: HTMLElement[] = [];
  const hues = ['#6EC63A', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6', '#fbbf24'];
  for (let k = 0; k < 14; k++) {
    const b = document.createElement('span'); b.className = 'sw-b';
    const a = k / 14 * Math.PI * 2, r = 34 + (k % 3) * 14;
    b.style.setProperty('--dx', Math.cos(a) * r * 1.5 + 'px'); b.style.setProperty('--dy', Math.sin(a) * r * 0.8 + 'px');
    b.style.background = hues[k % hues.length]; b.style.boxShadow = `0 0 8px 2px ${hues[k % hues.length]}`;
    root.appendChild(b); sparks.push(b);
  }
  root.append(word, dots);
  document.body.appendChild(root);

  let shown = -1, settle = 0;
  return {
    /** level 0..8 from the story, whether the backdrop is on screen, and the theme */
    update(level: number, visible: boolean, dark: boolean) {
      const idx = level >= 7.8 ? 8 : Math.max(0, Math.min(7, Math.floor(level + 0.0001)));
      root.classList.toggle('light', !dark);
      if (!visible) { root.classList.remove('on', 'pop'); return; }
      if (idx !== shown) {
        shown = idx;
        label.textContent = STORY_WORDS[idx] + (idx === 8 ? '!' : '');
        dotEls.forEach((d, i) => { d.className = i < idx ? 'done' : i === idx ? 'now' : ''; });
        root.classList.remove('pop'); void root.offsetWidth;       // restart the burst
        root.classList.add('on', 'pop');
        clearTimeout(settle); settle = window.setTimeout(() => root.classList.remove('pop'), 2600);
      } else if (!root.classList.contains('on')) root.classList.add('on');
    },
    destroy() { root.remove(); style.remove(); clearTimeout(settle); },
  };
}
