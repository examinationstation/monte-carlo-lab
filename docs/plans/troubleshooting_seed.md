# Master prompt §10 (verbatim seed for docs/TROUBLESHOOTING.md)

## 10. Troubleshooting matrix (seed `docs/TROUBLESHOOTING.md` with all of these)

Debug order for anything not listed: **read full error → reproduce minimally → what changed → one hypothesis + test that disproves it → change one thing → halve the pipeline → print real values → fix cause → re‑run → add regression test.** After 3 failed variations: stop, list facts vs assumptions, call the advisor.

### Data
| Symptom | Likely cause | Fix |
|---|---|---|
| yfinance returns empty DataFrame | Rate limit, bad ticker, or yfinance version change | Retry with backoff, validate via `/symbols`, pin version, fall back to Twelve Data |
| Sudden price cliffs | Unadjusted splits/dividends | Use adjusted close; assert no daily move > 50% without a corporate action |
| Crypto has gaps on weekends | Using equity calendar | Use 24/7 calendar for crypto symbols |
| Timezone off by hours | Mixed tz‑aware/naive indexes | Convert everything to UTC at ingest |
| Twelve Data 429 | Free‑tier limits | Token bucket + Parquet cache; show remaining credits |
| Stale data shown | Cache key missing end date | Include date range + source in cache key; add "refresh" button |

### Simulation
| Symptom | Likely cause | Fix |
|---|---|---|
| Paths explode to infinity | Using arithmetic not log returns; σ in % not decimal; annual vs daily mix‑up | Simulate in log space; assert σ < 5 (annualised); single `dt` convention |
| Negative prices | Arithmetic Brownian motion | Use GBM/log form |
| Heston variance goes negative / NaN | Euler scheme without truncation; Feller violated | Full‑truncation or QE scheme; warn when 2κθ < ξ² |
| Results change every run | No seed / seeds not passed to workers | `np.random.default_rng(seed)`; spawn child seeds per worker |
| Fan too narrow vs reality | GBM ignores fat tails / vol clustering | Compare with GARCH/bootstrap; show calibration score |
| Out of memory | Full path matrix 100k × 1000 floats64 | float32, chunked simulation, stream quantiles, downsample for UI |
| Slow sim | Python loops | Vectorise across paths; Numba for step loops |
| GARCH fit fails to converge | Returns in decimals too small | Scale returns ×100 for `arch`, rescale after |
| HMM labels flip between runs | Label switching | Sort states by mean return/vol after fit |

### Prediction models
| Symptom | Likely cause | Fix |
|---|---|---|
| Amazing accuracy | Lookahead / leakage, scaling fit on full data | Fit scalers on train only; shift test; purged CV |
| Model worse than random walk | Normal for returns — this is information | Show it honestly in leaderboard |
| Intervals too narrow (coverage 60% at 90%) | Over‑confident model | Conformal prediction wrapper to recalibrate |
| LSTM loss NaN | Unscaled inputs, LR too high | Standardise, gradient clipping, lower LR |
| ARIMA order search slow | Huge grid | Cap orders, use stepwise auto‑ARIMA |

### Backtesting
| Symptom | Likely cause | Fix |
|---|---|---|
| Sharpe > 3 on daily equity strategy | Lookahead, zero costs, or overfit | Next‑bar fills, add costs, check Deflated Sharpe and PBO |
| Results differ vectorised vs event engine | Off‑by‑one in signal timing | Shared signal‑alignment helper + parity test |
| Drawdown shows 0 | Equity curve computed from returns not cumulated | Compute cumulative product, then running max |
| Optimiser picks lonely spike | Overfitting | Prefer plateau; report trials count in deflation |
| Short PnL wrong sign | Position sign convention | Unit test long/short symmetry |

### Backend / API
| Symptom | Likely cause | Fix |
|---|---|---|
| CORS error in browser | FastAPI CORS not configured | Allow `http://localhost:5173` in dev only |
| Request times out | Long sim on request thread | Background task + WebSocket progress + job id |
| Pydantic validation 422 | Frontend types drifted | Regenerate TS types from OpenAPI; CI check |
| `ModuleNotFoundError` | Wrong venv | `make doctor` prints Python path, versions, env |

### Frontend / graphics
| Symptom | Likely cause | Fix |
|---|---|---|
| Browser freezes on 10k paths | SVG traces / sending all paths | WebGL (`scattergl`), ≤ 500 display paths, workers |
| Charts blank after resize | Plotly not resizing | `useResizeHandler` / ResizeObserver |
| 3D view black | WebGL context lost or unsupported | Fallback to 2D with banner; detect via `WEBGL_lose_context` |
| Jank on slider drag | Re‑running sim per tick | Debounce 300 ms, run on release |
| Dark/light colours unreadable | Hard‑coded colours | Theme tokens; contrast check ≥ 4.5:1 |

### Environment / Omega process
| Symptom | Likely cause | Fix |
|---|---|---|
| Two agents edited same file | Overlapping ownership | Re‑split; ownership table in PLAN.md is law |
| Builder says "done", tests fail | Report ≠ proof | Orchestrator always runs tests itself |
| Context lost after compaction | State only in chat | Write PLAN/DECISIONS before compaction at 60% |
| Obsidian vault not found | Not connected / path differs | Log it, use defaults, ask the user once to add folder |
| Windows path issues | Backslashes / long paths | `pathlib` everywhere; test on Windows paths |
| Fresh clone fails | Hidden local state | Fresh‑environment check in Wave 6 |

---
