# Astro Sports and Fitness – Running form analysis

A website that analyses a slow-motion running video right in the phone's browser (iPhone and Android). No app install, no server, no account.

- Tap the runner you want: the app follows only that person, even in a group session
- Detects the runner's skeleton on every frame (MediaPipe Pose Landmarker)
- Side view: cadence, ground contact time, knee bend at landing, overstriding, hip push-off, trunk lean, vertical bounce
- View from behind: hip drop, knee moving inward, feet crossing the midline, left/right balance
- Lists the mistakes with why they matter, how to fix them and a drill
- Makes an annotated MP4 that pauses on every mistake, and a PDF report with strengths, areas of improvement and a 4-week plan; Share sends them to WhatsApp, Mail or Drive on phones (Download on computers)

Videos never leave the device: everything runs in the browser.

## Put it online (free, GitHub Pages)

1. Make the repo **public** (free GitHub Pages needs a public repo).
2. Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: **main**, folder **/ (root)** → Save.
3. After a minute the site is live at `https://<your-username>.github.io/<repo-name>/`. Share that link with coaches and runners.

Any other static host works too (Netlify, Cloudflare Pages, Vercel): upload the folder as it is. The site must be served over HTTPS.

## Run it locally

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The app: landing page and guide, viewer, report, video and PDF export |
| `analysis.js` | Gait maths: angles, foot contacts, cadence, metrics |
| `vision_bundle.mjs`, `wasm/` | MediaPipe Tasks Vision runtime (Apache 2.0) |
| `pose_landmarker_full.task` | MediaPipe Pose Landmarker (full) model (Apache 2.0) |
| `jspdf.umd.min.js` | jsPDF (MIT) for the PDF report |
| `mp4-muxer.js` | mp4-muxer (MIT) for the MP4 export |

Angles are 2D estimates from a single camera. Ranges are typical values for recreational runners, not medical limits.

## Releasing a change

Run `python3 bump-version.py` before each commit. It stamps a new version on `version.json` and on every file the page loads, so phones and the GitHub Pages cache pick up the new files, and anyone with the old page open sees "A new version of the app is available".
