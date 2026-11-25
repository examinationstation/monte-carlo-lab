# Wave 8 brief: full UI redesign ("Nebula")

The user asked for a complete, high-quality remake of the frontend: in depth, customer-friendly, not bland, with 3D graphs, icons and better fonts. **Everything else stays the same:** the backend, the API, behaviour, data honesty and the existing features.

Project: Omega Monte Carlo Lab, a local research app with Monte Carlo forecasts, prediction models and overfitting-aware backtests. **Research and education only, not investment advice.** The app never trades.

## Hard rules (every Wave 8 task)
- **The backend is off limits.** Never edit anything under `backend/`. The API contract is unchanged. `src/api/types.ts` is generated, so never edit it by hand. `src/api/client.ts`, `src/api/useJob.ts` and `src/state/resultStore.ts` are read-only for everyone in Wave 8.
- **Keep every feature and behaviour:**
  - hash routes `#/<view>` for all existing view ids;
  - hidden views stay mounted (hidden + inert);
  - background jobs with progress, Cancel and "Cancelling...";
  - SAMPLE badges wherever sample data is used;
  - the "not investment advice" notices;
  - keyboard use: Enter submits forms, Tab order is logical;
  - draggable VaR, 2D/3D toggles, run diffs, the console's safe markdown (DECISIONS #15);
  - the Plotly privacy config, with no cloud or share buttons (DECISIONS #14);
  - lazy Plotly via `loadPlotly`;
  - the bundle budget (`npm run build` then `npm run check:bundle`).
- **No invented numbers.** Every number, chart and 3D surface comes from an API response or from tested client maths on one. Decorative graphics (gradients, glows, an abstract background) are fine only if they cannot be read as data.
- **Edit only the files your task owns** (`docs/plans/wave8.json`). If you need a change elsewhere, stop and report it.
- **Tests:**
  - Keep what every existing test asserts. When markup changes, update selectors and text, but never drop an assertion without an equivalent replacement.
  - New client maths (such as density grids for 3D) gets known-answer unit tests.
  - Your own tests stay in your own test folder.
- **Tooling:**
  - Windows PowerShell 5.1, so no `&&`. Run from `frontend/`.
  - Write files with the Write/Edit tools only.
  - The typecheck is `npx tsc --noEmit -p tsconfig.app.json`; `-p .` checks nothing.
  - Tests: `npx vitest run <paths>`.
  - Never `git commit` or `git push`.
  - Only task w8-shell may install npm packages.

## Design direction (decided by the orchestrator)
- **Mood:** a modern quant terminal. It is dark-first with deep ink backgrounds, glass panels, crisp hairline borders and a cyan-to-violet accent gradient. There is a polished light theme too, with a toggle saved in `uiStore` and `localStorage`; the first visit follows `prefers-color-scheme`.
- **Tokens:** CSS variables in `src/theme.css`, exposed to Tailwind v4 through `@theme`.
  - Dark:
    - bg `#070B14`, surface `#0D1322`, elevated `#131B2F`;
    - glass: `rgb(19 27 47 / .72)` + `backdrop-filter: blur(14px)`;
    - border: `rgb(148 163 184 / .14)`;
    - text `#E6EAF2`, muted `#8B95A9`.
  - Light:
    - bg `#F5F7FB`, surface `#FFFFFF`, elevated `#FFFFFF`;
    - border `#E2E8F0`;
    - text `#0F172A`, muted `#5B6577`.
  - Accent: cyan `#22D3EE` and violet `#8B5CF6` (light theme: `#0891B2` and `#7C3AED`). The gradient runs from the cyan to the violet.
  - Semantic:
    - up `#34D399` (light `#059669`);
    - down `#F87171` (light `#DC2626`);
    - warn `#FBBF24` (light `#B45309`);
    - info `#60A5FA`.
  - Every text/background pair must meet WCAG AA (4.5:1 for body text) in both themes.
  - Shape: panel radius 16 px, control radius 10 px, soft layered shadows. The focus ring is 2 px accent with an offset, and is always visible on keyboard focus.
- **Fonts**, self-hosted through `@fontsource`, with no CDN for privacy and offline use:
  - **Inter Variable** for the UI;
  - **Space Grotesk** for display headings and the logo;
  - **JetBrains Mono Variable** for numbers, tickers and code.
  - Every metric uses `font-variant-numeric: tabular-nums`.
- **Icons:** `lucide-react` (tree-shaken named imports).
  - Every nav item, page header, stat tile, button with an action, empty state and status pill gets an icon.
  - Icon-only buttons have an `aria-label` and a tooltip.
- **Motion:** framer-motion.
  - View transitions ≤ 200 ms.
  - Stat tiles count up once, and only for numbers that arrived from the API.
  - Hover lift on cards.
  - Honour `prefers-reduced-motion`: no animation at all.
- **Layout (shell):**
  - **Sidebar:** a left sidebar with the logo mark, then grouped nav with icons:
    - **Overview:** Home.
    - **Simulate:** Path Fan, Distribution, Engine Compare, Convergence, Regime.
    - **Predict:** Forecast Lab.
    - **Strategy:** Backtest Studio, Optimiser.
    - **Workspace:** Run History, Console.

    It collapses to an icon rail below 1280 px and becomes a slide-over drawer below 768 px.
  - **Top bar:**
    - a global symbol picker with ticker chips (SPY, QQQ, AAPL, NVDA, BTC/USD, ETH/USD) and recents, fed by the existing `/symbols` search;
    - the API health pill (keep the ApiHealth behaviour);
    - the theme toggle;
    - a help button;
    - a **Ctrl+K command palette**: jump to any view, switch theme, focus the symbol picker.
  - **Page anatomy:** every view uses the shared pieces from w8-shell:
    - `PageHeader`: icon, title, a one-line plain-English "what this answers", and a chip reading "Research only · not investment advice";
    - a `ControlCard` holding the form, with grouped `FormSection`s, inline help tooltips and sensible defaults;
    - a results area: a row of `StatTile`s (icon, label, value, a plain-English tooltip for every metric such as VaR, CRPS, PBO or DSR, and the semantic colour), then `ChartCard`s (title, subtitle, info tooltip, toolbar slot for 2D/3D and export, and a fullscreen button);
    - an `EmptyState` with an icon, a sentence and quick-start buttons (for example "Try SPY · 1 year");
    - a `JobProgress` with a progress bar, elapsed time, the estimate and Cancel.
- **Home view (new, `home`):**
  - a hero with a live **3D probability terrain** of SPY from a real quick GBM simulation: days × price × density, computed from the returned paths. It shows its source and date, and the SAMPLE badge if the data is sample;
  - quick-start cards for each view, each with an icon and one sentence;
  - a "How it works" strip in 3 steps;
  - recent runs from `/runs`.

  Home becomes the default landing view. The `#/simulate` etc. links still work.
- **3D graphs** (Plotly gl3d, lazy, themed, real data only, with a 2D/3D toggle where a 2D chart already exists):

  | View | 3D graph |
  |---|---|
  | Path Fan | the existing 3D path cloud (restyled), plus a **probability terrain** surface (day × price bin × density from the path matrix) |
  | Distribution | a **density-over-horizon surface**: the terminal-return density at several horizons, from the paths |
  | Engine Compare | a **3D scatter** of engines/models: CRPS × |coverage − nominal| × band width, labelled, colour = engine family |
  | Regime | a **3D scatter**: return × rolling volatility × time, coloured by the regime the API returned |
  | Forecast Lab | a **3D quantile-fan surface**: horizon × quantile level × forecast value for the chosen model (from the API quantiles) |
  | Backtest Studio | a **3D equity-band terrain** for Monte Carlo/bootstrap modes when `equity_bands` exist, and a 3D CPCV Sharpe-distribution view when the data exists; otherwise no 3D |
  | Optimiser | the existing 3D surface, restyled with camera presets (iso / top / side) |

  - Convergence, History and Console stay 2D.
  - 3D charts have a reset-camera button and accessible text summaries (an `aria-label` with the key numbers).
- **Plotly theme:** `src/charts/plotTheme.ts` exports a theme that follows the light/dark token values: fonts, gridlines, hover labels and colourways (an accessible categorical palette plus sequential and diverging scales), and gl3d scene styling. Charts re-theme when the theme toggles.
- **Responsive:** at 375 px, 768 px, 1280 px and 1440 px there is no horizontal page scroll. Grid and flex children that hold tables or charts use `minmax(0,1fr)` / `min-w-0`. Category-axis annotations use indices (see LESSONS Wave 5).

## Return (per `agents/builder.md`)
- **Result:** files, components and APIs you added.
- **Verified:** real tsc, vitest and build output, plus anything you checked in a browser.
- **Doubts.**
