// Field events and sprint start / hurdles: key moments and metrics from pose landmarks.
// Builds on the tested running pipeline (cleaning, Butterworth filtering, foot contacts) in analysis.js.
// Pure functions, no DOM.
//
// Key moments
//   jumps / hurdles : take-off = the ground contact before the longest flight; landing = the contact after it
//   triple jump     : the three longest consecutive flights (hop, step, jump)
//   throws          : release = peak speed of the throwing hand; block = last front-foot touchdown before release
//   sprint start    : "set" = still frames before movement; exit = front foot leaves; then the first touchdowns
// Slow-motion factor: user setting; else files at 50 fps or more are real time; else for jumps the flight
// parabola gives it (gravity is 9.81 m/s²); else assume real time and lower the confidence of timings.

import {
  cleanFrames, filterSeries, toPts, detectContactsH, LEGS, kneeFlex, thighAngle, shinAngle, trunkLean, midHip,
  ang3, poseAt, timeAt, median, pct, mad, movingAvgNaN, stepPeriodFrames, SHOULDER_HEIGHT,
} from './analysis.js?v=20261216.1526';
import { EVENT, specsFor } from './events.js?v=20261216.1526';
import { CRICKET_ANALYSERS } from './cricket.js?v=20261216.1526';

const DEG = 180 / Math.PI;
const X = (P, k) => P[k * 3], Y = (P, k) => P[k * 3 + 1], Vv = (P, k) => P[k * 3 + 2];
const dist = (P, a, b) => Math.hypot(X(P, a) - X(P, b), Y(P, a) - Y(P, b));
const midSh = (P) => [(X(P, 11) + X(P, 12)) / 2, (Y(P, 11) + Y(P, 12)) / 2];

// ---------- shared preparation ----------
export function prepare(frames, times, opts) {
  const { W, H } = opts;
  const C = cleanFrames(frames, W, H);
  const n = C.n;
  const light = toPts({ X: C.X.map((s) => movingAvgNaN(s, 1)), Y: C.Y.map((s) => movingAvgNaN(s, 1)), V: C.V, n });
  const valid = []; for (let i = 0; i < n; i++) if (light[i]) valid.push(i);
  if (valid.length < 10) return { ok: false, error: 'No athlete was found in enough frames. Check the athlete is fully in view, head to feet.' };
  const dtv = median(times.slice(1).map((t, i) => t - times[i])) || 1 / 30;

  // side, direction of travel (hips), body size
  const vis = (s) => median(valid.map((i) => { const g = LEGS[s]; return (Vv(light[i], g.hip) + Vv(light[i], g.kn) + Vv(light[i], g.an)) / 3; }));
  const near = vis('L') >= vis('R') ? 'L' : 'R';
  const legLen = median(valid.map((i) => { const g = LEGS[near]; return dist(light[i], g.hip, g.kn) + dist(light[i], g.kn, g.an); }));
  const hx = valid.map((i) => midHip(light[i])[0]);
  let dir = Math.sign(hx[hx.length - 1] - hx[0]);
  if (!dir || Math.abs(hx[hx.length - 1] - hx[0]) < 0.3 * legLen) {
    let ds = 0; for (const i of valid) for (const s of 'LR') { const g = LEGS[s]; ds += Math.sign(X(light[i], g.toe) - X(light[i], g.heel)); }
    dir = ds >= 0 ? 1 : -1;
  }
  // view check: in a side view the hips/shoulders look narrow compared with the legs.
  // Judged around the key moments later (an approach towards the camera is fine).
  const widthAt = (i) => (light[i] ? (Math.abs(X(light[i], 23) - X(light[i], 24)) + Math.abs(X(light[i], 11) - X(light[i], 12))) / 2 / legLen : NaN);

  // pass 1 contacts with frame-based settings (slow motion unknown yet)
  const contacts1 = footContacts(light, legLen, 2, 1, 3);

  // slow-motion factor
  let slow = 1, slowSource = 'fps';
  const cmPerPx = opts.heightCm ? scaleFromBody(light, valid, near, contacts1, opts.heightCm) : null;
  if (opts.slow !== 'auto') { slow = +opts.slow || 1; slowSource = 'user'; }
  else if (opts.fps >= 50) { slow = 1; slowSource = 'fps'; }
  else {
    // only jumps have a long free flight of the body; throws and starts must not use it
    const jumps = ['jump', 'triple', 'hurdle', 'train'].includes(opts.family);
    const fromFlight = jumps && cmPerPx ? slowFromFlight(light, times, contacts1, cmPerPx) : null;
    if (fromFlight) { slow = fromFlight; slowSource = 'flight'; }
    else if (opts.family === 'run' || opts.family === 'hurdle') {
      const per = stepPeriodFrames(light.map((P) => (P ? midHip(P)[1] : NaN))) * dtv;
      const c = [1, 2, 4, 8, 16].map((f) => ({ f, cad: 60 / (per / f) })).filter((x) => x.cad >= 115 && x.cad <= 260);
      if (c.length) { slow = c.sort((a, b) => Math.abs(Math.log(a.cad / 190)) - Math.abs(Math.log(b.cad / 190)))[0].f; slowSource = 'rhythm'; }
      else slowSource = 'guess';
    } else slowSource = 'guess';
  }
  const fsReal = slow / dtv;
  const pts = toPts(filterSeries(C, Math.min(0.45, 12 / fsReal)));
  const fast = toPts(filterSeries(C, Math.min(0.45, 25 / fsReal)));
  const minLen = Math.max(2, Math.round(0.05 * fsReal)), minGap = Math.max(1, Math.round(0.04 * fsReal)), win = Math.max(3, Math.round(0.06 * fsReal));
  const contacts = footContacts(fast, legLen, minLen, minGap, win);
  const flights = flightsFrom(contacts, fast, times, slow);
  const resid = [];
  for (let i = 0; i < n; i++) if (pts[i]) for (const k of [23, 24, 25, 26, 27, 28, 15, 16]) if (Number.isFinite(C.X[k][i])) resid.push(Math.hypot(C.X[k][i] - pts[i][k * 3], C.Y[k][i] - pts[i][k * 3 + 1]));
  const noise = median(resid) / legLen;
  const real = (tv) => tv / slow;
  // velocity of landmark k at frame i, px per real second (central difference on the 25 Hz data)
  const vel = (k, i) => {
    const a = fast[i - 1], b = fast[i + 1];
    if (!a || !b) return null;
    const dt = real(times[i + 1] - times[i - 1]);
    return [(X(b, k) - X(a, k)) / dt, (Y(b, k) - Y(a, k)) / dt];
  };
  const velMid = (pick, i) => { const a = fast[i - 1], b = fast[i + 1]; if (!a || !b) return null; const dt = real(times[i + 1] - times[i - 1]); const pa = pick(a), pb = pick(b); return [(pb[0] - pa[0]) / dt, (pb[1] - pa[1]) / dt]; };
  return {
    ok: true, n, times, dtv, pts, fast, light, valid, near, dir, legLen, contacts, flights, slow, slowSource, fsReal,
    cmPerPx, noise, widthAt, droppedFrac: C.droppedFrac, real, vel, velMid, ground: contacts.ground,
  };
}

function footContacts(pts, legLen, minLen, minGap, win) {
  const out = { L: [], R: [], ground: {} };
  for (const s of 'LR') {
    const g = LEGS[s];
    const fy = pts.map((P) => (P ? Math.max(Y(P, g.heel), Y(P, g.toe)) : NaN));
    // ground line that may drift slowly (a gently tilting camera): rolling high percentile over ~1/3 of the clip
    const w = Math.max(15, Math.floor(fy.length / 6));
    const ground = fy.map((_, i) => pct(fy.slice(Math.max(0, i - w), i + w + 1), 0.92));
    const h = fy.map((y, i) => ground[i] - y);
    const d2 = [];
    for (let i = 1; i < h.length - 1; i++) if ([h[i - 1], h[i], h[i + 1]].every(Number.isFinite) && h[i] < 0.05 * legLen) d2.push(h[i] - (h[i - 1] + h[i + 1]) / 2);
    const sigma = d2.length > 5 ? mad(d2) / Math.sqrt(1.5) : 0.01 * legLen;
    const tol = Math.max(0.02 * legLen, 3 * sigma);
    out[s] = detectContactsH(h, tol, s, pts, minLen, minGap, win);
    out.ground[s] = ground;
  }
  return out;
}

// flights: stretches between ground contacts when neither foot is down
function flightsFrom(contacts, pts, times, slow) {
  const all = [...contacts.L, ...contacts.R].sort((a, b) => a.fs - b.fs);
  const out = [];
  for (let k = 0; k < all.length; k++) {
    const c = all[k]; if (!c.endOk) continue;
    // next contact (either foot) starting after this one ends, and no other contact covering the gap
    const next = all.find((d) => d.fs > c.fe && d.startOk);
    if (!next) continue;
    const covered = all.some((d) => d !== c && d !== next && d.fs < next.fs && d.fe > c.fe);
    if (covered) continue;
    let gap = false; for (let i = Math.ceil(c.fe); i <= Math.floor(next.fs); i++) if (!pts[i]) { gap = true; break; }
    if (gap) continue;
    out.push({ from: c, to: next, a: c.fe, b: next.fs, dur: (timeAt(times, next.fs) - timeAt(times, c.fe)) / slow });
  }
  return out;
}

function scaleFromBody(pts, valid, near, contacts, heightCm) {
  const g = LEGS[near];
  const chain = median(valid.map((i) => { const P = pts[i]; const [sx, sy] = midSh(P); const [hx, hy] = midHip(P); return dist(P, g.an, g.kn) + dist(P, g.kn, g.hip) + Math.hypot(sx - hx, sy - hy); }));
  const anH = 0.039 / 0.818 * chain;
  return (SHOULDER_HEIGHT * heightCm) / (chain + anH);
}

// Hip path in the longest flight is a parabola: a = g / k^2 in video time -> k = sqrt(g / a).
function slowFromFlight(pts, times, contacts, cmPerPx) {
  const fl = flightsFrom(contacts, pts, times, 1).sort((a, b) => (b.b - b.a) - (a.b - a.a))[0];
  if (!fl || fl.b - fl.a < 6) return null;
  const ts = [], ys = [];
  for (let i = Math.ceil(fl.a) + 1; i <= Math.floor(fl.b) - 1; i++) if (pts[i]) { ts.push(times[i]); ys.push(midHip(pts[i])[1] * cmPerPx); }
  if (ts.length < 5) return null;
  // least-squares quadratic y = c0 + c1 t + c2 t^2
  const t0 = ts[0], T = ts.map((t) => t - t0);
  const S = (f) => T.reduce((s, t, i) => s + f(t, ys[i]), 0);
  const m = [[T.length, S((t) => t), S((t) => t * t)], [S((t) => t), S((t) => t * t), S((t) => t ** 3)], [S((t) => t * t), S((t) => t ** 3), S((t) => t ** 4)]];
  const r = [S((t, y) => y), S((t, y) => t * y), S((t, y) => t * t * y)];
  const c2 = solve3(m, r)[2];
  const g = 2 * c2;                                    // cm / video-s^2, + is downward in the image
  if (!(g > 0)) return null;
  const k = Math.sqrt(981 / g);
  const snap = [1, 2, 4, 8, 16].sort((a, b) => Math.abs(Math.log(a / k)) - Math.abs(Math.log(b / k)))[0];
  return Math.abs(Math.log(snap / k)) < Math.log(1.45) ? snap : null;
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

// ---------- angle helpers (side view; dir = direction of travel / throw) ----------
const legAngleToGround = (P, s, dir) => { const g = LEGS[s]; return Math.atan2(Y(P, g.an) - Y(P, g.hip), dir * (X(P, g.an) - X(P, g.hip))) * DEG; };
const footAhead = (P, s, dir, legLen) => { const g = LEGS[s]; return (dir * ((X(P, g.heel) + X(P, g.toe)) / 2 - midHip(P)[0])) / legLen * 100; };
const elbowBend = (P, s) => { const g = LEGS[s]; return 180 - ang3(P, g.sh, g.el, g.wr); };
const bodyLeanBack = (P, s, dir) => { const g = LEGS[s]; const [sx, sy] = midSh(P); return Math.atan2(dir * (X(P, g.an) - sx), Y(P, g.an) - sy) * DEG; };
const trunkAboveHorizontal = (P, dir) => { const [sx, sy] = midSh(P); const [hx, hy] = midHip(P); return Math.atan2(hy - sy, Math.abs(sx - hx)) * DEG; };
const other = (s) => (s === 'L' ? 'R' : 'L');

// ---------- event analysers: return raw values { key: { value, frame, n } } and key moments ----------
// a real jump: long enough in the air (only judged when the timing is known) and the hips rise after take-off
const MIN_FLIGHT = { 'long-jump': 0.25, 'triple-jump': 0.2, 'high-jump': 0.25, 'pole-vault': 0.25, hurdles: 0.18, steeple: 0.18 };
function realFlight(F, fl, minDur) {
  if (F.slowSource !== 'guess' && fl.dur < minDur) return false;
  const P0 = poseAt(F.pts, fl.a); if (!P0) return false;
  let top = Infinity; for (let i = Math.ceil(fl.a); i <= Math.floor(fl.b); i++) if (F.pts[i]) top = Math.min(top, midHip(F.pts[i])[1]);
  return Number.isFinite(top) && (midHip(P0)[1] - top) / F.legLen > 0.03;
}
function jumpCore(F) {
  const minDur = MIN_FLIGHT[F.eventId] ?? 0.2;
  const fl = [...F.flights].filter((f) => realFlight(F, f, minDur)).sort((a, b) => b.dur - a.dur)[0];
  if (!fl) return null;
  const tk = fl.from, land = fl.to;
  return { fl, tk, land, leg: tk.leg };
}
function approachSpeed(F, endFi) {
  // hip horizontal speed over the 0.25 s before endFi (m/s)
  if (!F.cmPerPx) return null;
  const tEnd = timeAt(F.times, endFi), tStart = tEnd - 0.25 * F.slow;
  let i0 = Math.round(endFi); while (i0 > 0 && F.times[i0] > tStart) i0--;
  const a = F.pts[i0], b = poseAt(F.pts, endFi);
  if (!a || !b) return null;
  const dt = F.real(tEnd - F.times[i0]);
  return dt > 0 ? Math.abs(midHip(b)[0] - midHip(a)[0]) * F.cmPerPx / 100 / dt : null;
}
function hipVelAngle(F, fi) {
  const v = [];
  for (let i = Math.round(fi) + 1; i <= Math.round(fi) + 3; i++) { const u = F.velMid(midHip, i); if (u) v.push(u); }
  if (!v.length) return null;
  const vx = median(v.map((u) => u[0])), vy = median(v.map((u) => u[1]));
  return Math.atan2(-vy, F.dir * vx) * DEG;
}

const ANALYSERS = {
  'long-jump': (F) => {
    const c = jumpCore(F); if (!c) return { error: 'No take-off and flight were found. Film from the side with the board and the first metres of flight in view. If others are in view, tap the athlete instead of using the whole frame.' };
    const { tk, land, leg } = c, Pt = poseAt(F.pts, tk.fs), Po = poseAt(F.pts, tk.fe), Pl = poseAt(F.pts, land.fs);
    const v = {};
    v.approach = { value: approachSpeed(F, tk.fs), frame: tk.s };
    v.plant = { value: legAngleToGround(Pt, leg, F.dir), frame: tk.s };
    v.kneeTouch = { value: kneeFlex(Pt, leg), frame: tk.s };
    let mk = -1, mi = tk.s; for (let i = Math.ceil(tk.fs); i <= Math.floor(tk.fe); i++) if (F.pts[i]) { const k = kneeFlex(F.pts[i], leg); if (k > mk) { mk = k; mi = i; } }
    v.kneeMax = { value: mk >= 0 ? mk : null, frame: mi };
    v.contact = { value: F.real(timeAt(F.times, tk.fe) - timeAt(F.times, tk.fs)) * 1000, frame: tk.s };
    v.takeoffAngle = { value: hipVelAngle(F, tk.fe), frame: tk.e };
    v.trunk = { value: trunkLean(Po, F.dir), frame: tk.e };
    v.drive = { value: thighAngle(Po, other(leg), F.dir), frame: tk.e };
    v.reach = { value: Pl ? Math.max(footAhead(Pl, 'L', F.dir, F.legLen), footAhead(Pl, 'R', F.dir, F.legLen)) : null, frame: land.s };
    return { v, leg, moments: [{ label: 'Take-off touchdown', frame: tk.s }, { label: 'Take-off', frame: tk.e }, { label: 'Landing', frame: land.s }] };
  },
  'high-jump': (F) => {
    const c = jumpCore(F); if (!c) return { error: 'No take-off was found. Film the last steps and take-off from the side. If others are in view, tap the athlete instead of using the whole frame.' };
    const { tk, leg } = c, Pt = poseAt(F.pts, tk.fs), Po = poseAt(F.pts, tk.fe);
    const v = {};
    v.lean = { value: bodyLeanBack(Pt, leg, F.dir), frame: tk.s };
    v.kneeTouch = { value: kneeFlex(Pt, leg), frame: tk.s };
    let mk = -1, mi = tk.s; for (let i = Math.ceil(tk.fs); i <= Math.floor(tk.fe); i++) if (F.pts[i]) { const k = kneeFlex(F.pts[i], leg); if (k > mk) { mk = k; mi = i; } }
    v.kneeMax = { value: mk >= 0 ? mk : null, frame: mi };
    v.contact = { value: F.real(timeAt(F.times, tk.fe) - timeAt(F.times, tk.fs)) * 1000, frame: tk.s };
    v.drive = { value: thighAngle(Po, other(leg), F.dir), frame: tk.e };
    const [, sy] = midSh(Po); v.arms = { value: (sy - Math.min(Y(Po, 15), Y(Po, 16))) / F.legLen * 100, frame: tk.e };
    v.takeoffAngle = { value: hipVelAngle(F, tk.fe), frame: tk.e };
    return { v, leg, moments: [{ label: 'Plant', frame: tk.s }, { label: 'Take-off', frame: tk.e }] };
  },
  'pole-vault': (F) => {
    const c = jumpCore(F); if (!c) return { error: 'No take-off was found. Film the last steps and take-off from the side. If others are in view, tap the athlete instead of using the whole frame.' };
    const { tk, leg } = c, Po = poseAt(F.pts, tk.fe), Pt = poseAt(F.pts, tk.fs);
    const g = LEGS[leg];
    const top = Y(Po, 15) < Y(Po, 16) ? 'L' : 'R';         // higher hand is the top hand
    const v = {};
    v.approach = { value: approachSpeed(F, tk.fs), frame: tk.s };
    v.underHand = { value: (F.dir * (X(Po, LEGS[top].wr) - X(Po, g.toe))) / F.legLen * 100, frame: tk.e };
    v.armExt = { value: elbowBend(Po, top), frame: tk.e };
    v.contact = { value: F.real(timeAt(F.times, tk.fe) - timeAt(F.times, tk.fs)) * 1000, frame: tk.s };
    v.drive = { value: thighAngle(Po, other(leg), F.dir), frame: tk.e };
    v.trunk = { value: trunkLean(Po, F.dir), frame: tk.e };
    return { v, leg, arm: top, moments: [{ label: 'Take-off touchdown', frame: tk.s }, { label: 'Take-off', frame: tk.e }] };
  },
  'triple-jump': (F) => {
    // the three longest flights that follow each other
    const fl = [...F.flights].sort((a, b) => a.a - b.a);
    let best = null;
    for (let i = 0; i + 2 < fl.length; i++) { const s = fl[i].dur + fl[i + 1].dur + fl[i + 2].dur; if (fl[i + 1].from === fl[i].to && fl[i + 2].from === fl[i + 1].to && (!best || s > best.s)) best = { i, s }; }
    if (!best) return { error: 'Could not find hop, step and jump. Film from far enough back (10–12 m) that all three phases are in view, phone still.' };
    const [f1, f2, f3] = [fl[best.i], fl[best.i + 1], fl[best.i + 2]];
    const toeX = (c, fi) => { const P = poseAt(F.pts, fi); return P ? X(P, LEGS[c.leg].toe) : NaN; };
    const heelX = (fi) => { const P = poseAt(F.pts, fi); return P ? (F.dir > 0 ? Math.max(X(P, 29), X(P, 30)) : Math.min(X(P, 29), X(P, 30))) : NaN; };
    const x1 = toeX(f1.from, f1.from.fe), x2 = toeX(f2.from, f2.from.fe), x3 = toeX(f3.from, f3.from.fe), x4 = heelX(f3.to.fs);
    const d = [F.dir * (x2 - x1), F.dir * (x3 - x2), F.dir * (x4 - x3)], tot = d[0] + d[1] + d[2];
    const v = {};
    v.approach = { value: approachSpeed(F, f1.from.fs), frame: f1.from.s };
    if (tot > 0 && d.every((x) => x > 0)) { v.hop = { value: d[0] / tot * 100, frame: f1.from.e }; v.step = { value: d[1] / tot * 100, frame: f2.from.e }; v.jump = { value: d[2] / tot * 100, frame: f3.from.e }; }
    v.stepContact = { value: F.real(timeAt(F.times, f2.from.fe) - timeAt(F.times, f2.from.fs)) * 1000, frame: f2.from.s };
    v.trunk = { value: median([f1, f2, f3].map((f) => { const P = poseAt(F.pts, f.from.fe); return P ? trunkLean(P, F.dir) : NaN; })), frame: f2.from.e };
    const Pl = poseAt(F.pts, f3.to.fs);
    v.reach = { value: Pl ? Math.max(footAhead(Pl, 'L', F.dir, F.legLen), footAhead(Pl, 'R', F.dir, F.legLen)) : null, frame: f3.to.s };
    return { v, moments: [{ label: 'Hop take-off', frame: f1.from.e }, { label: 'Step take-off', frame: f2.from.e }, { label: 'Jump take-off', frame: f3.from.e }, { label: 'Landing', frame: f3.to.s }] };
  },
  hurdles: (F) => {
    const c = jumpCore(F); if (!c) return { error: 'No hurdle clearance was found. Film one hurdle from the side with 2–3 m before and after in view.' };
    const { fl, tk, land, leg } = c;
    // highest hip point in the flight
    let pk = null, py = Infinity;
    for (let i = Math.ceil(fl.a); i <= Math.floor(fl.b); i++) if (F.pts[i]) { const y = midHip(F.pts[i])[1]; if (y < py) { py = y; pk = i; } }
    if (pk == null) return { error: 'The athlete was not tracked over the hurdle.' };
    const Pk = F.pts[pk], Pt = poseAt(F.pts, tk.fe), Pl = poseAt(F.pts, land.fs), Ptd = poseAt(F.pts, tk.fs);
    const v = {};
    const xT = X(Pt, LEGS[leg].toe), xP = midHip(Pk)[0], xL = Pl ? (X(Pl, 31) + X(Pl, 32)) / 2 : NaN;
    const a = F.dir * (xP - xT), b = F.dir * (xL - xP);
    if (a > 0 && b > 0) v.attack = { value: a / (a + b) * 100, frame: tk.e };
    const lead = other(leg);
    v.leadKnee = { value: kneeFlex(Pk, lead), frame: pk };
    v.lean = { value: trunkLean(Pk, F.dir), frame: pk };
    v.rise = { value: (midHip(Ptd)[1] - py) / F.legLen * 100, frame: pk };
    let tr = -Infinity, ti = pk; for (let i = pk; i <= Math.floor(fl.b); i++) if (F.pts[i]) { const P = F.pts[i]; const r = (midHip(P)[1] - Y(P, LEGS[leg].kn)) / F.legLen * 100; if (r > tr) { tr = r; ti = i; } }
    v.trail = { value: Number.isFinite(tr) ? tr : null, frame: ti };
    v.landing = { value: Pl ? footAhead(Pl, land.leg, F.dir, F.legLen) : null, frame: land.s };
    return { v, leg, moments: [{ label: 'Take-off', frame: tk.e }, { label: 'Over the hurdle', frame: pk }, { label: 'Landing', frame: land.s }] };
  },
  'sprint-start': (F) => {
    const idx = F.valid;
    // movement start: hips move forward by 8% of leg length from their resting position
    const hx0 = median(idx.slice(0, Math.max(3, Math.floor(idx.length * 0.1))).map((i) => midHip(F.pts[i] || F.light[i])[0]));
    const mv = idx.find((i) => F.pts[i] && F.dir * (midHip(F.pts[i])[0] - hx0) > 0.08 * F.legLen);
    if (mv == null) return { error: 'No start movement found. Start recording before "Set" and keep the blocks in view.' };
    const setI = idx.filter((i) => i < mv && F.pts[i]).slice(-3)[0];
    if (setI == null) return { error: 'The set position was not in the clip. Start recording before "Set".' };
    const Ps = F.pts[setI];
    const front = F.dir * (X(Ps, 27) - X(Ps, 28)) > 0 ? 'L' : 'R', rear = other(front);
    const v = {};
    v.setFront = { value: 180 - kneeFlex(Ps, front), frame: setI };
    v.setRear = { value: 180 - kneeFlex(Ps, rear), frame: setI };
    const [sx, sy] = midSh(Ps), [hx, hy] = midHip(Ps);
    v.setHips = { value: Math.atan2(sy - hy, Math.abs(sx - hx)) * DEG, frame: setI };
    // block exit: front toe moves forward by 10% leg from its set position
    const toe0 = X(Ps, LEGS[front].toe);
    const ex = idx.find((i) => i > setI && F.pts[i] && F.dir * (X(F.pts[i], LEGS[front].toe) - toe0) > 0.1 * F.legLen);
    if (ex != null) v.exitTrunk = { value: trunkAboveHorizontal(F.pts[ex], F.dir), frame: ex };
    const firsts = [...F.contacts.L, ...F.contacts.R].filter((c) => c.startOk && ex != null && c.fs > ex).sort((a, b) => a.fs - b.fs).slice(0, 3);
    if (firsts.length) {
      v.firstShin = { value: median(firsts.map((c) => { const P = poseAt(F.pts, c.fs); return P ? -shinAngle(P, c.leg, F.dir) : NaN; })), frame: firsts[0].s, n: firsts.length };
      v.firstFoot = { value: median(firsts.map((c) => { const P = poseAt(F.pts, c.fs); return P ? footAhead(P, c.leg, F.dir, F.legLen) : NaN; })), frame: firsts[0].s, n: firsts.length };
      const P2 = poseAt(F.pts, (firsts[1] || firsts[0]).fs); v.accelLean = { value: trunkLean(P2, F.dir), frame: (firsts[1] || firsts[0]).s };
    }
    return { v, leg: front, moments: [{ label: 'Set', frame: setI }, ...(ex != null ? [{ label: 'Block exit', frame: ex }] : []), ...firsts.map((c, k) => ({ label: `Step ${k + 1}`, frame: c.s }))] };
  },
};

// throws: release = peak hand speed in the second half of the clip; block = last front-foot touchdown before it
function throwCore(F) {
  let best = null;
  const from = Math.floor(F.n * 0.25);
  for (const s of 'LR') {
    const wr = LEGS[s].wr;
    for (let i = Math.max(1, from); i < F.n - 1; i++) {
      const u = F.vel(wr, i); if (!u) continue;
      const sp = Math.hypot(u[0], u[1]);
      if (!best || sp > best.sp) best = { s, i, sp, u };
    }
  }
  if (!best) return null;
  // a real release is a fast hand: at least ~4 leg lengths per second (shot put is ~10)
  const unsure = F.slowSource === 'guess' ? 8 : 1;
  if (best.sp / F.legLen < 4 / unsure) return null;
  // throw direction from the hand at release
  const tdir = Math.sign(best.u[0]) || F.dir;
  const Pr = F.pts[best.i];
  const feet = [...F.contacts.L, ...F.contacts.R].filter((c) => c.fs < best.i && c.startOk);
  const frontLeg = Pr ? (tdir * (X(Pr, 27) - X(Pr, 28)) > 0 ? 'L' : 'R') : null;
  const block = feet.filter((c) => c.leg === frontLeg).sort((a, b) => b.fs - a.fs)[0] || null;
  return { rel: best.i, arm: best.s, tdir, frontLeg, block, speedPx: best.sp, uRel: best.u };
}
function throwAnalyser(kind) {
  return (F) => {
    const c = throwCore(F); if (!c || !F.pts[c.rel]) return { error: 'No throw release was found. Tap the thrower (not "whole frame" if others are in view) and film the whole throw from the side.' };
    const Pr = F.pts[c.rel], arm = c.arm, v = {}, dir = c.tdir;
    const g = LEGS[arm];
    if ((kind === 'shot-put' || kind === 'javelin') && Y(Pr, g.wr) > midSh(Pr)[1]) return { error: 'No throw release was found: the fastest hand movement was below the shoulder. Tap the thrower and film the whole throw from the side.' };
    const us = [-1, 0, 1].map((d) => F.vel(g.wr, c.rel + d)).filter(Boolean);
    const vx = median(us.map((u) => u[0])), vy = median(us.map((u) => u[1]));
    v.relAngle = { value: Math.atan2(-vy, dir * vx) * DEG, frame: c.rel };
    if (F.cmPerPx) {
      const gy = median([F.ground.L[c.rel], F.ground.R[c.rel]].filter(Number.isFinite));
      v.relHeight = { value: ((gy - Y(Pr, g.wr)) * F.cmPerPx) / (F.heightCm) * 100, frame: c.rel };
      v.relSpeed = { value: (c.speedPx * F.cmPerPx) / 100, frame: c.rel };
    }
    if (c.frontLeg) v.block = { value: kneeFlex(Pr, c.frontLeg), frame: c.rel };
    v.elbow = { value: elbowBend(Pr, arm), frame: c.rel };
    v.trunk = { value: trunkLean(Pr, dir), frame: c.rel };
    const moments = [{ label: 'Release', frame: c.rel }];
    if (c.block) {
      const Pb = poseAt(F.pts, c.block.fs);
      moments.unshift({ label: kind === 'javelin' ? 'Block' : 'Front foot down', frame: c.block.s });
      if (kind === 'shot-put') v.power = { value: kneeFlex(Pb, other(c.frontLeg)), frame: c.block.s };
      if (kind === 'javelin') {
        v.blockTouch = { value: kneeFlex(Pb, c.frontLeg), frame: c.block.s };
        v.leanBack = { value: trunkLean(Pb, dir), frame: c.block.s };
        v.withdrawal = { value: elbowBend(Pb, arm), frame: c.block.s };
        v.approach = { value: approachSpeed({ ...F, dir }, c.block.fs), frame: c.block.s };
      }
    }
    if (kind === 'javelin') {
      v.blockRel = v.block; delete v.block;
      v.elbowHigh = { value: (midSh(Pr)[1] - Y(Pr, g.el)) / F.legLen * 100, frame: c.rel };
    }
    return { v, moments, throwDir: dir, arm, leg: c.frontLeg };
  };
}
ANALYSERS['shot-put'] = throwAnalyser('shot-put');
ANALYSERS.steeple = (F) => ANALYSERS.hurdles(F);

// ---------- explosive training ----------
const avgKnee = (P) => (kneeFlex(P, 'L') + kneeFlex(P, 'R')) / 2;
const flightHeightCm = (f) => (9.81 * f.dur * f.dur) / 8 * 100;          // flight-time method
const framesWithin = (F, fi, secs) => { const out = []; const t0 = timeAt(F.times, fi); for (let i = Math.round(fi); i >= 0 && i < F.n && Math.abs(F.times[i] - t0) <= Math.abs(secs) * F.slow; i += Math.sign(secs) || 1) out.push(i); return out; };
const maxOver = (F, idx, fn) => { let b = -Infinity, bi = null; for (const i of idx) if (F.pts[i]) { const v = fn(F.pts[i]); if (v > b) { b = v; bi = i; } } return bi == null ? null : { v: b, i: bi }; };
ANALYSERS.explosive = (F, opts) => {
  const ex = opts.exercise || 'cmj';
  const fl = F.flights.filter((f) => realFlight(F, f, 0.1)).sort((a, b) => a.a - b.a);
  if (!fl.length) return { error: 'No jump was found: the feet need to leave the ground with the whole body in view. Tap the athlete and keep the phone still.' };
  const v = {}, moments = [];
  const armsAt = (P) => (midSh(P)[1] - Math.min(Y(P, 15), Y(P, 16))) / F.legLen * 100;
  if (ex === 'pogo') {
    if (fl.length < 3) return { error: 'Pogo needs at least 3 jumps in a row in the clip.' };
    const cts = [], hs = [], kc = [];
    for (let k = 1; k < fl.length; k++) {
      const c = fl[k].from; if (fl[k - 1].to !== c) continue;
      const ct = F.real(timeAt(F.times, c.fe) - timeAt(F.times, c.fs)); cts.push(ct); hs.push(flightHeightCm(fl[k]));
      const m = maxOver(F, Array.from({ length: Math.floor(c.fe) - Math.ceil(c.fs) + 1 }, (_, q) => Math.ceil(c.fs) + q), avgKnee); if (m) kc.push(m.v);
    }
    if (!cts.length) return { error: 'Could not find repeated jumps with ground contacts in between.' };
    v.contact = { value: median(cts) * 1000, frame: fl[1].from.s, n: cts.length };
    v.height = { value: median(hs), frame: fl[1].a, n: hs.length };
    v.rsi = { value: median(hs.map((h, k) => h / 100 / cts[k])), frame: fl[1].from.s, n: cts.length };
    if (kc.length) v.kneeContact = { value: median(kc), frame: fl[1].from.s, n: kc.length };
    fl.slice(0, 6).forEach((f, k) => moments.push({ label: `Jump ${k + 1}`, frame: Math.round(f.a) }));
    return { v, moments };
  }
  const f = [...fl].sort((a, b) => b.dur - a.dur)[0];
  const to = f.from, land = f.to, Po = poseAt(F.pts, to.fe);
  moments.push({ label: 'Take-off', frame: Math.round(to.fe) }, { label: 'Landing', frame: Math.round(land.fs) });
  const before = framesWithin(F, to.fe, -1.0), after = framesWithin(F, land.fs, 0.4);
  const dip = maxOver(F, before, avgKnee), lk = maxOver(F, after, avgKnee);
  if (ex === 'drop') {
    const ct = F.real(timeAt(F.times, to.fe) - timeAt(F.times, to.fs)), h = flightHeightCm(f);
    moments.unshift({ label: 'Ground contact', frame: to.s });
    v.contact = { value: ct * 1000, frame: to.s };
    v.height = { value: h, frame: Math.round(f.a) };
    v.rsi = { value: h / 100 / ct, frame: to.s };
    const kc = maxOver(F, Array.from({ length: Math.max(1, Math.floor(to.fe) - Math.ceil(to.fs) + 1) }, (_, q) => Math.ceil(to.fs) + q), avgKnee);
    if (kc) v.kneeContact = { value: kc.v, frame: kc.i };
    return { v, moments };
  }
  if (Po) v.arms = { value: armsAt(Po), frame: Math.round(to.fe) };
  if (dip) { v.depth = { value: dip.v, frame: dip.i }; moments.unshift({ label: 'Bottom of dip', frame: dip.i }); }
  if (ex === 'cmj') {
    v.height = { value: flightHeightCm(f), frame: Math.round(f.a) };
    if (Po) v.trunk = { value: trunkLean(Po, F.dir), frame: Math.round(to.fe) };
    if (lk) v.landKnee = { value: lk.v, frame: lk.i };
  } else if (ex === 'box') {
    if (F.cmPerPx) {
      const stand = median(F.valid.slice(0, Math.max(3, Math.floor(F.valid.length * 0.15))).map((i) => (F.pts[i] ? midHip(F.pts[i])[1] : NaN)));
      let top = Infinity; for (let i = Math.ceil(f.a); i <= Math.floor(f.b); i++) if (F.pts[i]) top = Math.min(top, midHip(F.pts[i])[1]);
      if (Number.isFinite(stand) && Number.isFinite(top)) v.rise = { value: (stand - top) * F.cmPerPx, frame: Math.round((f.a + f.b) / 2) };
    }
  } else if (ex === 'broad') {
    const Pl = poseAt(F.pts, land.fs);
    if (F.cmPerPx && Po && Pl) {
      const toeX = X(Po, LEGS[to.leg].toe), heelX = F.dir > 0 ? Math.min(X(Pl, 29), X(Pl, 30)) : Math.max(X(Pl, 29), X(Pl, 30));
      v.distance = { value: F.dir * (heelX - toeX) * F.cmPerPx, frame: land.s };
    }
    v.takeoffAngle = { value: hipVelAngle(F, to.fe), frame: Math.round(to.fe) };
    if (lk) { v.landKnee = { value: lk.v, frame: lk.i }; v.landTrunk = { value: trunkLean(F.pts[lk.i], F.dir), frame: lk.i }; }
  }
  return { v, moments };
};

// ---------- weights: reps from the hip path; the bar is followed from the hands ----------
ANALYSERS.weights = (F, opts) => {
  const ex = opts.exercise || 'squat';
  const hy = F.pts.map((P) => (P ? midHip(P)[1] : NaN));
  const bar = (P) => [(X(P, 15) + X(P, 16)) / 2, (Y(P, 15) + Y(P, 16)) / 2];
  // bottoms (lowest hips = largest image y) with hysteresis: a bottom counts once the hips rise again by
  // 12% of leg length; works for sets that start standing (squat) or at the bottom (deadlift, clean)
  const thr = 0.12 * F.legLen, bottoms = [];
  let state = 'bottom', cMax = null, cMin = null;
  for (let i = 0; i < F.n; i++) {
    const y = hy[i]; if (!Number.isFinite(y)) continue;
    if (cMax == null || y > hy[cMax]) cMax = i;
    if (cMin == null || y < hy[cMin]) cMin = i;
    if (state === 'bottom' && hy[cMax] - y > thr) { bottoms.push(cMax); state = 'top'; cMin = i; }
    else if (state === 'top' && y - hy[cMin] > thr) { state = 'bottom'; cMax = i; }
  }
  if (!bottoms.length) return { error: 'No reps were found. Film from the side with the whole body in view, and do at least one full rep.' };
  const v = {}, moments = bottoms.map((b, k) => ({ label: `Rep ${k + 1} ${ex === 'squat' ? 'bottom' : 'start'}`, frame: b }));
  v.reps = { value: bottoms.length, frame: bottoms[0], n: bottoms.length };
  const nextTop = (b) => { let best = null; const t0 = F.times[b]; for (let i = b + 1; i < F.n && F.times[i] - t0 < 4 * F.slow; i++) if (Number.isFinite(hy[i]) && (best == null || hy[i] < hy[best])) best = i; return best; };
  const midFoot = (P) => { const g = LEGS[F.near]; return (X(P, g.heel) + X(P, g.toe)) / 2; };
  const per = (fn) => bottoms.map((b) => fn(b)).filter(Number.isFinite);
  if (ex === 'squat') {
    const standHeel = median(F.valid.map((i) => (F.pts[i] ? Y(F.pts[i], LEGS[F.near].heel) : NaN)).sort((a, b) => b - a).slice(0, 10));
    v.depth = { value: median(per((b) => (hy[b] - (Y(F.pts[b], 25) + Y(F.pts[b], 26)) / 2) / F.legLen * 100)), frame: bottoms[0], n: bottoms.length };
    v.trunk = { value: median(per((b) => trunkLean(F.pts[b], F.dir))), frame: bottoms[0], n: bottoms.length };
    v.heelLift = { value: Math.max(0, median(per((b) => (standHeel - Y(F.pts[b], LEGS[F.near].heel)) / F.legLen * 100))), frame: bottoms[0] };
    v.barMid = { value: median(per((b) => F.dir * (bar(F.pts[b])[0] - midFoot(F.pts[b])) / F.legLen * 100)), frame: bottoms[0] };
    v.upTime = { value: median(per((b) => { const t = nextTop(b); return t == null ? NaN : F.real(F.times[t] - F.times[b]); })), frame: bottoms[0] };
  } else if (ex === 'deadlift') {
    v.startBack = { value: median(per((b) => trunkAboveHorizontal(F.pts[b], F.dir))), frame: bottoms[0] };
    v.barMid = { value: median(per((b) => F.dir * (bar(F.pts[b])[0] - midFoot(F.pts[b])) / F.legLen * 100)), frame: bottoms[0] };
    v.hipsFirst = { value: median(per((b) => {
      const t = nextTop(b); if (t == null) return NaN;
      for (let i = b; i <= t; i++) if (F.pts[i] && bar(F.pts[i])[1] <= (Y(F.pts[i], 25) + Y(F.pts[i], 26)) / 2) return trunkAboveHorizontal(F.pts[b], F.dir) - trunkAboveHorizontal(F.pts[i], F.dir);
      return NaN;
    })), frame: bottoms[0] };
    v.lockout = { value: median(per((b) => { const t = nextTop(b); return t == null ? NaN : trunkLean(F.pts[t], F.dir); })), frame: nextTop(bottoms[0]) ?? bottoms[0] };
    v.upTime = { value: median(per((b) => { const t = nextTop(b); return t == null ? NaN : F.real(F.times[t] - F.times[b]); })), frame: bottoms[0] };
  } else if (ex === 'clean') {
    v.startBack = { value: median(per((b) => trunkAboveHorizontal(F.pts[b], F.dir))), frame: bottoms[0] };
    const reps = bottoms.map((b) => {
      // full extension = fastest upward bar speed after lift-off; catch = lowest hips within 0.8 s after that
      let e = null, ev = 0; const t0 = F.times[b];
      for (let i = b + 1; i < F.n - 1 && F.times[i] - t0 < 2.5 * F.slow; i++) { const u = F.velMid(bar, i); if (u && -u[1] > ev) { ev = -u[1]; e = i; } }
      if (e == null || !F.pts[e]) return null;
      const c = maxOver(F, framesWithin(F, e, 0.8).slice(1), (P) => midHip(P)[1]);
      let loop = 0; const bx0 = bar(F.pts[b])[0];
      for (let i = b; i <= (c ? c.i : e); i++) if (F.pts[i]) loop = Math.max(loop, Math.abs(bar(F.pts[i])[0] - bx0));
      return { e, c: c && c.i, extKnee: avgKnee(F.pts[e]), extTrunk: trunkLean(F.pts[e], F.dir), catchKnee: c ? avgKnee(F.pts[c.i]) : NaN, loop: loop / F.legLen * 100 };
    }).filter(Boolean);
    if (reps.length) {
      v.extKnee = { value: median(reps.map((r) => r.extKnee)), frame: reps[0].e };
      v.extTrunk = { value: median(reps.map((r) => r.extTrunk)), frame: reps[0].e };
      v.catchKnee = { value: median(reps.map((r) => r.catchKnee)), frame: reps[0].c ?? reps[0].e };
      v.barLoop = { value: median(reps.map((r) => r.loop)), frame: reps[0].e };
      moments.push({ label: 'Full extension (rep 1)', frame: reps[0].e }); if (reps[0].c != null) moments.push({ label: 'Catch (rep 1)', frame: reps[0].c });
    }
  }
  return { v, moments };
};
// hammer: both hands on the handle -> follow the midpoint of the wrists; release = its peak speed
ANALYSERS.hammer = (F) => {
  const hands = (P) => [(X(P, 15) + X(P, 16)) / 2, (Y(P, 15) + Y(P, 16)) / 2];
  let best = null;
  for (let i = Math.max(1, Math.floor(F.n * 0.25)); i < F.n - 1; i++) { const u = F.velMid(hands, i); if (!u) continue; const sp = Math.hypot(u[0], u[1]); if (!best || sp > best.sp) best = { i, sp, u }; }
  const unsure = F.slowSource === 'guess' ? 8 : 1;
  if (!best || best.sp / F.legLen < 5 / unsure || !F.pts[best.i]) return { error: 'No hammer release was found. Tap the thrower and film the whole throw from the side.' };
  const Pr = F.pts[best.i], dir = Math.sign(best.u[0]) || F.dir, v = {};
  const us = [-1, 0, 1].map((d) => F.velMid(hands, best.i + d)).filter(Boolean);
  v.relAngle = { value: Math.atan2(-median(us.map((u) => u[1])), dir * median(us.map((u) => u[0]))) * DEG, frame: best.i };
  if (F.cmPerPx) {
    const gy = median([F.ground.L[best.i], F.ground.R[best.i]].filter(Number.isFinite));
    v.relHeight = { value: ((gy - hands(Pr)[1]) * F.cmPerPx) / F.heightCm * 100, frame: best.i };
    v.relSpeed = { value: (best.sp * F.cmPerPx) / 100, frame: best.i };
  }
  v.arms = { value: (elbowBend(Pr, 'L') + elbowBend(Pr, 'R')) / 2, frame: best.i };
  // last turn: the 0.6 s (real) before release
  const t0 = F.times[best.i] - 0.6 * F.slow;
  const turn = []; for (let i = best.i; i >= 0 && F.times[i] >= t0; i--) if (F.pts[i]) turn.push((kneeFlex(F.pts[i], 'L') + kneeFlex(F.pts[i], 'R')) / 2);
  let i0 = best.i; while (i0 > 0 && F.times[i0] > t0) i0--;
  if (turn.length >= 3) v.sit = { value: median(turn), frame: Math.round((i0 + best.i) / 2) };
  v.counter = { value: trunkLean(Pr, dir), frame: best.i };
  return { v, throwDir: dir, moments: [{ label: 'Last turn', frame: i0 }, { label: 'Release', frame: best.i }] };
};
ANALYSERS.discus = throwAnalyser('discus');
ANALYSERS.javelin = throwAnalyser('javelin');
Object.assign(ANALYSERS, CRICKET_ANALYSERS);

// ---------- public: analyse one clip for an event ----------
export function analyzeEvent(eventId, frames, times, opts) {
  const ev = EVENT[eventId];
  const F = prepare(frames, times, { ...opts, family: ev.family });
  if (!F.ok) return { ok: false, error: F.error, event: eventId };
  F.heightCm = opts.heightCm; F.eventId = eventId;
  const res = { ok: true, event: eventId, view: 'side', field: true, pts: F.pts, dir: F.dir, near: F.near, legLen: F.legLen, slow: F.slow, slowSource: F.slowSource,
    fsReal: F.fsReal, noise: F.noise, contacts: F.contacts, n: F.n, warnings: [], metrics: [], steps: [], strikes: [], nSteps: 0 };
  const out = ANALYSERS[eventId](F, opts);
  if (out.error) return { ok: false, event: eventId, error: out.error };
  const near = []; for (const m of out.moments) for (let d = -4; d <= 4; d++) near.push(F.widthAt(m.frame + d));
  // cricket is filmed side-on to the pitch, which shows the batter's chest: those analysers check the view themselves
  if (ev.family !== 'lift' && ev.family !== 'cricket' && median(near) > 0.3) return { ok: false, event: eventId, error: 'At the key moment this looks like a front or back view. These measurements need a side view: film at right angles to the athlete\'s path.' };
  res.moments = out.moments.filter((m) => m.frame != null).sort((a, b) => a.frame - b.frame);
  if (out.throwDir) res.dir = out.throwDir;
  res.leg = out.leg || F.near; res.arm = out.arm || null;
  const still = opts.camera !== 'moving';
  const specs = specsFor(eventId, opts.exercise);
  res.specs = specs; res.exercise = opts.exercise;
  for (const spec of specs) {
    const r = out.v[spec.key];
    if (!r || !Number.isFinite(r.value)) continue;
    if (spec.needsStill && !still) continue;
    if (spec.needsHeight && !opts.heightCm) continue;
    let status = 'ok', side = null, tip = spec.info;
    if (spec.lo != null && r.value < spec.lo && spec.low) { status = 'watch'; side = 'lo'; tip = spec.low.t; }
    if (spec.hi != null && r.value > spec.hi && spec.high) { status = 'watch'; side = 'hi'; tip = spec.high.t; }
    if (spec.lo == null && spec.hi == null) status = 'info';
    res.metrics.push({ key: spec.key, label: spec.label, value: r.value, unit: spec.unit, lo: spec.lo, hi: spec.hi, status, side, tip, frame: r.frame, n: r.n || 1, digits: spec.digits });
  }
  // confidence: field events are Beta -> at most Medium; timing needs real slow motion
  for (const m of res.metrics) {
    let sc = F.noise < 0.012 ? 1 : 0;
    if (/contact|Speed|approach|takeoffAngle|relAngle|height|rsi|Time/.test(m.key) && (F.fsReal < 100 || F.slowSource === 'guess')) sc -= 1;
    if (/height|rsi/.test(m.key) && F.slowSource === 'guess') sc -= 1;
    if (F.legLen < 60) sc -= 1;
    if (m.key === 'armAngle') sc -= 1;                 // depends on the exact release frame, which the ball would show better
    m.conf = sc >= 1 ? 'Medium' : 'Low';
  }
  if (!still) res.warnings.push('The camera followed the athlete, so speeds, angles of travel and distances are left out. Use a tripod to get them.');
  if (!opts.heightCm) res.warnings.push('Add the athlete\'s height to get speeds and heights in real units.');
  if (F.slowSource === 'guess') res.warnings.push('The app could not tell whether this clip is slow motion, so it assumed normal speed. Set "Slow motion" above if it is a slow-motion clip.');
  if (F.fsReal < 100) res.warnings.push(`This clip has ${Math.round(F.fsReal)} frames per real second, so contact times are rough. Film in 240 fps slow motion for timing.`);
  if (F.droppedFrac > 0.25) res.warnings.push(`Part of the clip (${Math.round(F.droppedFrac * 100)}%) was skipped: the person or the camera changed. Tap the athlete and keep the phone still.`);
  if (F.legLen < 60) res.warnings.push(`The athlete is small in the frame (legs about ${Math.round(F.legLen)} pixels), so angles are rough. Film closer.`);
  if (!res.metrics.length) return { ok: false, event: eventId, error: 'Nothing could be measured in this clip. Check the filming guide for this event.' };
  return res;
}
