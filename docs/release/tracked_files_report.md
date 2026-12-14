# Tracked-files audit (public-release readiness)

Scope: every file tracked now, every path in any commit on any ref (`git log --all`), and deleted paths. Read-only audit. Nothing was changed, staged, committed or pushed.

## Method

- Tracked now: `git ls-files` (886 files). Pattern match against the local-only categories.
- Ever tracked: `git log --all --name-only --format=` (932 distinct paths, 28 commits on all refs). Deleted: `git log --all --diff-filter=D --name-only` (42 paths). 46 historic paths are absent from the current tree.
- Risky names in history: `git log --all -- '.env' '.env.*' '.claude/launch.json' '.claude/settings.local.json' 'backend/.cache' '*.duckdb' '*.log' '*.pids'` and a pattern scan of all historic paths.
- Sizes: `stat` over every tracked file (largest 244 KB). History blobs: `git rev-list --objects --all | git cat-file --batch-check`, filtered to blobs over 1 MB (none). `.git` is 23 MB.
- Username and path content: `git grep -I -i -e <username> -e 'C:\\Users' -e 'C:/Users'` on the tree; the same grep on every one of the 28 commits; raw byte scan (`grep -a`) of all 299 tracked images and fonts, since `-I` skips binaries.
- Secrets: regex scan for AWS, OpenAI-style, GitHub, Slack and private-key shapes, plus generic `key|token|secret|password = <16+ chars>` assignments, on the tree and every commit.
- `.env.example`: variable names and a value-presence check only (no values printed).
- `.claude/launch.json` and on-disk artifacts: `ls`, `find` and `git ls-files --others --ignored`. Nothing was printed except counts.

## Summary

| Category | Tracked now | In any commit | Result |
|---|---|---|---|
| `.env` / `.env.*` (real) | no (none on disk) | no | OK |
| `.env.example` | yes | yes (`a667134`) | OK, placeholder template |
| `backend/.cache/`, parquet, duckdb, sqlite, db | no | no | OK, ignored |
| `*.log`, `dev-*.log`, `*.pids` | no | no | OK (`*.log` ignored; `*.pids` not on disk) |
| `.claude/settings.local.json` | no | no | OK |
| `.claude/launch.json` | no (ignored) | no | OK, but it has 5 lines with `C:\Users` paths; keep ignored |
| `node_modules/`, `.venv/`, `__pycache__/`, `*.pyc` | no | no | OK, ignored |
| `dist/`, `playwright-report/`, `test-results/`, coverage | no | no | OK, ignored or absent |
| Binaries over 1 MB | none | none (no blob over 1 MB in any commit) | OK |
| Tracked files over 500 KB | none | none | OK |
| Windows user path in tracked content | **1 file, 1 line** (`docs/audit/a1-backend-api-data.md:14`) | since `0dfe8a8` | **Fix: edit the line** |
| Username `<user>` in any tracked file or commit | no (0 hits, incl. binaries) | no | OK |
| Secret-shaped strings | none | none | OK |
| Third-party-looking images | `docs/design-ref/observatory-reference.jpg` (provenance unknown) | since `6235ca8` | **Decide** |

## Detailed table

| Path | Tracked now | In history (commits) | Size | Why it matters | Suggested action |
|---|---|---|---|---|---|
| `.env.example` | yes | added `a667134`, never changed | small | Template only. Variables: `TWELVEDATA_API_KEY` (empty), `CCXT_EXCHANGE` (non-empty; looks like an exchange name, not a key; I did not print it) | Keep. Confirm `CCXT_EXCHANGE` holds no key before release |
| `docs/audit/a1-backend-api-data.md` line 14 | yes | added `0dfe8a8`; same line in all 22 later commits | file under 20 KB | Literal `C:\Users\...\python.exe` (no username). Minor path leak, not a secret | Edit the line to a generic `<python path>`. No history purge needed (nothing sensitive) |
| `docs/design-ref/observatory-reference.jpg` | yes | added `6235ca8` | 179,289 B | Reference image the user supplied for the design; `.gitignore` says third-party refs are "not ours to redistribute" but this one is tracked | Confirm the user owns or may publish it. If not, `git rm --cached`, add to `.gitignore`, and purge from history |
| `docs/screens/wave13/**` | yes (163 files) | added `b9ecb2a`, last touched `5fb89eb` | about 14 MB total for docs/screens | App screenshots (before/after), intentional | Keep. Spot-check a few for browser chrome or local paths (not verified; see uncertainty) |
| `docs/screens/wave14/**` (before, after, ours-before, ours-after, palettes; 132 files) | yes | added `1a5c828`, last touched `5fdc121` | about 7 MB total for docs/screens | App screenshots, intentional. Named `oursite` and `ours-*`; `palettes/` is our palette work | Keep. Spot-check. Confirm nothing is a third-party site capture (names suggest ours) |
| `docs/plans/*.json` (35 files) | yes | added `a667134`, last `6235ca8` | 394 KB total | Wave plans. No user paths or secrets found | Keep |
| `frontend/package-lock.json` | yes | added `a667134`, last `f07d351` | 244 KB | Lockfile, expected | Keep |
| `backend/data/cache.py`, `backend/data/sample.py` | yes | `a667134` | small | Code modules, not cache data. `sample.py` produces SAMPLE data in code (no sample data files are tracked) | Keep. Name is misleading only |
| `frontend/playwright.config.ts` | yes | `a667134` | small | Config file. The output dirs it uses are ignored | Keep |
| `.gitignore` | yes | added `a667134`, last `5fdc121` | small | Current ignore rules; see gaps below | Extend (below) |
| `.claude/launch.json` | no (ignored) | none | 736 B | On disk, 5 lines with `C:\Users` paths | Keep ignored. Never committed |
| `.claude/settings.local.json` | no | none | n/a | Not present on disk | Nothing to do |
| `backend/.cache/**` | no (ignored) | none | on disk: 66 `.parquet`, 4 `.log`, 1 `.duckdb`, 1 `.wal` | Price caches and dev logs. Never tracked | Nothing to do (ignored) |
| `.env` (real) | no | none | none on disk | | Nothing to do |
| `backend/.venv/`, `frontend/node_modules/` | no | none | not listed | Ignored | Nothing to do |
| `__pycache__/`, `*.pyc` | no | none | 79 `.pyc` on disk | Ignored via `**/__pycache__/` | Nothing to do |
| `frontend/dist/`, `frontend/dist-snapshot/`, `frontend/.snapshot/`, `frontend/test-results/`, `backend/.pytest_cache/` | no | none | on disk | Build and test output. Ignored | Nothing to do |
| `docs/screens/wave14/refs/`, `docs/screens/wave14/demo/` | no | none | n/a | Ignored; never committed | Nothing to do |
| `frontend/e2e/screens/*.png` | no | none | on disk | Ignored | Nothing to do |
| Historic deleted paths (42, e.g. `frontend/src/charts/terrain/*`, `frontend/src/components/*`, `frontend/tests/*`) | no | deleted in later commits | n/a | Source files only. None are local-only | Nothing to do |

## .gitignore gaps

Currently covered: `backend/.venv/`, `.venv/`, `backend/.cache/`, `**/__pycache__/`, `.pytest_cache/`, `frontend/node_modules/`, `frontend/dist/`, `.env`, `.env.*` (with `!.env.example`), `*.duckdb`, `*.sqlite`, `test-results*/`, `playwright-report/`, `.claude/launch.json`, `.claude/settings.local.json`, `frontend/e2e/screens/*.png`, `*.log`, `frontend/.snapshot/`, `frontend/dist-snapshot/`, and two `docs/screens/wave14` paths.

Missing (none is tracked today, but each could leak on a future `git add -A`):

- `*.parquet` outside `backend/.cache/` (for example a future `data/` folder). Only the cache dir is covered.
- `*.db`, `*.duckdb.wal`, `*.wal`, `*.db-journal`. Only `*.duckdb` and `*.sqlite` are covered, so `runs.duckdb.wal` is not.
- `*.pids` and `dev-*.pid` files (the dev-server pid files named in the task).
- Top-level `dist/` and `build/` (only `frontend/dist/` is covered). `coverage/`, `htmlcov/`, `.coverage`, `.ruff_cache/`, `.mypy_cache/`, `.hypothesis/`, `*.egg-info/`, `.vite/`.
- `runs/` or other run-output folders, if the app writes them outside `backend/.cache/`.
- Key and credential files: `*.pem`, `*.key`, `*.p12`, `credentials*.json`, `secrets.*`.
- `.claude/` beyond the two named files. A `.claude/*.local.*` pattern would cover future local settings.
- `docs/screens/wave13/refs/`-style third-party folders. Only wave14 is listed.

## Conclusion

The repo is close to safe for public release. No secrets, real `.env`, caches, databases, logs, virtualenvs, `node_modules`, build output, or large binaries are tracked, and none appear in any of the 28 commits. There is no need to rewrite history for secrets.

Actions before going public:

1. Edit `docs/audit/a1-backend-api-data.md` line 14 to remove the `C:\Users\...` path (new commit, not a history rewrite).
2. Decide on `docs/design-ref/observatory-reference.jpg`. Confirm ownership, or remove it from the index and history.
3. Extend `.gitignore` with the gaps above.
4. Spot-check the screenshots in `docs/screens/` for browser chrome, local paths, or third-party content.

## Not verified / uncertainty

- I did not view the 295 screenshots or the reference JPG. Their visual content (UI chrome, personal data, third-party branding) is unchecked. The raw byte scan found no username or `C:\Users` strings inside them.
- The secret scan is pattern-based, not exhaustive (no entropy scan).
- I checked only `refs/*` in local refs. GitHub-side PR refs, forks, or other clones could hold objects not visible here. Those are outside this audit.
- `.env.example` `CCXT_EXCHANGE` has a non-empty value. I checked presence only and did not print it.
- The `/health` endpoint leaking `sys.executable` is a code issue described in the audit doc. It is out of scope here.
