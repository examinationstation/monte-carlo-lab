# Omega Monte Carlo Lab

A local research app: Monte Carlo forecasts, prediction models, and overfitting-aware backtests for stocks, ETFs and crypto, shown in a WebGL dashboard. **Research and education tool. Not investment advice.** It never places trades and never stores brokerage credentials.

Goal and done criteria: `docs/GOAL.md`. Plan, waves, and file ownership: `docs/PLAN.md` (the source of truth across compactions; re-read it after any compaction).

## Process (Omega)

- The orchestrator (Opus/Fable) plans, delegates and verifies. Builders (Haiku/Sonnet) write code. A verifier (fresh context) signs off.
- **Ownership is law.** A builder edits only the files its task owns, and two tasks in one wave never share a file. Shared files (`backend/core/*`, `backend/api/schemas.py`, `backend/pytest.ini`, requirements, `frontend/package.json` after Wave 0) change only through a dedicated task.
- A builder's report is not proof. The orchestrator runs the tests itself.
- Agents never run `git push` and never install packages unless their task says so.
- Write decisions to `docs/DECISIONS.md` and lessons to `docs/LESSONS.md`.
- Compact at 60% of context. Save state to `docs/` first.

## Environment (Windows 10, PowerShell 5.1)

- Bare `python` is 3.8. **Always** use `backend\.venv\Scripts\python.exe` (Python 3.12).
- Test tiers (from `backend/`): fast dev loop `.venv\Scripts\python.exe -m pytest -m "not slow and not network"` (a few minutes); full gate is plain `pytest` (about 11 min, includes slow calibration tests and live-data tests). Mark any test over ~20 s `@pytest.mark.slow`.
- Backend: run from `backend/` as `.venv\Scripts\python.exe -m uvicorn api.main:app --reload --port 8000`. Tests: `.venv\Scripts\python.exe -m pytest -q` from `backend/` (`pytest.ini` puts `backend/` on `sys.path`).
- Frontend: `npm run dev` in `frontend/` (port 5173, proxies `/api` to `:8000`).
- Use `pathlib` everywhere. No hard-coded backslash paths.

## Conventions

- **Units:** prices are adjusted close; returns are **log returns**. Engines take **daily** parameters (`dt = 1` trading step). Annualisation uses 252 periods for equities and 365 for crypto (`core.types.periods_per_year`).
- **Drift comparability (engines):** the fitted arithmetic drift `mu` is the SAMPLE drift `mean(r) + var(r)/2`, the same for every engine, unless the model's drift is itself regime-dependent (HMM, which is documented as a log-drift). Never use a fat-tailed likelihood's location estimate (arch t-location) as the drift. Store it in `history` instead. Otherwise engines differ by drift, not by risk model.
- Time: every index is a tz-aware **UTC** DatetimeIndex, normalised at ingest.
- Randomness: always `np.random.default_rng(seed)`. Spawn child seeds with `SeedSequence.spawn`. Never use global `np.random.*`.
- Path matrices are `float32`, shape `(n_paths, horizon + 1)`, and column 0 equals `S0`.
- No invented numbers: every value shown in the UI comes from code that ran. Sample data is labelled `SAMPLE`.
- No lookahead: a signal computed at bar *t* fills at bar *t+1*'s open (`core.align`).
- Contracts: `backend/api/schemas.py` (API) and `backend/core/types.py` (internal). The frontend types are **generated** (`npm run gen:types`) and never hand-written.
- Every engine, model and metric needs a known-answer or property test in `backend/tests/`.
