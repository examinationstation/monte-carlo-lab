# Omega Monte Carlo Lab

A local research app for Monte Carlo forecasts, prediction models and overfitting-aware backtests on stocks, ETFs and crypto, shown in a WebGL dashboard.

**Research and education tool. Not investment advice.** It never places trades and never stores brokerage credentials. The disclaimer is shown in the footer of every view.

## Start

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

On the first run the script creates `backend\.venv` (Python 3.12), installs `backend\requirements.lock` with pip, and runs `npm ci` in `frontend\`. Then it starts the backend on port 8000 and the frontend on port 5173, waits until both answer, and opens `http://localhost:5173`. Press Ctrl+C to stop both.

| Flag | Effect |
|---|---|
| `-NoBrowser` | Do not open the browser |
| `-SetupOnly` | Do the first-run setup, then exit |
| `-Detach` | Start both servers, write their PIDs to `backend\.cache\dev.pids`, and return. Do not pipe this command: the children inherit stdout and the pipe hangs |
| `-Stop` | Stop the servers recorded by `-Detach` (it checks the process identity first) |

`scripts\doctor.ps1` prints the environment (Python and Node versions, ports, `.env`, `/health`) and changes nothing.

## Requirements

- Windows 10 or 11 with PowerShell 5.1
- Python 3.12 (the launcher looks for `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`, then `py -3.12`). Bare `python` on this machine may be an older version; the project always uses `backend\.venv\Scripts\python.exe`
- Node.js LTS with npm (`npm ci` installs the frontend from the lockfile)
- Microsoft Edge, only for the Playwright end-to-end tests

## The 12 views

Reach a view from the nav bar, the URL hash (`#/backtest`), or Alt+1 to Alt+0. Press `?` for shortcuts. The header shows an "API ok/offline" indicator (polls `/health` every 10 s); long simulations run in the background with progress and Cancel.

| View | What it does |
|---|---|
| Home | The start page: what the lab does and a way into each view |
| Gallery | Saved charts and snapshots, to look at again and compare |
| Simulate | Path fan for one symbol under one of 13 engines, with a 3D path-cloud toggle |
| Distribution | Terminal-price histogram and KDE, draggable VaR/CVaR lines, target and stop probability calculator |
| Compare | Overlay fans from several engines, a tail-metric table, and calibration scores on history |
| Forecast | Forecast Lab: models against actuals, bands, PIT histogram, CRPS leaderboard, Diebold-Mariano results |
| Backtest | Backtest Studio: equity and drawdown, trades on candlesticks, monthly heatmap, rolling Sharpe, metric cards, CPCV Sharpe distribution, PBO gauge |
| Optimiser | 2D and 3D parameter surface, plateau against spike, PBO and deflated Sharpe |
| Regime | Price coloured by HMM regime, and the transition matrix |
| Convergence | Standard error against number of paths, QMC against MC, seed stability |
| History | Saved runs, and a diff of two runs |
| Console | The project's own status: wave table, last verifier report, lessons (rendered as plain text) |

What each engine, model, strategy, mode and metric assumes, and where it is weak: `docs/MODELS.md`.

## Tests

From `backend\` (always the venv Python):

```powershell
.venv\Scripts\python.exe -m pytest -m "not slow and not network"   # fast loop, a few minutes
.venv\Scripts\python.exe -m pytest                                  # full gate, about 11 minutes
.venv\Scripts\python.exe -m pytest -o addopts="" ...                # shows the pass/fail summary line
```

From `frontend\`:

```powershell
npx vitest run                          # unit tests (also: npm test)
npx tsc --noEmit -p tsconfig.app.json   # typecheck. Do not use "-p ." (the root tsconfig checks nothing)
npx playwright test                     # end-to-end in Edge; starts or reuses the dev servers
```

Tests that take over about 20 seconds are marked `slow`; tests that need the internet are marked `network`.

## Data sources

Copy `.env.example` to `.env` (never commit `.env`). Everything in it is optional.

| Setting | Use |
|---|---|
| `TWELVEDATA_API_KEY` | Enables the Twelve Data source. The free tier is rate limited, so the loader uses a token bucket |
| `CCXT_EXCHANGE` | Exchange for crypto pairs such as `BTC/USD` (default `kraken`) |

Sources: `yfinance` (default, no key), `twelvedata`, `ccxt` (crypto), and `sample`. With `auto`, equities try yfinance then Twelve Data, and crypto tries yfinance then ccxt. Prices are cached as Parquet in `backend\.cache\prices\`.

If every real source is unavailable, `auto` falls back to deterministic **SAMPLE** data, and every view labels it `SAMPLE`. Sample prices are not market prices. In Wave 6 an unknown symbol returns a 404 instead of SAMPLE data (`docs/DECISIONS.md` #16). An explicit source never falls back.

## Layout

| Path | Contents |
|---|---|
| `backend/core/` | Contracts: `types.py` (internal), `align.py` (signal timing) |
| `backend/api/` | FastAPI app, routes, services, run store (DuckDB), `schemas.py` (API contract) |
| `backend/data/` | Loaders, cleaning, Parquet cache, sample data |
| `backend/engines/` | 13 Monte Carlo engines, RNG streams, summaries |
| `backend/models/` | Forecast models, rolling-origin evaluation, conformal recalibration |
| `backend/backtest/` | Strategies, vectorised and event engines, 9 modes, optimiser, costs |
| `backend/metrics/` | Forecast metrics and backtest metrics |
| `backend/strategies_user/` | Drop-in strategy plugins (see `example_plugin.py.txt`) |
| `backend/tests/` | Backend tests |
| `frontend/src/` | React app: `views/`, `charts/`, `api/` (types are generated), `state/` |
| `frontend/tests/`, `frontend/e2e/` | Vitest tests and Playwright specs |
| `scripts/` | `dev.ps1`, `doctor.ps1`, `check_overlap.py` |
| `docs/` | Plan, decisions, lessons, verifier reports, models, troubleshooting |

The frontend types in `frontend/src/api/types.ts` are generated from the running API with `npm run gen:types` and are never edited by hand.

## How it was built (Omega process)

An orchestrator plans, delegates and verifies. Builders write code in parallel, each owning its own files. A fresh-context verifier signs off each wave and the orchestrator re-runs the tests itself.

- Goal and done criteria: `docs/GOAL.md`
- Plan, waves and file ownership: `docs/PLAN.md`
- Verifier reports per wave: `docs/verify/`
- Decisions and lessons: `docs/DECISIONS.md`, `docs/LESSONS.md`
- Problems found and fixes: `docs/TROUBLESHOOTING.md`
- Model notes and known limits: `docs/MODELS.md`
