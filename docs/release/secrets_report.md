# Secret scan report

Scope: current tracked files and full git history of `omega-monte-carlo-lab`. Read-only audit; no secret values appear here.

## Method

- gitleaks 8.30.1, full history: `gitleaks git --redact -v --report-format json .` -> 26 commits scanned (5.96 MB), **no leaks found**. (`git rev-list --all --count` reports 28; gitleaks skips merge commits with no diff.)
- gitleaks `dir --redact` over a scratch copy of all 886 tracked files (outside the repo, so `.venv` and `node_modules` are excluded) -> 4.56 MB scanned, **no leaks found**.
- Manual pass over `git log -p --all` (all 28 commits, full patch text), case-insensitive patterns: `api_key`, `apikey`, `api-key`, `secret`, `password`/`passwd`, `twelvedata`/`TWELVE_DATA`, `sk-`, `Bearer`, `Authorization`, private key headers, `ghp_`, `gho_`, `github_pat_`, `AKIA...`, plus `token` (reviewed, all hits are CSS/design tokens or token-bucket rate limiter code) and any 32+ char hex or base64-like strings on added lines.
- Filename audit: `git log --all --diff-filter=A --name-only`, filtered for `.env*`, `*.pem`, `*.key`, `credential*`, `secret*`, `settings.local.json`, `.p12`, `id_rsa`.
- Extra checks: `.env` is ignored (`.gitignore:8`); no `.claude/` or `.npmrc` files ever tracked; no absolute `C:\Users\...` paths or personal e-mail addresses on added lines.

## Summary

| Class | Count |
|---|---|
| REAL SECRET | 0 |
| NEEDS OWNER CHECK | 0 |
| LIKELY FALSE POSITIVE | 3 groups (see below) |
| gitleaks findings | 0 (history and tree) |

## Findings

| Class | File | Line / commit | First 4 chars | Rule / pattern | Note |
|---|---|---|---|---|---|
| LIKELY FALSE POSITIVE | `.env.example` | line 2, added with the data-layer commit (patch line ~118282) | (empty) | `TWELVEDATA_API_KEY=` | Placeholder with an empty value. Only the variable name appears. |
| LIKELY FALSE POSITIVE | `backend/data/sources.py` and tests, docs | many | n/a | `apikey`, `TWELVEDATA_API_KEY`, `twelvedata` | Code reads the key from `os.environ`; docs and tests refer to the variable name or monkeypatch it. No value is present anywhere. |
| LIKELY FALSE POSITIVE | `frontend/package-lock.json`, `backend/requirements.lock`, docs verification JSON | n/a | n/a | long hash strings (`integrity`, `*_sha256`) | Lockfile integrity hashes and regression/request/response hashes, not credentials. No unlabelled 32+ char hex strings were found on added lines. |

## Risky-named files ever added to history

- `.env.example` (placeholder only, contents checked: empty `TWELVEDATA_API_KEY=`, `CCXT_EXCHANGE=kraken`-style default).
- No `.env`, `*.pem`, `*.key`, `credentials*`, `secrets*` or `settings.local.json` was ever added.
- Lock files present (not secret): `backend/requirements.lock`, `frontend/package-lock.json`.

## Privacy note (not a secret)

Commit author metadata contains two identities: a GitHub noreply address and a personal gmail address. Making the repo public exposes the personal address in history. Owner decision: accept, or rewrite author (mailmap/filter-repo) before publishing.

## Conclusion

No secrets found in the current tree or in any commit of the history, by gitleaks and by manual pattern review. No key rotation or history purge is needed. The only credential-related file is `.env.example` with an empty key. Reminder: `.env` stays in `.gitignore`; the owner should still confirm that the live `TWELVEDATA_API_KEY` (if one exists) lives only in an untracked local `.env`.
