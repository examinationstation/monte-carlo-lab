# Wave 7 verification: deep models (LSTM, GRU, TFT-lite)

Date: 2026-11-25. Verifier: a fresh agent, read-only. **Verdict: PASS with notes.** No blocking defects.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | No lookahead | PASS | The verifier wrote its own poison script on a different GARCH-t frame (900 rows, h=7, 12 origins), with garbage up to 1e5 after origin t. For all three models, the prefix fit and the rolling_origin origins ≤ t were bit-identical. Origins after t differed, which shows the poison was applied. By reading the code: `build_windows` asserts targets ≤ origin, the query window ends at the origin, standardisation uses the fit part only, and there is an h-row purge gap before the early-stopping set |
| 2 | Contract | PASS | float64 (n,h) samples; quantile keys == FORECAST_QUANTILES and equal to the sample quantiles; notes JSON-safe; point = median |
| 3 | Determinism | PASS | Identical in-process and in a fresh subprocess (sha256). The global torch and numpy RNG states and the thread count are unchanged after predict |
| 4 | Calibration (own check) | PASS | LSTM on iid-normal returns, h=5, 60 origins: coverage90 0.900 (SE 0.039), mean PIT 0.544 (SE 0.037) |
| 5 | Without torch | PASS | With torch imports blocked: 12 models are available and the 3 deep models are unavailable. POST /forecast with lstm returns 501 with the DECISIONS #12 message |
| 6 | Tests | PASS | `test_models_deep.py`, `test_api_forecast.py` and `test_models_framework.py`: 83 passed, slow tests included (12 min 50 s). Tolerances are SE-justified; the anchors are independent (DGP truth, the window-builder known answer, a subprocess hash) |
| 7 | Ownership and BOM | PASS | Only the planned files changed; no BOMs |
| 8 | Honesty | PASS with notes | The docstring lists the TFT-lite simplifications and the comonotone approximation. Nothing was tuned on real data |

Builder's calibration on simulated data (200 origins, h=5; SE: coverage 0.021, PIT 0.020):

| DGP | Model | Coverage90 | Mean PIT | Spearman(width, true sd) |
|---|---|---|---|---|
| iid t(5) | lstm / gru / tft_lite | 0.895 / 0.895 / 0.900 | 0.449 / 0.450 / 0.457 | n/a |
| GARCH(.12,.86) | lstm / gru / tft_lite | 0.915 / 0.915 / 0.910 | 0.503 / 0.503 / 0.509 | 0.749 / 0.748 / 0.795 |

Orchestrator checks:
- **Fast tier:** 979 passed. One stale test that assumed torch was missing (`test_models_framework.py`) was fixed first.
- **Real data:** `/forecast?background=true`, h=20, 12 origins.

  | Symbol | Model | CRPS | vs random walk | DM p |
  |---|---|---|---|---|
  | SPY | random walk | 0.01927 | baseline | n/a |
  | SPY | lstm | 0.01864 | lower | 0.76 |
  | SPY | gru | 0.01880 | lower | 0.79 |
  | SPY | tft_lite | 0.01918 | lower | 0.96 |
  | BTC/USD | random walk | 0.06824 | baseline | n/a |
  | BTC/USD | lstm | 0.06794 | lower | 0.94 |
  | BTC/USD | gru | 0.06756 | lower | 0.87 |
  | BTC/USD | tft_lite | 0.07016 | higher | 0.69 |

  None of the differences is significant, which is the expected honest null. The runs took 78 s (SPY) and 84 s (BTC).

Notes, fixed by the orchestrator:
- a vacuous `or True` assert;
- a performance docstring that disagreed with its assert (the 6 s bound is now explained);
- "interpolable" corrected to "interpretable", and the learned positional embedding added to the docstring.

Known limits:
- The joint path across horizons is comonotone (the same as ml.py).
- TFT-lite is the slowest model, at about 2.1 s per origin.
- Coverage on real data is reported by the app, not asserted in tests.
