# Appeal review (Wave 14)

Blind, persona-based review of Omega Lab against six reference sites, run before Wave 14 builds anything. The "after" scorecard is added at the end of Wave 14.

## Method

- **Sites:** ours, plus 6 references:
  - Portfolio Visualizer (Monte Carlo page)
  - FI Calc (Monte Carlo retirement calculator)
  - TradingView (SPY chart)
  - Robinhood, Stripe and Linear (home pages)
- **Captures:**
  - Each site: 8 viewport images, light and dark, desktop 1440×900 and mobile 390×844, a top frame plus one more frame.
  - Ours: the first-visit home page plus Simulate after a default SPY run (seed 42), framed the same way.
  - Scripts: `frontend/scripts/wave14/refshots.mjs` and `appealshots.mjs`.
  - Cookie banners were declined where a decline button existed. Terms prompts were not accepted.
- **Reviewers:** 4 independent agents that built none of the UI:
  - r1, a first-time visitor (student or casual investor)
  - r2, a finance or quant user
  - r3, a design critic
  - r4, a phone-first user
- **Blinding:**
  - Each reviewer saw the sites as letters A to G, in its own random order. Our letter was E, B, A and A for the four reviewers.
  - Scores were written and returned first. Only then was each reviewer told which letter was the subject, for the weaknesses and fixes step.
  - No reviewer saw another reviewer's scores.
- **Scorecard:** 8 categories, scored 1 to 10, with a one-line reason pointing at something on screen. Full reports: `docs/review/wave14-appeal-r1.md` to `r4.md`.

### Limits (read before trusting the numbers)

- **Motion and interactivity are inferred from still frames.** Every reviewer marked motion as inferred. These two categories reward visible cues, such as skeletons, tooltips and "drag to select" hints, not real behaviour.
- **Portfolio Visualizer is under-scored.** A full-screen "User Agreement" modal covers it, and we did not accept the terms. Its real tool was never seen.
- **Robinhood, Stripe and Linear are marketing pages, not simulators.** They score low on simplicity and interactivity by design and high on polish. Read their numbers as a polish and first-impression benchmark only.
- **Several references rendered the same in light and dark**, because they ignore the colour scheme request. Reviewers noted this.
- **Brand cues** (logos, layouts) may have let reviewers guess some references. Ours carries no known brand.

## Before scorecard (mean of 4 reviewers)

| Site | First impression | Colour | Simplicity | Interactivity | Motion | Polish | Credibility | Mobile | Mean |
|---|---|---|---|---|---|---|---|---|---|
| **Omega Lab (ours, Wave 13)** | **7.2** | **8.0** | **8.0** | **8.2** | **5.8** | **7.0** | **8.0** | **7.5** | **7.47** |
| Portfolio Visualizer | 3.0 | 3.8 | 3.5 | 3.5 | 2.5 | 4.8 | 5.8 | 3.0 | 3.72 |
| FI Calc | 6.2 | 6.8 | 8.2 | 7.8 | 4.8 | 7.0 | 8.0 | 7.5 | 7.03 |
| TradingView | 6.8 | 6.2 | 4.0 | 9.2 | 7.0 | 9.5 | 8.8 | 6.0 | 7.19 |
| Robinhood | 8.0 | 6.0 | 4.2 | 3.2 | 7.2 | 8.8 | 5.8 | 7.8 | 6.38 |
| Stripe | 8.8 | 7.2 | 4.0 | 4.5 | 8.2 | 9.5 | 7.2 | 8.0 | 7.19 |
| Linear | 8.2 | 7.0 | 4.0 | 4.2 | 7.5 | 9.8 | 6.2 | 7.8 | 6.84 |
| Competitor average | 6.8 | 6.2 | 4.7 | 5.4 | 6.2 | 8.2 | 7.0 | 6.7 | 6.39 |
| Best competitor | 8.8 | 7.2 | 8.2 | 9.2 | 8.2 | 9.8 | 8.8 | 8.0 | |

Our scores were steady across reviewers:

| Reviewer | First impression | Colour | Simplicity | Interactivity | Motion | Polish | Credibility | Mobile |
|---|---|---|---|---|---|---|---|---|
| r1 | 8 | 8 | 9 | 9 | 6 | 7 | 8 | 8 |
| r2 | 7 | 8 | 8 | 8 | 6 | 7 | 8 | 7 |
| r3 | 7 | 8 | 7 | 8 | 6 | 7 | 8 | 7 |
| r4 | 7 | 8 | 8 | 8 | 5 | 7 | 8 | 8 |

## Where we lose, and why

| Category | Ours | Leader | Gap | Why (from the reviewers) |
|---|---|---|---|---|
| Polish | 7.0 | Linear 9.8, Stripe and TradingView 9.5 | −2.8 | The page is flat grey with a narrow 720 px home column. The header is crowded: a stray dot, "API ok", a SPY box and Ctrl K search sit in one row at about 13 px. The logo is a tiny glyph, the surfaces have no depth, and KPI cards are 40% empty. |
| Motion | 5.8 | Stripe 8.2 | −2.4 | There is no visible running state, skeleton or progress cue. A run is evidenced only by "183 milliseconds" in the footer text. |
| First impression | 7.2 | Stripe 8.8 | −1.6 | The hero is small and lacks drama: a 48 px heading on flat grey and a faint, pale fan in a grey box with empty margins. Two CTAs of equal weight compete. |
| Interactivity | 8.2 | TradingView 9.2 | −1.0 | Nothing on screen hints at hover or crosshair. There is no "drag to select" cue and no percentile tooltip. |
| Credibility | 8.0 | TradingView 8.8 | −0.8 | The history stub is short: the fan starts at Jul 2026 although 2,512 bars were fitted. The fit window and parameters are not labelled on the chart. The red VaR and drawdown numbers have no context line. |
| Mobile | 7.5 | Stripe 8.0 | −0.5 | Results sit below the fold, and the x-axis labels are rotated and collide. Header icons are about 36 px, and inputs hide behind "Edit inputs". |

We already lead on colour (8.0 vs 7.2 best), match or lead on simplicity (8.0 vs FI Calc 8.2), and have the best mean overall (7.47 vs 7.19).

So the job is not to fix a broken product. It is to close the polish, motion and first-impression gaps without losing the calm colour and the simplicity reviewers liked.

## Top 10 fixes, ranked by impact on user appeal

Ranking weighs how many reviewers raised the fix, the size of the category gap it closes, and how many categories it moves.

1. **Run-state choreography.** A skeleton fan while computing, then paths and bands draw in, then KPI numbers count up, with a brief "Simulating 10,000 paths" state.
   - Raised by: all 4.
   - Moves: Motion, Polish, Interactivity.
2. **Declutter the header.** Remove the stray dot, move "API ok" out of the main row, and merge the symbol box with Search into one command field. Add a real wordmark, set nav at 14 px and 500 weight, and give 44 px hit areas.
   - Raised by: all 4.
   - Moves: Polish, First impression, Mobile.
3. **Plain-English answer first.** A one-line verdict above the KPIs ("In 77 of 100 simulated years SPY ends higher; median $824.99"). Each KPI card gets a meaning line, and VaR and drawdown get context instead of bare red numbers.
   - Raised by: r1, r2, r3.
   - Moves: Simplicity, Credibility, Polish.
4. **A hero with presence.** A wider layout (about 1100 px) and a larger headline. A live, full-width fan that reacts to the sliders and to hover. One primary CTA, "Run a first simulation", landing on a pre-filled result; "Enter the lab" becomes a text link.
   - Raised by: r1, r3, r4.
   - Moves: First impression, Simplicity.
5. **Results above the fold on mobile.** A sticky result summary, an Inputs/Results segmented switch, and inline sliders instead of "Edit inputs".
   - Raised by: r2, r4, r1.
   - Moves: Mobile, Simplicity.
6. **Visible chart interaction.**
   - A crosshair with a percentile tooltip.
   - Labelled band edges at the right margin.
   - A hint line ("Hover for values, drag to zoom, double-click to reset").
   - Drag to zoom.
   - Raised by: r1, r2, r3.
   - Moves: Interactivity, Credibility.
7. **Mobile chart.** Taller (about 320 px) and full bleed, with horizontal short date labels and fewer ticks.
   - Raised by: all 4.
   - Moves: Mobile, Polish.
8. **Depth and warmth.** Layered soft shadows, a warmer neutral ground, and richer KPI cards: a 32 px number, a meaning line, a divider and a muted delta chip. The colour stays calm. We test 2 to 3 warmer palette options on reviewers and keep the winner, because colour is already our strongest category.
   - Raised by: r3, r1.
   - Moves: Polish, First impression.
9. **Show the fit window.** A longer visible history before the fan (the data the run already used), with the fitted drift, volatility and window in the chart subtitle. This is display only; no maths changes.
   - Raised by: r2.
   - Moves: Credibility.
10. **Bring the distribution forward.** The histogram and percentile table already exist below the fold. Surface a compact version next to the fan, add bar hover, and click a bar to highlight the paths that ended in that range.
    - Raised by: r2, r1.
    - Moves: Interactivity, Credibility, Simplicity.

The user's Wave 14 spec also adds:

- presets (Conservative, Balanced, Aggressive)
- progressive disclosure
- view morphs (paths, fan, histogram)
- path hover highlight
- compare mode
- a shareable URL
- keyboard shortcuts for run, reset and toggle view
- a favicon and social preview image

These are planned alongside the top 10.

## After scorecard

Same four personas, same 8 categories, same 1 to 10 scale. Each reviewer got a fresh folder with new random letters A to H: the six competitors, the old version (Wave 13) and the new version (Wave 14). Nobody was told which letter was which. Reports: `docs/review/wave14-appeal-after-r1.md` to `-r4.md`.

### Round 1 (Observatory restyle and research dashboard)

| Site | First impression | Colour | Simplicity | Interactivity | Motion | Polish | Credibility | Mobile | Mean |
|---|---|---|---|---|---|---|---|---|---|
| Ours, new | 8.5 | 8.5 | 7.0 | 8.0 | 7.0 | 8.0 | 8.2 | 7.8 | 7.88 |
| Ours, old | 6.5 | 6.8 | 7.8 | 7.5 | 6.2 | 6.8 | 7.5 | 7.2 | 7.03 |
| Competitor average | 6.6 | 5.9 | 4.7 | 5.8 | 5.8 | 8.1 | 6.9 | 6.4 | 6.28 |
| Best competitor | 8.2 | 7.0 | 8.0 | 8.8 | 7.2 | 9.2 | 8.5 | 8.0 | |

The new version lost on Simplicity (7.0 against 7.8). All four reviewers gave the same reason. The old opener let you try two sliders on the home page. The new dashboard only offered a button, and on phones the status rows pushed the chart below the fold.

### Fix between rounds

- The dashboard hero gained a "Look ahead" control (3 months, 1 year, 3 years). Choosing one re-runs the real simulation (GBM, 10,000 paths, seed 42) over that horizon.
- The plain English verdict ("In 77 of 100 simulated paths SPY ends higher after 1 year...") now sits above the chart, using the same `verdictText` as the simulator.
- "Run simulation" carries the symbol and horizon into the simulator, which then shows the same numbers.
- On phones, "Latest run" and "Model status" move to their own panel below the watchlist, so the first screen is the button, the control, the verdict and the chart.

### Round 2 (same reviewers re-scored only the updated letter; earlier scores were not changed)

| Site | First impression | Colour | Simplicity | Interactivity | Motion | Polish | Credibility | Mobile | Mean |
|---|---|---|---|---|---|---|---|---|---|
| **Ours, new** | **8.5** | **8.5** | **8.0** | **8.2** | **7.0** | **8.0** | **8.2** | **8.0** | **8.06** |
| Ours, old | 6.5 | 6.8 | 7.8 | 7.5 | 6.2 | 6.8 | 7.5 | 7.2 | 7.03 |
| Competitor average | 6.6 | 5.9 | 4.7 | 5.8 | 5.8 | 8.1 | 6.9 | 6.4 | 6.28 |
| Best competitor | 8.2 | 7.0 | 8.0 | 8.8 | 7.2 | 9.2 | 8.5 | 8.0 | |

Per reviewer, new version, round 2: r1 9 9 8 9 7 8 8 8; r2 9 8 8 8 7 8 9 8; r3 8 8 8 8 7 8 8 8; r4 8 9 8 8 7 8 8 8.

**Result against the goal**
- New beats old in every category (smallest margin: Simplicity, +0.2; largest: First impression, +2.0).
- New beats the competitor average on appeal (First impression +1.9, Colour +2.6), Simplicity (+3.3) and Interactivity (+2.4).
- New has the highest mean of the 8 sites (8.06; the best competitor is 7.00).
- Still behind: Polish against the marketing sites (8.0 against 9.2). Motion (7.0) is only inferred from stills, so reviewers held it at 7. Interactivity is still below the best charting terminal (8.2 against 8.8).

**Limits of round 2:** the reviewers knew one letter had been updated, which may bias them toward a change. Two of the four also raised no score beyond Simplicity, and one held Mobile at 8 because the chart labels are small on phones.
