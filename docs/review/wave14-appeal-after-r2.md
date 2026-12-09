# Wave 14 blind appeal review, round 2 (persona: risk analyst at an asset manager)

Scale 1 to 10. Motion is inferred from static frames. Judged on 8 products, A to H, from 64 screenshots.

| Letter | 1 First impression | 2 Colour | 3 Simplicity | 4 Interactivity | 5 Motion (inferred) | 6 Realism/polish | 7 Credibility | 8 Mobile |
|---|---|---|---|---|---|---|---|---|
| A | 7 | 6 | 7 | 7 | 5 | 7 | 8 | 6 |
| B | 7 | 6 | 5 | 9 | 6 | 9 | 8 | 6 |
| C | 7 | 5 | 3 | 3 | 7 | 9 | 4 | 7 |
| D | 8 | 7 | 4 | 5 | 7 | 9 | 5 | 7 |
| E | 6 | 7 | 8 | 7 | 6 | 7 | 8 | 7 |
| F | 3 | 4 | 2 | 4 | 3 | 6 | 6 | 3 |
| G | 9 | 8 | 7 | 8 | 7 | 8 | 9 | 8 |
| H | 7 | 5 | 3 | 4 | 6 | 9 | 4 | 8 |

## A (retirement calculator, config left, results right)
1. First impression: clean two-pane layout, config on the left and a card grid of outcomes on the right, but the emoji-led card titles and the dismissible welcome banner feel casual.
2. Colour: neutral greys with one green histogram and blue links; calm and legible, but nothing distinctive.
3. Simplicity: Timeline, Portfolio and Withdrawal sections are plain labelled inputs and the headline "97.4%, 150 out of 154" appears at once.
4. Interactivity: Overview/Simulations tabs, Share and Export, a histogram/table toggle and a "Hover chart for details. Click and drag to select a range" hint show real exploration.
5. Motion (inferred): no skeletons or transitions visible; only a static layout, so I assume ordinary re-render on input change.
6. Realism/polish: consistent card spacing, kebab menus on each card and a proper summary-stats table (median, std dev, # of $0 portfolios) read as shipped.
7. Credibility: every rate shows its numerator and denominator, the inflation basis is stated ("first-year dollars"), and the sample count (154 historical sequences) is visible; weakened only by false-precision cents on $2,639,603.68.
8. Mobile: a Configuration/Results segmented switch works, but it opens on a long config form with the result a tab away.

## B (full charting terminal with watchlist)
1. First impression: dense candlestick chart plus watchlist, details pane and toolbar; instantly reads as a professional market terminal.
2. Colour: white canvas with conventional green/red candles; familiar and functional, with a pink "Get primary feed" chip and a purple news card as small distractions.
3. Simplicity: one chart on one symbol is easy, but dozens of toolbar icons and panels overwhelm a newcomer.
4. Interactivity: drawing tools, indicators, replay, alerts, timeframe buttons (1D to All), and a live crosshair-style last price label with countdown (02:39:01) show the deepest interactivity here.
5. Motion (inferred): the ticking clock and prices differ between frames (723.37, 723.40, 723.43), so live updates are evident; tooltips ("Year to day in 1 day intervals") imply hover transitions.
6. Realism/polish: pixel-tight, every control labelled with tooltips, volume pane, OHLC header; the most mature product in the set.
7. Credibility: the "Indicative data" tag and a "Get primary feed" prompt are honest labelling; OHLC values, volume and AUM are exactly what I expect on a quote page.
8. Mobile: chart and drawing toolbar survive at 390 px, but the title truncates ("SPDR S&P 500 ETF TRU...") and the top bar is clipped ("Indi").

## C (brokerage marketing homepage)
1. First impression: cinematic hero with a large serif "Trade all in one place" and a lime CTA; striking, but it is a consumer pitch, not an analytical tool.
2. Colour: black with neon lime accent; high-contrast and energetic rather than calm or institutional.
3. Simplicity: there is nothing to run; the task is "Get started" (sign-up), and the product value is not explained on screen.
4. Interactivity: mega-menu nav and CTAs only; no data to explore in the visible frames.
5. Motion (inferred): the hero differs between frames (figure standing versus walking), so it is a video background, plus floating lime icons; motion is rich.
6. Realism/polish: very high production quality, tidy banner, nav and legal footnote ("Stocks & funds offered through...").
7. Credibility: the monitor mockup shows tiny, unreadable charts and "up to $15K of stock" promo copy; for a risk analyst nothing here is verifiable.
8. Mobile: well adapted, with a compact header, large CTA and readable hero; the lime promo bar stays sticky and costs vertical space.

## D (product-development tool marketing page)
1. First impression: oversized sans headline and a near-black canvas with a faint product window; confident and restrained.
2. Colour: monochrome greys with white type; calm and premium, a touch cold, with no accent to guide the eye.
3. Simplicity: the message is clear, but there is no task for me to try; I can only read about the product.
4. Interactivity: only nav and Sign up are visible; the product mock (issue, activity feed, "Thinking...") is a static picture.
5. Motion (inferred): the "Thinking..." agent panel, timestamps like "just now" and a stage-lit glow imply animated staging.
6. Realism/polish: typographic hierarchy, logo strip (OpenAI, Vercel, Figma) and mono-spaced caption are best-in-class marketing polish.
7. Credibility: the product frame is convincing, but there are no metrics or methodology; irrelevant to number-trust, so only middling.
8. Mobile: single-column, readable headline and stacked cards with a hamburger; the product mock is cropped but fine.

## E (simulation lab, earlier layout)
1. First impression: a plain, centred headline "A calm way to see what might happen" and a small path-fan demo; tidy but sparse and generic.
2. Colour: steel-blue accent on neutral light or dark; calm and trustworthy, a little flat.
3. Simplicity: "Run a first simulation", then Path Fan with Drift, Volatility and Horizon inputs and four KPI cards; the main task is fast to find.
4. Interactivity: live volatility/drift sliders with "New paths" on the home page, Fan/Paths toggle, Save and expand, and Ctrl+Enter hints.
5. Motion (inferred): the demo fan implies animated path generation; no skeleton states are visible.
6. Realism/polish: the engine label, "Research only" badge and footer "Source Yahoo Finance, 2,512 bars, seed 42, 173 milliseconds" are credible; the forecast fan does look slightly bare, and a stray "·" in the header looks unfinished.
7. Credibility: very good labelling: "Illustration, not market data" on the demo, plus source, bar count, path count and seed on the real chart; but the VaR card (15.6%) and "Chance of a gain 77.2%" have no definitions visible without hover.
8. Mobile: a compact "Edit inputs" summary card above the chart is smart, though rotated x-axis labels are cramped.

## F (portfolio simulator behind a legal modal)
1. First impression: a full-screen "User Agreement" modal with seven dense bullets blocks the entire product in every frame; the page behind is cropped at "Monte Carlo Simula".
2. Colour: grey scrim, default Bootstrap-style purple Continue button and blue links; not calm, with dark and light modes that look identical.
3. Simplicity: I must read, tick "I Agree" and continue before seeing anything; behind it is a long form of text fields.
4. Interactivity: only a checkbox and a button are reachable; the form behind (Initial Amount, Cashflows dropdown) looks plain.
5. Motion (inferred): none visible; a static modal and no skeletons.
6. Realism/polish: a legacy-looking page with cut-off headings and a floating cookie icon overlapping the modal on mobile.
7. Credibility: the disclosure copy is thorough and honest ("hypothetical", compensation disclosure, not registered), which a compliance person respects, but no results are visible to trust.
8. Mobile: the modal is taller than the viewport, the scroll frame shows the Continue button half-covered by the cookie icon.

## G (dark bronze research dashboard and simulator)
1. First impression: a bento-style dashboard with a large glowing path fan, a "Live data" tag and a five-asset panel; it looks like a real quant research terminal.
2. Colour: warm bronze or gold on near-black, with a matching cream light mode; distinctive, restrained, and not harsh, though red and green deltas use standard tones.
3. Simplicity: one "Run simulation" button, a one-sentence verdict ("In 77 of 100 simulated paths SPY ends higher...") and an Outcome spread histogram make the result readable at a glance.
4. Interactivity: Fan/Paths/Histogram tabs, Conservative/Balanced/Aggressive outlook, horizon chips, Save scenario, Compare toggle, Copy link, Export, Ctrl K search and a carousel of dots.
5. Motion (inferred): carousel dots, a "just now" run stamp and a pulsing "Live data" marker imply transitions; no frame proves it.
6. Realism/polish: percentile labels directly on the fan (95th $1,121, median $830, 5th $612), small-caps section labels and consistent tags feel shipped; one empty gap above "Last close" in the glance panel.
7. Credibility: best labelling in the set: "A scenario, not a forecast", "Research only", "Daily bars, source yfinance", "Fitted on 2,513 daily bars, 8 Dec 2016 to 8 Dec 2026, drift 15.0%, vol 18.2%", plus engine, path count and seed; the 5th/median/95th table matches the fan.
8. Mobile: Inputs/Results switch, a full verdict sentence and large tap targets; the dashboard stack is tidy though tall.

## H (payments infrastructure marketing page)
1. First impression: a flowing multicolour ribbon over an oversized headline; visually memorable.
2. Colour: saturated orange, pink and purple gradient over white; lively, but the headline text overlaps the ribbon and loses contrast ("grow your revenue").
3. Simplicity: Get started and Sign up with Google are clear, but there is no task to run and no quantitative output.
4. Interactivity: expandable product cards, mega-menu and a live chat widget ("5 sales reps available") imply engagement.
5. Motion (inferred): the "Global GDP running on Stripe: 1.76296061%" counter differs in every frame (…048%, …054%, …067%), so it ticks live; the ribbon is likely animated.
6. Realism/polish: product illustrations (terminal, checkout, usage meter chart) are crisp and convincing; extremely polished.
7. Credibility: a ticking GDP percentage with nine decimals is decorative, not auditable, and the usage chart (1,977,998,797 tokens) is an unsourced illustration; fine for marketing, not for risk analysis.
8. Mobile: the headline is cleanly resized and the CTAs are full width, but the ribbon cuts through "infrastructure" and the card previews are cropped.

## Round 2: G (updated build)

Re-opened all 8 G images. The only visible change is on the Dashboard frames: a "Look ahead 3 months / 1 year / 3 years" segmented control and the plain-language verdict sentence now sit directly above the dashboard fan. The Simulate-page (scroll) frames are unchanged. Original scores above are untouched.

| Letter | 1 First impression | 2 Colour | 3 Simplicity | 4 Interactivity | 5 Motion (inferred) | 6 Realism/polish | 7 Credibility | 8 Mobile |
|---|---|---|---|---|---|---|---|---|
| G | 9 | 8 | 8 | 8 | 7 | 8 | 9 | 8 |

1. First impression: same (9); the opener is still the bronze bento with the glowing fan, and the added verdict line makes it read slightly more finished but does not change the first read.
2. Colour: same (8); palette, light and dark modes are unchanged.
3. Simplicity: up 1 (7 to 8); the headline answer ("In 77 of 100 simulated paths...") is now on the landing dashboard, so a new user gets the result without opening Simulate.
4. Interactivity: same (8); the 3 months / 1 year / 3 years control is a real addition, but it only offsets that the dashboard fan still has no hover or range selection visible, and B remains deeper.
5. Motion (inferred): same (7); the new selected-segment state implies a transition, but no frame shows one.
6. Realism/polish: same (8); the control and sentence are tidy, but the "Last close" glance panel still has an empty gap above it and the chart caption is still a bare footer line.
7. Credibility: same (9); the verdict reuses the same labelled figures, but the dashboard version lacks the "Fitted on 2,513 daily bars... drift 15.0%, vol 18.2%" caption that the Simulate page carries.
8. Mobile: same (8); the verdict and Look ahead control fit cleanly at 390 px, though they push the fan chart further below the fold.
