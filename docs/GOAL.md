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

## Wave 13 goal: design system revamp (2026-12-08, branch `wave13-design-system`)

Full frontend redesign into a professional and minimal fintech style. The spec is the owner's request, summarised in `docs/plans/ui_wave13_brief.md`.

Done when:
- Every view is restyled under one neutral design system (`docs/design-system.md`):
  - no purple, no decorative gradients, one muted accent;
  - every colour is a token, light and dark;
  - AA contrast;
  - new fonts and a type scale of about six sizes;
  - one number formatter.
- The simulator has sliders paired with number fields and a debounced re-run.
- The main chart:
  - draws its paths in;
  - has a hover crosshair and tooltip;
  - toggles between individual paths and the percentile fan.
- A final-outcome histogram shows the selected percentile and the chance of ending at or below the start price, or below a target.
- Stat cards count up, and there are clear loading, empty and error states.
- Keyboard use, focus states and reduced motion all work.
- Simulation output is identical before and after, checked by `node scripts/wave13/regression.mjs --compare ../docs/verify/wave13-baseline.json` from `frontend/` against `docs/verify/wave13-baseline.json`:
  - every `api` entry's response hash matches;
  - the `ui` entry's `request_sha256` matches (the UI sends a byte identical request body);
  - the `ui` response hash is compared only when `data_last` is equal; the `ui` entry uses source auto with no end date, so new market bars change its response, and the script reports that as a warning, not a failure.
- Gates pass, also from a clean clone with a fresh install:
  - build;
  - lint with 0 errors;
  - vitest;
  - Playwright;
  - zero console errors or warnings (Playwright collects both; vitest fails a test on any console.error or console.warn; each side keeps a small documented allow list).
- Separate design, accessibility and code editors (`docs/review/wave13-editor-{design,a11y,code}.md`) find nothing open after the fix round.
- Before and after screenshots exist in `docs/screens/wave13/before` and `docs/screens/wave13/after`.
- Performance: building the Paths figure for 500 paths by 2521 steps takes under 50 ms in vitest, and the Paths view first paints within 1.5 s of the response at 100,000 paths and horizon 2520 (measured in Playwright, recorded in `docs/verify/`).

Out of scope: any change to the backend, the engines, the API schema or the simulation math.
