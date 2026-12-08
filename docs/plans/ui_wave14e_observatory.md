# Wave 14e: "Observatory" restyle and research dashboard opener (user request, 2026-12-08)

The user asked, mid Wave 14: "add a research grade data dashboard for my site as the opener and use this type of dashboard as a reference for the full ui". Reference image: `docs/design-ref/observatory-reference.jpg` (a dark space-mission dashboard). This supersedes the harbor palette choice for the look; the blind palette result stays recorded in DECISIONS.md as history. All Wave 14 rules still hold: UI only, no backend change, same-seed regression, tokens only, AA in light and dark, reduced motion, no invented numbers, "Research and education tool. Not investment advice." stays visible.

## What to take from the reference (and what not)

Take:
- **Dark first.** Near-black warm ground (not blue-black), panels a step lighter, separated by 1 px hairlines rather than floating cards: the page is a grid of panels with shared borders, outer frame with a soft large radius.
- **One warm metallic accent:** muted bronze/gold, used for the primary button fill, active markers, small section-title glyphs, the chart's main series and status highlights. Everything else is warm greys.
- **Editorial display type:** very large, light weight (300) headings with tight tracking, one word optionally in a dimmer tone ("Cassini Deep **Dive**"). IBM Plex Sans variable supports 300; no new font packages.
- **Eyebrows:** tiny uppercase labels with wide tracking (11 px, 0.12em) above values and sections ("LIVE NOW", "DISTANCE", "SIGNAL STRENGTH"); a small bronze glyph before panel titles.
- **Data rows:** list rows with an icon tile, name, muted subtitle, right-aligned tabular value and a small status dot (green ok, amber warning, muted idle).
- **Metric triplets** separated by hairline vertical rules (label above, value below), and a sparkline "telemetry" panel with gradient fill under a thin bronze line and a highlighted peak marker.
- **Pills and chips:** small outlined uppercase chips ("SATURN ORBIT • REAL TIME"); a rounded search pill in the top bar; round icon buttons.
- **Light mode:** a warm ivory counterpart with the same structure and a darker bronze accent meeting AA.

Do not take: photographic imagery (we have no licensed images; our hero image is real data: the simulated fan), avatars or account UI (the app has no accounts), invented telemetry. Every number on the dashboard comes from an API response or code that ran on it, and SAMPLE data stays labelled.

## Dashboard opener (the root URL)

The root URL `#/` and the Home nav item open the dashboard (view id stays `home`, label "Dashboard"). Welcome/intro stays reachable (a link on the dashboard and in the palette). Layout at 1440 px mirrors the reference's three columns plus a bottom row; it stacks on mobile in a sensible order (headline, hero chart, metrics, watchlist, rest).

1. **Left column, headline panel:** eyebrow "LIVE DATA" with a status dot (from `/health`); display heading "Monte Carlo **Lab**"-style or the focus asset ("SPY Path **Fan**"); chips "DAILY BARS • SOURCE YAHOO" from the data response; one sentence; primary bronze button "Run simulation" (to `#/simulate?run=1`) and a round save/bookmark icon button only if it does something (otherwise omit). Below: a "Latest run" row from `/runs` (most recent run: symbol, engine, time; links to it) and a "Model status" block: engines available (count from `/engines`), forecast models (count from `/models`), API status; then a metric triplet for the focus asset: last close, 1 year realised volatility, max drawdown (computed client-side from `/data`).
2. **Centre hero:** a large, real simulated fan for the focus asset (default SPY, seed 42, the app's defaults) rendered with the existing fan figure in a dark full-bleed panel, median and bands in bronze, history in warm grey; small carousel dots to switch the focus asset among the watchlist (each switch fetches/simulates that symbol; cache results).
3. **Right column:** "Featured study" card (links to Forecast Lab or Backtest Studio with one honest sentence, no fake numbers), and a **Watchlist** panel ("Assets", View all): 4 to 6 symbols (SPY, QQQ, GLD, TLT, BTC-USD as available) with last close, 1 year return and a status dot for data freshness, all from `/data`.
4. **Bottom row:** "Distribution of outcomes" (histogram of the hero run's final prices, compact), "Explore" list of lab sections with counts that are real (engines, models, strategies from `/backtest/strategies`, saved runs from `/runs`), and a "Volatility telemetry" panel: rolling 21 day realised volatility of the focus asset as a sparkline with gradient fill, header triplet (current vol, 1 year average, peak) computed from `/data`.

Loading: skeletons per panel; errors per panel (one failed endpoint never blanks the page). Motion: staggered panel reveal on load, count-up on metrics, fan draws in; all off under reduced motion.

## Whole-UI restyle

Apply the same language everywhere: top bar like the reference (star-like glyph plus wordmark at left, nav, search pill, round icon buttons, no avatar), view headers with eyebrow plus light display title, panels with hairline borders, eyebrow labels on stat cards, bronze primary buttons, charts on dark panels with warm grey grids. Gain green and loss red stay semantic and must stay distinct from bronze (hue separation test >= 40 degrees).

## Also in this round (editor findings)

From `docs/review/wave14-editor-code.md`, `wave14-editor-a11y.md`, `wave14-editor-design.md`: fix every blocker and major, and the minors that are cheap. Owners are listed in `docs/plans/wave14.json` wave 14e.
