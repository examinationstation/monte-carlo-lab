"""Draws Figures 1-5 from the result files written by run_experiments.py and the lab API runs."""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

D = Path(__file__).resolve().parent
plt.rcParams.update({"font.size": 11, "axes.titlesize": 11, "axes.labelsize": 11,
                     "xtick.labelsize": 10, "ytick.labelsize": 10, "legend.fontsize": 10})
BLUE, GREY, RED = "#1F4E79", "#9AA5B1", "#B03A2E"

# Figure 1: GBM fan for SPY
q = pd.read_csv(D / "fig1_gbm_fan_quantiles.csv", index_col="day")
fig, ax = plt.subplots(figsize=(6.4, 3.4))
x = q.index.to_numpy()
ax.fill_between(x, q["p05"], q["p95"], color=BLUE, alpha=0.18, label="5th to 95th percentile")
ax.fill_between(x, q["p25"], q["p75"], color=BLUE, alpha=0.35, label="25th to 75th percentile")
ax.plot(x, q["p50"], color=BLUE, lw=1.8, label="Median")
ax.set_xlabel("Trading days ahead"); ax.set_ylabel("SPY price ($)")
ax.legend(loc="upper left", frameon=False); ax.set_xlim(0, x[-1])
fig.tight_layout(); fig.savefig(D / "fig1_gbm_fan.png", dpi=200); plt.close(fig)

# Figure 2: convergence log-log
c = pd.read_csv(D / "exp1_convergence.csv")
fig, ax = plt.subplots(figsize=(6.4, 3.4))
ax.loglog(c["n"], c["std_error"], "o-", color=BLUE, label="Standard error (from the lab)")
ref = c["std_error"].iloc[0] * np.sqrt(c["n"].iloc[0] / c["n"])
ax.loglog(c["n"], ref, "--", color=GREY, label=r"Theory: falls like $1/\sqrt{N}$")
ax.set_xlabel("Number of paths N"); ax.set_ylabel("Standard error of mean end price ($)")
ax.legend(frameon=False); fig.tight_layout(); fig.savefig(D / "fig2_convergence.png", dpi=200); plt.close(fig)

# Figure 3: band width vs volatility (8 values) and vs horizon (5 values), from run_sweeps.py
sw = json.loads((D / "exp2_sweeps.json").read_text())
fig, axs = plt.subplots(1, 2, figsize=(6.6, 3.0))
sv = pd.DataFrame(sw["sigma_sweep_252d"])
axs[0].plot(100 * sv["annual_vol"], sv["log_band_width"], "o-", color=BLUE)
axs[0].set_xlabel("Annual volatility used (%)"); axs[0].set_ylabel("Width of 90% band\n(log price units)")
axs[0].set_title("252 days ahead, volatility varied")
hz = pd.DataFrame(sw["horizon_sweep"])
axs[1].loglog(hz["horizon_days"], hz["log_band_width"], "o-", color=BLUE, label="Simulated")
ref = hz["log_band_width"].iloc[0] * np.sqrt(hz["horizon_days"] / hz["horizon_days"].iloc[0])
axs[1].loglog(hz["horizon_days"], ref, "--", color=GREY, label=r"Theory: $\sqrt{t}$")
axs[1].set_xlabel("Days ahead"); axs[1].set_title("Fitted volatility, horizon varied")
from matplotlib.ticker import FixedLocator, NullLocator, FixedFormatter
axs[1].xaxis.set_major_locator(FixedLocator([21, 63, 126, 252, 504])); axs[1].xaxis.set_minor_locator(NullLocator())
axs[1].xaxis.set_major_formatter(FixedFormatter(["21", "63", "126", "252", "504"]))
axs[1].yaxis.set_major_locator(FixedLocator([0.2, 0.3, 0.4, 0.6, 0.8])); axs[1].yaxis.set_minor_locator(NullLocator())
axs[1].yaxis.set_major_formatter(FixedFormatter(["0.2", "0.3", "0.4", "0.6", "0.8"]))
axs[1].legend(frameon=False)
fig.tight_layout(); fig.savefig(D / "fig3_calibration.png", dpi=200); plt.close(fig)

# Figure 4: PIT histograms
f = json.loads((D / "exp3_forecast.json").read_text())
fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.8), sharey=True)
for ax, key, title in [(axs[0], "random_walk", "Random walk"), (axs[1], "mc_gbm", "GBM (Monte Carlo)")]:
    h = f[key]["pit_hist"]
    ax.bar(np.arange(10) / 10 + 0.05, h, width=0.09, color=BLUE)
    ax.axhline(sum(h) / 10, color=GREY, ls="--", lw=1, label="Perfectly calibrated")
    ax.set_title(title); ax.set_xlabel("PIT value")
axs[0].set_ylabel("Forecast dates"); axs[0].legend(frameon=False, loc="upper left")
fig.tight_layout(); fig.savefig(D / "fig4_pit.png", dpi=200); plt.close(fig)

# Figure 5: Black Monday, real day vs worst simulated day per engine
b = json.loads((D / "sec5_black_monday.json").read_text())
names = {"gbm": "GBM", "merton": "Merton jumps", "garch": "GARCH", "bootstrap_iid": "Bootstrap"}
eng = list(names)
worst = [100 * b["engines"][e]["lowest_hist_bin_return"] for e in eng]
fig, ax = plt.subplots(figsize=(6.4, 3.4))
ax.barh([names[e] for e in eng], worst, color=BLUE, label="Worst simulated day, at most (100,000 paths)")
ax.axvline(100 * b["actual_simple_return"], color=RED, lw=2, label="Real day: Oct 19, 1987")
ax.set_xlabel("One-day return (%)"); ax.set_xlim(-24, 0)
ax.legend(frameon=False, loc="upper center", bbox_to_anchor=(0.5, 1.3), ncol=1); ax.invert_yaxis()
fig.tight_layout(); fig.savefig(D / "fig5_black_monday.png", dpi=200); plt.close(fig)
print("figures done")

# Figure 6: Experiment 4, calm vs crisis fit (GBM, 63 days)
e4 = pd.read_csv(D / "exp4_normal_vs_extreme.csv")
fig, ax = plt.subplots(figsize=(6.4, 2.9))
lab = ["Fitted on calm years\n(2013 to 2017)", "Fitted on crisis\n(Oct 2007 to Mar 2009)"]
xx = np.arange(2); w = 0.36
ax.bar(xx - w / 2, 100 * e4["var95_63d"], w, color=BLUE, label="Value at risk 95%")
ax.bar(xx + w / 2, 100 * e4["cvar95_63d"], w, color=GREY, label="CVaR 95%")
for i in range(2):
    ax.text(xx[i] - w / 2, 100 * e4["var95_63d"][i] + 0.8, f"{100*e4['var95_63d'][i]:.1f}%", ha="center", fontsize=9)
    ax.text(xx[i] + w / 2, 100 * e4["cvar95_63d"][i] + 0.8, f"{100*e4['cvar95_63d'][i]:.1f}%", ha="center", fontsize=9)
ax.set_xticks(xx, lab); ax.set_ylabel("Loss over 63 days (%)"); ax.set_ylim(0, 46)
ax.legend(frameon=False, loc="upper left")
fig.tight_layout(); fig.savefig(D / "fig6_calm_vs_crisis.png", dpi=200); plt.close(fig)
print("fig6 done")
