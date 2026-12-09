# Omega Lab design system (Observatory, Wave 14e; earlier: Wave 13 "Plain Ledger", Wave 14 "harbor")

The single source for how the lab looks and moves. A research instrument in the language of `docs/design-ref/observatory-reference.jpg`: dark first, a warm near-black ground, panels one step lighter and separated by 1 px hairlines, one muted bronze accent, warm grey text steps, light-weight editorial display type, tiny tracked eyebrows. Semantic gain/loss/warning colours, IBM Plex type, short calm motion. No purple, no decorative gradients (the one exception is the `--spark-fill` token under telemetry sparklines), no glow, no glass, no 3D. Direction: `docs/plans/ui_wave14e_observatory.md`.

Implementation home: `frontend/src/theme.css` (tokens, `@theme` aliases, base classes), `frontend/src/charts/plotTheme.ts` (chart theme), `frontend/src/lib/format.ts` (numbers), `frontend/src/components/**` (kit). Builder contracts: `docs/plans/ui_wave13_brief.md`.

Research inputs: `docs/design-research.md` (Geist role steps, Linear neutral theme, Stripe closed token set, TradingView vertical crosshair, Robinhood range chips and scrub). Values below are final; where they differ from the research synthesis, this file wins.

---

## 1. Colour tokens

Every colour is a CSS custom property in `theme.css`. Dark stays the default (`:root, :root[data-theme="dark"]`), light overrides under `:root[data-theme="light"]`. **Wave 14e:** one palette, "Observatory" (see 1.10), replaced harbor; the hex values in the tables of 1.1 to 1.8 are harbor history, `theme.css` and 1.10 hold the current ones. Components and charts never contain hex, `rgb()` or named colours; they use a token, a Tailwind alias of a token, or `withAlpha(token, a)` in chart code. The only hex allowed outside `theme.css` is the `FALLBACK` object in `plotTheme.ts` (jsdom/SSR), which mirrors the dark values here.

### 1.1 Neutrals (surfaces, borders, text)

| Token | Role | Light | Dark |
|---|---|---|---|
| `--bg` | page ground (also carries the paper texture, 1.6) | `#F4F0E8` | `#16140F` |
| `--surface` | cards, panels, inputs, popovers | `#FBF9F4` | `#1F1D17` |
| `--surface-raised` | KPI cards and the hero chart panel (Wave 14) | `#FFFEFB` | `#26241D` |
| `--surface-2` | hover, inset, table header, selected row, segmented track, skeleton | `#EBE7DC` | `#2B2921` |
| `--border` | divider hairline, table rows (decorative, no contrast need) | `#DCD6C8` | `#3B382E` |
| `--border-soft` | card border, about half the contrast of `--border` (Wave 14) | `#E8E3D8` | `#2E2C24` |
| `--border-strong` | hover border, crosshair, start reference line, table rule | `#C5BEAE` | `#4D4A3E` |
| `--control-border` | input, select, slider track, checkbox outline (UI boundary, 3:1) | `#8A8068` | `#86806F` |
| `--text-3` | muted: captions, axis ticks, units, help, placeholders | `#62594A` | `#AEA792` |
| `--text-2` | secondary: labels, table body, descriptions | `#4A4337` | `#D0C9B5` |
| `--text-1` | primary: headings, values, body | `#1F1B13` | `#F5F1E6` |

The neutrals are warm sand and cream (red at least equal to blue in every neutral). The light canvas `#F4F0E8` is deliberately only slightly yellow (saturation under 0.12, hue about 40 degrees).

Popovers use `--surface` and differ from cards only by `--shadow-3`, not by colour. (The legacy `--elevated` alias was removed in 13c.)

### 1.2 Accent (primary action, focus, selection)

| Token | Role | Light | Dark |
|---|---|---|---|
| `--accent` | primary button fill, focus ring, selected tab marker, link text, slider thumb and filled track | `#1C6A96` | `#64B0E0` |
| `--accent-hover` | primary button hover and pressed | `#155378` | `#86C2E8` |
| `--on-accent` | text and icons on `--accent` | `#FFFFFF` | `#16140F` |
| `--accent-soft` | selected row or option background, active nav pill | `#E0ECF4` | `#1A2733` |
| `--focus-ring` | `= var(--accent)` | | |

Accent is never a page, card or header background and never a decoration. In charts it is the data hue of the percentile fan and the main series (owner rule: median may be grey or accent; we use accent).

### 1.3 Semantic

| Token | Role | Light | Dark |
|---|---|---|---|
| `--gain` | positive return, P(up), gain bars | `#1B7A45` | `#4CB86E` |
| `--loss` | negative return, VaR/CVaR, loss bars, inline field errors | `#B23B3B` | `#E07A72` |
| `--warning` | probability of ruin, stop touch, risk notices, SAMPLE badge | `#9A5800` | `#E3A24A` |
| `--gain-soft` | gain chip background | `#E4F0E6` | `#17281D` |
| `--loss-soft` | loss chip and error banner background | `#F7E7E4` | `#2E1B18` |
| `--warning-soft` | warning chip and notice background | `#F8EEDB` | `#2C2314` |

Colour is never the only signal: values carry a sign (`+`, `−`), risk carries a warning icon, gain/loss chips carry an arrow icon. The legacy names (`--up`, `--down`, `--warn`, `--info`, `--text-dim`, `--elevated`) were removed in Wave 13c; use the tokens above.

### 1.4 Categorical (multi series: engines, assets, regimes, models)

Index meanings stay stable (c3 good, c4 caution, c5 neutral blue, c6 bad). No purple, pink or violet.

| Token | Hue | Light | Dark |
|---|---|---|---|
| `--c1` | sea blue (= accent) | `#1C6A96` | `#64B0E0` |
| `--c2` | teal (the former accent) | `#1A6679` | `#5FB3C6` |
| `--c3` | pure green (= gain) | `#1B7A45` | `#4CB86E` |
| `--c4` | amber (= warning) | `#9A5800` | `#E3A24A` |
| `--c5` | grey blue | `#5C7A99` | `#9DB4CC` |
| `--c6` | red (= loss) | `#B23B3B` | `#E07A72` |
| `--c7` | sand brown | `#7D6B4F` | `#C4AD84` |
| `--c8` | warm grey (= text-3) | `#62594A` | `#AEA792` |

With more than four series, also vary dash (`solid`, `dot`, `dash`, `longdash`) so lines differ without colour.

### 1.5 Chart data tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--band-tail-alpha` | `0.06` | `0.13` | p1 to p99 band (optional, off by default) |
| `--band-outer-alpha` | `0.12` | `0.26` | p5 to p25 and p75 to p95 regions (dark raised from 0.16 to 0.26 and tail from 0.08 to 0.13 after the palette test, so the outer bands read clearly) |
| `--band-inner-alpha` | `0.33` | `0.38` | p25 to p75 region (dark lowered from 0.41 in Wave 14 so the median keeps 3:1 on the raised surface) |
| `--path-alpha` | `0.14` | `0.18` | individual paths, colour `--text-2` (many overlapping paths, not single marks; the median carries the 3:1 requirement) |
| `--hist-bar-alpha` | `0.75` | `0.75` | histogram bars, colour `--text-3` |
| `--hist-below-alpha` | `0.75` | `0.75` | bars at or below start, colour `--loss` |
| `--hist-above-alpha` | `0.80` | `0.80` | bars at or above target, colour `--gain` |
| `--grid` | `= var(--border)` | | horizontal gridlines |

All bands use the hue `--accent`. Median p50 is a 2 px solid `--accent` line. Where Plotly supports it (`supportsFillGradient()`), `bandFill(tokens, level)` in `charts/sim/fanFigure.ts` adds a vertical `fillgradient` from 70% of the band alpha to the full alpha, so a band never exceeds the alpha the contrast tests measure. This Plotly attribute is the only gradient in the product (the CSS gradient ban stands).

### 1.6 Depth (Wave 14), scrim, texture

Dark shadows are darker and tighter, light shadows softer and wider. No glass, no blur backdrop, no glow, no neon.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--shadow-1` | `0 1px 1px rgb(31 27 19 / 0.05), 0 2px 8px rgb(31 27 19 / 0.06)` | `0 1px 1px rgb(0 0 0 / 0.40), 0 2px 8px rgb(0 0 0 / 0.28)` | resting card (contact shadow plus soft ambient shadow) |
| `--shadow-2` | `0 1px 2px rgb(31 27 19 / 0.06), 0 6px 18px rgb(31 27 19 / 0.09)` | `0 1px 2px rgb(0 0 0 / 0.45), 0 6px 16px rgb(0 0 0 / 0.38)` | hover or raised |
| `--shadow-3` | `0 2px 6px rgb(31 27 19 / 0.08), 0 14px 32px rgb(31 27 19 / 0.14)` | `0 2px 4px rgb(0 0 0 / 0.40), 0 12px 28px rgb(0 0 0 / 0.50)` | popovers, dialogs, sticky bars |
| `--shadow-pop` | `var(--shadow-3)` | `var(--shadow-3)` | alias kept for existing callers |
| `--scrim` (dialog backdrop) | `rgb(31 27 19 / 0.40)` | `rgb(0 0 0 / 0.60)` | |
| `--border-soft`, `--surface-raised` | see 1.1 | | card border; KPI cards and the hero chart panel |
| `--surface-texture` | SVG `feTurbulence` noise data URI, black grain | the same, white grain | `background-image` on `body` and `.texture` only; `none` under `forced-colors` |
| `--texture-opacity` | `0.04` | `0.04` | the opacity baked into the URI; never raise it above 0.04 |

Elevation by role: `.card` is `--surface`, 1 px `--border-soft`, `--shadow-1`; `.card-raised` is `--surface-raised` and `--shadow-2`; `.card-interactive` and `.hover-lift` rise 1 px to `--shadow-2` on hover (fine pointers only); floating layers (menus, popovers, tooltips, dialogs, toasts, the sticky summary) take `--shadow-3`. The texture is noise, not a gradient.

### 1.7 Removed tokens

`--accent-1`, `--accent-2`, `--accent-3`, `--btn-from`, `--btn-to`, `--on-btn`, `--grad`, `--btn-grad`, `--mesh-a`, `--mesh-b`, `--sheen`, `--glow`, `--glass*`, `--screen-bg`, `--panel`, `--panel-border`, `--wash*`. (Wave 14 reintroduces `--shadow-1` and `--shadow-2` with new values; see 1.6.) Wave 13a keeps `--accent-1` and `--panel*` as aliases of the new tokens so not yet migrated views compile; Wave 13c deletes them and the Tailwind names `cyan` and `violet`.

### 1.8 Measured contrast (WCAG 2.x relative luminance)

Computed with the formula of `plotTheme.contrastRatio`. Requirement: 4.5:1 body text, 3:1 large text, UI boundaries and chart marks. The table gives the Wave 13 measurements of the colours that did not change (semantic and categorical tokens, accent); for the Wave 14 neutrals (text-1 on bg 16.11 light and 16.41 dark, text-2 on surface 9.85 and 9.81, text-3 on bg 6.19 and 7.09, text-3 on surface-2 5.81 and 5.90, control-border on surface 3.82 and 4.06) and for the harbor colours, `tests/shell/tokens.test.ts` is the authority: it asserts every pair here, plus the same text pairs on `--surface-raised`, in light and dark.

| Pair | Light | Dark | Need |
|---|---|---|---|
| text-1 on bg | 16.59 | 16.37 | 4.5 |
| text-1 on surface | 17.76 | 15.18 | 4.5 |
| text-2 on surface | 8.80 | 9.71 | 4.5 |
| text-2 on surface-2 | 7.85 | 8.92 | 4.5 |
| text-3 on bg | 5.49 | 6.94 | 4.5 |
| text-3 on surface | 5.88 | 6.44 | 4.5 |
| text-3 on surface-2 | 5.25 | 5.92 | 4.5 |
| accent on surface | 6.72 | 6.99 | 4.5 |
| accent on bg | 6.28 | 7.54 | 4.5 |
| accent on accent-soft | 5.80 | 5.96 | 4.5 |
| on-accent on accent | 6.72 | 7.54 | 4.5 |
| on-accent on accent-hover | 8.70 | 9.41 | 4.5 |
| gain on surface / bg | 5.32 / 4.97 | 6.86 / 7.40 | 4.5 |
| loss on surface / bg | 5.86 / 5.48 | 6.10 / 6.57 | 4.5 |
| warning on surface / bg | 5.57 / 5.20 | 8.07 / 8.71 | 4.5 |
| gain on gain-soft | 4.63 | 6.04 | 4.5 |
| loss on loss-soft | 4.98 | 5.67 | 4.5 |
| warning on warning-soft | 4.94 | 7.18 | 4.5 |
| control-border on surface / bg | 3.43 / 3.21 | 3.82 / 4.12 | 3 |
| focus ring (accent) on surface | 6.72 | 6.99 | 3 |
| c2 / c5 / c7 / c8 on surface | 4.62 / 4.47 / 5.14 / 5.88 | 7.41 / 8.33 / 7.83 / 6.44 | 3 |
| median (accent) on inner band | 4.01 | 3.13 | 3 |
| histogram bar / below start / above target on surface | 3.39 / 3.66 / 3.59 | 4.18 / 3.98 / 4.83 | 3 |
| text-1 on inner band (labels over the fan) | 10.59 | 6.80 | 4.5 |

`--border` (1.27 / 1.30) and `--border-strong` (1.60 / 1.68) are decorative separators only; any boundary a user must see to operate a control uses `--control-border`. `tests/shell/tokens.test.ts` asserts every pair above in both themes.

### 1.9 Palette: harbor (Wave 14, superseded by 1.10; history)

Harbor won a blind test (4 personas, 130 of 160 points against 118 and 113; see `docs/DECISIONS.md`, "Wave 14 palette") and is the only palette: its values are the two base blocks of `theme.css`. There is no palette switch (`lib/palette.ts` and `data-palette` were removed). `useThemeVersion()` observes `data-theme` only.

Three tweaks requested by the reviewers, applied in the final values:

| Tweak | Before | After |
|---|---|---|
| Accent apart from gain (sea blue accent, pure green gain) | accent `#5AAEC6` / `#1A6679` (teal, hue 193 / 192), gain `#4CB386` / `#1F7A4D` | accent `#64B0E0` dark (hue 203), `#1C6A96` light (hue 202); gain `#4CB86E` dark (hue 139), `#1B7A45` light (hue 147). Accent-to-gain gap 64 degrees dark, 55 light; the test requires at least 40 |
| Dark outer fan bands lifted | `--band-outer-alpha` 0.16, `--band-tail-alpha` 0.08 | 0.26 and 0.13; the inner band stays 0.38, so the median keeps at least 3:1 on the inner band over `--surface` and `--surface-raised` |
| Light canvas less yellow | `--bg` `#F5F0E4` (saturation 0.07 and warmer surfaces `#FCF9F1`, `#ECE6D7`) | `--bg` `#F4F0E8`, surfaces `#FBF9F4`, `#FFFEFB`, `#EBE7DC`, borders `#DCD6C8`, `#E8E3D8`, `#C5BEAE` |

Rules: the accent hue stays at least 30 degrees from loss and warning and at least 40 degrees from gain; gain, loss, warning and the band, path and histogram tokens keep their hue families; no purple, violet or indigo; `--c1` is the accent, `--c3` gain, `--c4` warning, `--c6` loss, `--c8` text-3, and `--c2` is the former teal accent so it differs from the blue one. `tests/shell/tokens.test.ts` measures every pair of 1.8 in light and dark.

### 1.10 Palette: Observatory (Wave 14e, current)

| Token | Dark | Light |
|---|---|---|
| `--bg` / `--surface` / `--surface-raised` / `--surface-2` | `#0F0E0C` / `#151412` / `#1B1A17` / `#222019` | `#F3EEE3` / `#FAF7F0` / `#FFFDF8` / `#EBE5D8` |
| `--border` / `--border-soft` / `--border-strong` / `--control-border` | `#2E2B26` / `#211F1B` / `#433F38` / `#7D776B` | `#D9D1C0` / `#E6DFD0` / `#C1B7A2` / `#857B66` |
| `--text-1` / `--text-2` / `--text-3` | `#F1ECE2` / `#C4BDB0` / `#9A9387` | `#1C1812` / `#463F33` / `#5F5748` |
| `--accent` / `--accent-hover` / `--on-accent` / `--accent-soft` | `#B8995F` / `#CDB078` / `#17130B` / `#2A2418` | `#7D5A1C` / `#624511` / `#FFFFFF` / `#EFE4CC` |
| `--gain` / `--loss` / `--warning` | `#4CB86E` / `#E5646E` / `#E6B43C` | `#1B7A45` / `#B5303C` / `#8F5A00` |
| `--band-tail/outer/inner-alpha` | 0.12 / 0.22 / 0.30 | 0.07 / 0.14 / 0.30 |

Rules: bronze hue 30 to 45 degrees; gain and loss stay at least 40 degrees from the accent (warning is amber and may sit next to bronze; it is told apart by its label or icon, never by colour alone); all pairs of 1.8 keep their AA targets in both themes (`tests/shell/tokens.test.ts` is the authority). Categorical: `--c1` accent, `--c2` muted teal, `--c3` gain, `--c4` warning, `--c5` grey blue, `--c6` loss, `--c7` sand, `--c8` text-3. Extra tokens: `--radius-frame` (20 px outer frame), `--spark-fill` (the sparkline gradient), `--status-ok/warn/idle/err`.

Classes (theme.css, `@layer components`):

| Class | Use |
|---|---|
| `.eyebrow` | 11 px uppercase, 0.12em tracking, `--text-3`, above values and sections |
| `.type-display` | 40/48 (32/40 mobile), weight 300, tracking -0.025em; a `<span class="dim">` inside is `--text-3` |
| `.panel`, `.panel-grid` | flat surface panels; the grid draws shared 1 px hairlines with `gap: 1px` over a `--border` ground, an outer border and `--radius-frame` |
| `.title-glyph` | small bronze bar glyph before a panel title |
| `.status-dot` + `.ok` `.warn` `.idle` `.err` | 8 px dot, colour from `--status-*` |
| `.chip-outline` | small uppercase outlined chip |
| `.search-pill` | rounded top bar search trigger |
| `.metric-triplet` | label over value columns with hairline vertical separators |
| `.spark-fill` | `background-image: var(--spark-fill)` under a sparkline |

Accessibility base CSS: under `forced-colors: active`, `[aria-checked="true"]`, `[aria-selected="true"]`, `[aria-pressed="true"]` and switches repaint with `Highlight` (A2). Under `pointer: coarse`, `.field`, selects, number, text and range inputs, `About` InfoTip buttons, radios, tabs, switches, menu items and `summary` get a 44 px minimum (A5).

---

## 2. Typography

Fonts (decided): **IBM Plex Sans** for all UI text, **IBM Plex Mono** for code, ids, seeds, run ids and the Console. Packages `@fontsource-variable/ibm-plex-sans` (variable, weights 400 to 600 used) and `@fontsource/ibm-plex-mono` (400, 500, latin subset only), imported in `main.tsx`. Inter, Space Grotesk and JetBrains Mono are removed.

```css
--font-sans: "IBM Plex Sans Variable", "IBM Plex Sans", ui-sans-serif, system-ui, "Segoe UI", Roboto, sans-serif;
--font-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
```
`--font-display` is removed (13c); in 13a it aliases `--font-sans`.

Numbers: every number (stat values, tables, tooltips, inputs, axis ticks) uses Plex Sans with `font-variant-numeric: tabular-nums lining-nums` (class `.num`, also on `td`, `th`, `input`). Plex Mono is not used for ordinary numbers.

### 2.1 Type scale (six sizes; nothing outside it)

Tailwind 4 `@theme` resets `--text-*: initial` and defines only these six, so `text-3xl` and up, and arbitrary `text-[..]`, do not exist.

| Token / class | Size / line height | Weights | Use |
|---|---|---|---|
| `text-xs` | 12 / 16 px | 400, 500 | captions, field labels (500), units, axis ticks, table header (500), badges, disclaimer, tooltip rows |
| `text-sm` | 14 / 20 px | 400, 500 | body default, inputs, buttons (500), table cells, nav items, card body |
| `text-base` | 16 / 24 px | 500, 600 | card and section titles (600), lead paragraph (400 allowed), dialog title |
| `text-lg` | 20 / 28 px | 600 | page title (h1) in views, stat card value |
| `text-xl` | 28 / 36 px | 600 | hero stat on the simulator (median end price), Home and Welcome h1 |
| `text-2xl` | 40 / 48 px | 600 | Welcome hero headline only |

- Letter spacing `-0.01em` on `text-xl` and `text-2xl` only. No uppercase tracking styles; labels are sentence case.
- Weights in use: 400, 500, 600. No 300, 700, 800.
- Body base: `body { font-size: 14px; line-height: 20px }`.
- Plotly: ticks and legend 12 px `--text-3`, axis titles 12 px `--text-2`, chart annotations 12 px.

---

## 3. Spacing, radius, borders

- **Grid:** 4 px base. Allowed steps (Tailwind units): `1` 4, `2` 8, `3` 12, `4` 16, `6` 24, `8` 32, `12` 48, `16` 64. Avoid 5, 7, 9, 10, 11 and arbitrary `[..px]` values.
- **Use:** control inner padding 8 to 12; card padding 16 (24 on the main chart card at desktop); gap between cards 16; between page sections 24 (32 at desktop); between label and control 4; between fields 12.
- **Control heights:** 32 px (sm), 36 px (md, default), 40 px (lg, primary action on the simulator).
- **Radius:** `--radius-sm` 4 px (badges, chips, tooltip, skeleton), `--radius` 6 px (buttons, inputs, selects, segmented control, menu items), `--radius-lg` 8 px (cards, panels, dialogs, menus). No pill shapes except the slider thumb (circle) and status dots. No cut corners.
- **Borders:** 1 px. Cards `--border-soft` (Wave 14); hover on interactive cards `--border`; table rows and dividers `--border`; inputs `--control-border`; dividers `--border`. Never 2 px borders except the focus ring.
- **Elevation (Wave 14):** `--shadow-1` rests on cards and tables, `--shadow-2` on raised and hovered cards, `--shadow-3` on floating layers (menus, popovers, tooltips, dialogs, toasts, the sticky summary). See 1.6.
- **Display type (Wave 14):** the six sizes stay. Two CSS classes add display sizes outside the Tailwind scale: `.type-kpi` (32/40, weight 600, tabular) for KPI values and `.type-display` (40/48, 32/40 below 768 px, weight 600, letter spacing -0.01em) for the Welcome headline.
- **Layout classes (Wave 14):** `.chart-bleed` (below 768 px: negative inline margin of `--page-pad`, no radius, edge to edge) and `.sticky-summary` (below 768 px: sticky to the bottom, `--surface`, `--shadow-3`).

---

## 4. Motion

Wave 14 raises the scale (the JS mirror is `components/motion/tokens.ts`; a test checks it matches `theme.css`).

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 150 ms | hover, press, focus ring, colour and shadow steps, chip toggle |
| `--dur-base` | 220 ms | menus, tooltips, tab indicator, dialog in and out, view fade, chart view swap, skeleton to content |
| `--dur-slow` | 320 ms | card and section reveal, stagger items, band morph between runs, histogram bar grow |
| `--dur-draw` | 400 ms | path and band draw in, count up of numbers. Nothing runs longer than this. |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | entering, value changes (default) |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | exits |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | morphs between two states (fan morph, view swap) |
| `--ease-spring` | `cubic-bezier(0.34, 1.12, 0.64, 1)` | press release and chip select only (overshoot at most 2%) |
| `--stagger` | 40 ms | step between staggered items; at most 6 items stagger, the rest appear with the 6th |

- Durations are 150 to 400 ms only. Use ease-out or the spring. Nothing bounces, loops (except the skeleton shimmer), parallaxes or follows the pointer.
- **Hover:** `.card-interactive` and `.hover-lift` rise 1 px (`translateY(-1px)`) and step from `--shadow-1` to `--shadow-2` (fine pointers only). **Press:** `.pressable` scales to 0.98 on `:active` and releases with `--ease-spring`. Inputs get a border and focus ring transition only.
- **Load:** `.reveal-item` fades in from opacity 0 and `translateY(8px)` over `--dur-slow`, after `--reveal-delay` (the JS kit sets it, one `--stagger` step per item). It is a CSS animation with a `backwards` fill, so it plays once when the item mounts, never on re-render, and leaves no transform behind.
- **Skeleton:** `.skeleton` alternates its `background-color` between `--surface-2` and `--border` (no gradient); it is a static block under reduced motion.
- **Run choreography, morph and view swap:** as in `docs/plans/ui_wave14_brief.md` (skeleton fan, draw in, count up after `--dur-slow`, verdict last; bands and median tween when the step count matches; Fan to Paths cross-fades inside one figure, Histogram swaps the card body).
- View change: `--dur-base` opacity fade of the main area (View Transitions where available); the top bar never moves.
- **Reduced motion:** the single `@media (prefers-reduced-motion: reduce)` block in `theme.css` and `html[data-motion="off"]` both set every `--dur-*` and `--stagger` to 0 ms, disable animations and transitions, and remove the hover and press transforms. `useMotionPrefs()` gates JS animation (draw in, morph, count up, stagger, view transitions): final states show immediately and the UI is fully usable. `scroll-behavior` becomes `auto`.

---

## 5. Charts (Plotly theme)

All charts are 2D. No `scene`, `surface`, `scatter3d`, `mesh3d`, camera controls or 2D/3D toggles remain after Wave 13. Replacements: density surface becomes a heatmap (time by price, sequential scale); calibration 3D map becomes a 2D scatter or heatmap; regime cloud becomes a 2D scatter (time by return, colour by state); optimiser surface becomes a heatmap or contour of two parameters; backtest equity terrain becomes a heatmap of equity by path quantile and time or simply the equity fan; forecast 3D fan becomes the 2D quantile fan.

### 5.1 Base layout (`plotBaseLayout(tokens)`)
- `paper_bgcolor` and `plot_bgcolor` transparent (the card supplies `--surface`).
- Font `--font-sans` 12 px, colour `--text-2`; tick labels `--text-3`.
- Gridlines: y only, 1 px `--grid`; x `showgrid: false`. `zeroline` off except where 0 has meaning (returns, P&L), then 1 px `--border-strong`.
- Axis lines and tick marks off; 4 to 6 ticks (`nticks: 6`). Units in the axis title only. y money ticks via `tickprefix: '$'` and `tickformat: ',.0f'` or `~s` for compact; percent `tickformat: '.0%'`.
- Margins `{ l: 56, r: 16, t: 16, b: 40 }`; titles live in the card header, not in the figure.
- Legend: off by default (the card has its own chip legend); when on, horizontal, top left, 12 px `--text-2`, no border.
- Modebar: hidden by default (`displayModeBar: 'hover'`), `displaylogo: false`, buttons limited to download PNG, reset axes and full screen.
- `colorway` = `--c1` to `--c8`.

### 5.2 Crosshair and tooltip
- Time series use `hovermode: 'x'`, x spikes only: `showspikes: true, spikemode: 'across', spikesnap: 'cursor', spikethickness: 1, spikedash: 'dot', spikecolor: --border-strong`. No horizontal spike.
- Plotly hover labels are suppressed (`hoverinfo: 'none'` on traces) on the simulator fan and histogram; a kit `ChartTooltip` (HTML) shows the values instead, driven by `plotly_hover` / `plotly_unhover`. Other charts may keep Plotly's hover label, themed as: `bgcolor --surface`, `bordercolor --border-strong`, font 12 px `--text-1`.
- Tooltip layout: header row = date or step ("Day 126, 14 June 2027"), then one row per series, ordered top to bottom as on the chart (p95, p75, median, p25, p5), label left in `--text-2`, value right, tabular, `--text-1`; a 8 px swatch only for the median and highlighted path. Width 200 to 240 px, padding 8 / 12, radius 4, `--shadow-pop`. Positioned 12 px right of the cursor, flipped left near the edge, never under the pointer.
- A 6 px dot marker on the median (and on a highlighted path) at the hovered step.
- Keyboard: the chart card is focusable; Left/Right move the crosshair one step (Shift for 10), Home/End jump, Escape clears. The tooltip mirrors to an `aria-live="polite"` readout line above the chart.

### 5.3 Fan and paths
- Bands (one hue `--accent`, stepped opacity): p5 to p95 drawn as two outer regions at `--band-outer-alpha`, p25 to p75 at `--band-inner-alpha`, optional p1 to p99 at `--band-tail-alpha`. `fill: 'tonexty'`, `line.width: 0`, no outlines.
- Median p50: 2 px solid `--accent`. Mean (if shown): 1 px dash `--text-3`.
- Start price S0: 1 px dot horizontal line `--border-strong` with a right-aligned 12 px label "Start $612.40" in `--text-3`.
- Target: 1 px dash `--gain` with label. Stop / ruin threshold: 1 px dash `--warning` with label.
- History (if shown): 1.5 px `--text-2`.
- Individual paths: 1 px `--text-2` at `--path-alpha`, `scattergl` when more than 50 paths. Hovered or pinned path: 2 px `--accent`, full opacity, others dim further to half alpha.
- Paths vs fan toggle: a `Segmented` control ("Fan", "Paths"); in Paths mode the bands fade to 40 % of their alpha and the median stays.

### 5.4 Histogram of final outcomes
- Bars: `--text-3` at `--hist-bar-alpha` 0.75, 1 px gap, no outline. Bars at or below S0 tinted `--loss` at `--hist-below-alpha` 0.75; bars at or above the target tinted `--gain` at `--hist-above-alpha` 0.80 (only when a target is set). Bars are chart marks, so each reaches 3:1 against `--surface` (measured below).
- Selected percentile: 2 px solid `--accent` vertical line with a label "70th percentile, $640.12".
- S0: 1 px dot `--border-strong` line with label "Start". Target: 1 px dash `--gain`.
- Readouts beside the chart (not inside): "Chance to end at or below start" (= 1 − `stats.p_up`; the backend's `p_up` counts end > S0, so the complement includes equality) and "Chance to end below target" (from the histogram, labelled so), in `--loss` (or `--warning` for ruin).

Measured bar contrast against `--surface` (composited, python):

| Mark | Light | Dark |
|---|---|---|
| bar, text-3 at 0.75 | `#868C94` 3.39 | `#767B83` 4.18 |
| at or below start, loss at 0.75 | `#C56C6C` 3.66 | `#AE625C` 3.98 |
| at or above target, gain at 0.80 | `#4C9571` 3.59 | `#419471` 4.83 |
| percentile line, accent | 6.72 | 6.99 |

### 5.5 Heatmaps and scales
- `sequentialScale(t)`: `--surface-2` to `--accent` (light: pale to slate; dark: near black to light slate). Single hue, no violet.
- `divergingScale(t)`: `--loss` to `--surface-2` to `--accent` (red / neutral / blue, readable for red green colour blindness).
- Cell text uses `readableOn(fill, t)`.

### 5.6 Motion in charts
- Path draw in: paths reveal left to right over `--dur-slow` (300 ms) via the existing rAF reveal; bands fade in over 200 ms. Skipped under reduced motion or in tests.
- Updates: the previous chart stays visible at 60 % opacity with a 2 px `--accent` progress line on the card's top edge while a run is in flight, then fades to the new one in 200 ms. Never blank the plot.

---

## 6. Number formatting (`frontend/src/lib/format.ts`)

One module; no `toFixed`, `toLocaleString` or `Intl.NumberFormat` outside it (13c adds a guard test). Locale `en-US` (comma thousands, point decimal).

Rules:
- **Minus:** always the true minus sign U+2212 (`MINUS` from `lib/words.ts`), never a hyphen. Intl output is post-processed.
- **Plus:** only on signed changes (returns, deltas, drift): `sign: 'always'`. Levels (prices, counts) never get a plus.
- **Missing:** `MISSING` ("Not available") from `lib/words.ts`; never 0, never blank, never a dash.
- **Money:** `$` prefix, 2 decimals for prices under 1,000,000; compact above (`$1.24M`, `$3.1B`) and on axis ticks. A minus goes before the `$`: `−$12.30`.
- **Percent:** input is a fraction (0.124); 1 decimal by default.
- **Probability:** 1 decimal; below 0.1 % shows `<0.1%`, above 99.9 % shows `>99.9%`. With `exact: true` (path counted values such as `p_up`), exactly 0 and 1 show `0.0%` and `100.0%`; without it (histogram estimates) they show `<0.1%` and `>99.9%`.
- **Ranges:** written with "to" ("$590.10 to $640.80"), never a dash.
- **Days and horizon:** equities (ppy 252) "252 trading days (1.0 year)"; crypto (ppy 365) "365 days (1.0 year)", since crypto trades every day.
- **Percentiles in words:** "5th percentile", "median", "95th percentile"; never "p5" in visible text.
- **Seeds and ids:** no thousands separator, Plex Mono.

| Call | Output |
|---|---|
| `fmtPrice(1234.5)` | `$1,234.50` |
| `fmtPrice(-12.3)` | `−$12.30` |
| `fmtPrice(2_480_000)` | `$2.48M` |
| `fmtCompact(12_300, { currency: true })` | `$12.3k` |
| `fmtPct(0.1234)` | `12.3%` |
| `fmtPct(-0.031, { sign: 'always' })` | `−3.1%` |
| `fmtPct(0.082, { sign: 'always' })` | `+8.2%` |
| `fmtProb(0.0004)` | `<0.1%` |
| `fmtProb(0.4213)` | `42.1%` |
| `fmtProb(0, { exact: true })` / `fmtProb(0)` | `0.0%` / `<0.1%` |
| `fmtInt(100000)` | `100,000` |
| `fmtNumber(1.23456, { dp: 3 })` | `1.235` |
| `fmtNumber(-0.5, { dp: 2 })` | `−0.50` |
| `fmtRatio(1.2)` (Sharpe etc.) | `1.20` |
| `fmtDays(504)` | `504 trading days (2.0 years)` |
| `fmtDays(730, 365)` | `730 days (2.0 years)` |
| `fmtSeed(1234567)` | `1234567` |
| `fmtPercentile(5)` / `(50)` | `5th percentile` / `median` |
| any of the above with `null`, `NaN`, `Infinity` | `Not available` |

---

## 7. Components

All in `frontend/src/components`, exported from `components/index.ts`. Sizes and colours come only from the tokens above.

| Component | Spec |
|---|---|
| **Button** `primary` | `bg-accent text-on-accent`, hover `bg-accent-hover`, 36 px (40 lg), radius 6, `text-sm` 500, padding x 16. One per screen region (the main action). Disabled: 45 % opacity, `cursor: not-allowed`. Loading: inline 14 px spinner replacing the icon, label kept. |
| **Button** `secondary` | `bg-surface`, 1 px `--control-border`, `text-1`; hover `bg-surface-2`. |
| **Button** `ghost` | transparent, `text-2`; hover `bg-surface-2 text-1`. Icon buttons are ghost, 32 px square, with `aria-label`. |
| **Button** `danger` | ghost style with `text-loss`; used only for delete/cancel job. |
| **Input / NumberField / TextField** | 36 px, `bg-surface`, 1 px `--control-border`, radius 6, `text-sm`, padding x 12. Label above (`text-xs` 500 `text-2`), help below (`text-xs text-3`), error below in `text-loss` with an icon, `aria-invalid` and `aria-describedby`. Units as a suffix inside the field (`text-3`). Hover border `text-3`; focus: ring. Numbers right aligned, tabular. |
| **SliderField** (Slider + NumberField) | One row: label left, number field (96 px) right; track below, full width. Track 4 px `--surface-2` with 1 px `--control-border`; filled part `--accent`; thumb 16 px circle `--surface` with 2 px `--accent` border; hover thumb ring 4 px `--accent-soft`. Optional min/max captions under the track in `text-xs text-3`. Linear or log scale. Arrow keys step, PageUp/PageDown 10 steps, Home/End min/max (native range input). `onChange` fires live while dragging (cheap previews only); `onCommit` fires on pointer release, keyboard step, Enter or blur in the field. Out of range typing clamps on commit and shows the clamped value. `onCommit` never fires when the committed value equals the value before the interaction (focus then blur is silent). Empty or non numeric typing does not commit; it shows the field error and keeps the last valid value. The slider range may be narrower than the field's valid range (horizon: slider is visual, the field accepts 1 to 2520). |
| **Switch** | 36 by 20 px track, `--surface-2` with 1 px `--control-border` off, `--accent` on; 16 px `--surface` knob; `role="switch"`, `aria-checked`, label to the right in `text-sm`; Space toggles. |
| **Select** | Native `<select>` styled like Input with a chevron icon; long lists use the existing SymbolPicker pattern. |
| **Segmented / Tabs** | Track `bg-surface-2`, radius 6, padding 2; options `text-sm` 500 `text-2`; selected option `bg-surface text-1` with 1 px `--border-strong` (no shadow). `role="radiogroup"` for toggles, `role="tablist"` for tabs, roving tabindex, arrows move. Page tabs: underline variant, 2 px `--accent` underline on the active tab. |
| **StatCard** | Card (`bg-surface`, `--border`, radius 8, padding 16). Label `text-xs` 500 `text-2` with optional info tip; value `text-lg` 600 tabular `text-1` (or `text-xl` for `size="lg"`); optional delta line `text-xs` in `--gain` / `--loss` with sign and arrow icon; optional hint `text-xs text-3`. Tone colours only the value of risk cards (`warning`) or the delta. Counts from the previous value to the new value over 300 ms (`--ease-out`) on every update; first mount starts from the value itself (no count from 0); reduced motion or tests show the final value. Fixed min height so the row never jumps. `data-testid` from `testId`. |
| **Card / Panel** | `bg-surface`, 1 px `--border`, radius 8, padding 16 (24 desktop main chart). Header: title `text-base` 600, optional subtitle `text-xs text-3`, actions at the right. Interactive cards: hover border `--border-strong`, focus ring. No gradient, no wash, no art. Inputs panel = Panel with sections separated by 1 px `--border` and 12 px headings `text-xs` 500 `text-2`. |
| **ChartCard** | Card + header (title, info tip, toggles, download menu) + plot area + optional caption (`text-xs text-3`, data source, SAMPLE badge). States: skeleton, empty, error, stale (60 % plot + top progress line). |
| **Table** | `text-sm`; header `text-xs` 500 `text-2` on `--surface-2`, sticky; rows 36 px, 1 px `--border` row rules, no zebra; hover row `--surface-2`; numbers right aligned tabular; first column left. Sort buttons in headers with `aria-sort`. Horizontal scroll inside a `min-w-0` wrapper on small screens. |
| **Tooltip / InfoTip** | `bg-surface`, 1 px `--border-strong`, `--shadow-pop`, radius 4, padding 8 / 12, `text-xs text-1`, max 280 px. Opens on hover after 300 ms and on focus immediately; Escape closes; `role="tooltip"` + `aria-describedby`. |
| **ChartTooltip** | as Tooltip, layout per section 5.2, `data-testid="chart-tooltip"`. |
| **Dialog** | `bg-surface`, radius 8, `--shadow-pop`, max 560 px, padding 24; `--scrim` backdrop; title `text-base` 600; focus trap, Escape closes, focus returns to opener; fade 200 ms (no scale). |
| **Badge / Chip** | radius 4, `text-xs` 500, padding 2 / 8. Tones: neutral (`surface-2` / `text-2`), gain, loss, warning (soft bg + strong text), accent (`accent-soft` / `accent`). SAMPLE badge = warning tone, text "SAMPLE". |
| **EmptyState** | Inside the card it replaces: 24 px `text-3` icon, one `text-sm` 500 `text-1` sentence, one `text-xs text-3` hint, one primary button (and at most one ghost link). Vertical padding 32. No illustration. |
| **ErrorState** | Inline banner, `loss-soft` background, 1 px `--loss` left border 3 px wide, icon, title `text-sm` 500, detail `text-xs text-2`, Retry (secondary). Never a modal, never full page red. `role="alert"`, `data-testid="error-state"`. |
| **Notice** | as ErrorState with neutral or warning tone, `role="status"`. |
| **Skeleton** | `--surface-2` blocks with radius 4 matching the final layout (stat row, chart area, table rows); a slow opacity pulse (1.2 s, opacity 1 to 0.6), static under reduced motion. `aria-busy` on the region. |
| **Progress** | Determinate: 4 px track `--surface-2`, fill `--accent`, width transition 300 ms; label "Simulating 42,000 of 100,000 paths, about 6 s left" in `text-xs text-2`, Cancel ghost button. Indeterminate: 30 % segment sliding (static stripe under reduced motion). `role="progressbar"` with `aria-valuenow`. For large runs the progress sits in the chart card's top edge plus the label above the chart. |
| **TopBar** | 56 px, `bg-bg`, 1 px `--border` bottom, sticky. Left: wordmark (plain text "Omega Lab" `text-sm` 600 with a 16 px monochrome mark in `--text-1`, no gradient). Centre: grouped nav menus (Simulate, Predict, Strategy, Workspace) as ghost buttons; menus are plain lists (`bg-surface`, `--shadow-pop`), no art. Active item `accent-soft` pill with `text-accent`. Right: symbol picker, command palette button, theme toggle, API health dot. Below 900 px: menu button opens the mobile sheet. Disclaimer footer on every page: "Research and education tool. Not investment advice." `text-xs text-3`. |
| **Toast** | bottom right, `bg-surface`, `--shadow-pop`, radius 8, `text-sm`; tone icon only. |

Removed from the kit: Backdrop, HeroArt, GroupArt, HeroShot, Tilt, Magnetic, PointerSheen, Ripple, ScrollProgress, Plate cut corners and tab plates, `.glass`, `.lozenge`, `.coin`, `.stat-glow`, `.grad-text`, `.mega` washes. `Plate` survives in 13a/13b as a plain Card alias and is removed in 13c.

---

## 8. Page templates

### 8.1 Simulator template (`#/simulate`)
```
TopBar
Page title row: h1 "Simulate" (text-lg) · one line question (text-sm text-2) · SAMPLE badge when sample data
┌ Inputs panel (320 px, sticky) ┐ ┌ Main column (minmax(0,1fr)) ───────────────────────────┐
│ Asset: symbol, source, S0     │ │ Chart card: Fan | Paths toggle, readout line, chart     │
│ Model: engine select          │ │   (min 420 px tall desktop, 320 tablet, 280 mobile)     │
│ Drift, Volatility sliders     │ ├─────────────────────────────────────────────────────────┤
│ Horizon slider + 1Y 3Y 5Y 10Y │ │ Stat cards row (4 up): median end price, chance of gain,│
│ Paths slider (log), Seed      │ │ 95% VaR, chance of ruin or stop touch                   │
│ Auto update switch (hidden in │
│   snapshot replay)            │ ├─────────────────────────────────────────────────────────┤
│ [ Run simulation ] (primary)  │ │ Outcome histogram (60%)    │ Percentile table (40%)     │
│ Advanced (disclosure)         │ ├─────────────────────────────────────────────────────────┤
└───────────────────────────────┘ │ Details (disclosure): diagnostics, vol fan, assets      │
                                  └─────────────────────────────────────────────────────────┘
Footer disclaimer
```
- The inputs panel is a panel within the view (`<aside aria-label="Simulation inputs">`), not site navigation.
- One primary button per screen: "Run simulation". Everything else secondary or ghost.

### 8.2 Analysis template (Distribution, Convergence, Regime, Compare, Forecast, Backtest, Optimiser)
```
Page title row (h1 + one line question + actions)
Settings card (collapsible once results exist; inline fields in a responsive grid; one primary action)
Progress or EmptyState or ErrorState
Stat cards row (3 to 4)
Main chart card (full width)
Secondary charts (2 up at desktop, 1 up below 1024) and tables
Details disclosure
```
Workspace views (History, Console) use the same header, then a table or console card full width.

### 8.3 Welcome, Home, Gallery
- Welcome: single column, max 720 px text measure, `text-2xl` headline, the 2D illustration fan (canvas, tokens only), three pillar cards, trust line. No orb, no gradient text.
- Home: page title, a stat strip from the last run (or EmptyState), "Start here" cards (Card, hover border), recent runs table.
- Gallery: grid of Cards with plain thumbnails on `--surface`, filter Segmented, Lightbox Dialog.

---

## 9. Responsive breakpoints

| Name | Width | Layout |
|---|---|---|
| mobile | < 768 px (test at 375) | single column; inputs panel becomes the first card, collapsed to a summary row with an "Edit inputs" toggle after the first result; chart 280 px; stat cards 2 up; tables scroll inside their card; top bar shows the menu button |
| tablet | 768 to 1023 px | inputs panel on top in a 2 column field grid; chart 320 px; stat cards 2 up |
| desktop | 1024 to 1279 px | left inputs panel 288 px + main column; stat cards 2 or 4 up (auto fit, min 180 px) |
| wide | ≥ 1280 px | inputs panel 320 px; content max width 1440 px centred; stat cards 4 up; detail row 60/40 |

Every grid or flex parent of a chart or table uses `minmax(0,1fr)` / `min-w-0` (Lesson, Wave 5). No horizontal page scroll at 375 px.

---

## 10. Accessibility rules

1. Contrast as in 1.8; any new pair is added to `tests/shell/tokens.test.ts`.
2. Focus: `:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px }` on every interactive element, including chart cards, slider thumbs, table sort buttons and segmented options. Never `outline: none` without a replacement.
3. Keyboard: every action reachable by Tab; Ctrl/Cmd+Enter runs the simulation; Escape closes menus, dialogs, tooltips and clears the chart crosshair; arrows operate sliders, segmented controls and the chart crosshair.
4. Names: each input has a visible label; slider and number field share one label (`role="slider"` and `role="spinbutton"`, both named by the label). Icon buttons have `aria-label`. Sections have `aria-label` and a visible heading. Check new names against e2e `getByLabel` queries (Lesson, Wave 12).
5. Live regions: run status, the chart readout line and stat values after a run are announced politely (`aria-live="polite"`), once per run, not per animation frame.
6. Colour is never the only carrier: signs, icons and labels always accompany gain/loss/warning.
7. Motion: section 4; nothing flashes more than 3 times a second.
8. Touch targets: at least 32 px (36 px default controls; slider thumb hit area 32 px).
9. Text: no visible underscores, hyphens between words, en or em dashes (`lib/words.ts` rules); numbers use the true minus sign.
10. Charts have a text alternative: a caption plus the percentile table (simulator) or a download CSV.
