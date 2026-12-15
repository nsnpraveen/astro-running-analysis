import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare, analyzeEvent } from '../../js/field.js';
import { EVENTS } from '../../js/events.js';
import { buildFieldMistakes, buildFieldStrengths } from '../../js/coach.js';
import { rng, makeScenario, simulate } from '../../bench/synth.mjs';

const clip = (seed, over) => { const r = rng(seed); let sc, sim; do { sc = makeScenario(r, { noise: 0.01, ...over }); sim = simulate(sc, r); } while (!sim.valid); return { sc, sim }; };

test('every event has a guide and complete metric specs', () => {
  assert.equal(EVENTS.length, 10);
  for (const e of EVENTS) {
    assert.ok(e.guide.camera.length && e.guide.athlete.length && e.guide.clip.length, e.id);
    for (const m of e.metrics || []) {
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
