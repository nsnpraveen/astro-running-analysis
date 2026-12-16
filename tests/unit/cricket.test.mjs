import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeEvent } from '../../js/field.js';
import { buildFieldMistakes, buildFieldStrengths } from '../../js/coach.js';
import { rng, makeScenario, simulate } from '../../bench/synth.mjs';
import { makeBat, makeBowl } from '../../bench/cricket-synth.mjs';

const cap = { name: '240 fps', slow: 1, vfps: 240 };
const run = (ev, c, ex, over = {}) => analyzeEvent(ev, c.frames, c.times, { W: c.W, H: c.H, heightCm: c.heightCm, slow: 1, fps: c.fps, camera: 'still', exercise: ex, ...over });
const val = (A, k) => A.metrics.find((m) => m.key === k)?.value;

test('batting: front-foot drive measured against known answers', () => {
  const c = makeBat(rng(41), 'drive', { capture: cap, ws: 0.6, skf: 20, sd: 1.2, kf: 35, th: 10, tl: 20 });
  const A = run('cricket-bat', c, 'drive');
  assert.ok(A.ok, A.error);
  const labels = A.moments.map((m) => m.label);
  assert.equal(labels[0], 'Stance'); assert.equal(labels.at(-1), 'Contact'); assert.ok(labels.includes('Front foot down') && labels.includes('Top of backlift'));
  for (const k of ['stanceWidth', 'stride', 'headOverFoot', 'backlift']) assert.ok(Math.abs(val(A, k) - c.truth[k]) < 3, `${k} ${val(A, k)} vs ${c.truth[k]}`);
  for (const k of ['stanceKnee', 'frontKnee', 'trunk']) assert.ok(Math.abs(val(A, k) - c.truth[k]) < 3, `${k} ${val(A, k)} vs ${c.truth[k]}`);
  assert.equal(A.dir, c.dir);
  for (const mk of buildFieldMistakes(A, 'cricket-bat')) assert.ok(mk.t && mk.fix && mk.drill && mk.frame != null);
  buildFieldStrengths(A, 'cricket-bat');
});

test('batting: a stiff front leg and the head behind the foot are flagged', () => {
  const c = makeBat(rng(42), 'drive', { capture: cap, sd: 1.5, ws: 0.6, kf: 4, th: 32, tl: -8 });
  const A = run('cricket-bat', c, 'drive');
  assert.ok(A.ok, A.error);
  const keys = buildFieldMistakes(A, 'cricket-bat').map((m) => m.key);
  assert.ok(keys.includes('frontKnee') && keys.includes('headOverFoot') && keys.includes('trunk'), keys.join());
});

test('batting: forward defence and back-foot shot', () => {
  const d = run('cricket-bat', makeBat(rng(43), 'defence', { capture: cap }), 'defence');
  assert.ok(d.ok && val(d, 'handsPad') != null, d.error);
  const b = makeBat(rng(44), 'back', { capture: cap, bs: 0.4 });
  const B = run('cricket-bat', b, 'back');
  assert.ok(B.ok, B.error);
  assert.ok(Math.abs(val(B, 'backStep') - b.truth.backStep) < 3);
  assert.ok(B.moments.some((m) => m.label === 'Back foot down'));
});

test('batting: wrong shot type, wrong camera angle and a running clip give clear messages', () => {
  const b = makeBat(rng(45), 'back', { capture: cap, bs: 0.4 });
  assert.match(run('cricket-bat', b, 'drive').error, /Back-foot shot/);
  const f = makeBat(rng(46), 'drive', { capture: cap, ws: 0.04 });
  assert.match(run('cricket-bat', f, 'drive').error, /side-on/);
  const r = rng(47); let sc, sim; do { sc = makeScenario(r, { noise: 0.01, mode: 'overground', capture: cap }); sim = simulate(sc, r); } while (!sim.valid);
  const A = analyzeEvent('cricket-bat', sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 1, fps: 240, camera: 'still', exercise: 'drive' });
  assert.equal(A.ok, false);
});

test('bowling: delivery stride, front leg and release against known answers', () => {
  for (const ex of ['pace', 'spin']) {
    const c = makeBowl(rng(ex === 'pace' ? 51 : 52), ex, { capture: cap });
    const A = run('cricket-bowl', c, ex);
    assert.ok(A.ok, A.error);
    assert.deepEqual(A.moments.map((m) => m.label), ['Back foot down', 'Front foot down', 'Release']);
    assert.ok(Math.abs(val(A, 'stride') - c.truth.stride) < 5);
    assert.ok(Math.abs(val(A, 'relKnee') - c.truth.relKnee) < 5);
    assert.ok(Math.abs(val(A, 'releaseHeight') - c.truth.releaseHeight) < 6);
    assert.ok(Math.abs(val(A, 'runUpSpeed') - c.truth.runUpSpeed) < 0.3);
    assert.equal(A.metrics.find((m) => m.key === 'armAngle').conf, 'Low');
    for (const mk of buildFieldMistakes(A, 'cricket-bowl')) assert.ok(mk.t && mk.fix && mk.drill);
  }
});

test('bowling: a collapsing front knee is flagged; a moving camera drops run-up speed', () => {
  const c = makeBowl(rng(53), 'pace', { capture: cap, k1: 15, dk: 25 });
  const A = run('cricket-bowl', c, 'pace');
  assert.ok(A.ok, A.error);
  assert.ok(buildFieldMistakes(A, 'cricket-bowl').some((m) => m.key === 'relKnee' || m.key === 'kneeCollapse'));
  const M = run('cricket-bowl', c, 'pace', { camera: 'moving' });
  assert.ok(M.ok && val(M, 'runUpSpeed') == null);
});

test('bowling: a runner with low arms is not a delivery', () => {
  const r = rng(54); let sc, sim; do { sc = makeScenario(r, { noise: 0.01, mode: 'treadmill', capture: cap }); sim = simulate(sc, r); } while (!sim.valid);
  const A = analyzeEvent('cricket-bowl', sim.frames, sim.times, { W: sim.W, H: sim.H, heightCm: sc.H, slow: 1, fps: 240, camera: 'still', exercise: 'pace' });
  assert.equal(A.ok, false); assert.match(A.error, /release/);
});
