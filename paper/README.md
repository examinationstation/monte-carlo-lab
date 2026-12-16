# Article: Can a Random Walk Predict the Stock Market?

Sinan Hasanov, December 2026. Teacher: David Nelson.

This folder holds my article on this simulator and everything behind it. Every number in the
article comes from runs of this lab at tag `v1.0`.

## Files

| File | What it is |
|---|---|
| `Can a Random Walk Predict the Stock Market.pdf` | The article |
| `Omega Monte Carlo Lab Model Report.pdf` | Full technical report on the simulator |
| `Monte Carlo Sources and Evidence.pdf` | The 16 outside sources and what each one says |
| `How to Use Each Source.pdf` | My working guide: where each source and experiment goes |
| `article/` | LaTeX source of the article (`main.tex` builds it) |
| `results/` | Result tables (CSV, JSON), figures, and the scripts that produced them |
| `results/FACTS.md` | Every number the article uses, with the file it comes from |
| `verification/SOURCES_LOG.md` | How each source was checked |

## Reproducing the results

1. Check out tag `v1.0` and set up the backend as in the main README.
2. The scripts read the lab's own price cache (`backend/.cache/prices/yfinance/`). Run a
   Simulate on SPY once in the app so the cache has the data, or point `OMC_PRICE_CACHE` at a
   folder of cached Parquet files.
3. From the repo root: `python paper/results/run_experiments.py`, then
   `python paper/results/run_sweeps.py`, then `python paper/results/make_figures.py`.

The Black Monday test (^GSPC, 1977-10-17 to 1987-10-16) and the forecast test were run through
the app's own API; their settings are recorded in `results/sec5_black_monday.json` and
`results/exp3_forecast.json`.

Research and education only. Not investment advice.
