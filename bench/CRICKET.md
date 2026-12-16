# Cricket accuracy benchmark

60 synthetic clips per shot / delivery type (seed 3), filmed side-on at 240 fps, 120 fps and 8× slow motion, with pose noise of 1% of leg length.
Mean and 90th-percentile absolute error against the known answer. Regenerate with `node bench/cricket-run.mjs --md bench/CRICKET.md`.

## bat – drive

Found in 100% of clips; key moment within 15.6 ms on average.

| Measurement | Mean error | 90% within |
|---|---|---|
| Feet apart in the stance | 0.1 % leg | 0.2 % leg |
| Knee bend in the stance | 0.2 ° | 0.5 ° |
| Backlift height | 0.5 % leg | 0.8 % leg |
| Front-foot stride | 0.3 % leg | 0.6 % leg |
| Front knee bend at contact | 0.8 ° | 1.7 ° |
| Head over the front foot at contact | 0.4 % leg | 0.9 % leg |
| Forward lean at contact | 0.3 ° | 0.6 ° |

## bat – defence

Found in 100% of clips; key moment within 3.0 ms on average.

| Measurement | Mean error | 90% within |
|---|---|---|
| Feet apart in the stance | 0.1 % leg | 0.2 % leg |
| Knee bend in the stance | 0.3 ° | 0.6 ° |
| Backlift height | 0.6 % leg | 1.4 % leg |
| Front-foot stride | 0.3 % leg | 0.6 % leg |
| Front knee bend at contact | 0.9 ° | 1.8 ° |
| Head over the front foot at contact | 0.5 % leg | 1.1 % leg |
| Forward lean at contact | 0.3 ° | 0.6 ° |
| Hands vs. front knee at contact | 0.9 % leg | 1.7 % leg |

## bat – back

Found in 100% of clips; key moment within 47.0 ms on average.

| Measurement | Mean error | 90% within |
|---|---|---|
| Feet apart in the stance | 0.1 % leg | 0.2 % leg |
| Knee bend in the stance | 0.2 ° | 0.4 ° |
| Backlift height | 0.4 % leg | 1.2 % leg |
| Step back | 0.6 % leg | 1.3 % leg |
| Back knee bend at contact | 0.9 ° | 1.8 ° |
| Head over the back foot at contact | 0.7 % leg | 1.7 % leg |
| Lean at contact | 0.5 ° | 1.1 ° |

## bowl – pace

Found in 100% of clips; key moment within 7.8 ms on average.

| Measurement | Mean error | 90% within |
|---|---|---|
| Delivery stride length | 0.9 % leg | 2.5 % leg |
| Front knee at front-foot contact | 3.2 ° | 8.6 ° |
| Front knee at release | 1.3 ° | 3.1 ° |
| Front knee bend from landing to release | 3.9 ° | 10.4 ° |
| Release point (arm from vertical) | 12.5 ° | 26.0 ° |
| Trunk lean at release | 2.4 ° | 4.5 ° |
| Release height | 2.4 % height | 7.4 % height |
| Run-up speed into the crease | 0.0 m/s | 0.1 m/s |

## bowl – spin

Found in 100% of clips; key moment within 11.5 ms on average.

| Measurement | Mean error | 90% within |
|---|---|---|
| Delivery stride length | 0.5 % leg | 1.0 % leg |
| Front knee at front-foot contact | 2.9 ° | 6.0 ° |
| Front knee at release | 1.5 ° | 4.1 ° |
| Front knee bend from landing to release | 3.3 ° | 7.2 ° |
| Release point (arm from vertical) | 12.1 ° | 30.0 ° |
| Trunk lean at release | 3.2 ° | 7.3 ° |
| Release height | 2.6 % height | 7.4 % height |
| Run-up speed into the crease | 0.0 m/s | 0.1 m/s |
