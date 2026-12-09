# Wave 14 verification: appeal review and UI round 2 (Observatory restyle, research dashboard)

Branch `wave14-appeal-revamp` (not pushed). Orchestrator runs, 2026-12-08, Windows 10, Microsoft Edge via Playwright. UI only: `git diff main -- backend` is empty.

## What changed
- **Look:** the "Observatory" design follows the user's reference dashboard (`docs/design-ref/observatory-reference.jpg`). It is dark first: a warm near black, hairline panel grids, one bronze accent, light display type with a dim second word, eyebrow labels, status dots, metric triplets and an ivory light mode. The blind palette test chose harbor first; the reference image superseded it (`docs/plans/ui_wave14e_observatory.md`, DECISIONS).
- **Opener:** `#/` is now a research dashboard with live data and no invented numbers:
  - a headline panel;
  - a hero path fan with a Look ahead control (3 months, 1 year, 3 years) and the plain English verdict;
  - asset metrics;
  - a five asset watchlist with the 1 year return;
  - the distribution of outcomes;
  - volatility telemetry with a sparkline;
  - explore counts;
  - a featured study;
  - lab status.

  On phones the hero comes right after the headline, and lab status moves below the watchlist.
- **Simplicity:** Conservative/Balanced/Aggressive presets, a plain English verdict ("In 77 of 100 simulated paths..."), Drift and Volatility visible, Advanced settings behind a disclosure, and a mobile Inputs/Results switch. "Run simulation" on the dashboard carries the symbol and horizon into the simulator.
- **Motion:**
  - stagger on entry and paths that draw in;
  - a fan morph between runs (skipped for back to back live results);
  - a view cross fade, count up numbers and press feedback;
  - skeletons, with timings from tokens;
  - reduced motion respected.
- **Interactivity:**
  - a live re-run while dragging a slider (throttled, at least 700 ms apart);
  - path hover highlight with its percentile;
  - histogram bar to paths, and drag zoom with double click, Reset and 0 to reset;
  - Compare with the previous run;
  - share link (URL state), CSV/PNG export;
  - shortcuts (Ctrl+Enter run, R reset, V view).
- **Polish:** layered shadows, gradient band fills, refined axes, one icon set (lucide), favicon and social image, and 44 px touch targets on coarse pointers.

## Appeal scores (blind, 4 personas, 8 categories; full tables in `docs/appeal-review.md`)
| | First impr. | Colour | Simplicity | Interactivity | Motion | Polish | Credibility | Mobile | Mean |
|---|---|---|---|---|---|---|---|---|---|
| Before (Wave 13) | 6.5 | 6.8 | 7.8 | 7.5 | 6.2 | 6.8 | 7.5 | 7.2 | 7.03 |
| After (Wave 14, round 2) | 8.5 | 8.5 | 8.0 | 8.2 | 7.0 | 8.0 | 8.2 | 8.0 | 8.06 |
| Competitor average | 6.6 | 5.9 | 4.7 | 5.8 | 5.8 | 8.1 | 6.9 | 6.4 | 6.28 |

New beats old in every category, and beats the competitor average on appeal, simplicity and interactivity. Round 1 lost on Simplicity (7.0). One fix brought it to 8.0: a Look ahead control and the verdict on the dashboard, plus the chart above the fold on phones.

## Gates (orchestrator, final tree)
| Gate | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.app.json` | 0 errors |
| `npm run lint` (oxlint) | 0 errors, 149 warnings (about 150 before the wave) |
| `npx vitest run` | 106 files, 1218 tests, all pass |
| `npm run build` + `npm run check:bundle` | OK, entry 212.2 kB gzip (limit 300) |
| Playwright full suite | 228 passed, 1 failed, 1 skipped (15.0 min). The failure was a test regex that did not allow "Above the 99th percentile at this date", the app's correct reading for a path outside every band. The regex was widened and `chart.spec.ts` re-run (9 of 9 pass), along with perf, motion, run and simulate after later fixes (all pass). The skip is the screenshot capture test. Every test fails on any console error. |
| Same seed regression | `node scripts/wave13/regression.mjs --compare ../docs/verify/wave13-baseline.json`: "OK: all regression hashes match" (market data moved on, which is a warning, not a failure) |
| Clean environment | fresh `git worktree` of commit 5fdc121 in a temp folder, `npm ci`, then tsc (0 errors), lint (0 errors), vitest (106 files, 1218 tests), build and bundle budget: all pass |

## Performance (`docs/verify/wave14-perf.md`, `e2e/wave14/perf.spec.ts`)
Production build (`vite preview`), 10,000 x 252 unless noted:
| Scenario | p50 ms | p95 ms | Longest task ms | 60 fps |
|---|---|---|---|---|
| (a) paths draw in | 6.1 | 6.2 | 104 | met |
| (b) slider drag with live re-run | 6.1 | 24 to 49 across runs | 87 | met in 1 of 2 runs |
| (c) view switch x3 | 6.1 | 12.2 | 167 | met |
| (d) 100,000 x 500 Paths view | 6.1 | 6.2 | 328 | met |

No task gets near the 1000 ms frozen tab limit. On the dev server, scenario (b) is p95 49 to 55 ms, mostly React development mode cost (profiled).

Fixes this wave:
- live runs spaced at least 700 ms apart (they were 250 ms apart);
- back to back results skip the per frame morph;
- the verdict no longer blinks out on every run.

**Not fully met:** during a live drag, each streamed result redraws the chart (about 50 to 90 ms), so the drag does not hold a locked 60 fps while results arrive.

## Recording and screens
- `docs/screens/wave14/demo/index.html`: a 38 s recording (dashboard, Look ahead, watchlist, into the simulator, hover, live drag, views, zoom), made by `scripts/wave14/record.mjs` from the browser's own screencast. Open the file in a browser. It is about 25 MB of frames, so it is gitignored. Run the script to make it again.
- Before and after stills: `docs/screens/wave14/ours-before/` and `ours-after/` (desktop and mobile, light and dark, top and scrolled).

## Editors
Design (`wave14-editor-design.md`, D1 to D21), accessibility (`wave14-editor-a11y.md`, A1 to A12) and code (`wave14-editor-code.md`, C1 to C19). The findings were assigned to the 14e builders (`docs/plans/ui_wave14e_observatory.md`) and fixed in commit 9bbff2b.

## Open
- Live drag frame rate (above).
- `docs/design-system.md` section 1.8 still lists the Wave 13 contrast values. The live Observatory tokens are measured by `e2e/layout.spec.ts`, and AA passes in light and dark.
- Motion scores come from stills (reviewers could not see motion); the recording shows the motion.
- Round 2 reviewers knew one letter had been updated.
