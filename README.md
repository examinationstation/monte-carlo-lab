# Omega Monte Carlo Lab

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25264059.svg)](https://doi.org/10.5281/zenodo.25264059)

A local research app for Monte Carlo forecasts, prediction models and overfitting-aware backtests on stocks, ETFs and crypto. It runs on your own machine: a Python backend (FastAPI) does the numerical work, and a React frontend shows the results in a WebGL dashboard.

**Research and education tool. Not investment advice.** It never places trades and never stores brokerage credentials. The disclaimer is shown in the footer of every view.

<p align="center">
  <img src="docs/demo.gif" alt="Demo: the dashboard's SPY path fan, a one-year simulation with its outcome spread, then the Distribution, Engine Compare, Backtest Studio and Forecast Lab views" width="900">
</p>

<p align="center">
  <img src="docs/screens/wave14/ours-after/oursite__desktop-dark.jpg" alt="The dashboard in dark mode on a desktop screen" width="900">
</p>

<p align="center">
  <img src="docs/screens/wave14/ours-after/oursite__mobile-dark.jpg" alt="The dashboard in dark mode on a phone-sized screen" width="280">
</p>

## Features

### Simulation engines (13)

Each engine fits one symbol's history and draws thousands of future price paths. Engines use the same sample drift, so they differ by their risk model, not by their drift.

| Engine | Idea |
|---|---|
| `gbm` | Geometric Brownian motion (constant volatility) |
| `merton` | Jump diffusion |
| `heston` | Stochastic volatility |
| `garch` | GARCH volatility |
| `gjr_garch` | GJR-GARCH (volatility reacts more to losses) |
| `egarch` | EGARCH |
| `bootstrap_iid` | Resample past returns one at a time |
| `bootstrap_block` | Resample blocks of past returns |
| `fhs` | Filtered historical simulation |
| `hmm` | Hidden Markov model with regimes |
| `copula` | Copula model |
| `vg` | Variance Gamma (Levy process) |
| `nig` | Normal Inverse Gaussian (Levy process) |

### Forecast models (15)

Models are scored on data they have not seen, against a naive baseline, with rolling-origin evaluation and conformal recalibration.

| Group | Models |
|---|---|
| Baselines | `random_walk`, `drift`, `hist_mean` |
| Classical | `arima`, `ets` |
| Volatility and Bayesian | `garch_vol`, `bayes_drift`, `hybrid_mc` |
| Machine learning | `quantile_reg`, `lightgbm`, `random_forest` |
| Combination | `ensemble` |
| Deep (optional) | `lstm`, `gru`, `tft_lite` |

The three deep models need PyTorch (`backend/requirements-deep.txt`). Without it they show as unavailable and the other 12 still work.

### Backtests

- **Strategies:** buy and hold, SMA cross, EMA cross, RSI mean reversion, Bollinger, 12-1 momentum, volatility target, and a Monte Carlo signal. You can add your own as a plugin in `backend/strategies_user/` (see `example_plugin.py.txt`).
- **Nine modes:** `split`, `walk_forward`, `purged_kfold`, `cpcv` (combinatorial purged cross-validation), `mc_paths`, `trade_bootstrap`, `permutation`, `stress` and `event` (an event-driven engine). Purge and embargo are applied to folds so labels do not leak. The plain train/test split warns that it is the least trustworthy mode.
- **Costs:** commission, slippage, spread, a square-root market impact term based on average dollar volume, short borrow cost, and crypto funding cost.
- **Position sizing:** fixed, volatility target, Kelly and half Kelly, all computed from data up to the close of the bar.
- **Overfitting-aware metrics:** Probabilistic Sharpe Ratio, Deflated Sharpe Ratio, minimum track record length, and the Probability of Backtest Overfitting (CSCV). The usual metrics are included too: Sharpe, drawdown, rolling Sharpe and monthly returns.
- **Optimiser:** grid search over strategy settings with a plateau against spike check.
- **No lookahead:** a signal computed at bar *t* fills at the open of bar *t+1*.

What each engine, model, strategy, mode and metric assumes, and where it is weak: `docs/MODELS.md`.

### The 13 views

Reach a view from the nav bar, the URL hash (for example `#/backtest`), or the command palette. Ten views also have Alt+1 to Alt+0 shortcuts. Press `?` for the list. The header shows an "API ok/offline" indicator, and long simulations run in the background with progress and Cancel.

| View | What it does |
|---|---|
| Dashboard | The start page: a live look at the lab and a way into each view |
| Welcome | What the lab is for |
| Path Fan | Path fan for one symbol under one of the 13 engines, with a 3D path-cloud toggle |
| Distribution | Terminal-price histogram and KDE, draggable VaR and CVaR lines, target and stop probability calculator |
| Engine Compare | Overlay fans from several engines, a tail-metric table, and calibration scores on history |
| Convergence | Standard error against number of paths, QMC against MC, seed stability |
| Regime | Price coloured by HMM regime, and the transition matrix |
| Forecast Lab | Models against actuals, bands, PIT histogram, CRPS leaderboard, Diebold-Mariano results |
| Backtest Studio | Equity and drawdown, trades on candlesticks, monthly heatmap, rolling Sharpe, metric cards, CPCV Sharpe distribution, PBO gauge |
| Optimiser | 2D and 3D parameter surface, plateau against spike, PBO and deflated Sharpe |
| Gallery | Saved charts and snapshots, to look at again and compare |
| Run History | Saved runs, and a diff of two runs |
| Console | The project's own status: wave table, last verifier report, lessons (rendered as plain text) |

## Requirements

- Windows 10 or 11 with PowerShell 5.1
- Python 3.12 (the launcher looks for `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`, then `py -3.12`). Bare `python` on your machine may be a different version, so the project always uses `backend\.venv\Scripts\python.exe`
- Node.js LTS with npm (`npm ci` installs the frontend from the lockfile)
- Microsoft Edge, only for the Playwright end-to-end tests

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

### Run the servers by hand

If you have already run the setup once, you can start each server yourself in two terminals.

Backend, from `backend\`:

```powershell
.venv\Scripts\python.exe -m uvicorn api.main:app --reload --port 8000
```

Frontend, from `frontend\`:

```powershell
npm run dev
```

The frontend serves on port 5173 and proxies `/api` to port 8000. Open `http://localhost:5173`.

## Tests

From `backend\` (always the venv Python):

```powershell
.venv\Scripts\python.exe -m pytest -m "not slow and not network"   # fast loop, a few minutes
.venv\Scripts\python.exe -m pytest                                  # full gate, about 11 minutes
```

From `frontend\`:

```powershell
npm test                                # unit tests (vitest run)
npm run build                           # typecheck and production build
npx tsc --noEmit -p tsconfig.app.json   # typecheck only. Do not use "-p ." (the root tsconfig checks nothing)
npm run e2e                             # Playwright end-to-end in Edge; starts or reuses the dev servers
```

Tests that take over about 20 seconds are marked `slow`. Tests that need the internet are marked `network`.

## Data sources

Copy `.env.example` to `.env` (never commit `.env`). Everything in it is optional.

| Setting | Use |
|---|---|
| `TWELVEDATA_API_KEY` | Enables the Twelve Data source. The free tier is rate limited, so the loader uses a token bucket |
| `CCXT_EXCHANGE` | Exchange for crypto pairs such as `BTC/USD` (default `kraken`) |

Sources: `yfinance` (default, no key), `twelvedata`, `ccxt` (crypto), and `sample`. With `auto`, equities try yfinance then Twelve Data, and crypto tries yfinance then ccxt. Prices are cached as Parquet in `backend\.cache\prices\`.

If every real source is unavailable (for example no network), `auto` falls back to deterministic **SAMPLE** data, and every view labels it `SAMPLE`. Sample prices are not market prices. If the sources answer that a symbol does not exist, you get a 404 instead of SAMPLE data. An explicit source never falls back.

## Related article

This lab is the code behind my article **"Can a Random Walk Predict the Stock Market?"** (Sinan Hasanov, December 2026). It is published as a preprint on Zenodo: [doi:10.5281/zenodo.25298776](https://doi.org/10.5281/zenodo.25298776). The article, its result tables, figures and the scripts that made them are in [`paper/`](paper/):

- [Read the article (PDF)](paper/Can%20a%20Random%20Walk%20Predict%20the%20Stock%20Market.pdf)
- [Model report (PDF)](paper/Omega%20Monte%20Carlo%20Lab%20Model%20Report.pdf)
- [How to reproduce the results](paper/README.md)

The article's results come from the git tag `v1.0`. Check out that tag to reproduce them.

To cite the article:

```text
Hasanov, S. (2026). Can a random walk predict the stock market? [Preprint]. Zenodo.
https://doi.org/10.5281/zenodo.25298776
```

The `v1.0` software release is archived on Zenodo with DOI [10.5281/zenodo.25264059](https://doi.org/10.5281/zenodo.25264059). To cite the software, use GitHub's "Cite this repository" button (it reads [`CITATION.cff`](CITATION.cff)).

## Layout

| Path | Contents |
|---|---|
| `backend/core/` | Contracts: `types.py` (internal), `align.py` (signal timing) |
| `backend/api/` | FastAPI app, routes, services, run store (DuckDB), `schemas.py` (API contract) |
| `backend/data/` | Loaders, cleaning, Parquet cache, sample data |
| `backend/engines/` | The 13 Monte Carlo engines, RNG streams, summaries |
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

## License

MIT. See [LICENSE](LICENSE).
