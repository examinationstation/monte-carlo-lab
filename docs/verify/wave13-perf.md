# Wave 13 performance: simulation response to first paint of the Paths view

Budget: 1500 ms. Measured by `frontend/e2e/perf.spec.ts` (headless Microsoft Edge via Playwright, SPY, GBM, 2016-2026 history, Paths view, seed default).
Method: a fetch wrapper records performance.now() when the result response arrives (POST /api/simulate for a synchronous run, GET /api/runs/<id> for a background job); a rAF loop records the second animation frame after the Paths chart has a new scattergl trace with a canvas. The span includes JSON parse, React render, Plotly draw and the first frame.
Machine: 11th Gen Intel(R) Core(TM) i7-11700F @ 2.50GHz x 16, 15.9 GiB RAM, win32 10.0.19045, Node v26.13.1. Date 2026-12-08.

Requested case: 100,000 paths x horizon 2520 = 2.52e8 cells. The simulate form and the API cap a request at 5.0e7 cells (path count x days x assets), so this exact run cannot be made: the Run button is disabled. The cases below are the largest runs the UI allows.

| Case | Response to first paint (ms) | Click to result shown (ms) | Within budget |
| --- | ---: | ---: | --- |
| sync, 100,000 paths x 50 days (5.0e6 cells, the largest synchronous run) | 282 | 1016 | yes |
| background, 100,000 paths x 500 days (5.0e7 cells, the largest run the UI allows at 100,000 paths) | 596 | 4493 | yes |
| background, 19,800 paths x 2520 days (4.99e7 cells, the largest run the UI allows at horizon 2520; the paths slider keeps 3 significant figures) | 1027 | 5248 | yes |

Worst case: 1027 ms (within the 1500 ms budget). The paint time does not depend on the path count (the response carries a fixed sample of display paths and the quantile bands) but grows with the horizon (points per path).
