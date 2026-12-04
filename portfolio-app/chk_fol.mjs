import { chromium } from 'playwright';
import fs from 'fs';
const dir='/private/tmp/claude-501/-Users-chandankumar-Desktop-workspace-ai-engineer/9fcbab28-1d76-454d-a5d1-49f4056205f4/scratchpad/folmaps/';
const meta=JSON.parse(fs.readFileSync(dir+'meta.json'));
const files=Object.keys(meta).filter(k=>meta[k].length==2);
const b = await chromium.launch(); const ctx = await b.newContext();
// block all network so CDN scripts fail: serve local copies? folium loads leaflet from CDN -> need network
const out={};
for (const f of files) {
  const p = await ctx.newPage(); const errs=[];
  p.on('pageerror', e=>errs.push(String(e.message).slice(0,120)));
  await p.goto('file://'+dir+f, { waitUntil:'load', timeout:30000 }).catch(e=>errs.push('GOTO '+e.message.slice(0,60)));
  await p.waitForTimeout(150);
  const rendered = await p.evaluate(()=>{ const d=document.querySelector('.folium-map'); return !!(d && d.querySelector('.leaflet-pane')); }).catch(()=>false);
  out[f]={errs,rendered}; await p.close();
}
await b.close();
fs.writeFileSync(dir+'js.json',JSON.stringify(out));
const base=Object.entries(out).filter(([f,v])=>v.rendered).length;
console.log('maps',files.length,'rendered ok',base);
const bad=Object.entries(out).filter(([f,v])=>!v.rendered||v.errs.length);
console.log('with problems',bad.length);
const by={};
for (const [f,v] of bad){ const [bn,hn]=f.replace('.html','').split('__'); (by[bn]??=[]).push(hn+(v.rendered?'':'(norender)')); }
for (const k of Object.keys(by)) console.log(k, by[k].join(','));
