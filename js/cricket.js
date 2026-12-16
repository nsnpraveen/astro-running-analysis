// Cricket batting and bowling: key moments and metrics from pose landmarks (side-on to the pitch).
// Uses the shared preparation in field.js (cleaning, filtering, foot contacts). Pure functions, no DOM.
//
// Batting   direction to the bowler = where the face points (nose vs. ears) in the stance;
//           front foot = the foot nearer the bowler; stride = the moving foot's largest move;
//           contact = fastest hands (drive, back-foot) or the end of the forward push (defence).
// Bowling   release = fastest bowling hand while above the shoulder; front-foot contact (FFC) = last
//           landing of the front foot before release; back-foot contact (BFC) = last landing of the other foot before FFC.
// Every shape measure is frame-based, so it does not depend on knowing the slow-motion factor.

import { LEGS, kneeFlex, trunkLean, midHip, poseAt, median } from './analysis.js?v=20261216.0955';

const DEG = 180 / Math.PI;
const X = (P, k) => P[k * 3], Y = (P, k) => P[k * 3 + 1];
const other = (s) => (s === 'L' ? 'R' : 'L');
const hands = (P) => [(X(P, 15) + X(P, 16)) / 2, (Y(P, 15) + Y(P, 16)) / 2];
const footX = (P, s) => { const g = LEGS[s]; return (X(P, g.heel) + X(P, g.toe) + X(P, g.an)) / 3; };
const avgKnee = (P) => (kneeFlex(P, 'L') + kneeFlex(P, 'R')) / 2;

// which way is the bowler? The face looks at the ball, so the nose sits on the bowler's side of the ears.
export function batDirection(F) {
  const early = F.valid.filter((i) => i < F.n * 0.4);
  const face = median(early.map((i) => { const P = F.pts[i]; return (X(P, 0) - (X(P, 7) + X(P, 8)) / 2) / F.legLen; }));
  if (Math.abs(face) > 0.03) return Math.sign(face);
  // fall back on the foot that travels furthest (the stride is usually forward)
  let best = 0;
  for (const s of 'LR') {
    const xs = F.valid.map((i) => footX(F.pts[i], s));
    const d = xs.reduce((m, x) => (Math.abs(x - xs[0]) > Math.abs(m) ? x - xs[0] : m), 0);
    if (Math.abs(d) > Math.abs(best)) best = d;
  }
  return Math.sign(best) || F.dir;
}

export function batting(F, opts) {
  const ex = opts.exercise || 'drive';
  const dir = batDirection(F), L = F.legLen;
  const pos = (i, s) => (F.pts[i] ? dir * footX(F.pts[i], s) : NaN);
  const early = F.valid.slice(0, Math.max(5, Math.round(F.valid.length * 0.15)));
  const base = { L: median(early.map((i) => pos(i, 'L'))), R: median(early.map((i) => pos(i, 'R'))) };
  if (Math.abs(base.L - base.R) < 0.15 * L) return { error: 'The feet look one behind the other, so this seems to be filmed from behind the stumps. Film side-on to the pitch, from square leg or point.' };
  const hx = F.valid.map((i) => midHip(F.pts[i])[0]);
  if (Math.max(...hx) - Math.min(...hx) > 3 * L) return { error: 'The player travels a long way across the frame, so this does not look like a batting clip. Film the batter at the crease, side-on, with the phone still.' };
  const front = base.L > base.R ? 'L' : 'R', back = other(front);
  const backShot = ex === 'back', mover = backShot ? back : front, sgn = backShot ? -1 : 1;

  // the stride: largest move of the moving foot (forward for front-foot shots, back for back-foot shots)
  const disp = F.pts.map((P, i) => (P ? (sgn * (pos(i, mover) - base[mover])) / L : NaN));
  let maxD = -Infinity; for (const i of F.valid) if (disp[i] > maxD) maxD = disp[i];
  if (!backShot && maxD < 0.12) return { error: 'No forward stride was found. If this was a back-foot shot, choose "Back-foot shot" above; otherwise film the whole shot from the stance.' };
  const moved = maxD >= 0.06;
  const plant = moved ? F.valid.find((i) => disp[i] >= 0.9 * maxD) : null;
  let start = F.valid[0];
  if (moved) for (const i of F.valid) { if (i >= plant) break; if (disp[i] < Math.max(0.03, 0.1 * maxD)) start = i; }

  // contact
  let contact = null;
  if (ex === 'defence') {
    const f = (i) => dir * hands(F.pts[i])[0];
    const after = F.valid.filter((i) => i >= plant && Y(F.pts[i], 11) < hands(F.pts[i])[1]);
    if (after.length) {
      const f0 = f(plant), fm = Math.max(...after.map(f));
      contact = fm - f0 < 0.05 * L ? plant : after.find((i) => f(i) >= f0 + 0.9 * (fm - f0));
    }
  } else {
    const from = moved ? plant - Math.round(0.25 * (plant - start)) : start;
    let best = -1;
    for (const i of F.valid) {
      if (i < from || i < 1 || i >= F.n - 1) continue;
      const P = F.pts[i]; if (hands(P)[1] < midHip(P)[1] - 0.3 * L) continue;     // hands low = bat coming down to the ball
      const u = F.velMid(hands, i); if (!u) continue;
      const sp = Math.hypot(u[0], u[1]); if (sp > best) { best = sp; contact = i; }
    }
    const unsure = F.slowSource === 'guess' ? 8 : 1;
    if (contact != null && best / L < 1.5 / unsure) contact = null;
  }
  let cF = contact;
  if (contact != null && ex !== 'defence') { cF = peakTime(F, (i) => F.velMid(hands, i), contact); contact = Math.round(cF); }
  if (contact == null || !F.pts[contact]) return { error: 'The moment the bat meets the ball was not found. Film the whole shot, side-on, with the batter\'s hands in view.' };

  const Pc = poseAt(F.pts, cF), v = {};
  const stanceIdx = F.valid.filter((i) => i <= start);
  const st = stanceIdx.length >= 3 ? stanceIdx : F.valid.slice(0, 5);
  const stF = st[Math.floor(st.length / 2)];
  v.stanceWidth = { value: median(st.map((i) => Math.abs(pos(i, 'L') - pos(i, 'R')) / L * 100)), frame: stF, n: st.length };
  v.stanceKnee = { value: median(st.map((i) => avgKnee(F.pts[i]))), frame: stF, n: st.length };
  let top = null, topV = -Infinity;
  for (const i of F.valid) { if (i > contact) break; const P = F.pts[i]; const h = (midHip(P)[1] - hands(P)[1]) / L * 100; if (h > topV) { topV = h; top = i; } }
  v.backlift = { value: topV, frame: top };
  const nose = dir * X(Pc, 0);
  if (backShot) {
    v.backStep = { value: Math.max(0, maxD * 100), frame: plant ?? contact };
    v.backKnee = { value: kneeFlex(Pc, back), frame: contact };
    v.headOverFoot = { value: (nose - dir * footX(Pc, back)) / L * 100, frame: contact };
  } else {
    v.stride = { value: (dir * (footX(Pc, front) - footX(Pc, back))) / L * 100, frame: contact };
    v.frontKnee = { value: kneeFlex(Pc, front), frame: contact };
    v.headOverFoot = { value: (nose - dir * footX(Pc, front)) / L * 100, frame: contact };
    // hands vs. pad only where the hands have stopped (defence): in a drive they move too fast to place against an unseen ball
    if (ex === 'defence') v.handsPad = { value: (dir * (hands(Pc)[0] - X(Pc, LEGS[front].kn))) / L * 100, frame: contact };
  }
  v.trunk = { value: trunkLean(Pc, dir), frame: contact };
  const moments = [{ label: 'Stance', frame: stF }];
  if (top != null && top !== contact) moments.push({ label: 'Top of backlift', frame: top });
  if (plant != null && plant !== contact) moments.push({ label: backShot ? 'Back foot down' : 'Front foot down', frame: plant });
  moments.push({ label: 'Contact', frame: contact });
  return { v, moments, throwDir: dir, leg: mover, arm: null };
}

function peakTime(F, velAt, i0) {
  const sp = (i) => { const u = velAt(i); return u ? Math.hypot(u[0], u[1]) : NaN; };
  const top = sp(i0);
  let a = i0, b = i0;
  while (a > 1 && sp(a - 1) >= 0.85 * top) a--;
  while (b < F.n - 2 && sp(b + 1) >= 0.85 * top) b++;
  a = Math.max(1, Math.min(a, i0 - 2)); b = Math.min(F.n - 2, Math.max(b, i0 + 2));
  const T = [], Ys = [];
  for (let i = a; i <= b; i++) { const v = sp(i); if (Number.isFinite(v)) { T.push(i - i0); Ys.push(v); } }
  if (T.length < 5) return i0;
  // least-squares y = c0 + c1 t + c2 t^2
  const S = (f) => T.reduce((s, t, j) => s + f(t, Ys[j]), 0);
  const m = [[T.length, S((t) => t), S((t) => t * t)], [S((t) => t), S((t) => t * t), S((t) => t ** 3)], [S((t) => t * t), S((t) => t ** 3), S((t) => t ** 4)]];
  const c = solve3(m, [S((t, y) => y), S((t, y) => t * y), S((t, y) => t * t * y)]);
  if (!(c[2] < 0)) return i0;
  const x = -c[1] / (2 * c[2]);
  return x >= T[0] && x <= T[T.length - 1] ? i0 + x : i0;
}
function solve3(A, b) {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / (M[c][c] || 1e-12); for (let q = c; q < 4; q++) M[r][q] -= f * M[c][q]; }
  }
  return M.map((r, i) => r[3] / (r[i] || 1e-12));
}

export function bowling(F, opts) {
  const L = F.legLen, dir = F.dir;
  // release: fastest hand while it is clearly above the shoulder
  let best = null;
  for (const s of 'LR') {
    const g = LEGS[s];
    for (let i = 1; i < F.n - 1; i++) {
      const P = F.fast[i]; if (!P || Y(P, g.wr) > Y(P, g.sh) - 0.15 * L) continue;
      const u = F.vel(g.wr, i); if (!u) continue;
      const sp = Math.hypot(u[0], u[1]); if (!best || sp > best.sp) best = { s, i, sp };
    }
  }
  const unsure = F.slowSource === 'guess' ? 8 : 1;
  if (!best || best.sp / L < 3 / unsure || !F.pts[best.i]) return { error: 'No ball release was found. Film the whole delivery side-on, with the bowling arm in view, and tap the bowler.' };
  // the speed peak is broad and noisy: fit a parabola over the top of it for a sub-frame release time
  const relF = peakTime(F, (i) => F.vel(LEGS[best.s].wr, i), best.i);
  const rel = Math.round(relF), arm = best.s, Pr = poseAt(F.pts, relF), Prf = poseAt(F.fast, relF);
  // front-foot contact = the last foot landing before release (the front foot is planted when the ball goes)
  const ffc = [...F.contacts.L, ...F.contacts.R].filter((c) => c.startOk && c.fs <= relF + 1).sort((a, b) => b.fs - a.fs)[0];
  const front = ffc ? ffc.leg : null, back = front && other(front);
  if (!ffc) return { error: 'The front foot landing before release was not found. Frame the last strides, the crease and the follow-through, with the feet in view.' };
  const bfc = F.contacts[back].filter((c) => c.startOk && c.fs < ffc.fs).sort((a, b) => b.fs - a.fs)[0] || null;
  // landing is quick: read it from the lightly filtered (25 Hz) series
  const Pf = poseAt(F.fast, ffc.fs), fF = Math.round(ffc.fs);
  const sep = (dir * (footX(Pf, front) - footX(Pf, back))) / L;
  if (Math.abs(sep) < 0.25) return { error: 'At front-foot contact the feet look one behind the other, so this seems to be filmed from in front or behind. Film side-on to the pitch, level with the crease.' };
  const v = {};
  v.stride = { value: sep * 100, frame: fF };
  v.ffcKnee = { value: kneeFlex(Pf, front), frame: fF };
  v.relKnee = { value: kneeFlex(Prf, front), frame: rel };
  v.kneeCollapse = { value: v.relKnee.value - v.ffcKnee.value, frame: rel };
  const g = LEGS[arm];
  v.armAngle = { value: Math.atan2(dir * (X(Prf, g.wr) - X(Prf, g.sh)), Y(Prf, g.sh) - Y(Prf, g.wr)) * DEG, frame: rel };
  v.trunk = { value: trunkLean(Pr, dir), frame: rel };
  if (F.cmPerPx && F.heightCm) {
    const gy = median([F.ground.L[rel], F.ground.R[rel]].filter(Number.isFinite));
    v.releaseHeight = { value: ((gy - Y(Prf, g.wr)) * F.cmPerPx) / F.heightCm * 100, frame: rel };
    if (bfc) {
      const k = Math.max(3, Math.round((0.3 * F.slow) / F.dtv));
      const vs = []; for (let i = Math.max(1, Math.round(bfc.fs) - k); i <= Math.round(bfc.fs); i++) { const u = F.velMid(midHip, i); if (u) vs.push(dir * u[0]); }
      if (vs.length >= 3) v.runUpSpeed = { value: (median(vs) * F.cmPerPx) / 100, frame: Math.round(bfc.fs) };
    }
  }
  const moments = [];
  if (bfc) moments.push({ label: 'Back foot down', frame: Math.round(bfc.fs) });
  moments.push({ label: 'Front foot down', frame: fF }, { label: 'Release', frame: rel });
  return { v, moments, throwDir: dir, arm, leg: front };
}

export const CRICKET_ANALYSERS = { 'cricket-bat': batting, 'cricket-bowl': bowling };
