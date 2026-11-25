# Wave 8 verification: full UI redesign ("Nebula")

Date: 2026-11-25. Verifier: a fresh agent, read-only, using its own scripts against the running app. **Verdict: PASS with notes.** No blocking defects.

| # | Item | Result | Evidence (summary) |
|---|---|---|---|
| 1 | Backend untouched | PASS | `git status -- backend` empty; `src/api/*` and the stores unchanged. New deps: lucide-react and three `@fontsource` font packages |
| 2 | Feature parity | PASS | All 11 hash routes work. Hidden views are inert. Heston 100k shows progress and cancels (run saved as Cancelled). SAMPLE banner and badges show. VaR drag works. History diff works. No `dangerouslySetInnerHTML`. Plotly cloud buttons are off. "Not investment advice" appears in every view |
| 3 | No invented numbers | PASS | All 3D builders take API responses. Home terrain recomputed independently (Silverman KDE on the same `/simulate`): within 4% of the column max |
| 4 | 3D stability | PASS with note | 0 page errors across all 3D charts toggled and revisited 5+ times. In one long 8-view session, `webglcontextlost` fired twice on one scene, with no visible damage |
| 5 | Accessibility | PASS with notes | 0 unnamed buttons. AA contrast in both themes (text 14–18:1, muted 5.5–6.5:1). Focus ring visible (native date inputs only show the browser's inner highlight). Reduced motion honoured |
| 6 | Responsive | PASS | No horizontal scroll on all 11 views at 375 and 1440 px in both themes, with results loaded |
| 7 | Visual quality | PASS | Glass panels, accent gradient, Space Grotesk / Inter / JetBrains Mono, icons throughout, ticker chips, Ctrl+K, 3D hero charts |
| 8 | Tests not weakened | PASS with notes | Every removed assertion has a replacement. There are two mild loosenings (the forecast grid check became a class check; VaR labels use `.first()`) |

Orchestrator gates before sign-off:
- tsc clean;
- vitest 479/479;
- build OK, bundle entry 174.2 kB gzip (limit 300);
- Playwright 94 passed, 1 skipped (screenshots);
- a screenshot run of all 11 views, dark/light 1440 and dark 375, with page errors [].

Fixed after the verifier:
- The Alt+digit shortcuts are restored to the pre-redesign mapping (Alt+1 Path Fan … Alt+4 Forecast, Alt+5 Backtest … Alt+0 Console). Tests were updated, and the vitest and keyboard e2e runs pass.

Known limits (not fixed):
- Many 3D scenes in one long session can hit Chromium's WebGL context cap, which caused 2 lost contexts with no visible effect. The app redraws on return.
- In the Engine Compare 2D fan, overlapping 90% bands of two engines blend into one colour.
- The Distribution density surface is still dominated by its early-horizon needle.
- The native date inputs have no outer focus ring.
- The PBO logit chart caption is truncated at 375 px.

Process notes:
- One shell builder, then 5 parallel view builders with disjoint file ownership (`wave8.json`), then an e2e builder.
- Two fix rounds came from orchestrator screenshot review. The most important fix was a WebGL bug: hidden views held contexts, and a lost context turned 3D off permanently. Now contexts are released on hide and retried on show.
- One usage-limit interruption; the builders were resumed with SendMessage.
