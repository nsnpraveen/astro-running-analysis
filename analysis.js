// Running gait analysis from MediaPipe pose landmarks (33 points).
// Pure functions: no DOM. Coordinates are in video pixels, y grows downward.

export const LEGS = {
  L: { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27, heel: 29, toe: 31 },
  R: { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28, heel: 30, toe: 32 },
};
const DEG = 180 / Math.PI;
const other = (s) => (s === 'L' ? 'R' : 'L');

export function median(a) {
  const b = a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!b.length) return NaN;
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
function pct(a, q) {
  const b = a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!b.length) return NaN;
  return b[Math.min(b.length - 1, Math.max(0, Math.round(q * (b.length - 1))))];
}

// frames: [{t, p: Float32Array(99) normalized x,y,visibility | null}]
// returns array of Float32Array(99) in pixels (x,y,vis) or null; centred moving average.
export function smoothFrames(frames, W, H, win = 1) {
  const n = frames.length;
  const out = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (!frames[i].p) continue;
    const o = new Float32Array(99);
    for (let k = 0; k < 33; k++) {
      let sx = 0, sy = 0, c = 0;
      for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) {
        const p = frames[j].p;
        if (!p) continue;
        sx += p[k * 3]; sy += p[k * 3 + 1]; c++;
      }
      o[k * 3] = (sx / c) * W;
      o[k * 3 + 1] = (sy / c) * H;
      o[k * 3 + 2] = frames[i].p[k * 3 + 2];
    }
    out[i] = o;
  }
  return out;
}

const X = (P, k) => P[k * 3];
const Y = (P, k) => P[k * 3 + 1];
const V = (P, k) => P[k * 3 + 2];
const dist = (P, a, b) => Math.hypot(X(P, a) - X(P, b), Y(P, a) - Y(P, b));
// interior angle at b, degrees
export function ang3(P, a, b, c) {
  const ux = X(P, a) - X(P, b), uy = Y(P, a) - Y(P, b);
  const vx = X(P, c) - X(P, b), vy = Y(P, c) - Y(P, b);
  const d = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (!d) return NaN;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / d))) * DEG;
}

// ---- per-frame angles -------------------------------------------------
export function kneeFlex(P, s) { const g = LEGS[s]; return 180 - ang3(P, g.hip, g.kn, g.an); }
// thigh relative to vertical, + = knee in front of hip (flexion), - = behind (extension)
export function thighAngle(P, s, dir) {
  const g = LEGS[s];
  return Math.atan2(dir * (X(P, g.kn) - X(P, g.hip)), Y(P, g.kn) - Y(P, g.hip)) * DEG;
}
// shin relative to vertical, + = ankle in front of knee
export function shinAngle(P, s, dir) {
  const g = LEGS[s];
  return Math.atan2(dir * (X(P, g.an) - X(P, g.kn)), Y(P, g.an) - Y(P, g.kn)) * DEG;
}
// ankle dorsiflexion: 0 = foot at right angle to shin, + = toes pulled up
export function ankleDorsi(P, s) {
  const g = LEGS[s];
  const sx = X(P, g.kn) - X(P, g.an), sy = Y(P, g.kn) - Y(P, g.an);
  const fx = X(P, g.toe) - X(P, g.heel), fy = Y(P, g.toe) - Y(P, g.heel);
  const d = Math.hypot(sx, sy) * Math.hypot(fx, fy);
  if (!d) return NaN;
  return 90 - Math.acos(Math.max(-1, Math.min(1, (sx * fx + sy * fy) / d))) * DEG;
}
// foot relative to horizontal, + = toes up (heel first)
export function footAngle(P, s, dir) {
  const g = LEGS[s];
  return Math.atan2(Y(P, g.heel) - Y(P, g.toe), dir * (X(P, g.toe) - X(P, g.heel))) * DEG;
}
// trunk lean, + = forward
export function trunkLean(P, dir) {
  const sx = (X(P, 11) + X(P, 12)) / 2, sy = (Y(P, 11) + Y(P, 12)) / 2;
  const hx = (X(P, 23) + X(P, 24)) / 2, hy = (Y(P, 23) + Y(P, 24)) / 2;
  return Math.atan2(dir * (sx - hx), hy - sy) * DEG;
}
export const midHip = (P) => [(X(P, 23) + X(P, 24)) / 2, (Y(P, 23) + Y(P, 24)) / 2];
// back view: pelvis tilt, + = right hip lower in image
export function pelvisTilt(P) {
  return Math.atan2(Y(P, 24) - Y(P, 23), Math.abs(X(P, 24) - X(P, 23)) || 1) * DEG;
}
// back view: knee frontal angle, + = knee moves inward toward the midline
export function kneeInward(P, s) {
  const g = LEGS[s];
  const mx = (X(P, 23) + X(P, 24)) / 2;
  const hy = Y(P, g.hip), ay = Y(P, g.an);
  const f = ay === hy ? 0.5 : (Y(P, g.kn) - hy) / (ay - hy);
  const lineX = X(P, g.hip) + f * (X(P, g.an) - X(P, g.hip));
  const inward = Math.abs(lineX - mx) - Math.abs(X(P, g.kn) - mx);
  const mag = 180 - ang3(P, g.hip, g.kn, g.an);
  return inward >= 0 ? mag : -mag;
}

// ---- whole-clip analysis ----------------------------------------------
// pts: smoothed frames (pixels) | null ; times: video seconds
// opts: { view:'side'|'back', heightCm:number|null, slow:'auto'|number, fps:number }
export function analyze(pts, times, opts) {
  const n = pts.length;
  const valid = [];
  for (let i = 0; i < n; i++) if (pts[i]) valid.push(i);
  const res = { ok: false, view: opts.view, n, nValid: valid.length };
  if (valid.length < 10) { res.error = 'No runner was found in enough frames. Check the runner is fully in view, head to feet.'; return res; }

  // running direction (side view): toes point the way you run
  let ds = 0;
  for (const i of valid) for (const s of 'LR') {
    const g = LEGS[s], P = pts[i];
    if (V(P, g.toe) > 0.5 && V(P, g.heel) > 0.5) ds += Math.sign(X(P, g.toe) - X(P, g.heel));
  }
  const dir = ds >= 0 ? 1 : -1;
  // near side = the leg the model sees best
  const vis = (s) => median(valid.map((i) => { const g = LEGS[s]; return (V(pts[i], g.hip) + V(pts[i], g.kn) + V(pts[i], g.an)) / 3; }));
  const near = vis('L') >= vis('R') ? 'L' : 'R';
  const legLen = median(valid.map((i) => { const g = LEGS[near]; return dist(pts[i], g.hip, g.kn) + dist(pts[i], g.kn, g.an); }));
  const dtv = median(times.slice(1).map((t, i) => t - times[i])) || 1 / 30;

  // ground contact from the lowest point of each foot
  const contacts = {}, ground = {}, footY = {};
  const tol = 0.05 * legLen;
  for (const s of 'LR') {
    const g = LEGS[s];
    footY[s] = pts.map((P) => (P ? Math.max(Y(P, g.heel), Y(P, g.toe)) : NaN));
    ground[s] = pct(footY[s], 0.95);
    const on = footY[s].map((y) => Number.isFinite(y) && y >= ground[s] - tol);
    // close 1–2 frame gaps (jitter)
    for (let i = 1; i < n - 1; i++) if (!on[i] && pts[i]) {
      for (let gap = 1; gap <= 2; gap++) if (on[i - 1] && i + gap < n && on[i + gap]) { for (let j = i; j < i + gap; j++) on[j] = true; break; }
    }
    const segs = [];
    let st = -1;
    for (let i = 0; i <= n; i++) {
      const v = i < n && on[i];
      if (v && st < 0) st = i;
      if (!v && st >= 0) {
        const e = i - 1;
        if (e - st + 1 >= 2) segs.push({ leg: s, s: st, e, startOk: st > 0 && !!pts[st - 1], endOk: e < n - 1 && !!pts[e + 1] });
        st = -1;
      }
    }
    contacts[s] = segs;
  }
  const strikes = [...contacts.L, ...contacts.R].filter((c) => c.startOk).sort((a, b) => a.s - b.s);

  // step time in video seconds (alternating feet)
  const stepV = [];
  for (let i = 1; i < strikes.length; i++) if (strikes[i].leg !== strikes[i - 1].leg) stepV.push(times[strikes[i].s] - times[strikes[i - 1].s]);
  const medStepV = median(stepV);

  // slow-motion factor: video seconds per real second
  let slow = 1, slowAuto = null;
  if (Number.isFinite(medStepV)) {
    let best = null;
    for (const f of [1, 2, 4, 8, 16]) {
      const cad = 60 / (medStepV / f);
      if (cad >= 120 && cad <= 240) { const d = Math.abs(cad - 172); if (!best || d < best.d) best = { f, d }; }
    }
    slowAuto = best ? best.f : null;
  }
  if (opts.slow === 'auto') slow = slowAuto || (opts.fps >= 90 ? 1 : 8);
  else slow = +opts.slow || 1;
  const real = (tv) => tv / slow;

  const cmPerPx = opts.heightCm ? (0.49 * opts.heightCm) / legLen : null;

  // ---- per contact (step) details
  const steps = [];
  for (const c of [...contacts.L, ...contacts.R].sort((a, b) => a.s - b.s)) {
    const s = c.leg, g = LEGS[s];
    const Ps = pts[c.s], Pe = pts[c.e];
    const row = { leg: s, s: c.s, e: c.e, t: real(times[c.s]), near: s === near };
    if (c.startOk && c.endOk) row.contactMs = real(times[c.e] - times[c.s] + dtv) * 1000;
    if (c.startOk) {
      row.kneeStrike = kneeFlex(Ps, s);
      row.shin = shinAngle(Ps, s, dir);
      row.foot = footAngle(Ps, s, dir);
      row.strike = row.foot > 8 ? 'Heel' : row.foot < -5 ? 'Forefoot' : 'Midfoot';
      const [hx] = midHip(Ps);
      row.ahead = (dir * ((X(Ps, g.heel) + X(Ps, g.toe)) / 2 - hx)) / legLen * 100; // % leg length
      if (cmPerPx) row.aheadCm = row.ahead / 100 * legLen * cmPerPx;
    }
    if (c.endOk) row.hipExt = -thighAngle(Pe, s, dir);
    let mk = -Infinity;
    for (let i = c.s; i <= c.e; i++) if (pts[i]) { const kf = kneeFlex(pts[i], s); if (kf > mk) { mk = kf; row.kneeMaxI = i; } }
    row.kneeMax = Number.isFinite(mk) ? mk : NaN;
    // back view, mid-stance
    const m = Math.floor((c.s + c.e) / 2);
    row.m = m;
    if (pts[m] && Math.abs(X(pts[m], 23) - X(pts[m], 24)) > 0.15 * legLen) {
      const P = pts[m];
      const tilt = pelvisTilt(P); // + right hip lower
      row.pelvicDrop = s === 'L' ? tilt : -tilt; // + = swing-side hip lower
      row.kneeIn = kneeInward(P, s);
    }
    if (c.startOk) {
      const mx = midHip(Ps)[0];
      const hipW = Math.abs(X(Ps, 23) - X(Ps, 24)) || 1;
      const side = Math.sign(X(Ps, g.hip) - mx) || 1;
      if (hipW > 0.15 * legLen) row.width = (side * (X(Ps, g.an) - mx)) / hipW * 100; // % hip width from midline, - = crossover
    }
    steps.push(row);
  }
  const by = (k, f = () => true) => median(steps.filter(f).map((r) => r[k]));
  const nearOnly = (r) => r.near;

  // vertical oscillation: hip travel within each stride (same-foot strike to strike)
  const osc = [];
  for (const s of 'LR') {
    const st = contacts[s].filter((c) => c.startOk);
    for (let k = 1; k < st.length; k++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = st[k - 1].s; i <= st[k].s; i++) if (pts[i]) { const y = midHip(pts[i])[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      if (hi > lo) osc.push(hi - lo);
    }
  }
  const oscPx = median(osc);
  const lean = median(valid.map((i) => trunkLean(pts[i], dir)));

  // ---- summary metrics
  const M = [];
  const add = (key, label, value, unit, lo, hi, tipLo, tipHi, info) => {
    if (!Number.isFinite(value)) return;
    let status = 'ok', tip = info || '', side = null;
    if (lo != null && value < lo) { status = 'watch'; tip = tipLo || tip; side = 'lo'; }
    if (hi != null && value > hi) { status = 'watch'; tip = tipHi || tip; side = 'hi'; }
    M.push({ key, label, value, unit, lo, hi, status, tip, side });
  };
  const cadence = Number.isFinite(medStepV) ? 60 / real(medStepV) : NaN;
  add('cadence', 'Cadence', cadence, 'steps/min', 160, 190,
    'On the low side. Raising it about 5% (a metronome app helps) usually shortens overstriding.',
    'Very quick turnover. Fine when racing; at easy pace check the slow-motion setting is right.',
    'Steps per minute, both feet.');
  add('contact', 'Ground contact time', by('contactMs'), 'ms', 180, 300,
    'Very short contacts — typical of fast running or sprinting.',
    'Long time on the ground. Often improves with higher cadence and less overstriding.',
    'How long each foot stays on the ground.');
  if (opts.view === 'side') {
    add('kneeStrike', 'Knee bend at landing', by('kneeStrike', nearOnly), '°', 10, 30,
      'Landing on a nearly straight knee adds braking and impact. Aim to land with a soft knee, foot under you.',
      'Very bent knee at landing. Can mean sitting low or "Groucho" running.',
      'Knee flexion when the foot first touches down.');
    add('kneeMax', 'Max knee bend on the ground', by('kneeMax', nearOnly), '°', 30, 55,
      'Stiff leg while loaded. Some give in the knee absorbs impact better.',
      'Knee collapses a lot under load. Quad and glute strength helps.',
      'Deepest knee bend while the foot is on the ground.');
    add('shin', 'Shin angle at landing', by('shin', nearOnly), '°', -5, 8,
      'Shin leaning forward at contact — foot is landing well under you.',
      'Foot lands ahead of the knee — a sign of overstriding (braking). Land closer under the hips.',
      'Shin vs. vertical at touchdown; + means foot ahead of knee.');
    const ah = by('ahead', nearOnly);
    if (cmPerPx && Number.isFinite(ah)) add('ahead', 'Foot lands ahead of hip', by('aheadCm', nearOnly), 'cm', null, 25, null,
      'Foot lands far in front of the body. Shorter, quicker steps bring it closer.', 'Horizontal distance from hip to foot at touchdown.');
    else add('ahead', 'Foot lands ahead of hip', ah, '% leg', null, 35, null,
      'Foot lands far in front of the body. Shorter, quicker steps bring it closer.', 'Add your height above to see this in cm.');
    add('hipExt', 'Hip extension at push-off', by('hipExt', nearOnly), '°', 10, 30,
      'Little hip extension at toe-off. Hip-flexor mobility and glute strength help push-off.',
      null, 'How far the thigh reaches behind you as the foot leaves the ground.');
    add('lean', 'Forward trunk lean', lean, '°', 2, 12,
      'Very upright or leaning back. A slight lean from the ankles helps you move forward.',
      'Leaning a lot, likely bending at the waist. Run tall, lean from the ankles.',
      'Shoulders vs. hips relative to vertical.');
    if (Number.isFinite(oscPx)) {
      if (cmPerPx) add('osc', 'Vertical bounce', oscPx * cmPerPx, 'cm', 4, 10, null,
        'Bouncing more than needed — think "run forward, not up".', 'Up-and-down travel of the hips each stride.');
      else add('osc', 'Vertical bounce', (oscPx / legLen) * 100, '% leg', 5, 12, null,
        'Bouncing more than needed — think "run forward, not up".', 'Add your height above to see this in cm.');
    }
    const strikesNear = steps.filter((r) => r.near && r.strike).map((r) => r.strike);
    if (strikesNear.length) {
      const cnt = {}; strikesNear.forEach((k) => (cnt[k] = (cnt[k] || 0) + 1));
      const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
      M.push({ key: 'strike', label: 'Foot strike', text: top, status: 'info', tip: 'Which part of the foot lands first. No single pattern is "correct" — overstriding matters more.' });
    }
  } else {
    add('pelvic', 'Hip drop (swing side)', by('pelvicDrop'), '°', null, 6, null,
      'Hip drops noticeably on the swing side. Side-lying leg raises and single-leg work for the glutes help.',
      'Tilt of the pelvis at mid-stance.');
    add('kneeIn', 'Knee moving inward', by('kneeIn'), '°', null, 8, null,
      'Knee caves toward the midline when loaded. Hip and glute strength usually helps.',
      'Knee angle seen from behind at mid-stance; + = inward.');
    add('width', 'Foot landing from midline', by('width'), '% hip', 0, null,
      'Feet cross the midline (tightrope running). Think of landing on two rails.',
      null, 'Where the foot lands relative to the body centre.');
    const dL = by('contactMs', (r) => r.leg === 'L'), dR = by('contactMs', (r) => r.leg === 'R');
    if (Number.isFinite(dL) && Number.isFinite(dR)) add('asym', 'Left/right contact difference', Math.abs(dL - dR) / ((dL + dR) / 2) * 100, '%', null, 6, null,
      'One side stays on the ground noticeably longer. Worth watching for a niggle on that side.', 'Balance between left and right.');
  }

  // the frame that best shows each finding (worst example)
  const pool = steps.filter((r) => (opts.view === 'side' ? r.near : true));
  const worst = (k, hi, fk = 's') => {
    let b = null;
    for (const r of pool) if (Number.isFinite(r[k]) && (!b || (hi ? r[k] > b[k] : r[k] < b[k]))) b = r;
    return b ? b[fk] : null;
  };
  const firstNear = (strikes.find((c) => opts.view !== 'side' || c.leg === near) || strikes[0] || {}).s ?? valid[valid.length >> 1];
  for (const m of M) {
    const hi = m.side !== 'lo';
    const f = {
      contact: () => worst('contactMs', hi), kneeStrike: () => worst('kneeStrike', hi), kneeMax: () => worst('kneeMax', hi, 'kneeMaxI'),
      shin: () => worst('shin', hi), ahead: () => worst(cmPerPx ? 'aheadCm' : 'ahead', hi), hipExt: () => worst('hipExt', hi, 'e'),
      pelvic: () => worst('pelvicDrop', hi, 'm'), kneeIn: () => worst('kneeIn', hi, 'm'), width: () => worst('width', hi),
      asym: () => worst('contactMs', true),
      lean: () => { let b = null, bv = 0; for (const i of valid) { const v = trunkLean(pts[i], dir); if (b == null || (hi ? v > bv : v < bv)) { b = i; bv = v; } } return b; },
    }[m.key];
    m.frame = (f && f()) ?? firstNear;
  }

  Object.assign(res, {
    ok: true, dir, near, legLen, ground, footY, tol, contacts, strikes, steps, metrics: M,
    slow, slowAuto, cadence, nSteps: strikes.length, dtv,
  });
  if (strikes.length < 2) res.warn = 'Fewer than two foot strikes were found, so timing numbers are missing. A clip with 4+ steps, camera still, works best.';
  return res;
}

// readouts for one frame
export function frameReadout(P, A, i) {
  if (!P || !A || !A.ok) return [];
  const out = [];
  const onL = A.contacts.L.some((c) => i >= c.s && i <= c.e), onR = A.contacts.R.some((c) => i >= c.s && i <= c.e);
  out.push(['Phase', onL && onR ? 'Both feet down' : onL ? 'Left foot on ground' : onR ? 'Right foot on ground' : 'In the air']);
  if (A.view === 'side') {
    const s = A.near, d = A.dir;
    out.push(['Left knee bend', kneeFlex(P, 'L')], ['Right knee bend', kneeFlex(P, 'R')]);
    out.push([`Thigh (${s === 'L' ? 'left' : 'right'})`, thighAngle(P, s, d)]);
    out.push([`Ankle (${s === 'L' ? 'left' : 'right'})`, ankleDorsi(P, s)]);
    out.push(['Trunk lean', trunkLean(P, d)]);
  } else {
    out.push(['Pelvis tilt', pelvisTilt(P)], ['Left knee inward', kneeInward(P, 'L')], ['Right knee inward', kneeInward(P, 'R')]);
  }
  return out;
}
export { other };
