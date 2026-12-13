#!/usr/bin/env node
/**
 * Fails the build when a value that lives in src/app/profile.json is typed into the source again.
 * The portfolio is data-driven: the email, phone, handles, product URLs and every product number
 * (tests, agents, languages, latency, cost) are written once, in profile.json, and read from there.
 *
 *   node scripts/check-hardcoded.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'src/app');
const p = JSON.parse(readFileSync(join(APP, 'profile.json'), 'utf8'));
const f = p.facts;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const host = u => u.replace(/^https?:\/\//, '').replace(/\/$/, '');

// [label, regex, which files]   (ts = *.ts, html = *.html)
const RULES = [
  ['email',            new RegExp(esc(p.person.email), 'i'), ['ts', 'html']],
  ['phone',            new RegExp(esc(p.person.phone) + '|' + esc(p.person.phoneHref)), ['ts', 'html']],
  ['linkedin URL',     new RegExp(esc(p.links.linkedin.replace(/\/$/, ''))), ['ts', 'html']],
  ['github handle',    new RegExp('github\\.com/' + esc(p.links.githubHandle) + '(?![\\w/-])', 'i'), ['ts', 'html']],
  ...p.products.map(x => [`product URL ${host(x.url)}`, new RegExp(esc(host(x.url)), 'i'), ['ts', 'html']]),
  ['test total',       new RegExp(`\\b${f.tests.aura + f.tests.bench}\\b`), ['ts']],
  ['Aura test count',  new RegExp(`\\b${f.tests.aura}\\b`), ['ts']],
  ['Bench test count', new RegExp(`\\b${f.tests.bench}\\b`), ['ts']],
  ['cost per analysis', new RegExp(esc(f.costPerAnalysis)), ['ts', 'html']],
  ['latency before',   new RegExp(`\\b${f.latency.beforeSeconds} ?s(econds)?\\b`), ['ts', 'html']],
];

const files = readdirSync(APP).filter(n => /\.(ts|html)$/.test(n) && !/\.spec\.ts$/.test(n));
const found = [];
for (const name of files) {
  const kind = name.endsWith('.html') ? 'html' : 'ts';
  const lines = readFileSync(join(APP, name), 'utf8').split('\n');
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/**') || t.startsWith('<!--')) return;
    const numericOk = /^(app|chat\.service|proof-viz)\.ts$/.test(name);
    if (/\bd="[^"]*"|\bpoints="[^"]*"|\bviewBox=|<path\b/.test(line) && !/@|mailto/.test(line)) return; // SVG geometry
    for (const [label, re, kinds] of RULES) {
      if (/^(test total|Aura test count|Bench test count|latency before)$/.test(label) && !numericOk) continue;
      // A pull request number can equal a test count, so PR links are not scanned for numbers.
      const text = /^(test total|Aura test count|Bench test count)$/.test(label)
        ? line.replace(/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g, '') : line;
      if (kinds.includes(kind) && re.test(text)) found.push(`${name}:${i + 1}  ${label}  ->  ${t.slice(0, 110)}`);
    }
  });
}
if (found.length) {
  console.error(`hardcoded values that belong in profile.json (${found.length}):\n  ` + found.join('\n  '));
  process.exit(1);
}
console.log(`no hardcoded profile values in ${files.length} source files`);
