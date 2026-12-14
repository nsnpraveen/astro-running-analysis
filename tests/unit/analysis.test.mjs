import { test } from 'node:test';
import assert from 'node:assert/strict';
import { butterLowpass, stepPeriodFrames, ang3, analyze, ranges, cleanFrames } from '../../js/analysis.js';
import { rng, makeScenario, simulate } from '../../bench/synth.mjs';

const runner = (seed, over = {}) => {
  const r = rng(seed); let sc, sim;
  do { sc = makeScenario(r, { noise: 0.01, mode: 'treadmill', capture: { name: '8x', slow: 8, vfps: 30 }, ...over }); sim = simulate(sc, r); } while (!sim.valid);
  return { sc, sim, A: analyze(sim.frames, sim.times, { W: sim.W, H: sim.H, view: 'side', heightCm: sc.H, slow: 'auto', fps: sc.capture.vfps }) };
};
const metric = (A, k) => A.metrics.find((m) => m.key === k);

test('Butterworth keeps slow motion and removes fast jitter', () => {
  const n = 400, slow = [], fast = [];
  for (let i = 0; i < n; i++) { slow.push(Math.sin((2 * Math.PI * 2 * i) / 200)); fast.push(Math.sin((2 * Math.PI * 60 * i) / 200)); }
  const amp = (x) => Math.max(...x.slice(50, 350).map(Math.abs));
  assert.ok(amp(butterLowpass(slow, 12 / 200)) > 0.97, '2 Hz passes');
  assert.ok(amp(butterLowpass(fast, 12 / 200)) < 0.1, '60 Hz is removed');
});

test('step period found from the hip bounce', () => {
  const y = Array.from({ length: 300 }, (_, i) => 10 * Math.cos((2 * Math.PI * i) / 23.5) + 0.3 * Math.sin(i));
  assert.ok(Math.abs(stepPeriodFrames(y) - 23.5) < 0.6);
});

test('angle at a joint', () => {
  const P = new Float32Array(99);
  P.set([0, 0, 1], 0); P.set([1, 0, 1], 3); P.set([1, 1, 1], 6);
  assert.equal(Math.round(ang3(P, 0, 1, 2)), 90);
});

test('a clean simulated runner is measured accurately', () => {
  const { sim, A } = runner(11);
  assert.ok(A.ok, A.error);
  assert.equal(A.slow, 8);
  assert.ok(Math.abs(metric(A, 'cadence').value - sim.truth.cadence) < 3, 'cadence');
  assert.ok(Math.abs(metric(A, 'kneeStrike').value - sim.truth.kneeStrike) < 4, 'knee at landing');
  assert.ok(Math.abs(metric(A, 'hipExt').value - sim.truth.hipExt) < 2, 'hip extension');
  assert.ok(Math.abs(metric(A, 'lean').value - sim.truth.lean) < 1, 'trunk lean');
  assert.ok(Math.abs(metric(A, 'contact').value - sim.truth.contact) < 50, 'contact time');
  for (const m of A.metrics) assert.match(m.conf, /^(High|Medium|Low)$/);
});

test('slow-motion factor: raw high-fps files are real time', () => {
  const { A } = runner(12, { capture: { name: 'raw', slow: 1, vfps: 240 } });
  assert.ok(A.ok); assert.equal(A.slow, 1);
});

test('no runner -> clear error', () => {
  const frames = Array.from({ length: 50 }, (_, i) => ({ t: i / 30, p: null }));
  const A = analyze(frames, frames.map((f) => f.t), { W: 1280, H: 720, view: 'side', heightCm: 170, slow: 'auto', fps: 30 });
  assert.equal(A.ok, false); assert.match(A.error, /No runner/);
});

test('a runner far away gets a warning', () => {
  const { A } = runner(13, { Hpx: 120, W: 220 });
  assert.ok(A.warnings.some((w) => /small in the frame/.test(w)));
});

test('a different person half-way through is cut out', () => {
  const { sim } = runner(14);
  const frames = sim.frames.map((f, i) => {
    if (!f.p || i < sim.frames.length * 0.7) return f;
    const p = new Float32Array(f.p); for (let k = 0; k < 33; k++) { p[k * 3] = 0.1 + p[k * 3] * 0.4; p[k * 3 + 1] = 0.2 + p[k * 3 + 1] * 0.4; } return { ...f, p };
  });
  const C = cleanFrames(frames, sim.W, sim.H);
  assert.ok(C.droppedFrac > 0.2 && C.droppedFrac < 0.4);
});

test('typical ranges scale with height', () => {
  assert.ok(ranges(190).aheadCm[1] > ranges(155).aheadCm[1]);
  assert.ok(ranges(190).cadence[0] < ranges(155).cadence[0]);
});
