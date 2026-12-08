# Wave 13 code editor review (read-only)

Scope: `git diff main...HEAD -- frontend/src frontend/tests` (205 files) plus current tree. I did not run the tests. `npm run lint`: 0 errors, 165 warnings, all of the kind `react(refs)`, `set-state-in-effect`, `only-export-components`, `preserve-manual-memoization`. I could not diff against main without touching the tree, so attribution is by file: only the new or rewritten files are listed below. Most of the 165 pre-date the wave.

Overall: token hygiene is good. There is no hex, rgb(), purple, gradient, glow, mesh, sheen, display font or backdrop-blur left in `src` (outside `plotTheme.ts`), and the legacy aliases (`--elevated`, `--up`, `--down`, `--warn`, `--info`, `--text-dim`) are gone from `theme.css`. All `theme.css` classes are referenced. Findings are mostly dead kit surface, a few real behaviour risks, and arbitrary sizes.

## HIGH

None that break the request path. The auto update uses `sim.run()` and reads `useSimStore.getState().toRequest()` at fire time, so request bodies are unchanged and not stale. See M1 and M2 for the nearest risks.

## MEDIUM

**M1. Auto update calls `cancel()` before `run()`; this is redundant and misleading.**
`views/simulate/useAutoUpdate.ts:56-58`: `if (cur.status === 'pending') cur.cancel(); cur.run()`.
Evidence: `api/useJob.ts` `start()` (l.~92) already calls `teardown()` and `++token`, so any older run's callbacks are ignored (`live()` checks), so there is no stale-result race. `cancel()` on a sync run bumps the token and sets status `cancelled` for one render before `start` overrides it. On a background run it POSTs `/runs/{id}/cancel`, and a 30 s `CANCEL_GRACE_MS` timer is armed (it is cleared by `start`'s teardown, so no leak).
Risk: a brief `sim.cancelled` flash ("Cancelled. Press Run to start again.", `simulate/index.tsx:57`) and a needless server cancel call.
Fix: delete lines 56-57 (`const cur = ...; if (...) cur.cancel()`) and call `latest.current.sim.run()`. Keep the server cancel only if you want to free the backend: in that case call `cancel()` only when `sim.background` is true. Update `tests/sim/autoupdate.test.tsx` if it asserts the cancel.

**M2. `dropLive` on `onKeyUp` and `onBlur` of the params container resets the live readout while typing.**
`views/simulate/SimForm.tsx:~326` (`<div className="grid gap-4" onPointerUp={dropLive} onBlur={dropLive} onKeyUp={dropLive}>`).
Evidence: `onFieldChange` in `components/Slider.tsx:~165` calls `onChange(n)` which sets `live`; the keyup that follows every keystroke bubbles to the container and runs `setLive({})`. `driftShown` falls back to the stored override and the slider thumb jumps back, while the field text stays on `draft`. Typing "12" shows a thumb that never follows.
Fix: drop `onKeyUp` and `onBlur` from the container. Clear `live` in `commitParam` (already done) and add `onBlur` on the SliderField for an abandoned invalid draft only. Or key the clear on `pointerup` only. Add a test: type in the drift field, assert the range `value` follows before blur.

**M3. `useFittedParams` mutates a ref during render and is order sensitive.**
`views/simulate/useFit.ts:19,22` (4 lint `refs` warnings). Under StrictMode or concurrent renders the write `fits.current[key] = result.params` is idempotent, so it is safe in practice, but the cache is unbounded (one entry per engine and data combination) and lost on remount.
Fix: low effort option is to leave it and add a comment. Better: keep the fit in `useSimStore` (`fitByKey`) set by a `useEffect` on `result`. Cap the map size at about 8 entries.

**M4. `useLastResult` writes a ref during render.**
`views/simulate/useAutoUpdate.ts:23-24`. Same warning class, and the cache never clears on a symbol or engine change. After an error the form shows the old chart next to inputs for a different symbol, though `SimulateView` marks it `stale` via `pending`.
Fix: if wanted, compare `last.data.symbol` and `last.engine` to the store and drop it on mismatch. At minimum, document that behaviour in `docs/design-system.md` 8.1.

**M5. Dead or near dead kit surface kept "for compatibility".**
- `components/Display.tsx:8-22` `MetricCard` is a legacy wrapper: only `tests/shell/kit.test.tsx` uses it, no view does. Fix: delete it (and its `index.ts:6` export), port the test to `StatCard`.
- `components/Card.tsx` `Panel`: 0 users (src and tests). Delete it and its export (`index.ts:8`).
- `components/ViewStub.tsx`: 0 users, 0 tests. Delete the file and its export (`index.ts:35`).
- `components/hooks.ts:112-117` `useToggle`: 0 users. Delete it and its export.
- `components/Feedback.tsx` `ProgressBar`: exported, used in `Feedback.tsx` only (and 1 test). Keep it internal and drop it from `index.ts:2`.
- Unused index exports (no consumer in src or tests): `HEALTH_POLL_MS`, `LogoMark`, `TOOLTIP_HOVER_MS`, `HOVER_CLOSE_MS`, `plainFigure`, `dismissToast`, `TOAST_MS`, `AdviceChip`. Remove them from `components/index.ts` (l.12,17,21,22,26,27,32,39) unless a test needs them.
- `components/StatCard.tsx:45`: default `testId = 'stat-tile'` and the `nativeTitle` prop exist only for the deleted `StatTile` and `MetricCard`. After the MetricCard deletion, drop `nativeTitle` (l.31, 54) and rename the testid (update tests with one sed).

**M6. Tooltip uses its own Escape listener instead of `useEscape`.**
`components/Tooltip.tsx:65-70` adds a raw window keydown. Inside a Dialog the first Esc closes both the tooltip and the dialog (the layer stack in `hooks.ts` ~l.95-110 is bypassed).
Fix: replace the effect with `useEscape(open, () => setOpen(false))`.

## LOW

**L1. Unused CSS variables in `theme.css`.**
- `--grid` (l.57, both themes): no consumer (grep of `src` finds none). Delete it, and in light l.~98.
- `--text-xs--line-height` through `--text-2xl--letter-spacing` (l.121-133): consumed implicitly by Tailwind `text-*`, so keep. `--c1..8` are read by `plotTheme.ts:136` through a template string (keep). `--color-*` aliases are used through utilities (keep).
- Note: `docs/design-system.md` 1.3 still lists the legacy name mapping (`--up`, `--down`, `--warn`, `--info`, `--text-dim`, `--elevated`) that no longer exists in `theme.css`. Fix the doc.

**L2. Arbitrary Tailwind sizes outside the 6-size scale** (fix or document as layout caps):
`App.tsx:128`, `TopBar.tsx:432`, `snapshot/Banner.tsx:19` all repeat `max-w-[1440px]` (3 copies: extract `--container` in `@theme` or a `PAGE` const in `styles.ts`). Others: `Dialog.tsx:11 max-w-[560px]`, `:60 pt-[12vh]`; `Feedback.tsx:114 min-w-[200px]`; `distribution/index.tsx:81 min-w-[240px]`; `Leaderboard.tsx:73,108,110`; `gallery/index.tsx:209`; `Lightbox.tsx:160 max-w-[1180px]`; `history/index.tsx:157`; `intro/index.tsx:39`; `console/index.tsx:191-192 w-[28%] w-[22%]`; `SimForm.tsx:165`; `TopBar.tsx:127`; `SymbolPicker.tsx:129`; `JumpMenu.tsx:125`. `Slider.tsx:49` `hover:...shadow-[0_0_0_4px_var(--accent-soft)]` is fine (token). Also `views/backtest/Results.tsx:212 style={{minWidth: 700}}`, `console/markdown.tsx:116,120,130` (`minWidth: 640` / `"5rem"`), `compare/index.tsx:162,489` and `convergence/index.tsx:201,318` (`maxHeight` 420/480 inline on `.ledger-wrap`): give `.ledger-wrap` a `--max-h` custom property or a `max-h-[...]` utility. Priority is low: no colour or type is involved.

**L3. Off grid spacing (half steps).** 14 uses of `gap-1.5`, 7 `mt-0.5`, 5 `gap-0.5`, 3 `py-0.5`, 2 `px-1.5`, and `gap-2.5` at `backtest/GridEditor.tsx:100`, `py-1.5` at `SymbolPicker.tsx:139`, `gap-5` at `backtest/index.tsx:83,109`. Fix with sed: `gap-1.5` to `gap-2`, `gap-2.5` to `gap-3`, `gap-5` to `gap-4` (or `gap-6`), `px-1.5` to `px-2`, `py-0.5` to `py-1`, `mt-0.5` to `mt-1`. Keep `gap-0.5` only in tight segmented controls (`Inputs.tsx:49`, `TopBar.tsx:442`) if the design system allows 2 px, else `gap-1`. Visual check needed.

**L4. Hand rolled card strings instead of `Card` or `.card`.** `rounded-lg border border-line bg-surface` repeated in `backtest/Results.tsx:333,339,345` (three alert banners; use `Notice tone="warning"` or `.card`), `SimulateView.tsx:69`, `Advanced.tsx:53`, `AssetFans.tsx:52`, `Toast.tsx:78`, `Dialog.tsx:73`. Panels `rounded-md border border-line bg-surface-2 p-3` repeat at `console/markdown.tsx:91`, `distribution/index.tsx:115`, `EngineParams.tsx:37`, `history/RunDetail.tsx:116`, `intro/FanIllustration.tsx:189`, `compare/index.tsx:415`. Add `INSET` (and `SURFACE`) to `components/styles.ts` and use it in these places. Note `border-l-[3px]` at `Display.tsx:~28` is also arbitrary.

**L5. Local number formatting.** Mostly clean. Remaining local formatters: `views/EngineParams.tsx:12,17` (`toPrecision(6/4)`), `charts/DiagnosticsTable.tsx:58` (`toPrecision(5)`), `charts/optimiser/figures.ts:32` (`toPrecision(4)`), `views/optimiser/trials.ts:13`, `simulate/SimForm.tsx:43` `round1`. Fix: add `fmtSig(v, sig)` to `lib/format.ts` and replace the four `toPrecision` copies (`Slider.tsx:41 clean` is a numeric cleaner, keep). Thin aliases `fmtNum/fmtPct/fmtSignedPct/fmtDd` in `backtest/Results.tsx:22-26`, `pct` in `compare/index.tsx:27`, `regime/index.tsx:19`, `densitySurface.ts:179` are 1 line wrappers: inline `fmtPct(...)` directly.

**L6. Lint warnings introduced by Wave 13 files** (new or rewritten): `views/simulate/useFit.ts` 5 `refs`; `views/simulate/useAutoUpdate.ts:23,24,38` `refs` and `:67` `set-state-in-effect`; `views/simulate/SimForm.tsx` 7 (`only-export-components` at l.26,28,36,46: move `nToPos`, `posToN`, `HORIZON_MARKS`, `isFitted` to `views/simulate/params.ts`; `refs` at l.271,273: use `useEffectEvent` or assign inside an effect; `set-state-in-effect` at l.83: symbol hits reset); `charts/sim/SimChart.tsx:20` (export of non component: move `drawInInTest` setter to `charts/sim/index.ts` or a `testHooks.ts`), `:79` `set-state-in-effect` (the `setRevealed(true)` branch: initialise via state function); `charts/distribution/DensityHeatmapChart.tsx:14,49` (move non component exports to a figure file); `components/TableCard.tsx:15` (move `cellText`); `components/hooks.ts:51` (`useCountUp` sets state in effect: unavoidable with the tween, add a single `// eslint-disable-next-line` with reason). Untouched by the wave: `api/useJob.ts`, `icons.tsx`, `words.ts`, `Drilldown.tsx`, `registry.tsx`.

**L7. `useCountUp` (`components/hooks.ts:42-80`) is correct.** The rAF is cancelled in cleanup, an interrupted tween restarts from `last.current`, reduced motion and tests short circuit, and the first value shows at once. Only nit: the `!finite` branch calls `setShown` in an effect with no cleanup, fine.

**L8. `SliderField` commit semantics are sound** (checked `Slider.tsx` l.108-205): the base value is captured on pointerdown or focus, a commit is skipped when the value is unchanged, key steps commit once per key repeat (auto update debounce at 400 ms absorbs holding an arrow key), invalid text never commits, and the blur path clears bases. Edge: `markClick` commits even if a field draft is open; harmless. A pointer drag released outside the window still fires `pointerup` on the range through native capture; `onBlur` also finishes it.

**L9. Listener, observer and rAF cleanup.** All checked sites clean up: `SimChart.tsx:68-71,84-91`, `FanIllustration.tsx:146-180`, `Tooltip.tsx:30,65-70`, `SimForm.tsx:276-282`, `useAutoUpdate.ts:69` (`useEffect(() => clear, [])`). No leaks found.

**L10. Dead files and tests.** No orphan source files (only `main.tsx` and `plotly.d.ts`, which are entry or ambient). No tests for deleted 3D, terrain, backdrop or cloud features remain (`git diff` shows them removed or renamed). `tests/shell/guards.test.ts` and `tokens.test.ts` cover the legacy token ban. `views/gallery/styles.ts` (66 lines of raw `.gx-*` CSS in a TS string) duplicates kit patterns (`.gx-coin`, `.gx-ledger-mini`); migrate to Tailwind and `.card` when touched next.

## Suggested order
1. M1, M2 (behaviour), M6.
2. M5 (delete about 8 dead exports, 3 files).
3. L6 lint moves for `SimForm` and `SimChart`.
4. L2, L3, L4 sed pass with a screenshot check.
5. L1 and the docs fix.

## Re-review (after b7819bb)

Lint now: 0 errors, 145 warnings (was 165). Checked by reading the code and grepping; I did not run tests.

### Original findings
- M1 FIXED: `useAutoUpdate.ts` cancels only when `cur.background`; sync runs are replaced by `run()`.
- M2 FIXED: `SimForm.tsx:293` keeps only `onPointerUp={dropLive}`; typing no longer resets the live value.
- M3 FIXED: `useFit.ts` holds the fits in state (Map, `FIT_CACHE_MAX` 8, oldest evicted). Render time setState is guarded by `fits.get(key) !== params`, so it settles after one extra render. No ref writes.
- M4 PARTLY: `useLastResult` is state based and drops the kept result on a symbol or engine mismatch. That introduced N1 (below).
- M5 FIXED: `MetricCard`, `Panel`, `ViewStub`, `useToggle` are gone. The unused exports are no longer exported (`TOOLTIP_HOVER_MS` etc. are now file local). `nativeTitle` stays because `backtest/Results.tsx` uses it.
- M6 PARTLY: `Tooltip` now uses `useEscape(open, fn, false)`. With `layer=false` it never joins the stack, so Esc over a dialog still closes the tooltip and the dialog together, as before. If one Esc should close only the tooltip, let it join the stack. Low.
- L1 FIXED (`--grid` removed). The design-system 1.3 legacy alias text was not re-checked.
- L2 PARTLY: `PAGE_MAX` is in `styles.ts` and used by `App.tsx` and `TopBar.tsx` (Banner not checked). About 34 other arbitrary `[..px|%|vh]` sizes remain. They are layout caps, no tokens involved.
- L3 MOSTLY FIXED: remaining are 5 `gap-0.5`, 2 `gap-1.5`, `p-0.5`, `pb-1.5`. Low.
- L4 PARTLY: `INSET` and `SURFACE` exist; only `SURFACE` is used (Dialog, Toast). `INSET` has no users and 6 inset strings are still hand written. Backtest banners now use `Notice`.
- L5 FIXED: `fmtSig` added and used. Left: `optimiser/trials.ts:13` and the aliases in `backtest/Results.tsx:22-26`. Low.
- L6 MOSTLY FIXED: `SimForm`, `SimChart`, `useFit`, `useAutoUpdate`, `TableCard` warnings are gone. Still open: `DensityHeatmapChart.tsx:14,49` (only-export-components).
- L7, L8, L9 OK. `drawIn.ts` holds the test setter.
- L10 OPEN (low): `views/gallery/styles.ts` still has raw `.gx-*` CSS.

### NEW findings
- N1 MEDIUM, `useAutoUpdate.ts:~25-30` with `SimForm.tsx` symbol input (l.104): `useLastResult` reads the live store symbol, which changes on every keystroke. Typing in the Symbol field blanks the chart and the stats immediately (EmptyState). `hasResult` becomes false, so `onCommit` returns early and no stale chip shows. Drift and vol also fall back to "Fitted on run". Fix: compare against the symbol and engine that were last run (`result.request`), or against the committed symbol, not the draft. Keep the engine check, since the engine commits through `setEngine`.
- N2 MEDIUM, `components/Dialog.tsx:29-56`: focus restore is broken by the new inert effect. React runs cleanups in declaration order, so `opener.focus()` (effect 1) runs while the opener is still inert (effect 2 cleanup runs after it). Focus is lost to `body` after closing a dialog. Fix: declare the inert effect first, or restore focus inside the inert cleanup after `inert = false`. Add a test: open the palette from a button, close it, `document.activeElement` is the button (jsdom has no `inert` semantics, so assert order or use the e2e).
- N3 LOW, `Dialog.tsx:~44`: nested dialogs skip nodes that are already inert (`sib.inert` check). If the outer dialog closes first, the app stays inert until the inner one closes, and the reverse order is fine. Rare; use a counter or a data attribute set to the owner id. Nodes added after mount (new toasts, popovers) are not inert.
- N4 LOW, `fanFigure.ts` `drawIndices`/`pathsXY`: decimation is correct. Index 0 and the last index are always kept, and values come from the full `paths` with `v === undefined` becoming NaN. `pathNear`, `readout` and the percentile bands still use the full data (`SimChart` passes `paths` unchanged). Stride sampling can drop narrow spikes (drawing only) and the last gap can be shorter than the stride. Make sure the perf test also asserts `pathsXY(...).y[last] === paths[i][len-1]`.
- N5 LOW, `SimChart.tsx:~76`: `heavy` skips the draw in above 600k points. Correct, and `revealed` becomes true at once. The `revealedFor === runId` check restarts correctly per run.
- N6 LOW, `usePlotly.ts:~265`: `aria-hidden` and `role="img"` are set after each successful draw (`run.then`), so they are reapplied after `Plotly.react` re-renders. Gap: a relayout or restyle done outside this effect (SimChart dimming) does not recreate `svg.main-svg`, so this is safe today. `role="img"` on the host hides its descendants, including any focusable overlay, so confirm that none sits inside `el` (the SimChart tooltip is outside, in its wrapper).
- N7 OK, request bodies: the diff touches no file under `api/` and not `toRequest()`; `useAutoUpdate` still calls `sim.run()`. `tests/sim/request.test` is the guard; I did not run it.

### Verdict
No HIGH items open. Two MEDIUM items are open: N1 (chart blanks while typing a symbol, auto update lost) and N2 (Dialog focus is not restored). M4 is partly open for the same reason as N1.
