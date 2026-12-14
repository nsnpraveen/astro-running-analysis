import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMistakes, buildStrengths, formScore, rangeText, vfmt, MK } from '../../js/coach.js';

const m = (key, value, lo, hi, unit = '°', extra = {}) => {
  let status = 'ok', side = null;
  if (lo != null && value < lo) { status = 'watch'; side = 'lo'; }
  if (hi != null && value > hi) { status = 'watch'; side = 'hi'; }
  return { key, label: key, value, unit, lo, hi, status, side, frame: 5, ...extra };
};

test('overstriding from shin and foot position is one mistake', () => {
  const A = { metrics: [m('shin', 14, -5, 8), m('ahead', 32, null, 24, 'cm'), m('cadence', 150, 160, 190, 'steps/min')] };
  const L = buildMistakes(A);
  assert.equal(L.filter((x) => x.key === 'over').length, 1);
  assert.equal(L.length, 2);
  assert.deepEqual(L.map((x) => x.n), [1, 2]);
});

test('worst mistake comes first', () => {
  const A = { metrics: [m('lean', 13, 2, 12), m('kneeStrike', 2, 10, 30)] };
  assert.equal(buildMistakes(A)[0].key, 'kneeStrike');
});

test('every mistake has a fix and a drill', () => {
  for (const [k, v] of Object.entries(MK)) { assert.ok(v.t && v.why && v.fix && v.drill, k); }
});

test('strengths and form score', () => {
  const A = { metrics: [m('cadence', 175, 160, 190, 'steps/min'), m('lean', 6, 2, 12), m('shin', 14, -5, 8)] };
  assert.equal(buildStrengths(A).length, 2);
  assert.equal(formScore(A), 67);
});

test('formatting', () => {
  assert.equal(vfmt({ value: 7.25, unit: '°' }), '7.3°');
  assert.equal(vfmt({ value: 172.4, unit: 'steps/min' }), '172 steps/min');
  assert.equal(rangeText({ lo: 10, hi: 30, unit: '°' }), 'Typical 10–30°');
});
