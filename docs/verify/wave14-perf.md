# Wave 14 performance

Measured 2026-12-09T02:42:51.638Z by `frontend/e2e/wave14/perf.spec.ts` in headless Microsoft Edge (Playwright, channel msedge), production build served by vite preview at http://localhost:4173, backend on :8000.
Machine: 11th Gen Intel(R) Core(TM) i7-11700F @ 2.50GHz, 16 logical cores, 16 GB RAM, win32 10.0.19045. Headless, software or default GPU, no vsync guarantee: treat as indicative.

Method: requestAnimationFrame deltas are the frame times; long tasks come from a PerformanceObserver (tasks over 50 ms). The hard assertion is that no task exceeds 1000 ms (no frozen tab). The 60 fps target is judged as p50 <= 17.5 ms and p95 <= 25 ms.

| Scenario | Frames | p50 ms | p95 ms | Worst frame ms | Mean fps | Long tasks | Longest task ms | 60 fps target |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| (a) draw in, 10,000 x 252, Paths view | 498 | 6.1 | 6.2 | 127.3 | 135 | 6 | 104 | met |
| (b) drift slider drag, live update on, 10,000 x 252 | 829 | 6.1 | 48.5 | 145.4 | 82 | 15 | 87 | NOT met |
| (c) view switch Fan, Paths, Histogram x3, 10,000 x 252 | 1090 | 6.1 | 12.2 | 182.0 | 131 | 3 | 167 | met |
| (d) after the response, 100,000 x 500, Paths view | 445 | 6.1 | 6.2 | 339.5 | 131 | 1 | 328 | met |

- Slider drag sent 10 simulate request(s) (Wave 14e throttles the live re-run while dragging, so several requests per drag are expected; the last one is the commit).
- Paths drawn 677 ms after the response arrived (100,000 x 500; 100,000 x 2520 is over the 5e7 cell cap and the UI refuses it).

Reading the numbers: p50 and p95 are computed from requestAnimationFrame deltas; the idle rAF rate here is about 6.1 ms per frame. Across the four scenarios the worst single frame is 340 ms and the longest task is 328 ms (limit for a frozen tab: 1000 ms). Scenarios meeting the p50 and p95 target: 3 of 4. Single main thread blocks (Plotly redraws, WebGL upload of the path cloud, the response parse) show as hitches in the worst frame and longest task columns even where the percentiles pass. A real 60 Hz display and the production build are expected to differ.
