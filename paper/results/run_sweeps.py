"""Extra sweeps for Experiment 2 (rubric fix): band width vs horizon (square-root-of-time test)
and band width vs volatility (8 values). Same lab engine code, SPY 10-year file, GBM, seed 42."""
import json
import os, math, sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).resolve().parent))
import importlib.util
spec = importlib.util.spec_from_file_location("rx", Path(__file__).resolve().parent / "run_experiments.py")
# reuse helpers without rerunning everything: copy minimal loader
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from core.types import log_returns
from engines.registry import get_engine
from engines.summary import summarise
SPY_10Y = Path(os.environ.get("OMC_PRICE_CACHE", Path(__file__).resolve().parents[2] / "backend" / ".cache" / "prices" / "yfinance")) / "equity_SPY_1d_2016-12-08_2026-12-08.parquet"
px = pd.read_parquet(SPY_10Y)["adj_close"].astype(float)
r = log_returns(px); r.attrs["periods_per_year"] = 252
eng = get_engine("gbm"); fit = eng.fit(r); S0 = float(px.iloc[-1])
def band(h, ov=None, n=10_000):
    f = eng.fit(r)
    if ov: f.params = {**f.params, **ov}
    p = np.asarray(eng.simulate(f, S0, h, n, 42, False, False, None).paths)
    lr = np.log(p[:, -1] / S0)
    q5, q95 = np.quantile(lr, [0.05, 0.95])
    return float(q95 - q5), float(np.quantile(p[:, -1], 0.95) - np.quantile(p[:, -1], 0.05)) / S0
hz = [21, 63, 126, 252, 504]
rows = []
for h in hz:
    lw, pw = band(h)
    rows.append({"horizon_days": h, "log_band_width": lw, "price_band_pct_of_S0": 100 * pw})
slope = float(np.polyfit(np.log(hz), np.log([x["log_band_width"] for x in rows]), 1)[0])
sig_fit = float(fit.params["sigma"])
sv = [0.004, 0.006, 0.008, 0.010, sig_fit, 0.015, 0.025, 0.048]
srows = []
for s in sv:
    lw, pw = band(252, {"sigma": s})
    srows.append({"daily_sigma": s, "annual_vol": s * math.sqrt(252), "log_band_width": lw, "price_band_pct_of_S0": 100 * pw})
sslope = float(np.polyfit([x["daily_sigma"] for x in srows], [x["log_band_width"] for x in srows], 1)[0])
theory = 2 * 1.6448536 * math.sqrt(252)
# coverage interval: 44 of 46 (95.7%) Wilson 95% interval
k, n = round(0.9565217391304348 * 46), 46
z = 1.959964; ph = k / n
den = 1 + z * z / n; cen = (ph + z * z / (2 * n)) / den
half = z * math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n)) / den
out = {"settings": {"symbol": "SPY", "data": "2016-12-08 to 2026-12-08", "engine": "gbm", "n_paths": 10000, "seed": 42},
       "horizon_sweep": rows, "loglog_slope_band_vs_horizon": slope,
       "sigma_sweep_252d": srows, "slope_logband_vs_sigma": sslope, "theory_slope_2x1.645xsqrt252": theory,
       "coverage90_gbm": {"hits": k, "n": n, "wilson95_low": cen - half, "wilson95_high": cen + half}}
json.dump(out, open(Path(__file__).resolve().parent / "exp2_sweeps.json", "w"), indent=2)
pd.DataFrame(rows).to_csv(Path(__file__).resolve().parent / "exp2_horizon_sweep.csv", index=False)
pd.DataFrame(srows).to_csv(Path(__file__).resolve().parent / "exp2_sigma_sweep.csv", index=False)
print(json.dumps({"slope_h": slope, "slope_sigma": sslope, "theory": theory, "cov": out["coverage90_gbm"]}, indent=1))
for x in rows: print(x)
for x in srows: print(x)
