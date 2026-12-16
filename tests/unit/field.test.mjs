import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare, analyzeEvent } from '../../js/field.js';
import { EVENTS } from '../../js/events.js';
import { buildFieldMistakes, buildFieldStrengths } from '../../js/coach.js';
import { rng, makeScenario, simulate } from '../../bench/synth.mjs';

const clip = (seed, over) => { const r = rng(seed); let sc, sim; do { sc = makeScenario(r, { noise: 0.01, ...over }); sim = simulate(sc, r); } while (!sim.valid); return { sc, sim }; };

test('every event has a guide and complete metric specs', () => {
  assert.equal(EVENTS.length, 21);
  for (const e of EVENTS) {
    assert.ok(e.guide.camera.length && e.guide.athlete.length && e.guide.clip.length, e.id);
    assert.ok(e.group && e.name && e.blurb, e.id);
    for (const m of [...(e.metrics || []), ...(e.exercises || []).flatMap((x) => x.metrics)]) {
      assert.ok(m.key && m.label && m.unit && m.info && m.j, `${e.id}.${m.key}`);
      for (const side of ['low', 'high']) if (m[side]) assert.ok(m[side].t && m[side].why && m[side].fix && m[side].drill, `${e.id}.${m.key}.${side}`);
    }
  }
});

test('slow motion from the flight parabola (jumps)', () => {
  const { sc, sim } = clip(21, { capture: { name: '8x', slow: 8, vfps: 30 }, mode: 'treadmill' });
  const F = prepare(sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 30, family: 'jump' });
  assert.equal(F.slowSource, 'flight'); assert.equal(F.slow, 8);
});

test('throws never use flight physics; 50+ fps files are real time', () => {
  const { sc, sim } = clip(22, { capture: { name: '8x', slow: 8, vfps: 30 } });
  const F = prepare(sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 30, family: 'throw' });
  assert.equal(F.slowSource, 'guess');
  const G = prepare(sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 60, family: 'jump' });
  assert.equal(G.slow, 1);
});

const bounding = { capture: { name: 'raw', slow: 1, vfps: 240 }, mode: 'treadmill', cadence: 150, step: 0.4, contact: 0.12 };

test('a running stride is not a long jump', () => {
  const { sc, sim } = clip(23, { capture: { name: 'raw', slow: 1, vfps: 240 }, mode: 'treadmill', cadence: 185, step: 60 / 185, contact: 0.24 });
  const A = analyzeEvent('long-jump', sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 240, camera: 'still' });
  assert.equal(A.ok, false); assert.match(A.error, /tap the athlete/);
});

test('arms that barely move are not a throw', () => {
  const { sc, sim } = clip(25, { capture: { name: 'raw', slow: 1, vfps: 240 }, mode: 'treadmill' });
  const A = analyzeEvent('shot-put', sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 240, camera: 'still' });
  assert.equal(A.ok, false); assert.match(A.error, /No throw release/);
});

test('field results: moments, Beta confidence, coaching entries', () => {
  const { sc, sim } = clip(23, bounding);
  for (const id of ['long-jump', 'hurdles', 'high-jump']) {
    const A = analyzeEvent(id, sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 240, camera: 'still' });
    assert.ok(A.ok, `${id}: ${A.error}`);
    assert.ok(A.moments.length >= 1);
    for (const m of A.metrics) assert.match(m.conf, /^(Medium|Low)$/);
    for (const mk of buildFieldMistakes(A, id)) assert.ok(mk.t && mk.fix && mk.drill && mk.frame != null);
    buildFieldStrengths(A, id);
  }
});

test('a moving camera drops speeds and travel angles', () => {
  const { sc, sim } = clip(24, bounding);
  const A = analyzeEvent('long-jump', sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 'auto', fps: 240, camera: 'moving' });
  assert.ok(A.ok);
  assert.ok(!A.metrics.some((m) => m.key === 'approach' || m.key === 'takeoffAngle'));
  assert.ok(A.warnings.some((w) => /camera followed/.test(w)));
});

test('weights: reps and squat depth from a synthetic set', async () => {
  const W = 1280, H = 720, frames = [], times = [];
  for (let i = 0; i < 270; i++) {
    const t = i / 30, ph = (t > 1 && t < 7 ? Math.max(0, Math.sin(Math.PI * (t - 1) / 2)) ** 2 : 0);
    const p = new Float32Array(99), put = (k, x, y) => { p[k * 3] = x / W; p[k * 3 + 1] = y / H; p[k * 3 + 2] = 0.95; };
    const knee = [640 + 70 * ph, 550 - 100 * (1 - 0.35 * ph)], hip = [640 - 120 * ph, 360 + 200 * ph];
    for (const o of [0, 1]) { put(23 + o, ...hip); put(25 + o, ...knee); put(27 + o, 640, 640); put(29 + o, 625, 665); put(31 + o, 690, 668); }
    const sh = [hip[0] + 120 * ph + 20, hip[1] - 260 + 40 * ph];
    for (const k of [11, 12]) put(k, ...sh); for (let k = 0; k <= 10; k++) put(k, sh[0] + 30, sh[1] - 60);
    for (const k of [13, 14]) put(k, sh[0] + 20, sh[1] + 20); for (let k = 15; k <= 22; k++) put(k, sh[0] + 10, sh[1] + 5);
    frames.push({ t, p }); times.push(t);
  }
  const A = analyzeEvent('weights', frames, times, { W, H, heightCm: 175, slow: 'auto', fps: 30, camera: 'still', exercise: 'squat' });
  assert.ok(A.ok, A.error);
  const v = (k) => A.metrics.find((m) => m.key === k).value;
  assert.equal(v('reps'), 2);
  assert.ok(v('depth') > 0, 'below parallel');
});

test('explosive: no jump -> clear message', () => {
  const frames = Array.from({ length: 60 }, (_, i) => ({ t: i / 30, p: null }));
  const A = analyzeEvent('explosive', frames, frames.map((f) => f.t), { W: 1280, H: 720, heightCm: 170, slow: 'auto', fps: 30, camera: 'still', exercise: 'cmj' });
  assert.equal(A.ok, false);
});
