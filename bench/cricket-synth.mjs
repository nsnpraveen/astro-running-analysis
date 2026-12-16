// Synthetic cricket batter and bowler, filmed side-on to the pitch, with known ground truth.
// Bodies are rigid segments placed by inverse kinematics, so every true value is exact geometry.
// Output frames match the app's pose format (normalized x, y, visibility per MediaPipe landmark).

const D = Math.PI / 180;
// segment lengths in leg lengths (hip-knee + knee-ankle = 1); body chain = 0.818 x height, as the app assumes
const TH = 0.5, SH = 0.5, AH = 0.081, TR = 0.62, UA = 0.33, FA = 0.30, NECK = 0.24;
export const H_LEGS = (AH + SH + TH + TR) / 0.818;

const lerp = (a, b, u) => a + (b - a) * u;
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const smooth = (t, a, b) => { const u = clamp01((t - a) / (b - a)); return u * u * (3 - 2 * u); };
const easeIn = (t, a, b) => { const u = clamp01((t - a) / (b - a)); return u * u; };
const easeOut = (t, a, b) => { const u = clamp01((t - a) / (b - a)); return 1 - (1 - u) * (1 - u); };
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const len = (p) => Math.hypot(p[0], p[1]);

// two-link IK: joint position between a (root) and b (end), bending towards side sgn (+x or -x)
function ik(a, b, l1, l2, bendX) {
  let d = sub(b, a), dl = len(d);
  if (dl > l1 + l2 - 1e-4) { const k = (l1 + l2 - 1e-4) / dl; d = [d[0] * k, d[1] * k]; dl = l1 + l2 - 1e-4; b = add(a, d); }
  const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl))));
  const u = [d[0] / dl, d[1] / dl];
  const rot = (s) => [u[0] * Math.cos(s * A) - u[1] * Math.sin(s * A), u[0] * Math.sin(s * A) + u[1] * Math.cos(s * A)];
  const c1 = add(a, rot(1).map((x) => x * l1)), c2 = add(a, rot(-1).map((x) => x * l1));
  return { mid: (c1[0] - c2[0]) * bendX >= 0 ? c1 : c2, end: b };
}
// hip-ankle distance for a given knee bend (0 = straight)
const legSpan = (flex) => Math.sqrt(TH * TH + SH * SH + 2 * TH * SH * Math.cos(flex * D));

// body state -> 33 landmarks in body units (x along the pitch, y up from the ground)
function body(s) {
  const P = new Array(33).fill(null);
  const { hip, lean, face, dir } = s;
  const sh = add(hip, [Math.sin(lean * D) * TR * dir, Math.cos(lean * D) * TR]);
  for (const [side, o] of [['L', 0.015], ['R', -0.015]]) {
    const H = [hip[0] + o, hip[1]];
    const leg = ik(H, s.ankle[side], TH, SH, dir);
    const an = leg.end, fd = s.footDir;
    const k = side === 'L' ? 0 : 1;
    P[23 + k] = H; P[25 + k] = leg.mid; P[27 + k] = an;
    P[29 + k] = [an[0] - 0.05 * fd, an[1] - AH]; P[31 + k] = [an[0] + 0.17 * fd, an[1] - AH];
    const S0 = [sh[0] + o, sh[1]];
    const arm = s.straight && s.straight === side ? { mid: add(S0, sub(s.wrist[side], S0).map((x) => (x * UA) / (UA + FA))), end: s.wrist[side] } : ik(S0, s.wrist[side], UA, FA, -dir);
    const kk = side === 'L' ? 0 : 1;
    P[11 + kk] = S0; P[13 + kk] = arm.mid; P[15 + kk] = arm.end;
    for (const h of [17, 19, 21]) P[h + kk] = add(arm.end, [0.03 * dir, -0.02]);
  }
  const head = add(sh, [Math.sin(lean * D) * NECK * dir, Math.cos(lean * D) * NECK]);
  const nose = add(head, [0.06 * face, 0]);
  P[0] = nose;
  for (const k of [1, 2, 3, 4, 5, 6]) P[k] = add(nose, [-0.02 * face, 0.03]);
  P[7] = add(nose, [-0.11 * face, 0.01]); P[8] = add(nose, [-0.11 * face, 0.01]);
  P[9] = add(nose, [-0.01 * face, -0.04]); P[10] = P[9];
  return P;
}

const kneeFlexOf = (P, s) => {
  const k = s === 'L' ? 0 : 1, h = P[23 + k], n = P[25 + k], a = P[27 + k];
  const u = sub(h, n), v = sub(a, n);
  return 180 - Math.acos((u[0] * v[0] + u[1] * v[1]) / (len(u) * len(v))) / D;
};
const footXOf = (P, s) => { const k = s === 'L' ? 0 : 1; return (P[27 + k][0] + P[29 + k][0] + P[31 + k][0]) / 3; };
const midHipOf = (P) => [(P[23][0] + P[24][0]) / 2, (P[23][1] + P[24][1]) / 2];
const midShOf = (P) => [(P[11][0] + P[12][0]) / 2, (P[11][1] + P[12][1]) / 2];
const leanOf = (P, dir) => { const s = midShOf(P), h = midHipOf(P); return Math.atan2(dir * (s[0] - h[0]), s[1] - h[1]) / D; };
const handsOf = (P) => [(P[15][0] + P[16][0]) / 2, (P[15][1] + P[16][1]) / 2];

// render a pose function into app frames
function film(r, poseAt, realDur, cap, opt) {
  const { W, Hpx, S, x0, noise, dropout = 0.01 } = opt;
  const dur = realDur * cap.slow, stepV = Math.max(1 / cap.vfps, dur / 700);
  const frames = [], times = [];
  const toPx = (q) => [x0 + q[0] * S, Hpx * 0.9 - q[1] * S];
  for (let i = 0; ; i++) {
    const tv = i * stepV + stepV / 2; if (tv > dur) break;
    const P = poseAt(tv / cap.slow);
    let p = null;
    if (r.next() > dropout) {
      p = new Float32Array(99);
      for (let k = 0; k < 33; k++) {
        const [x, y] = toPx(P[k]);
        p[k * 3] = (x + r.gauss() * noise * S) / W; p[k * 3 + 1] = (y + r.gauss() * noise * S) / Hpx;
        p[k * 3 + 2] = [12, 14, 16, 24, 26, 28, 30, 32].includes(k) ? 0.7 : 0.95;
      }
    }
    frames.push({ t: tv, p }); times.push(tv);
  }
  return { frames, times, W, H: Hpx, fps: cap.vfps };
}

export const CAPTURES = [{ name: '240 fps', slow: 1, vfps: 240 }, { name: '120 fps', slow: 1, vfps: 120 }, { name: '8x slow-mo, set', slow: 8, vfps: 30, user: true }, { name: '8x slow-mo, auto', slow: 8, vfps: 30 }];

// ---------------- batting ----------------
export function makeBat(r, exercise, over = {}) {
  const dir = r.pick([1, -1]);
  const p = {
    ws: r.uni(0.3, 0.95), skf: r.uni(4, 42), bl: exercise === 'defence' ? r.uni(0.05, 0.3) : r.uni(0.1, 0.95),
    sd: 0, kf: r.uni(5, 70), th: r.uni(-5, 30), tl: r.uni(-12, 45), hp: r.uni(-0.25, 0.45),
    bs: r.uni(0.05, 0.6), bk: r.uni(0, 50), ho: r.uni(-0.2, 0.3), heightCm: r.uni(150, 195), ...over,
  };
  if (!over.sd) p.sd = p.ws + r.uni(0.15, 0.95);
  const cap = over.capture || r.pick(CAPTURES);
  const back0 = [-p.ws / 2, AH], front0 = [p.ws / 2, AH];
  const dS = legSpan(p.skf), hip0 = [0, AH + Math.sqrt(Math.max(0.01, dS * dS - (p.ws / 2) ** 2))];
  const backShot = exercise === 'back';
  // where the body is at contact
  let backC = back0, frontC, hipC;
  if (backShot) {
    backC = [back0[0] - p.bs, AH]; frontC = [front0[0] - 0.3 * p.bs, AH];
    const d = legSpan(p.bk); const hx = backC[0] + p.ho; hipC = [hx, AH + Math.sqrt(Math.max(0.05, d * d - p.ho * p.ho))];
  } else {
    frontC = [back0[0] + p.sd, AH];
    const d = legSpan(p.kf); hipC = [frontC[0] - d * Math.sin(p.th * D), AH + d * Math.cos(p.th * D)];
  }
  const tStr = 0.45, tPlant = 0.8, tC = 0.92, tEnd = 1.45;
  const handsStance = (h) => [h[0] - 0.12, h[1] + 0.02];
  const shoulderAt = (h, lean) => add(h, [Math.sin(lean * D) * TR, Math.cos(lean * D) * TR]);
  const reach = (sh, w) => { const d = sub(w, sh), l = len(d), m = UA + FA - 0.02; return l > m ? add(sh, d.map((x) => (x * m) / l)) : w; };
  const handsC0 = [(backShot ? backC[0] : frontC[0]) + (backShot ? 0.15 : p.hp), hipC[1] - 0.05];
  const state = (t) => {
    const u = smooth(t, tStr, tPlant + 0.05);
    const hip = [lerp(hip0[0], hipC[0], u), lerp(hip0[1], hipC[1], u)];
    const lean = lerp(12, p.tl, smooth(t, tStr, tC));
    const sh = shoulderAt(hip, lean);
    let front = front0, back = back0;
    if (backShot) { const v = smooth(t, tStr, 0.75); back = [lerp(back0[0], backC[0], v), AH + 0.12 * Math.sin(Math.PI * v)]; front = [lerp(front0[0], frontC[0], smooth(t, 0.55, 0.8)), AH]; }
    else { const v = smooth(t, tStr, tPlant), w = clamp01((t - tStr) / (tPlant - tStr)); front = [lerp(front0[0], frontC[0], v), AH + 0.12 * Math.sin(Math.PI * w)]; }
    // hands: stance -> top of backlift -> contact (accelerating) -> follow-through (decelerating)
    const top = [hip0[0] - 0.25, hip0[1] + p.bl];
    let w;
    if (exercise === 'defence') {
      const start = [hip0[0] - 0.12, hip0[1] + p.bl];
      w = t < 0.6 ? [lerp(handsStance(hip0)[0], start[0], smooth(t, 0.35, 0.6)), lerp(handsStance(hip0)[1], start[1], smooth(t, 0.35, 0.6))]
        : [lerp(start[0], handsC0[0], easeOut(t, tPlant, 0.95)), lerp(start[1], handsC0[1], easeOut(t, tPlant, 0.95))];
      const hc = add(hip, sub(handsStance(hip0), hip0)); if (t < 0.35) w = hc;
    } else if (t < tPlant) {
      const v = smooth(t, 0.35, 0.62); const hs = handsStance(hip0);
      w = [lerp(hs[0], top[0], v), lerp(hs[1], top[1], v)];
    } else {
      // smooth curved swing: down to the ball, level through contact, up into the follow-through
      const fin = [hipC[0] + 0.45, hipC[1] + 0.85];
      const d1 = len(sub(handsC0, top)), d2 = len(sub(fin, handsC0));
      const bez = (a, c, b, u) => [(1 - u) ** 2 * a[0] + 2 * u * (1 - u) * c[0] + u * u * b[0], (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * c[1] + u * u * b[1]];
      if (t < tC) w = bez(top, [handsC0[0] - 0.5 * d1, handsC0[1]], handsC0, easeIn(t, tPlant, tC));
      else { const T = Math.max(0.03, (d2 * (tC - tPlant)) / Math.max(0.05, d1)); w = bez(handsC0, [handsC0[0] + 0.5 * d2, handsC0[1]], fin, easeOut(t, tC, tC + T)); }
    }
    w = reach(sh, w);
    return { hip, lean, sh, front, back, w };
  };
  const front = r.pick(['L', 'R']), backL = front === 'L' ? 'R' : 'L';
  const pose = (t) => {
    const s = state(t);
    const ankle = { [front]: s.front, [backL]: s.back };
    return body({ hip: s.hip, lean: s.lean, face: 1, dir: 1, ankle, wrist: { L: s.w, R: add(s.w, [0.02, -0.03]) }, footDir: 0.3 });
  };
  // mirror for a bowler on the other side; body() works in +x, we flip the image x instead
  const S = 200, W = 1920, Hpx = 1080;
  const flip = (P) => P.map((q) => [dir * q[0], q[1]]);
  const clip = film(r, (t) => flip(pose(t)), tEnd, cap, { W, Hpx, S, x0: W / 2, noise: over.noise ?? 0.01 });
  // truth: contact = fastest hands (drive, back) or 90% of the forward push (defence)
  let tTrue = tC;
  if (exercise === 'defence') { for (let t = tPlant; t < 1.0; t += 0.0005) { const a = state(tPlant).w[0], b = state(0.95).w[0]; if (state(t).w[0] >= a + 0.9 * (b - a)) { tTrue = t; break; } } }
  const Pc = pose(tTrue), Ps = pose(0.2);
  const mov = backShot ? backL : front;
  let topV = -Infinity; for (let t = 0; t <= tTrue; t += 0.002) { const P = pose(t); topV = Math.max(topV, (handsOf(P)[1] - midHipOf(P)[1]) * 100); }
  const truth = {
    stanceWidth: Math.abs(footXOf(Ps, 'L') - footXOf(Ps, 'R')) * 100, stanceKnee: (kneeFlexOf(Ps, 'L') + kneeFlexOf(Ps, 'R')) / 2,
    backlift: topV, trunk: leanOf(Pc, 1), headOverFoot: (Pc[0][0] - footXOf(Pc, mov)) * 100,
  };
  if (backShot) { truth.backStep = (footXOf(Ps, backL) - footXOf(Pc, backL)) * 100; truth.backKnee = kneeFlexOf(Pc, backL); }
  else { truth.stride = (footXOf(Pc, front) - footXOf(Pc, backL)) * 100; truth.frontKnee = kneeFlexOf(Pc, front); truth.handsPad = (handsOf(Pc)[0] - Pc[front === 'L' ? 25 : 26][0]) * 100; }
  return { ...clip, truth, tContact: tTrue * cap.slow, cap, heightCm: p.heightCm, exercise, dir };
}

// ---------------- bowling ----------------
export function makeBowl(r, exercise, over = {}) {
  const pace = exercise !== 'spin';
  const dir = r.pick([1, -1]);
  const p = {
    v: pace ? r.uni(4.5, 8) : r.uni(2.5, 4.5), fl: pace ? r.uni(0.1, 0.2) : r.uni(0.08, 0.15), th0: r.uni(18, 40), k1: r.uni(0, 40), dk: r.uni(-12, 30),
    thr: r.uni(-8, 18), phr: r.uni(-25, 50), lr: r.uni(-12, 48), heightCm: r.uni(155, 200), arm: r.pick(['L', 'R']), ...over,
  };
  const cap = over.capture || r.pick(CAPTURES);
  const tau = pace ? 0.12 : 0.18, Ts = pace ? 0.3 : 0.36, ct = 0.11;
  const tB = 1.0, tF = tB + p.fl, tR = tF + (pace ? 0.1 : 0.13), tEnd = tR + 0.35;
  const k2 = Math.max(0, p.k1 + p.dk);
  const hipRun = (t) => [p.v * t, 0.9 + 0.02 * Math.cos(2 * Math.PI * t / Ts)];
  const backLeg = p.arm, frontLeg = p.arm === 'L' ? 'R' : 'L';      // right-armers land on the left foot
  // plants: ..., front-leg plant, back-leg plant (BFC) at tB, front-leg plant (FFC) at tF
  const plants = [];
  for (let j = 4; j >= 1; j--) plants.push({ leg: j % 2 ? frontLeg : backLeg, t: tB - j * Ts });
  plants.push({ leg: backLeg, t: tB });
  for (const q of plants) q.x = hipRun(q.t + ct / 2)[0];
  const dF = legSpan(p.k1);
  const frontX = hipRun(tF)[0] + dF * Math.sin(p.th0 * D);
  plants.push({ leg: frontLeg, t: tF, x: frontX });
  // hip pivots over the front foot and the trunk flexes fastest around release (as the arm does)
  const thA = (p.th0 - p.thr) / Math.tanh((tR - tF) / 0.1);
  const theta = (t) => p.thr - thA * Math.tanh((t - tR) / 0.1);
  const knee = (t) => (t < tR ? lerp(p.k1, k2, smooth(t, tF, tR)) : lerp(k2, k2 + 12, smooth(t, tR, tEnd)));
  const hipAt = (t) => {
    if (t >= tF) { const d = legSpan(knee(t)), th = theta(t); return [frontX - d * Math.sin(th * D), AH + d * Math.cos(th * D)]; }
    const h = hipRun(t), hf = [frontX - dF * Math.sin(p.th0 * D), AH + dF * Math.cos(p.th0 * D)];
    const u = smooth(t, tB + 0.06, tF); return [h[0], lerp(h[1], hf[1], u)];
  };
  const footAt = (leg, t) => {
    const mine = plants.filter((q) => q.leg === leg);
    const cur = [...mine].reverse().find((q) => q.t <= t);
    const nxt = mine.find((q) => q.t > t);
    if (leg === backLeg && t > tB + ct) {               // back foot after BFC: drags forward, then swings through
      const x0 = plants.find((q) => q.t === tB).x;
      const u = smooth(t, tB + ct, tR + 0.25);
      return [x0 + u * 1.6, AH + 0.08 + 0.3 * Math.sin(Math.PI * u)];
    }
    if (cur && t <= cur.t + ct) return [cur.x, AH];
    if (cur && nxt) { const u = smooth(t, cur.t + ct, nxt.t), w = clamp01((t - cur.t - ct) / (nxt.t - cur.t - ct)); return [lerp(cur.x, nxt.x, u), AH + 0.25 * Math.sin(Math.PI * w)]; }
    if (cur) return [cur.x, AH];
    const u = nxt ? (t - (nxt.t - Ts * 2)) / (Ts * 2) : 1; return [nxt.x - 0.6 * (1 - u), AH + 0.15];
  };
  const lean = (t) => p.lr + 35 * Math.tanh((t - tR) / 0.12);
  const phi = (t) => p.phr + 200 * Math.tanh((t - tR) / tau);
  const phi2 = (t) => 70 - 170 / (1 + Math.exp(-(t - tR + 0.04) / 0.05));
  const pose = (t) => {
    const hip = hipAt(t), ln = lean(t), sh = add(hip, [Math.sin(ln * D) * TR, Math.cos(ln * D) * TR]);
    const al = UA + FA, a1 = phi(t) * D, a2 = phi2(t) * D;
    const wrist = { [p.arm]: add(sh, [Math.sin(a1) * al, Math.cos(a1) * al]), [frontLeg === p.arm ? backLeg : frontLeg]: add(sh, [Math.sin(a2) * al * 0.95, Math.cos(a2) * al * 0.95]) };
    return body({ hip, lean: ln, face: 1, dir: 1, ankle: { [frontLeg]: footAt(frontLeg, t), [backLeg]: footAt(backLeg, t) }, wrist, footDir: 1, straight: p.arm });
  };
  const S = 115, W = 1920, Hpx = 1080, start = tB - 0.6;
  const flip = (P) => P.map((q) => [dir * (q[0] - hipRun(tF)[0]), q[1]]);
  const clip = film(r, (t) => flip(pose(t + start)), tEnd - start, cap, { W, Hpx, S, x0: W * 0.6, noise: over.noise ?? 0.01 });
  const Pf = pose(tF), Pr = pose(tR);
  const scale = p.heightCm / H_LEGS; // cm per leg length
  const truth = {
    stride: (footXOf(Pf, frontLeg) - footXOf(Pf, backLeg)) * 100, ffcKnee: kneeFlexOf(Pf, frontLeg), relKnee: kneeFlexOf(Pr, frontLeg),
    armAngle: p.phr, trunk: leanOf(Pr, 1), releaseHeight: (Pr[p.arm === 'L' ? 15 : 16][1] / H_LEGS) * 100, runUpSpeed: (p.v * scale) / 100,
  };
  truth.kneeCollapse = truth.relKnee - truth.ffcKnee;
  return { ...clip, truth, tRelease: (tR - start) * cap.slow, tFFC: (tF - start) * cap.slow, cap, heightCm: p.heightCm, exercise, dir };
}
