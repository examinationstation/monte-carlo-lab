# Bug audit report (2026-11-29)

Six read-only auditors covered every folder: backend api, data, core, engines, metrics, models, backtest and plugins; the frontend shell, kit, gallery, api client and every view; and scripts, e2e, the README and env. They found 69 issues. Six fixers then fixed them in disjoint file sets. Each fix has a regression test that failed before the fix (`test_audit_*.py`, `audit4`/`audit5` tests, and so on). A fresh verifier gave **PASS with notes**, and its notes are fixed. Details per finding are in `a1` to `a6-*.md`.

## Gates after the fixes
- Frontend:
  - `tsc` clean.
  - oxlint: 0 errors.
  - vitest: 659/659.
  - Build OK; bundle 196.0 kB gzip (limit 300).
  - Playwright: 146 passed and 1 skipped. The privacy test failed once under full-suite load and passed 2/2 alone.
- Backend:
  - Full pytest: 1048 passed. The 2 failures were fixed: older tests that didn't expect the new standard-error warning.
  - Targeted re-runs after the last edits all pass.
- Scripts: `test_check_overlap.py` 5/5.

## Critical (2)
| ID | File | Fix |
|---|---|---|
| A5-1 | `frontend/src/views/SimulateView.tsx` | The Path Fan "Regimes" panel coloured the last 500 prices with the first 500 states. States, dates and prices are now cut to the same tail (`regimeHistory`). |
| A6-1 | `views/backtest/GridEditor.tsx`, `views/optimiser/space.ts`, `backtest/modes.py`, `api/schemas.py` | Repeated grid values ran as extra trials, giving a wrong PBO and Deflated Sharpe. Values are now de-duplicated in the UI, the schema and `expand_grid`. |

## Moderate (fixed)
- **Backend:**
  - A1-1, `api/schemas.py`: 29 Feb as the end date crashed the server; a safe ten-year offset fixes it.
  - A1-2, `api/main.py`: NaN or Infinity in a body gave 500; it now gives 422.
  - A1-3, `api/schemas.py`: the backtest grid had no size cap; it is now capped at 2000 after de-duplication.
  - A1-4, `api/services/simulate.py`: a sample companion series did not mark the run SAMPLE; now it does.
  - A1-5, `data/sources.py`: BRK.B returned 404. Class shares now map to BRK-B, and exchange suffixes such as VOD.L keep their dot.
  - E1, `engines/garch.py` and `fhs.py`: unbounded GARCH variance could crush prices to 0. The variance is now capped, and an underflow floor warns.
  - E2, seven engines: crypto diagnostics used 252 days a year; they now use 365 through `ppy_of`.
  - E5/A3-09, `metrics/backtest.py`: CAGR overflowed or was absurd on short samples; it is now None, with a warning.
  - E7, `engines/summary.py`: the chart fan and Value at Risk used different samples; both now use all paths, and the summary is faster.
  - A3-01, `backtest/optimise.py`: repeated configurations counted as trials; only distinct configurations count now.
  - A3-02, `api/schemas.py`: plugin strategies could never run; names are now checked against the registry.
  - A3-03, `metrics/backtest.py`: PBO used gigabytes of memory; it is now chunked, with identical results.
  - A3-04, `backtest/modes.py`: with no train score, config 0 was picked silently; the fold now stays flat with a warning.
  - A3-05 and A3-07, `backtest/strategies/registry.py`: plugin import crashes are contained, and the plugin is registered in `sys.modules`.
  - A3-06, `registry.py` and `engine.py`: a lookahead check now refuses leaky plugins.
- **Frontend:**
  - A4-1, `gallery/internal/normalise.ts`: a theme toggle duplicated gallery items.
  - A4-2, `api/useJob.ts`: one failed poll orphaned a running job; it now allows 3 tries.
  - A5-2, `views/convergence/index.tsx`: old tables showed after a new run.
  - A5-3, `views/regime/index.tsx`: big HMM runs failed permanently; they now go through the background path.
  - A5-4, `views/EngineParams.tsx`: "fitted value" showed the override; it now shows the honest value.
  - A5-5, `views/compare/index.tsx`: gallery captions came from the live form; they now come from the run.
  - A6-2, `views/optimiser/index.tsx`: a stale heatmap axis gave 422.
  - A6-3, `views/backtest/BacktestForm.tsx`: a stale grid after a strategy switch gave 422.
  - A6-4, `views/console/index.tsx`: a false FAIL badge.
  - A6-5, `views/history/index.tsx`: hidden runs stayed selected.
  - A6-6, `scripts/check_overlap.py`: crashed on the audit plan and mis-matched `**` globs.

## Minor (fixed)
- **Backend:**
  - A1-6: clearer empty-range messages.
  - A1-7: plain data errors give 422, unknown symbols 404.
  - A1-8: a done run with a missing result gives 410.
  - A1-9: TrustedHost allows localhost only.
  - A1-10: cancelling a sync run gives an honest 409.
  - A3-08: ARIMA/ETS first-origin off-by-one.
  - A3-10: PBO warns on short blocks.
  - A3-11 and A3-12: forecast cancel per origin and per deep-model epoch, and an accurate progress plan.
  - E6: the QMC power-of-two rounding counts toward the size cap.
  - E8: a standard-error-approximate warning.
  - E9: a constant-history warning.
  - E10: CRPS with sigma 0, and bar returns below −100% clipped.
- **Frontend:**
  - A4-3: one Esc closes only the top layer.
  - A4-4: the result is fetched once.
  - A4-5: "saved for this visit only" when the browser cannot store items.
  - A4-6: re-capture on a title change.
  - A4-7: honest Home hero copy.
  - A4-8: safe lightbox purge.
  - A5-6: Regime double click.
  - A5-7: the horizon box can be cleared, and shows an inline error.
  - A5-8: duplicate copula symbol caught.
  - A5-9: Compare heavy runs go to the background.
  - A5-10: plain-words forecast errors.
  - A5-11: periods per year from the data.
  - A5-12: autocomplete reset.
  - A6-7: bad grid values are rejected with a message.
  - A6-8: decimal bounds on whole-number parameters.
  - A6-9: grid size warning.
  - A6-10: honest History search placeholder.
  - A6-11: README lists 12 views.

## Not changed (documented)
- E3 and E4: Heston, Variance Gamma and NIG fit quality is a limit of the estimators (rho shrinks, and kurtosis is under-fit). Noted in `docs/MODELS.md`.
- A3-13: no exit cost on the last bar is the mark-to-market convention. Noted in `docs/MODELS.md`.
- A6-12: Console code blocks are rewritten in full words on purpose (the Wave 10 words rule).

## Needs the user's attention
- A1-11: the price cache key includes today's date, so `backend/.cache/prices` gains a file per symbol per day. Delete old files now and then, or ask for a date-rounded key.
- A1-12: runs, results and trial files are never deleted. `backend/.cache` grows with use; delete old runs by hand or ask for a retention setting.
- Behaviour changes you will notice:
  - CAGR and Calmar show "Not available" for backtests under 20 bars.
  - A plugin strategy that reads future data is refused.
  - A browser opened on `[::1]` instead of `localhost` is rejected by the host check.
  - Gallery items saved before this fix may appear once more after the next theme toggle.
- No environment variables or secrets are needed; `.env.example` is still optional.
