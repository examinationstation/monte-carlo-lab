# Fix plan (wave B)

Source: the six reports in `docs/audit/`. Every fixer follows these rules:
- **Smallest clean change** per finding. Do not rewrite working architecture, swap libraries or restyle anything.
- **A regression test** for each fix, one that fails before the fix and passes after. Check that it fails first.
- **Edit only the files you own.** If a fix needs a file you do not own, stop and report it.
- Write files with Write/Edit only (no BOM). No git commit or push, and no installs.
- Run only your targeted tests. The orchestrator runs the full suites.
- Keep conventions from `CLAUDE.md`: log returns, daily params, ppy 252/365 via `core.types.periods_per_year`, UTC, seeds, float32 paths, and no invented numbers.
- Frontend text keeps the Wave 10 words rule: no underscores, no dashes and full words in anything visible, using `src/lib/words.ts`.

## Not fixed (documented instead)

| ID | Reason |
|---|---|
| E3, E4 | Heston, VG and NIG fit quality are statistical limitations of the estimators, not code slips. Document them in `docs/MODELS.md`; fixer F2 adds a one-line note there. |
| E8 | Suspected only. The convergence standard error for antithetic and QMC is labelled as approximate (F2 adds the note in the summary docstring and in a `warnings` entry when antithetic or QMC is on). |
| A3-13 | Not liquidating at the end of a backtest is the documented mark-to-market convention. Note it in `docs/MODELS.md`. |
| A6-12 | Rewriting code blocks in the Console is the Wave 10 words rule, deliberate. |
| A1-11, A1-12 | A cache key that changes daily, and runs with no retention. These are feature-sized, so they are reported to the user, not changed. |

## Fixers (disjoint file sets)

| Fixer | Owns | Findings |
|---|---|---|
| F1 backend API and data | `backend/api/**`, `backend/data/**`, `backend/tests/test_api*.py`, `backend/tests/test_data*.py`, `backend/tests/test_audit_api.py` (new) | A1-1 to A1-10, A3-02 (run plugins: strategy validated against the registry), A3-12, E6 (schema cap accounts for QMC rounding), A1-3 (backtest grid capped at `modes.MAX_CONFIGS` after de-duplication). |
| F2 engines and metrics | `backend/engines/**`, `backend/metrics/**`, `backend/tests/test_engine*.py`, `backend/tests/test_metrics*.py`, `backend/tests/test_audit_engines.py` (new), `docs/MODELS.md` | E1, E2, E5/A3-09, E7, E8 note, E9, E10, A3-03, A3-10, plus the E3/E4/A3-13 notes in MODELS.md. |
| F3 models and backtest | `backend/models/**`, `backend/backtest/**`, `backend/strategies_user/**`, `backend/tests/test_model*.py`, `backend/tests/test_backtest*.py`, `backend/tests/test_audit_backtest.py` (new) | A3-01, A3-04, A3-05, A3-06, A3-07, A3-08, A3-11, A6-1 backend half (`expand_grid` de-duplicates values). |
| F4 frontend shell | `frontend/src/components/**`, `frontend/src/gallery/**` except `types.ts`, `frontend/src/api/useJob.ts`, `frontend/src/views/home/**`, `frontend/src/views/gallery/**`, `frontend/tests/shell/**`, `frontend/tests/gallery/**`, `frontend/tests/home/**`, `frontend/tests/api/**` | A4-1 to A4-8. |
| F5 frontend simulate and predict | `frontend/src/views/{simulate,distribution,compare,convergence,regime,forecast}/**`, `SimulateView.tsx`, `EngineParams.tsx`, `useSimulate.ts`, `useEngines.ts`, `chartLookup.tsx`, `src/state/simStore.ts`, `src/charts/{PathFan,AssetFans,CorrelationHeatmap,DiagnosticsTable,VolFan,RegimeChart}.tsx`, `src/charts/{cloud,distribution,compare,convergence,regime,forecast}/**`, and the matching tests | A5-1 to A5-12. |
| F6 frontend strategy and tooling | `frontend/src/views/{backtest,optimiser,history,console}/**`, `src/charts/{backtest,optimiser}/**`, their tests, `scripts/check_overlap.py`, `README.md` | A6-1 frontend half, A6-2 to A6-11. |
