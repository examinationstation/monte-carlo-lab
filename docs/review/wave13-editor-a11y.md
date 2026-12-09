# Wave 13 accessibility review (read-only editor)

Branch `wave13-design-system`, live app (Vite :5173, API :8000), Playwright with Edge, 1440x900 unless noted. No source edited. axe-core is not installed, so checks are manual: computed colours with alpha compositing on every visible text node, canvas pixel sampling of screenshots, accessibility snapshots, scripted keyboard runs. Scripts and screenshots: `scratchpad/a11y13/` (audit.cjs, kb*.cjs, px*.cjs, rm.cjs, zoom.cjs).

Scope covered: all 13 views in dark and light, Simulate and the views that read its run (Distribution, Compare, Convergence, Regime, History) after a run; reduced motion; 200% zoom (720x450 at DPR 2), 375 px, 320 px.

Overall: the shell is in good shape. No unnamed controls, no text below 4.5:1 except the Console rows below, every focus ring settled to the 2 px accent ring (6.7 to 7.0:1), dialogs and menus trap and return focus, reduced motion is clean. Findings are few and mostly in details.

## High

None.

## Medium

### M1. Section titles are not headings; heading order skips h2 (all views after a run)
- Views: Distribution, Convergence, Forecast, Simulate and any view using `Section`. Evidence: accessibility snapshot of Distribution shows `region "Distribution"` > `heading level 1` then `heading level 3` (chart cards). "Settings", "Key numbers", "Where paths end", "Density over time" appear visually but are absent from the tree. Simulate after a run: h1 then h3 Asset, Model, Scenario, Path fan, Final prices, Percentiles (no h2).
- Cause: `frontend/src/components/motion/Section.tsx:77-80` renders the title in `<span aria-hidden="true">`, and the `<section>` has no accessible name. Breaks design-system section 10 rule 4 ("Sections have aria-label and a visible heading").
- Fix: render the title as `<h2 id={`${id}-h`} ...>` (drop `aria-hidden`), and add `aria-labelledby={`${id}-h`}` on the `<section>` (only when `tab` is true). Keep icon `aria-hidden`. On Simulate, the aside group cards (`Asset`, `Model`, `Scenario`, h3) should be h2 via `level={2}` or the Card default, or sit under an h2 "Simulation inputs". Check e2e `getByRole('heading')` queries after.

### M2. Tab from the Ticker field loses focus (top bar)
- View: every view. Evidence: Tab order (kb2): `Ticker` combobox (index 7) then `activeElement === body` (index 8), then "Open command palette". Focus trace: focusout of the input with relatedTarget = a chip button (SPY/QQQ/AAPL...), which is unmounted at once.
- Cause: `frontend/src/components/SymbolPicker.tsx:105-108` `onBlur` calls `setOpen(false)` immediately, so the suggestion chips (the `aria-pressed` buttons, 28 px) that are the next tab stop vanish before they take focus. Keyboard users get a dead stop and cannot reach the chips.
- Fix: in `onBlur(e)` ignore moves into the popup: `if (e.relatedTarget && popupRef.current?.contains(e.relatedTarget as Node)) return`, and close on the popup's own `onBlur` when focus leaves both. Alternative: make chips `tabIndex={-1}` (arrow keys already drive the listbox) so Tab goes straight on.

### M3. Plotly modebar button focus ring is 1 px black (invisible in dark)
- View: Simulate (Path fan and Final prices cards), Distribution, Convergence (every Plotly card). Evidence: focused "Download plot as a PNG" has `outline: solid 1px rgb(0,0,0)`, offset 1px, on `#16181B`: about 1.1:1 in dark. Light is fine.
- Cause: Plotly's own CSS is not overridden; `theme.css:196-199` `:focus-visible` loses on specificity to `.js-plotly-plot .plotly .modebar-btn:focus`.
- Fix: add to `frontend/src/theme.css` (or `charts/plotTheme.ts` injected CSS): `.js-plotly-plot .modebar-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; border-radius: var(--radius-sm); }`. Also add a `tokens.test.ts`-style source guard if you want it kept.

### M4. Console view: log rows dimmed with inline opacity fail contrast
- View: Console (dark and light). Evidence: "Planned" chip 4.11:1 dark, 2.95:1 light; gate cell text 3.14:1 dark, 2.55:1 light (14 px, needs 4.5).
- Cause: `frontend/src/views/console/index.tsx:205` `style={{ opacity: isLogRow(w.wave) ? 0.6 : 1 }}` multiplies every text colour by 0.6.
- Fix: delete the opacity; mark log rows with a text label or italic and keep `text-ink-2`/`text-muted` (both pass). If a de-emphasis is wanted, use `text-muted` only (5.9:1 dark / 5.9:1 light on surface).

### M5. Touch and pointer targets below the 32 px rule and below WCAG 2.2 AA 24 px
- Evidence (measured): info "More information" buttons 20x20 (about 40 per Simulate/Compare page), range chips 1Y/3Y/5Y/10Y 24 px high, inline text links 18 to 20 px high (Home "Take the tour", "Open Run History", Intro links), intro range sliders 16 px high. Rule: design-system section 10 item 8 (32 px).
- Cause: `frontend/src/components/Tooltip.tsx:119` `size-5`; `frontend/src/components/Slider.tsx:281` `h-6`.
- Fix: InfoTip hit area to 32 px without changing the glyph: `size-8 -m-1.5` (negative margin) or an `::after { inset: -6px }` pseudo hit area; chips `h-8`; inline links `py-1.5 -my-1.5` or `inline-block min-h-8`.

### M6. "More information" is the accessible name of about 40 different buttons
- View: Simulate, Compare, Distribution, Forecast, Backtest, Optimiser. Evidence: tab order lists `More information` 20+ times in a row with no context; screen reader users hear it after each label but in a buttons list (rotor) they are indistinguishable. Some views already use "About X" (Forecast, Backtest).
- Fix: `Tooltip.tsx:113` default `label` stays, but Slider, Field and Card callers should pass `label={`About ${labelText}`}`; simplest, in `Slider.tsx`, `Inputs.tsx` Field and `Card.tsx` titleExtras, derive from the visible label.

### M7. Terminal price histogram has no text alternative tied to the chart
- View: Distribution (Terminal price distribution), Simulate (Final prices). Evidence: snapshot shows an unnamed `group` containing `img` nodes whose "names" are the scraped axis text ("500 1000 1500 0.0e+0 ..."). The density chart is better (an `img` with a full-sentence aria-label). The sr-only `summary` paragraph exists (`ChartCard.tsx:133`) but is not referenced by the plot container.
- Fix: in `usePlotly`/ChartCard, set `role="img"` plus `aria-labelledby={sumId}` on the plot host and `aria-hidden="true"` on Plotly's inner `svg.main-svg` elements; or at minimum `aria-describedby={sumId}`. Simulate Final prices already sits next to the percentile table, so only needs the same label.

## Low

### L1. Palette button: visible kbd hint always shown and spills out of the 36 px button
- View: every view at widths below 1280 (checked 375, 720, 1000). Evidence: kbd `display:flex` at 375/720/1000, right edge 8 px beyond the button; screenshot m375-simulate.png shows "Ctrl K" overlapping the theme button.
- Cause: `frontend/src/components/TopBar.tsx:490` `hidden ... min-[1280px]:inline-flex` loses to `inline-flex`/`flex` inside `KBD`. Fix: build the `KBD` constant without a display utility, or use `max-[1279px]:hidden`.
- Also `TopBar.tsx:483` `aria-label="Open command palette"` while the visible text is "Search" (WCAG 2.5.3 label in name). Fix: `aria-label="Search commands"`, or drop the aria-label when text is visible and keep it only under 1280 px.

### L2. Optimiser objective picker overflows at 375 and 320 px
- Evidence: horizontal scroll (scrollWidth 436 vs 375); buttons "Compound Annual Growth Rate" and "Deflated Sharpe Ratio" end at x=436.
- Cause: `frontend/src/components/Inputs.tsx:49` segmented control is `inline-flex max-w-full` with no wrap or scroll. Fix: add `flex-wrap` (and `w-fit`), or `overflow-x-auto` plus `scroll-snap`. Other views are clean at 200% zoom, 375 and 320 px; the hamburger dialog traps focus and Escape returns it to "Open menu".

### L3. Chatty or redundant live regions
- Distribution confidence slider: `frontend/src/views/distribution/index.tsx:96` `<output aria-live="polite">` re-announces on every arrow press; make it `aria-live="off"` (the slider already exposes its value) or debounce.
- Chart readout `charts/sim/SimChart.tsx:175` is polite and speaks all five percentiles per arrow press (intended; fine) but also changes on mouse hover; limit announcements to keyboard-driven updates (`aria-live` only while the chart has focus).
- Forecast/Backtest/Optimiser/Gallery/History/Console each keep a polite "Estimated 25.0 seconds" region (`ForecastForm.tsx:193`) mounted in hidden views; harmless but keep `aria-live` off until the form is visible.
- Good: run summary is a keyed `sr-only` polite paragraph, once per run; stat count-up is not animated under either motion setting I sampled.

### L4. Dialog background not inert
- Shortcut help dialog has `aria-modal="true"` and a correct trap, but header, nav and main are not `inert`/`aria-hidden` (checked by `closest`). Most screen readers honour `aria-modal`; for safety set `inert` on the app root while a dialog is open (`Dialog.tsx`).

### L5. Focus ring colour transitions
- Outline colour has the 0.15 s button transition, so a screenshot taken on focus can show an intermediate colour (observed `rgb(14,15,17)` on Run). Settled value is correct. Add `outline-color` to the `transition-property` exclusions (or `transition: none` on `:focus-visible`) so the ring is full strength on frame one.

### L6. Misc
- Page title per view is correct ("Path Fan · Omega Monte Carlo Lab"); `lang="en"`; skip link is the first tab stop and moves focus to `main#main-content` (works).
- `section[data-section]:focus-visible { outline: none }` (`theme.css:201`) replaces the ring with an inner style on the first child; verified acceptable.
- Disabled "Compare selected" in Run History is 2.5:1 dark / 2.7:1 light (disabled controls are exempt; matches the 0.45 opacity design). Placeholder text (`--text-3`) is distinguishable from disabled values.

## Verified passes (no action)

- Contrast: all visible text on all views and both themes >= 4.5:1 except M4. Control borders (rail, inputs) 3.8:1 dark and 3.4:1 light by pixel sampling. Median line on inner band 4.0:1 light, 3.1:1 dark (matches doc). Histogram bars 3.4 to 4.8:1. Accent focus ring 6.7 to 7.0:1.
- Names: no unnamed button, link, input, slider or radio on any view. Slider and spinbutton pairs both named (e.g. `slider "Horizon"` and `spinbutton "Horizon"`); Number of paths slider carries `aria-valuetext="10,000 paths"` over a 0 to 1000 log scale (good); horizon has "252 trading days".
- Keyboard: arrows move sliders (Horizon 252 to 254, Home 21, End 2520, no network call until the 3 s auto update debounce, then one run). Fan/Paths radiogroup is roving tabindex, arrows switch. Chart group: Right moves day by day, Home day 0, End last day, Escape returns to the end of horizon summary. Command palette: combobox with `aria-activedescendant`, Tab stays in the dialog, Escape closes and returns focus. Shortcuts dialog: trap and focus return. Nav menus: Enter opens, arrows work, Escape returns to the trigger. Tooltips: focus opens, Escape dismisses. Mobile menu dialog traps and returns focus.
- Landmarks: banner, nav "Views", main (named), complementary "Simulation inputs", footer. Tables have captions and `th scope` (Console has 3 small tables without captions, low).
- Reduced motion (`reduce`): no running animations idle, during a run, after a run or on navigation; `startViewTransition` called 0 times; all transition and animation durations 0; `scroll-behavior: auto`. With no preference: view transition 200 ms, skeleton pulse 1.2 s as designed.
- Zoom 200% and 375/320 px: no clipping or unreachable controls except L2 (L1 cosmetic).

## Re-review (after b7819bb)

Same scripts, live app, both themes where relevant. Scratch outputs in `scratchpad/a11y13/r2/`.

| Item | Status | Evidence |
|---|---|---|
| M1 section headings | FIXED | Distribution: h1, h2 Settings, Key numbers, Where paths end, Density over time, h3 chart cards. Same clean order on Compare, Convergence, History, Console. Simulate aside cards not re-checked for h2 (see N3). |
| M2 Ticker Tab | FIXED | Tab order: Ticker, SPY, QQQ, AAPL, NVDA, BTC/USD, ETH/USD, Search commands. No body stop; chips reachable. |
| M3 modebar focus ring | OPEN | `theme.css:201` rule exists but the computed outline on a focused `.modebar-btn` is still `1px solid rgb(0,0,0)` (`:focus-visible` true). Plotly's selector wins on specificity. Fix: `.js-plotly-plot .plotly .modebar-btn:focus-visible { outline: 2px solid var(--focus-ring) !important; outline-offset: 1px }`. D11 also not applied: Simulate fan and Final prices still show the modebar download button. |
| M4 Console opacity | FIXED | No low-contrast text on Console, dark or light. Only the disabled Compare selected remains (exempt). |
| M5 target size | FIXED | Info buttons `size-8` with negative margin (32 px); range chips `h-8`; Home has no target under 24 px. Left: Simulate "Auto update" switch row 286x20 and the brand link 101x25 (low). |
| M6 info names | FIXED | "About Symbol", "About Drift", "About Number of paths", "About Path fan", "About Value at risk (95%)". No "More information" left on Simulate. |
| M7 chart text alternative | PARTLY | Fan, Distribution and density plots: host `role="img"` with `aria-labelledby` to the sr-only summary, Plotly `svg.main-svg` `aria-hidden`. Simulate Final prices (`outcome-histogram`) plot host has no role or label (aria-hidden svgs, so it now exposes nothing at all). Wire the same `ChartCard` summary on `OutcomePanel`. |
| L1 kbd and palette name | FIXED | kbd `display:none` at 375, 720, 1000; button name "Search commands" (contains visible "Search"). |
| L2 Optimiser overflow | FIXED | scrollWidth equals clientWidth at 720 (200%), 375 and 320. All 13 views clean. |
| L3 live regions | FIXED | Confidence output `aria-live="off"`. Chart readout is sr-only when the chart is not focused, visible on keyboard focus, and `aria-live` is `off` during hover. Caveat: right after a run, before any focus, it measured visible (1022x20); it becomes sr-only after the first blur (low, N4). |
| L4 dialog inert | PARTLY | Root content is inert while a dialog is open (22 to 27 elements), dialog is not inert, Tab stays in (IN x6). But see N1. |
| L5 ring transition | FIXED | Run button `transition-property` no longer includes outline-color; ring is full accent. |
| L6 misc | PARTLY | Skip link, title, lang unchanged and fine. Console still has 2 of 3 visible tables without caption or label (low). |

Reduced motion re-run: no animations, 0 view transition calls, durations 0, `scroll-behavior: auto` (unchanged, pass). Zoom 200%, 375, 320: no horizontal overflow on any view.

### NEW issues

- N1 (HIGH, regression from L4): focus is not returned after closing a dialog. Shortcuts dialog (Escape or Close button) and the command palette (Escape, from the Search button or Ctrl+K) leave `document.activeElement` on BODY (the next Tab starts at "Skip to content") instead of the opener; verified at +50, +300 and +1000 ms. Mobile menu still returns to "Open menu". Cause: `components/Dialog.tsx:36-77`. The inert cleanup and the microtask `focus()` race (or the opener is still inert when `focus()` runs, which is a no-op). Fix: in the close path call `n.inert = false` first, then `opener.focus({preventScroll:true})` synchronously inside the same effect cleanup, or defer with `requestAnimationFrame` after cleanup; keep a fallback to `document.body.querySelector('[data-skip-target]')`. Add a test that `document.activeElement === opener` after Escape (the existing test passes in jsdom, which ignores inert).
- N2 (low): `Auto update` switch row is 20 px tall (below the 24 px WCAG 2.2 minimum and the 32 px rule); give the button `min-h-8`.
- N3 (low): not re-verified that the Simulate aside group cards (Asset, Model, Scenario) moved to h2; earlier audit still listed them as h3 after an h1.
- N4 (low): the sr-only chart readout is visible until the first blur after a run (see L3 caveat).

Open high or medium after this round: N1 (high), M3 (medium), M7 partial (Simulate Final prices, medium to low).
