# Decisions (ADR log)

| # | Date | Decision | Why |
|---|---|---|---|
| 1 | 2026-11-24 | Build in `<repo>`, not `Documents\Projects\...` | It's the working folder the user opened. Cheap to move later |
| 2 | 2026-11-24 | Don't edit system PATH; use `backend\.venv\Scripts\python.exe` | Bare `python` is 3.8. Editing system PATH could break other tools |
| 3 | 2026-11-24 | `scripts/dev.ps1` is the one-command launcher; `make dev` only if make gets installed | make isn't on Windows by default |
| 4 | 2026-11-24 | Engines use daily log-return parameters, `dt = 1` step | One unit convention prevents the "paths explode" class of bugs (§10) |
| 5 | 2026-11-24 | Endpoints are sync by default, with a `?background=true` job + WS progress | A thin e2e first; long runs still get progress |
| 6 | 2026-11-24 | Plotly WebGL (`scattergl`) for 2D, Plotly `scatter3d`/surface for 3D; deck.gl/three.js only if Plotly 3D fails the perf target | One chart library first, fewer moving parts |
| 7 | 2026-11-24 | Run store in DuckDB, price cache in Parquet | Per spec §8; DuckDB is a single file, no server |
| 9 | 2026-11-24 | Pin `typescript ~5.9.3`; removed `.npmrc` `legacy-peer-deps` | TS 7.0.2 (native port) has no JS `ts.factory`, so openapi-typescript crashed (`Cannot read properties of undefined (reading 'createKeywordTypeNode')`). An npm `overrides` entry didn't help (it's a peer dep). After pinning: typegen OK (877 lines), build and test pass |
| 10 | 2026-11-24 | `engine_params`/`mode_params`/`strategy_params` stay `dict[str, Any]`. Each engine/mode declares `param_keys` and raises on unknown keys, which the API maps to 422. Typed unions are revisited in Wave 5 if the UI needs them | Unions for 13 engines × 9 modes would freeze param names before the engines exist |
| 11 | 2026-11-24 | Contract rev 4: every forecast model returns SAMPLES of cumulative log returns. CRPS, PIT, coverage and pinball are computed centrally from samples. Models fit on a frame ending at the origin, with ppy passed explicitly | The same metric code for every model makes comparisons fair. It fixes Wave 2 verifier risks 1, 2, 4 and 7 |
| 12 | 2026-11-24 | Deep models (LSTM/GRU/TFT-lite) are declared in the registry but unavailable: torch isn't installed and the download (~200 MB+) needs the user's OK | Spec marks them optional. Ask before installing. **Superseded 2026-11-25 (Wave 7):** the user asked for torch; the CPU wheel is installed and `models/deep.py` is built. Without torch the three models still show as unavailable (501 with this message) |
| 8 | 2026-11-24 | No advisor tool in this session. Fresh-context verifier agents stand in at the four advisor points | Tool is unavailable; told the user |
| 13 | 2026-11-24 | Contract rev 5 (backtesting): `Strategy` protocol with a mandatory poison-after-t causality test; `LABEL_SPAN = 2` rows for purge; folds as row-index arrays (disjoint unions allowed); every config tried is a trial in a persisted `TrialMatrix` (PBO/DSR); `mode_params` validated against typed per-mode models (`MODE_PARAMS`) inside `BacktestRequest`, units = rows; NaN opens counted and surfaced | Closes Wave 3 verifier risks 2-8 and 10. The typed per-mode models partly supersede #10 for modes |
| 14 | 2026-11-24 | Plotly config has no cloud or share buttons: `showSendToCloud` and `showEditInChartStudio` are false, those modebar buttons and the logo are removed, and callers cannot re-enable them (`PLOT_CONFIG` in `frontend/src/charts/usePlotly.ts`) | Privacy. A chart must never offer to upload data to a third party. Checked in the browser: no external requests (`docs/verify/wave5.md`) |
| 15 | 2026-11-24 | The Console view renders `docs/` markdown as React text only: its small renderer builds React elements, never HTML, and shows links and images as literal text (`frontend/src/views/console/markdown.tsx`) | Safe by construction: `<script>` or `onerror` in a doc is shown as text and never parsed. Covered by `markdown.test.tsx` (`docs/verify/wave5.md`) |
| 16 | 2026-11-24 | Unknown symbol policy (Wave 6): in `source=auto`, a symbol that the real sources answer "no such symbol" for returns 404, not SAMPLE data. SAMPLE fallback is used only on an upstream outage or unexpected error; the 404 reads `unknown symbol X (tried ...)`. `source=sample` is unchanged | Silent synthetic prices for a real-looking typo was a risk in `docs/verify/wave5.md`. SAMPLE stays labelled in every view when it is used |

## Wave 14 palette (2026-12-08): harbor wins

Blind test, 4 personas (first-time visitor, quant, design critic, mobile user), palettes shown as X/Y/Z in a per-reviewer random order, scored on colour appeal, first impression, credibility, legibility (max 40 each). Reports: `docs/review/wave14-palette-r1.md` to `r4.md`.

| Palette | r1 | r2 | r3 | r4 | Total |
|---|---|---|---|---|---|
| harbor (warm cream, deep teal) | 34 | 29 | 33 | 34 | **130** |
| linen (warm greige, navy) | 30 | 32 | 28 | 28 | 118 |
| ledger (refined Wave 13 neutral) | 28 | 30 | 27 | 28 | 113 |

Winner: **harbor**. Three of four reviewers ranked it first. w14-palette-prune keeps harbor as the only palette and applies the reviewers' requested tweaks:
1. Separate the teal accent from the gain green (r1, r4): move the accent toward blue or the gain green toward a purer green, so accent and gain read as different meanings. Keep the >= 30 degree hue test, raise it to >= 40.
2. Lift the outer fan bands in dark mode (r1, r2, r3) while the median keeps 3:1 on the surface.
3. Make the light cream canvas slightly less yellow (r3); keep it warm.
All AA tests still pass in light and dark.
