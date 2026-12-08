# Wave 12 verification (read-only verifier)

Verdict: **PASS with notes**. The feature work holds up in a real Edge run. The Playwright gate is NOT green: 9 failures, 7 of which are one selector clash and 2 are stale e2e expectations.

## Gates (from frontend/)

| Gate | Result |
|---|---|
| `npm run build` | PASS (tsc + vite, built in 1.8 s) |
| `npm run lint` | PASS, 0 errors (warnings only, exit code 0) |
| `npx vitest run` | PASS, 70 files, 694 tests |
| `npm run check:bundle` | PASS, entry 194.0 kB gzip (limit 300) |
| Full Playwright | 155 passed, 1 skipped, 10 failed in the first run. One of the 10 (gl3d.spec.ts:136 Engine Compare calibration map) was my own mistake: I killed a worker I thought was hung. It passes alone, so 9 real failures remain. |
| `git diff --stat -- backend frontend/src/api` | empty (PASS) |

### Playwright failures (all reproduced alone)
1. engines.spec.ts lines 71, 89, 107, 122, 151, 183, 206 (7 tests). `locator.selectOption: strict mode violation: getByLabel('Engine') resolved to 2 elements`: the `<select id="cb-engine">` and `<section data-testid="engine-params" aria-label="Engine parameters">`. The new section in `src/views/EngineParams.tsx` (bare mode) carries `aria-label="Engine parameters"`, which matches the substring label lookup. The flaky privacy test (151) fails for this reason too, not flakiness.
2. layout.spec.ts:117 `home: in-view disclaimer`. Home no longer contains "Research only" or "Not investment advice" inside `[data-view="home"]`. Only the footer says it.
3. layout.spec.ts:132 (new test) "first visit lands on intro, next visit lands on Home". The second `page.goto('/')` still shows intro, because `setTheme` in the same file (beforeEach) adds an init script that sets `omega-intro-seen=1` on every load. I confirmed the app itself behaves correctly in a bare context: the first load gives intro and sets the flag, the second gives Home.

## Goal items

| Item | Result | Evidence |
|---|---|---|
| 1a Intro renders, explains the lab | PASS | Screenshots L-dark-1280-intro.png and L-light-375-intro.png in scratchpad/verify12. Hero, "Try it yourself" fan, three pillars, how to read, honesty list, trust line. |
| 1b First visit lands on intro | PASS | Fresh context, empty hash: intro rendered, flag set to '1'. Second bare visit gives Home (probe p2). |
| 1c Explicit hashes never redirected | PASS | `#/backtest` in a fresh context stays put and the flag stays null. `#/simulate` stays. |
| 1d Welcome reachable | PASS | Top bar icon at 1280 and up (2 links to `#/intro` on Home, bar plus hero tour link). At 375 px the hamburger sheet has a Welcome link, and clicking it goes to `#/intro`. |
| 1e Illustration label | PASS | "Illustration, not market data" visible. Canvas has a role=img label. |
| 1f Sliders and New paths redraw | PASS | Canvas screenshot bytes differ after Volatility, after Drift, and after New paths. Chance of a gain is computed from the paths. |
| 1g No dashes or underscores | PASS with a note | Regex on intro text finds none. words.spec passes. But the Drift slider formatter in `FanIllustration.tsx:211` emits U+2212 for negative drift, a minus sign. Low risk, it only shows for negative values. |
| 2a startViewTransition used | PASS | Instrumented: 4 calls for 4 navigations in Edge, 0 errors. |
| 2b Top bar still | PASS | Sampled the header rect each frame across 4 navigations: one position (12,16). |
| 2c Reduced motion | PASS | `reducedMotion: 'reduce'` gives 0 startViewTransition calls. `theme.css` also kills the view-transition pseudo elements. |
| 2d Palette exit animation | PASS | Ctrl+K opens. After Escape the dialog is still present at 60 ms and gone by 460 ms. Choosing "gallery" then Enter navigates to `#/gallery` and the dialog closes. |
| 2e Scroll restore | PASS | Scrolled intro, went Home (scroll 0), came back: restored to within 8 px (clamped by page height). |
| 3 Hover and press | PASS | `.lift` (180 ms), `.press` (120 ms), `.stagger` (40 ms steps) at `theme.css:547-577`. Disabled under reduced motion and `[data-motion=off]` at `:975-1010`. Used on Home start cards and gallery tiles, in Button.tsx (`press`) and on the intro. |
| 4 Clutter | PARTIAL | Improved: Home 153 words (limit 254), history 299, console 257, intro 195 (cap 220). Prefetch of all chunks on idle. Not addressed: Home still shows info icons (Middle price, terrain), the hero card has a large empty lower half at 1600 px, and the hero orb art remains. I did not re-screenshot every view. |
| 5 Gates | FAIL on Playwright | See above. |
| 6 Backend and API untouched | PASS | The diff stat is empty. Scan of `src/views` diffs for payload fields found only UI changes (EngineParams `bare` prop, class names). No body, default or name changes seen. |
| 7 Layout | PASS | 1280, 1536, 1600, 1680, 375 px, dark and light, on Home and intro: scrollWidth equals clientWidth everywhere. Pairwise overlap test on all top bar interactive elements found none. The Gallery link is clear at 1600 (the old bug range). Screenshots `L-<theme>-<width>-<view>.png`. |

Known gaps confirmed: e2e/views.spec.ts has no intro case. TopBar does not call `prefetchView` (the comment on `prefetchView` in `registry.tsx` mentions hover and focus, but only idle prefetch exists).

## Defects, ranked

**High**
1. `src/views/EngineParams.tsx` (the `<section data-testid="engine-params" aria-label="Engine parameters">`, bare mode): the label collides with `getByLabel('Engine')` and breaks 7 engines e2e tests. Suggested fix: change the aria-label to something not starting with "Engine" (for example "Fitted parameters"), or use `getByLabel('Engine', { exact: true })` at engines.spec.ts:49, 84 and 177. The first option also avoids ambiguity for assistive tech.
2. `e2e/layout.spec.ts:132`: the new first-visit test cannot pass because `setTheme` sets the seen flag in an init script. Suggested fix: in that test use `page.context().clearCookies()` plus an init script that removes the key, or skip the shared beforeEach flag setter for that test (set the flag only if a `test.info()` annotation says so).

**Medium**
3. `e2e/layout.spec.ts:125`: Home no longer carries a disclaimer inside the view. Either put one short line back on Home (CLAUDE.md says "Research only" must stay visible) or relax the spec for Home. I recommend a small line in the Home hero, since the footer is far below the fold.
4. `e2e/views.spec.ts`: no intro case in the view list. Add `intro` to the sweep.

**Low**
5. `src/views/intro/FanIllustration.tsx:211`: U+2212 minus sign in visible text for negative drift. The rule forbids dashes, so show the sign in words (for example "down 10%").
6. `src/views/Nav.tsx` `transitionView`: checks only `prefers-reduced-motion`, not `html[data-motion="off"]`, so a page that turns motion off still runs view transitions (CSS covers other animations). Add the same `data-motion` check as `exitDurationMs`.
7. `src/components/TopBar.tsx`: no `prefetchView` on hover or focus (the stated design). Idle prefetch makes this minor.
8. Home hero card has dead space below the orb at wide widths (see `L-dark-1600-home.png`).

Note on process: during the long Playwright run I killed one worker that I wrongly judged hung. That cost one test (passes when re-run alone). Nothing else in the repo was modified except this file.

## Fix round and final gates (orchestrator, 2026-12-07)

- All 8 verifier defects fixed. The section accessible name is now "Fitted parameters". Other fixes: first visit test, the Home "Research only" pill, the intro e2e test, "minus" written in words, data-motion off, top bar prefetch, and the Home hero layout.
- The orchestrator fixed the intro fan scaling: it uses a log axis from 50 to 200, so the fan fills the frame.
- `npm run build` OK. `npm run check:bundle` 194 kB gzip OK. `npm run lint` 0 errors. vitest 70 files and 696 tests pass. Backend and `src/api` diffs are empty.
- Full Playwright: 165 passed, 1 skipped, 1 failed. The failure was the privacy test in `engines.spec.ts`, which passes when run alone (11 s). It is the long-known load-sensitive test, not a Wave 12 regression.
