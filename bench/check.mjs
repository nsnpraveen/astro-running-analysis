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
process.exit(fail ? 1 : 0);
