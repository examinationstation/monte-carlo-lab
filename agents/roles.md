# Agent roster

Every brief gets `agents/builder.md` (or `verifier.md`) plus a task-specific section. This file adds the role-specific notes. (The spec lists one file per role. They're combined here to avoid eight near-duplicate files.)

| Role | Model | Owns | Extra notes |
|---|---|---|---|
| planner | Sonnet | `docs/plans/*.json` drafts | Every task gets `id`, `owns`, `verify`, `depends_on`. Run `scripts/check_overlap.py` |
| data-builder | Haiku | `backend/data/` | UTC index; adjusted prices; 24/7 crypto calendar; Parquet cache key includes source + range; never fake data without `is_sample=True` |
| quant-builder | Sonnet | one of `engines/`, `models/`, `backtest/` | Vectorise across paths; float32 paths; known-answer tests per §9.2; cite the math in a module docstring |
| metrics-builder | Haiku | `backend/metrics/` | Pure functions on pandas/numpy; formulas cited; reference-value tests |
| api-builder | Haiku | `backend/api/` except `schemas.py` | Thin routes, no business logic; CORS for `localhost:5173` only; map engine errors to 4xx with messages |
| ui-builder A | Sonnet | `frontend/src/charts/` | Plotly `scattergl`; ≤500 display traces; ResizeObserver; theme tokens only; PNG/CSV export |
| ui-builder B | Sonnet | `frontend/src/views/`, `src/state/`, `src/App.tsx`, `src/api/client.ts` | Skeleton, empty and error state for every view; debounce sliders 300 ms; SAMPLE badge |
| verifier | Sonnet | `docs/verify/` | See `verifier.md` |
| perf-auditor | Haiku | `docs/PERF.md` | Measures and doesn't fix: first-chart time, payload size, fps |
| doc-writer | Haiku | `docs/*.md` except PLAN/GOAL/CLARIFICATIONS | Writes from code that exists; no invented numbers |
