# Wave 14 blind appeal review: reviewer r2 (finance / quant risk analyst)

Persona: risk analyst at an asset manager. I judge credibility, labelling, methodology cues and data density. Motion scores are inferred from static frames.

## Scorecard

| Letter | 1 First impression | 2 Colour | 3 Simplicity | 4 Interactivity | 5 Motion (inferred) | 6 Polish | 7 Credibility | 8 Mobile |
|---|---|---|---|---|---|---|---|---|
| A | 7 | 5 | 4 | 2 | 6 | 8 | 3 | 7 |
| B | 7 | 8 | 8 | 8 | 6 | 7 | 8 | 7 |
| C | 3 | 4 | 4 | 4 | 3 | 5 | 6 | 4 |
| D | 9 | 6 | 5 | 3 | 8 | 10 | 5 | 8 |
| E | 7 | 7 | 3 | 10 | 7 | 10 | 9 | 5 |
| F | 8 | 7 | 4 | 3 | 8 | 10 | 4 | 8 |
| G | 6 | 7 | 9 | 8 | 5 | 7 | 8 | 8 |

## A (dark cinematic brokerage landing page)
1. First impression: huge serif headline over a moody tunnel video and a lime "Get started" pill read instantly, but the lime promo bar competes for attention.
2. Colour: neon lime on near-black is loud and retail-casual, not calm or institutional.
3. Simplicity: the only task is "sign up"; there is nothing to run, and the sign-up path is clear but is not a simulation.
4. Interactivity: no controls beyond mega-menu nav and CTAs; the only chart is a monitor screenshot.
5. Motion (inferred): background video hero and a floating crypto icon imply autoplay and parallax.
6. Polish: crisp type, consistent buttons and spacing; feels like a real shipped consumer app.
7. Credibility: "up to $15K of stock" promo and "get started with as little as $1" read as marketing; a risk analyst sees no methodology or numbers.
8. Mobile: tidy hero with a sticky Sign up and hamburger, but the promo banner eats a lot of the fold.

## B (calm light/dark simulation lab)
1. First impression: plain headline "A calm way to see what might happen" and a live path-fan teaser with sliders is clear, but it is more utilitarian than striking.
2. Colour: muted slate-blue single accent with soft grey fan bands is calm and trustworthy in both themes; the red VaR and drawdown figures are the only warm notes.
3. Simplicity: Symbol, Engine, Drift, Volatility, Horizon in a left rail with the fan beside it and Ctrl+Enter to run is quick to grasp; engine and drift jargon needs a little knowledge.
4. Interactivity: sliders paired with numeric inputs, Fan/Paths toggle, 1Y/3Y/5Y/10Y chips, Save and expand, plus info icons on every label.
5. Motion (inferred): "New paths" button and slider-driven teaser imply live redraw; run time is shown as milliseconds, but no skeleton is visible.
6. Polish: consistent IBM-Plex-style type, tidy KPI cards, working dark mode; slightly sparse, and the header has a stray dot where an account control should be.
7. Credibility: the footer line "Source Yahoo Finance, 2,512 bars, engine GBM, 10,000 paths, seed 42" and the "Illustration, not market data" label are exactly the provenance cues I want; VaR 15.6% and median +14.4% against a 14.9% drift are internally consistent; the history shown covers only about 5 months against a 10-year bar count, which is a small oddity.
8. Mobile: "Edit inputs" summary card and stacked KPI cards work, but x-axis labels rotate diagonally and the chart is small.

## C (legacy portfolio Monte Carlo tool behind a user agreement modal)
1. First impression: a full-screen legal "User Agreement" modal with a checkbox hides the product, and the page behind looks like a dated form.
2. Colour: grey scrim, default-blue links and a purple button are inconsistent and dull.
3. Simplicity: the form behind the modal is a long list of fields (portfolio type, cashflows, withdrawal) that needs reading before use.
4. Interactivity: plain form inputs and a dropdown are visible; no chart or live feedback is seen.
5. Motion (inferred): modal gating and form posts suggest page reloads, with no sign of progressive states.
6. Polish: Bootstrap-era layout, a clipped title behind the modal and a stray cookie widget feel unfinished.
7. Credibility: the explicit disclaimers ("hypothetical", "not registered with any regulator") and the stated historical/forecast/statistical/parameterized return modes are genuinely quant-literate, though I can see no outputs.
8. Mobile: the modal fills the whole screen and the Continue button is crowded by a cookie badge.

## D (payments infrastructure marketing page)
1. First impression: huge gradient ribbon over a confident headline and a purple CTA is best-in-class marketing polish.
2. Colour: the vivid orange/pink/purple gradient is attractive but is not calm or finance-serious.
3. Simplicity: "Get started" is obvious, but there is no analytical task to perform.
4. Interactivity: expandable cards, a chat widget and a "Sign up with Google" button, but nothing exploratory.
5. Motion (inferred): the ticking "Global GDP running on Stripe" figure (a different value in each frame) and the animated gradient show live motion.
6. Polish: flawless typography, logo strip and product mockups; the most shipped-looking site in the set.
7. Credibility: brand logos and a live counter build trust in the company, but the mockup numbers ($5.46, 1,977,998,797 tokens) are illustrative and no methodology is exposed.
8. Mobile: clean hero and stacked cards, but the gradient clashes with the headline text, which is partly lost over the stripes.

## E (professional charting terminal)
1. First impression: a dense candlestick chart with a watchlist and a key-stats pane looks like a real desk tool, though it is busy.
2. Colour: standard green/red candles and a restrained neutral chrome are familiar and unfussy; the pink "Get primary feed" badge is the jarring spot.
3. Simplicity: powerful, but a newcomer faces toolbars, drawing tools and indicators with no guided "run" flow.
4. Interactivity: best in class, with crosshair, drawing tools, timeframe chips, replay, alerts and live-updating quotes.
5. Motion (inferred): live-ticking SPX/NDQ values and a countdown on the price tag (02:39:20) show real streaming.
6. Polish: pixel-tight, mature, completely consistent; a faint tooltip overlap by the YTD chip is the only flaw.
7. Credibility: real SPY OHLC, exchange label, "Indicative data" and "Market open" flags, and volume and AUM stats are exactly what I trust; there is no forecasting methodology, but it is not claiming any.
8. Mobile: chart-first layout works, but the left tool column consumes much of the 390px width and the header is truncated.

## F (dark product-development software landing page)
1. First impression: a bold two-line headline over an in-product screenshot looks premium and uncluttered.
2. Colour: near-black with grey text is restrained and sophisticated, though low contrast on secondary copy and an empty top third.
3. Simplicity: a Sign up button is obvious, but the page does not help me do any finance task.
4. Interactivity: the screenshot shows a live "Thinking..." agent panel, but the page itself offers little to explore.
5. Motion (inferred): the "Thinking..." state and timestamps in the mock imply an animated product demo.
6. Polish: excellent type, spacing and logo strip; feels like a flagship SaaS site.
7. Credibility: customer logos help, but this is an issue tracker with no quantitative content, so it is neutral at best for a risk analyst.
8. Mobile: well-composed hero and a sticky Log in / Sign up, with a screenshot that remains legible.

## G (retirement Monte Carlo calculator, light and dark)
1. First impression: a two-pane Configuration and Results layout with big bold percentages is immediately useful, though plain.
2. Colour: neutral greys with green histogram bars and blue info banner are soft and readable; the multi-colour emoji icons on each metric cut against the calm.
3. Simplicity: a user sees 60 / 30 / $1,000,000 / 40,000 and a 97.4% Success Rate within seconds, the clearest "inputs to result" flow here.
4. Interactivity: "Hover chart for details. Click and drag to select a range", Histogram/Table toggle, Share/Export, and per-card menus invite exploration.
5. Motion (inferred): no skeletons visible, but the instant recalculation implied by the single-page layout is plausible; there is little visible choreography.
6. Polish: tidy cards and a good dark theme, held back by emoji headings and a slightly generic look.
7. Credibility: counts like "150 out of 154", full distribution stats (median, mean, SD, # of $0 portfolios) and the note "first-year dollars, adjusted for inflation" show rigorous labelling; only 154 historical paths and ending-value stats are shown but nothing hidden.
8. Mobile: Configuration/Results segmented switch, big touch targets and stacked cards give the best phone ergonomics here.

## Step 2: subject is letter B (scores above unchanged)

### 5 biggest weaknesses vs the best-scoring letters
1. Thin data density and no "headline answer" (E, G do better). G puts a big 97.4% Success Rate with "150 out of 154" beside the inputs, and E shows a full OHLC chart with watchlist and key stats in one view. B's home page is a toy teaser and its simulate page shows four KPI cards below the fold.
2. History stub makes the fan feel decorative (E does better). E shows about six months of real daily candles with a crosshair and volume. B shows a short grey line before the fan and the x-axis starts Jul 2026, while the footer says 2,512 bars. A quant wants to see the fit window.
3. No distribution or table view of results (G does better). G has a histogram with "hover for details, drag to select a range", a Histogram/Table toggle, and a stats table (median, mean, SD, min, max, count of ruin). B shows fan bands only, with no terminal-value histogram or percentile table on first view.
4. Weak first-impression identity (D, F do better). D has a confident gradient hero and F a full product screenshot with a bold headline. B has a plain headline, a tiny logo and a header with a stray dot where an account control should be.
5. Mobile chart is cramped (G does better). G uses a Configuration/Results segmented switch and large touch targets. B's mobile fan is small with diagonal-rotated axis labels and an "Edit inputs" card that repeats text.

### 5 concrete fixes, ranked by impact for a quant persona
1. Show a terminal-value histogram and percentile table (5/25/50/75/95, mean, SD, probability of loss) directly under the fan, with hover and range-select like G.
2. Extend the historical segment to a visible calibration window (for example 2-3 years) and label the fitted drift, volatility and window in the chart subtitle, so the fan is clearly anchored to real data like E.
3. Add a one-line verdict above the KPI cards (for example "Median end price $824.99, 77.2% chance of gain, 95% VaR 15.6%") and define VaR and drawdown horizon in the label.
4. Fix the header (remove the stray dot or label it, add a visible logo wordmark) and give the home hero a stronger single anchor, such as a live preview of the fan with a labelled CTA.
5. On mobile, use a Inputs/Results segmented switch, horizontal axis labels (fewer ticks), and a larger chart with tap-to-read values.
