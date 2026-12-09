# Wave 13 verification: neutral design system, UI only

Branch `wave13-design-system` (not pushed). Orchestrator runs, 2026-12-08, Windows 10, Microsoft Edge via Playwright.

## Gates (orchestrator, final tree)
| Gate | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.app.json` | 0 errors |
| `npm run lint` (oxlint) | 0 errors, 145 warnings (165 before the wave; the rest predate it) |
| `npx vitest run` | 81 files, 803 tests, all pass (twice in a row; one privacy test once timed out under load and passes alone and in reruns) |
| `npm run build` + `npm run check:bundle` | OK, entry 194.1 kB gzip (limit 300) |
| Playwright full suite (`npx playwright test`) | 168 passed, 0 failed, 1 skipped (the screenshot capture test, gated on SCREENSHOTS=1). Every test fails on any console error or warning (allow list in `e2e/screens/_helpers.ts`: one entry, the Vite 502 start up race) |
| Clean environment | fresh `git worktree` of the branch in a temp folder, `npm ci`, then tsc, vitest (799 at that commit), build and bundle: all pass |

## Simulation output unchanged
`node scripts/wave13/regression.mjs --compare ../docs/verify/wave13-baseline.json`: "OK: all regression hashes match". The baseline was taken on main before any Wave 13 change: API hashes for fixed seeds and inputs, plus the UI request body sha256 and response for the default run. The only warning is that the live market data moved on (`data.last` 2026-12-04 to 2026-12-07), which changes the live response, not the request; the API hashes on pinned data match exactly. `tests/sim/request.test` also asserts byte identical request bodies for every input path.

## Performance
`docs/verify/wave13-perf.md` (written by `e2e/perf.spec.ts`): response to first paint of the Paths view is 191 ms (100k x 50), 506 ms (100k x 500) and 900 ms (19,800 x 2520, the largest horizon run the 5e7 cell cap allows), within the 1.5 s budget. It was 1.84 s before the fix round (drawn points are now decimated to 1000 per path, values from full data). The 100k x 2520 request is above the cell cap, so it cannot be made. Unit perf: a 500 x 2521 figure builds in 13 to 37 ms.

## Editors (did not build the code)
- Design: `docs/review/wave13-editor-design.md` (21 findings, 2 re-review rounds).
- Accessibility: `docs/review/wave13-editor-a11y.md` (7 medium, 6 low; 1 re-review).
- Code: `docs/review/wave13-editor-code.md` (6 medium, 10 low; 1 re-review).
Round 1 fixes: 5 parallel fixers with disjoint ownership (`docs/plans/wave13-fix.json`, overlap check OK). Re-review found 3 new medium issues (dialog focus return, chart blanking while typing a symbol, histogram label collision); all fixed and checked in the browser (focus returns to the opener for the palette and mobile menu, inert cleared; labels no longer overlap).

## Open or accepted (not fixed)
- D19: before the first run, Drift and Volatility show disabled empty fields with "Run once to fit the model" (a request test pins this text).
- D10 residue: number inputs show raw values (10000), since a typed number field cannot carry separators.
- D12 residue: some views keep a section heading above a card that has its own title (the a11y review asked for real h2 headings).
- D7 (History diff colours) and D8 (old 3D gallery items) are fixed in code and unit tests but were not reproducible in a fresh browser profile.
- Code low items left: L4 `INSET` constant unused, L10 gallery `.gx-*` CSS string, a few arbitrary layout sizes; nested dialogs share the inert handling (low).
- The partial Plotly bundle was not done (needs a `plotly.js` dependency and `buffer`; scattergl is required for performance).
- The initial value (S0) has no API field, so it is shown read only, not as an input.
- No advisor tool was available; the plan was reviewed by an independent planning agent instead.
