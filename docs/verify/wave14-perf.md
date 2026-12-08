# Wave 14 performance

Measured 2026-12-08T21:40:09.646Z by `frontend/e2e/wave14/perf.spec.ts` in headless Microsoft Edge (Playwright, channel msedge), Vite dev server (not a production build), backend on :8000.
Machine: 11th Gen Intel(R) Core(TM) i7-11700F @ 2.50GHz, 16 logical cores, 16 GB RAM, win32 10.0.19045. Headless, software or default GPU, no vsync guarantee: treat as indicative.

Method: requestAnimationFrame deltas are the frame times; long tasks come from a PerformanceObserver (tasks over 50 ms). The hard assertion is that no task exceeds 1000 ms (no frozen tab). The 60 fps target is judged as p50 <= 17.5 ms and p95 <= 25 ms.

| Scenario | Frames | p50 ms | p95 ms | Worst frame ms | Mean fps | Long tasks | Longest task ms | 60 fps target |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| (a) draw in, 10,000 x 252, Paths view | 499 | 6.1 | 6.2 | 218.2 | 129 | 8 | 196 | met |
| (b) drift slider drag, live update on, 10,000 x 252 | 815 | 6.1 | 12.1 | 497.3 | 130 | 1 | 464 | met |
| (c) view switch Fan, Paths, Histogram x3, 10,000 x 252 | 1177 | 6.1 | 18.2 | 570.1 | 105 | 19 | 489 | met |
| (d) after the response, 100,000 x 500, Paths view | 413 | 6.1 | 6.2 | 764.1 | 106 | 3 | 757 | met |

- Slider drag sent 1 simulate request(s) (live re-runs while dragging, plus the commit).
- Paths drawn 1181 ms after the response arrived (100,000 x 500; 100,000 x 2520 is over the 5e7 cell cap and the UI refuses it).

Reading the numbers: the headless rAF rate here is above 60 Hz (about 6 ms per frame when idle), so p50 and p95 pass the 60 fps judgement easily; the worst frame and longest task columns are the honest weak spot. Single main thread blocks of 200 to 760 ms (Plotly redraws, WebGL upload of the path cloud, the response parse) are visible as hitches on this machine even though none comes near the 1000 ms frozen tab limit. The target is met for sustained animation and NOT met for the worst single frame during a draw in or a view switch. A real 60 Hz display and the production build are expected to differ.
