# Wave 4 verification (backtesting)

Verifier: fresh context. Everything below was run by me (scripts in the session scratchpad `verify4/`), not taken from builder reports. Data: real yfinance SPY (2,638 bars, 2015-01-02..2025-06-30) and BTC/USD (3,833 bars), `is_sample=False`.

## Verdict: CONDITIONAL PASS (PASS for POST /backtest; PARTIAL for POST /optimise)

The core claims hold under independent re-implementation: no lookahead at API/mode level, vectorised == event to exactly 0.0, buy and hold zero cost equals open[-1]/open[1]-1 to 3e-15 (SPY) / 6e-14 (BTC), costs match hand computation, every metric / PSR / expected-max-Sharpe / DSR / MinTRL / PBO matches an independent implementation to machine precision, purge and CPCV match a brute force, null and planted-edge statistics behave. The wave4.json goal is not fully met on one literal point: POST /optimise does not return PSR, MinTRL or PBO (only DSR), and its DSR ignores the trial log (D1). There is also one silent-failure bug in `mc_signal` (D2) and an inert impact-cost term (D3). No defect corrupts the headline /backtest numbers.

Targeted tests: `pytest -m "not slow and not network"` on the 9 wave-4 test files (parity, metrics, api, engine, splits, resample, modes, optimise, strategies): all pass, 50 s.

## Checks

| # | Check | Evidence | Result |
|---|---|---|---|
| 1a | Poison audit at mode level. 7 strategies x {event, walk_forward rolling+anchored, purged_kfold, cpcv} x t in {450,700,951,1200} on n=1400, garbage = uniform(1,1e5) prices, random volume (not the harness's x1000) | 140 checks, 0 failures. event/walk_forward: held, target (rows <= t), net returns and equity (rows < t) bit-identical; every selection with its test block ending <= t identical; trial-matrix rows < t identical for all CV modes | PASS |
| 1b | One-bar-peek negative control | `close[t+1] > close[t]` strategy and a ratio peek `close[t+2]/close[t+1]` are both CAUGHT by `check_strategy` ("lookahead: positions up to row 26 changed") | PASS |
| 1c | Sizing causality (vol_target, kelly, half_kelly), poison at 4 rows | identical rows <= t | PASS |
| 2 | Known answer 9.2 via POST /backtest (buy_hold, event, zero costs) | SPY: api net_return 2.620663189417428 vs open[-1]/open[1]-1 = 2.620663189417425 (diff 3.1e-15). BTC: 343.24269211778676 vs 343.2426921177868 (diff 5.7e-14) | PASS |
| 2b | vectorised == event (stride 1) for all 8 strategies x 4 sizings x allow_short x equity/crypto, frame with a NaN open and a zero-volume row, impact+borrow+funding costs | max abs diff over returns, equity, positions = 0.0; trade counts equal | PASS |
| 3 | Costs vs hand loop (commission 3, slippage 5, spread 4, impact 20, borrow 300, funding 2; 60 bars, random targets in [-1,1], equity and crypto ppy) | max abs cost diff 0 (equity) / 1.1e-19 (crypto); funding total on 1.0 exposure = 1.199 = 10 bps x 1199 bars (crypto) vs 0.0 (equity); ADV causal (volume poisoned from row 30: costs rows <= 30 unchanged) | PASS (but see D3: impact is inert) |
| 4 | Metrics vs independent code, 200 random fat-tailed series, ppy in {252,365}, rf in {0,3%} | max abs diff: sharpe 8.9e-16, sortino 0, cagr 2.2e-16, maxDD 0, ulcer 3.9e-16, calmar 2.7e-15, DD duration (days) 0, PSR 2.2e-16, skew 0, kurtosis (non-excess) 0, MinTRL inversion (PSR at n=MinTRL minus 0.95) 8.9e-16 | PASS |
| 4b | expected_max_sharpe | equals the closed form to 6 digits. Brute-force simulated E[max of N iid N(0,V)]: N=5 0.0739 (SE .0003) vs formula 0.0754; N=20 0.1182 vs 0.1202; N=100 0.1123 vs 0.1132. The formula over-states by 1-2% (known approximation of the BLdP expression, conservative) | PASS |
| 4c | DSR = PSR at SR* = E[max]; DSR < PSR when N>1 | N=20, V=0.0009: dsr 0.5371 equals independent 0.5371; psr 0.9696 | PASS |
| 4d | PBO CSCV vs scipy.rankdata brute force | T=320,N=6,S=8; T=640,N=12,S=10; T=400,N=4,S=16: PBO and every logit equal (max diff 0.0) | PASS |
| 5 | Purge/embargo vs brute-force rule (drop j iff a test row t has j<=t<=j+span or t<=j<=t+embargo), 908 train sets over random n,N,k,embargo,span; walk-forward anchored+rolling (60 configs); CPCV bookkeeping | 0 mismatches. n_paths = C(N-1,k-1) (N=6,k=2: 15 splits, 5 paths); every path covers every row exactly once; every (split, group) pair used exactly once; walk-forward test blocks partition [train_bars, n) | PASS |
| 6a | PBO on pure noise, 300 matrices, T=800, S=16 | N=8: mean 0.499 (SE .014); N=10: 0.503 (SE .013); analytic null for even N is 0.5 | PASS |
| 6b | PBO planted edge | one SR~3 column: 0.005; weak SR~0.5 column: 0.46 | PASS |
| 6c | Permutation p-value under null (iid noise, sma 10/50, 199 perms) | 300 sims: frac p<=.05 = 0.037 (SE .013), mean p 0.535, KS vs uniform p=0.065. Drift market 0.035; GARCH + block shuffle 0.025 (n=200, SE .011). Slightly conservative, no anti-conservative direction | PASS |
| 6d | Permutation with planted regime edge | iid shuffle: median p 0.002, 87% p<.01, 97% p<.05; default block-20 shuffle: median p 0.004, 87% p<.05 | PASS |
| 6e | Walk-forward over a 16-config noise grid (60 sims, 1200 bars) | PBO mean 0.470 (SE .028); PSR>0.95 in 3.3% of runs, DSR>0.95 in 0%; DSR<PSR in 100% of runs. Planted edge (30 sims): PBO 0.129, PSR 0.935, DSR 0.837, DSR>0.95 in 53% | PASS |
| 7 | Trial log / DSR honesty via API (fresh DB) | n_trials=50 declared with 1 config: DSR = null plus a warning "fewer than 2 distinct configurations" (PSR 0.9849 not returned as DSR). n_trials=1: DSR == PSR (correct). 2nd distinct config: logged 2, DSR 0.9908 < PSR 0.9933. Repeating the same config does not inflate the log (2). 9-cell grid walk-forward logs 9 | PASS for /backtest; D1 for /optimise; D6, D7 minor |
| 8 | API, every mode for SPY and BTC/USD with sma_cross | 18/18 HTTP 200, JSON parsed with `parse_constant` that rejects NaN/inf: none present. 20 bad-input cases: 422 for bad mode key, bad mode value, train_bars<20, unknown strategy param, fast>=slow, unknown strategy, bad grid key, bad scenario, bad sizing key, train_bars>n, 7-bar range, start>=end, k<0, bad engine, lookback 1. 200 (no 422) for sizing_params `cap=-1`, `target_vol=0` and `target_vol=-1` (D5) | PASS with D5 |
| 8b | Cancel on a background run | mc_paths (gbm, 2000 paths, horizon 2520): POST /runs/{id}/cancel -> `cancelled: true`; status error / message "cancelled" within 0.03 s | PASS |
| 8c | Catalogues | /backtest/modes (9), /backtest/strategies (8), /backtest/scenarios (7) | PASS |
| 8d | Trial matrix gz reproduces pbo_logits | `read_trials(run_id)` -> (2638, 9) matrix, `pbo_cscv` gives pbo 0.5447 and 12,870 logits, max abs diff vs API `pbo_logits` 0.0 | PASS |
| 8e | POST /optimise grid/random/optuna on SPY and BTC/USD | 6/6 HTTP 200 in 0.7-1.2 s, surface and plateau present, background=true accepted | PASS (see D1) |
| 9 | Determinism | trade_bootstrap, mc_paths, cpcv: two runs identical (distribution, bands, all metrics); permutation p-value from 4 concurrent threads identical (0.6777408637873754 x4) | PASS |
| 10 | Edge cases | see D4, D8; tiny range, start>=end, train_bars>n all 422 cleanly; engine on 1-3 row frames returns 1.0 without error | PASS with D4 |

## Defects

### D1 (MEDIUM) /optimise does not deflate by the trial log and does not return PSR / MinTRL / PBO
- `backend/backtest/optimise.py:316` computes `_psr_dsr(Ris, M, var_sr)` with `M` = configs of THIS call only. `backend/api/services/backtest.py:614-615` returns that DSR and reports `n_trials=logged` next to it, so the number shown beside the DSR is not the one used to compute it. `OptimiseResult` (schemas.py) has no `probabilistic_sharpe`, `min_track_record_length`, `pbo` or `pbo_logits`, and no route serves the stored trial matrix (`read_trials` is called by no route).
- Repro (fresh DB, SPY ema_cross, `objective: deflated_sharpe`, 3 grids of 9 cells shifted by 1): DSR 0.9539, 0.9541, 0.9632 while `n_trials` reads 9, 18, 27. Another run: after 104 distinct sma_cross configs were logged for SPY, an optuna run returned a DSR deflated by 40.
- Violates the wave4.json goal ("every 6.4 metric incl. PSR, DSR, MinTRL, PBO via /optimise") and the honesty rule that repeated search must deflate.
- Fix: in `run_optimise_request` recompute DSR with `n_trials = max(M, logged)` and a variance from `store.trial_sharpes` plus this run (as `run_backtest` does); add `probabilistic_sharpe`, `min_track_record_length`, `pbo`, `pbo_logits` to `OptimiseResult` (contract change, so a dedicated task) and add `GET /runs/{id}/trials` for the gz matrix.

### D2 (MEDIUM) mc_signal silently goes flat for any engine that needs more history than `lookback`
- `backend/backtest/strategies/mc_signal.py:115` `except Exception: sig = 0.0` with no warning, and `check()` does not compare `lookback` with the engine's minimum.
- Repro: `registry.get("mc_signal").positions(frame, {"engine": "garch", "n_paths": 200}, 252)` returns an all-zero series (the engine raises `ValueError: need >= 500 returns, got 252`; same for heston and hmm). Through the API a cpcv on mc_signal+garch ran in under 2 s and reports a flat strategy with no warning. Default lookback is 252.
- Fix: validate lookback against the engine minimum in `check()` (422), and count failed refits in `meta["warnings"]`.

### D3 (MEDIUM) impact cost is effectively inert
- `backend/backtest/costs.py:39` uses `sqrt(|d| * equity_notional / ADV)` with ADV in dollars and `equity_notional=1.0`; neither /backtest nor modes ever passes a notional. Matches the CostModel docstring, but the term is about 1e-5 of what the knob suggests.
- Repro: SPY-like $100M ADV, `impact_coef=1000` (the maximum), zero other costs, sma_cross 5/20: 19 trades, total cost 1.8e-4 (0.018%) of equity. A user raising `impact_coef` sees no effect, which flatters strategies.
- Fix: express impact with a stated notional in dollars (add `equity_notional` to the request, default e.g. 1e6) or use participation in units of the order size, and test with a non-trivial hand number.

### D4 (LOW-MEDIUM) NaN opens drop the return across the gap instead of bridging it
- `backend/core/align.py:33` (`open_to_open_returns`) turns both bars adjacent to a NaN open into 0. Buy and hold over a 300-bar frame with one NaN open: equity-1 = -0.0817 vs true open[-1]/open[1]-1 = -0.1053 (2.4 points lost). It is counted (`n_nan_opens`=2) and warned ("treated as flat"), so not silent, but the known-answer property fails exactly when data is dirty and the loss is not symmetric.
- Fix: compute the return from the previous to the next valid open across the gap (hold through it), keep the warning.

### D5 (LOW) sizing_params are not validated
- `backend/backtest/sizing.py:29-40` checks keys only. `vol_target target_vol=-0.1` with `allow_short=True` flips a long buy_hold to -0.72 exposure; `kelly cap=-1` silently gives a flat strategy; `target_vol=0` gives flat. All return 200.
- Fix: require target_vol > 0, cap in (0, 1], lookback >= 2 for every sizing; 422.

### D6 (LOW) trade_shuffle Sharpe distribution is degenerate
- `backend/backtest/modes.py:380` shuffles whole trades; the multiset of bar returns is invariant, so mean, std and Sharpe are identical on every path.
- Repro (sma 10/50, 2000 bars, 500 paths): Sharpe min 0.33369047418905856, max 0.33369047418905873, std 4.3e-17. Only the drawdown distribution carries information. The UI would draw a one-bin histogram and any Sharpe confidence interval is meaningless.
- Fix: for `trade_shuffle` return an empty `sharpe_distribution` with a warning (or resample trades with replacement); document that only drawdown/ruin vary.

### D7 (LOW) DSR variance can come from only two logged Sharpes, and logged Sharpes mix samples
- `api/services/backtest.py` (`trial_sharpes` branch near the `no_var` computation) accepts `len(logged_sh) >= 2`. With 2 logged configs the cross-trial variance has 1 degree of freedom, and `_log_rows` (line 285) upserts the Sharpe from whichever date range/costs/mode ran last, since neither is in the hash (verified: changing the date range or `commission_bps` keeps the count at 2 and overwrites the stored Sharpe).
- Fix: return DSR None with the existing warning until >= 5 configs have a logged Sharpe; or log n_bars and refuse to mix samples.

### D8 (LOW) event mode defaults to stride 25, which weakens its lookahead role
- `backend/backtest/modes.py:47` `EVENT_STRIDE = 25` evaluates the strategy on a prefix ending up to 24 rows after the row it fills. Causal strategies are unaffected (parity 0.0 above), but a peeking user plugin is only detected on 1 of 25 rows in "event" mode (peek1 plugin: max |vectorised - event| 0.041 at stride 1 vs 0.022 at stride 25; both nonzero, so parity would still flag it). The brief calls the event engine the highest-risk lookahead item.
- Fix: default stride 1 for built-ins with a small `n`, or make `/backtest` event mode always literal and use the stride only in tests.

### D9 (LOW) headline run is logged as an extra trial in CV modes
- `api/services/backtest.py:285-290` logs the stitched OOS series under `params_hash(base params)`. If the request params are not a grid cell, n_trials is configs+1 (verified: 4-cell grid excluding the defaults -> n_trials 5, logged 5), and that entry carries the stitched Sharpe, not the config's. Conservative for DSR but wrong for the log.
- Fix: log the headline only for modes without a trial matrix.

### D10 (INFO) mc_paths ruin threshold and CV leakage notes
- `modes.py:48` `MC_RUIN_DRAWDOWN = 0.5` is hard-coded (MCPathsParams has no field). Document or add `ruin_drawdown` like trade_bootstrap.
- purged_kfold/CPCV selection trains on rows after the test block by design; default embargo 5 rows is far shorter than the memory of ema/hold-state/momentum (up to 252 rows), so train rows just after a test block carry test information. Not a defect of the code (matches AFML); the UI should state it.

## Wave 5 risks (Backtest Studio and Optimiser views)

1. Optimiser view cannot show PBO, PSR, MinTRL or a trial-matrix download until D1 lands; the PBO logit histogram exists only for /backtest cv modes. Ask for `GET /runs/{id}/trials` and the OptimiseResult fields in one contract task before UI work starts.
2. `n_trials` means different things: BacktestResult.metrics.n_trials (used by DSR) vs `n_trials_logged` vs OptimiseResult.n_trials (logged count, not the DSR input). Label it in the UI or unify.
3. `sharpe_distribution` means path Sharpes (CPCV, 5 values), MC path Sharpes (<=2000), bootstrap Sharpes (degenerate for trade_shuffle) or permutation null Sharpes (200-20000 values) depending on mode; there is no field telling the UI which. Add `sharpe_distribution_kind`. For permutation it is the null, not the strategy's own distribution, and `p_value` pairs with it.
4. Headline for cpcv is path 0 only; walk_forward/purged_kfold are OOS-stitched; split starts at the test cut; others are the full-sample run. The view must label which, and show the PBO/DSR beside the OOS number, not the in-sample one.
5. `FoldResult.net_return` is null for CPCV; `train_ranges` are disjoint unions (draw as segments); CPCV has C(N,k) up to 500 folds, so virtualise the list.
6. Sync guard: an estimate over 30 s forces `background=true`; the UI must call /backtest/estimate first and use the WS progress route and POST /runs/{id}/cancel (verified to stop within 0.03 s). Cancelled runs are stored with status `error` and message `cancelled`, although `RunStatus` also has `cancelled`; the UI should map the message.
7. Equity bands are returned as float lists with NaN replaced by carried-forward values (display only); `equity_band_x` is just 0..n-1 (bars), not dates. mc_paths horizons are synthetic business days.
8. Costs: until D3 is fixed an "impact" slider will do nothing; consider hiding it. Surface z can contain null cells (random/optuna bins): the heatmap must handle gaps. The surface is a max-projection when the space has more than 2 parameters (warning is in `warnings`).
9. Strategy params for the optimiser are not requestable (OptimiseRequest has no `strategy_params`, only `space`); non-searched params use defaults.
