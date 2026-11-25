# Goal

A local web app (FastAPI backend + React/Vite frontend) where the user picks a stock, ETF or crypto pair, runs Monte Carlo forecasts under several stochastic models, compares them with statistical/ML prediction models, and stress-tests strategies with overfitting-aware backtests in an interactive WebGL dashboard.

## Done when (each verified by a command or observation)

- One command (`make dev` or `scripts/dev.ps1`) starts backend + frontend on a fresh clone.
- All engines in master prompt §4 run on SPY and BTC/USD; known-answer tests pass (§9.2).
- All prediction models in §5 produce calibrated intervals; evaluated on holdout.
- All backtest modes in §6 run with costs and output the §6.4 metrics.
- Every UI view in §7 renders; 10k paths stay interactive (WebGL, ≤500 display paths).
- `pytest`, `vitest` and one Playwright e2e run are green.
- `docs/TROUBLESHOOTING.md` covers §10 and the issues found during the build.
- A fresh-context verifier signs off with evidence.

## Out of scope

- Placing trades or storing brokerage credentials.
- Investment advice (persistent footer disclaimer).
