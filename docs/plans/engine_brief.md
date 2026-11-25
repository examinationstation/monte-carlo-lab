# Engine builder brief (Wave 2b): common part

Project: Omega Monte Carlo Lab. A local app that simulates future price paths with 13 Monte Carlo engines, compares them, and backtests strategies. Your engine plugs into an existing, tested framework. The API, summary statistics and UI are already done and will show your engine automatically once `registry.available()` lists it.

## Read first
`agents/builder.md` (rules and return format), `CLAUDE.md`, `backend/core/types.py` (FitResult, EngineResult, the Engine protocol), `backend/engines/gbm.py` (the reference implementation, so copy its structure), `backend/engines/rng.py`, `backend/engines/_util.py`, `backend/engines/registry.py` (your class name is already declared there), and `backend/tests/engine_conformance.py`.

## Rules
- Edit ONLY your two owned files (three for garch). `registry.py` already maps your engine name to `module:Class`, so don't edit it.
- Environment: Windows PowerShell 5.1 (no `&&`). Use `backend\.venv\Scripts\python.exe`, and run from `backend/`. **Write files with the Write/Edit tools only** (PowerShell Set-Content adds BOMs). Don't install packages. Installed: numpy 2.5, scipy 1.18, pandas 3.1, arch 9.0, hmmlearn 0.3.3, numba 0.68, statsmodels 0.15. Check real library APIs (help() or the source) instead of recalling them.
- Class attributes: `name`, `param_keys` (frozenset; user-overridable), `supports_antithetic`, `supports_qmc`, `multi_asset`, `min_obs`.
- `fit(returns)` gets DAILY LOG returns in decimals, NOT percent. It returns `FitResult(params=JSON-safe daily-unit dict, state=opaque, history=JSON-safe, warnings=[...])`. `params` must contain every `param_keys` entry. It may add fitted extras (e.g. "n_obs", "persistence", "loglik").
- `simulate(fit, S0, horizon, n_paths, seed, antithetic=False, qmc=False, progress=None) -> EngineResult`:
  - Must work from `fit.params` alone (state None). It may use `fit.state` when present AND consistent with params. If the user overrode a param, the state may be stale, so prefer the params.
  - Unknown keys in params beyond your known set: ignore known fitted extras, and raise ValueError on `validate_overrides`-style misuse only for param_keys typos (the service checks before fit).
  - All randomness comes from `rng.Streams(seed)` with NAMED streams. Use `normal_chunks` for normals. For other per-path randomness, loop `path_chunks` with `block_rng(name, start // 512)` so results don't depend on chunk size.
  - Output: float32 `(n_paths, horizon+1)`, column 0 == S0, finite and > 0. Use `_util.log_paths_to_price`. Peak memory must stay bounded: process in path chunks (≤ 2,000,000 cells per chunk) and write into a preallocated float32 output.
  - Raise `ValueError` with a clear message (and a units hint where relevant) for invalid params: negative vol, probabilities outside [0,1], non-stationary persistence, etc. The API maps ValueError to 422.
  - If antithetic or qmc is requested and you don't support it, raise ValueError.
  - Call `progress(pct, "simulating")` per chunk if given.
  - Drift convention: wherever the model allows, make `E[S_t] = S0·exp(mu·t)` with `mu` the ARITHMETIC daily drift, like GBM. Apply a martingale/compensator correction for jumps and Lévy terms. Document the convention in the module docstring.
- **Fitted drift = sample drift** `mean(r) + var(r)/2` (see CLAUDE.md "Drift comparability"). Never use a likelihood location estimate. Lesson from Wave 2: arch's t-location inflated SPY drift from 14% to 27% a year.
- Module docstring: the model equations, the fitting method, units, and a citation (paper or book).
- Known-answer tests MUST use an INDEPENDENT anchor: a closed-form or semi-analytic formula, a separate library result, or a theoretical moment. Never re-use your own implementation's formula. Tolerances must be justified in terms of standard errors.
- Your engine must pass the conformance suite: `.venv\Scripts\python.exe -m pytest tests/test_engine_conformance.py -k <name> -p no:warnings`.
- Performance: fit < 5 s on 2,500 returns; simulate 10k × 252 < 2 s (log the real numbers). If a Python loop over time steps is needed (recursive models), vectorise across paths. Use numba only if necessary, and note its cold-compile time.
- Also run your engine on REAL data once: `from data import load_prices`, SPY 2015-01-01..2025-12-31 and BTC/USD over the same range. Report fitted params (with annualised vol), the p05/p50/p95 terminal prices at h=252, and runtime. This is a sanity check that the numbers are plausible.

## Return (per builder.md)
Result (class, params and units, capabilities), Verified (real test output, the anchors used and their errors, perf numbers, the real-data sanity numbers), Doubts.
