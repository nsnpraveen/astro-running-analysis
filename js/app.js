// Astro Sports and Fitness – track and field technique analysis (UI, viewer, exports).
// Pure maths: analysis.js (running) and field.js (other events); coaching text: coach.js and events.js.
import { smoothFrames, analyze, frameReadout, LEGS, kneeFlex, trunkLean, thighAngle, kneeInward, pelvisTilt } from './analysis.js?v=20261216.1526';
import { fmt, vfmt, digitsFor, rangeText, buildMistakes, buildStrengths, formScore, buildFieldMistakes, buildFieldStrengths } from './coach.js?v=20261216.1526';
import { EVENTS, EVENT, GROUPS } from './events.js?v=20261216.1526';
import { analyzeEvent } from './field.js?v=20261216.1526';
{
const $ = (id) => document.getElementById(id);
// ---------- version check: GitHub Pages and browsers cache files for a while ----------
const APP_VERSION = '20261216.1526';
$('ver').textContent = `Astro Sports and Fitness · version ${APP_VERSION}`;
async function checkUpdate() {
  try {
    const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    const { version } = await r.json();
    if (version && version !== APP_VERSION) {
      $('update').hidden = false;
      $('updBtn').onclick = () => { location.replace(location.pathname + '?v=' + encodeURIComponent(version)); };
    }
  } catch (e) {}
}
checkUpdate();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
const vid = $('vid'), vx = $('vx'), cv = $('cv');
let ctx = cv.getContext('2d'), tw = 1280, th = 720;
const S = { event: 'running', camera: 'still', view: 'side', height: null, slow: 'auto', frames: [], pts: [], times: [], A: null, cur: 0, W: 0, H: 0, fps: 30, busy: false, playing: false };
const EV = () => EVENT[S.event];
const isRun = () => EV().family === 'run' && S.event !== 'sprint-start';
const exName = () => { const e = EV().exercises; return e ? (e.find((x) => x.id === S.exercise) || e[0]).name : ''; };
const evTitle = () => EV().name + (EV().exercises ? ` – ${exName()}` : '');
const noun = () => (isRun() ? 'runner' : S.event === 'cricket-bat' ? 'batter' : S.event === 'cricket-bowl' ? 'bowler' : 'athlete');
const Noun = () => (isRun() ? 'Runner' : 'Athlete');
let landmarker = null, enginePromise = null;
const MAXF = 600;

try { const n = localStorage.getItem('gait.name'); if (n) $('rname').value = n; } catch (e) {}
$('rname').oninput = () => { try { localStorage.setItem('gait.name', $('rname').value); } catch (e) {} if (S.A && S.A.ok) $('goodHead').textContent = `What ${runnerName() || 'the ' + noun()} is doing well`; };
try { const h = +localStorage.getItem('gait.height'); if (h) { S.height = h; $('height').value = h; } } catch (e) {}

// ---------- engine ----------
async function loadEngine() {
  const eng = $('engine');
  const { FilesetResolver, PoseLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs?v=20261216.1526');
  const r = await fetch('./models/pose_landmarker_full.task');
  if (!r.ok) throw new Error('model ' + r.status);
  const total = +r.headers.get('content-length') || 9398198;
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; eng.textContent = `Loading pose model ${Math.min(99, Math.round(got / total * 100))}%`; }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  eng.textContent = 'Starting engine…';
  const fs = await FilesetResolver.forVisionTasks(new URL('./vendor/mediapipe/wasm', location.href).href.replace(/\/$/, ''));
  const mk = (delegate) => PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: 'VIDEO', numPoses: 2, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
  try { landmarker = await mk('GPU'); } catch (e) { landmarker = await mk('CPU'); }
  eng.textContent = 'Ready';
  return landmarker;
}
enginePromise = loadEngine().catch((e) => { $('engine').textContent = 'Model failed to load'; console.error(e); throw e; });

// ---------- settings ----------
function setView(v) { S.view = v; $('vSide').setAttribute('aria-pressed', v === 'side'); $('vBack').setAttribute('aria-pressed', v === 'back'); recompute(); }
$('vSide').onclick = () => setView('side');
$('vBack').onclick = () => setView('back');
$('height').oninput = () => { const h = +$('height').value; S.height = h >= 100 && h <= 230 ? h : null; try { S.height ? localStorage.setItem('gait.height', S.height) : localStorage.removeItem('gait.height'); } catch (e) {} recompute(); };
$('slow').onchange = () => { S.slow = $('slow').value; recompute(); };
$('camera').onchange = () => { S.camera = $('camera').value; recompute(); };
$('exercise').onchange = () => { S.exercise = $('exercise').value; recompute(); };

// ---------- home and event pages (#running, #shot-put, ...) ----------
const ICON = {
  running: '<circle cx="40" cy="12" r="6"/><path d="M38 20 L32 40 L20 50 M32 40 L44 52 L40 62 M36 26 L48 32 M36 26 L24 30"/>',
  'sprint-start': '<circle cx="50" cy="34" r="6"/><path d="M44 38 L28 40 L18 56 M28 40 L34 56 L26 62 M44 40 L46 58 M40 40 L40 58"/><path d="M8 62 H60" class="g"/>',
  hurdles: '<circle cx="30" cy="12" r="6"/><path d="M30 20 L36 36 L56 34 M36 36 L20 40 L14 34 M32 24 L46 22"/><path d="M40 62 V44 H62 V62" class="g"/>',
  'long-jump': '<circle cx="34" cy="14" r="6"/><path d="M34 22 L36 38 L56 40 M36 38 L54 46 M34 26 L22 18"/><path d="M4 60 H34 M44 60 H62" class="g"/>',
  'triple-jump': '<circle cx="30" cy="12" r="6"/><path d="M30 20 L34 36 L22 48 M34 36 L50 40 L56 50 M32 24 L44 20"/><path d="M6 60 h10 M26 60 h10 M46 60 h10" class="g"/>',
  'high-jump': '<circle cx="18" cy="26" r="6"/><path d="M24 28 L44 22 L58 30 M44 22 L54 14 M30 26 L26 16"/><path d="M4 34 H62" class="g"/>',
  'pole-vault': '<circle cx="44" cy="14" r="6"/><path d="M42 22 L40 40 L30 52 M40 40 L48 54 M42 26 L54 8"/><path d="M10 62 L56 6" class="g"/>',
  'shot-put': '<circle cx="28" cy="12" r="6"/><circle cx="46" cy="10" r="5" class="f"/><path d="M28 20 L30 38 L18 56 M30 38 L44 56 M28 24 L42 14 M28 26 L16 32"/>',
  discus: '<circle cx="30" cy="12" r="6"/><ellipse cx="56" cy="28" rx="6" ry="3" class="f"/><path d="M30 20 L32 38 L20 56 M32 38 L44 56 M30 24 L50 28 M30 26 L16 22"/>',
  javelin: '<circle cx="26" cy="12" r="6"/><path d="M26 20 L28 38 L16 56 M28 38 L42 56 M26 24 L12 28 M26 24 L40 16"/><path d="M4 34 L60 4" class="g"/>',
  hammer: '<circle cx="24" cy="14" r="6"/><circle cx="56" cy="40" r="5" class="f"/><path d="M24 22 L26 40 L14 58 M26 40 L38 58 M24 26 L40 32 L56 40"/>',
  explosive: '<circle cx="32" cy="8" r="6"/><path d="M32 16 L32 34 L24 44 L28 52 M32 34 L40 44 L36 52 M32 20 L20 10 M32 20 L44 10"/><path d="M8 62 H56" class="g"/>',
  weights: '<circle cx="32" cy="14" r="6"/><path d="M32 22 L32 38 L22 46 L24 60 M32 38 L42 46 L40 60 M10 26 H54 M32 26 L32 22"/><path d="M10 18 V34 M54 18 V34" class="g"/>',
};
ICON['cricket-bat'] = '<circle cx="22" cy="12" r="6"/><path d="M22 20 L24 38 L14 58 M24 38 L34 58 M22 24 L34 30 L40 26"/><path d="M40 26 L56 8" stroke-width="6"/><circle cx="50" cy="44" r="4" class="f"/>';
ICON['cricket-bowl'] = '<circle cx="30" cy="12" r="6"/><path d="M30 20 L30 38 L18 58 M30 38 L46 56 M30 24 L18 34 M30 24 L42 6"/><circle cx="46" cy="5" r="4" class="f"/><path d="M54 30 V58 M58 30 V58" class="g"/>';
for (const id of ['100m', '200m', '400m', '800m', 'distance']) ICON[id] = ICON.running;
ICON.steeple = ICON.hurdles;
const tileSvg = (id) => `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--track)">${ICON[id]}</g></svg>`;
function renderTiles() {
const tile = (e) => `<a class="tile" href="#${e.id}">${tileSvg(e.id)}${e.family === 'run' && e.id !== 'sprint-start' ? '' : '<span class="beta">Beta</span>'}<b>${esc(e.name)}</b><span>${esc(e.blurb)}</span></a>`;
$('tiles').innerHTML = GROUPS.map(([g, label]) => `<h3 class="groupH">${esc(label)}</h3><div class="tiles">${EVENTS.filter((e) => e.group === g).map(tile).join('')}</div>`).join('');
$('tiles').className = '';
// icon fills: implements solid, ground lines thinner
for (const el of document.querySelectorAll('.tile .f')) { el.setAttribute('fill', 'currentColor'); }
for (const el of document.querySelectorAll('.tile .g')) { el.setAttribute('stroke-width', '3'); el.setAttribute('opacity', '.6'); }
}
const PAGE = ['evbar', 'settings', 'drop', 'guide', 'work', 'report'];
function showHome() {
  stopPlay();
  $('home').hidden = false; for (const id of PAGE) $(id).hidden = true;
  document.title = 'Astro Sports and Fitness';
}
function showEvent(id) {
  stopPlay();
  S.event = id; const ev = EV();
  $('home').hidden = true; for (const k of PAGE) $(k).hidden = false;
  $('evTitle').textContent = ev.name; $('evBeta').hidden = isRun();
  $('viewBox').hidden = ev.views.length < 2; if (ev.views.length < 2) { S.view = 'side'; }
  $('camBox').hidden = isRun();
  $('exBox').hidden = !ev.exercises;
  if (ev.exercises) { $('exercise').innerHTML = ev.exercises.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join(''); S.exercise = ev.exercises[0].id; } else S.exercise = null;
  $('dropTitle').textContent = `Choose a ${ev.name.toLowerCase()} clip`;
  for (const [k, el] of [['camera', 'gCamera'], ['athlete', 'gAthlete'], ['clip', 'gClip']]) $(el).innerHTML = ev.guide[k].map((x) => `<li>${esc(x)}</li>`).join('');
  document.querySelector('.pickMsg').innerHTML = `<b>Tap the ${noun()} you want to analyse.</b> Drag the slider to a moment where they are clearly visible. The app follows only this person.`;
  $('startAn').textContent = `Analyse this ${noun()}`;
  $('stepsHead').textContent = isRun() ? 'Step by step' : 'Key moments';
  $('jumpPrev').textContent = isRun() ? '◀ Previous landing' : '◀ Previous key moment';
  $('jumpNext').textContent = isRun() ? 'Next landing ▶' : 'Next key moment ▶';
  document.title = `${ev.name} · Astro Sports and Fitness`;
  // fresh page: back to the upload step
  $('work').classList.remove('on'); $('report').classList.remove('on'); drop.style.display = ''; $('guide').style.display = '';
  S.frames = []; S.pts = []; S.A = null;
  window.scrollTo(0, 0);
}
function route() { const id = location.hash.slice(1); if (EVENT[id]) showEvent(id); else showHome(); }
window.addEventListener('hashchange', route);
$('toGuide').onclick = () => $('guide').scrollIntoView({ behavior: 'smooth' });

// ---------- file ----------
const drop = $('drop');
$('file').onchange = (e) => { const f = e.target.files[0]; if (f) start(f); e.target.value = ''; };
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f && f.type.startsWith('video')) start(f); });
$('again').onclick = () => { stopPlay(); drop.style.display = ''; $('guide').style.display = ''; $('work').classList.remove('on'); $('report').classList.remove('on'); $('pickLbl').focus(); };

const waitEv = (el, ev, ms = 4000) => new Promise((res) => { let t; const f = () => { clearTimeout(t); el.removeEventListener(ev, f); res(true); }; el.addEventListener(ev, f); t = setTimeout(() => { el.removeEventListener(ev, f); res(false); }, ms); });
function seek(t) { const p = waitEv(vid, 'seeked', 2500); vid.currentTime = t; return p; }

async function estimateFps() {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return 30;
  const ts = [];
  await new Promise((res) => {
    let stop = false;
    const cb = (now, md) => { ts.push(md.mediaTime); if (!stop) vid.requestVideoFrameCallback(cb); };
    vid.requestVideoFrameCallback(cb);
    vid.play().catch(() => {});
    setTimeout(() => { stop = true; vid.pause(); res(); }, 700);
  });
  const d = ts.slice(1).map((t, i) => t - ts[i]).filter((x) => x > 0.0005).sort((a, b) => a - b);
  if (d.length < 3) return 30;
  return Math.min(240, Math.max(15, 1 / d[d.length >> 1]));
}

async function start(file) {
  stopPlay();
  drop.style.display = 'none'; $('guide').style.display = 'none';
  $('work').classList.add('on'); $('report').classList.remove('on');
  busy(true, 'Opening video…', 0);
  if (vid.src) URL.revokeObjectURL(vid.src);
  S.clipId = `${file.name}|${file.size}|${file.lastModified}`;
  vid.src = URL.createObjectURL(file); vx.src = vid.src; $('preview').hidden = true; $('exStatus').textContent = ''; $('readyFiles').innerHTML = ''; S.files = {};
  await waitEv(vid, 'loadedmetadata', 10000);
  S.W = vid.videoWidth; S.H = vid.videoHeight;
  const sc = Math.min(1, 1280 / Math.max(S.W, S.H));
  cv.width = Math.round(S.W * sc); cv.height = Math.round(S.H * sc);
  await vid.play().catch(() => {}); vid.pause();
  S.fps = await estimateFps();
  busy(false);
  enterPick();
}

// ---------- pick the runner ----------
S.target = null; S.tsBase = 0;
function enterPick() {
  stopPlay();
  $('report').classList.remove('on');
  $('viewCtrls').hidden = true; $('pickBar').hidden = false; cv.classList.add('picking');
  $('rd').innerHTML = `<dt>Tap the ${noun()} in the video</dt><dd></dd>`;
  S.target = null; $('pickHint').textContent = '';
  $('pickT').value = Math.round(Math.min(0.3, 1) * 1000);
  pickSeek();
}
const boxSide = () => (+$('boxSize').value / 100) * Math.min(S.W, S.H);
let pickBusy = false, pickWant = false;
async function pickSeek() {
  pickWant = true; if (pickBusy) return; pickBusy = true;
  while (pickWant) { pickWant = false; await seek((+$('pickT').value / 1000) * Math.max(0, vid.duration - 0.05)); drawPick(); }
  pickBusy = false;
}
function drawPick() {
  tw = cv.width; th = cv.height; ctx.drawImage(vid, 0, 0, tw, th);
  if (!S.target) {
    const fs = Math.max(16, Math.round(Math.min(tw, th) / 16));
    ctx.font = `700 ${fs}px "Barlow Condensed", sans-serif`;
    const t = `Tap the ${noun()}`, w = ctx.measureText(t).width + fs;
    ctx.fillStyle = 'rgba(217,72,31,.92)'; rrect((tw - w) / 2, fs * 0.6, w, fs * 1.5, fs * 0.4);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(t, tw / 2, fs * 1.35); ctx.textAlign = 'start';
    return;
  }
  const sc = tw / S.W, b = boxSide() * sc, x = S.target.x * sc, y = S.target.y * sc;
  ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(0, 0, tw, th);
  ctx.save(); ctx.beginPath(); ctx.rect(x - b / 2, y - b / 2, b, b); ctx.clip(); ctx.drawImage(vid, 0, 0, tw, th); ctx.restore();
  ctx.strokeStyle = '#ffd400'; ctx.lineWidth = Math.max(3, tw / 300); ctx.strokeRect(x - b / 2, y - b / 2, b, b);
  ctx.fillStyle = '#ffd400'; ctx.beginPath(); ctx.arc(x, y, Math.max(6, tw / 120), 0, 7); ctx.fill();
}
$('pickT').oninput = pickSeek;
$('boxSize').oninput = drawPick;
cv.addEventListener('pointerdown', (e) => {
  if ($('pickBar').hidden) return;
  e.preventDefault();
  const r = cv.getBoundingClientRect();
  // the canvas keeps its aspect ratio inside its box (object-fit: contain)
  const k = Math.min(r.width / cv.width, r.height / cv.height), ox = (r.width - cv.width * k) / 2, oy = (r.height - cv.height * k) / 2;
  const cx = (e.clientX - r.left - ox) / k, cy = (e.clientY - r.top - oy) / k;
  if (cx < 0 || cy < 0 || cx > cv.width || cy > cv.height) return;
  S.target = { x: (cx / cv.width) * S.W, y: (cy / cv.height) * S.H, t: vid.currentTime };
  $('pickHint').textContent = `${Noun()} selected. Adjust the box size so it fits the ${noun()}, then press Analyse this ${noun()}.`;
  drawPick();
});
$('startAn').onclick = () => {
  if (!S.target) { $('pickHint').textContent = `First tap on the ${noun()} in the video above, then press Analyse this ${noun()}.`; cv.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  analyseRun(true);
};
$('startAll').onclick = () => { S.target = null; analyseRun(false); };

async function analyseRun(useTarget) {
  $('pickBar').hidden = true; $('viewCtrls').hidden = false; cv.classList.remove('picking');
  const dur = vid.duration;
  let step = S.fps >= 55 ? 1 / 240 : 1 / S.fps;
  step = Math.max(step, dur / MAXF);
  busy(true, landmarker ? 'Analysing…' : 'Waiting for pose model…', 0);
  try { await enginePromise; } catch (e) { busy(true, 'The pose model could not load on this browser. Try Chrome or Safari, updated.', 0); return; }
  S.frames = []; S.times = [];
  const N = Math.max(1, Math.floor(dur / step));
  // timestamps must keep rising for the whole session, across videos
  const tsBase = S.tsBase; let last = tsBase - 1;
  // follow the chosen runner: analyse a square crop that moves with them
  const CS = 512, crop = document.createElement('canvas'); crop.width = crop.height = CS; const cc = crop.getContext('2d', { willReadFrequently: true });
  const tgt = useTarget && S.target ? S.target : null;
  const box = tgt ? { cx: tgt.x, cy: tgt.y, s: boxSide(), s0: boxSide(), bodyH: null } : null;
  // tracking starts from the tapped moment: go forward from there, then backward
  const order = [];
  const i0 = tgt ? Math.max(0, Math.min(N - 1, Math.floor(tgt.t / step))) : 0;
  for (let i = 0; i < N; i++) order.push(i);
  const res = new Array(N).fill(null);
  // kit colours: average colour of the top (torso) and the shorts (upper thighs), sampled in the crop.
  // A coach tells athletes apart by their kit; the tracker refuses to switch to someone dressed differently.
  let sig0 = null;
  const patch = (x, y) => { const d = cc.getImageData(Math.max(0, Math.round(x) - 2), Math.max(0, Math.round(y) - 2), 5, 5).data; let r = 0, g = 0, b = 0; for (let k = 0; k < d.length; k += 4) { r += d[k]; g += d[k + 1]; b += d[k + 2]; } const n = d.length / 4; return [r / n, g / n, b / n]; };
  const kit = (L) => {
    const P = (k) => [L[k].x * CS, L[k].y * CS], mid = (...ks) => { const ps = ks.map(P); return [ps.reduce((a, p) => a + p[0], 0) / ps.length, ps.reduce((a, p) => a + p[1], 0) / ps.length]; };
    const t = mid(11, 12, 23, 24), sl = mid(23, 23, 25), sr = mid(24, 24, 26);
    const a = patch(...t), b = patch(...sl), c = patch(...sr);
    return [...a, (b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2];
  };
  const kitDist = (a, b) => Math.sqrt(a.reduce((s, v, k) => s + (v - b[k]) ** 2, 0) / 2);
  const runPass = async (idxs, label0, startBox, startPrev) => {
    let bx = startBox ? { ...startBox } : null, prev = startPrev, misses = 0, sig = sig0;
    for (const i of idxs) {
      const t = Math.min(dur - 0.001, i * step + step / 2);
      await seek(t);
      let ts = tsBase + Math.round(t * 1000) + (label0 ? 600000 : 0); if (ts <= last) ts = last + 1; last = ts;
      let src = vid, sx = 0, sy = 0, sd = 0;
      if (bx) {
        sd = Math.min(bx.s, S.W, S.H); sx = Math.max(0, Math.min(S.W - sd, bx.cx - sd / 2)); sy = Math.max(0, Math.min(S.H - sd, bx.cy - sd / 2));
        cc.fillStyle = '#000'; cc.fillRect(0, 0, CS, CS); cc.drawImage(vid, sx, sy, sd, sd, 0, 0, CS, CS); src = crop;
      }
      let p = null;
      try {
        const r = landmarker.detectForVideo(src, ts);
        let best = null, bd = Infinity;
        const prevH = bx ? bx.bodyH : null;
        for (const L of r.landmarks || []) {
          const q = L.map((o) => (bx ? { x: (sx + o.x * sd) / S.W, y: (sy + o.y * sd) / S.H, v: o.visibility ?? 1 } : { x: o.x, y: o.y, v: o.visibility ?? 1 }));
          const hx = ((q[23].x + q[24].x) / 2) * S.W, hy = ((q[23].y + q[24].y) / 2) * S.H;
          const ys = q.map((o) => o.y * S.H), bh = Math.max(...ys) - Math.min(...ys);
          // same-person gate: no teleporting, no sudden change of size, same kit colours
          if (prev && prevH && (Math.hypot(hx - prev[0], hy - prev[1]) > 0.9 * prevH * (1 + misses * 0.15) || bh > 1.7 * prevH || bh < 0.55 * prevH)) continue;
          const col = bx ? kit(L) : null;
          if (col && sig && kitDist(col, sig) > 70) continue;
          const d = prev ? Math.hypot(hx - prev[0], hy - prev[1]) : -L.reduce((a, o) => a + (o.visibility ?? 0), 0);
          if (d < bd) { bd = d; best = { q, hx, hy, bh, col }; }
        }
        if (best) {
          p = new Float32Array(99); best.q.forEach((o, k) => { p[k * 3] = o.x; p[k * 3 + 1] = o.y; p[k * 3 + 2] = o.v; });
          prev = [best.hx, best.hy]; misses = 0;
          if (best.col) { sig = sig ? sig.map((v, k) => 0.9 * v + 0.1 * best.col[k]) : best.col; if (!sig0) sig0 = best.col; }
          if (bx) {
            const ys = best.q.map((o) => o.y * S.H), top = Math.min(...ys), bot = Math.max(...ys);
            bx.s = Math.max(120, Math.min(Math.min(S.W, S.H), bx.s0 * 2.5, (bot - top) * 1.7));
            bx.cx = 0.3 * bx.cx + 0.7 * best.hx; bx.cy = 0.3 * bx.cy + 0.7 * ((top + bot) / 2);
            bx.bodyH = prevH ? 0.7 * prevH + 0.3 * best.bh : best.bh;
          }
        } else if (bx && ++misses > 3 && misses < 12) bx.s = Math.min(Math.min(S.W, S.H), bx.s0 * 2.5, bx.s * 1.1);
      } catch (e) { console.error(e); }
      res[i] = p;
      done++;
      if (done % 4 === 0 || done === N) {
        tw = cv.width; th = cv.height;
        ctx.drawImage(vid, 0, 0, cv.width, cv.height);
        if (p) drawSkeleton(rawToPx(p), null, -1);
        if (bx) { const k = cv.width / S.W; ctx.strokeStyle = 'rgba(255,212,0,.8)'; ctx.lineWidth = 2; ctx.strokeRect(sx * k, sy * k, sd * k, sd * k); }
        busy(true, `Analysing frame ${done} of ${N}`, done / N);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    return prev;
  };
  let done = 0;
  const fwd = order.slice(i0), back = order.slice(0, i0).reverse();
  await runPass(fwd, false, box, tgt ? [tgt.x, tgt.y] : null);
  if (back.length) await runPass(back, true, box, tgt ? [tgt.x, tgt.y] : null);
  S.tsBase = last + 1000000;
  for (let i = 0; i < N; i++) {
    const t = Math.min(dur - 0.001, i * step + step / 2);
    const p = res[i];
    S.frames.push({ t, p }); S.times.push(t);
    if (false) {
    }
  }
  busy(false);
  S.pts = smoothFrames(S.frames, S.W, S.H, 1);
  $('scrub').max = S.frames.length - 1;
  recompute();
  const ns = S.A && S.A.ok ? (S.A.strikes.find((c) => c.leg === S.A.near) || S.A.strikes[0]) : null;
  const first = ns ? ns.s : 0;
  show(first);
}
function rawToPx(p) { const o = new Float32Array(99); for (let k = 0; k < 33; k++) { o[k * 3] = p[k * 3] * S.W; o[k * 3 + 1] = p[k * 3 + 1] * S.H; o[k * 3 + 2] = p[k * 3 + 2]; } return o; }
function busy(on, txt, f) { $('busy').hidden = !on; if (txt) $('busyTxt').textContent = txt; if (f != null) $('busyBar').style.width = (f * 100).toFixed(1) + '%'; S.busy = on; }

// ---------- analysis & report ----------
function recompute() {
  if (!S.pts.length) return;
  const o = { W: S.W, H: S.H, view: S.view, heightCm: S.height, slow: S.slow, fps: S.fps, camera: S.camera, profile: EV().profile || 'general', exercise: S.exercise };
  S.A = isRun() ? analyze(S.frames, S.times, o) : analyzeEvent(S.event, S.frames, S.times, o);
  if (S.A.ok && S.A.pts) S.pts = S.A.pts;
  const A = S.A;
  const note = $('slowNote');
  const how = { flight: 'from the flight', fps: 'from the frame rate', rhythm: 'from the step rhythm', guess: 'not detected, assumed', user: '' };
  if (A.ok) note.textContent = S.slow !== 'auto' ? '' : isRun() ? (A.slowAuto ? `Detected: ${A.slowAuto === 1 ? 'real speed' : A.slowAuto + '× slowed'}` : 'Could not detect; assuming ' + (A.slow === 1 ? 'real speed' : A.slow + '×'))
    : `${A.slow === 1 ? 'Real speed' : A.slow + '× slowed'} (${how[A.slowSource] || ''})`;
  S.prev = A.ok ? previousEntry() : null;
  renderReport();
  if (A.ok) saveHistory();
  S.mistakes = A.ok ? (A.field ? buildFieldMistakes(A, S.event) : buildMistakes(A)) : [];
  renderMistakes();
  show(S.cur);
}

function deltaHtml(m) {
  const d = deltaFor(m, S.prev);
  if (!d) return '';
  const word = d.trend === 'up' ? 'better' : d.trend === 'down' ? 'worse' : 'about the same';
  return `<span class="delta ${d.trend}">Last time (${esc(d.date)}): ${esc(vfmt({ ...m, value: d.was }))} → now ${esc(vfmt(m))}, ${word}</span>`;
}
function rangeBar(m) {
  if (m.lo == null && m.hi == null) return '';
  const lo = m.lo ?? m.hi - (m.hi * 0.8 || 10), hi = m.hi ?? m.lo + (Math.abs(m.lo) * 0.8 || 10);
  const span = hi - lo, a = lo - span * 0.6, b = hi + span * 0.6;
  const pos = (v) => Math.max(0, Math.min(100, ((v - a) / (b - a)) * 100));
  const zl = m.lo == null ? 0 : pos(m.lo), zr = m.hi == null ? 100 : pos(m.hi);
  return `<div class="bar2" aria-hidden="true"><span class="zone" style="left:${zl}%;width:${zr - zl}%"></span><span class="dot" style="left:${pos(m.value)}%"></span></div>`;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function renderReport() {
  const A = S.A;
  $('report').classList.add('on');
  if (!A.ok) {
    $('headline').textContent = /No runner|No athlete/.test(A.error) ? `No ${noun()} found` : 'Could not analyse this clip';
    $('sub').textContent = A.error + (/tap the (runner|athlete|thrower)/i.test(A.error) ? '' : ` Tap the ${noun()} and try again.`);
    $('cards').innerHTML = ''; $('steps').innerHTML = ''; $('warn').hidden = false;
    $('warn').innerHTML = `<button id="retryPick" class="primary">Tap the ${noun()} and try again</button>`;
    $('retryPick').onclick = () => { enterPick(); $('cv').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    return;
  }
  const cad = A.metrics.find((m) => m.key === 'cadence'), ct = A.metrics.find((m) => m.key === 'contact');
  const watch = A.metrics.filter((m) => m.status === 'watch');
  if (A.field) {
    $('headline').textContent = `${evTitle()}: ${watch.length ? `${watch.length} thing${watch.length > 1 ? 's' : ''} to work on` : 'technique within typical ranges'}`;
    $('sub').textContent = `Key moments found: ${A.moments.map((m) => m.label.toLowerCase()).join(', ')} · Beta: checked on simulated movement, not yet on measured clips`;
  } else {
  $('headline').textContent = cad ? `${fmt(cad.value)} steps/min${ct ? ` · ${fmt(ct.value)} ms on the ground` : ''}` : 'Running form report';
  $('sub').textContent = `${A.nSteps} landings found · ${S.view === 'side' ? `side view, ${A.near === 'L' ? 'left' : 'right'} leg nearest the camera` : 'view from behind'} · ` +
    (watch.length ? `${watch.length} thing${watch.length > 1 ? 's' : ''} worth a look` : 'everything within typical ranges');
  }
  const W = [A.warn, ...(A.warnings || [])].filter(Boolean);
  $('warn').hidden = !W.length; $('warn').innerHTML = W.map((w) => `<p style="margin:4px 0">${esc(w)}</p>`).join('');
  const order = [...A.metrics].sort((a, b) => (a.status === 'watch' ? 0 : 1) - (b.status === 'watch' ? 0 : 1));
  $('cards').innerHTML = order.map((m) => `<div class="card ${m.status}">
    <span class="k">${esc(m.label)}</span>
    <span class="v">${m.text ? esc(m.text) : fmt(m.value, digitsFor(m))}${m.text ? '' : `<small>${esc(m.unit)}</small>`}</span>
    ${rangeBar(m)}
    <span class="r">${esc(rangeText(m))}</span>
    ${m.status === 'info' ? '' : `<span class="pill">${m.status === 'watch' ? 'Worth a look' : 'In typical range'}</span>`}
    <span class="t">${esc(m.tip)}</span>${m.conf ? `<span class="r">Confidence: ${m.conf}</span>` : ''}${deltaHtml(m)}</div>`).join('');
  if (A.field) {
    const tS = (f) => (S.times[f] || 0) / (A.slow || 1);
    $('steps').innerHTML = `<thead><tr><th></th><th>Moment</th><th>Time</th></tr></thead><tbody>` + A.moments.map((m) => `<tr><td><button data-f="${m.frame}">Show</button></td><td>${esc(m.label)}</td><td>${fmt(tS(m.frame), 2)} s</td></tr>`).join('') + '</tbody>';
    return;
  }
  const side = S.view === 'side';
  const rows = A.steps.filter((r) => r.kneeStrike != null || r.contactMs != null);
  const head = side ? ['', 'Foot', 'Time', 'Contact', 'Knee at landing', 'Shin', 'Strike', 'Hip push-off'] : ['', 'Foot', 'Time', 'Contact', 'Hip drop', 'Knee inward', 'From midline'];
  $('steps').innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>` + rows.map((r, i) => {
    const c = [`<button data-f="${r.s}">Show ${i + 1}</button>`, (r.leg === 'L' ? 'Left' : 'Right') + (side && r.near ? ' (near)' : ''), fmt(r.t, 2) + ' s', r.contactMs != null ? fmt(r.contactMs) + ' ms' : ''];
    if (side) c.push(r.kneeStrike != null ? fmt(r.kneeStrike) + '°' : '', r.shin != null ? fmt(r.shin) + '°' : '', r.strike || '', r.hipExt != null ? fmt(r.hipExt) + '°' : '');
    else c.push(r.pelvicDrop != null ? fmt(r.pelvicDrop, 1) + '°' : '', r.kneeIn != null ? fmt(r.kneeIn) + '°' : '', r.width != null ? fmt(r.width) + '%' : '');
    return `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
  }).join('') + '</tbody>';
}
$('steps').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (b) { stopPlay(); show(+b.dataset.f); $('cv').scrollIntoView({ block: 'center', behavior: 'smooth' }); } });

$('copy').onclick = async () => {
  const A = S.A; if (!A || !A.ok) return;
  const lines = [`${BRAND} ${evTitle().toLowerCase()} report${runnerName() ? ' – ' + runnerName() : ''}`, A.field ? `Key moments: ${A.moments.map((x) => x.label.toLowerCase()).join(', ')}` : `${S.view === 'side' ? 'Side view' : 'View from behind'}, ${A.nSteps} landings`];
  for (const m of A.metrics) lines.push(`${m.label}: ${m.text || fmt(m.value, 1) + ' ' + m.unit}${m.status === 'watch' ? '  (worth a look)' : ''}`);
  try { await navigator.clipboard.writeText(lines.join('\n')); $('copied').textContent = 'Report copied.'; } catch (e) { $('copied').textContent = 'Copy is blocked here — take a screenshot instead.'; }
};

// ---------- viewer ----------
let seeking = false, want = -1;
async function show(i) {
  if (!S.frames.length) return;
  i = Math.max(0, Math.min(S.frames.length - 1, i));
  S.cur = i; want = i; $('scrub').value = i; info();
  if (seeking) return;
  seeking = true;
  while (want >= 0) { const w = want; want = -1; await seek(S.frames[w].t); paint(w); }
  seeking = false;
}
function info() {
  const A = S.A, i = S.cur, t = S.times[i] || 0;
  const real = A && A.ok ? t / A.slow : t;
  $('fInfo').textContent = `Frame ${i + 1}/${S.frames.length} · ${real.toFixed(3)} s real time`;
}
function paint(i) {
  tw = cv.width; th = cv.height;
  ctx.drawImage(vid, 0, 0, cv.width, cv.height);
  const P = S.pts[i];
  if (P) drawSkeleton(P, S.A, i);
  const mk = (S.mistakes || []).find((m) => m.frame === i);
  if (P && mk) { mistakeMark(P, S.A, mk); caption(mk, true, 0, tw); }
  const rd = S.A && S.A.field ? fieldReadout(P, S.A, i) : frameReadout(P, S.A, i);
  $('rd').innerHTML = rd.length ? rd.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${typeof v === 'number' ? fmt(v) + '°' : esc(v)}</dd>`).join('') : `<dt>No ${noun()} found in this frame</dt><dd></dd>`;
}
const CONN = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31], [24, 26], [26, 28], [28, 30], [30, 32], [28, 32]];
function fieldReadout(P, A, i) {
  if (!P || !A || !A.ok) return [];
  const out = [];
  const m = (A.moments || []).find((x) => x.frame === i);
  const onL = A.contacts.L.some((c) => i >= c.s && i <= c.e), onR = A.contacts.R.some((c) => i >= c.s && i <= c.e);
  out.push(['Moment', m ? m.label : onL && onR ? 'Both feet down' : onL ? 'Left foot on ground' : onR ? 'Right foot on ground' : 'In the air']);
  out.push(['Left knee bend', kneeFlex(P, 'L')], ['Right knee bend', kneeFlex(P, 'R')], ['Trunk lean', trunkLean(P, A.dir)]);
  const elb = (s) => { const g = LEGS[s]; const ax = P[g.sh * 3] - P[g.el * 3], ay = P[g.sh * 3 + 1] - P[g.el * 3 + 1], bx = P[g.wr * 3] - P[g.el * 3], by = P[g.wr * 3 + 1] - P[g.el * 3 + 1]; return 180 - Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1)))) * 180 / Math.PI; };
  if (EV().family === 'throw' || EV().family === 'cricket' || S.event === 'pole-vault') out.push(['Left elbow bend', elb('L')], ['Right elbow bend', elb('R')]);
  return out;
}
const sideOf = (k) => (k >= 11 && k % 2 === 1 ? 'L' : k >= 11 ? 'R' : 'C');
function drawSkeleton(P, A, i) {
  const sc = tw / S.W, X = (k) => P[k * 3] * sc, Y = (k) => P[k * 3 + 1] * sc;
  const near = A && A.ok ? A.near : 'L';
  const lw = Math.max(3, Math.max(tw, th) / 220), fs = Math.max(15, Math.round(Math.max(tw, th) / 42));
  const col = (a, b) => { const sa = sideOf(a), sb = sideOf(b); if (sa !== sb) return '#ffffff'; if (S.view === 'back') return sa === 'L' ? '#d9481f' : '#2f7be0'; return sa === near ? '#d9481f' : '#2f7be0'; };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // far side first
  const order = [...CONN].sort((p, q) => (sideOf(p[0]) === near ? 1 : 0) - (sideOf(q[0]) === near ? 1 : 0));
  if (A && A.ok && S.view === 'side' && !A.field) {
    // ground lines + vertical through hip
    ctx.setLineDash([lw * 2, lw * 2]); ctx.lineWidth = Math.max(1.5, lw / 2); ctx.strokeStyle = 'rgba(255,255,255,.45)';
    const hx = (X(23) + X(24)) / 2;
    ctx.beginPath(); ctx.moveTo(hx, (Y(11) + Y(12)) / 2 - fs * 2); ctx.lineTo(hx, A.ground[near] * sc); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, A.ground[near] * sc); ctx.lineTo(tw, A.ground[near] * sc); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.lineWidth = lw + 3; ctx.strokeStyle = 'rgba(0,0,0,.55)';
  for (const [a, b] of order) { ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke(); }
  ctx.lineWidth = lw;
  for (const [a, b] of order) { ctx.strokeStyle = col(a, b); ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke(); }
  ctx.fillStyle = '#fff';
  for (const k of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) { ctx.beginPath(); ctx.arc(X(k), Y(k), lw * 0.9, 0, 7); ctx.fill(); }
  // head
  ctx.beginPath(); ctx.arc(X(0), Y(0), lw * 1.4, 0, 7); ctx.fill();
  if (!A || !A.ok) return;
  // contact markers
  for (const s of 'LR') if (A.contacts[s].some((c) => i >= c.s && i <= c.e)) {
    const g = LEGS[s]; ctx.strokeStyle = '#ffd400'; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc((X(g.heel) + X(g.toe)) / 2, Math.max(Y(g.heel), Y(g.toe)), fs * 0.9, 0, 7); ctx.stroke();
  }
  const tag = (x, y, txt, bg, fg = '#fff') => {
    ctx.font = `700 ${fs}px "Barlow Condensed", sans-serif`;
    const w = ctx.measureText(txt).width + fs * 0.8, h = fs * 1.45;
    x = Math.max(4, Math.min(tw - w - 4, x)); y = Math.max(4, Math.min(th - h - 4, y));
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, h / 4) : ctx.rect(x, y, w, h); ctx.fill();
    ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.fillText(txt, x + fs * 0.4, y + h / 2 + 1);
  };
  const off = fs * 0.9 * (A.dir || 1);
  if (A.field) {
    tag(X(25) + fs * 0.6, Y(25) - fs * 0.7, `L knee ${fmt(kneeFlex(P, 'L'))}°`, A.near === 'L' ? '#d9481f' : '#2f7be0');
    tag(X(26) + fs * 0.6, Y(26) + fs * 0.3, `R knee ${fmt(kneeFlex(P, 'R'))}°`, A.near === 'R' ? '#d9481f' : '#2f7be0');
    tag((X(11) + X(12)) / 2 + off, (Y(11) + Y(12)) / 2 - fs * 2.2, `Lean ${fmt(trunkLean(P, A.dir))}°`, '#ffffff', '#15171a');
    const mo = (A.moments || []).find((x) => Math.abs(x.frame - i) <= 1);
    if (mo) tag(fs * 0.6, th - fs * 2.4, mo.label, '#ffd400', '#15171a');
  } else if (S.view === 'side') {
    const g = LEGS[A.near], f = LEGS[A.near === 'L' ? 'R' : 'L'];
    const landing = A.steps.find((r) => r.kneeStrike != null && r.leg === A.near && i >= r.s && i <= Math.min(r.e, r.s + 3));
    if (!landing) tag(X(g.kn) + off, Y(g.kn) - fs * 0.7, `Knee ${fmt(kneeFlex(P, A.near))}°`, '#d9481f');
    tag(X(f.kn) - off - fs * 5, Y(f.kn) - fs * 0.7, `Knee ${fmt(kneeFlex(P, A.near === 'L' ? 'R' : 'L'))}°`, '#2f7be0');
    tag(X(g.hip) + off, Y(g.hip) - fs * 0.7, `Thigh ${fmt(thighAngle(P, A.near, A.dir))}°`, 'rgba(0,0,0,.75)');
    tag((X(11) + X(12)) / 2 + off, (Y(11) + Y(12)) / 2 - fs * 2.2, `Lean ${fmt(trunkLean(P, A.dir))}°`, '#ffffff', '#15171a');
    landingCoach(P, A, i, X, Y, sc, lw, fs, tag);
  } else {
    tag(X(25) + fs * 0.8, Y(25) - fs * 0.7, `L knee ${fmt(kneeInward(P, 'L'))}°`, '#d9481f');
    tag(X(26) - fs * 7, Y(26) - fs * 0.7, `R knee ${fmt(kneeInward(P, 'R'))}°`, '#2f7be0');
    tag((X(23) + X(24)) / 2 - fs * 3, (Y(23) + Y(24)) / 2 - fs * 2.4, `Pelvis ${fmt(pelvisTilt(P), 1)}°`, '#ffffff', '#15171a');
  }
}

// Coaching marks on the first frames of each landing: where the foot lands vs. the hips.
function landingCoach(P, A, i, X, Y, sc, lw, fs, tag) {
  const row = A.steps.find((r) => r.near && r.kneeStrike != null && i >= r.s && i <= Math.min(r.e, r.s + 3));
  if (!row) return;
  const g = LEGS[row.leg], dir = A.dir;
  const hx = (X(23) + X(24)) / 2, hy = (Y(23) + Y(24)) / 2;
  const gy = A.ground[row.leg] * sc;
  const fx = (X(g.heel) + X(g.toe)) / 2, fy = Math.max(Y(g.heel), Y(g.toe));
  const over = row.ahead > 35 || row.shin > 8;
  const red = '#ff4d3d', green = '#35d07f';
  // vertical line from the hips
  ctx.setLineDash([lw * 2.2, lw * 1.6]); ctx.lineWidth = lw * 0.8; ctx.strokeStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx, gy + fs * 0.5); ctx.stroke(); ctx.setLineDash([]);
  tag(hx - fs * 3.4, hy - fs * 0.6, 'hips', 'rgba(0,0,0,.75)');
  // shin and foot of the landing leg
  ctx.lineWidth = lw * 1.3; ctx.strokeStyle = over ? red : green;
  ctx.beginPath(); ctx.moveTo(X(g.kn), Y(g.kn)); ctx.lineTo(X(g.an), Y(g.an)); ctx.stroke();
  ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(fx, fy, fs * 1.6, 0, 7); ctx.stroke();
  const flex = kneeFlex(P, row.leg);
  const kTxt = `knee bend ${fmt(flex)}°` + (flex < 12 ? ' (almost straight)' : '');
  tag(X(g.kn) + fs * 0.6 * dir - (dir < 0 ? fs * 9 : 0), Y(g.kn) - fs * 2.4, kTxt, 'rgba(0,0,0,.8)', over || flex < 12 ? red : '#ffffff');
  const aheadTxt = row.aheadCm != null ? `foot ${fmt(row.aheadCm)} cm ahead of hips` : `foot ${fmt(row.ahead)}% of leg length ahead`;
  tag(fx - fs * 6, fy + fs * 1.9, aheadTxt, 'rgba(0,0,0,.8)', over ? red : green);
  if (!over) return;
  // target: closer under the body
  const tx = hx + dir * 0.18 * A.legLen * sc, ty = fy;
  ctx.strokeStyle = green; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.arc(tx, ty, fs * 0.8, 0, 7); ctx.stroke();
  ctx.setLineDash([lw * 2, lw * 1.5]);
  const sx = fx - dir * fs * 1.7, ex = tx + dir * fs * 1.1;
  ctx.beginPath(); ctx.moveTo(sx, ty); ctx.lineTo(ex, ty); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = green; ctx.beginPath();
  ctx.moveTo(ex, ty); ctx.lineTo(ex + dir * fs * 0.8, ty - fs * 0.5); ctx.lineTo(ex + dir * fs * 0.8, ty + fs * 0.5); ctx.closePath(); ctx.fill();
  tag(tx - fs * 2.4, ty - fs * 3.2, 'land here', 'rgba(0,0,0,.8)', green);
}

// ---------- mistakes ----------
const BRAND = 'Astro Sports and Fitness';
const runnerName = () => $('rname').value.trim();
const dateStr = () => new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const isoDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const safeName = (s) => s.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ---------- athlete history (this phone only): progress since last time ----------
const HKEY = 'astro.history';
const histKey = () => `${S.event}|${(runnerName() || '').toLowerCase()}`;
function loadHist() { try { return JSON.parse(localStorage.getItem(HKEY) || '{}'); } catch (e) { return {}; } }
function previousEntry() { const h = loadHist()[histKey()] || []; return h.filter((e) => e.clip !== S.clipId).slice(-1)[0] || null; }
function saveHistory() {
  if (!S.A || !S.A.ok || !runnerName()) return;
  try {
    const h = loadHist(), k = histKey(), list = (h[k] || []).filter((e) => e.clip !== S.clipId);
    list.push({ clip: S.clipId, date: new Date().toISOString(), metrics: Object.fromEntries(S.A.metrics.filter((m) => Number.isFinite(m.value)).map((m) => [m.key, m.value])) });
    h[k] = list.slice(-12); localStorage.setItem(HKEY, JSON.stringify(h));
  } catch (e) {}
}
// distance outside the typical range (0 = inside)
const offBy = (m, v) => (m.lo != null && v < m.lo ? m.lo - v : m.hi != null && v > m.hi ? v - m.hi : 0);
function deltaFor(m, prev) {
  if (!prev || !(m.key in prev.metrics) || !Number.isFinite(m.value)) return null;
  const was = prev.metrics[m.key], d0 = offBy(m, was), d1 = offBy(m, m.value);
  const trend = d1 < d0 - 0.5 ? 'up' : d1 > d0 + 0.5 ? 'down' : 'same';
  return { was, trend, date: new Date(prev.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) };
}

function renderMistakes() {
  const ok = S.A && S.A.ok, L = S.mistakes || [];
  $('mkWrap').hidden = !ok; $('exportBar').hidden = !ok; $('goodWrap').hidden = !ok; $('score').hidden = !ok;
  if (!ok) return;
  S.good = S.A.field ? buildFieldStrengths(S.A, S.event) : buildStrengths(S.A);
  const sc = formScore(S.A);
  $('score').textContent = sc == null ? '' : `Form score ${sc}/100`;
  $('goodHead').textContent = `What ${runnerName() || 'the ' + noun()} is doing well`;
  $('good').innerHTML = S.good.length ? S.good.map((g) => `<li><b>${esc(g.label)} · ${esc(g.val)}</b><span>${esc(g.line)}</span></li>`).join('')
    : '<li><b>Keep going</b><span>Nothing is in the typical range yet. Start with the top priority below.</span></li>';
  $('mkHead').textContent = L.length ? `Areas of improvement (${L.length})` : 'Areas of improvement';
  // coach's view: one thing to work on now
  $('focus').hidden = false;
  if (L.length) {
    $('fT').textContent = L[0].t;
    $('fFix').textContent = `Cue: ${L[0].fix}`;
    $('fDrill').textContent = `Drill: ${L[0].drill}`;
    $('fNext').textContent = L.length > 1 ? `After that: ${L.slice(1, 3).map((x) => x.t.toLowerCase()).join(', then ')}.` : 'Fix this, then re-film to check.';
  } else {
    $('fT').textContent = 'Keep this technique';
    $('fFix').textContent = 'Everything measured is within the typical range.';
    $('fDrill').textContent = 'Keep the drills going and re-film in 3–4 weeks, or at higher intensity.';
    $('fNext').textContent = '';
  }
  $('mistakes').innerHTML = L.length ? L.map((m) => `<div class="mk"><img id="mkimg${m.n}" alt="Frame showing ${esc(m.t.toLowerCase())}"><div>
    <span class="n">Priority ${m.n}</span><h3>${esc(m.t)}</h3>
    <p><b>What we saw:</b> ${esc(m.saw)}</p><p><b>Why it matters:</b> ${esc(m.why)}</p>
    <p><b>How to fix:</b> ${esc(m.fix)}</p><p><b>Drill:</b> ${esc(m.drill)}</p>
    <button data-f="${m.frame}">Show in video</button></div></div>`).join('')
    : '<div class="none">No major areas to improve. Every measurement is within the typical range.</div>';
  thumbPromise = makeThumbs();
}
$('mistakes').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (b) { stopPlay(); show(+b.dataset.f); $('cv').scrollIntoView({ block: 'center', behavior: 'smooth' }); } });

function seekX(t) { const p = waitEv(vx, 'seeked', 2500); vx.currentTime = t; return p; }
function outSize(maxSide) { const sc = Math.min(1, maxSide / Math.max(S.W, S.H)); return [Math.round((S.W * sc) / 2) * 2, Math.round((S.H * sc) / 2) * 2]; }
// draw analysed frame i from the export video element into any canvas context
function renderFrame(c2, w, h, i, mk) {
  const keep = [ctx, tw, th]; ctx = c2; tw = w; th = h;
  try {
    ctx.drawImage(vx, 0, 0, w, h);
    const P = S.pts[i];
    if (P) drawSkeleton(P, S.A, i);
    if (P && mk) mistakeMark(P, S.A, mk);
  } finally { [ctx, tw, th] = keep; }
}
let thumbJob = 0, thumbPromise = Promise.resolve();
async function makeThumbs() {
  const job = ++thumbJob; await exportLock;
  const [w, h] = outSize(960); const c = document.createElement('canvas'); c.width = w; c.height = h; const c2 = c.getContext('2d');
  for (const m of S.mistakes) {
    if (job !== thumbJob) return;
    await seekX(S.times[m.frame]);
    if (job !== thumbJob) return;
    renderFrame(c2, w, h, m.frame, m);
    m.img = c.toDataURL('image/jpeg', 0.85); m.iw = w; m.ih = h;
    const el = $('mkimg' + m.n); if (el) el.src = m.img;
  }
}
function mistakeMark(P, A, mk) {
  const sc = tw / S.W, X = (k) => P[k * 3] * sc, Y = (k) => P[k * 3 + 1] * sc;
  const lw = Math.max(3, Math.max(tw, th) / 200), r = Math.max(tw, th) / 26;
  const row = A.steps.find((q) => mk.frame >= q.s && mk.frame <= q.e && (S.view !== 'side' || q.near)) || A.steps.find((q) => mk.frame >= q.s && mk.frame <= q.e);
  const g = LEGS[row ? row.leg : A.leg || A.near];
  const arms = A.arm ? [LEGS[A.arm]] : [LEGS.L, LEGS.R];
  ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = lw * 1.4; ctx.setLineDash([]);
  const ring = (x, y, rr = r) => { ctx.beginPath(); ctx.arc(x, y, rr, 0, 7); ctx.stroke(); };
  const line = (a, b, c, d) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); };
  if (mk.j === 'knee') ring(X(g.kn), Y(g.kn));
  else if (mk.j === 'foot') ring((X(g.heel) + X(g.toe)) / 2, Math.max(Y(g.heel), Y(g.toe)), r * 1.25);
  else if (mk.j === 'hip') { ring(X(g.hip), Y(g.hip)); ctx.lineWidth = lw * 2; line(X(g.hip), Y(g.hip), X(g.kn), Y(g.kn)); }
  else if (mk.j === 'hips') { ctx.lineWidth = lw * 2; line(X(23), Y(23), X(24), Y(24)); ctx.lineWidth = lw * 1.4; ring((X(23) + X(24)) / 2, (Y(23) + Y(24)) / 2, r * 1.3); }
  else if (mk.j === 'wrist') for (const q of arms) ring(X(q.wr), Y(q.wr), r * 0.9);
  else if (mk.j === 'elbow') for (const q of arms) ring(X(q.el), Y(q.el), r * 0.8);
  else if (mk.j === 'head') ring(X(0), Y(0), r * 0.9);
  else if (mk.j === 'arm') { const q = LEGS[A.arm || 'R']; ctx.lineWidth = lw * 2.4; line(X(q.sh), Y(q.sh), X(q.wr), Y(q.wr)); ring(X(q.wr), Y(q.wr), r * 0.7); }
  else if (mk.j === 'trunk') { ctx.lineWidth = lw * 2.4; line((X(11) + X(12)) / 2, (Y(11) + Y(12)) / 2, (X(23) + X(24)) / 2, (Y(23) + Y(24)) / 2); }
}
function rrect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); ctx.fill(); }
function wrap(text, maxW) { const out = []; let cur = ''; for (const w of text.split(' ')) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out; }
// mistake caption: drawn at y0 across width w (in the current ctx); returns its height
function caption(mk, onFrame, y0 = 0, w = tw, base) {
  const fs = base || Math.max(14, Math.round(Math.min(tw, th) / (onFrame ? 22 : 18))), pad = fs * 0.7, pillH = fs * 1.1;
  const tFont = `700 ${Math.round(fs * 1.2)}px "Barlow Condensed", sans-serif`, fFont = `500 ${Math.round(fs * 0.82)}px Barlow, sans-serif`;
  ctx.font = tFont; const tl = wrap(mk.t, w - pad * 2).slice(0, 2);
  ctx.font = fFont; const fl = wrap('Fix: ' + mk.fix, w - pad * 2).slice(0, 3);
  const lh1 = fs * 1.3, lh2 = fs * 1.08, h = pad + pillH + fs * 0.35 + tl.length * lh1 + fl.length * lh2 + pad * 0.7;
  ctx.fillStyle = onFrame ? 'rgba(10,11,13,.78)' : '#101114'; ctx.fillRect(0, y0, w, h);
  ctx.fillStyle = '#ff3b30'; ctx.fillRect(0, y0, Math.max(5, fs * 0.22), h);
  ctx.font = `700 ${Math.round(fs * 0.72)}px Barlow, sans-serif`;
  const label = `Mistake ${mk.n} of ${S.mistakes.length}`, pw = ctx.measureText(label).width + fs * 0.9;
  ctx.fillStyle = '#ff3b30'; rrect(pad, y0 + pad, pw, pillH, pillH / 2);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(label, pad + fs * 0.45, y0 + pad + pillH / 2 + 1);
  let y = y0 + pad + pillH + fs * 0.35; ctx.textBaseline = 'top';
  ctx.font = tFont; ctx.fillStyle = '#fff'; for (const l of tl) { ctx.fillText(l, pad, y); y += lh1; }
  ctx.font = fFont; ctx.fillStyle = '#ffd2a6'; for (const l of fl) { ctx.fillText(l, pad, y); y += lh2; }
  return h;
}

// ---------- saving files ----------
const exStatus = (t) => ($('exStatus').textContent = t);
// A finished file gets its own row with Share (phone share sheet: WhatsApp, Gmail…) and Download.
// Share needs a fresh tap, so it is offered as a button once the file is ready.
function offerFile(filename, blob, label) {
  const type = filename.endsWith('.pdf') ? 'application/pdf' : filename.endsWith('.webm') ? 'video/webm' : 'video/mp4';
  const file = new File([blob], filename, { type });
  const url = URL.createObjectURL(blob);
  const row = document.createElement('div'); row.className = 'ready';
  const name = document.createElement('span'); name.textContent = `${label} ready · ${(blob.size / 1048576).toFixed(1)} MB`;
  row.appendChild(name);
  let canShare = false; try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) {}
  if (canShare) {
    const sh = document.createElement('button'); sh.className = 'primary'; sh.textContent = 'Share (WhatsApp, Mail…)';
    sh.onclick = async () => {
      try { await navigator.share({ files: [file], title: label, text: `${BRAND} – ${label.toLowerCase()}${runnerName() ? ' for ' + runnerName() : ''}` }); exStatus(''); }
      catch (e) { if (e.name !== 'AbortError') exStatus('Sharing did not work here. Use Download, then share the file from your phone.'); }
    };
    row.appendChild(sh);
  }
  const a = document.createElement('a'); a.href = url; a.download = filename; a.textContent = 'Download'; a.className = 'btnlink';
  row.appendChild(a);
  const old = $('readyFiles').querySelector(`[data-kind="${label}"]`); if (old) old.remove();
  row.dataset.kind = label; $('readyFiles').prepend(row);
  S.files = S.files || {}; S.files[label] = file;
  const both = [S.files['Video'], S.files['PDF report']].filter(Boolean);
  const oldBoth = $('readyFiles').querySelector('.both'); if (oldBoth) oldBoth.remove();
  let canBoth = false; try { canBoth = both.length === 2 && !!(navigator.canShare && navigator.canShare({ files: both })); } catch (e) {}
  if (canBoth) {
    const b = document.createElement('button'); b.className = 'primary both'; b.textContent = 'Share video + PDF together';
    b.onclick = async () => { try { await navigator.share({ files: both, title: `${BRAND} ${EV().name.toLowerCase()} analysis`, text: `${BRAND} ${EV().name.toLowerCase()} analysis${runnerName() ? ' for ' + runnerName() : ''}` }); } catch (e) { if (e.name !== 'AbortError') exStatus('Sharing did not work here. Share the files one by one, or use Download.'); } };
    $('readyFiles').appendChild(b);
  }
  exStatus(canShare ? `${label} ready. Tap Share and pick WhatsApp (or Mail, Drive, Messages) and the ${noun()}.`
    : `${label} ready. This browser cannot open the share menu, so tap Download, then attach the file in WhatsApp (web or desktop) or Gmail. On a phone, Share goes straight to WhatsApp.`);
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(s); }); }
let exportLock = Promise.resolve();
function lockButtons(on) { $('dlVideo').disabled = on; $('dlPdf').disabled = on; }
const baseName = () => safeName(`Astro ${runnerName() || noun()} ${(EV().short + (EV().exercises ? ' ' + exName() : '')).toLowerCase()} analysis ${isoDay()}`);

// ---------- annotated video ----------
const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
// mode 'auto' tries WebCodecs (fast, exact frames) and falls back to MediaRecorder (real time) when the
// encoder is missing, refuses the size, or stalls (seen on some iPhones).
async function makeEncoder(canvas, mode = 'auto') {
  const w = canvas.width, h = canvas.height;
  if (mode !== 'recorder' && 'VideoEncoder' in window && 'VideoFrame' in window) {
    try {
      await loadScript('./vendor/mp4-muxer.js?v=20261216.1526');
      for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
        const cfg = { codec, width: w, height: h, bitrate: 6000000, framerate: 30, avc: { format: 'avc' } };
        let sup = null; try { sup = await withTimeout(VideoEncoder.isConfigSupported(cfg), 4000, 'check'); } catch (e) {}
        if (!sup || !sup.supported) continue;
        // probe: one real frame must come out within a few seconds, or this codec is no good here
        try {
          let got = 0; const t = new VideoEncoder({ output: () => got++, error: () => {} });
          t.configure(cfg); const vf = new VideoFrame(canvas, { timestamp: 0 }); t.encode(vf, { keyFrame: true }); vf.close();
          await withTimeout(t.flush(), 4000, 'probe'); try { t.close(); } catch (e) {}
          if (!got) continue;
        } catch (e) { console.warn('encoder probe failed', codec, e); continue; }
        const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: w, height: h }, fastStart: 'in-memory' });
        let err = null, n = 0;
        const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (err = e) });
        enc.configure(cfg);
        return {
          ext: 'mp4', kind: 'webcodecs',
          async add(count) {
            for (let k = 0; k < count; k++) {
              if (err) throw err;
              const vf = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / 30), duration: Math.round(1e6 / 30) });
              enc.encode(vf, { keyFrame: n % 60 === 0 }); vf.close(); n++;
              const t0 = performance.now();
              while (enc.encodeQueueSize > 6) { if (err) throw err; if (performance.now() - t0 > 5000) throw new Error('video encoder stalled'); await sleep(4); }
            }
          },
          async finish() { await withTimeout(enc.flush(), 30000, 'video encoder stalled'); if (err) throw err; muxer.finalize(); return new Blob([muxer.target.buffer], { type: 'video/mp4' }); },
          close() { try { enc.close(); } catch (e) {} },
        };
      }
    } catch (e) { console.warn('WebCodecs path failed', e); }
  }
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const type = window.MediaRecorder && types.find((t) => MediaRecorder.isTypeSupported(t));
  if (!type || !canvas.captureStream) throw new Error('This browser cannot make videos. Update Safari or Chrome, or use the PDF report.');
  // a manual-frame stream: each drawn frame is pushed explicitly, so still cards are not dropped
  const stream = canvas.captureStream(0), track = stream.getVideoTracks()[0];
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6000000 });
  const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data); rec.start(500);
  return { ext: type.includes('mp4') ? 'mp4' : 'webm', kind: 'recorder',
    async add(count) { for (let k = 0; k < count; k++) { if (track.requestFrame) track.requestFrame(); await sleep(1000 / 30); } },
    async finish() { await withTimeout(new Promise((r) => { rec.onstop = r; rec.stop(); }), 15000, 'recording did not finish'); return new Blob(chunks, { type: type.split(';')[0] }); },
    close() { try { rec.state !== 'inactive' && rec.stop(); } catch (e) {} } };
}
function card(c2, w, h, lines) {
  const keep = [ctx, tw, th]; ctx = c2; tw = w; th = h;
  try {
    ctx.fillStyle = '#121316'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d9481f'; ctx.fillRect(0, 0, w, Math.max(8, h * 0.02));
    const u = Math.min(w, h), pad = u * 0.08; let y = pad * 1.2; ctx.textBaseline = 'top';
    for (const [txt, size, color, weight, font] of lines) {
      ctx.font = `${weight || 600} ${Math.round(u * size)}px ${font || 'Barlow'}, sans-serif`; ctx.fillStyle = color;
      for (const l of wrap(txt, w - pad * 2)) { if (y > h - pad) break; ctx.fillText(l, pad, y); y += u * size * 1.25; }
      y += u * size * 0.35;
    }
  } finally { [ctx, tw, th] = keep; }
}
$('dlVideo').onclick = async () => {
  if (!S.A || !S.A.ok) return;
  let release; exportLock = new Promise((r) => (release = r)); thumbJob++;
  lockButtons(true); stopPlay(); exStatus('Preparing video…');
  try {
    let blob, ext;
    try { ({ blob, ext } = await buildVideo('auto')); }
    catch (e) {
      if (e && e.retry === false) throw e;
      console.warn('video: retrying with the recorder', e);
      exStatus('Trying another way to make the video (this one plays in real time)…');
      ({ blob, ext } = await buildVideo('recorder'));
    }
    const pv = $('preview'); if (pv.src) URL.revokeObjectURL(pv.src); pv.src = URL.createObjectURL(blob); pv.hidden = false;
    offerFile(`${baseName()}.${ext}`, blob, 'Video');
  } catch (e) { console.error(e); exStatus('Could not make the video on this phone: ' + (e.message || e) + '. The PDF report still works.'); }
  finally { lockButtons(false); release(); thumbPromise = makeThumbs(); }
};
async function buildVideo(mode) {
    const [fw, fh] = outSize(1280);
    const panel = fw >= fh, ph = panel ? Math.round((fh * 0.36) / 2) * 2 : 0;
    const oc = document.createElement('canvas'); oc.width = fw; oc.height = fh + ph;
    const c2 = oc.getContext('2d');
    const enc = await makeEncoder(oc, mode);
    if (mode === 'recorder' && enc.kind !== 'recorder') throw Object.assign(new Error('no other way to make video here'), { retry: false });
    if (mode === 'auto' && enc.kind === 'recorder') mode = 'recorder';
  try {
    const A = S.A, L = S.mistakes, cad = A.metrics.find((m) => m.key === 'cadence'), ct = A.metrics.find((m) => m.key === 'contact');
    const stats = (A.field ? [`${L.length} mistake${L.length === 1 ? '' : 's'} found`] : [cad && `${fmt(cad.value)} steps/min`, ct && `${fmt(ct.value)} ms on the ground`, `${L.length} mistake${L.length === 1 ? '' : 's'} found`]).filter(Boolean).join(' · ');
    card(c2, oc.width, oc.height, [[BRAND, 0.06, '#ff7a4d', 700], [`${evTitle()} analysis`, 0.11, '#ffffff', 700, '"Barlow Condensed"'], [`${runnerName() || Noun()} · ${dateStr()}`, 0.05, '#c9cdd3', 500], [stats, 0.05, '#ffffff', 600]]);
    await enc.add(75);
    const N = S.frames.length, base = Math.max(14, Math.round(panel ? Math.min(fw / 32, ph / 6.2) : fw / 36));
    const drawPanel = (mk) => {
      const keep = [ctx, tw, th]; ctx = c2; tw = fw; th = fh + ph;
      try {
        if (mk) { if (panel) caption(mk, false, fh, fw, base); else caption(mk, true, 0, fw, base); }
        else if (panel) {
          ctx.fillStyle = '#101114'; ctx.fillRect(0, fh, fw, ph);
          ctx.textBaseline = 'top'; ctx.fillStyle = '#ff7a4d'; ctx.font = `700 ${Math.round(base * 1.2)}px "Barlow Condensed", sans-serif`;
          ctx.fillText(BRAND, base * 0.7, fh + base * 0.8);
          ctx.fillStyle = '#c9cdd3'; ctx.font = `500 ${Math.round(base * 0.85)}px Barlow, sans-serif`;
          wrap(`${runnerName() ? runnerName() + ' · ' : ''}${stats}. The video pauses on each mistake.`, fw - base * 1.4).slice(0, 3).forEach((l, k) => ctx.fillText(l, base * 0.7, fh + base * 2.4 + k * base * 1.1));
        }
      } finally { [ctx, tw, th] = keep; }
    };
    for (let i = 0; i < N; i++) {
      await seekX(S.times[i]);
      c2.fillStyle = '#000'; c2.fillRect(0, 0, oc.width, oc.height);
      renderFrame(c2, fw, fh, i, null); drawPanel(null);
      await enc.add(1);
      for (const mk of L.filter((m) => m.frame === i)) {
        c2.fillStyle = '#000'; c2.fillRect(0, 0, oc.width, oc.height);
        renderFrame(c2, fw, fh, i, mk); drawPanel(mk);
        await enc.add(90);
      }
      if (i % 5 === 0) exStatus(`Making video… ${Math.round(((i + 1) / N) * 100)}%`);
    }
    const G = S.good || [];
    if (G.length) {
      const gl = [['Doing well', 0.1, '#ffffff', 700, '"Barlow Condensed"']];
      G.slice(0, 6).forEach((g) => gl.push([`✓ ${g.label}: ${g.line}`, G.length > 4 ? 0.04 : 0.048, '#bfe8cf', 500]));
      card(c2, oc.width, oc.height, gl); await enc.add(120);
    }
    const end = [['What to work on', 0.1, '#ffffff', 700, '"Barlow Condensed"']];
    if (L.length) L.forEach((m) => end.push([`${m.n}. ${m.t}: ${m.fix}`, L.length > 3 ? 0.04 : 0.048, '#e4e6ea', 500]));
    else end.push(['No major mistakes found. Every measurement is within the typical range.', 0.05, '#e4e6ea', 500]);
    end.push([BRAND, 0.045, '#ff7a4d', 700]);
    card(c2, oc.width, oc.height, end);
    await enc.add(150);
    exStatus('Finishing video…');
    return { blob: await enc.finish(), ext: enc.ext };
  } catch (e) {
    enc.close();
    if (enc.kind === 'recorder') e.retry = false;          // already the fallback: do not loop
    throw e;
  }
}

// ---------- PDF report ----------
$('dlPdf').onclick = async () => {
  if (!S.A || !S.A.ok) return;
  lockButtons(true); exStatus('Making PDF…');
  try {
    await loadScript('./vendor/jspdf.umd.min.js?v=20261216.1526');
    // pictures of each mistake: use them if ready, but never wait more than a few seconds
    await Promise.race([thumbPromise.catch(() => {}), sleep(8000)]);
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const A = S.A, L = S.mistakes, PW = 210, PH = 297, m = 14, OR = [217, 72, 31];
    const t = (s) => String(s).replace(/[^\x20-\x7E -ÿ–—‘’“”•]/g, '');
    doc.setFillColor(...OR); doc.rect(0, 0, PW, 30, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.text(BRAND, m, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text(`${evTitle()} technique report${A.field ? ' (Beta)' : ''}`, m, 22);
    doc.text(t(dateStr()), PW - m, 22, { align: 'right' });
    let y = 42; doc.setTextColor(20);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(t(runnerName() ? `${Noun()}: ${runnerName()}` : Noun()), m, y);
    y += 6; doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(95);
    doc.text(t(A.field ? `Side view · key moments: ${A.moments.map((x) => x.label.toLowerCase()).join(', ')}${S.height ? ` · height ${S.height} cm` : ''}` : `${S.view === 'side' ? 'Side view' : 'View from behind'} · ${A.nSteps} landings analysed${S.height ? ` · height ${S.height} cm` : ''}`), m, y);
    y += 6;
    const cad = A.metrics.find((x) => x.key === 'cadence'), ct = A.metrics.find((x) => x.key === 'contact');
    const sc = formScore(A), G = S.good || buildStrengths(A);
    const boxes = [[sc == null ? '–' : `${sc}/100`, 'form score'], [cad ? fmt(cad.value) : '–', 'steps per minute'], [ct ? fmt(ct.value) + ' ms' : '–', 'ground contact']];
    const bw = (PW - 2 * m - 8) / 3;
    boxes.forEach(([v, l], k) => {
      const x = m + k * (bw + 4); doc.setFillColor(244, 245, 246); doc.roundedRect(x, y, bw, 20, 2, 2, 'F');
      doc.setTextColor(...(k === 0 ? OR : [20, 20, 20])); doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.text(v, x + 4, y + 10);
      doc.setTextColor(95); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(l, x + 4, y + 16);
    });
    y += 30;
    const heading = (s) => { if (y > PH - 40) { doc.addPage(); y = 20; } doc.setTextColor(20); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(s, m, y); y += 4; doc.setDrawColor(...OR); doc.setLineWidth(0.6); doc.line(m, y, m + 20, y); y += 7; };
    const who = runnerName() || `The ${noun()}`;
    const para = (txt, size = 10.5, col = [40, 40, 40], bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...col);
      const ls = doc.splitTextToSize(t(txt), PW - 2 * m); if (y + ls.length * size * 0.42 > PH - 16) { doc.addPage(); y = 20; }
      doc.text(ls, m, y); y += ls.length * size * 0.42 + 2.5;
    };
    heading('Summary');
    const nOk = G.length, nTot = nOk + L.length;
    para(`${who} is within the typical range on ${nOk} of ${nTot} measurements.` + (L.length ? ` The main area to work on is ${L[0].t.toLowerCase()}${L[1] ? `, followed by ${L[1].t.toLowerCase()}` : ''}.` : ' No major areas to improve were found, so the focus is on keeping this form as pace and distance go up.'));
    y += 2;
    // coach's focus box
    {
      const F = L.length ? [`Today's focus: ${L[0].t}`, `Cue: ${L[0].fix}`, `Drill: ${L[0].drill}`] : ['Today\'s focus: keep this technique', 'Everything measured is within the typical range. Re-film in 3–4 weeks.'];
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
      const ls = F.map((x, k) => { doc.setFont('helvetica', k ? 'normal' : 'bold'); doc.setFontSize(k ? 10 : 12.5); return doc.splitTextToSize(t(x), PW - 2 * m - 10); });
      const hh = ls.reduce((a, l, k) => a + l.length * (k ? 4.4 : 5.6) + 1.5, 6);
      if (y + hh > PH - 16) { doc.addPage(); y = 20; }
      doc.setFillColor(...OR); doc.roundedRect(m, y, PW - 2 * m, hh, 2.5, 2.5, 'F');
      let yy = y + 7; doc.setTextColor(255);
      ls.forEach((l, k) => { doc.setFont('helvetica', k ? 'normal' : 'bold'); doc.setFontSize(k ? 10 : 12.5); doc.text(l, m + 5, yy); yy += l.length * (k ? 4.4 : 5.6) + 1.5; });
      y += hh + 8;
    }
    heading('What you are doing well');
    if (!G.length) para('Nothing is in the typical range yet. Start with priority 1 below; small changes add up quickly.');
    for (const g of G) {
      const ls = doc.splitTextToSize(t(g.line), PW - 2 * m - 8);
      if (y + 6 + ls.length * 4.2 > PH - 16) { doc.addPage(); y = 20; }
      doc.setFillColor(31, 138, 76); doc.circle(m + 2, y - 1.2, 1.6, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(20); doc.text(t(`${g.label} · ${g.val}`), m + 7, y);
      y += 4.6; doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(70); doc.text(ls, m + 7, y); y += ls.length * 4.0 + 3;
    }
    y += 4;
    heading(L.length ? `Areas of improvement (${L.length})` : 'Areas of improvement');
    if (!L.length) para('No major areas to improve. Every measurement is within the typical range.');
    const tx = m + 68, tw2 = PW - m - tx;
    for (const mk of L) {
      let iw = 64, ih = mk.img ? (iw * mk.ih) / mk.iw : 36; if (ih > 70) { ih = 70; iw = (70 * mk.iw) / mk.ih; }
      const parts = [['bold', 12.5, [20, 20, 20], `Priority ${mk.n}: ${mk.t}`], ['normal', 9.5, [60, 60, 60], 'What we saw: ' + mk.saw], ['normal', 9.5, [60, 60, 60], 'Why it matters: ' + mk.why], ['bold', 9.5, OR, 'How to fix: ' + mk.fix], ['normal', 9.5, [60, 60, 60], 'Drill: ' + mk.drill]];
      const laid = parts.map(([w, sz, col, s]) => { doc.setFont('helvetica', w); doc.setFontSize(sz); return [w, sz, col, doc.splitTextToSize(t(s), tw2)]; });
      const th2 = laid.reduce((a, [, sz, , ls]) => a + ls.length * sz * 0.42 + 2, 0);
      const bh = Math.max(ih, th2) + 8;
      if (y + bh > PH - 16) { doc.addPage(); y = 20; }
      if (mk.img) { try { doc.addImage(mk.img, 'JPEG', m, y, iw, ih); } catch (e) { console.warn(e); } }
      let yy = y + 4;
      for (const [w, sz, col, ls] of laid) { doc.setFont('helvetica', w); doc.setFontSize(sz); doc.setTextColor(...col); doc.text(ls, tx, yy); yy += ls.length * sz * 0.42 + 2; }
      y += bh; doc.setDrawColor(225); doc.setLineWidth(0.2); doc.line(m, y - 3, PW - m, y - 3); y += 3;
    }
    y += 4; heading('Plan for the next 4 weeks');
    if (L.length) {
      L.slice(0, 3).forEach((mk, k) => para(`${k + 1}. ${mk.t}: ${mk.fix} Drill: ${mk.drill}`, 10, [40, 40, 40]));
      para('Do the drills 2 to 3 times a week after an easy run or as part of the warm-up. Work on one cue at a time.', 10, [70, 70, 70]);
    } else para('Keep the current form. Add strides and strength work twice a week to hold it as training load grows.', 10);
    para('Re-film in 4 weeks with the same camera position and compare the reports.', 10, OR, true);
    y += 4; heading('All measurements');
    doc.setFontSize(9); doc.setTextColor(110); doc.setFont('helvetica', 'bold');
    const cols = [m, m + 66, m + 96, m + 130, m + 160];
    ['Measurement', 'Result', 'Typical', 'Last time', 'Status'].forEach((h, k) => doc.text(h, cols[k], y)); y += 7;
    for (const x of A.metrics) {
      if (y > PH - 20) { doc.addPage(); y = 20; }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(30);
      doc.text(doc.splitTextToSize(t(x.label), 62)[0], cols[0], y); doc.text(t(vfmt(x)), cols[1], y); doc.setTextColor(95); doc.text(t(rangeText(x).replace(/^Typical /, '')), cols[2], y);
      const dl = deltaFor(x, S.prev); if (dl) { doc.setTextColor(...(dl.trend === 'up' ? [31, 138, 76] : dl.trend === 'down' ? OR : [95, 95, 95])); doc.text(t(`${vfmt({ ...x, value: dl.was })} ${dl.trend === 'up' ? '(better now)' : dl.trend === 'down' ? '(worse now)' : ''}`), cols[3], y); }
      if (x.status === 'watch') { doc.setTextColor(...OR); doc.setFont('helvetica', 'bold'); doc.text('Worth a look', cols[4], y); }
      else { doc.setTextColor(95); doc.text(x.status === 'info' ? '' : 'In range', cols[4], y); }
      doc.setDrawColor(235); doc.line(m, y + 2.5, PW - m, y + 2.5); y += 7.5;
    }
    y += 6; if (y > PH - 70) { doc.addPage(); y = 20; }
    heading('Coach notes');
    const notes = $('coachNotes').value.trim();
    if (notes) para(notes, 10.5, [30, 30, 30]);
    doc.setDrawColor(200); doc.setLineWidth(0.2);
    for (let k = 0; k < (notes ? 2 : 5); k++) { doc.line(m, y + 3, PW - m, y + 3); y += 9; }
    y += 4; if (y > PH - 24) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(120);
    doc.text(doc.splitTextToSize(`Measured from a single phone video in 2D, so angles are estimates. ${A.field ? 'Beta: release, take-off and clearance values are worked out from the athlete\'s body (the implement, bar and hurdle are not tracked). ' : ''}Ranges are typical adult technique targets (juniors usually sit at the easier end), not medical limits. See a physiotherapist about any pain.`, PW - 2 * m), m, y);
    const np = doc.getNumberOfPages();
    for (let k = 1; k <= np; k++) { doc.setPage(k); doc.setFontSize(8); doc.setTextColor(140); doc.text(`${BRAND} · page ${k} of ${np}`, PW - m, PH - 8, { align: 'right' }); }
    offerFile(`${baseName()}.pdf`, doc.output('blob'), 'PDF report');
  } catch (e) { console.error(e); exStatus('Could not make the PDF: ' + (e.message || e)); }
  finally { lockButtons(false); }
};

$('scrub').oninput =() => { stopPlay(); show(+$('scrub').value); };
$('prev').onclick = () => { stopPlay(); show(S.cur - 1); };
$('next').onclick = () => { stopPlay(); show(S.cur + 1); };
const landings = () => (S.A && S.A.ok ? (S.A.field ? S.A.moments.map((m) => m.frame) : S.A.strikes.map((c) => c.s)) : []);
$('jumpNext').onclick = () => { stopPlay(); const n = landings().find((s) => s > S.cur); if (n != null) show(n); };
$('jumpPrev').onclick = () => { stopPlay(); const n = landings().filter((s) => s < S.cur).pop(); if (n != null) show(n); };
document.addEventListener('keydown', (e) => {
  if (!S.frames.length || e.target.matches('input,select')) return;
  if (e.key === 'ArrowRight') { stopPlay(); show(S.cur + 1); } else if (e.key === 'ArrowLeft') { stopPlay(); show(S.cur - 1); }
});

// playback: play the video natively and draw the nearest analysed frame
function nearest(t) { let lo = 0, hi = S.times.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (S.times[m] < t) lo = m + 1; else hi = m; } if (lo > 0 && Math.abs(S.times[lo - 1] - t) < Math.abs(S.times[lo] - t)) lo--; return lo; }
let raf = 0;
function loop() {
  if (!S.playing) return;
  const i = nearest(vid.currentTime); S.cur = i; $('scrub').value = i; info(); paint(i);
  if (vid.ended || vid.currentTime >= vid.duration - 0.01) { stopPlay(); return; }
  raf = requestAnimationFrame(loop);
}
function stopPlay() { if (!S.playing) return; S.playing = false; cancelAnimationFrame(raf); vid.pause(); $('play').textContent = 'Play'; }
$('play').onclick = async () => {
  if (S.busy || !S.frames.length) return;
  if (S.playing) { stopPlay(); show(S.cur); return; }
  if (S.cur >= S.frames.length - 1) S.cur = 0;
  vid.currentTime = S.times[S.cur]; vid.playbackRate = +$('rate').value;
  S.playing = true; $('play').textContent = 'Pause';
  try { await vid.play(); } catch (e) { stopPlay(); return; }
  loop();
};
$('rate').onchange = () => { vid.playbackRate = +$('rate').value; };
renderTiles();
route();
}
