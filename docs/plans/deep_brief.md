# Wave 7 brief: deep sequence models (w7-t1)

Project: Omega Monte Carlo Lab, a local research app that forecasts stocks and crypto and scores every model honestly against a random walk on a rolling-origin holdout. Research and education only, not investment advice. The registry (`backend/models/registry.py`) already declares `lstm -> models.deep:LSTM`, `gru -> models.deep:GRU`, `tft_lite -> models.deep:TFTLite`, but `models/deep.py` does not exist, so they show as unavailable. torch 2.15.0+cpu is now installed in `backend\.venv`. Your job: build them for real.

**Read first:** `docs/plans/model_brief.md`; it is the common model brief and ALL its rules apply (target, contract, samples, calibration test, lookahead test, performance). Exceptions:
- torch IS allowed (only in `models/deep.py`);
- the budget changes, see below.

Also read:
- `CLAUDE.md`;
- `backend/core/types.py` (Model protocol, ForecastOut, FORECAST_QUANTILES);
- `backend/models/ml.py`, the closest analog: direct multi-horizon quantile models, lazy per-horizon fit in predict, knots, `interpolate_in_sqrt_k`, `inverse_transform_samples`, comonotone copula;
- `backend/models/_common.py`;
- `backend/models/features.py`;
- `backend/models/evaluate.py`;
- `backend/tests/test_models_ml.py` (test patterns, including calibration and poisoning).

## What to build (`backend/models/deep.py`)

- **Import torch at module top.** If torch is missing, the import fails and the registry marks the three models unavailable. Keep that behaviour.
  - Add a test that simulates missing torch (e.g. `monkeypatch.setitem(sys.modules, "torch", None)`, reload, `registry.available.cache_clear()`) and checks the three models become unavailable, without breaking the other tests.
- **Three classes `LSTM`, `GRU`, `TFTLite`** sharing one base. Each gets `name`, `min_obs`, `uses_features`, a one-line `description` and the standard `fit(frame, ppy)` / `predict(horizon, n_samples, seed)`.
  - Recommended design (follows ml.py): a DIRECT multi-horizon QUANTILE network.
  - Input: a window of the last L standardised daily log returns. Optionally add a few causal features from `models.features`; if you do, `uses_features = True` and the lookahead test applies.
  - Output: quantiles at a level grid for a set of horizon knots, trained with pinball loss on targets z = Z_SCALE·y_k/√k.
  - Sort across levels, interpolate in √k, and sample with ml.py's helpers. Import them, don't copy them.
  - The models:
    - LSTM: a 1-layer `nn.LSTM`.
    - GRU: a 1-layer `nn.GRU`.
    - TFTLite: a small attention model, e.g. a linear embedding, a gated residual block, one `nn.MultiheadAttention` layer over the window and a quantile head. Keep it honest: a "lite" TFT-style model, and the docstring says what was simplified.
- **Training rows:** sliding windows built ONLY from the frame given to `fit` (it ends at the origin). Every training target must lie inside the frame (purge rule).
  - Hold out the last ~15% of windows, in time order, for early stopping. Restore the best weights.
  - Standardise with TRAINING statistics only.
- **Determinism:**
  - Use a fixed seed through `torch.Generator` / `torch.manual_seed` inside a local context. Restore the global RNG state afterwards, or use generators explicitly, so you don't touch other code's randomness.
  - `torch.set_num_threads(1)` during the fit, restoring the previous value afterwards.
  - Same frame gives bit-identical forecasts across two runs in one process AND in a fresh subprocess (test both).
  - Sampling randomness comes only from `np.random.default_rng(seed)`.
- **Performance** (CPU, measure and log real numbers):
  - Fit + first predict ≤ 3 s per origin on 2,500 rows. The forecast evaluator runs it at up to 60 origins.
  - Later predicts ≤ 0.5 s at n_samples = 1000.
  - Keep nets small (hidden 16–32, cap epochs, batch 256, Adam).
  - Report the measured seconds per origin for each model on real SPY-sized data, in your report and in the module docstring.
- **Point forecast** is the sample median (`notes["point"] = "median"`). Put useful JSON-safe notes in `notes`: epochs run, best validation loss, window length, train rows.
- **Docstring** at the top, as in ml.py: the design, the approximations (comonotone copula across k) and the measured costs.

## Tests (`backend/tests/test_models_deep.py`)

Mandatory, for all three models (parametrise):

1. **Contract:** shapes, float64 samples (n_samples, h), quantile keys exactly FORECAST_QUANTILES, quantiles consistent with the samples, cumulative paths, finite values, and errors on bad args and too-short frames.
2. **Determinism:** in-process and in a fresh subprocess.
3. **Poison after origin:** fit on `frame.iloc[:t]`. Then on `frame.iloc[:t]` with the rows after t replaced by garbage (passing the full poisoned frame would be wrong). Better: the same `frame[:t]` gives an identical forecast whatever comes after it. Also check that the training windows never reference index ≥ t, with an assertion inside the window builder or a test of the builder function.
4. **Calibration** (model_brief rule):
   - Simulate a known DGP where the model is correctly specifiable, e.g. iid Student-t or GARCH(1,1) returns.
   - The rolling 90% coverage of y_h over ≥ 200 origins must be within [0.85, 0.95], with mean PIT ≈ 0.5 (justify the tolerance from the SE in a comment).
   - Mark these `@pytest.mark.slow`.
   - If 200 refits per model is too slow (more than ~300 s per model), you may use fewer-but-honest origins only if you document the SE-justified wider band. Say so plainly in your report.
5. **Learns something real:** on a DGP with strong, predictable volatility clustering (GARCH with high persistence), the interval width at the origin must track the true conditional sigma (positive rank correlation over origins, with a threshold justified in a comment). Mark slow if needed.
6. **Registry/API:**
   - `registry.available()` includes the three models.
   - `/models` reports `available: true`.
   - A small `/forecast` run with `models=["random_walk","lstm"]` on the test client's fixture data returns scores for lstm.

## API changes (only these)

- `backend/api/services/forecast.py`:
  - Add measured `COST_PER_ORIGIN` entries for lstm, gru and tft_lite.
  - Leave the DEEP_MODELS 501 message as it is (it still applies when torch is missing).
- `backend/tests/test_api_forecast.py`: `test_lstm_501_torch_message` currently assumes torch is missing. Make it force the unavailable path itself (monkeypatch the registry so lstm raises NotImplementedError), so it passes with or without torch. Add the small lstm `/forecast` test here or in test_models_deep.py.
- `backend/requirements-deep.txt`: add a comment saying the CPU wheel is installed with `pip install torch --index-url https://download.pytorch.org/whl/cpu`.

## Rules

- Edit only the 5 files you own. Don't touch `core/`, `registry.py`, `ml.py`, the frontend or the docs. If you need a change elsewhere, stop and report.
- Windows PowerShell 5.1 (no `&&`). Run from `backend/` with `.venv\Scripts\python.exe`. Write files with the Write/Edit tools only. No other package installs. Never run git push or git commit.
- Check torch APIs against the installed version (`help()` or the source); don't rely on memory.
- The models will probably NOT beat the random walk on real SPY or BTC. That is fine and expected. Never tune on real data to look good. Tune hyperparameters only for speed and for calibration on simulated DGPs.
- Run `.venv\Scripts\python.exe -m pytest -o addopts="" -q tests/test_models_deep.py tests/test_api_forecast.py`, then the fast tier `-m "not slow and not network"`. Report the real summary lines.

## Return

- **Result:** classes, architecture and hyperparameters per model.
- **Verified:** real test output, coverage and PIT numbers with SEs, and measured seconds per origin on 2,500 rows.
- **Doubts:** anything unsure or approximated.
