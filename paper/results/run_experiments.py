"""Runs every article experiment with Omega Monte Carlo Lab's own engines and summary code.

Repo: examinationstation/omega-monte-carlo-lab at commit b1db55a (backend on sys.path).
Data: the lab's own yfinance cache, copied from Sinan's PC (adjusted daily prices):
  SPY_10Y  = equity_SPY_1d_2016-12-08_2026-12-08.parquet  (the lab's default 10-year window)
  SPY_LONG = equity_SPY_1d_2000-01-01_2026-01-01.parquet  (for historical windows)
Every number written to results/*.json and results/*.csv comes from this script.
Usage: python3 run_experiments.py   (writes into the folder this file is in)
"""
from __future__ import annotations

import json
import os
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(REPO))
from core.types import log_returns  # noqa: E402
from engines.registry import get_engine  # noqa: E402
from engines.summary import summarise, _max_drawdown  # noqa: E402

CACHE = Path(os.environ.get("OMC_PRICE_CACHE", Path(__file__).resolve().parents[2] / "backend" / ".cache" / "prices" / "yfinance"))
OUT = Path(__file__).resolve().parent
SPY_10Y = CACHE / "equity_SPY_1d_2016-12-08_2026-12-08.parquet"
SPY_LONG = CACHE / "equity_SPY_1d_2000-01-01_2026-01-01.parquet"
SEED = 42
PPY = 252


def load(path: Path, start: str | None = None, end: str | None = None) -> pd.Series:
    px = pd.read_parquet(path)["adj_close"].astype(float)
    if start:
        px = px[px.index >= pd.Timestamp(start, tz="UTC")]
    if end:
        px = px[px.index <= pd.Timestamp(end, tz="UTC")]
    return px


def run(engine: str, px: pd.Series, horizon: int, n_paths: int, seed: int = SEED,
        overrides: dict | None = None, antithetic: bool = False, qmc: bool = False,
        stop: float | None = None):
    eng = get_engine(engine)
    r = log_returns(px)
    r.attrs["periods_per_year"] = PPY
    fit = eng.fit(r)
    if overrides:
        fit.params = {**fit.params, **overrides}
    S0 = float(px.iloc[-1])
    res = eng.simulate(fit, S0, horizon, n_paths, seed, antithetic, qmc, None)
    paths = np.asarray(res.paths)
    if paths.ndim == 3:
        paths = paths[0]
    summ = summarise(paths, S0, None, stop, 300, seed)
    return fit, S0, paths, summ


def settings(symbol, px, engine, horizon, n_paths, seed=SEED, **kw):
    d = {"symbol": symbol, "data_start": str(px.index[0].date()), "data_end": str(px.index[-1].date()),
         "n_prices": int(len(px)), "engine": engine, "horizon_days": horizon, "n_paths": n_paths,
         "seed": seed}
    d.update(kw)
    return d


def fan_quantiles(summ):
    q = summ["quantiles"]
    return {k: [float(v) for v in q[k]] for k in q}


results: dict = {"repo_commit": "b1db55a", "data_files": [SPY_10Y.name, SPY_LONG.name]}

# ---------------------------------------------------------------- Table 1 + Figure 1
px10 = load(SPY_10Y)
r10 = log_returns(px10)
fit, S0, paths, summ = run("gbm", px10, 252, 10_000)
mu, sig = float(fit.params["mu"]), float(fit.params["sigma"])
st = summ["stats"]
results["table1_fig1"] = {
    "settings": settings("SPY", px10, "gbm", 252, 10_000),
    "daily_mu": mu, "daily_sigma": sig,
    "annual_drift_252mu": 252 * mu, "annual_vol_sigma_sqrt252": sig * math.sqrt(252),
    "sample_skew": float(r10.skew()), "sample_kurtosis_pearson": float(r10.kurt() + 3.0),
    "S0": S0, "p05_end": None, "stats": st,
}
fanq = fan_quantiles(summ)
results["table1_fig1"]["p05_end"] = fanq["p05"][-1] if "p05" in fanq else None
pd.DataFrame(fanq).to_csv(OUT / "fig1_gbm_fan_quantiles.csv", index_label="day")

# ---------------------------------------------------------------- Experiment 1: convergence
fit, S0, paths, summ = run("gbm", px10, 252, 100_000)
conv = pd.DataFrame(summ["convergence"])
conv.to_csv(OUT / "exp1_convergence.csv", index=False)
k = conv.iloc[:, 0].to_numpy(dtype=float)
se_col = [c for c in conv.columns if "se" in c.lower() or "err" in c.lower()][0]
se = conv[se_col].to_numpy(dtype=float)
slope = float(np.polyfit(np.log(k), np.log(se), 1)[0])
ratios = (se[:-2] / se[1:-1]).tolist()   # exact doublings only (last point is n=100,000)

# method comparison: 20 seeds x 4096 paths, true spread of the mean end price per method
meth = {}
for name, anti, q in [("pseudo_random", False, False), ("antithetic", True, False), ("qmc", False, True)]:
    means = []
    for s in range(20):
        _, _, p, _ = run("gbm", px10, 252, 4096, seed=1000 + s, antithetic=anti, qmc=q)
        means.append(float(p[:, -1].mean()))
    meth[name] = {"mean_of_means": float(np.mean(means)), "sd_across_seeds": float(np.std(means, ddof=1))}
base = meth["pseudo_random"]["sd_across_seeds"]
for name in meth:
    meth[name]["variance_reduction_vs_pseudo"] = float((base / meth[name]["sd_across_seeds"]) ** 2)

# seed stability: 10 seeds x 10,000 paths
seed_means = []
for s in range(10):
    _, _, p, _ = run("gbm", px10, 252, 10_000, seed=s)
    seed_means.append(float(p[:, -1].mean()))
results["exp1_convergence"] = {
    "settings": settings("SPY", px10, "gbm", 252, 100_000),
    "se_column": se_col, "k_first": float(k[0]), "se_first": float(se[0]),
    "k_last": float(k[-1]), "se_last": float(se[-1]),
    "loglog_slope": slope, "mean_ratio_per_doubling": float(np.mean(ratios)),
    "method_comparison_20_seeds_4096_paths": meth,
    "seed_stability_10_seeds_10000_paths": {
        "means": seed_means, "min": min(seed_means), "max": max(seed_means),
        "range_pct_of_mean": 100 * (max(seed_means) - min(seed_means)) / float(np.mean(seed_means))},
}

# ---------------------------------------------------------------- Experiment 2: calibration
pxL = load(SPY_LONG)
rL = log_returns(pxL)
calm = rL[(rL.index >= "2017-01-01") & (rL.index <= "2017-12-31")]
stress = rL[(rL.index >= "2020-02-19") & (rL.index <= "2020-03-23")]   # lab's covid_2020 window
sig_calm, sig_stress = float(calm.std(ddof=1)), float(stress.std(ddof=1))
rows = []
for label, ov in [("fitted", {}), ("calm_2017", {"sigma": sig_calm}), ("stressed_covid2020", {"sigma": sig_stress}),
                  ("drift_0", {"mu": 0.0}), ("drift_2x", {"mu": 2 * mu})]:
    f, S0c, p, sm = run("gbm", px10, 252, 10_000, overrides=ov)
    q = fan_quantiles(sm)
    st = sm["stats"]
    rows.append({"run": label, "daily_mu": float(f.params["mu"]), "daily_sigma": float(f.params["sigma"]),
                 "annual_vol": float(f.params["sigma"]) * math.sqrt(252),
                 "p05_end": q["p05"][-1], "p50_end": q["p50"][-1], "p95_end": q["p95"][-1],
                 "band_width_90": q["p95"][-1] - q["p05"][-1],
                 "band_width_pct_of_S0": 100 * (q["p95"][-1] - q["p05"][-1]) / S0c,
                 "p_up": st["p_up"], "var95": st["var95"]})
pd.DataFrame(rows).to_csv(OUT / "exp2_calibration.csv", index=False)
results["exp2_calibration"] = {"settings": settings("SPY", px10, "gbm", 252, 10_000),
                               "calm_sigma_source": "SPY realized daily vol, 2017",
                               "stressed_sigma_source": "SPY realized daily vol, 2020-02-19..2020-03-23",
                               "rows": rows}

# ---------------------------------------------------------------- Experiment 4: normal vs extreme
rows = []
for label, a, b in [("calm_2013_2017", "2013-01-01", "2017-12-31"), ("crisis_2007_2009", "2007-10-01", "2009-03-31")]:
    pw = load(SPY_LONG, a, b)
    f, S0w, p, sm = run("gbm", pw, 63, 10_000)
    q = fan_quantiles(sm)
    st = sm["stats"]
    rows.append({"window": label, "start": a, "end": b, "daily_sigma": float(f.params["sigma"]),
                 "annual_vol": float(f.params["sigma"]) * math.sqrt(252), "S0": S0w,
                 "var95_63d": st["var95"], "cvar95_63d": st["cvar95"],
                 "band_width_pct_of_S0": 100 * (q["p95"][-1] - q["p05"][-1]) / S0w})
pd.DataFrame(rows).to_csv(OUT / "exp4_normal_vs_extreme.csv", index=False)
results["exp4_normal_vs_extreme"] = {"settings": {"engine": "gbm", "horizon_days": 63, "n_paths": 10_000,
                                                  "seed": SEED}, "rows": rows}

# ---------------------------------------------------------------- Section 5: fat tails comparison
rows = []
for eng in ["gbm", "merton", "nig", "fhs"]:
    f, S0e, p, sm = run(eng, px10, 252, 10_000)
    st = sm["stats"]
    rows.append({"engine": eng, "var95": st["var95"], "cvar95": st["cvar95"], "var99": st["var99"],
                 "cvar99": st["cvar99"], "p_up": st["p_up"]})
pd.DataFrame(rows).to_csv(OUT / "sec5_fat_tails.csv", index=False)
# one-day return tails, real vs GBM (same daily sigma)
z = r10.to_numpy()
n_big_real = int((np.abs(z - z.mean()) > 4 * z.std(ddof=1)).sum())
from scipy.stats import norm  # noqa: E402
expected_gbm = float(len(z) * 2 * norm.sf(4))
results["sec5_fat_tails"] = {"settings": settings("SPY", px10, "gbm/merton/nig/fhs", 252, 10_000),
                             "rows": rows, "n_days": int(len(z)),
                             "days_beyond_4sd_real": n_big_real,
                             "days_beyond_4sd_expected_normal": expected_gbm,
                             "sample_kurtosis_pearson": float(r10.kurt() + 3.0)}

# ---------------------------------------------------------------- Section 5: volatility clustering (Cont)
def acf1_abs(x):
    a = np.abs(np.asarray(x, dtype=float))
    a = a - a.mean()
    return float((a[1:] * a[:-1]).sum() / (a * a).sum())


f, S0g, pg, _ = run("gbm", px10, len(r10), 1, seed=SEED)
sim_r = np.diff(np.log(pg[0]))
f, S0h, ph, _ = run("garch", px10, len(r10), 1, seed=SEED)
sim_g = np.diff(np.log(ph[0].astype(np.float64)))
results["sec5_clustering"] = {"acf1_abs_returns_real_spy": acf1_abs(z),
                              "acf1_abs_returns_gbm_sim": acf1_abs(sim_r),
                              "acf1_abs_returns_garch_sim": acf1_abs(sim_g),
                              "note": "lag-1 autocorrelation of |daily log return|; one simulated path as long as the data"}

# ---------------------------------------------------------------- Section 5: COVID one-day crash test
day_r = rL[(rL.index >= "2020-01-01") & (rL.index <= "2020-12-31")]
worst_day = day_r.idxmin()
worst_logr = float(day_r.min())
worst_simple = math.exp(worst_logr) - 1
pre = load(SPY_LONG, None, None)
pre = pre[pre.index < worst_day]
pre = pre.iloc[-(10 * 252 + 1):]          # ~10 years before the crash day
rows = []
for eng in ["gbm", "merton", "garch", "bootstrap_iid"]:
    f, S0c, p, sm = run(eng, pre, 1, 100_000)
    stop = S0c * math.exp(worst_logr)
    sm2 = summarise(p, S0c, None, stop, 300, SEED)
    st = sm2["stats"]
    hits = int((p[:, -1] <= stop).sum())
    rows.append({"engine": eng, "daily_sigma_fit": float(f.params.get("sigma", float("nan"))),
                 "var99_1d": st["var99"], "cvar99_1d": st["cvar99"], "p_hit": st["p_touch_stop"],
                 "paths_at_or_below": hits, "worst_path_return": float(p[:, -1].min() / S0c - 1)})
pd.DataFrame(rows).to_csv(OUT / "sec5_covid_crash_test.csv", index=False)
sig_pre = float(log_returns(pre).std(ddof=1))
results["sec5_covid_crash_test"] = {
    "crash_day": str(worst_day.date()), "spy_log_return": worst_logr, "spy_simple_return": worst_simple,
    "fit_window_start": str(pre.index[0].date()), "fit_window_end": str(pre.index[-1].date()),
    "settings": {"horizon_days": 1, "n_paths": 100_000, "seed": SEED},
    "gbm_sigma_daily": sig_pre, "gbm_z_score": worst_logr / sig_pre,
    "gbm_normal_prob": float(norm.cdf(worst_logr / sig_pre)), "rows": rows}

# ---------------------------------------------------------------- Section 5: stress windows (drawdowns)
rows = []
for key, a, b in [("gfc_2008", "2007-10-09", "2009-03-09"), ("covid_2020", "2020-02-19", "2020-03-23"),
                  ("rates_2022", "2022-01-03", "2022-10-12")]:
    w = load(SPY_LONG, a, b) if b < "2026-01-01" else load(SPY_10Y, a, b)
    real_dd = float(1 - (w / w.cummax()).min())
    horizon = len(w) - 1
    before = load(SPY_LONG)
    before = before[before.index < pd.Timestamp(a, tz="UTC")].iloc[-(10 * 252 + 1):]
    f, S0s, p, sm = run("gbm", before, horizon, 10_000)
    dd = _max_drawdown(p)
    rows.append({"window": key, "start": a, "end": b, "trading_days": horizon, "real_max_drawdown": real_dd,
                 "gbm_dd_p50": float(np.quantile(dd, 0.5)), "gbm_dd_p95": float(np.quantile(dd, 0.95)),
                 "share_of_paths_with_dd_ge_real": float((dd >= real_dd).mean())})
pd.DataFrame(rows).to_csv(OUT / "sec5_stress_windows.csv", index=False)
results["sec5_stress_windows"] = {"settings": {"engine": "gbm", "fit": "10 years before each window",
                                               "n_paths": 10_000, "seed": SEED}, "rows": rows}

(OUT / "results.json").write_text(json.dumps(results, indent=2, default=float))
print("done")
