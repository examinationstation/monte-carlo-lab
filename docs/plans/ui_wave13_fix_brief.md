# Wave 13 fix round brief

Source findings: `docs/review/wave13-editor-design.md` (D1 to D21), `docs/review/wave13-editor-a11y.md` (A-M1 to A-M7, A-L1 to A-L6), `docs/review/wave13-editor-code.md` (C-M1 to C-M6, C-L1 to C-L10). Ownership: `docs/plans/wave13-fix.json` (checked, no overlap).

## Rules for every fixer
- Edit only the files your task owns. If a fix needs a file you do not own, skip it and list it in your report.
- UI only. Never change `src/api/**`, request bodies, store `toRequest()`, or any number a chart or card shows (only its formatting, colour or placement).
- Keep every `data-testid` (do not rename, including `stat-tile`). Do not edit `frontend/e2e/**`; list any spec a change will break (for example heading queries) in your report.
- Visible text: no underscores, hyphens or dashes; negatives use U+2212 or "minus" (`src/lib/words.ts`).
- Colours only through tokens or `plotTheme` helpers; sizes only on the 12/14/16/20/28/40 scale; spacing on the 4/8 grid (in your own files replace `gap-1.5` with `gap-2`, `gap-2.5` with `gap-3`, `gap-5` with `gap-4`, `px-1.5` with `px-2`, `py-0.5` with `py-1`, `mt-0.5` with `mt-1`; `gap-0.5` only inside segmented controls).
- No git commands that change the tree, no installs, no push. Do not start or stop servers.
- Before returning, from `frontend/`: `npx tsc --noEmit -p tsconfig.app.json`, `npm run lint` (0 errors; no new warnings in your files), and `npx vitest run` for your test folders plus any test that imports your files. Report: findings fixed (ids), findings skipped and why, tests run with counts.

## fix-kit (components, theme.css, usePlotly, App, snapshot, tests/shell, tests/kit)
- D1 / A-L1: remove the display utility from `KBD` in `components/styles.ts`; add `inline-flex` where it is wanted so `hidden min-[1280px]:inline-flex` works in `TopBar.tsx`. Palette button aria-label must contain its visible text ("Search", A-L1).
- D5: `StatGrid`/`StatCard.tsx:81` drop auto-fit; use `grid grid-cols-2 gap-4 lg:grid-cols-4` with a `cols` prop (3, 4 or 6) so 4 cards are 2 up at 375 and 768 and never 3+1.
- D14: `ChartCard.tsx` header wraps cleanly at 375: `flex-wrap`, actions row below `sm`, Save label hidden below 640 px (icon with aria-label stays).
- D11: hide the Plotly modebar on cards that already have the card actions (`usePlotly.ts` `displayModeBar: false`) unless a caller opts in. Keep the image/download behaviour available through the existing card actions.
- A-M1: `components/motion/Section.tsx` renders the title as a visible `h2` (no aria-hidden) with an id, and the `section` gets `aria-labelledby`.
- A-M2: `SymbolPicker.tsx` blur must not close the popup when focus moves into it; close when focus leaves both.
- A-M3: `theme.css` add `.js-plotly-plot .modebar-btn:focus-visible` with the 2 px focus ring token.
- A-M5: InfoTip hit area 32 px without changing the glyph size (`Tooltip.tsx`); range chips `h-8` (`Slider.tsx`).
- A-M6: info buttons get "About <label>" names: derive from the visible label in `Slider.tsx`, `Inputs.tsx` Field and `Card.tsx` title extras.
- A-M7: `ChartCard.tsx` ties the sr-only summary to the plot host (`role="img"` plus `aria-labelledby`/`aria-describedby`), and Plotly inner `svg.main-svg` get `aria-hidden` (in `usePlotly.ts` after render).
- A-L2: `Inputs.tsx` segmented control wraps (`flex-wrap`) so Optimiser objective picker does not overflow at 320 to 375 px.
- A-L4: `Dialog.tsx` sets `inert` on the app root (sibling content) while open, restores on close.
- A-L5: `:focus-visible` outline colour does not transition.
- C-M5: delete `MetricCard` (port its kit test to `StatCard`), `Panel`, `ViewStub.tsx`, `useToggle`, and unused index exports (`HEALTH_POLL_MS`, `LogoMark`, `TOOLTIP_HOVER_MS`, `HOVER_CLOSE_MS`, `plainFigure`, `dismissToast`, `TOAST_MS`, `AdviceChip`) after grepping `src` and `tests` (if a view or test outside your files imports one, keep it). Drop `nativeTitle` from StatCard if nothing uses it. Keep the `stat-tile` testid.
- C-M6: `Tooltip.tsx` uses `useEscape` from `hooks.ts` instead of a raw window listener.
- C-L1: remove unused `--grid` from `theme.css`.
- C-L2: one `PAGE_MAX` constant in `styles.ts` for the three `max-w-[1440px]` copies (`App.tsx`, `TopBar.tsx`, `snapshot/Banner.tsx`).
- C-L4: add `INSET` and `SURFACE` class constants to `styles.ts` and use them in your own files (`Toast.tsx`, `Dialog.tsx`).
- C-L6: move `cellText` out of `TableCard.tsx` into a non-component module; `useCountUp` one `eslint-disable-next-line` with a reason.

## fix-sim (views/simulate, views/SimulateView.tsx, charts/sim, tests/sim, tests/SimulateView.test.tsx)
- D3: Simulate VaR card `tone="loss"`, median drawdown card `tone="loss"` (warning is for ruin or stops only); no accent tone on neutral levels.
- D4 / A-L3: `SimChart.tsx` chart readout is `sr-only` unless the chart card has keyboard focus (keep testid and `aria-live`); announcements only on keyboard driven changes (hover changes the tooltip, not the live region).
- D13: fan "Start" label sits left of the start line on the plot background; histogram median label to the right of its line, Start label to the left, so they cannot collide.
- D19: empty state drift and volatility show disabled fields with "Fitted on run" text instead of empty boxes and pinned sliders.
- C-M1: `useAutoUpdate.ts` stop calling `cancel()` before `run()` for sync runs (call it only when `sim.background`); update its test.
- C-M2: `SimForm.tsx` remove `onKeyUp`/`onBlur` `dropLive` from the params container so the slider follows typing; add a test that typing in the drift field moves the range value before blur.
- C-M3/C-M4: no ref writes during render in `useFit.ts` and `useAutoUpdate.ts` (move into effects or state); cap the fit cache at 8; drop the last result when symbol or engine changes.
- C-L6: move `nToPos`, `posToN`, `HORIZON_MARKS`, `isFitted` to `views/simulate/params.ts`; move the `drawInInTest` setter out of `SimChart.tsx`; fix `set-state-in-effect` in SimChart and SimForm where it is not a tween.
- `tests/sim/request.test` (byte-identical request bodies) must still pass unchanged.

## fix-analysis (distribution, convergence, compare, regime, console, lib/words.ts)
- D2: secondary runs on Compare ("Run calibration") and Convergence ("Run seed sweep") use `variant: 'secondary'` so each screen has one primary.
- D3: drop `tone="accent"`/`gain` from neutral levels (median end price, paths simulated, standard error, relative standard error); colour only signed or loss values.
- D9: sentence case labels "Value at risk (95%)", "Expected shortfall (95%)" (words.ts and Distribution, DistributionChart); "95%" not "95.0%".
- D10: Distribution VaR/ES one decimal; `$` on mean terminal price and the mean band axis; standard error 2 significant decimals; density axis without `.1e` ticks (title "Relative frequency", ticks hidden or `.1%`); price ticks `$,.0f`. Convergence path count inputs shown with thousands separators where they are display text.
- D12: Distribution shows 4 cards (VaR loss, expected shortfall loss, median, chance of gain); move the rest into the existing detail table or drop if it is already there. Do not show both a Section heading and an identical card title.
- D18: Convergence seed stability card: remove the orphan info icon or pass the title.
- D20: Regime empty action label "Run regime model".
- A-M4: Console rows lose the inline 0.6 opacity; de-emphasise with `text-ink-2`/muted token.
- A-L3: Distribution confidence `<output>` `aria-live="off"`.
- D15: no 18 px text or weight 700 in Console (check computed classes).

## fix-run-views (forecast, backtest, optimiser)
- D2: one primary per screen: Forecast empty "Try SPY" secondary, Backtest "Try Walk Forward" secondary, Optimiser empty action renamed "Run with defaults" and secondary.
- D6: Optimiser at 375 has no horizontal scroll: the rule picker card grid `grid-cols-1 sm:grid-cols-2` with `min-w-0` so titles do not truncate at 1440 either (same in Backtest's picker).
- D10: Optimiser scores at 3 decimals everywhere (`fmtRatio(v, 3)` or the existing format helper), including heatmap labels, table and badge; Backtest "Total costs" shows its sign consistently with returns.
- D12: Backtest shows 4 headline stat cards (CAGR, max drawdown, Sharpe, probability of backtest overfitting) above the full metrics table; remove the other cards (their values stay in the table).
- D21: Forecast "Models versus actual" uses accent and neutral bands (or categorical colours with a legend chip row), not gain green.
- C-L4: Backtest alert banners (`Results.tsx:333-345`) use the kit `Notice` component.
- C-L5: replace `toPrecision` label in `charts/optimiser/figures.ts` and local wrappers in `Results.tsx` with `lib/format.ts` helpers.

## fix-records (history, home, gallery, src/gallery, EngineParams, DiagnosticsTable, lib/format.ts)
- D7: `RunDiff.tsx` colours a change only when the metric has a known better direction (map higher is better per metric); unknown and zero are neutral; keep the sign.
- D8: Gallery items saved as 3D (`item.is3d`): Lightbox shows a Notice "This chart was saved in an old 3D format and can no longer be drawn" with a Delete action instead of calling Plotly; Tile badge reworded "Old format".
- D10: History times "39 ms", "1.0 s"; Home recent runs reuse History's label function for compound strategy/validation names ("Monte Carlo signal, walk forward").
- D16: Home tour link is a muted ghost link.
- D17: History table: remove the inner max height that clips row 13; hide the Label column when every row is empty; checkboxes use `accent-color` token.
- D15: no 18 px text or weight 700 in History and Gallery.
- C-L5: add `fmtSig(v, sig)` to `lib/format.ts` (with tests in `tests/lib`) and use it in `EngineParams.tsx` and `DiagnosticsTable.tsx`.
- A-M5 (your files): inline text links on Home get at least a 32 px tall hit area.

## Added after the e2e run (docs/verify/wave13-perf.md)
- fix-kit, E2E-1 (high): the Run button does nothing after a first result. `components/Slider.tsx` number inputs have `step=0.5` while fitted values like 14.9 are shown, so native form validation blocks submit. Use `step="any"` on the number input (keep the range step), and add a kit test that a non-step value is valid (`input.checkValidity()` true).
- fix-kit, E2E-2: the Optimiser objective Segmented (`Inputs.tsx`) must wrap at 375 px (same as A-L2).
- fix-sim, E2E-3 (perf): 19,800 paths x 2520 days takes about 1.8 s from response to first paint of the Paths view (budget 1.5 s); 100k x 500 takes 0.5 s, so cost scales with the horizon. Profile where the time goes (figure build in `charts/sim/fanFigure.ts` / Paths traces, Plotly draw, draw-in). Fix rendering only: for example build one scattergl trace with NaN separators instead of one trace per path, decimate drawn points per path to about 1 per pixel column (always keep the first and last point), and skip the draw-in when the figure is over a size threshold. Tooltip, readout, percentiles, histogram and stat values must still come from the full data. Add a vitest perf test for a 2520-step figure build. Report before and after timings.
