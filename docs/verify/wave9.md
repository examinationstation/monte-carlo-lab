# Wave 9 verification: "Hyperreal" UI rework

Date: 2026-11-25. Verifier: a fresh agent, read-only, running its own Playwright scripts against the live app. **Verdict: PASS with notes.** The one medium defect it found, AA contrast on glass, was fixed afterwards and re-measured.

| # | Item | Result | Evidence (summary) |
|---|---|---|---|
| 1 | Backend untouched | PASS | `git diff 46d6fbb` is empty over `backend/`, `src/api`, `src/state`, `package.json` and the lockfile. No new dependencies |
| 2 | Feature parity | PASS | All 11 routes × 2 themes × 1440/375 with motion on: 0 page and console errors. Alt+1..0 unchanged. Ctrl+K, `?` and Esc work. Disclaimers present. Plotly cloud buttons off. Request bodies for simulate, forecast and backtest with Advanced closed equal the Wave 8 defaults |
| 3 | Design asks delivered | PASS | Glass panels with blur 26 px, a specular edge ring and grain. The canvas backdrop animates, and is static under reduced motion. Hue changes per nav group (measured canvas RGB). Hero art. Scroll reveal, progress bar, section rail with smooth scroll and `aria-current`. Compact top bar. Tilt (matrix3d on hover), magnetic and ripple. Lit 3D surfaces. Home orbit with Pause/Play |
| 4 | No invented numbers | PASS | No text, axes or labels in the backdrop or hero art code. Both are `aria-hidden` |
| 5 | Robustness | PASS | No horizontal scroll at 375. Fullscreen covers the viewport (2D and 3D). The rail overlaps no `.glass` panel. 12 view switches including 3D: 0 `webglcontextlost` and no fallback banner |
| 6 | Accessibility | PASS after fix | Focus rings on Advanced and rail dots, `aria-expanded`, rail `aria-label`s, and reduced motion turns off tilt, magnetic, orbit and the canvas. Small muted and chip text on glass measured 3.4–4.4:1 against real pixels. After a token fix it measures at least **4.72:1** in both themes (real-pixel e2e test in `layout.spec.ts`) |
| 7 | Performance | PASS | Home at 1440 with orbit: 0 long tasks, main thread 11%. A backdrop-dominated view: 3.6% task time |
| 8 | Tests not weakened | PASS | The removed assertions all have replacements: copy text, the How-it-works check moved to an info tip, and the fullscreen check now looks up the card after the portal |

Orchestrator gates before sign-off: tsc clean, vitest 536/536, build OK with bundle entry 181.8 kB gzip (limit 300), and the full Playwright suite.

Fix rounds after orchestrator and verifier review:
1. Low-contrast Home hero text over the aurora, and faint hero art.
2. e2e helpers updated for fields moved into Advanced.
3. Garish aurora on mobile.
4. **The section rail overlapped cards, and chart fullscreen collapsed.** Both had the same root cause: `.view-enter` used `animation-fill-mode: both`, so its end keyframe's `filter`/`transform` kept the view wrapper as a containing block for `position: fixed` descendants. The fix uses `backwards` fill, and both the rail and the fullscreen card are portalled to `body`. The earlier e2e test missed it because it emulated reduced motion; the new tests run with motion on, and failed before the fix.
5. Real-pixel contrast on glass, cold-load Home tiles (skeletons now render immediately), and magnetic/ripple on link buttons.

Known limits (not fixed):
- Backtest Studio still shows the Data and strategy cards above Advanced, so it is the densest form.
- Wave 8's limits still stand: Compare bands can blend, and the Distribution surface has an early-horizon needle.
- The per-frame cost of the backdrop was not measured in isolation; only the main-thread share and long tasks were.
