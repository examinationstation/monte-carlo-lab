# Bug audit brief (read-only auditors)

Project: Omega Monte Carlo Lab, a local research app. The backend is FastAPI with Monte Carlo engines, forecast models and backtests. The frontend is React, Vite and Plotly. Read `CLAUDE.md` first: it holds the conventions every finding is judged against (log returns, daily parameters, UTC, seeds, no lookahead, float32 paths, no invented numbers). Also skim `docs/LESSONS.md` to see what went wrong before.

## Your job
Find **real** bugs in your area: hidden bugs, broken edge cases, silent failures. **Do not edit any source, test or config file.** You may write throwaway probe scripts in your scratchpad directory, never in the repo. Run them with:
- backend: `backend\.venv\Scripts\python.exe` (Python 3.12; never bare `python`), run from `backend/`;
- frontend: from `frontend/`, with Playwright `channel: 'msedge'` and `--output` pointed at a temp directory.

Servers run at :8000 and :5173. Do not start or stop them, and do not run the full test suites (the orchestrator does that).

Hunt for:
1. **Runtime and async bugs:**
   - unhandled promise rejections and missing `await`;
   - races (including between background jobs, cancellation and the run store);
   - infinite effects and render loops;
   - null or undefined access;
   - exceptions swallowed into wrong results;
   - NaN or inf leaking into JSON or the UI;
   - off-by-one errors;
   - dtype and unit mistakes;
   - timezone mistakes;
   - determinism, meaning a seed that is not respected.
2. **Broken wiring and data flow:**
   - UI calling wrong routes or sending mismatched payloads compared with `backend/api/schemas.py`;
   - state that fails to update or persist;
   - stale results shown for a new input;
   - cancel paths that don't stop work;
   - caches keyed wrongly.
3. **Security** (it is a local app, so judge proportionately):
   - path traversal through symbols or file names;
   - unbounded inputs that can exhaust memory or CPU past the documented limits;
   - CORS or bind address wider than localhost;
   - unsafe markdown or HTML rendering;
   - secrets or absolute personal paths in tracked files;
   - `eval` or `pickle` of untrusted data.
4. **Edge cases and UI states:**
   - empty, single-row, constant or all-NaN data;
   - very short histories;
   - missing loading, error or empty states;
   - double submission;
   - mobile layout;
   - dead links;
   - inputs that accept invalid values.
5. **Statistical correctness** (backend): wrong formulas, wrong annualisation, lookahead leaks, a wrong sign on losses, and percentiles with the wrong tail.

## Standard of proof
A finding is **CONFIRMED** only if you reproduced it: a command, a probe script's output, or a precise code trace with concrete input leading to wrong output or a crash. Otherwise mark it **SUSPECTED**. Lint-style or taste issues are not bugs; list them only under "Minor" if they can actually mislead or break something. Prefer 5 real bugs to 30 nitpicks. Check that an existing test does not already cover the case and that the behaviour is not deliberate: read the nearby comments, `docs/DECISIONS.md` and `docs/LESSONS.md`.

## Report
Write exactly one file, your `owns` path under `docs/audit/`, with this layout:

```
# <area> audit
## Findings
| ID | Severity | Status | File:line | What breaks (one sentence) | Repro / evidence | Smallest fix |
(Severity: Critical = wrong numbers shown to the user, data loss, crash of a main flow, or a security hole; Moderate = an edge case that breaks or misleads, a race, or a failure without an error message; Minor = cosmetic, or a rare path with a clear error.)
## Checked and fine
(short bullet list of what you examined and found correct, so the orchestrator knows the coverage)
## Needs the user's attention
(env vars, data or provider limits, anything that cannot be fixed in code)
```

Then reply with: your report's path, the count of findings by severity and status, and the three most important findings, in under 15 lines.
