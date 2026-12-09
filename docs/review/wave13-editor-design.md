# Wave 13 design editor review

Method: Playwright (msedge) against :5173; 13 views at 1440 dark/light, 768, 375 (dark), plus 800 and 1000/1200 header probes; Simulate run, Distribution, Convergence, Regime, Forecast, Backtest, Optimiser after a run. Compare after run and Gallery with items were not captured (Compare run did not finish in the window; a fresh profile has an empty gallery). Screenshots and audit JSON: the session scratchpad folder `design13\` (not committed) (`<view>_<w>_<theme>.png`, `<view>_run_*.png`, `sim_run_*`, `top_800.png`, `audit1.json`, `audit2.json`).

Clean results: no gradients anywhere (computed backgroundImage, all views); all body text is IBM Plex Sans, mono only for ids; font sizes used are only 12/14/16/20/28/40 on the Simulate run and all analysis views, but see low item 15; no page horizontal scroll except Optimiser at 375 (item 6); no purple; cards have no shadow (shadows only on tooltips/popovers); console clean (0 errors or warnings on all views).

## Known observations: verdicts
- Readout line duplicates tooltip: CONFIRMED (item 4).
- Ctrl K badge overlaps search box: CONFIRMED, wider than reported: 375 to 1279 px (item 1).
- "Value at Risk, 95 Percent" capitalisation: CONFIRMED (item 9).
- 4 stat cards wrap 3+1 at ~800 px: CONFIRMED, 3 cards 240 px + 1 orphan at 800/768 (item 5).
- History diff colours by sign only: CONFIRMED by code (item 7).
- Gallery 3D items render blank: PARTLY. Code only; could not reproduce in a fresh profile (item 8).

## HIGH

1. Command palette button broken below 1280 px (all views, 375/768/800/1000/1200 dark).
   Evidence: `top_800.png`: the 36 px icon button shows "Ctrl K" kbd spilling over the search box and theme button, and the Search icon is gone. Measured kbd x 659.6 to 704.4 inside a 36 px button (660 to 696); also at 1000 and 1200 px.
   Cause: `TopBar.tsx:490` `${KBD} hidden min-[1280px]:inline-flex`; `styles.ts:34` KBD already contains `inline-flex`, which beats `hidden`.
   Fix: remove `inline-flex` from the KBD constant (add it where wanted) or write `max-[1279px]:hidden` at TopBar.tsx:490 and :71. Same bug can hit any `${KBD} hidden ...` use.

2. Two or more primary buttons per screen (spec 8.1: one). Forecast empty "Run forecast" + "Try SPY" (`views/forecast/index.tsx:72`); Backtest "Run backtest" + "Try Walk Forward" (`views/backtest/index.tsx:104`); Optimiser "Run optimiser" + "Reset defaults" (`views/optimiser/index.tsx:301`, also mislabelled: it runs, it does not reset); Compare "Run comparison" + "Run calibration"; Convergence "Run comparison" + "Run seed sweep"; Gallery empty three buttons, first primary.
   Cause: `components/Feedback.tsx:56` makes the first EmptyState action primary.
   Fix: in Feedback.tsx default every EmptyState action to `secondary` when a page-level primary exists (add `variant: 'secondary'` at those call sites, or make the default secondary). Rename Optimiser action "Run with defaults". Convergence/Compare secondary runs become `secondary`.

3. Accent/gain colouring of neutral values; colour does not carry meaning. Distribution, Convergence, Optimiser, Backtest stat cards: "Median end price $824.99" blue (`views/distribution/index.tsx:146 tone="accent"`), "Paths simulated 10,000", "Standard error 1.5377", "Tuning value 0.735", "Out of sample 1.336" all accent blue; "Relative standard error 0.183%" and "Probabilistic Sharpe 0.972" green; Simulate "Median drawdown 14.2%" amber while "Value at Risk 15.6%" (a loss) is plain, the reverse of spec 1.3 (loss = VaR).
   Fix: drop `tone="accent"`/`gain` from non-signed levels (default ink); set `tone="loss"` on the VaR card `SimulateView.tsx:214` and neutral on drawdown (`:236`; drawdown is a loss measure so `loss`, not `warning`; warning is for ruin/stop only). Also `views/history/index.tsx:191-193`: Done green and Failed amber are fine as counts but Active blue and Total plain should stay neutral.

4. Simulate: visible readout line above the chart duplicates the tooltip and the footer line (`sim_run_1440_dark.png`: "End of horizon. Day 252, 8 December 2027: 95th percentile $1,115.19 ..." 2 lines at 375, plus the stat cards repeat the numbers).
   Cause: `charts/sim/SimChart.tsx:175` `<p data-testid="chart-readout" aria-live="polite" className="num mb-2 min-h-5 text-xs text-ink-2">`.
   Fix: make it `sr-only` unless the chart card has keyboard focus (`sr-only focus-within:not-sr-only`), keep the test id and aria-live. Keeps the a11y mirror (design-system 5.2) without the clutter; reclaims 20 to 36 px above the chart.

5. Stat row orphans at tablet widths: 3+1 at 768 and 800 (`sim_run_800_dark.png`, cards 240 px at x 24/280/536 and 24 on row 2; 375 shows four stacked single cards, spec says 2 up).
   Cause: `components/StatCard.tsx:81` `auto-fit minmax(min(100%,180px),1fr)` (with fixed 4 children).
   Fix: replace the inline style with classes `grid grid-cols-2 gap-4 lg:grid-cols-4` (props `cols` for the 6-card and 3-card rows: `lg:grid-cols-3`, `xl:grid-cols-6`); never auto-fit when the child count is known. This gives the 2 up the spec requires at 375 and 768.

6. Optimiser at 375: horizontal page scroll (audit1: scrollWidth > viewport; offender `BUTTON.inline-flex cursor-pointer items-center`, the strategy picker card row). Fix: add `min-w-0` and `grid-cols-1 sm:grid-cols-2` on the trading-rule card grid in `views/optimiser/*` (same component as Backtest; check `Backtest` `views/backtest` rule picker); titles currently truncate to "Moving Average ...", "Purged Cross Vali..." even at 1440 (`backtest_1440_dark.png`).

## MEDIUM

7. History diff colours by sign only. `views/history/RunDiff.tsx:76` `change > 0 ? 'text-gain' : 'text-loss'`; a higher drawdown or cost shows green, lower shows red, and 0 shows red. Fix: colour only metrics with a known direction (map `higherIsBetter`), otherwise `text-ink-2`; keep the sign and add an arrow icon; 0 is neutral.

8. Gallery 3D items. `gallery/internal/thumbnail.ts:56,106` skip thumbnails when `item.is3d`, `views/gallery/Tile.tsx:42-45` falls back to `Cover` with a "3D" badge (`Cover.tsx:33`), and `Lightbox.tsx:42` still calls `Plotly.newPlot` on the stored gl3d figure, with `scene` code removed in 13c: blank plot likely. Fix: in Lightbox, if `item.is3d` show a Notice "This chart was saved in an old 3D format and can no longer be drawn" with a Delete button; remove the "3D" badge styling (`.gx-mark`) or reword; add a migration that deletes or flags `is3d` items on load.

9. Capitalisation and label style. `lib/words.ts:285,287` "Value at Risk, 95 Percent" (title case, a spelled-out word, a comma) while Distribution says "Value at Risk 95.0% loss". Fix: sentence case "Value at risk (95%)" and "Expected shortfall (95%)" in words.ts:285/287/330 and `views/distribution/index.tsx:130-142` (also `Expected Shortfall`, `DistributionChart.tsx:75`); drop the ".0" ("95.0%" to "95%").

10. Number formatting is inconsistent across views (spec section 6).
   - VaR 15.6% on Simulate vs 15.61% and 21.91% on Distribution (`distribution/index.tsx:134,142 dp: 2`); the API exact line says 15.58%. Use one decimal.
   - Mean terminal price "839.15" and "Mean with error band" axis "860.00" have no `$`; Standard error "1.5377" (4 dp); Convergence axis 100/1,000 fine.
   - Distribution histogram density axis "3.0e−3" (`charts/distribution/DistributionChart.tsx:73 tickformat '.1e'`); use `.1%` per price unit or hide numeric density labels (axis title "Relative frequency") and x ticks "500/1000/1500" lack `$`/comma while the heatmap uses `$` and `,.0f` (line 40 of DensityHeatmapChart).
   - Optimiser: best "0.73" (heatmap), "0.735" (card), "0.73481/0.654959" (table, 6 dp), badge "Best 0.735". Pick 3 dp everywhere via `fmtRatio(v, 3)`.
   - Simulate "Number of paths 10000" and Convergence "4096" input, shown without separators (fmtInt `10,000`); Backtest "Total costs 0.70%" has no sign but Return "+8.1%".
   - History "Time": "1.0 seconds" next to "39 milliseconds"; use "39 ms", "1.0 s".
   - Home Recent runs: "Backtest · Mc Signal/walk Forward", "Sma Cross/split" (raw ids with slash, wrong caps) while History shows "Monte Carlo Signal, walk forward". Cause: `views/home/index.tsx:130 methodName` for compound `strategy/validation`; reuse History's label function (`views/history/index.tsx:~128`).

11. Chart chrome: each chart card header carries Save + fullscreen, then a second row of two more icons (image, download) and, on Convergence/Plotly default, a visible camera/home modebar on the left chart (`convergence_run_1440_dark.png`; hover state at capture, confirm it hides when not hovered). Spec 5.1 allows download/reset/fullscreen only. Fix: merge image/download/Save into one overflow "More" menu in `components/ChartCard.tsx`, hide the Plotly modebar (`charts/usePlotly.ts:108` `displayModeBar: false` for cards that have the menu). Legends are on inside Convergence and Distribution figures (spec: off, card chips).

12. Too many stat cards and section headers. Distribution 6 cards, Convergence "Key numbers" / "Charts" / "Method comparison" / "Seed stability" and Backtest 28 metric cards plus a duplicate metrics table below them; every section has icon + h2 + hairline above a card that already has its own title (Settings, Key numbers, Where paths end). Spec 8.2: 3 to 4 cards, one title row. Fix: remove the section h2 rows (`views/*/index.tsx` Section wrappers) or the card titles, never both; Backtest: show 4 headline cards (CAGR, max drawdown, Sharpe, probability of overfitting) and keep the rest in the table; Distribution: keep VaR loss, Expected shortfall loss, Median, Chance of gain.

13. Simulate (1440): fan reaches the right edge with the "Start $721.14" label sitting inside the band at the right (text-3 on band, `sim_run_1440_dark.png`); the label should sit left of the start line on the plot background. Histogram labels "median, $824.99" and "Start $721.14" stack at the top with 12 px leading and nearly collide; put the median label on the line's right and the start on its left. Files `charts/sim/SimChart.tsx`, `charts/sim/OutcomeHistogram*.tsx`.

14. Mobile 375 Simulate chart card header: title wraps "Path / fan" and subtitle to 5 lines (`sim_run_375_dark.png`) because toggle + Save + expand share the row. Fix in `ChartCard.tsx`: `flex-wrap`, actions `w-full justify-end` below `sm`, hide the Save label (icon only) below 640.

## LOW

15. Type scale leaks: 18px text and weight 700 on Gallery/History/Console (audit1: `18px` count 36, 232 nodes at weight 700 across all views; likely Plotly internals and icon text). Check with `getComputedStyle` on `h3`/stat labels in `views/gallery`, `views/history`, `views/console`; all text must be 12 to 40 and weight 400 to 600.
16. Home has two prominent actions at the top right (primary "Open Path Fan" and a link "New here? Take the tour") plus three "Start here" cards; fine, but make the tour link ghost/muted (`views/home/index.tsx`).
17. History: nested scroll box clips the 13th row mid line and then a "Show more" below (`history_1440_dark.png`); "Label" column is "Not available" in every row (hide when empty); native checkboxes unstyled in dark (white box edges). Fix `views/history/RunTable.tsx`: remove the inner max-height, style checkbox with accent-color token.
18. Seed stability card (Convergence) shows an orphan info icon with an empty heading row (`convergence_run_1440_dark.png` y ~1360). Fix in `views/convergence/index.tsx`: pass the card title or remove the empty InfoTip.
19. Simulate empty state: Drift and Volatility show empty fields and sliders pinned at the far left with "Run once to fit the model"; render disabled fields with "Fitted on run" text instead of empty boxes. `SimulateView.tsx` inputs panel.
20. Regime empty state is correct but its only action label "Run Hidden Markov Regimes on SPY" is long; shorten to "Run regime model" (`views/regime/index.tsx`).
21. Forecast "Models versus actual" fan is drawn in green and teal bands (c3 is reserved for good outcomes) with no legend; use `--accent`/neutral per spec 5.3 or label the models (`charts/forecast/*`).

## Re-review (after b7819bb)

Method: same probes re-run against the live app (`scratchpad\design13\r2\`: audit1/audit2 JSON, `top_*.png`, `sim_run_*`, `<view>_run_1440_dark.png`, `optimiser_direct.png`). Compare after a run was not inspected again.

| Item | Status | Evidence |
|---|---|---|
| D1 Ctrl K overlap | FIXED | At 800/1000/1200 the kbd is `display:none`; `r2/top_*.png` shows an icon-only Search button. |
| D2 one primary | FIXED (Forecast/Backtest/Optimiser/Convergence) | "Try Walk Forward" and "Run with defaults" are secondary; "Run seed sweep" secondary. Compare and Gallery not re-checked. |
| D3 neutral tone | PARTLY | Simulate VaR and drawdown are red, median plain; Distribution/Convergence/History values neutral. Optimiser cards still blue (0.735, 1.336) and green (0.972); History "Active 0" blue, "Failed" amber. |
| D4 readout line | FIXED | `chart-readout` is `sr-only`; hover updates are `aria-live="off"`. |
| D5 stat grid | FIXED | 800 px: 2x2 (368 px cards); 375: 2 up; 1440: 4 up. |
| D6 Optimiser 375 scroll and truncation | FIXED | `hscroll:false`; rule cards two-column with full titles at 1440. |
| D7 History diff colours | OPEN (not exercised) | Not exercised in the UI this round; code change not verified. |
| D8 Gallery 3D | OPEN (not exercised) | Fresh profile has no items; not verifiable. |
| D9 capitalisation | FIXED | "Value at risk (95%)", "Expected shortfall (95%)", no "95.0%" on cards. The slider readout still shows "95.0%" (Distribution), low. |
| D10 formatting | PARTLY | Fixed: VaR 15.6%, $ on mean price and band axis, std error 1.54, density axis ticks removed, "$500" ticks, optimiser 3 dp everywhere, History "176 ms", Home labels "Moving Average Crossover, grid search", Backtest total costs signed. Open: input values "10000" and "4096" have no separators; the "Not available" Label column is hidden (good). |
| D11 chart chrome | OPEN | Image and download icons are still a second row under Save and expand on every chart; Plotly camera and home modebar still visible on the Convergence left chart (`r2/convergence_run_1440_dark.png`). Legends still inside figures. |
| D12 stat cards and headings | PARTLY | Distribution 4 cards, Backtest 4 headline cards. Section headings (Key numbers, Charts, Where paths end, Settings) remain above cards that carry their own titles. |
| D13 chart label collisions | OPEN, regressed (see N1, N2) | Histogram labels overprint. |
| D14 mobile chart header | FIXED | 375: title on one line, toggle and icon actions on a row below. |
| D15 type scale | PARTLY | No 18 px text anywhere; weight 700 still on 54 nodes in Console (all widths). |
| D16 Home tour link | PARTLY | Still plain text next to the primary at similar weight (`home_1440_dark.png`); not muted ghost. |
| D17 History table | FIXED | No inner scroll clipping, Label column removed, times in ms. Checkboxes still look native. |
| D18 Seed stability icon | FIXED | Card now has an explanatory sentence, no orphan icon. |
| D19 | Intentionally left as is (request test pins the text). Drift and volatility still show empty boxes before the first run. |
| D20 Regime label | NOT RE-VERIFIED | Regime shows the empty state only when the last run is not HMM; not checked. |
| D21 Forecast fan colour | FIXED | Fan is now blue/neutral, no green bands. |

### New issues introduced
- N1 (MEDIUM, 1440 and 375 dark): the Simulate histogram labels "median, $824.99" and "Start $721.14" now collide into an unreadable "$824.99$721.14" (`r2/sim_run_1440_dark.png` y ~1111, `sim_run_375_dark.png`). The D13 fix moved the median label right but not the Start label left far enough. Fix: in `charts/sim` histogram annotations use `xanchor:'right'` for Start and `xanchor:'left'` for the median, and stack them on different `yshift` values when the x distance is under 120 px.
- N2 (LOW to MEDIUM, 1440 dark): the fan "Start $721.14" label sits left of the start line directly on the history line, so the text is crossed by the history trace (`sim_run_1440_dark.png` y ~573). Fix: give the label a `--surface` background (`bgcolor` with 0.8 alpha) or raise it with `yshift:-14`.
- N3 (LOW, Home 1440): the three-stat strip leaves a gap in a four-column grid (`home_1440_dark.png`), cards at 360 px with an empty last column. Fix: pass `cols={3}` to the Home stat grid.
- N4 (LOW): optimiser and History stat cards keep accent/amber tone on non-signed counts (D3 residue).

### Verdict
No high items open. Medium items still open: N1 (new, histogram label collision, D13 residue), D11 (chart chrome and visible modebar), and D3 and D10 in part (optimiser tones, input thousands separators). D7 and D8 could not be verified in the UI.
