# Wave 10 verification: "Atrium" UI remake

Date: 2026-11-26. Verifier: a fresh read-only agent running its own Playwright probes against the live app (Edge). **Verdict: PASS with notes.** One high defect and four lower ones were fixed afterwards (see the fix round). The orchestrator re-ran the gates.

| # | Item | Result | Evidence (summary) |
|---|---|---|---|
| 1 | Backend and API untouched | PASS | `git diff --stat HEAD -- backend frontend/src/api` is empty. No package or lockfile change |
| 2 | No sidebar; dropdowns; labels | PASS | 12 views × 2 themes × 1440/375: no vertical nav column. Mega menus: hover, click, Esc (focus returns), arrows and Enter all work. Alt digits unchanged. Mobile menu is a full-screen sheet that drops from the top. Group eyebrow, label-tab sections and a working "Jump to" on every multi-section page |
| 3 | Gallery | PASS | Real UI runs with no seeding auto-collected 26 items (16 charts, 10 prediction tables). Lightbox draws live and steps with the arrow keys. PNG and CSV downloads have full-word file names. Pins survive a reload. Delete asks for confirmation. A 3D lightbox holds 1 WebGL context, and 0 are left after close. Gallery makes no network requests (IndexedDB only) |
| 4 | No underscores or dashes | PASS | The verifier's own scanner read text, options, tooltips, placeholders, aria labels, titles and Plotly text across all views, themes and widths, with Advanced open, after real runs, and in the lightbox, menus and dialogs: 0 underscores, 0 dashes, 0 ISO dates, 0 `n/a`. Its only finding was the abbreviation "DSR" in the Console, now fixed |
| 5 | Request bodies unchanged | PASS | Default bodies for simulate, forecast, backtest and optimiser were captured. The new grid editor sends exactly `{"fast":[10,20],"slow":[100,200]}`. A code diff against 36ffe8e shows only label and copy changes in the form and request code |
| 6 | Look | PASS with notes | Welcoming, warm night-sky and porcelain palette, greeting, glass orb hero, journey cards, folder-tab labels, coin tiles, bezelled chart frames, masonry gallery. No plain boxes found |
| 7 | Robustness | PASS | 0 page or console errors on every view in both themes. No horizontal scroll at 375 |

Orchestrator gates after the fix round:
- tsc clean.
- vitest 624/624.
- Build OK; bundle entry 194.1 kB gzip (limit 300).
- Full Playwright suite 147 passed, 1 skipped.

Fix rounds:
1. **Builder rounds before verification.**
   - Fifteen e2e assertions were updated to the new full-word labels; intent is kept.
   - The 375 px overflow on Forecast, Backtest and Optimiser was fixed (wide empty-state buttons and the trials toolbar).
   - Engine select is wider.
   - Predict mega menu is sized to its single item.
   - Band hovers read "5th percentile".
2. **A real bug found by the e2e drag test.** After a mouse drag, the Home terrain's auto-orbit snapped back to the camera it had before the drag. Plotly moves the live scene camera on a drag but does not write it to `layout.scene.camera`, which the orbit read. The orbit now resumes from the live camera (`liveEye`, unit-tested). The test now measures the whole camera move and waits until the scene is live.
3. **Verifier defects.**
   - **D1 (high), light-theme lightbox unreadable.** The portalled lightbox sat outside `.gx-root`, so its colour variables were undefined: transparent panel, wrong ink. Stored figures also kept the colours of the theme they were drawn in. Fix: the variables are now defined on `:root`, and `rethemeFigure` re-applies the current theme's text, grid and background colours. A series colour that would vanish on the background takes the text colour, and the data is never touched. Both themes were checked by screenshot.
   - **D2, words broken mid-word on stat tiles.** Fixed: break only between words, and "Not available" is set smaller.
   - **D4, lightbox arrows covered the axis titles.** Fixed with a plot inset.
   - **D5, "Jump to" left a plain focus box.** Replaced with a glow on the section's label.
   - **D6, Console abbreviations.** `expandAbbreviations` now spells out DSR, PBO, VaR and the others in repository text.

Known limits (not fixed):
- **D3:** Home "Your gallery" strip titles truncate with an ellipsis, and table items share one cover art.
- **D4 (part):** the Plotly modebar glyphs keep Plotly's default colours.
- **D7:** in the mega menu, page text faintly shows through the lower edge of the glass panel.
- Gallery thumbnails are pictures in the theme they were made in; only the lightbox is re-themed.
- Request bodies were compared by code diff and captured payloads, not against a side-by-side Wave 9 build.
- Only the Edge (Chromium) channel was tested.
