# Wave 5 verification (UI)

Verifier: fresh context. Everything below was run by me against real yfinance SPY data (scripts in the session scratchpad `verify5/`), not taken from builder reports. Browser: Edge via Playwright (`channel: 'msedge'`).

## Verdict: CONDITIONAL PASS against the wave5.json goal

All ten views render from real API data, with loading, empty and error states, PNG/CSV export, dark and light themes and a 375 px layout. Every number I compared with the API JSON matched, and the client-side maths matched an independent recomputation. No external request was made. The gates are green.

The goal is not met on two literal points:
- **Background-job cancel (D1).** It is offered for forecast and optimise but has no effect.
- **Interaction budget (D3).** The Distribution confidence slider can exceed the 100 ms budget.

D2 is a wrong label that contradicts a Wave 4 risk the brief called a requirement.

## Gates

| Gate | Result |
|---|---|
| `npx vitest run` | 24 files, 311 tests, all pass (11.6 s) |
| `npx tsc --noEmit -p tsconfig.app.json` | exit 0, no errors |
| `npm run build` (`tsc -b && vite build`) | OK in 2.1 s (sizes below) |
| `npx playwright test` (single instance) | 36 passed, 1 skipped (the opt-in `SCREENSHOTS=1` test), 3.0 min, no failures |

Bundle sizes (minified / gzip):
- **Main chunk:** `index-*.js` 5,103 kB / 1,567 kB (includes the whole of Plotly; Vite warns "chunks larger than 500 kB").
- **Lazy views:** backtest 42.5 kB, forecast 30.3 kB, optimiser 26.5 kB, convergence 16.3 kB, compare 14.3 kB, history 13.5 kB, distribution 9.6 kB, regime 9.2 kB, console 8.8 kB, PathCloud 4.4 kB.
- **CSS:** 15.1 kB.
- **Total `dist/assets`:** about 5.18 MB.

## Checks

| # | Check | Evidence | Result |
|---|---|---|---|
| 1 | No invented numbers: simulate | DOM cards against POST /simulate stats: Expected return 17.6% (0.17560), P(up) 78.7% (0.787), VaR95 13.3% (0.13314), CVaR95 20.4% (0.20386), VaR99 25.2% (0.25201), median DD 13.9% (p50 0.13917). `p_touch_*` null shows "—". | PASS |
| 1 | Distribution VaR | Client VaR95 loss 13.50% and CVaR95 20.89%, against API reference "VaR95 13.31%, CVaR95 20.39%". The text says "agrees within one bin width"; the bin width is 37.4, about 5.5% of S0 (see D6). | PASS (weak tolerance) |
| 1 | Backtest metric cards (walk_forward) | 27 cards against `metrics`. CAGR +7.1% (0.07078), net return +72.5%, costs 0.80% (0.00805), Sharpe 0.53, max DD shown as −32.0% (API +0.3205, positive loss shown negative), MaxDD duration 807, PSR 92.7%, DSR 82.3%, MinTRL "2574 vs 2010 obs" (ceil of 2573.32), PBO 0.66 (0.65897), n_trials 16 / logged 16. | PASS |
| 1 | Optimiser | Best params fast=10, slow=100; in-sample 0.785 (0.78476); OOS 1.475; PSR 0.979; DSR 0.933; MinTRL 1145 (1144.9); PBO 0.66. Heatmap z[y][x] matches the trials. Plateau score 0.70 recomputed by hand: median(0.450, 0.705, 0.551)/0.785 = 0.70. Verdict "Plateau (robust)" is correct (threshold 0.5). | PASS, except D2 |
| 1 | Forecast leaderboard | drift: CRPS 0.0089 (0.008852), cov90 1.000, DM p 0.5326, DM stat −0.634, beats "Yes", label "no significant difference". random_walk: baseline with "—" for DM. | PASS |
| 1 | Compare tail table | gbm VaR95 11.7% (0.11740), CVaR95 14.7%, P(up) 63.8%, maxDD 7.6% (p50 0.07588), p01 603.7, p99 911.55. merton matches too. Ann. vol is computed client-side from the 200 display paths and is labelled so in the caption. | PASS |
| 1 | Compare calibration | CRPS 0.0193 / 0.0195 / 0.0199, cov90 83% / 92% / 92% ± SE (n=12), DM p 0.889 and 0.685, all match the API. | PASS |
| 2 | Client maths: histogram | I recomputed from `terminal_hist` in Python. VaR price 585.29, loss 13.500%; CVaR price 535.29, loss 20.889%; P(S_T ≥ 744) = 61.47%; P(S_T ≤ 609) = 8.36%. DOM shows 585.29, 13.50%, 535.29, 20.89%, 61.5%, 8.4%. | PASS |
| 2 | Client maths: convergence and cloud | Code review of `charts/convergence/figures.ts`: VR = (SE_base/SE_run)² (correct), CV = sd(n−1)/\|mean\|, SE taken from the largest-n point. `cloud/density.ts`: 60 price bins, each column sums to 1 or is peak-normalised, last bin closed, and `future_dates` includes step 0 (253 entries for 253 columns) so there is no off-by-one. The cloud is built from the ≤300–500 display paths, not all paths (D8). | PASS |
| 2 | Bonferroni and PBO zones | `analyseSignificance`: m = models with finite DM p, excluding the baseline. Threshold 0.05/m. Survivors need p < threshold and a lower CRPS. The Bonferroni text appears only when m > 1. `pboZone`: <0.2 low, ≤0.5 moderate, >0.5 likely overfit, and the gauge steps use the same bounds. Verified live: PBO 0.66 shows "Likely overfit". | PASS |
| 3 | Honesty wording | See the section below. | PASS, with minor findings |
| 4 | Wave 4 "Wave 5 risks" 1–9 | See the table below. | 7 handled, 1 partial, 1 wrong |
| 5 | States | All 10 views have empty and error states. Backend stopped, so the proxy answered 502: simulate "Simulation failed / Request failed (502) / Retry", history, console, compare (engines), backtest, optimiser (defaults) and forecast (models, estimate and run) all show an alert. Bad symbol with source=yfinance (e2e) shows the yfinance detail "no data returned for ZZZZZZZZZZ9…". Distribution and Convergence have no loading state; they read the store or show progress bars, which is acceptable. | PASS |
| 6 | Export | Distribution CSV `bin_lo,bin_hi,count,density` (25 bins, matches the histogram). Backtest CSVs: equity `date,equity,drawdown_fraction,benchmark_equity` (2514 rows), monthly `year,01..12`, rolling `date,rolling_sharpe`, sharpe-dist, pbo-hist, trades `date,side,price,qty`. PNG download works (`bt-equity.png`, 134 kB). | PASS |
| 7 | Long jobs | Backtest: the e2e background run is cancelled and shows "Cancelled", not an error (PASS). Forecast: estimate 743.6 s, goes to the background, progress bar and Cancel appear, but Cancel never takes effect (D1). | FAIL for forecast |
| 8 | Layout and a11y | 375×812: `scrollWidth` 375 on all 10 views (empty and after runs). Nav becomes a `<select>`. Tab order: Shortcuts, Theme, nav links. `?` opens the dialog, Esc closes it. Alt+1…Alt+0 work. Ctrl+Enter reruns simulate (8 cards). Back/forward works. Audit of every view: 0 unlabeled inputs or buttons, 0 charts without an aria-label. Light theme: `data-theme=light`, body `rgb(243,246,251)`. Meaning is never colour-only (signs, "(best)", hatched PBO logits, ✓ text, ▲/▼ markers). | PASS |
| 9 | Performance | 10k paths: API 509 ms, first chart 985 ms total. Hover max 9.5 ms (avg 5.8). Toggles 2D↔3D: 44 / 626 / 131 ms. Distribution slider drag: avg 70 ms, max 138 ms. 100k paths: first chart 2.45 s (API 1.56 s). | PARTIAL (D3) |
| 10 | Privacy | 0 requests to non-localhost hosts across all runs. The Plotly modebar has only Zoom/Pan/Zoom in/Zoom out/Autoscale/Reset axes. No "Edit in Chart Studio", "send to cloud" or plotly logo. `PLOT_CONFIG` forces `showSendToCloud:false`. No `dangerouslySetInnerHTML` or `innerHTML` in `src`. The markdown renderer builds React elements only; `markdown.test.tsx` covers `<script>`, `<img onerror>` (as text) and a `javascript:` link (literal text, no href). | PASS |
| 11 | Gates | See the Gates table above. | PASS |

### Honesty wording (check 3)

- **"Significantly better than random walk."** Forecast: it appears only when DM p < 0.05 and CRPS is lower (`helpers.ts:114-120`). A drift model with p = 0.53 showed "no significant difference", even though the "Beats RW" column says "Yes" (see D7).
- **Compare.** `dmVerdict` uses `beats_random_walk`, which the backend defines as mean CRPS lower than the baseline (`metrics/forecast.py:332`). The text is "Better than random walk", without "Significantly". Live: "Not significantly different from a random walk" (p 0.685, 0.889).
- **Split warning.** Split mode shows "Single train/test split. Least trustworthy…" plus the API warning.
- **Headline-period labels, by mode, live:**
  - split: "Test segment only";
  - cpcv: "Path 0 of CPCV (one of 5 paths)", which is correct since C(6,2) = 15 folds and 5 paths;
  - walk_forward and purged_kfold: "OOS-stitched";
  - permutation, trade_bootstrap, mc_paths, stress: "Full sample".
- **n_trials.** Backtest: three cards, an explanatory details block and a help tooltip, with correct semantics (`max(req, logged)`, `backtest.py:559`). Optimiser: mislabelled (D2).
- **`sharpe_distribution_kind` titles, live:** cpcv_paths "CPCV path Sharpes"; bootstrap "Bootstrap Sharpes"; mc_paths "Synthetic-path Sharpes"; permutation_null "Null distribution (shuffled) (p = 0.643)", which pairs the p-value with the null.
- **Cancelled.** Backtest and optimiser show "Cancelled" (not an error). Compare calibration shows a "Cancelled" status.
- **SAMPLE.** With a bad symbol and source=auto the backend falls back to sample data, which gave a live check. Banners or badges were present in simulate (red banner), optimiser, backtest, compare and forecast. History and Regime were not checked live.

### Wave 4 "Wave 5 risks" (check 4)

| # | Risk | Status | Evidence |
|---|---|---|---|
| 1 | Optimiser PBO, PSR, MinTRL, trial matrix | Handled | The cards, PBO gauge, logit histogram, "Trials CSV" and "Download trial matrix" are shown (live run). |
| 2 | Three n_trials meanings | Backtest: handled. Optimiser: wrong (D2) | |
| 3 | `sharpe_distribution_kind` | Handled | Titles above. |
| 4 | Headline period and PBO/DSR beside OOS | Mostly handled | Labels are correct. The Overfitting group (PSR/DSR/PBO) is a separate card group below Return/Risk/Trades, not literally beside the headline. Low. |
| 5 | CPCV `net_return` null, train_ranges, virtualised folds | Handled | CPCV, 15 folds: all `net_return` null show "—" (row text ends in "—"); train_ranges with 1–2 segments are drawn as `rect` segments; 16 `role=row` DOM rows (virtualised, header included). |
| 6 | Estimate first, WS progress, cancel, message mapping | Backtest: handled. Forecast: not effective (D1) | Backend now stores status `cancelled` (`store.py:137`). `useJob` maps messages matching /cancel/. |
| 7 | Equity bands x = 0..n−1 | Handled | The axis is titled "bars from start". The title says "Synthetic-path Sharpes" for mc_paths. |
| 8 | Impact slider and null cells | Handled | impact_coef now has an effect (costs 0.00315 → 0.00631 at coef 20, notional 1e9), so the control is valid. The heatmap uses `hoverongaps:false` and the 3D surface uses `connectgaps:false`. The max-projection note is shown for >2 params. |
| 9 | Optimiser `strategy_params` | Handled | The API now accepts `strategy_params` (request echo shows `"strategy_params":{}`) and the space editor sends base values. |

## Defects

**D1. High (backend, surfaced by the UI): Cancel on forecast and optimise runs does nothing.**
- Location: `backend/api/services/forecast.py` (no `jobs.is_cancelled` call anywhere); the same pattern applies to simulate. The UI shows Cancel at `views/forecast/index.tsx` and `views/optimiser/index.tsx`.
- Repro: Forecast Lab, start 2005, holdout 1500, step 1, horizon 20, models ensemble/hist_mean/garch_vol/ets/bayes_drift/hybrid_mc. The estimate is 743.6 s and it runs in the background. Press Cancel.
- Observed: `POST /runs/{id}/cancel` returns `{"status":"running","cancelled":true}`, but the status stays `running` for more than 2 minutes and the UI never shows "Cancelled". There is no "Cancelling…" feedback either: `useJob.cancel` for a background run only fires the POST and waits (`api/useJob.ts`, the `cancel` callback).
- Fix:
  - Poll `jobs.is_cancelled(run_id)` between origins and models in the forecast service and raise `Cancelled`.
  - In `useJob`, set a "Cancelling…" state after the click.
  - Hide Cancel when the kind is known not to support it.

**D2. Medium: the optimiser view mislabels `n_trials`.**
- Location: `views/optimiser/Results.tsx`, the `trial-counts` paragraph near the end of `OptimiseResults`, and the DSR `help` text ("This run tried {n_trials} configurations").
- Repro: a 2×2 grid. The API returns `trials: 4` entries and `n_trials: 16`, `n_trials_logged: 16`. The page says "Configurations tried in this run: 16", but only 4 were tried.
- Wave 4 risk 2 required labelling this correctly.
- Fix: show `r.trials.length` as "tried in this run" and `n_trials` as "trial-log size / DSR count (max of requested and logged)".

**D3. Medium: some interactions exceed the 100 ms budget.**
- Repro 1: Distribution, change the confidence slider (input events with a frame between each): 10 steps gave avg 70 ms, max 138 ms.
- Repro 2: Simulate 2D→3D toggle, first click: 626 ms until the next frame (lazy chunk plus density compute); 1.9 s to a canvas.
- Hover is fine (max 9.5 ms).
- Fix: coalesce slider updates with `requestAnimationFrame` and use `Plotly.relayout` of the VaR shapes instead of `react`. Prefetch the PathCloud chunk on idle and compute the density in a worker (`src/workers/`).

**D4. Low-medium: the main bundle is 5.1 MB (1.57 MB gzip).** `plotly.js-dist-min` is imported eagerly through `charts/usePlotly.ts` and `charts/common.tsx`. It cannot split because every view needs Plotly, but the first paint waits for it. Fix: lazy-import Plotly inside `usePlotly`, or use the partial `plotly.js-basic-dist-min` / custom bundle (no mapbox, no 3D unless needed) and load the 3D bundle with PathCloud and the optimiser's 3D surface.

**D5. Low: Compare, "Origins (best model)" card.**
- Location: `views/compare/index.tsx` (the "Origins (best model)" `MetricCard`).
- It uses `scores[0].n_origins`, which is the API's first row (random_walk), not the best model. The value is the same for all models in practice, but the label is wrong.

**D6. Low: weak "agrees with API" tolerance.**
- Location: `views/distribution/index.tsx`, the `agree` computation.
- It accepts a difference of up to one histogram bin width (37 price units, about 5.5% of S0). A real difference of 0.2 percentage points already counts as "agrees"; the actual VaR differences were 0.19 pp and 0.50 pp.
- Fix: also show the absolute difference in percentage points, and use a tighter tolerance such as a half bin.

**D7. Low: "Beats RW: Yes" beside "no significant difference".**
- Location: forecast leaderboard.
- The Beats RW column (CRPS lower) says "Yes" for drift (p = 0.53). The adjacent label is correct, but the column invites over-reading.
- Fix: rename the column "Lower CRPS than RW" or show "Yes (not significant)".

**D8. Low: the 3D cloud and Compare vol use at most 300–500 display paths, not all paths.**
- The cloud title is "path density" and the subtitle explains the scaling, but neither says it is built from the sampled display paths.
- Fix: add "(N of M paths)" to the cloud subtitle.

**D9. Trivial: typography.**
- Skew and Kurtosis show an ASCII hyphen (`-1.29`) while the other signed numbers use "−".
- "Max DD duration" is "807days" with no space.
- Compare's SAMPLE badge is small compared with the Simulate banner.

## Wave 6 risks

- **Perf.**
  - Slider and 3D toggle (D3).
  - The Distribution VaR-line drag redraws the full figure.
  - Cloud density runs in O(paths × 252 columns) on the main thread.
  - 100k-path runs take 1.5 s on the server plus 0.9 s in the browser.
- **Bundle.** The 5.1 MB main chunk (D4). No bundle budget or `chunkSizeWarningLimit` exists, so the warning is ignored. Add a CI size check.
- **Error states.**
  - Backend-down errors are generic ("Request failed (502)"); there is no "backend not reachable, start uvicorn" hint, and the API `detail` is lost when the proxy answers.
  - Distribution has no error or loading path.
  - Forecast errors have no Retry.
  - Cancel feedback (D1) and the server-side cancel gaps for simulate, forecast and event-mode backtest (the e2e comment records that event mode ignores cancel).
- **Docs.**
  - `docs/PLAN.md`'s `**NEXT:` line still reads "Wave 3 (prediction models)…", so the Console view shows a stale next step.
  - The Console counts "5 of 7 waves done" from the table, including "(log)" rows; confirm the intended denominator.
  - `docs/LESSONS.md` and `DECISIONS.md` should record that PLOT_CONFIG has no cloud buttons and that the Console renders markdown as text only.
  - Screenshots in `frontend/e2e/screens/` are only regenerated with `SCREENSHOTS=1`.
- **Data.** With source=auto an unknown symbol silently falls back to SAMPLE data. It is labelled in every view I checked, but the user typed a real-looking symbol and gets synthetic prices; consider asking for confirmation, or failing in auto mode when the symbol is unknown.
