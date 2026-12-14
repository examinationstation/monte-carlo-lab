# Lessons

General lessons found during the build. Proposed skill/agent updates go to the user and are never applied silently.

## Wave 0
- **Check toolchain majors before the first build.** TS 7 (native port) dropped the JS compiler API, which silently broke a codegen tool that only declared a peer dependency. Run codegen once in Wave 0, not when it's first needed.
- **npm `overrides` doesn't nest a second copy of a peer dependency.** Pin the root version instead.
- **A fresh verifier on the contracts caught 15 issues** (path traversal via symbol in the cache key, inf/nan in JSON, undefined units) that would have cost a wave each later. Keep this step. *Proposed for omega-agent-orchestration:* "Verify contracts with a fresh agent before Wave 1."
- PowerShell 5.1 `Out-File` writes a UTF-8 BOM.

## Audit round (2026-11-29)
- **Parallel builders must never run tree-wide git commands.** Three fixers used `git stash` or `git checkout` to prove their tests failed before the fix; one stash swept every fixer's edits and its pop conflicted. Nothing was lost only because the orchestrator diffed the stash against the tree. Rule for every brief: prove fail-before by reverting your own file with the Edit tool or a scratch copy, never with git.
- **An audit needs a standard of proof.** Requiring "CONFIRMED by repro or SUSPECTED" kept 69 findings mostly real; the verifier then caught a fix that over-reached (all dots to dashes broke VOD.L).
- **A speed test is a contract.** Moving the fan to all paths (correctness) broke a 2.5 s budget; dropping a float64 copy restored it with identical numbers. Measure on an idle machine before blaming load.

## Wave 10
- **A word rule needs a dictionary and a scanner, not a reminder.** "No underscores or dashes" touched every view, Plotly text and docs. One shared `words.ts` plus an e2e scan of all visible text (options, tooltips, aria labels, SVG text) made it enforceable; a builder-run grep would have missed tooltips and Plotly hovers.
- **Portals escape scoped CSS variables.** The gallery lightbox, portalled to `body`, lost the variables defined on the view root and rendered transparent in the light theme. Define tokens that portalled overlays use on `:root`.
- **Stored figures carry their theme.** Anything saved and redrawn later (gallery) must be re-themed at draw time, or a chart made in one theme is unreadable in the other.
- **A flaky-looking test can be a real bug.** The terrain drag test passed alone and failed in sequence; the cause was real: Plotly moves the live gl3d camera on a drag without writing `layout.scene.camera`, so the orbit snapped the view back. Read the live state (`_scene.getCamera()`), not the layout.
- **Rename labels, then grep the e2e helpers.** Full-word labels broke fifteen e2e selectors in shared helpers that no view builder owned. Plan a helper-update step owned by one task, and import display names (`engineName`) into e2e instead of hard-coding them.

## Wave 9
- **Test with motion ON.** The layout tests emulated reduced motion for stable screenshots, which also switched off the very animation causing two bugs. `animation-fill-mode: both` kept `filter`/`transform` on the view wrapper, which trapped `position: fixed` descendants (the rail and fullscreen charts). Rule: run at least one layout pass with animations enabled, and render overlays through a portal.
- **Contrast tests must model the real backdrop.** A token test with a guessed "worst case" passed while real pixels under glass measured 3.4:1. Derive the worst case from the code that paints the background (its palette and strength caps), and keep one real-pixel screenshot measurement.
- **The orchestrator's own probe beats the builder's report again.** Both regressions were found by a short headless script run on an idle machine, after builders reported green.

## Wave 8
- **A shared UI kit first, then parallel views, works.** One builder made the tokens, components and `ui_kit.md`. Five view builders then worked in parallel with no merge conflicts. The kit doc was the whole interface between them.
- **Keep-alive views have hidden costs in WebGL.** Every mounted 3D chart holds browser WebGL contexts (Chromium caps them at about 16). Once the cap was hit, a lost context turned 3D off permanently and the app showed a false "WebGL unavailable". Rule: release GPU resources when a view is hidden, and retry after a loss instead of falling back for good.
- **Screenshot review by the orchestrator found what every test missed:** the false WebGL banner, developer-jargon model descriptions, stuck tooltips and clipped chips. Tests check behaviour; a human-eye pass checks the product.
- **"Keep everything the same" includes muscle memory.** Regrouping the nav silently remapped the Alt+digit shortcuts. Keep user-facing bindings stable unless asked.

## Wave 7
- **Tests that encode the environment break when it changes.** Two tests assumed torch was missing (`"lstm" if unavailable else ...`). Installing torch made one take a branch that tested something else. Rule: force the condition under test with a monkeypatch; don't read it from the machine.
- **A dependency is not the feature.** "Install torch" would have changed nothing visible, because the models were only declared. Check that the code behind a registry entry exists before promising what an install will unlock.

## Wave 6
- **A fresh-clone test finds what a warm machine hides.** The first-run setup died on an `npm warn` line: PowerShell 5.1 with `$ErrorActionPreference='Stop'` turns redirected native stderr into a terminating error. No test on the dev machine ever ran that path. Rule: judge native tools by exit code (`Invoke-Native`), and run the real setup script in an empty copy before sign-off.
- **Estimates must err high.** A 2× optimistic run-time estimate quietly sent a 30 s job down the sync path, with no progress and no server-side cancel. Calibrate on the whole pipeline at realistic sizes, then add a safety factor.
- **Async rendering moves races into tests.** Lazy-loading Plotly made drawing asynchronous. Two tests that read mock calls right after the DOM appeared became flaky under load. Wait for the effect (`waitFor` on the mock), never for the DOM alone.
- **Don't launder a blocked action.** A builder asked the orchestrator to kill servers its own permission check refused. The orchestrator asked the user first.
- *Proposed for agents/verifier.md:* "Check GOAL items against a fresh clone, and grep docs for personal data before any git init or push."

## Wave 5
- **A typecheck that checks nothing is worse than none.** `tsc --noEmit -p .` on a references-only root tsconfig exits 0 for any code. A builder caught it mid-wave. Rule: prove a gate can fail (break one thing on purpose) the first time you rely on it.
- **jsdom can't see layout, WebGL, or Plotly's coordinate rules.** All six view builders passed their unit tests, yet the real browser showed:
  - collapsed heatmaps (numeric-looking category labels read as coordinates);
  - an empty violin;
  - a 3D surface dominated by t=0;
  - results lost on tab switch;
  - 375 px overflow.
  Browser review by the orchestrator, then a Playwright layout test, found every one.
- **Grid items default to `min-width: auto`.** A wide table inside `display:grid` widens the page unless the column is `minmax(0,1fr)`. It recurred in three views, so it belongs in the UI brief.
- **Measure perf on the real thing, and check the measurement too.** The hidden browser pane throttles rAF (4 s "toggle"). Headless Playwright with a real GPU gave honest numbers and showed that a "prefetch" never fired.
- **Cancel must be wired end to end.** UI → API flag → every long loop. Each layer was tested alone, but event mode and forecast never polled the flag.
- *Proposed for docs/plans/ui_brief.md (future UI waves):* "Every grid/flex container that can hold a table or chart uses minmax(0,1fr)/min-w-0; category-axis annotations use indices; prove the typecheck command fails on a deliberate error."

## Wave 4
- **Define shared domain words once, in the contract.** "Trade" was being defined three ways (resample, metrics, engine). One message fixed it before integration; it should have been in `core/types.py` from the start.
- **Counting trials is a statistics decision, not bookkeeping.** Re-running the same config as a "new trial" silently inflated deflation, and a missing variance made DSR silently equal PSR. Rule: when a correction lacks its input, return None and say why, never fall back quietly.
- **Units again:** market impact was dimensionally inert (ADV in dollars, notional 1.0). The cost test passed because it used the same wrong units. Known-answer tests need realistic magnitudes, not only formula equality.
- **`pytest.ini` addopts `-q` plus a CLI `-q` hides the pass-count line.** Use `-o addopts=""` when you need the summary.
- *Proposed for agents/builder.md:* "Every number with a unit (currency, rows, days, bps) gets the unit in its name or docstring, and one test at a realistic magnitude."

## Wave 3
- **An adversarial leakage audit is the right gate for forecasting.** Poisoning every post-origin price and requiring bit-identical forecasts, for every model, is cheap and decisive. Keep it as a standing test pattern for strategies in Wave 4.
- **Statistics bugs hide in units, not formulas.** The DM test was formula-perfect (it matched statsmodels to 1e-18) but used a bandwidth in days on a series indexed by origins. Lesson: for any HAC or overlap correction, ask "in units of what index?"
- **Honest null results are a feature.** On SPY no model significantly beats the random walk, and the app says so. The verifier was told to treat any "significant" win as suspect until it passed the leakage audit.
- **Scan for failures before fixing them.** The GARCH builder scanned rolling windows, found 205 failing windows, and in doing so discovered a second, latent bug (the EGARCH retry path built 1 start value instead of 6).
- **Builders can be confidently wrong about the environment** ("pytest-timeout isn't installed"). Verify claims about tooling with one command.
- *Proposed for fable-playbook §3:* "When a test or metric has a correction for dependence (HAC, overlap, purge), test it against a case where the correct lag is known in closed form."

## Wave 13
- **Wave 13: an "About X" info button breaks loose getByLabel.** Naming 40 info buttons "About Source" made every `getByLabel('Source')` in e2e a strict mode violation (17 failures from one change). The e2e helpers now use `{ exact: true }`; any new aria-label that contains a field label must be checked against e2e queries, as in Wave 12.
- **Wave 13: a fix can introduce its own medium bug.** The inert background added for dialogs broke focus return (two effects, cleanup order, and in dev the StrictMode re run read the dialog's own input as the opener). A deferred microtask did not fix it; one effect that records the opener in a ref and clears inert before focusing did. Only a re-review and a live browser probe caught it; jsdom does not model inert focus.
- **Wave 13: re-review is not optional.** Round 1 fixed most editor findings but introduced two medium issues (symbol typing blanked the chart; histogram labels collided worse). Sending the same editors back with "mark FIXED, PARTLY, OPEN and list NEW" found them in minutes.
- **Wave 13: native form validation can disable a button silently.** A number field with step 0.5 showing a fitted 14.9 blocked the form submit, so Run did nothing after a first result; only an e2e spec clicking the real button found it. Use `step="any"` on display-precision number inputs.
- **Wave 13: perf scales with what is drawn, not what is computed.** The Paths view cost grew with the horizon (1.26M drawn points). Decimating drawn points to 1000 per path (values still from the full data) took 19,800 x 2520 from 1.84 s to about 0.9 to 1.0 s.
- **Wave 13: the backend can die with WinError 64** (asyncio proactor accept failure on Windows) during long sessions; restart the dev server and rerun rather than debugging the app.

## Wave 2
- **A cross-engine sanity sweep on real data found a defect no unit test could:** GARCH/FHS used arch's Student-t *location* as the drift (SPY 27%/yr vs 14% sample), so engines differed by drift rather than by risk model. Each engine passed its own known-answer tests. Lesson: after parallel builds, compare the parts against EACH OTHER on the same real input. That's now the CLAUDE.md "Drift comparability" rule.
- **"Fix by rounding" didn't fix non-determinism.** Rounding to 10 significant digits can't absorb a 1e-7 relative difference. The real cause was the BLAS thread count; fixed with threadpoolctl and proven by a cross-thread subprocess test. Lesson: read the size of the discrepancy before accepting a numeric fix.
- **Seam bugs live between two correct builders:** the UI sent `copula_family` and the engine supported `family`, but the service never passed it. Only an end-to-end run with a check on `params.family` caught it.
- **Builders stopped mid-task (usage limit) left recoverable work.** The per-engine file ownership meant each partial engine could be re-tested and resumed independently. Keep ownership granular.
- *Proposed for agents/builder.md:* "Before reporting a numeric fix, state the magnitude of the original discrepancy and show the fix addresses that magnitude."

## Wave 1
- **Unit tests passed while the real browser showed two real defects** (slow API from DuckDB connect/checkpoint per call, and bands hidden by the path cloud). Lesson: every UI or perf task gets an orchestrator check in the real browser, not just vitest.
- **Profile before fixing.** The first hypothesis for the slow API (response validation) was wrong at 3 ms, and so was the second (jsonable_encoder, 55 ms). cProfile found the store (0.56 s). Disproving hypotheses cheaply saved a wrong fix.
- **Fresh verifier with an independent MC** found contract-level bugs that the builders' own tests couldn't (a test asserting a formula identical to the implementation; yfinance `Close` already being split-adjusted). *Proposed for fable-playbook §3:* "Known-answer tests must use an independent anchor (analytic formula or separate implementation), never the implementation's own formula."
- **Builders repeatedly wrote BOMs** via `Set-Content`. Briefs must say "Write/Edit tools only". *Proposed for agents/builder.md.*
- **Resuming the same builder with SendMessage for fix rounds** worked well: it keeps context and costs less than a fresh agent. Briefs should say "write files with the Write tool or .NET UTF8Encoding(false)".
- **Wave 12: an accessible name is a test contract.** Merging the Engine parameters drawer into Advanced gave a section aria-label containing "Engine", and 7 e2e tests using getByLabel('Engine') broke with a strict mode violation (the verifier first mistook one for the known flaky test). Check new aria-labels against e2e getByLabel queries.
- **Wave 12: look at canvas output.** The intro fan passed all unit tests but drew in the bottom third of the frame (linear axis 20 to 320 for a half year fan). Only the orchestrator's browser screenshot caught it.

## Wave 14
- **Blind review beat opinion.** Per-reviewer random letters and a two-step reveal kept the scores honest. Round 1 after the restyle showed the new look lost on Simplicity (7.0 against the old 7.8), and all four reviewers gave the same reason: the old opener let you try sliders on the home page. One targeted fix (a Look ahead control and the verdict on the dashboard) took it to 8.0.
- **Measure perf on the production build.** The dev server's React development mode (jsxDEV and the React 19 prop diff logging) took most of the CPU during a live slider drag. The drag measured p95 49 ms on the dev server and 24 ms (with 0 long tasks) on `vite preview`. The perf report now says which server it measured.
- **Profile before fixing, again.** Turning the live result renders off (a very long throttle) isolated the cost in one run: per-move work was cheap (p95 12 ms), and each live result cost about 300 ms of main thread. Fixes: live runs at least 700 ms apart, and back to back results swap in without the per-frame morph restyles.
- **Smooth scrolling breaks pointer tests.** `scroll-behavior: smooth` meant a bounding box read right after `scrollIntoView` was mid-scroll, so a drag hit empty space about one run in three. Test helpers scroll with `behavior: 'instant'`. A test that measures a live drag must also assert that the drag did something (live requests > 1); otherwise it passes while measuring nothing.
- **Agents hit the usage limit twice.** Resuming each agent with SendMessage kept its context, and the reviewers' round 2 cost one tool call each.

## Release v1.0
- **Web merges leak the account email.** The only personal data in the whole history came from two "Merge pull request" commits made on github.com, which used the account's private email as author. Every commit made locally used the noreply address. Turn on GitHub's email privacy settings before merging on the web, and check `git log --format='%ae %ce'` before any public release.
- **Rewritten history should go to a new repo.** Old commits stay reachable through the PR pages of the original repo, so a force-push there does not fully remove them. Publishing the cleaned history to a fresh repo does.
- **Audit reports can leak what they found.** The first drafts of the privacy reports quoted the username, a vault folder name and an email prefix. Scan the reports themselves before committing them.
- **The repo's pytest settings hide the summary line.** Use `-o addopts=""` when you need pass and fail counts.
