// Regression gate for CI: run the benchmark and fail if any metric's error grows past its limit.
// Limits sit a little above today's results (bench/RESULTS.md), so a change that makes the maths worse fails.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const out = '/tmp/astro-bench.json';
execFileSync(process.execPath, [new URL('./run.mjs', import.meta.url).pathname, '--n', '200', '--seed', '7', '--json', out], { stdio: 'ignore' });
const { all } = JSON.parse(readFileSync(out, 'utf8'));
const LIMITS = { // mean absolute error
  cadence: 4, contact: 35, kneeStrike: 3.5, kneeMax: 2.5, shin: 4, aheadCm: 4.5, hipExt: 1.5, lean: 0.5, osc: 0.8,
};
let fail = false;
for (const [k, lim] of Object.entries(LIMITS)) {
  const m = all[k]; const ok = m.mae <= lim && m.missing <= 0.05;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${m.label.padEnd(28)} ${m.mae.toFixed(2).padStart(6)} ${m.unit} (limit ${lim}), missing ${(m.missing * 100).toFixed(0)}%`);
  if (!ok) fail = true;
}
if (all.slowOk < 0.97) { console.log(`FAIL slow-motion factor correct ${(all.slowOk * 100).toFixed(0)}% (limit 97%)`); fail = true; }

// cricket: synthetic batters and bowlers (bench/cricket-run.mjs)
const cout = '/tmp/astro-cricket.json';
execFileSync(process.execPath, [new URL('./cricket-run.mjs', import.meta.url).pathname, '--n', '40', '--seed', '3', '--json', cout], { stdio: 'ignore' });
const CR = JSON.parse(readFileSync(cout, 'utf8'));
const CLIM = {
  'cricket-bat': { stanceWidth: 1, stanceKnee: 1, backlift: 2, stride: 2, frontKnee: 2.5, headOverFoot: 2, trunk: 1.5, handsPad: 3, backStep: 2, backKnee: 2.5 },
  'cricket-bowl': { stride: 4, ffcKnee: 5, relKnee: 4, kneeCollapse: 6, armAngle: 15, trunk: 4, releaseHeight: 4, runUpSpeed: 0.15 },
};
for (const [k, o] of Object.entries(CR)) {
  const lim = CLIM[k.split(':')[0]];
  if (o.found < 0.9) { console.log(`FAIL ${k} found in ${(o.found * 100).toFixed(0)}% of clips (limit 90%)`); fail = true; }
  for (const [mk, m] of Object.entries(o.metrics)) {
    const ok = m.mae <= lim[mk];
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${(k + ' ' + m.label).padEnd(58)} ${m.mae.toFixed(2).padStart(6)} ${m.unit} (limit ${lim[mk]})`);
    if (!ok) fail = true;
  }
}
process.exit(fail ? 1 : 0);
