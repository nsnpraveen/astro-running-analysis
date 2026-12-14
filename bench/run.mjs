// Benchmark: run the app's analysis on simulated runners with known answers and report errors.
// Usage: node bench/run.mjs [--n 400] [--seed 1] [--json out.json] [--md out.md]
import { rng, makeScenario, simulate } from './synth.mjs';
const IMPL = (() => { const i = process.argv.indexOf('--impl'); return i > 0 ? process.argv[i + 1] : '../js/analysis.js'; })();
const LEGACY = process.argv.includes('--legacy');
const { smoothFrames, analyze } = await import(new URL(IMPL, import.meta.url).href);

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('--n', 400), SEED = +arg('--seed', 1);

const METRICS = [
  ['cadence', 'Cadence', 'steps/min', (A) => val(A, 'cadence')],
  ['contact', 'Ground contact time', 'ms', (A) => val(A, 'contact')],
  ['kneeStrike', 'Knee bend at landing', '°', (A) => val(A, 'kneeStrike')],
  ['kneeMax', 'Max knee bend on ground', '°', (A) => val(A, 'kneeMax')],
  ['shin', 'Shin angle at landing', '°', (A) => val(A, 'shin')],
  ['aheadCm', 'Foot ahead of hip', 'cm', (A) => val(A, 'ahead')],
  ['hipExt', 'Hip extension at push-off', '°', (A) => val(A, 'hipExt')],
  ['lean', 'Forward trunk lean', '°', (A) => val(A, 'lean')],
  ['osc', 'Vertical bounce', 'cm', (A) => val(A, 'osc')],
];
function val(A, key) { const m = A.metrics && A.metrics.find((x) => x.key === key); return m && Number.isFinite(m.value) ? m.value : null; }

const r = rng(SEED);
const rows = [];
for (let i = 0; i < N; i++) {
  // draw runners until one is physically possible (swing foot clears the ground)
  let sc, sim;
  do { sc = makeScenario(r); sim = simulate(sc, r); } while (!sim.valid);
  let A;
  const opts = { W: sim.W, H: sim.H, view: 'side', heightCm: sc.H + sc.heightErr, slow: 'auto', fps: sc.capture.vfps };
  try { A = LEGACY ? analyze(smoothFrames(sim.frames, sim.W, sim.H, 1), sim.times, opts) : analyze(sim.frames, sim.times, opts); }
  catch (e) { A = { ok: false, error: String(e) }; }
  const row = { sc, truth: sim.truth, ok: !!A.ok, slowOk: A.ok && A.slow === sim.truth.slow, err: {} };
  for (const [k, , , get] of METRICS) {
    const est = A.ok ? get(A) : null;
    row.err[k] = est == null ? null : est - sim.truth[k];
  }
  const st = A.ok && A.metrics.find((m) => m.key === 'strike');
  row.strikeOk = st ? st.text === sim.truth.strike : null;
  row.conf = {}; if (A.ok) for (const m of A.metrics) row.conf[m.key] = m.conf;
  rows.push(row);
}

const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : NaN; };
function summary(sel) {
  const out = {};
  for (const [k, label, unit] of METRICS) {
    const e = sel.map((r) => r.err[k]).filter((x) => x != null);
    const ae = e.map(Math.abs);
    out[k] = { label, unit, n: e.length, missing: 1 - e.length / sel.length, mae: ae.reduce((a, b) => a + b, 0) / (ae.length || 1), p90: q(ae, 0.9), bias: e.reduce((a, b) => a + b, 0) / (e.length || 1) };
  }
  out.slowOk = sel.filter((r) => r.slowOk).length / sel.length;
  out.strikeOk = sel.filter((r) => r.strikeOk).length / (sel.filter((r) => r.strikeOk != null).length || 1);
  out.ok = sel.filter((r) => r.ok).length / sel.length;
  return out;
}
const all = summary(rows);
const byNoise = {}; for (const n of [0, 0.01, 0.02, 0.03]) byNoise[n] = summary(rows.filter((r) => r.sc.noise === n));
const byCap = {}; for (const c of [...new Set(rows.map((r) => r.sc.capture.name))]) byCap[c] = summary(rows.filter((r) => r.sc.capture.name === c));

const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const pct = (x) => (Number.isFinite(x) ? Math.round(x * 100) + '%' : '–');
let md = `# Analysis benchmark\n\n${N} simulated runners (seed ${SEED}): height 150–195 cm with varied leg length, cadence 152–190, contact 190–330 ms, ` +
  `treadmill and overground, four capture setups, landmark jitter 0–3% of leg length, 3% dropped frames, 1% outlier points.\n\n`;
md += `Analysis succeeded: ${pct(all.ok)} · slow-motion factor detected correctly: ${pct(all.slowOk)} · foot strike type correct: ${pct(all.strikeOk)}\n\n`;
md += `| Metric | Mean abs error | 90% of runs within | Bias | Missing |\n|---|---|---|---|---|\n`;
for (const [k] of METRICS) { const m = all[k]; md += `| ${m.label} | ${f(m.mae)} ${m.unit} | ${f(m.p90)} ${m.unit} | ${f(m.bias)} | ${pct(m.missing)} |\n`; }
md += `\n## Mean abs error by landmark jitter\n\n| Metric | 0% | 1% | 2% | 3% |\n|---|---|---|---|---|\n`;
for (const [k] of METRICS) md += `| ${all[k].label} (${all[k].unit}) | ${[0, 0.01, 0.02, 0.03].map((n) => f(byNoise[n][k].mae)).join(' | ')} |\n`;
md += `\n## Mean abs error by capture setup\n\n| Metric | ${Object.keys(byCap).join(' | ')} |\n|---|${Object.keys(byCap).map(() => '---').join('|')}|\n`;
for (const [k] of METRICS) md += `| ${all[k].label} (${all[k].unit}) | ${Object.values(byCap).map((s) => f(s[k].mae)).join(' | ')} |\n`;
md += `| Slow-motion factor correct | ${Object.values(byCap).map((s) => pct(s.slowOk)).join(' | ')} |\n`;

// confidence calibration: mean abs error by label
const keyMap = { aheadCm: 'ahead' };
md += `\n## Mean abs error by confidence label\n\n| Metric | High | Medium | Low |\n|---|---|---|---|\n`;
for (const [k, label, unit] of METRICS) {
  const mk = keyMap[k] || k;
  const cell = (c) => { const e = rows.filter((r) => r.conf && r.conf[mk] === c && r.err[k] != null).map((r) => Math.abs(r.err[k])); return e.length ? `${f(e.reduce((a, b) => a + b, 0) / e.length)} (${e.length})` : '–'; };
  md += `| ${label} (${unit}) | ${cell('High')} | ${cell('Medium')} | ${cell('Low')} |\n`;
}
if (arg('--md')) (await import('node:fs')).writeFileSync(arg('--md'), md);
if (arg('--json')) (await import('node:fs')).writeFileSync(arg('--json'), JSON.stringify({ all, byNoise, byCap }, null, 1));
console.log(md);
