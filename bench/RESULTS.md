# Analysis benchmark

400 simulated runners (seed 1): height 150–195 cm with varied leg length, cadence 152–190, contact 190–330 ms, treadmill and overground, four capture setups, landmark jitter 0–3% of leg length, 3% dropped frames, 1% outlier points.

Analysis succeeded: 99% · slow-motion factor detected correctly: 99% · foot strike type correct: 82%

| Metric | Mean abs error | 90% of runs within | Bias | Missing |
|---|---|---|---|---|
| Cadence | 2.1 steps/min | 5.5 steps/min | 0.2 | 1% |
| Ground contact time | 26.6 ms | 53.0 ms | 13.4 | 1% |
| Knee bend at landing | 2.2 ° | 5.5 ° | 2.0 | 1% |
| Max knee bend on ground | 1.3 ° | 3.0 ° | 0.6 | 1% |
| Shin angle at landing | 2.8 ° | 7.5 ° | -2.5 | 1% |
| Foot ahead of hip | 3.1 cm | 8.1 cm | -2.7 | 1% |
| Hip extension at push-off | 0.7 ° | 1.7 ° | 0.1 | 1% |
| Forward trunk lean | 0.1 ° | 0.3 ° | -0.0 | 1% |
| Vertical bounce | 0.4 cm | 0.9 cm | 0.2 | 1% |

## Before and after this round of changes

Same 400 simulated runners, previous analysis (commit 47dd521) vs. current.

| Metric | Mean abs error before | Mean abs error now | 90% within before | 90% within now |
|---|---|---|---|---|
| Cadence | 32.1 steps/min | 2.1 steps/min | 18.8 | 5.5 |
| Ground contact time | 106.2 ms | 26.6 ms | 215.0 | 53.0 |
| Knee bend at landing | 4.7 ° | 2.2 ° | 9.3 | 5.5 |
| Max knee bend on ground | 2.8 ° | 1.3 ° | 6.6 | 3.0 |
| Shin angle at landing | 2.9 ° | 2.8 ° | 4.6 | 7.5 |
| Foot ahead of hip | 3.7 cm | 3.1 cm | 5.6 | 8.1 |
| Hip extension at push-off | 7.1 ° | 0.7 ° | 12.3 | 1.7 |
| Forward trunk lean | 0.1 ° | 0.1 ° | 0.3 | 0.3 |
| Vertical bounce | 1.3 cm | 0.4 cm | 2.7 | 0.9 |
| Slow-motion factor correct | 96% | 99% | | |

## Mean abs error by landmark jitter

| Metric | 0% | 1% | 2% | 3% |
|---|---|---|---|---|
| Cadence (steps/min) | 0.3 | 1.9 | 2.8 | 3.3 |
| Ground contact time (ms) | 29.7 | 22.0 | 25.4 | 29.1 |
| Knee bend at landing (°) | 0.7 | 1.2 | 2.6 | 3.9 |
| Max knee bend on ground (°) | 0.3 | 0.9 | 1.6 | 2.4 |
| Shin angle at landing (°) | 1.2 | 1.7 | 3.0 | 4.9 |
| Foot ahead of hip (cm) | 1.6 | 2.1 | 3.3 | 5.2 |
| Hip extension at push-off (°) | 0.1 | 0.4 | 0.8 | 1.3 |
| Forward trunk lean (°) | 0.0 | 0.1 | 0.1 | 0.2 |
| Vertical bounce (cm) | 0.3 | 0.3 | 0.4 | 0.7 |

## Mean abs error by capture setup

| Metric | 60fps normal | 240fps slo-mo (8x) | 240fps raw file | 120fps slo-mo (4x) |
|---|---|---|---|---|
| Cadence (steps/min) | 3.2 | 1.8 | 1.5 | 2.2 |
| Ground contact time (ms) | 38.8 | 22.7 | 22.8 | 22.2 |
| Knee bend at landing (°) | 3.5 | 1.5 | 1.6 | 2.3 |
| Max knee bend on ground (°) | 2.5 | 1.0 | 0.9 | 1.1 |
| Shin angle at landing (°) | 3.6 | 2.1 | 2.3 | 3.2 |
| Foot ahead of hip (cm) | 3.8 | 2.4 | 2.6 | 3.8 |
| Hip extension at push-off (°) | 0.9 | 0.6 | 0.6 | 0.7 |
| Forward trunk lean (°) | 0.1 | 0.1 | 0.1 | 0.1 |
| Vertical bounce (cm) | 0.5 | 0.4 | 0.4 | 0.5 |
| Slow-motion factor correct | 97% | 100% | 99% | 100% |

## Mean abs error by confidence label

| Metric | High | Medium | Low |
|---|---|---|---|
| Cadence (steps/min) | 0.8 (157) | 2.4 (194) | 5.5 (45) |
| Ground contact time (ms) | – | 26.1 (140) | 26.9 (256) |
| Knee bend at landing (°) | 0.6 (82) | 1.6 (94) | 3.0 (220) |
| Max knee bend on ground (°) | 0.4 (93) | 1.0 (104) | 2.0 (199) |
| Shin angle at landing (°) | 1.0 (82) | 2.1 (94) | 3.8 (220) |
| Foot ahead of hip (cm) | 1.4 (82) | 2.5 (94) | 4.1 (220) |
| Hip extension at push-off (°) | 0.0 (4) | 0.2 (66) | 0.8 (326) |
| Forward trunk lean (°) | 0.1 (92) | 0.1 (93) | 0.1 (211) |
| Vertical bounce (cm) | 0.3 (114) | 0.4 (125) | 0.6 (157) |
