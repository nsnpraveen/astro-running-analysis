// Cricket accuracy benchmark: synthetic batters and bowlers with known answers.
// node bench/cricket-run.mjs [--n 60] [--seed 3] [--json out.json] [--md out.md]
import { writeFileSync } from 'node:fs';
import { rng } from './synth.mjs';
import { makeBat, makeBowl } from './cricket-synth.mjs';
import { analyzeEvent } from '../js/field.js';
import { specsFor } from '../js/events.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('n', 60), seed = +arg('seed', 3);
const KINDS = [['cricket-bat', 'drive'], ['cricket-bat', 'defence'], ['cricket-bat', 'back'], ['cricket-bowl', 'pace'], ['cricket-bowl', 'spin']];
const out = {};
for (const [ev, ex] of KINDS) {
  const r = rng(seed * 1000 + ev.length * 7 + ex.length);
  const errs = {}, momentErr = []; let found = 0;
  const specs = specsFor(ev, ex);
  for (let k = 0; k < N; k++) {
    const o = arg('noise') ? { noise: +arg('noise') } : {};
    const c = ev === 'cricket-bat' ? makeBat(r, ex, o) : makeBowl(r, ex, o);
    const slow = c.cap.user || c.cap.slow === 1 ? c.cap.slow : 'auto';
    const A = analyzeEvent(ev, c.frames, c.times, { W: c.W, H: c.H, heightCm: c.heightCm, slow, fps: c.fps, camera: 'still', exercise: ex });
    if (!A.ok) continue;
    found++;
    const key = A.moments.find((m) => m.label === (ev === 'cricket-bat' ? 'Contact' : 'Release'));
    if (key) momentErr.push(Math.abs(c.times[key.frame] - (c.tContact ?? c.tRelease)) / c.cap.slow * 1000);
    for (const m of A.metrics) {
      if (c.truth[m.key] == null) continue;
      if (m.key === 'runUpSpeed' && slow === 'auto') continue;          // speed needs a known slow-motion factor
      (errs[m.key] ||= []).push(Math.abs(m.value - c.truth[m.key]));
    }
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const p90 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * 0.9)]; };
  out[`${ev}:${ex}`] = {
    found: found / N, momentMs: { mae: momentErr.reduce((a, b) => a + b, 0) / momentErr.length, p90: p90(momentErr) },
    metrics: Object.fromEntries(Object.entries(errs).map(([k, a]) => [k, { label: specs.find((s) => s.key === k).label, unit: specs.find((s) => s.key === k).unit, mae: a.reduce((x, y) => x + y, 0) / a.length, med: med(a), p90: p90(a), n: a.length }])),
  };
}
for (const [k, o] of Object.entries(out)) {
  console.log(`\n${k}  found ${(o.found * 100).toFixed(0)}%  key moment error ${o.momentMs.mae.toFixed(1)} ms (90%: ${o.momentMs.p90.toFixed(1)} ms)`);
  for (const [mk, m] of Object.entries(o.metrics)) console.log(`  ${m.label.padEnd(42)} mean ${m.mae.toFixed(2).padStart(6)} ${m.unit.padEnd(9)} 90%: ${m.p90.toFixed(2)}`);
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out, null, 1));
if (arg('md')) {
  let md = `# Cricket accuracy benchmark\n\n${N} synthetic clips per shot / delivery type (seed ${seed}), filmed side-on at 240 fps, 120 fps and 8× slow motion, with pose noise of 1% of leg length.\nMean and 90th-percentile absolute error against the known answer. Regenerate with \`node bench/cricket-run.mjs --md bench/CRICKET.md\`.\n`;
  for (const [k, o] of Object.entries(out)) {
    md += `\n## ${k.replace('cricket-', '').replace(':', ' – ')}\n\nFound in ${(o.found * 100).toFixed(0)}% of clips; key moment within ${o.momentMs.mae.toFixed(1)} ms on average.\n\n| Measurement | Mean error | 90% within |\n|---|---|---|\n`;
    for (const m of Object.values(o.metrics)) md += `| ${m.label} | ${m.mae.toFixed(1)} ${m.unit} | ${m.p90.toFixed(1)} ${m.unit} |\n`;
  }
  writeFileSync(arg('md'), md);
}
