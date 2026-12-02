# Wave 11 brief: "Minimal" (calm, concise, hyperreal)

The user's request: make the UI more minimalistic, with less text and more concise wording, and use more appealing colours. Keep the hyperrealism, but make it minimal. This is frontend only: no backend code changes.

Start from Wave 10 "Atrium" (`docs/plans/ui_wave10_brief.md` and the "Wave 10 Atrium" section of `docs/plans/ui_kit.md`). **Every Wave 10 hard rule still applies:**
- no sidebar; mega menus;
- labels for each section;
- the gallery;
- no underscores or dashes in visible text (`src/lib/words.ts`);
- no plain boxes;
- request bodies byte-identical;
- SAMPLE badges and the not-investment-advice notice;
- Alt digits, Ctrl+K, `?` and Esc;
- lazy Plotly and the bundle budget of 300 kB gzip;
- one 2D backdrop canvas;
- portals for overlays and no fill-mode traps;
- real-pixel AA contrast;
- the snapshot mode (`src/snapshot/**`) keeps working.

Also:
- Never edit `backend/`, `src/api/types.ts` or `src/api/client.ts` request shapes.
- Edit only the files you own.
- Use Write/Edit only. No git commands that change the tree (no stash, checkout, restore or reset), no commit, no push, no install.

## 1. Colour: "Midnight Indigo" (decided)

The palette is one calm, confident system: a near-neutral ground, one luminous indigo-to-violet accent, and clear semantic colours. Avoid the warm peach of Wave 10. Use exact tokens (tune by a few percent only to pass contrast).

| Token | Dark | Light |
|---|---|---|
| ground (`--bg`) | #0a0c12 (blue-black) | #f5f6fa (cool porcelain) |
| raised surface (glass base) | rgb(20 24 36 / 0.72) | rgb(255 255 255 / 0.72) |
| ink | #eef1f7 | #0f1222 |
| muted ink | #a3acbf | #4c5468 |
| hairline | rgb(255 255 255 / 0.08) | rgb(15 18 34 / 0.08) |
| accent | #8b8cff (indigo) | #4f46e5 |
| accent 2 (gradient end) | #b49cff (violet) | #7c3aed |
| gain | #34d399 | #047857 |
| loss | #fb7185 | #be123c |
| warn | #fbbf24 | #b45309 |
| info | #7dd3fc | #0369a1 |

- The accent gradient (accent to accent 2) is used sparingly: the primary button, the active nav pill, focus rings, chart highlight lines and one glow on Home.
- Chart colourways derive from these tokens (`plotTheme.ts`): series 1 is the accent, then violet, sky, mint, amber and rose. Fans and bands use accent tints.
- The backdrop's per-group hues become subtle variations of indigo, violet and blue. Lower the intensity: the background must feel quiet.

## 2. Minimal hyperrealism

Realism comes from material and light, not ornament.

- **Glass plates.** Frosted surfaces (blur 20 px) with:
  - a single 1 px specular hairline at the top edge;
  - one soft long ambient shadow plus a tight contact shadow;
  - a faint inner top highlight.
  - Remove the bevel two-tone border, the grain overlay on cards, the brushed-metal conic on buttons, the caustic spots and decorative glows (except the one on Home).
  - Keep the pointer sheen only on interactive cards, at half strength.
- **Shapes.** Keep the "label tab" plate as the section label, but make it lighter: a small tab, no notch shadow, the same radius family. Use one consistent radius family (16 px plates, 12 px controls, 999 px pills). Drop chamfered corners and asymmetric radii. It is still not a plain box: glass, hairline and the tab give the identity.
- **Backdrop.** One slow, dim gradient glow plus a very sparse starfield (dark theme only). No contour lines, no aurora ribbons. Keep it static under reduced motion. Keep all perf rules.
- **Hero art bands on page headers.** Replace them with a single soft gradient wash in the group hue, or remove them. Home keeps its glass orb product shot, simplified: one orb, one floor reflection, no extra crystals or spheres.
- **Motion.** Fewer and calmer. Keep the reveal on scroll (shorter: 300 ms, 8 px rise), view transitions, the mega menu and the press feedback. Remove tilt on stat tiles, magnetic buttons and the ripple. Keep the Home terrain orbit and its Pause button.
- **Typography.** One family for UI text, Inter, with Space Grotesk only for page titles and big numbers. Tighter scale:
  - page title 28 to 32 px;
  - section label 13 px medium;
  - body 14 to 15 px;
  - numbers in tabular figures.
  - Generous whitespace: an 8 px grid, more space between sections and less inside cards.

## 3. Fewer words (the main ask)

Cut text by at least half on every view, without losing information.
- **Page header:** the group eyebrow, the title, and one question of 7 words or fewer. Remove extra chips except the one "Research only" pill and SAMPLE badges.
- **Cards and sections:**
  - Remove subtitles and descriptions that restate the title.
  - Move explanations into InfoTip (i) icons.
  - Section labels are one or two words.
  - Chart titles are 2 to 4 words, with the source line kept short in small muted text.
- **Forms:**
  - Field labels are one or two words.
  - All help goes into InfoTips.
  - Advanced stays collapsed by default.
  - Empty states: one short line plus one primary button.
- **Home:**
  - The greeting with a 6-word headline.
  - The live terrain.
  - Three key numbers.
  - Three journeys (2 words each, with an icon).
  - The gallery strip.
  - No paragraphs. The banner and footer disclaimers stay; the snapshot banner shortens to one line.
- **Tooltips and InfoTips:** one or two sentences. They can carry the detail that left the page.
- **Never removed:**
  - error messages;
  - warnings from the API;
  - disclaimers;
  - SAMPLE markers;
  - any metric value or table column.

## 4. Checks

- Update tests whose text changed, keeping their intent. Each removed assertion needs a replacement.
- `e2e/words.spec.ts` and real-pixel contrast must still pass.
- Add a simple "word budget" e2e (shell): the visible body text of each view in its empty state must be at most 60% of its Wave 10 count. The shell records the Wave 10 baseline counts in the spec from the current app before changing anything.

## Return (per `agents/builder.md`)

- **Result:** files and components changed.
- **Verified:** real outputs of tsc, vitest and build, plus screenshots you looked at.
- **Doubts.**
