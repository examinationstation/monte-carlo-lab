# Wave 10 brief: "Atrium" UI remake

The user's request, in their words: "completely remake [the UI], don't include any side bars, have certain drop downs or labels for each section, and additionally make a gallery for any graphs and prediction tables made. Make it hyper realistic and a lot of design, for example use other popular and customer appealing sites, and make it very welcoming. Don't include any underscores or dashes, have full and complete words. Don't include any simple boxes or anything, make it unique."

Wave 10 replaces the Wave 8/9 look. **Backend behaviour stays exactly the same**: this is a frontend-only wave.

## Hard rules (carried over; every one still applies)

- Never edit `backend/`. `src/api/*`, `src/api/types.ts` and `src/state/resultStore.ts` are read-only.
- Keep every feature, route (`#/simulate` etc.), test intent, SAMPLE badge and "not investment advice" notice.
- Keep the Alt+digit shortcuts, Ctrl+K, `?`, Esc, the Plotly privacy config, lazy Plotly, and the bundle budget (entry ≤ 300 kB gzip).
- Every number shown comes from code that ran. Decorative art never contains axes, numbers or labels.
- Keep the WebGL lessons: one 2D canvas for the backdrop (never WebGL), release GPU resources when hidden, no new permanent WebGL contexts.
- Keep the Wave 9 lessons:
  - Overlays (menus, fullscreen, lightbox) render through a portal on `body`.
  - Never leave `transform` or `filter` on an ancestor after an animation (`animation-fill-mode: backwards`).
  - Test with motion on.
  - Contrast is measured on real pixels.
- Request bodies sent to the API must be byte-for-byte what Wave 9 sends for the same inputs.
- Edit only the files you own (`docs/plans/wave10.json`).
- Write files with the Write/Edit tools only. No `git commit`, no `git push`, no `npm install`. framer-motion and lucide-react are already installed; nothing new may be added.

## 1. Words: no underscores, no dashes, full words

This is a user requirement, so it gets a test. **No visible text** may contain:
- an underscore;
- a hyphen between letters (`walk-forward`, `jump-diffusion`, `out-of-sample`, `e2e`);
- an en dash or em dash;
- a spaced hyphen (`a - b`).

"Visible text" means:
- page text;
- `<option>` text;
- button and tooltip text;
- placeholders;
- `aria-label`s and `title`s;
- Plotly titles, axis titles, legend names and hover templates;
- gallery captions.

How to comply:
- **Display names:** `src/lib/words.ts` (shell-owned) is the single dictionary from API ids to full-word names. It covers every engine, forecast model, strategy, backtest mode, metric, run kind, run status, parameter name and data source. It also has a fallback, `plainWords(id)`, for unknown ids: split on `_`/`-`, then turn it into a sentence. Views delete their local label maps and import from it. Examples:
  - `gbm` → "Geometric Brownian Motion"
  - `merton` → "Merton Jump Diffusion"
  - `gjr_garch` → "Asymmetric GARCH (Glosten, Jagannathan and Runkle)", or a shorter full-word name you choose
  - `bootstrap_block` → "Block Bootstrap"
  - `random_walk` → "Random Walk"
  - `sma_cross` → "Moving Average Crossover"
  - `rsi_mr` → "Relative Strength Mean Reversion"
  - `momentum_12_1` → "Twelve Month Momentum"
  - `walk_forward` → "Walk Forward"
  - `purged_kfold` → "Purged Cross Validation"
  - `deflated_sharpe` → "Deflated Sharpe Ratio"
  - `adj_close` → "adjusted close"
- **Abbreviations:** spell out the jargon a newcomer meets on a label:
  - VaR → "Value at Risk"
  - CVaR → "Expected Shortfall"
  - OOS → "out of sample"
  - DSR → "Deflated Sharpe Ratio"
  - PBO → "Probability of Backtest Overfitting"
  - P(up) → "Chance of a gain"
  - QMC → "Quasi Monte Carlo"

  Model family names that are proper names (GARCH, Heston, Merton, ARIMA, LSTM) may stay, ideally with a plain subtitle.
- **Numbers and dates:**
  - Negative numbers use the true minus sign `−` (U+2212), never a hyphen. Plotly already does this; set `separators` where needed.
  - Ranges read "$618.12 to $951.96".
  - Dates read "25 November 2026", or "25 Nov 2026" in tight spots. Never `2026-11-25` or ISO timestamps.
  - Use `fmtDate`/`fmtRange` in words.ts.
- **Tickers:** a ticker the user typed is data (`BRK-B`, `BTC-USD`). Show it as typed: tickers are the one exception, and the test allow-lists `/[A-Z]{1,5}[-.][A-Z]{1,4}/`. The placeholder text itself must not contain a dash: write "for example SPY, Apple or Bitcoin".
- **Editable JSON:** the `param_grid (JSON)` textarea is replaced by a structured grid editor, one row per parameter with a list of values. It must build the same JSON request.
- **Console:** it renders repository docs. Pass the displayed text through `plainWords` sanitising (underscore and hyphen between letters → space, dash → comma, ISO date → long date) at render time only.

## 2. Navigation: no sidebar, a top bar with dropdowns

Delete the sidebar and the mobile side drawer entirely. Replace them with a **floating glass top navigation**, inspired by Apple, Stripe and Airbnb. It is a pill-shaped bar centred near the top, with:
- the brand mark on the left;
- the section **dropdowns**: **Simulate**, **Predict**, **Strategy**, **Workspace**, plus direct links **Home** and **Gallery**;
- the ticker picker, the theme switch and the command palette button on the right.

Each dropdown opens a **mega menu panel** (Stripe style). It has:
- a group label and a one-line description of the group;
- a card for each view: icon, full name and its one-line question;
- a small decorative art preview in the group's colour.

Menu behaviour:
- It opens on hover (with a delay) and on click, and closes on Esc and on outside click.
- It is fully keyboard operable: `aria-expanded`, `aria-controls`, roving arrows, focus returns to the trigger.
- It is rendered through a portal.
- The active section and view are highlighted, with a sliding indicator (`layoutId`).
- Alt+digit shortcuts are shown in each item.

Other navigation pieces:
- **Labels for each section:**
  - Every page starts with an eyebrow label giving its group name (for example "Predict").
  - Every page section has a visible label tab (see §4).
  - The page's sections are listed in a "Jump to" **dropdown** in the page header. This replaces the Wave 9 dot rail: no rails or side columns of any kind.
- **Below 900 px:** a menu button opens a full-screen glass sheet that slides down from the top, never from the side. Groups are accordion sections inside it.
- On scroll the bar compacts. The scroll progress line becomes the bar's bottom edge.

## 3. Gallery (new view, `#/gallery`)

"A gallery for any graphs and prediction tables made." Everything is frontend-only and stored in the browser (IndexedDB, with an in-memory fallback when IndexedDB is missing, as in jsdom). It never calls the backend.

**Collection is automatic:**
- Every chart drawn from a result goes into the gallery: every `ChartCard` whose plot finishes drawing, deduplicated by a content key.
- So does every **prediction or results table**: forecast leaderboard, engine compare table, backtest metrics, optimiser top trials, diagnostics, convergence table, regime table.
- The Home showcase terrain and the empty-state previews are excluded (`collect={false}`).
- Capture happens in idle time and never blocks a render.

**Item contents:**
- title, view, ticker, time and SAMPLE flag;
- for charts, the full Plotly figure JSON (data and layout), plus a PNG thumbnail made with `Plotly.toImage` for 2D figures;
- 3D figures get no thumbnail (a toImage call would create a WebGL context). They get a seeded art cover with a "3D" mark instead;
- for tables, the columns and rows exactly as shown, already formatted.

**Limits:** at most 150 unpinned items; the oldest unpinned items are evicted first. **Saved** (pinned) items are never evicted. Each `ChartCard` and table card also has a visible "Saved to gallery" / "Save" control (a pin), and a toast confirms the save.

**Gallery page:**
- Header: a welcoming hero, total counts, and filter chips for All, Charts, Prediction tables, Saved, and by view and ticker. A search box. Sort by newest or oldest.
- A **masonry** layout of tiles: thumbnails for charts, a styled mini table for tables, a tilt on hover, and a caption with the full-word title, view and long date.
- Clicking a tile opens a **lightbox** (portal) that:
  - renders the stored figure live with Plotly (3D included, with one WebGL context at a time, purged on close);
  - shows tables in full;
  - steps to the next and previous item with the arrow keys;
  - has buttons to download a PNG (charts) or CSV (tables), pin or unpin, delete (with confirmation), and "Open the view".
- Bulk actions: "Clear unsaved items" (with confirmation).
- Empty state: a friendly line and buttons to the main views.

The gallery API (`src/gallery/store.ts`) is fixed. A stub with the final signatures exists before the wave starts:

```ts
addToGallery(c: GalleryCapture, opts?: { pin?: boolean }): Promise<GalleryItem | null> // dedupe by contentKey; returns the existing item if present
removeFromGallery(id: string): Promise<void>
setPinned(id: string, pinned: boolean): Promise<void>
clearUnpinned(): Promise<number>
useGalleryItems(): { items: GalleryItem[]; ready: boolean }   // newest first, live updates
useGalleryCount(): number
isInGallery(contentKey: string): boolean                      // sync, from the live cache
galleryContentKey(c: GalleryCapture): string                   // stable hash of title + view + data
```

## 4. Look: "Atrium". Welcoming, hyperreal and unique, with no plain boxes

This direction is inspired by well-loved consumer sites: Apple's product pages (big confident type, product shots under studio light), Stripe (gradient mesh light, mega menus), Airbnb (warmth, friendly rounded shapes, category chips) and Linear (crisp detail). It must not copy any of them.

**Palette:** warm and welcoming, not the cold cyan of Wave 8/9.
- Dark theme: deep "night sky" indigo with warm sunrise accents (amber, coral, rose, violet), plus a teal for gains.
- Light theme: warm porcelain with soft daylight.
- Gains, losses and warnings keep clear semantic colours.
- Every text pair passes AA on real pixels (the real-pixel contrast test stays).

**Materials (hyperreal):**
- Panels are **thick frosted glass plates** with:
  - a bevelled edge (a two-tone gradient border, light on the top-left and dark on the bottom-right);
  - inner refraction light;
  - a **contact shadow** plus an ambient shadow;
  - film grain;
  - the pointer sheen.
- Accents include brushed metal (a conic gradient) on primary controls and soft caustic light spots that drift.
- Buttons are tactile: they press down 1 px with an inner shadow, primaries glow, and the ripple stays.

**No simple boxes. The shape language is the "label tab" plate:**
- Each section is a glass plate with a **raised label tab** on its top edge: a folder-tab notch shaped with an SVG/clip-path, carrying the section's icon and full-word name. These are the "labels for each section".
- Plates use asymmetric radii (large on one diagonal, small on the other) and one chamfered corner.
- Stat tiles are **glass coins or lozenges**, not rectangles. Charts sit in a **display frame** with a bezel and a soft screen glow.
- Tables are **ledger sheets**: alternating rows printed on glass, a sticky header and a ruler edge.
- Forms are "control decks" with recessed input wells.
- Nothing in the app is a plain bordered rectangle.

**Imagery:**
- **Home hero:** a hyperreal **"product shot"** drawn in a 2D canvas or SVG (no external images). A glass orb or crystal holds the live probability terrain, or sits beside it, with studio lighting, a reflection on a glossy floor and a soft caustic.
- Each group has its own art scene in its colour, shared by the menu previews and page hero bands.
- Keep the 2D-canvas backdrop (aurora and stars), retuned to the warm palette, with its rules: ≤ 30 fps, DPR ≤ 1.5, paused when hidden, static under reduced motion.
- No external images, fonts or CDNs.

**Welcoming:**
- Home greets the user by time of day ("Good evening") without any name.
- A friendly line says what the lab does.
- Three large "Start here" journeys (Explore a forecast, Test a strategy, Compare models), each a tall illustrated card.
- A "Your gallery" strip shows the latest items.
- Recent runs and three key live numbers are shown with full-word labels.
- Microcopy is warm and short. Empty states invite the user to act ("Try Apple over one year").

**Motion:** keep the Wave 9 motion kit. Reveal on scroll, tilt, magnetic buttons, view transitions and smooth scroll all stay, and reduced motion turns them off. Page sections reveal with a stagger. The "Jump to" dropdown scrolls smoothly.

**Concise:** keep Wave 9's brevity. Use Advanced disclosures (restyled as drawers that slide open inside the plate), one-line questions and InfoTips for long help.

## 5. Tests and checks every builder runs

- `npx tsc --noEmit -p tsconfig.app.json` and your vitest folders.
- Update tests whose markup changed, but keep their intent. Every removed assertion needs a replacement.
- The shell adds e2e checks for:
  - **no underscores or dashes** in visible text across all 12 views, dark and light, Advanced open, after one simulation, and with the gallery holding items;
  - no sidebar element (`nav` landmark inside a vertical column wider than 0 at x < 300 px);
  - mega menu keyboard and hover behaviour;
  - the mobile sheet;
  - the gallery: auto capture, pin, lightbox, delete, CSV and PNG download, and survival across a reload.

## Return (per `agents/builder.md`)

- **Result:** files, components and APIs added.
- **Verified:** real tsc, vitest and build output, plus anything you checked in a real browser (servers on :8000 and :5173; use Playwright with `channel: 'msedge'` from `frontend/`).
- **Doubts.**
