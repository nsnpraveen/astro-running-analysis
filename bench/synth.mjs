// Synthetic side-view runner with known ground truth.
// Produces MediaPipe-style landmark frames (normalized x, y, visibility) and the true values
// of every metric the app reports, so the analysis maths can be measured against known answers.

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, uni: (lo, hi) => lo + (hi - lo) * next(), pick: (arr) => arr[Math.floor(next() * arr.length)],
    gauss: () => { let u = 0, v = 0; while (!u) u = next(); while (!v) v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); } };
}

const D = Math.PI / 180;
// periodic keyframe curve, monotone cubic (Fritsch-Carlson): smooth, no overshoot,
// zero velocity only at local peaks (as real joint angles behave); keys: [[phase, value], ...]
function curve(keys) {
  const k = [...keys].sort((a, b) => a[0] - b[0]);
  const m = k.length;
  const P = (i) => { const j = ((i % m) + m) % m, wrap = Math.floor(i / m); return [k[j][0] + wrap, k[j][1]]; };
  const tan = (i) => {
    const [p0, v0] = P(i - 1), [p1, v1] = P(i), [p2, v2] = P(i + 1);
    const d0 = (v1 - v0) / (p1 - p0), d1 = (v2 - v1) / (p2 - p1);
    if (d0 * d1 <= 0) return 0;
    return 2 / (1 / d0 + 1 / d1);          // harmonic mean of neighbouring slopes
  };
  return (ph) => {
    ph = ((ph % 1) + 1) % 1;
    let i = -1;
    for (let q = -1; q < m; q++) { const a = P(q)[0], b = P(q + 1)[0]; if (ph >= a && ph < b) { i = q; break; } }
    if (i < -1) i = m - 1;
    const [p0, v0] = P(i), [p1, v1] = P(i + 1), h = p1 - p0, u = (ph - p0) / h;
    const t0 = tan(i) * h, t1 = tan(i + 1) * h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * t0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * t1;
  };
}

// Random runner + capture setup
export function makeScenario(r, over = {}) {
  const H = r.uni(150, 195);
  const cadence = r.uni(152, 190);
  const step = 60 / cadence;
  const contact = Math.min(step * 0.85, r.uni(0.19, 0.33));
  const capture = r.pick([
    { name: '240fps slo-mo (8x)', slow: 8, vfps: 30 },
    { name: '120fps slo-mo (4x)', slow: 4, vfps: 30 },
    { name: '240fps raw file', slow: 1, vfps: 240 },
    { name: '60fps normal', slow: 1, vfps: 60 },
  ]);
  return {
    H, cadence, step, contact, capture,
    legScale: r.uni(0.95, 1.05),              // body build: longer or shorter legs for the same height
    thighStrike: r.uni(18, 32), thighExt: r.uni(6, 24), thighMax: r.uni(38, 55),
    kneeStrike: r.uni(6, 28), kneeMid: r.uni(32, 52), kneeSwing: r.uni(85, 115),
    footStrike: r.uni(-10, 18),                // + toes up (heel first)
    lean: r.uni(0, 14),
    dir: r.next() < 0.5 ? 1 : -1,
    mode: r.next() < 0.5 ? 'treadmill' : 'overground',
    noise: r.pick([0, 0.01, 0.02, 0.03]),      // landmark jitter, fraction of leg length
    dropout: 0.03, outlier: 0.01,
    heightErr: r.uni(-2, 2),                   // height typed by the coach, cm
    realDur: r.uni(2.5, 4),
    W: 1280, Hpx: 720,
    ...over,
  };
}

export function simulate(sc, r) {
  const { H, step, contact, dir } = sc;
  const stride = 2 * step, s = contact / stride;
  const thigh = 0.245 * H * sc.legScale, shank = 0.246 * H * sc.legScale, ankleH = 0.039 * H;
  const trunk = 0.288 * H * (2 - sc.legScale) ** 0.5, headUp = 0.11 * H;
  const heel = [-0.03 * H, -0.037 * H], toe = [0.115 * H, -0.037 * H];
  const thA = curve([[0, sc.thighStrike], [s, -sc.thighExt], [s + (1 - s) * 0.6, sc.thighMax]]);
  const knA = curve([[0, sc.kneeStrike], [0.45 * s, sc.kneeMid], [s, 22], [s + (1 - s) * 0.45, sc.kneeSwing]]);
  const ftA = curve([[0, sc.footStrike], [0.18 * s, 0], [0.6 * s, 0], [s, -38], [s + (1 - s) * 0.45, -15]]);
  // leg points relative to hip, x forward, y up (cm)
  const leg = (ph) => {
    const t = thA(ph) * D, k = knA(ph) * D, f = ftA(ph) * D;
    const kn = [thigh * Math.sin(t), -thigh * Math.cos(t)];
    const sh = t - k;                                    // shank angle from vertical (+ forward)
    const an = [kn[0] + shank * Math.sin(sh), kn[1] - shank * Math.cos(sh)];
    const rot = ([x, y]) => [an[0] + x * Math.cos(f) - y * Math.sin(f), an[1] + x * Math.sin(f) + y * Math.cos(f)];
    return { kn, an, heel: rot(heel), toe: rot(toe) };
  };
  const low = (L) => Math.min(L.heel[1], L.toe[1], L.an[1] - ankleH * 0);
  const phaseL = (t) => (t / stride) % 1, phaseR = (t) => (t / stride + 0.5) % 1;
  const inStance = (ph) => ph < s;
  // hip height: stance foot on the ground; ballistic in flight
  const hipLeg = (ph) => -low(leg(ph));
  const hipY = (t) => {
    const pl = phaseL(t), pr = phaseR(t);
    if (inStance(pl)) return hipLeg(pl);
    if (inStance(pr)) return hipLeg(pr);
    // flight: between toe-off of one leg and strike of the other
    const tf = step - contact;
    const since = ((t - contact) % step + step) % step;     // time since last toe-off
    const u = since / tf;
    const y0 = hipLeg(s - 1e-9), y1 = hipLeg(0);
    return y0 + (y1 - y0) * u + 0.5 * 981 * tf * tf * u * (1 - u);   // projectile flight
  };
  // horizontal speed so the stance foot stays roughly planted (overground)
  const L0 = leg(0), Ls = leg(s - 1e-9);
  const speed = ((L0.heel[0] + L0.toe[0]) / 2 - (Ls.heel[0] + Ls.toe[0]) / 2) / contact; // cm/s
  const scale = (0.62 * sc.Hpx) / H;                          // px per cm
  const groundPx = sc.Hpx * 0.94;
  const legLenPx = (thigh + shank) * scale;

  const pose = (t) => {
    const hy = hipY(t), lean = (sc.lean + Math.sin((2 * Math.PI * t) / step) * 1) * D;
    let hx = sc.mode === 'treadmill' ? 0 : -speed * 0.55 + speed * (t - 0.0);
    const P = new Array(33).fill(null).map(() => [0, 0]);
    const put = (k, x, y) => { P[k] = [x, y]; };
    put(23, hx, hy); put(24, hx, hy);
    const shx = hx + trunk * Math.sin(lean), shy = hy + trunk * Math.cos(lean);
    put(11, shx, shy); put(12, shx, shy);
    put(0, shx + 0.06 * H, shy + headUp);
    for (let k = 1; k <= 10; k++) put(k, shx + 0.05 * H, shy + headUp + 0.01 * H);
    put(13, shx - 0.05 * H, shy - 0.15 * H); put(15, shx + 0.05 * H, shy - 0.22 * H);
    put(14, shx + 0.05 * H, shy - 0.15 * H); put(16, shx + 0.1 * H, shy - 0.08 * H);
    put(17, ...P[15]); put(19, ...P[15]); put(21, ...P[15]); put(18, ...P[16]); put(20, ...P[16]); put(22, ...P[16]);
    for (const [side, ph] of [['L', phaseL(t)], ['R', phaseR(t)]]) {
      const Lg = leg(ph), o = side === 'L' ? 0 : 1;
      put(25 + o, hx + Lg.kn[0], hy + Lg.kn[1]); put(27 + o, hx + Lg.an[0], hy + Lg.an[1]);
      put(29 + o, hx + Lg.heel[0], hy + Lg.heel[1]); put(31 + o, hx + Lg.toe[0], hy + Lg.toe[1]);
    }
    return P; // cm, y up, ground at 0
  };
  const startX = sc.mode === 'treadmill' ? sc.W / 2 : (dir > 0 ? sc.W * 0.08 : sc.W * 0.92);
  const toPx = (P, t) => P.map(([x, y], k) => {
    const far = [12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32].includes(k); // right side = far
    const cx = sc.mode === 'treadmill' ? x : x;
    return [startX + dir * cx * scale, groundPx - y * scale - (far ? 0.015 * legLenPx : 0)];
  });

  // physical check: in mid-swing (middle 60% of the swing) the foot must clear the ground by 2% of height
  let clearance = Infinity;
  for (let i = 40; i <= 160; i++) {
    const ph = s + (1 - s) * (i / 200);
    const t = ph * stride, hip = hipY(t), Lg = leg(ph);
    clearance = Math.min(clearance, hip + Math.min(Lg.heel[1], Lg.toe[1]));
  }
  const valid = clearance > 0.02 * H;

  // ---- frames as the app would sample them
  const dur = sc.realDur * sc.capture.slow;
  const stepV = Math.max(1 / sc.capture.vfps, dur / 600);
  const frames = [], times = [];
  for (let i = 0; ; i++) {
    const tv = i * stepV + stepV / 2; if (tv > dur) break;
    const tr = tv / sc.capture.slow;
    const px = toPx(pose(tr), tr);
    let p = null;
    const hipx = px[23][0];
    const inView = hipx > sc.W * 0.06 && hipx < sc.W * 0.94;
    if (inView && r.next() > sc.dropout) {
      p = new Float32Array(99);
      for (let k = 0; k < 33; k++) {
        let [x, y] = px[k];
        x += r.gauss() * sc.noise * legLenPx; y += r.gauss() * sc.noise * legLenPx;
        if (r.next() < sc.outlier) { x += (r.next() - 0.5) * 0.3 * legLenPx; y += (r.next() - 0.5) * 0.3 * legLenPx; }
        const far = [12, 14, 16, 24, 26, 28, 30, 32].includes(k);
        p[k * 3] = x / sc.W; p[k * 3 + 1] = y / sc.Hpx; p[k * 3 + 2] = far ? 0.6 : 0.95;
      }
    }
    frames.push({ t: tv, p }); times.push(tv);
  }

  // ---- ground truth (near leg = left)
  const kneeFlexAt = (ph) => knA(ph);
  const shinAt = (ph) => thA(ph) - knA(ph);                 // shank vs vertical, + ankle forward
  const aheadAt = (ph) => { const Lg = leg(ph); return ((Lg.heel[0] + Lg.toe[0]) / 2) / (thigh + shank) * 100; };
  let maxK = -1e9; for (let i = 0; i <= 200; i++) maxK = Math.max(maxK, knA((i / 200) * s));
  let ylo = 1e9, yhi = -1e9; for (let i = 0; i <= 400; i++) { const y = hipY((i / 400) * stride); ylo = Math.min(ylo, y); yhi = Math.max(yhi, y); }
  const fs = sc.footStrike;
  const truth = {
    cadence: sc.cadence, contact: contact * 1000,
    kneeStrike: kneeFlexAt(0), kneeMax: maxK, shin: shinAt(0),
    aheadPct: aheadAt(0), aheadCm: aheadAt(0) / 100 * (thigh + shank),
    hipExt: sc.thighExt, lean: sc.lean, osc: yhi - ylo,
    strike: fs > 8 ? 'Heel' : fs < -5 ? 'Forefoot' : 'Midfoot',
    slow: sc.capture.slow, legLenCm: thigh + shank,
  };
  return { frames, times, truth, W: sc.W, H: sc.Hpx, valid, clearance };
}
