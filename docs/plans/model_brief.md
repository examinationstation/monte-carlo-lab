# Model / forecasting builder brief (Wave 3): common part

Project: Omega Monte Carlo Lab. A local app that forecasts stocks and crypto with Monte Carlo engines (done) and with statistical/ML prediction models (this wave), scored honestly on a rolling-origin holdout. **Many models will lose to the random walk. That's real information, and the UI shows it. Never tune to look good.**

## Read first
`agents/builder.md`, `CLAUDE.md` (note "No invented numbers", "No lookahead", "Drift comparability"), `backend/core/types.py` **contract rev 4** (ForecastOut with REQUIRED samples, the Model protocol, OriginRecord, FORECAST_GRID, FORECAST_QUANTILES, DEFAULT_N_SAMPLES), `backend/api/schemas.py` (ForecastRequest, ModelScore, Forecast, ForecastSeries), `docs/plans/wave3.json`.

## Target and conventions
- Forecast target: y_k = log(adj_close[t+k] / adj_close[t]), k = 1..h, with t = the LAST row of the frame given to `fit`. Steps are the asset's own trading rows (equity sessions, crypto days).
- `fit(frame, ppy)` gets a price frame ENDING AT THE ORIGIN. Use only those rows. No module-level caches keyed on data, no reading files, no network.
- `predict(horizon, n_samples, seed)` returns `ForecastOut` with `samples` (n_samples, horizon) float64 of cumulative log returns, quantiles at FORECAST_QUANTILES (exact float keys), `point` (say in `notes["point"]` whether it's the median or the mean), and JSON-safe `notes`.
- Samples must be internally consistent: quantiles ≈ empirical quantiles of samples (exact if derived from them), cumulative paths (y_k is a path sum, so y_k − y_{k−1} is the step-k return).
- Randomness only via `np.random.default_rng(seed)`. Fits are deterministic. Wrap any BLAS-heavy library fit (statsmodels, arch, sklearn, lightgbm) in `engines._arch._single_thread()` for reproducibility across thread counts.
- Drift: where a model has a drift term, the honest default is the sample drift of the TRAIN window (CLAUDE.md rule). Document any exception.

## Rules
- Edit only your owned files (wave3.json). Don't edit core/, api/, engines/, or other builders' files. If you need something, stop and report.
- Windows PowerShell 5.1 (no `&&`). Use `backend\.venv\Scripts\python.exe` from `backend/`. Write files with the Write/Edit tools only (no BOMs). No package installs (no torch). Installed: numpy, pandas 3.1, scipy, statsmodels 0.15, arch 9, scikit-learn 1.9, lightgbm 4.7, threadpoolctl.
- Check real library APIs (help() or the source); don't recall them.
- Tests:
  - Known-answer and calibration tests use INDEPENDENT anchors: a closed form, a separate library, or a simulation from a known DGP.
  - Tolerances must be SE-justified, written in a comment.
  - **Calibration test (mandatory for every model):** on data simulated from a DGP where the model is correctly specified, the rolling 90% interval coverage of y_h over ≥ 200 origins is within [0.85, 0.95] (binomial SE ≈ 2.1% at n = 200, so this is ±2.4 SE), AND mean PIT ≈ 0.5.
  - **Lookahead test (mandatory for models with features):** appending future rows to the frame AFTER the origin must be impossible to exploit. Fitting on frame[:t] gives the same forecast regardless of what comes after t.
- Performance: fit ≤ 2 s on 2,500 rows (it runs at up to 60 origins), predict ≤ 0.5 s at n_samples = 1000. Log the real numbers.

## Return (per builder.md)
Result (classes/functions + signatures), Verified (real test output, anchors and errors, perf), Doubts.
