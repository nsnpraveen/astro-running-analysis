// Running gait analysis from MediaPipe pose landmarks (33 points).
// Pure functions, no DOM: used by the app, the unit tests and the benchmark.
// Coordinates are video pixels, y grows downward.
//
// Pipeline (analyze):
//   1. pixels + outlier rejection (rolling median / MAD) + short-gap filling
//   2. slow-motion factor from the step rhythm (first pass on lightly smoothed data)
//   3. zero-phase 2nd-order Butterworth low-pass at 12 Hz real time (standard for running kinematics)
//   4. foot contacts: foot height vs. ground with a noise-adaptive threshold,
//      landing / toe-off refined between frames by extrapolating the foot's descent / ascent to the ground
//   5. metrics at the (fractional) event times, scale from the runner's own body proportions,
//      typical ranges scaled to the runner's height, and a confidence label per metric

export const LEGS = {
  L: { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27, heel: 29, toe: 31 },
  R: { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28, heel: 30, toe: 32 },
};
const DEG = 180 / Math.PI;
export const other = (s) => (s === 'L' ? 'R' : 'L');
export const FILTER_HZ = 12;           // low-pass cutoff, real-time Hz
export const SHOULDER_HEIGHT = 0.818;  // shoulder joint height / stature (Winter anthropometry)

export function median(a) {
  const b = a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!b.length) return NaN;
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
export function pct(a, q) {
  const b = a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!b.length) return NaN;
  return b[Math.min(b.length - 1, Math.max(0, Math.round(q * (b.length - 1))))];
}
export const mad = (a) => { const m = median(a); return 1.4826 * median(a.map((v) => Math.abs(v - m))); };

// ---------- signal processing ----------
// 2nd-order Butterworth low-pass, zero phase (forward-backward), reflect-padded.
export function butterLowpass(x, fcNorm) {
  // fcNorm = cutoff / sampling rate (0..0.5)
  if (!(fcNorm > 0) || fcNorm >= 0.45 || x.length < 4) return x.slice();
  const K = Math.tan(Math.PI * fcNorm), s2 = Math.SQRT2, n = 1 / (1 + s2 * K + K * K);
  const b0 = K * K * n, b1 = 2 * b0, b2 = b0, a1 = 2 * (K * K - 1) * n, a2 = (1 - s2 * K + K * K) * n;
  const pad = Math.min(x.length - 1, 12);
  const ext = [];
  for (let i = pad; i >= 1; i--) ext.push(2 * x[0] - x[i]);
  for (const v of x) ext.push(v);
  for (let i = 1; i <= pad; i++) ext.push(2 * x[x.length - 1] - x[x.length - 1 - i]);
  const run = (v) => {
    const y = new Array(v.length); let x1 = v[0], x2 = v[0], y1 = v[0], y2 = v[0];
    for (let i = 0; i < v.length; i++) { const o = b0 * v[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v[i]; y2 = y1; y1 = o; y[i] = o; }
    return y;
  };
  const f = run(ext).reverse(), g = run(f).reverse();
  return g.slice(pad, pad + x.length);
}
const movingAvg = (x, w = 1) => x.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(x.length - 1, i + w); j++) { s += x[j]; c++; } return s / c; });

// frames: [{t, p: Float32Array(99) normalized x,y,visibility | null}] -> pixel arrays with outliers removed and short gaps filled.
export function cleanFrames(frames, W, H, maxGap = 4) {
  const n = frames.length;
  const X = [], Y = [], V = [];
  for (let k = 0; k < 33; k++) { X.push(new Array(n).fill(NaN)); Y.push(new Array(n).fill(NaN)); V.push(new Array(n).fill(0)); }
  for (let i = 0; i < n; i++) {
    const p = frames[i].p; if (!p) continue;
    for (let k = 0; k < 33; k++) { X[k][i] = p[k * 3] * W; Y[k][i] = p[k * 3 + 1] * H; V[k][i] = p[k * 3 + 2]; }
  }
  // scale for outlier limits: median leg length (hip-knee-ankle) over both legs
  const legs = [];
  for (let i = 0; i < n; i++) for (const g of [LEGS.L, LEGS.R]) {
    const a = Math.hypot(X[g.hip][i] - X[g.kn][i], Y[g.hip][i] - Y[g.kn][i]), b = Math.hypot(X[g.kn][i] - X[g.an][i], Y[g.kn][i] - Y[g.an][i]);
    if (Number.isFinite(a + b)) legs.push(a + b);
  }
  const L = median(legs) || Math.min(W, H) / 3;
  // one person, one steady stretch: drop frames whose body size is far from typical (another person,
  // a zoom or a camera move), split where the hips jump, and keep the longest stretch
  const size = [];
  for (let i = 0; i < n; i++) {
    const v = [LEGS.L, LEGS.R].map((g) => Math.hypot(X[g.hip][i] - X[g.kn][i], Y[g.hip][i] - Y[g.kn][i]) + Math.hypot(X[g.kn][i] - X[g.an][i], Y[g.kn][i] - Y[g.an][i])).filter(Number.isFinite);
    size.push(v.length ? Math.max(...v) : NaN);
  }
  const mS = median(size);
  const keep = size.map((v) => Number.isFinite(v) && v > 0.6 * mS && v < 1.6 * mS);
  const runs = []; let cur = null, last = -1;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    const hx = (X[23][i] + X[24][i]) / 2, hy = (Y[23][i] + Y[24][i]) / 2;
    const jump = last >= 0 ? Math.hypot(hx - (X[23][last] + X[24][last]) / 2, hy - (Y[23][last] + Y[24][last]) / 2) : 0;
    if (!cur || i - last > 8 || jump > 0.8 * mS * Math.max(1, (i - last) / 2)) { cur = { a: i, b: i, c: 0 }; runs.push(cur); }
    cur.b = i; cur.c++; last = i;
  }
  const best = runs.sort((p, q) => q.c - p.c)[0];
  let dropped = 0, had = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(size[i])) had++;
    if (!best || i < best.a || i > best.b || !keep[i]) {
      if (Number.isFinite(size[i])) dropped++;
      for (let k = 0; k < 33; k++) { X[k][i] = NaN; Y[k][i] = NaN; }
    }
  }
  const droppedFrac = had ? dropped / had : 0;
  // outliers: deviation from a 7-frame rolling median, beyond max(4.5 * MAD, 6% leg)
  for (let k = 0; k < 33; k++) for (const S of [X[k], Y[k]]) {
    const med = S.map((_, i) => median(S.slice(Math.max(0, i - 3), i + 4)));
    const res = S.map((v, i) => v - med[i]);
    const lim = Math.max(4.5 * mad(res), 0.06 * L);
    for (let i = 0; i < n; i++) if (Number.isFinite(S[i]) && Math.abs(res[i]) > lim) S[i] = NaN;
  }
  // fill short gaps linearly (per coordinate)
  const fill = (S) => {
    let i = 0;
    while (i < n) {
      if (Number.isFinite(S[i])) { i++; continue; }
      let j = i; while (j < n && !Number.isFinite(S[j])) j++;
      if (i > 0 && j < n && j - i <= maxGap) for (let q = i; q < j; q++) S[q] = S[i - 1] + ((S[j] - S[i - 1]) * (q - i + 1)) / (j - i + 1);
      i = j;
    }
  };
  for (let k = 0; k < 33; k++) { fill(X[k]); fill(Y[k]); }
  return { X, Y, V, n, legGuess: L, droppedFrac };
}

// Filter every coordinate per contiguous segment. fcNorm: cutoff / per-frame sampling rate.
export function filterSeries(C, fcNorm) {
  const out = { X: [], Y: [], V: C.V, n: C.n };
  for (const key of ['X', 'Y']) for (let k = 0; k < 33; k++) {
    const S = C[key][k], o = new Array(C.n).fill(NaN);
    let i = 0;
    while (i < C.n) {
      if (!Number.isFinite(S[i])) { i++; continue; }
      let j = i; while (j < C.n && Number.isFinite(S[j])) j++;
      const seg = S.slice(i, j);
      const f = seg.length >= 10 ? butterLowpass(seg, fcNorm) : movingAvg(seg, 1);
      for (let q = 0; q < f.length; q++) o[i + q] = f[q];
      i = j;
    }
    out[key].push(o);
  }
  return out;
}
// series -> per-frame Float32Array(99) (x, y, visibility) or null if the core joints are missing
export function toPts(C) {
  const core = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
  const out = new Array(C.n).fill(null);
  for (let i = 0; i < C.n; i++) {
    if (core.some((k) => !Number.isFinite(C.X[k][i]) || !Number.isFinite(C.Y[k][i]))) continue;
    const o = new Float32Array(99);
    for (let k = 0; k < 33; k++) { o[k * 3] = C.X[k][i]; o[k * 3 + 1] = C.Y[k][i]; o[k * 3 + 2] = C.V[k][i]; }
    out[i] = o;
  }
  return out;
}

// Backwards-compatible helper: light 3-frame smoothing in pixels (used for live previews).
export function smoothFrames(frames, W, H, win = 1) {
  const C = cleanFrames(frames, W, H);
  const S = { X: C.X.map((s) => movingAvgNaN(s, win)), Y: C.Y.map((s) => movingAvgNaN(s, win)), V: C.V, n: C.n };
  return toPts(S);
}
export function movingAvgNaN(x, w) { return x.map((v, i) => { if (!Number.isFinite(v)) return NaN; let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(x.length - 1, i + w); j++) if (Number.isFinite(x[j])) { s += x[j]; c++; } return s / c; }); }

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

// linear interpolation of a pose at a fractional frame index
export function poseAt(pts, fi) {
  const i = Math.floor(fi), u = fi - i;
  const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)];
  if (!a) return b || null; if (!b || u === 0) return a;
  const o = new Float32Array(99);
  for (let k = 0; k < 99; k++) o[k] = a[k] + (b[k] - a[k]) * u;
  return o;
}
export const timeAt = (times, fi) => { const i = Math.floor(fi), u = fi - i; return i + 1 < times.length ? times[i] + (times[i + 1] - times[i]) * u : times[i]; };

// ---------- step rhythm ----------
// Step period (in frames) from the hip's vertical bounce, which repeats once per step.
// Normalized autocorrelation on the longest gap-free stretch, parabolic peak refinement.
export function stepPeriodFrames(y) {
  let best = [0, 0], i = 0;
  while (i < y.length) { if (!Number.isFinite(y[i])) { i++; continue; } let j = i; while (j < y.length && Number.isFinite(y[j])) j++; if (j - i > best[1] - best[0]) best = [i, j]; i = j; }
  const seg = y.slice(best[0], best[1]);
  const n = seg.length; if (n < 12) return NaN;
  // remove slow drift with a centred moving average over ~n/3 frames
  const w = Math.max(3, Math.floor(n / 6));
  const base = seg.map((_, k) => { let s = 0, c = 0; for (let q = Math.max(0, k - w); q <= Math.min(n - 1, k + w); q++) { s += seg[q]; c++; } return s / c; });
  const d = seg.map((v, k) => v - base[k]);
  const ac = (lag) => { let s = 0, a = 0, b = 0; for (let k = 0; k + lag < n; k++) { s += d[k] * d[k + lag]; a += d[k] * d[k]; b += d[k + lag] * d[k + lag]; } return s / Math.sqrt(a * b || 1); };
  const maxLag = Math.floor(n / 2), r = [1];
  for (let lag = 1; lag <= maxLag; lag++) r.push(ac(lag));
  // first lag where r turns negative, then the highest peak after it; prefer the shortest strong peak
  let k0 = 1; while (k0 < r.length && r[k0] > 0) k0++;
  const peaks = [];
  for (let lag = Math.max(2, k0); lag < r.length - 1; lag++) if (r[lag] > r[lag - 1] && r[lag] >= r[lag + 1] && r[lag] > 0.2) peaks.push(lag);
  if (!peaks.length) return NaN;
  const top = Math.max(...peaks.map((l) => r[l]));
  const lag = peaks.find((l) => r[l] >= 0.75 * top);
  const a = r[lag - 1], b = r[lag], c = r[lag + 1], den = a - 2 * b + c;
  return lag + (den ? (0.5 * (a - c)) / den : 0);
}

// ---------- foot contacts ----------
// Hysteresis: a contact starts below tol and ends above 2*tol; contacts shorter than minLen frames are
// dropped and gaps shorter than minGap frames are closed. Landing and toe-off are refined between frames.
export function detectContactsH(h, tol, leg, pts, minLen, minGap, win) {
  const n = h.length;
  const on = new Array(n).fill(false);
  let state = false;
  for (let i = 0; i < n; i++) {
    const v = h[i];
    if (!Number.isFinite(v)) { state = false; continue; }
    if (!state && v < tol) state = true; else if (state && v > 2 * tol) state = false;
    on[i] = state;
  }
  // close short gaps
  for (let i = 0; i < n; i++) if (!on[i]) {
    let j = i; while (j < n && !on[j] && Number.isFinite(h[j])) j++;
    if (i > 0 && on[i - 1] && j < n && on[j] && j - i <= minGap) for (let q = i; q < j; q++) on[q] = true;
    i = j;
  }
  const segs = [];
  let st = -1;
  for (let i = 0; i <= n; i++) {
    const v = i < n && on[i];
    if (v && st < 0) st = i;
    if (!v && st >= 0) {
      const e = i - 1;
      if (e - st + 1 >= minLen) {
        const startOk = st > 0 && Number.isFinite(h[st - 1]) && !!pts[st - 1];
        const endOk = e < n - 1 && Number.isFinite(h[e + 1]) && !!pts[e + 1];
        const plateau = median(h.slice(st, e + 1));
        let fs = st, fe = e;
        if (startOk) fs = refine(h, st - 1, -1, plateau, tol, st, e, win) ?? st;
        if (endOk) fe = refine(h, e + 1, +1, plateau, tol, st, e, win) ?? e;
        if (fe - fs < 1) { fs = st; fe = e; }
        segs.push({ leg, s: st, e, fs, fe, startOk, endOk });
      }
      st = -1;
    }
  }
  return segs;
}

// Fit through the clearly airborne samples next to the contact (between 1.5x and 8x the threshold above the
// plateau) and return the fractional frame where the foot meets the plateau. Landing: the foot arrives with
// speed, so height is ~linear in time. Toe-off: the toe leaves from rest and accelerates, so sqrt(height) is
// ~linear in time. The result may move inside the contact run, because the threshold makes the run start
// early and end late.
function refine(h, i0, step, plateau, tol, runS, runE, win = 3) {
  const idx = [];
  for (let i = i0, walked = 0; i >= 0 && i < h.length && idx.length < 3 && walked < win + 2; i += step, walked++) { if (!Number.isFinite(h[i])) break; if (h[i] - plateau > 8 * tol) break; if (h[i] - plateau >= 1.5 * tol) idx.push(i); }
  if (idx.length < 2) {
    return null;
  }
  const g = (i) => (step > 0 ? Math.sqrt(Math.max(0, h[i] - plateau)) : h[i] - plateau);
  let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const i of idx) { const v = g(i); sx += i; sy += v; sxx += i * i; sxy += i * v; }
  const m = idx.length, b = (m * sxy - sx * sy) / (m * sxx - sx * sx || 1), a = (sy - b * sx) / m;
  // before landing height falls as the frame index rises (b < 0); after toe-off it rises (b > 0)
  if (!(Math.abs(b) > 1e-6) || Math.sign(b) !== step) return null;
  const fi = -a / b;
  // trust the extrapolation only close to where the threshold was crossed (within ~60 ms inside the run)
  const edge = step < 0 ? runS : runE;
  const lo = step < 0 ? idx[0] : Math.max(runS, edge - win), hi = step < 0 ? Math.min(runE, edge + win) : idx[0];
  if (fi < lo - 0.5 || fi > hi + 0.5) return null;
  return Math.max(lo, Math.min(hi, fi));
}

// ---------- typical ranges (scaled to the runner, by race distance) ----------
// Adult targets at race pace; juniors usually sit at the easier end. cadTarget/cadRange steer the
// slow-motion detection (sprinters step much faster than distance runners).
export const PROFILES = {
  general: { cad: [160, 190], cadTarget: 172, cadRange: [115, 245], contact: [180, 300], kneeStrike: [10, 30], kneeMax: [30, 55], shin: [-5, 8], ahead: 0.14, aheadPct: 35, hipExt: [10, 30], lean: [2, 12], osc: [0.025, 0.06] },
  sprint: { cad: [200, 265], cadTarget: 235, cadRange: [150, 320], contact: [80, 140], kneeStrike: [10, 32], kneeMax: [25, 50], shin: [-12, 4], ahead: 0.09, aheadPct: 22, hipExt: [15, 35], lean: [3, 15], osc: [0.02, 0.05] },
  '400': { cad: [185, 240], cadTarget: 212, cadRange: [140, 300], contact: [95, 160], kneeStrike: [10, 30], kneeMax: [28, 52], shin: [-10, 6], ahead: 0.11, aheadPct: 28, hipExt: [12, 32], lean: [3, 14], osc: [0.02, 0.055] },
  '800': { cad: [175, 225], cadTarget: 198, cadRange: [130, 280], contact: [120, 200], kneeStrike: [10, 30], kneeMax: [30, 55], shin: [-8, 7], ahead: 0.12, aheadPct: 30, hipExt: [12, 30], lean: [3, 12], osc: [0.025, 0.06] },
  distance: { cad: [168, 200], cadTarget: 180, cadRange: [120, 255], contact: [160, 260], kneeStrike: [10, 30], kneeMax: [30, 55], shin: [-6, 8], ahead: 0.13, aheadPct: 33, hipExt: [10, 28], lean: [2, 12], osc: [0.025, 0.06] },
};
export function ranges(heightCm, profile = 'general') {
  const h = heightCm || 170, d = h - 170, P = PROFILES[profile] || PROFILES.general;
  return {
    cadence: [Math.round(P.cad[0] - 0.35 * d), Math.round(P.cad[1] - 0.35 * d)],
    contact: P.contact,
    kneeStrike: P.kneeStrike, kneeMax: P.kneeMax, shin: P.shin,
    aheadCm: [null, Math.round(P.ahead * h)], aheadPct: [null, P.aheadPct],
    hipExt: P.hipExt, lean: P.lean,
    oscCm: [Math.round(P.osc[0] * h * 10) / 10, Math.round(P.osc[1] * h * 10) / 10], oscPct: [5, 12],
    pelvic: [null, 6], kneeIn: [null, 8], width: [0, null], asym: [null, 6],
  };
}

// ---------- whole-clip analysis ----------
// frames: raw detections [{t, p}] ; times: video seconds
// opts: { W, H, view:'side'|'back', heightCm:number|null, slow:'auto'|number, fps:number }
export function analyze(frames, times, opts) {
  const { W, H } = opts;
  const C = cleanFrames(frames, W, H);
  const n = C.n;
  const light = toPts({ X: C.X.map((s) => movingAvgNaN(s, 1)), Y: C.Y.map((s) => movingAvgNaN(s, 1)), V: C.V, n });
  const res = { ok: false, view: opts.view, n, nValid: light.filter(Boolean).length };
  if (res.nValid < 10) { res.error = 'No runner was found in enough frames. Check the runner is fully in view, head to feet.'; return res; }
  const dtv = median(times.slice(1).map((t, i) => t - times[i])) || 1 / 30;

  // step rhythm from the hip bounce -> slow-motion factor
  const hipY = light.map((P) => (P ? (P[23 * 3 + 1] + P[24 * 3 + 1]) / 2 : NaN));
  const perF = stepPeriodFrames(hipY);
  const stepV = perF * dtv;
  let slowAuto = null;
  if (Number.isFinite(stepV)) {
    let best = null;
    // a file at 50 fps or more plays in real time (raw 60/120/240 fps); only ~30 fps exports can carry
    // slow motion baked in
    const cands = opts.fps >= 50 ? [1] : [1, 2, 4, 8, 16];
    const P = PROFILES[opts.profile] || PROFILES.general;
    for (const f of cands) { const cad = 60 / (stepV / f); if (cad >= P.cadRange[0] && cad <= P.cadRange[1]) { const d = Math.abs(Math.log(cad / P.cadTarget)); if (!best || d < best.d) best = { f, d }; } }
    slowAuto = best ? best.f : null;
  }
  const slow = opts.slow === 'auto' ? slowAuto || (opts.fps >= 50 ? 1 : 8) : +opts.slow || 1;
  const fsReal = slow / dtv;
  // angles: Butterworth at FILTER_HZ real time; foot heights for events: lighter filter (25 Hz) keeps landings sharp
  const pts = toPts(filterSeries(C, FILTER_HZ / fsReal));
  const evPts = toPts(filterSeries(C, 25 / fsReal));
  const A = analyzePts(pts, times, { ...opts, slow }, dtv, { evPts, stepV, fsReal, slowAuto });
  if (!A.ok) return A;
  // noise: high-frequency residual of raw vs filtered points, relative to leg length
  const resid = [];
  for (let i = 0; i < n; i++) if (pts[i] && light[i]) for (const k of [23, 24, 25, 26, 27, 28, 29, 31]) resid.push(Math.hypot(C.X[k][i] - pts[i][k * 3], C.Y[k][i] - pts[i][k * 3 + 1]));
  A.noise = median(resid) / A.legLen;
  A.fsReal = fsReal;
  A.slowAuto = slowAuto;
  // ---- quality checks
  A.warnings = A.warnings || [];
  if (C.droppedFrac > 0.25) A.warnings.push(`Part of the clip (${Math.round(C.droppedFrac * 100)}%) was skipped: the person or the camera changed. For best results keep the phone still and tap the runner.`);
  if (A.legLen < 60) A.warnings.push(`The runner is small in the frame (legs about ${Math.round(A.legLen)} pixels long), so angles are rough. Film from 3–5 m so the runner fills about two-thirds of the frame height.`);
  if (A.noise > 0.025) A.warnings.push('The joints were hard to track in this clip (blur, low light or loose clothing), so treat the numbers as rough.');
  // plausibility: timings a human runner can actually produce. Implausible timings on a poor clip -> no report.
  const val = (k) => (A.metrics.find((m) => m.key === k) || {}).value;
  const cad = val('cadence'), ct = val('contact'), odd = [];
  const sprint = ['sprint', '400'].includes(opts.profile);
  if (Number.isFinite(cad) && (cad < 130 || cad > (sprint ? 320 : 240))) odd.push(`a step rate of ${Math.round(cad)} per minute`);
  if (Number.isFinite(ct) && (ct < (sprint ? 60 : 90) || ct > 450)) odd.push(`ground contacts of ${Math.round(ct)} ms`);
  const poor = C.droppedFrac > 0.3 || A.legLen < 60 || A.nSteps < 4 || A.noise > 0.025;
  if (!odd.length && poor && A.nSteps < 3) odd.push(`only ${A.nSteps} landing${A.nSteps === 1 ? '' : 's'} of the same runner`);
  if (odd.length && poor) {
    return { ok: false, view: opts.view, n, nValid: res.nValid, warnings: A.warnings,
      error: `This clip can't be measured reliably (it gives ${odd.join(' and ')}). Film one runner side-on with the phone still, 3–5 m away, for at least 4 steps, then tap the runner.` };
  }
  if (odd.length) A.warnings.push(`Unusual timing (${odd.join(' and ')}). Check the slow-motion setting matches the clip.`);
  A.stepVFromBounce = stepV;
  attachConfidence(A, opts);
  return A;
}

function analyzePts(pts, times, opts, dtv, prev) {
  const n = pts.length;
  const valid = [];
  for (let i = 0; i < n; i++) if (pts[i]) valid.push(i);
  const res = { ok: false, view: opts.view, n, nValid: valid.length, pts };
  if (valid.length < 10) { res.error = 'No runner was found in enough frames. Check the runner is fully in view, head to feet.'; return res; }

  let dir = 0, near = null;
  {
    let ds = 0;
    for (const i of valid) for (const s of 'LR') {
      const g = LEGS[s], P = pts[i];
      if (V(P, g.toe) > 0.5 && V(P, g.heel) > 0.5) ds += Math.sign(X(P, g.toe) - X(P, g.heel));
    }
    dir = ds >= 0 ? 1 : -1;
    const vis = (s) => median(valid.map((i) => { const g = LEGS[s]; return (V(pts[i], g.hip) + V(pts[i], g.kn) + V(pts[i], g.an)) / 3; }));
    near = vis('L') >= vis('R') ? 'L' : 'R';
  }
  const legLen = median(valid.map((i) => { const g = LEGS[near]; return dist(pts[i], g.hip, g.kn) + dist(pts[i], g.kn, g.an); }));

  // foot height above ground, per foot, from the lightly filtered points (events stay sharp)
  const ev = (prev && prev.evPts) || pts;
  const perRealS = (prev && prev.fsReal) || 30 / (opts.slow === 'auto' ? 1 : +opts.slow || 1);
  const minLen = Math.max(2, Math.round(0.06 * perRealS));   // contacts last at least 60 ms
  // a foot cannot leave the ground and land again within a quarter of a stride (the swing takes longer),
  // so shorter gaps are noise; without a rhythm estimate, ignore flicker shorter than 40 ms
  const strideF = prev && Number.isFinite(prev.stepV) ? (2 * prev.stepV) / dtv : NaN;
  const minGap = Math.max(1, Math.round(0.04 * perRealS), Number.isFinite(strideF) ? Math.round(0.25 * strideF) : 0);
  const contacts = {}, ground = {}, footY = {}, tolBy = {};
  for (const s of 'LR') {
    const g = LEGS[s];
    footY[s] = ev.map((P) => (P ? Math.max(Y(P, g.heel), Y(P, g.toe)) : NaN));
    ground[s] = pct(footY[s], 0.92);
    const h = footY[s].map((y) => ground[s] - y);
    // noise-adaptive threshold: jitter of the foot near the ground, from second differences
    // (a resting foot has none, so what is left is measurement noise)
    const d2 = [];
    for (let i = 1; i < h.length - 1; i++) if ([h[i - 1], h[i], h[i + 1]].every(Number.isFinite) && h[i] < 0.05 * legLen) d2.push(h[i] - (h[i - 1] + h[i + 1]) / 2);
    const sigma = d2.length > 5 ? mad(d2) / Math.sqrt(1.5) : 0.01 * legLen;
    const tol = Math.max(0.015 * legLen, 3 * sigma);
    tolBy[s] = tol;
    contacts[s] = detectContactsH(h, tol, s, ev, minLen, minGap, Math.max(3, Math.round(0.06 * perRealS)));
  }
  const strikes = [...contacts.L, ...contacts.R].filter((c) => c.startOk).sort((a, b) => a.fs - b.fs);

  // step time in video seconds (alternating feet), stride/2 as a fallback
  const stepV = [];
  for (let i = 1; i < strikes.length; i++) if (strikes[i].leg !== strikes[i - 1].leg) stepV.push(timeAt(times, strikes[i].fs) - timeAt(times, strikes[i - 1].fs));
  for (const s of 'LR') { const st = contacts[s].filter((c) => c.startOk); for (let k = 1; k < st.length; k++) stepV.push((timeAt(times, st[k].fs) - timeAt(times, st[k - 1].fs)) / 2); }
  let medStepV = median(stepV);
  const bounce = prev && prev.stepV;
  if (Number.isFinite(bounce) && (!Number.isFinite(medStepV) || stepV.length < 3 || Math.abs(medStepV / bounce - 1) > 0.2)) medStepV = bounce;
  const slow = opts.slow === 'auto' ? 1 : +opts.slow || 1;
  const slowAuto = prev ? prev.slowAuto : null;
  const real = (tv) => tv / slow;

  // body scale: shoulder height chain (ankle height + shank + thigh + trunk) = 0.818 x stature
  let cmPerPx = null;
  if (opts.heightCm) {
    const g = LEGS[near];
    const anH = median(contacts[near].flatMap((c) => { const o = []; for (let i = c.s; i <= c.e; i++) if (pts[i]) o.push(ground[near] - Y(pts[i], g.an)); return o; }));
    const chain = median(valid.map((i) => { const P = pts[i]; const sx = (X(P, 11) + X(P, 12)) / 2, sy = (Y(P, 11) + Y(P, 12)) / 2; const [hx, hy] = midHip(P); return dist(P, g.an, g.kn) + dist(P, g.kn, g.hip) + Math.hypot(sx - hx, sy - hy); }));
    const sh = chain + (Number.isFinite(anH) && anH > 0 ? anH : 0.039 / 0.818 * chain);
    cmPerPx = (SHOULDER_HEIGHT * opts.heightCm) / sh;
  }

  // ---- per contact (step) details, at fractional event times
  const steps = [];
  for (const c of [...contacts.L, ...contacts.R].sort((a, b) => a.fs - b.fs)) {
    const s = c.leg, g = LEGS[s];
    const Ps = poseAt(pts, c.fs), Pe = poseAt(pts, c.fe);
    const row = { leg: s, s: Math.round(c.fs), e: Math.round(c.fe), fs: c.fs, fe: c.fe, t: real(timeAt(times, c.fs)), near: s === near };
    if (c.startOk && c.endOk) row.contactMs = real(timeAt(times, c.fe) - timeAt(times, c.fs)) * 1000;
    if (c.startOk && Ps) {
      row.kneeStrike = kneeFlex(Ps, s);
      row.shin = shinAngle(Ps, s, dir);
      row.foot = footAngle(Ps, s, dir);
      row.strike = row.foot > 8 ? 'Heel' : row.foot < -5 ? 'Forefoot' : 'Midfoot';
      const [hx] = midHip(Ps);
      row.ahead = (dir * ((X(Ps, g.heel) + X(Ps, g.toe)) / 2 - hx)) / legLen * 100; // % leg length
      if (cmPerPx) row.aheadCm = (row.ahead / 100) * legLen * cmPerPx;
    }
    if (c.endOk && Pe) {
      // peak hip extension around toe-off (last 30% of stance to just after)
      let best = -thighAngle(Pe, s, dir);
      const a = Math.max(0, Math.floor(c.fe - 0.3 * (c.fe - c.fs))), b = Math.min(n - 1, Math.ceil(c.fe + 1));
      for (let i = a; i <= b; i++) if (pts[i]) best = Math.max(best, -thighAngle(pts[i], s, dir));
      row.hipExt = best;
    }
    let mk = -Infinity;
    for (let i = Math.ceil(c.fs); i <= Math.floor(c.fe); i++) if (pts[i]) { const kf = kneeFlex(pts[i], s); if (kf > mk) { mk = kf; row.kneeMaxI = i; } }
    row.kneeMax = Number.isFinite(mk) ? mk : NaN;
    const m = Math.round((c.fs + c.fe) / 2);
    row.m = m;
    if (pts[m] && Math.abs(X(pts[m], 23) - X(pts[m], 24)) > 0.15 * legLen) {
      const P = pts[m];
      const tilt = pelvisTilt(P);
      row.pelvicDrop = s === 'L' ? tilt : -tilt;
      row.kneeIn = kneeInward(P, s);
    }
    if (c.startOk && Ps) {
      const mx = midHip(Ps)[0];
      const hipW = Math.abs(X(Ps, 23) - X(Ps, 24)) || 1;
      const side = Math.sign(X(Ps, g.hip) - mx) || 1;
      if (hipW > 0.15 * legLen) row.width = (side * (X(Ps, g.an) - mx)) / hipW * 100;
    }
    steps.push(row);
  }
  const pool = (k, f = () => true) => steps.filter(f).map((r) => r[k]).filter(Number.isFinite);
  const by = (k, f) => median(pool(k, f));
  const nearOnly = (r) => r.near;

  // vertical oscillation: hip travel within each stride
  const osc = [];
  for (const s of 'LR') {
    const st = contacts[s].filter((c) => c.startOk);
    for (let k = 1; k < st.length; k++) {
      let lo = Infinity, hi = -Infinity, okAll = true;
      for (let i = st[k - 1].s; i <= st[k].s; i++) { if (!pts[i]) { okAll = false; break; } const y = midHip(pts[i])[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      if (okAll && hi > lo) osc.push(hi - lo);
    }
  }
  const oscPx = median(osc);
  const lean = median(valid.map((i) => trunkLean(pts[i], dir)));

  // ---- summary metrics
  const R = ranges(opts.heightCm, opts.profile);
  const M = [];
  const add = (key, label, value, unit, [lo, hi], tipLo, tipHi, info, n) => {
    if (!Number.isFinite(value)) return;
    let status = 'ok', tip = info || '', side = null;
    if (lo != null && value < lo) { status = 'watch'; tip = tipLo || tip; side = 'lo'; }
    if (hi != null && value > hi) { status = 'watch'; tip = tipHi || tip; side = 'hi'; }
    M.push({ key, label, value, unit, lo, hi, status, tip, side, n });
  };
  const cadence = Number.isFinite(medStepV) ? 60 / real(medStepV) : NaN;
  add('cadence', 'Cadence', cadence, 'steps/min', R.cadence,
    'On the low side. Raising it about 5% (a metronome app helps) usually shortens overstriding.',
    'Very quick turnover. Fine when racing; at easy pace check the slow-motion setting is right.',
    'Steps per minute, both feet.', stepV.length);
  add('contact', 'Ground contact time', by('contactMs'), 'ms', R.contact,
    'Very short contacts — typical of fast running or sprinting.',
    'Long time on the ground. Often improves with higher cadence and less overstriding.',
    'How long each foot stays on the ground.', pool('contactMs').length);
  if (opts.view === 'side') {
    add('kneeStrike', 'Knee bend at landing', by('kneeStrike', nearOnly), '°', R.kneeStrike,
      'Landing on a nearly straight knee adds braking and impact. Aim to land with a soft knee, foot under you.',
      'Very bent knee at landing. Can mean sitting low or "Groucho" running.',
      'Knee flexion when the foot first touches down.', pool('kneeStrike', nearOnly).length);
    add('kneeMax', 'Max knee bend on the ground', by('kneeMax', nearOnly), '°', R.kneeMax,
      'Stiff leg while loaded. Some give in the knee absorbs impact better.',
      'Knee collapses a lot under load. Quad and glute strength helps.',
      'Deepest knee bend while the foot is on the ground.', pool('kneeMax', nearOnly).length);
    add('shin', 'Shin angle at landing', by('shin', nearOnly), '°', R.shin,
      'Shin leaning forward at contact — foot is landing well under you.',
      'Foot lands ahead of the knee — a sign of overstriding (braking). Land closer under the hips.',
      'Shin vs. vertical at touchdown; + means foot ahead of knee.', pool('shin', nearOnly).length);
    if (cmPerPx) add('ahead', 'Foot lands ahead of hip', by('aheadCm', nearOnly), 'cm', R.aheadCm, null,
      'Foot lands far in front of the body. Shorter, quicker steps bring it closer.', 'Horizontal distance from hip to foot at touchdown.', pool('aheadCm', nearOnly).length);
    else add('ahead', 'Foot lands ahead of hip', by('ahead', nearOnly), '% leg', R.aheadPct, null,
      'Foot lands far in front of the body. Shorter, quicker steps bring it closer.', 'Add the runner\'s height to see this in cm.', pool('ahead', nearOnly).length);
    add('hipExt', 'Hip extension at push-off', by('hipExt', nearOnly), '°', R.hipExt,
      'Little hip extension at toe-off. Hip-flexor mobility and glute strength help push-off.',
      null, 'How far the thigh reaches behind you as the foot leaves the ground.', pool('hipExt', nearOnly).length);
    add('lean', 'Forward trunk lean', lean, '°', R.lean,
      'Very upright or leaning back. A slight lean from the ankles helps you move forward.',
      'Leaning a lot, likely bending at the waist. Run tall, lean from the ankles.',
      'Shoulders vs. hips relative to vertical.', valid.length);
    if (Number.isFinite(oscPx)) {
      if (cmPerPx) add('osc', 'Vertical bounce', oscPx * cmPerPx, 'cm', R.oscCm, null,
        'Bouncing more than needed — think "run forward, not up".', 'Up-and-down travel of the hips each stride.', osc.length);
      else add('osc', 'Vertical bounce', (oscPx / legLen) * 100, '% leg', R.oscPct, null,
        'Bouncing more than needed — think "run forward, not up".', 'Add the runner\'s height to see this in cm.', osc.length);
    }
    const strikesNear = steps.filter((r) => r.near && r.strike).map((r) => r.strike);
    if (strikesNear.length) {
      const cnt = {}; strikesNear.forEach((k) => (cnt[k] = (cnt[k] || 0) + 1));
      const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
      M.push({ key: 'strike', label: 'Foot strike', text: top, status: 'info', n: strikesNear.length, tip: 'Which part of the foot lands first. No single pattern is "correct" — overstriding matters more.' });
    }
  } else {
    add('pelvic', 'Hip drop (swing side)', by('pelvicDrop'), '°', R.pelvic, null,
      'Hip drops noticeably on the swing side. Side-lying leg raises and single-leg work for the glutes help.',
      'Tilt of the pelvis at mid-stance.', pool('pelvicDrop').length);
    add('kneeIn', 'Knee moving inward', by('kneeIn'), '°', R.kneeIn, null,
      'Knee caves toward the midline when loaded. Hip and glute strength usually helps.',
      'Knee angle seen from behind at mid-stance; + = inward.', pool('kneeIn').length);
    add('width', 'Foot landing from midline', by('width'), '% hip', R.width,
      'Feet cross the midline (tightrope running). Think of landing on two rails.',
      null, 'Where the foot lands relative to the body centre.', pool('width').length);
    const dL = by('contactMs', (r) => r.leg === 'L'), dR = by('contactMs', (r) => r.leg === 'R');
    if (Number.isFinite(dL) && Number.isFinite(dR)) add('asym', 'Left/right contact difference', Math.abs(dL - dR) / ((dL + dR) / 2) * 100, '%', R.asym, null,
      'One side stays on the ground noticeably longer. Worth watching for a niggle on that side.', 'Balance between left and right.', pool('contactMs').length);
  }

  // the frame that best shows each finding (worst example)
  const spool = steps.filter((r) => (opts.view === 'side' ? r.near : true));
  const worst = (k, hi, fk = 's') => {
    let b = null;
    for (const r of spool) if (Number.isFinite(r[k]) && (!b || (hi ? r[k] > b[k] : r[k] < b[k]))) b = r;
    return b ? b[fk] : null;
  };
  const firstNear = (strikes.find((c) => opts.view !== 'side' || c.leg === near) || {}).s ?? valid[valid.length >> 1];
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

  // contacts in whole frames for the viewer (s..e)
  for (const s of 'LR') contacts[s] = contacts[s].map((c) => ({ ...c, s: Math.max(0, Math.round(c.fs)), e: Math.min(n - 1, Math.round(c.fe)) }));

  Object.assign(res, {
    ok: true, dir, near, legLen, ground, footY, tol: tolBy, contacts, strikes, steps, metrics: M,
    slow, slowAuto, cadence, nSteps: strikes.length, dtv, cmPerPx, pts,
  });
  if (strikes.length < 2) res.warn = 'Fewer than two foot strikes were found, so timing numbers are missing. A clip with 4+ steps, camera still, works best.';
  // running vs walking: each foot is on the ground for less than half of the stride when running
  // (duty factor < 0.5, even in slow "grounded" jogging); walking is about 0.6, standing is 1
  const ctMed = median(steps.map((r) => r.contactMs));
  if (Number.isFinite(ctMed) && Number.isFinite(medStepV) && strikes.length >= 3) {
    res.duty = (ctMed / 1000) / (2 * real(medStepV));
    if (res.duty > 0.56) { res.ok = false; res.error = 'This looks like walking or standing, not running: each foot stays on the ground for more than half of every stride. Check you picked the runner, and that they are running.'; }
  }
  return res;
}

// ---------- confidence per metric ----------
// Based on landmark noise (raw vs filtered), number of steps behind the number,
// real-time frame rate for timing metrics, and how hard the joint is to see.
// Calibrated on the synthetic benchmark (bench/run.mjs reports error by label).
export function attachConfidence(A, opts = {}) {
  const noise = A.noise ?? 0.01;
  for (const m of A.metrics) {
    let sc = noise < 0.008 ? 2 : noise < 0.016 ? 1 : 0;
    const n = m.n ?? 0;
    if (['cadence', 'contact', 'kneeStrike', 'kneeMax', 'shin', 'ahead', 'hipExt', 'osc', 'strike', 'pelvic', 'kneeIn', 'width', 'asym'].includes(m.key)) {
      if (n < 2) sc -= 2; else if (n < 3) sc -= 1; else if (n >= 6) sc += 1;
    }
    // contact time hinges on the exact toe-off frame: never better than Medium from a single phone camera
    if (m.key === 'contact' || m.key === 'asym') { if (A.fsReal < 200) sc -= 1; if (A.fsReal < 100) sc -= 1; sc = Math.min(sc, 1); }
    if (['hipExt', 'strike', 'pelvic', 'kneeIn', 'width', 'asym'].includes(m.key)) sc -= 1;
    if (opts.slow === 'auto' && !A.slowAuto && (m.key === 'cadence' || m.key === 'contact')) sc -= 2;
    if ((m.key === 'ahead' || m.key === 'osc') && m.unit === 'cm' && !opts.heightCm) sc -= 1;
    m.conf = sc >= 2 ? 'High' : sc >= 1 ? 'Medium' : 'Low';
  }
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
