# Design research for the Omega Monte Carlo Lab redesign

Method: pages fetched on 2026-12-07 with WebFetch/WebSearch, no logins, no forms submitted. Every "Seen" claim comes from a page I fetched. Items marked **(judgement)** are my own recommendation, not something a page said. Fetch failures are listed in "Gaps" at the end; Observable Plot returned HTTP 429 and was NOT read.

## 1. Portfolio Visualizer, Monte Carlo Simulation
URL: https://www.portfoliovisualizer.com/monte-carlo-simulation (input form only; the result view was not in the fetched text)
- Seen: the input form is grouped into labelled sections (Portfolio, Cashflows, Horizon, Return Model, Inflation, Rebalancing, Output Intervals). Pattern: group our inputs the same way (Asset, Model, Horizon, Risk), one section per concern.
- Seen: model-specific fields appear only for the chosen model (bootstrap block sizes, degrees of freedom for fat-tailed). Pattern: progressive disclosure; show only the fields the chosen engine uses.
- Seen: units are in the field, with "%" suffix, "th" suffix on percentile inputs, ".00" placeholder on currency. Pattern: units as input suffixes, never in a separate label.
- Seen: allocation rows have a Total (%) field plus Equal Weight, Normalize and Clear buttons. Pattern: give constrained inputs one-click fixers instead of validation errors.
- Seen: Output Intervals offers "Defaults or Custom" percentile lists. Pattern: sensible default percentiles, customisable on demand.
- Seen: the page is dense, form-first, with a terms modal in front. Counter-pattern: we keep results beside the inputs and skip the modal; show the disclaimer as a persistent footer line.

## 2. Vercel Geist design system
URLs: https://vercel.com/geist/colors, https://vercel.com/geist/typography, https://vercel.com/geist/slider
- Seen: 10 scales of 10 steps (100 to 1000) with fixed roles: 100-300 component backgrounds (default/hover/active), 400-600 borders (default/hover/active), 700-800 high-contrast background, 900 secondary text and icons, 1000 primary text. Pattern: adopt role-numbered scales so a token name states its job.
- Seen: two page backgrounds (Background 1 default, Background 2 "used sparingly"). Pattern: one page bg and one slightly offset surface for cards.
- Seen: a separate gray-alpha scale. Pattern: use alpha greys for overlays and hover so they work on any surface.
- Seen: type styles Heading 14 to 72, Label 12/13/14/16/18/20, Copy 13/14/16, plus Mono variants (Label 12/13/14 Mono, Copy 13 Mono). Pattern: a small named scale where Label 14 is the workhorse; we use 12, 13, 14, 16, 20, 24.
- Seen: Label 13 says to use tabular figures when showing numbers so spacing stays consistent. Pattern: `font-variant-numeric: tabular-nums` on every number.
- Seen (slider): use sliders for approximate input, pair with a numeric Input for precision, show live value beside the track in tabular numerals, snap to a sensible step, clamp to real limits. Pattern: slider + number field on every parameter.
- Seen (slider): an `onValueCommitted` variant acts only on release "for expensive updates". Pattern: live-preview cheap things on drag, run the simulation on commit.

## 3. Linear
URL: https://linear.app/now/how-we-redesigned-the-linear-ui
- Seen: themes generated in LCH (perceptually uniform) rather than HSL. Pattern: derive our greys and the accent in OKLCH/LCH so equal steps look equal in light and dark.
- Seen: theme reduced from 98 variables to 3 inputs (base colour, accent colour, contrast). Pattern: generate the palette from base + accent + contrast; do not hand-pick every token.
- Seen: they limited how much brand blue enters the calculation for a more neutral look. Pattern: keep the accent out of surfaces; accent is for focus, selection, and primary action only.
- Seen: text and neutral icons were made darker in light mode and lighter in dark mode for readability. Pattern: err toward higher text contrast for secondary text.
- Seen: Inter Display for headings, regular Inter for everything else. Pattern: one family, display cut only for large headings.
- Seen: work aimed at "reduce visual noise" and better hierarchy and density; labels, icons, buttons aligned vertically and horizontally. Pattern: tight alignment grid over decoration.

## 4. Stripe (Dashboard / Stripe Apps design guidance)
URL: https://docs.stripe.com/stripe-apps/design (the page covers app design rules, not a full dashboard style guide)
- Seen: custom styling is "intentionally limited" and colours per element are restricted because contrast is an accessibility matter. Pattern: a closed token set; components cannot take arbitrary colours.
- Seen: a single "app indicator" colour bar is the one place any brand colour is allowed. Pattern: exactly one expressive colour slot (our accent), everything else neutral.
- Seen: pages split into Details, List and Home surfaces; Home is "a quick overview ... routes users to core workflows". Pattern: our first screen = summary stat cards, details one click down.
- Seen: ContextView (side-by-side drawer) vs FocusView (blocking backdrop for start-to-finish tasks, default to the former). Pattern: inputs stay beside results (context); reserve modals for rare, long flows such as importing data.
- Seen: the default is the non-blocking view "when in doubt". Pattern: avoid modal dialogs for parameter edits.

## 5. TradingView (Lightweight Charts docs)
URLs: https://tradingview.github.io/lightweight-charts/tutorials/customization/crosshair, https://tradingview.github.io/lightweight-charts/tutorials/how_to/tooltips (the latter had moved; only search snippets were seen, not styling values)
- Seen (snippet): the library has no built-in tooltip; one is added by subscribing to crosshair movement. Pattern: tooltip is our own HTML panel driven by the hover x position, so we control layout and number formatting.
- Seen (snippet): crosshair is configured through chart options, and the tooltip example hides the horizontal line. Pattern: vertical-only crosshair for time series (a horizontal line adds noise on fan charts).
- Seen (snippet): a crosshair marker (dot on the series) is on by default, radius adjustable, border colour falls back to the series colour. Pattern: a dot on the median line at the hover x.
- Not verified: exact TradingView colours and fonts. I did not fetch them; do not copy values from this doc.

## 6. Robinhood
URLs: https://robinhood.com/us/en/support/articles/using-advanced-charts, https://www.robinhood.com/us/en/support/articles/accessibility-options/
- Seen: fixed range chips 1D, 1W, 1M, 3M, YTD, 1Y, 5Y, MAX. Pattern: horizon quick-chips (1Y, 3Y, 5Y, 10Y) plus a custom number field.
- Seen: default interval changes with range (1D is 5 or 10 min, 1M hourly, 3M and 1Y daily, 5Y weekly) and can be overridden. Pattern: sensible automatic resolution with manual override.
- Seen: long-press "scrubbing" shows detailed data for a point in time. Pattern: hover/drag scrub updates the stat readout live, then returns to the summary when the pointer leaves.
- Seen: Line vs Candlesticks toggle, double-tap resets to auto-scaling, y-axis can be dragged to rescale. Pattern: always offer a one-gesture reset to default view.
- Seen: an "Accessible colors" setting for red-green colour blindness plus light, dark, market-hours and system themes with a preview. Pattern: ship a colour-blind-safe mode for gain/loss and pair colour with sign (+/-) and arrows.
- Not verified: Robinhood's actual gain/loss hex values (sources disagreed; third-party only).

## 7. Bloomberg Terminal
URLs: https://www.bloomberg.com/company/stories/how-bloomberg-terminal-ux-designers-conceal-complexity (403, not read), https://www.techatbloomberg.com/blog/designing-the-terminal-for-color-accessibility/ (search snippets only)
- Seen (snippet): about 20,000 users are estimated to have colour vision deficiency; default red/down and green/up was hard to tell apart in a deuteranopia simulation. Pattern: never encode gain/loss by hue alone; use +/- signs, and choose a blue/orange-leaning pair for the colour-blind mode.
- Seen (snippet): alternate schemes exist for Deuteranopia and Protanomaly. Pattern: a one-click palette switch.
- Seen (snippet): Bloomberg stresses being "religiously consistent" and rolling out small incremental UI changes. Pattern: one component per job, same position every time; do not reshuffle layout between views.
- Not verified: Terminal density, black background and amber text are common knowledge but I did not see them on a fetched page, so I do not cite them.

## 8. Observable Plot
URLs attempted: https://observablehq.com/plot/features/marks, /plot/marks/tip, /plot/interactions/pointer (all HTTP 429)
- Not read. No claims are made from this source. Known from general experience only **(judgement)**: Plot defaults to light gridlines and a single tip mark following the pointer; verify at observablehq.com/plot before citing.

## Gaps
- Portfolio Visualizer result page, TradingView styling values, Bloomberg article body and all of Observable Plot were not retrievable. A second pass (browser pane) can fill these in if wanted.

# Synthesis

## Palette direction (judgement, informed by Geist role steps and Linear's generated-LCH approach)
Neutral grey with a faint cool tint, one slate-teal accent kept off large surfaces. Semantic colours are separate from the accent.

| Role | Light | Dark |
|---|---|---|
| bg (page) | #FAFAFA | #0B0C0E |
| surface (cards) | #FFFFFF | #131417 |
| surface-2 (hover/inset) | #F4F4F5 | #1A1B1F |
| border subtle | #E4E4E7 | #26272C |
| border strong | #D0D0D5 | #34363C |
| text-3 (muted) | #71717A | #8B8D95 |
| text-2 | #52525B | #B4B6BD |
| text-1 | #18181B | #ECECEE |
| accent | #3F6F8F (slate blue) | #6FA3C4 |
| accent-soft (selection bg) | #E6EEF3 | #1B2A35 |
| gain | #2F7D5B | #4FB08A |
| loss | #B24A4A | #D9706F |
| warning (ruin, risk) | #B7791F | #E0A240 |

- Why slate blue over teal: teal sits too close to the gain green and confuses meaning; a desaturated blue is distinct from green, red and amber.
- Why a separate amber for risk: probability of ruin must not read as "just another loss red"; amber with a warning icon signals caution, red stays for realised losses.
- Median line: text-1 grey (neutral) so it never competes with the accent band. Accent for selection, focus ring, primary button, and the percentile bands.
- Verify contrast with a script: text-2 on surface at 4.5:1 or better, text-3 at least 3:1 for large/secondary.
- Colour-blind mode: gain #2B6CB0 / loss #C2410C (blue/orange), plus always show sign and arrow. Do not rely on hue (Bloomberg and Robinhood both ship such a mode).

## Fonts
- Primary candidate: Inter (variable) with `font-feature-settings: "tnum", "cv11"`, used by Linear. Safe, great numerals, free.
- Alternative: Geist Sans plus Geist Mono (the Geist system defines Mono variants for labels). Slightly more technical feel; confirm the licence and package (`geist` on npm) before adopting.
- Alternative: IBM Plex Sans with IBM Plex Mono; more "research" character, wider.
- Recommendation: Inter for UI, JetBrains Mono or Geist Mono only for tickers, seeds, and code-like IDs. All numbers in tables and cards use `tabular-nums` (Geist guidance).

## Type scale (px, 1.2 ratio, 4 px line grid)
| Token | Size/line | Weight | Use |
|---|---|---|---|
| display | 28/36 | 600 | hero stat (median terminal value) |
| title | 20/28 | 600 | page and card titles |
| body | 14/20 | 400 | inputs, table cells (workhorse, like Geist Label 14) |
| label | 12/16 | 500 | field labels, axis titles, uppercase off |
| caption | 11/16 | 400 | footnotes, disclaimer, axis ticks |
Letter-spacing -0.01em on display and title only.

## Spacing and surfaces
- 4 px base, steps 4, 8, 12, 16, 24, 32, 48. Card padding 16 (24 for the main chart). Gap between cards 16.
- 1 px borders in border-subtle; radius 8 on cards, 6 on inputs; no shadow except a 0 1px 2px alpha .04 on popovers.
- Layout: left inputs panel 320 px fixed, main column fluid. Row 1 chart (min 420 px tall), row 2 stat cards (4 up, wrap to 2), row 3 table plus histogram (60/40). Sticky "Run" button at the bottom of the inputs panel.

## Chart styling rules (Plotly)
- Background transparent, `paper_bgcolor` and `plot_bgcolor` = surface. Font Inter 12, colour text-3.
- Gridlines: horizontal only, 1 px, colour border-subtle at full, no vertical grid; no zero-line except at 0% return. Axis lines off; ticks off; 4 to 6 ticks.
- Axis labels: y as compact currency ($1.2M), x as years or dates; units on the axis title only.
- Percentile bands: one accent hue, stepped opacity. 5 to 95 at 0.10, 25 to 75 at 0.22, 10 to 90 at 0.16 if shown; no band outlines. Median 2 px solid text-1; mean (if shown) 1 px dashed text-3. A few sample paths at 0.15 opacity in text-3 are optional (toggle).
- Reference lines: starting value as 1 px dashed border-strong; ruin threshold as 1 px dashed warning with an inline label.
- Crosshair: vertical line only (`hovermode: "x unified"`, spikes 1 px dashed border-strong, `spikesnap: "cursor"`), dot marker on median (TradingView-style marker).
- Tooltip: custom panel, surface bg, 1 px border, radius 6, 12 px text, one row per percentile in order (P95 down to P5), right-aligned tabular numbers, colour chip only for the median. Show the horizon label as header.
- Histogram: bars in accent at 0.55, bins tinted loss colour left of the start value only if the "ruin" overlay is on; mark median and P5 with thin lines.
- Reduced motion: respect `prefers-reduced-motion`; disable chart transitions then.
- Plotly config: `displaylogo: false`, hide most modebar buttons, keep download PNG and reset axes (one-gesture reset, as in Robinhood).

## Number formatting
- Money: $1,234 under $10k; $12.3k, $1.23M, $4.5B compact above, always with a consistent decimal count per column.
- Percent: 1 decimal (12.4%), probabilities 1 decimal, ruin under 0.1% shown as "<0.1%".
- Always show an explicit sign on returns (+8.2%, -3.1%) and use the real minus sign (U+2212) in tables; right-align and tabular figures.
- Missing values: "n/a" in text-3, never 0 or blank.

## Interaction patterns
- Slider plus number field on each numeric parameter: slider for approximate value, field for exact, both bound to one state; field commits on Enter or blur; clamp to min/max and snap to step; show units as suffix (Geist slider + PV suffix patterns).
- Debounce: cheap local previews (e.g. parameter summary text) update on drag; the simulation request starts 400 ms after the last change, or immediately on slider release / Enter. Cancel the in-flight request when a new one starts (AbortController).
- Never re-run on every keystroke; show a "Stale: inputs changed" chip on results until the new run lands.
- Animated number updates: tween stat card values over 300 ms ease-out with tabular figures so width does not jitter; skip the tween when `prefers-reduced-motion` is set or the change is under 0.5%.
- Chart updates: keep the old chart at 60% opacity with a 2 px accent progress line along its top while computing; swap to the new chart with a 200 ms fade, do not blank the plot.
- Loading: skeleton blocks matching the card and chart sizes, no spinners over the chart.
- Empty state: one muted sentence plus a primary "Run simulation" button and a sample-data link; sample data always carries a visible `SAMPLE` badge (project rule).
- Horizon chips (1Y, 3Y, 5Y, 10Y, custom) mirror Robinhood's range chips; segmented control for model (Normal, Student-t, GARCH, HMM).
- Hover scrub: moving over the chart updates a readout strip above the chart; leaving restores the summary.
- Errors: inline under the field in loss colour with an icon; engine/server errors as a non-blocking banner above the results, never a modal (Stripe's non-blocking default).
- Footer disclaimer line on every page: "Research and education tool. Not investment advice."
- Keyboard: Cmd/Ctrl+Enter runs; arrow keys step sliders (native behaviour preserved); focus ring 2 px accent at 2 px offset.
