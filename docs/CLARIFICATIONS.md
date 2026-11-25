# Clarifications (Wave 0)

Vault: `<Obsidian vault>\Claude\` (the master prompt says `Claude Brain/`; that folder doesn't exist, and `Claude/` is the real one).

| Question | Answer found in vault | Source | Confidence |
|---|---|---|---|
| Purpose of the project? | Phase 3 flagship of the quant roadmap: "stock screener/backtester" in pandas/NumPy/yfinance | [[quant-finance-roadmap]] | High |
| Report style? | Short answers, small bullet points | [[preferences]] | High |
| Asset classes? | Day trading and crypto experience, so stocks plus crypto both matter | [[profile]] | High |
| Deep-learning models required? | Phase 5 (ML/PyTorch) comes later in the roadmap, so deep models stay optional behind a flag | [[quant-finance-roadmap]] | Medium (assumption) |
| Project location? | Not in vault | n/a | Assumption: use the current folder `<repo>` |
| Twelve Data API key? | Not in vault (and keys never go in the vault) | n/a | Assumption: optional, `.env` only, yfinance by default |

## Environment facts (checked 2026-11-24)

- Python 3.8.10 only (spec needs 3.12). numpy 1.24 is the only relevant package.
- Node/npm: **not installed**. Git: **not installed**. make: **not installed**. ripgrep: not installed.
- winget: available. Disk free: ~163 GB.
- **Installed 2026-11-24 via winget (user approved):** Python 3.12.10 (user scope, `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`), Node.js 26.13.1 + npm 11.20.0, Git 2.56.1. All verified with `--version`.
- Bare `python` still resolves to 3.8 (machine PATH wins). Decision: don't edit system PATH. The project venv is created from the explicit 3.12 path, and all scripts call `.venv\Scripts\python.exe`.
- Advisor tool: **not available** in this session. The run continues without it, with fresh-context verifier agents standing in.
