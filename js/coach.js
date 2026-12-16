// Coaching layer: turns measurements into mistakes, strengths, fixes and drills.
// Pure functions (no DOM), shared by the app, the PDF report and the tests.
export const fmt = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
export function rangeText(m) {
  const u = m.unit === '°' ? '°' : ' ' + m.unit;
  if (m.lo != null && m.hi != null) return `Typical ${m.lo}–${m.hi}${u}`;
  if (m.hi != null) return `Typical under ${m.hi}${u}`;
  if (m.lo != null) return `Typical above ${m.lo}${u}`;
  return '';
}
export const digitsFor = (m) => (m.digits != null ? m.digits : Math.abs(m.value) < 10 && m.unit !== 'ms' && m.unit !== 'steps/min' ? 1 : 0);
export const vfmt = (m) => (m.text ? m.text : `${fmt(m.value, digitsFor(m))}${m.unit === '°' ? '°' : ' ' + m.unit}`);
export const MK = {
  cadence_lo: { t: 'Step rate too slow', why: 'Fewer, longer steps usually mean the foot lands ahead of the body, which brakes you on every step.', fix: 'Take quicker, shorter steps at the same pace: aim for about 5% more steps per minute.', drill: 'Run with a metronome app set to the target; fast-feet drill 3 × 20 m.', j: 'foot' },
  cadence_hi: { t: 'Step rate unusually high', why: 'Very quick turnover at easy pace can waste energy, or the slow-motion setting may not match the clip.', fix: 'Check the slow-motion setting; at easy pace, relax the stride slightly.', drill: 'Relaxed strides 4 × 80 m.', j: 'foot' },
  contact_hi: { t: 'Too long on the ground', why: 'Long ground contact means less spring and more effort on every step.', fix: 'Think "hot ground": quick, light contacts with the foot landing under you.', drill: 'Pogo hops 3 × 20, A-skips 3 × 20 m.', j: 'foot' },
  kneeStrike_lo: { t: 'Landing on a straight knee', why: 'A locked knee at touchdown sends the impact up the leg and adds braking.', fix: 'Land with a soft, slightly bent knee and the foot under the hips.', drill: 'Wall drill and high-knee marching 3 × 20 m.', j: 'knee' },
  kneeStrike_hi: { t: 'Landing with the knee too bent', why: 'Sitting low at landing overloads the thighs and wastes energy.', fix: 'Run tall: hips high, as if a string pulls the head up.', drill: 'Glute bridges 3 × 12, A-march 3 × 20 m.', j: 'knee' },
  kneeMax_lo: { t: 'Stiff leg on the ground', why: 'Too little knee bend under load means the joints take more of the shock.', fix: 'Let the knee give a little on landing: soft and springy.', drill: 'Single-leg squats to a box 3 × 8 each leg.', j: 'knee' },
  kneeMax_hi: { t: 'Knee collapsing under load', why: 'A lot of knee bend under load points to weak thigh and hip muscles.', fix: 'Build leg strength so the knee holds firmer when the foot is down.', drill: 'Split squats and step-downs 3 × 10 each leg.', j: 'knee' },
  over: { t: 'Overstriding', why: 'The foot lands well in front of the body, which acts like a brake and loads the knee and shin.', fix: 'Land closer under your hips with the shin near vertical; shorten the step and quicken the rhythm.', drill: 'Fall-forward runs and quick-step strides 4 × 60 m.', j: 'foot' },
  hipExt_lo: { t: 'Weak push-off', why: 'The thigh does not reach behind the body, so the glutes give less drive.', fix: 'Push the ground back and let the stride finish behind you.', drill: 'Hip-flexor stretch 2 × 30 s, glute bridges 3 × 12, B-skips 3 × 20 m.', j: 'hip' },
  lean_lo: { t: 'Running too upright or leaning back', why: 'Leaning back keeps the body behind the foot and slows you down.', fix: 'Lean slightly forward from the ankles, body in one straight line.', drill: 'Wall lean drill, falling starts 4 × 20 m.', j: 'trunk' },
  lean_hi: { t: 'Bending forward at the waist', why: 'Folding at the waist blocks hip drive and strains the lower back.', fix: 'Run tall with the chest up; lean from the ankles, not the waist.', drill: 'Plank 3 × 30 s, dead bugs 3 × 10.', j: 'trunk' },
  osc_hi: { t: 'Bouncing too much', why: 'Energy goes up and down instead of forward.', fix: 'Run forward, not up: keep the head level.', drill: 'Quick-step strides, watching that the horizon stays level.', j: 'hips' },
  pelvic_hi: { t: 'Hip dropping on the swing side', why: 'Weak side-hip muscles let the pelvis sag, which loads the knee and outer thigh.', fix: 'Strengthen the side hip muscles (glute medius).', drill: 'Side planks 3 × 30 s, clamshells 3 × 15, single-leg deadlifts 3 × 8.', j: 'hips' },
  kneeIn_hi: { t: 'Knee moving inward', why: 'The knee caving in on landing stresses the joint and can cause pain.', fix: 'Keep the knee in line over the second toe.', drill: 'Band side-walks 3 × 15, single-leg squats in front of a mirror.', j: 'knee' },
  width_lo: { t: 'Feet crossing the midline', why: 'Crossover running wastes energy and twists the hips and knees.', fix: 'Land each foot on its own side, as if running on two rails.', drill: 'Run along a painted line with one foot either side.', j: 'foot' },
  asym_hi: { t: 'Left and right sides uneven', why: 'One foot staying down longer can be a sign of weakness or a niggle on that side.', fix: 'Work on single-leg strength and watch for pain on that side.', drill: 'Single-leg hops and balance holds 3 × 30 s each side.', j: 'foot' },
};
export function buildMistakes(A) {
  const out = []; let over = null;
  for (const m of A.metrics.filter((x) => x.status === 'watch')) {
    if ((m.key === 'shin' || m.key === 'ahead') && m.side === 'hi') {
      if (!over) { over = { ...MK.over, key: 'over', metrics: [m], frame: m.frame }; out.push(over); }
      else { over.metrics.push(m); if (m.key === 'ahead') over.frame = m.frame; }
      continue;
    }
    const c = MK[m.key + '_' + m.side];
    if (c) out.push({ ...c, key: m.key, metrics: [m], frame: m.frame });
  }
  const dev = (m) => { const r = m.hi != null && m.lo != null ? m.hi - m.lo : Math.abs(m.hi ?? m.lo) || 10; return m.side === 'hi' ? (m.value - m.hi) / r : (m.lo - m.value) / r; };
  const L = out.filter((o) => o.frame != null);
  L.forEach((o) => (o.sev = Math.max(...o.metrics.map(dev))));
  L.sort((a, b) => b.sev - a.sev);
  L.forEach((o, i) => { o.n = i + 1; o.saw = o.metrics.map((m) => `${m.label} ${vfmt(m)} (${rangeText(m).toLowerCase()})`).join('; '); });
  return L;
}
export const GOOD = {
  cadence: 'Quick, efficient step rate.',
  contact: 'Quick, springy contact with the ground.',
  kneeStrike: 'Lands with a soft knee, which absorbs the impact well.',
  kneeMax: 'The knee holds steady while the foot is loaded.',
  shin: 'Shin is close to vertical at landing, so the foot lands under the knee.',
  ahead: 'Foot lands close under the body, with little braking.',
  hipExt: 'Good push-off: the thigh reaches well behind the body.',
  lean: 'Good posture with a slight forward lean.',
  osc: 'Little wasted bounce, so energy goes forward.',
  pelvic: 'Hips stay level on each step.',
  kneeIn: 'Knees track straight over the feet.',
  width: 'Feet land on their own side, with no crossover.',
  asym: 'Left and right sides are well balanced.',
};
export function buildStrengths(A) {
  return A.metrics.filter((m) => m.status === 'ok' && GOOD[m.key]).map((m) => ({ label: m.label, val: vfmt(m), line: GOOD[m.key] }));
}
export function formScore(A) {
  const r = A.metrics.filter((m) => m.status === 'ok' || m.status === 'watch');
  return r.length ? Math.round((r.filter((m) => m.status === 'ok').length / r.length) * 100) : null;
}

// ---------- field events, sprint start and hurdles ----------
import { fieldMistake, fieldGood } from './events.js?v=20261216.1526';
const sevOf = (m) => { const r = m.hi != null && m.lo != null ? m.hi - m.lo : Math.abs(m.hi ?? m.lo) || 10; return m.side === 'hi' ? (m.value - m.hi) / r : (m.lo - m.value) / r; };
export function buildFieldMistakes(A, eventId) {
  const L = [];
  for (const m of A.metrics.filter((x) => x.status === 'watch')) {
    const c = fieldMistake(A.specs, m);
    if (c && m.frame != null) L.push({ ...c, key: m.key, metrics: [m], frame: m.frame, sev: sevOf(m) });
  }
  L.sort((a, b) => b.sev - a.sev);
  L.forEach((o, i) => { o.n = i + 1; o.saw = o.metrics.map((m) => `${m.label} ${vfmt(m)} (${rangeText(m).toLowerCase()})`).join('; '); });
  return L;
}
export function buildFieldStrengths(A, eventId) {
  return A.metrics.map((m) => ({ m, g: fieldGood(A.specs, m) })).filter((x) => x.g).map(({ m, g }) => ({ label: m.label, val: vfmt(m), line: g }));
}
