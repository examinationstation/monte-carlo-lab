# Release verification (2026-12-14)

| Check | Result |
|---|---|
| Secret scan, full history (gitleaks 8.30.1 + manual patterns) | No leaks. Only variable names, an empty `TWELVEDATA_API_KEY=` in `.env.example`, and labelled hashes |
| Tracked local-only files | None tracked now or in history. `git ls-files -ci --exclude-standard` is empty |
| Personal info | A personal email was the author of 2 GitHub merge commits. Rewritten to the GitHub noreply address with `git filter-branch --env-filter`; the published history contains only noreply addresses |
| Rewrite safety | Mirror backup made first. `b1db55a` became `585c2e2` with an identical tree, date and message |
| Backend fast tests (`-m "not slow and not network"`) | 1026 passed, 24 deselected, 0 failed |
| Frontend | `npm run build` passes; vitest 106 files, 1218 tests passed |
| Fresh clone | New folder, new venv from `requirements.lock`, backend starts, `/health` ok with all 13 engines, no `.env` needed |
| Same seed | GBM on SAMPLE SPY data, seed 42, 2000 paths, 252 days: sha256 `c9c5196c…` before and after cleanup |
| Tag | `v1.0` on `585c2e2` (the article's code) |
