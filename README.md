# Astro Sports and Fitness – Running form analysis

A website that analyses slow-motion track and field and cricket videos right in the phone's browser (iPhone and Android). No app install, no server, no account. Videos never leave the device.

**Events (19):**
- *Sprints and running:* Running (general), 100 m, 200 m, 400 m, 800 m, 5000 / 10000 m (each with its own race-pace targets), Sprint start
- *Hurdles and steeplechase:* Hurdles, 3000 m steeplechase (barrier clearance)
- *Jumps:* Long jump, Triple jump, High jump, Pole vault
- *Throws:* Shot put, Discus, Hammer, Javelin
- *Training:* Explosive (countermovement jump, drop jump, box jump, broad jump, pogo – jump height from flight time, contact time, reactive strength index, landing) and Weights (back squat, deadlift, power clean – reps, depth, back angle, bar path from the hands, tempo)
 Pick an event on the home screen; each has its own filming guide, key moments, measurements, mistakes with cues and drills, and a video and PDF to share. Events other than running are Beta: they reuse the benchmarked building blocks but have not yet been checked against measured clips.

**Built for coaches:** the report leads with *Today's focus* (one thing to fix, with a cue and a drill), shows *what the athlete is doing well*, tracks *progress since last time* per athlete and event on the phone, and adds the coach's notes to the PDF.

**Live:** https://nsnpraveen.github.io/astro-running-analysis/

- Tap the runner you want: the app follows only that person, even in a group session
- Skeleton on every frame (MediaPipe Pose Landmarker), viewer with frame stepping
- Side view: cadence, ground contact time, knee bend at landing, max knee bend, shin angle, overstride, hip push-off, trunk lean, vertical bounce, foot strike
- View from behind: hip drop, knee moving inward, feet crossing the midline, left/right balance
- Strengths, areas of improvement with fixes and drills, form score, confidence label on every number
- Annotated MP4 that pauses on every mistake, and a PDF report with a 4-week plan; Share sends them to WhatsApp, Mail or Drive on phones
- Quality checks: refuses clips it cannot measure (walking, camera moves, another person, runner too far away) instead of inventing numbers

## How the analysis works (`js/analysis.js`)

1. **Clean up**: landmarks to pixels; keep one person and one steady stretch (size and position consistency); outliers removed with a rolling median and MAD; short gaps filled.
2. **Rhythm and slow motion**: step period from the hip's vertical bounce (autocorrelation); the slow-motion factor is the power of two that puts cadence in the human range (files at 50 fps or more are real time).
3. **Filtering**: zero-phase 2nd-order Butterworth low-pass at 12 Hz real time for angles (the usual setting for running kinematics), 25 Hz for foot heights.
4. **Foot contacts**: foot height above its ground line with a noise-adaptive threshold and hysteresis; landing and toe-off are refined between frames (linear descent before landing, accelerating lift at toe-off).
5. **Metrics** at the exact event times; scale from the runner's own body chain (ankle + shank + thigh + trunk = 0.818 x height); typical ranges scaled to the runner's height; confidence from landmark noise, number of steps and frame rate.

## Field events (`js/field.js`)

- **Jumps and hurdles:** take-off is the ground contact before the longest flight; landing is the contact after. Triple jump uses the three longest consecutive flights (hop, step, jump).
- **Throws:** release is the peak speed of the throwing hand; the block is the last front-foot touchdown before release. The implement itself is not tracked.
- **Sprint start:** "set" is the still position before the hips move; block exit is when the front foot leaves; then the first touchdowns.
- **Slow motion:** user setting; files at 50 fps or more are real time; for jumps, the flight parabola gives it (gravity 9.81 m/s²); otherwise normal speed is assumed and timings get lower confidence.
- **Camera:** "Followed the athlete" keeps joint angles and timings but drops speeds, travel angles and distances. A front/back view at the key moment is refused.

## Cricket (`js/cricket.js`)

Filmed side-on to the pitch (from square leg or point, level with the crease).

- **Batting** (front-foot drive, forward defence, back-foot shot): the bowler's side is where the face points in the stance; the front foot is the one nearer the bowler. The stride is the moving foot's largest move; contact is the fastest-hands moment (drive, back-foot) or the end of the forward push (defence), refined to a sub-frame time. Measures stance width and knee bend, backlift, stride, front/back knee at contact, head over the foot, trunk lean, and (defence) hands vs. the front pad.
- **Bowling** (pace, spin): release is the fastest bowling hand while above the shoulder (sub-frame peak fit); front-foot contact is the last foot landing before release; back-foot contact is the other foot's landing before that. Measures delivery stride, front knee at landing and release and how much it gives, release point (arm from vertical), trunk at release, release height and run-up speed.
- The ball and bat are not tracked, so the release point angle is marked Low confidence. Elbow legality is not judged: 2D video cannot measure it reliably.

## Accuracy

`bench/` simulates side-view runners with known answers (height 150–195 cm with varied leg length, cadence 152–190, contact 190–330 ms, treadmill and overground, four capture setups, landmark jitter 0–3% of leg length, dropped frames and outlier points) and measures the app's error. Latest results: [bench/RESULTS.md](bench/RESULTS.md). Cricket has its own simulated batters and bowlers (`bench/cricket-synth.mjs`, results in [bench/CRICKET.md](bench/CRICKET.md)).

This measures the maths, not the pose model. Published studies of the same model (BlazePose) report joint angles within about 2–3° of hand-measured or lab values for side-view running video in good conditions.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html`, `css/app.css` | Page markup and styles |
| `js/app.js` | UI: video, tap the runner, tracking, viewer, report, video and PDF export |
| `js/analysis.js` | Gait maths (pure, tested) |
| `js/coach.js` | Mistakes, strengths, fixes, drills, form score (pure, tested) |
| `js/events.js`, `js/events-cricket.js` | All 21 events: filming guides, measurements, typical ranges, mistakes, cues, drills |
| `js/field.js` | Key moments and measurements for jumps, throws, hurdles, sprint start and training (pure, tested) |
| `js/cricket.js` | Batting and bowling key moments and measurements (pure, tested) |
| `vendor/` | MediaPipe Tasks Vision runtime (Apache 2.0), jsPDF (MIT), mp4-muxer (MIT) |
| `models/pose_landmarker_full.task` | MediaPipe Pose Landmarker (full) model (Apache 2.0) |
| `bench/` | Synthetic runner simulator, benchmark, regression gate, results |
| `tests/unit/`, `tests/e2e/` | Unit tests (node:test) and browser tests (Playwright, with a stand-in pose engine) |
| `scripts/bump-version.mjs` | Stamps a new version on every file so caches refresh |
| `.github/workflows/ci.yml` | Runs unit tests, the benchmark gate and browser tests on every push |

## Develop

No build step: the site is plain files. Node 20+ is only needed for tests.

```
npm ci
npm run serve            # http://localhost:8000
npm test                 # unit tests
npm run bench            # full benchmark -> bench/RESULTS.md
npm run bench:check      # fails if accuracy gets worse (used by CI)
npm run e2e              # browser tests (npx playwright install chromium first)
```

## Releasing a change

1. `npm run version:bump` – stamps a new version so phones and the GitHub Pages cache load the new files; anyone with the old page open sees "A new version of the app is available".
2. Commit and push to `main`. GitHub Pages publishes in 1–2 minutes; the Checks workflow runs the tests.

## Put it online

Settings → Pages → Deploy from a branch → `main`, `/ (root)`. Free on public repositories.

Angles are 2D estimates from a single camera. Ranges are typical values for recreational runners, not medical limits.
