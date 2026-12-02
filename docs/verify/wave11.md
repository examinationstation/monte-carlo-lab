# Wave 11 verification: "Minimal" (Midnight Indigo)

Date: 2026-12-02. Verifier: a fresh read-only agent. It ran its own Edge probes against the live app and against an untouched Wave 10 copy, side by side. **Verdict: PASS with notes.** No high or medium defects. The low defects were fixed afterwards (see the fix round).

| # | Item | Result | Evidence (summary) |
|---|---|---|---|
| 1 | Backend and API untouched | PASS | The `git diff` of backend and the API types and client is empty. Seven live request bodies (simulate, forecast, backtest and optimise, with their estimates) are byte-identical to Wave 10 |
| 2 | Less text | PASS | Empty-state words, Wave 10 to Wave 11: home 407 to 137, simulate 163 to 87, distribution 56 to 35, compare 149 to 84, convergence 49 to 34, regime 61 to 35, forecast 403 to 132, backtest 518 to 190, optimiser 351 to 138, gallery 103 to 56, history 490 to 298, console 1772 to 242. After a run, results are dominated by metric tables, which are kept |
| 2b | Nothing required removed | PASS with notes | API warnings, the footer disclaimer and the "Research only" pill are present, and all table columns are kept (full names in `title`). Four derived count tiles had been dropped; they were restored in the fix round |
| 3 | Colours | PASS | Dark tokens match the brief exactly. Light tokens match, with two values tuned for AA. No Wave 10 warm decoration remains. Real-pixel contrast on muted text over glass: dark 5.96 to 7.80, light 5.48 to 7.01 |
| 4 | Look | PASS with notes | Calm indigo glass, one hairline, one orb, a quiet backdrop. Readable, with no clipping at 375 |
| 5 | Kept rules | PASS | No sidebar. Section labels are present and the gallery auto-collects. Esc, Ctrl+K and Alt digits work. Across 12 views, 2 themes and 2 widths: 0 errors and no horizontal scroll. No underscores or dashes in UI strings |
| 6 | Tests not weakened | PASS | Every removed assertion has a replacement, or tested a removed feature (tilt, magnetic, ripple) |

Orchestrator gates:
- tsc clean.
- oxlint: 0 errors.
- vitest 668/668.
- Build OK; bundle 191.9 kB gzip.
- Full Playwright: 157 passed, 2 failed. The failures were the known flaky privacy test and one stale chart name, fixed in the fix round.

Fix round, driven by the verifier's notes:
- **D1:** the mega menu panel was see-through; it is now near-opaque with a stronger blur.
- **D2:** the table lightbox got a side inset so the arrows no longer cover cells.
- **D3:** the four count tiles were restored.
- **D4:** stacked section labels were reduced to one per form, and the Refit Every input is aligned with its neighbours.
- A stale comment was fixed.
- The e2e Convergence chart name was updated.

Known limits:
- History's word count sits close to its budget and varies with the number of stored runs.
- History pages hold 15 runs instead of 25.
- The Console shows repository text verbatim, after sanitising.
- The chart colourway no longer uses the Okabe-Ito colour-blind palette; series are still told apart by dash style and direct labels.
- Only Edge was tested.
