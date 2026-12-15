# FACTS SHEET for the article (the ONLY numbers writers may use)
Every number below comes from a file in paper/results/ (file named in brackets).
Lab = Omega Monte Carlo Lab, Sinan's own simulator [15], code version v1.0 (public repo examinationstation/monte-carlo-lab, commit 585c2e2; identical code tree to the earlier private commit b1db55a).
Seed 42 unless stated. Data = adjusted daily prices from the lab's yfinance cache.

## How the runs were done (methods facts)
- Local runs: the lab's own engine and summary code, fed with the lab's cached SPY prices
  copied from Sinan's PC [run_experiments.py, results.json].
- Black Monday and forecast test: run on Sinan's PC through the lab's own API (localhost),
  13 Dec 2026 [sec5_black_monday.json, exp3_forecast.json].
- The lab's GBM tests passed in this environment before the runs.
- GBM model, daily steps: ln(S_{t+1}/S_t) = (mu - sigma^2/2) + sigma*Z, Z standard normal.
  mu = mean(r) + var(r)/2 ; sigma = st. dev. of daily log returns r. Annualise with 252 days.
- Known correctness check (from repo docs/PLAN.md, NOT rerun here): simulated option price vs
  Black-Scholes formula, error 0.006% (plain), 0.13% (antithetic), 0.08% (quasi-Monte Carlo).

## Table 1: variables [results.json table1_fig1, table1_damodaran.json]
- SPY, 2016-12-08 to 2026-12-08, 2,513 prices. Last price S0 = $724.88.
- Daily mu = 0.000594, daily sigma = 0.01147.
- Annual drift 252*mu = 14.97% (about 15.0%). Annual volatility sigma*sqrt(252) = 18.21% (about 18.2%).
- Real SPY daily returns (same 10 years): skew -0.58, kurtosis 17.7 (a normal curve has 3).
- Damodaran [9], S&P 500 incl. dividends, 1928-2025 (98 years): average yearly return 11.86%,
  standard deviation 19.40%, compound (geometric) return 10.02% a year. Worst year 1931, -43.84%.
- Cross-check: compound return 1928-2024 from the same data = 9.94%, matching Carlson [10].
- Note: lab drift (15.0%) is higher than the century average (11.9%) because 2016-2026 was a strong
  decade; volatility is similar (18.2% vs 19.4%) though the two use different units (daily log
  returns annualised vs yearly simple returns).

## Figure 1: GBM fan for SPY [fig1_gbm_fan.png, results.json]
- 252 trading days, 10,000 paths. End-of-year percentiles: 5th $612.24, median $829.66, 95th $1,121.44.
- Chance the price ends higher than today (P(up)) = 77.3%. VaR 95% (1 year) = 15.5% loss.

## Experiment 1: convergence [exp1_convergence.csv, results.json exp1_convergence, fig2_convergence.png]
- 100,000 paths. Standard error of the mean end price: $16.19 at 100 paths, $0.49 at 100,000 paths.
- Log-log slope = -0.504 (theory -0.5). Average error ratio per doubling = 1.42 (theory sqrt(2) = 1.41).
- Method comparison, 20 seeds x 4,096 paths each, spread (st. dev.) of the mean end price:
  plain random $2.47, antithetic $0.32, quasi-Monte Carlo $0.089.
  Variance reduction vs plain: antithetic about 58x, quasi-Monte Carlo about 765x.
- Seed stability: 10 seeds x 10,000 paths, mean end price ranged $839.68 to $845.60, a spread of
  0.70% of the average.

## Experiment 2: calibration [exp2_calibration.csv, fig3_calibration.png]
- SPY, 252 days, 10,000 paths. Calm and stressed volatility were taken from real SPY data
  (realised daily volatility), NOT from VIX downloads (FRED could not be downloaded in the session).
  Calm = 2017: daily 0.00425 (6.7% a year). Stressed = COVID window 2020-02-19 to 2020-03-23:
  daily 0.0481 (76.4% a year). The VIX [11], [16] measures the same thing (expected volatility,
  annualised) from option prices.
- Width of the 90% band (95th minus 5th percentile end price), as % of today's price:
  calm 26.0%, fitted 70.2%, stressed 285.2%.
- P(up): calm 98.4%, fitted 77.3%, stressed 43.0%. VaR 95%: calm -3.6% (i.e. even the 5th
  percentile is a gain), fitted 15.5%, stressed 75.6%.
- Drift changes (volatility fixed): drift 0 -> median $714.30, band 60.5%, P(up) 46.6%;
  fitted -> median $829.66, band 70.2%; double drift -> median $963.64, band 81.6%, P(up) 94.0%.
  So drift moves the centre a lot; volatility controls the width far more.

## Experiment 3: forecast test [exp3_forecast.json, fig4_pit.png]
- Lab Forecast run on SPY (2016-12-08 to 2026-12-08), holdout 250 days starting 2025-12-10,
  horizon 21 days, step 5, 46 forecast dates, conformal off, 1,000 samples each.
- 90% coverage: GBM 95.7%, random walk 93.5% (ideal 90%). 50% coverage: GBM 73.9%, random walk 58.7%.
- CRPS (lower is better): random walk 0.02092, GBM 0.02180. GBM did NOT beat the random walk.
- Diebold-Mariano test: p = 0.60, so the difference is not statistically significant.
- GBM PIT histogram bunches in the middle (bands a bit too wide over this year); only 46 dates,
  so this is a small sample.
- Repo docs also report that on SPY no model beat the random walk significantly (earlier tests).

## Section 5a: Black Monday [sec5_black_monday.json, fig5_black_monday.png]
- Lab run on ^GSPC (S&P 500 index), 1977-10-17 to 1987-10-16, 2,529 prices, 1-day horizon,
  100,000 paths, seed 42, stop price = 0.795 x S0.
- Close on Fri 1987-10-16 = 282.70. Close on Mon 1987-10-19 = 224.84. Real one-day return -20.47%
  (log return -0.229). Matches FactSet's 20.5% [14].
- GBM daily sigma fitted = 0.00887. The drop was a -25.8 standard deviation event under GBM.
- Paths with a day at or below -20.5%: 0 of 100,000 for GBM, Merton, GARCH and bootstrap.
- Worst simulated day was no worse than: GBM -3.7%, Merton -5.3%, bootstrap -5.2%, GARCH -12.3%.
- VaR 99% (1 day): GBM 2.0%, Merton 2.3%, bootstrap 2.2%, GARCH 4.0%.
  CVaR 99%: GBM 2.3%, Merton 2.8%, bootstrap 2.8%, GARCH 4.9%.
- GARCH saw the market already falling (Fri Oct 16 shock about -5.3%) and raised its volatility
  (daily 1.28%), which is why its tail is widest, but still far short of -20.5%.
- The Merton fit hit its jump-rate limit (warning from the lab: jumps and diffusion not separable).

## Section 5b: COVID one-day crash [sec5_covid_crash_test.csv, results.json]
- SPY worst day of 2020: 2020-03-16, -10.94% (log -0.116). Fit window 2010-03-10 to 2020-03-13.
- GBM daily sigma 0.0100, so the drop was a -11.6 standard deviation event under GBM.
- Paths at or below that drop (100,000 paths): GBM 0, Merton 0, bootstrap 0, GARCH 3,809 (3.8%).
- GARCH caught it because volatility was already high in the days before (volatility clustering).

## Section 5c: fat tails [sec5_fat_tails.csv]
- SPY last 10 years: 19 daily moves beyond 4 standard deviations. A normal curve expects 0.16 in
  2,512 days. Kurtosis 17.7.
- 1-year tail risk (VaR 99% / CVaR 99%): GBM 25.4% / 30.1%; Merton 23.9% / 27.9%; NIG 24.9% / 29.1%;
  FHS 60.1% / 78.5%. FHS, which reuses the real shocks and volatility clustering, gives by far the
  fattest tail; Merton and NIG fitted on this data were close to GBM over one year.

## Section 5d: volatility clustering (Cont) [results.json sec5_clustering]
- Lag-1 autocorrelation of absolute daily returns: real SPY 0.357; GBM simulated 0.018 (about zero);
  GARCH simulated 0.359. GBM has no volatility clustering; GARCH reproduces it.

## Section 5e: stress windows [sec5_stress_windows.csv]
GBM fitted on up to 10 years before each window (2008: only 2000-01-03 to 2007-10-08, about 7.8 years, because the price file starts in 2000), 10,000 paths, horizon = window length:
- 2008 crisis (2007-10-09 to 2009-03-09, 355 days): real max drawdown 55.2%; GBM median 19.6%,
  95th percentile 35.8%; 0.02% of paths as bad (2 of 10,000).
- COVID (2020-02-19 to 2020-03-23, 23 days): real 33.7%; GBM median 3.5%, 95th 7.7%; 0 paths as bad.
- 2022 rate hikes (2022-01-03 to 2022-10-12, 195 days): real 24.5%; GBM median 10.8%, 95th 20.6%;
  1.6% of paths as bad.

## Experiment 4: normal vs extreme [exp4_normal_vs_extreme.csv]
- GBM, 63-day horizon, 10,000 paths.
- Fitted on calm 2013-2017: annual vol 11.8%, VaR 95% 6.1%, CVaR 95% 8.4%, band 20.0% of price.
- Fitted on crisis 2007-10-01 to 2009-03-31: annual vol 38.3%, VaR 95% 34.4%, CVaR 95% 39.4%,
  band 57.0% of price.

## Reference numbers (from Sources and Evidence brief)
[1] Bachelier 1900 [2] Osborne 1959 [3] Metropolis & Ulam 1949 [4] LANL/Summerscales 2023
[5] Black & Scholes 1973 [6] Boyle 1977 [7] Glasserman 2003 [8] Vanguard VCMM 2026
[9] Damodaran data [10] Carlson 2025 [11] VIX via FRED [12] Mandelbrot 1963 [13] Cont 2001
[14] FactSet/Potter 2017 [15] Sinan's GitHub repo [16] Doar/Cboe 2023

## Experiment 2 sweeps (added in review round 2) [exp2_sweeps.json, run_sweeps.py]
- GBM, SPY 10 years, 10,000 paths, seed 42. Band width measured in log price units
  (95th minus 5th percentile of ln(end price / today)).
- Horizon sweep 21, 63, 126, 252, 504 days: widths 0.173, 0.297, 0.420, 0.605, 0.850.
  Log-log slope 0.503 (square-root-of-time rule predicts 0.5).
- Volatility sweep (8 daily values 0.004 to 0.048, 252 days): width rises in a straight line,
  slope 52.8 per unit of daily sigma; theory 2 x 1.645 x sqrt(252) = 52.2.
  As % of today's price: 24.5% at 6.3% annual vol up to 284.5% at 76.2% annual vol.
- 90% coverage 44 of 46 = 95.7%; 95% Wilson interval 85.5% to 98.8%, so 90% is inside it.

## Added in the full rerun (Dec 13)
- Figure 6 [fig6_calm_vs_crisis.png, exp4_normal_vs_extreme.csv]: bar chart of 63-day VaR 95% and CVaR 95%
  for the calm fit (6.1%, 8.4%) and crisis fit (34.4%, 39.4%).
- Where a normal curve gives up: a one-day fall has a 1 in 100,000 chance under a normal curve at about
  4.3 standard deviations (norm.isf(1e-5) = 4.26). Real SPY had 19 days beyond 4 standard deviations in
  2,512 days where a normal curve expects 0.16.
- ^GSPC closes from the lab's own price history: 1987-10-15 298.08, 1987-10-16 282.70, so Friday 16 Oct
  was a 5.2% fall (simple return). The GARCH engine's last shock was -5.3% as a log return after removing the mean.
- Experiment 1 seeds: method comparison used seeds 1000 to 1019; seed stability used seeds 0 to 9.
- Clustering numbers (0.018 GBM, 0.359 GARCH) each come from ONE simulated path as long as the data
  (no error bar).
- Stress windows: 2008 lasted 355 trading days (slow), COVID 23 days (fast), 2022 195 days (slow).
- Experiment 4 fitted drifts (computed Dec 13 with the same GBM fit): calm 2013-2017 annual drift +14.8%,
  crisis 2007-10-01 to 2009-03-31 annual drift -34.6% (annual vol 11.8% and 38.3%).
- Forecast baseline: the lab's random_walk model has zero drift and volatility from the last 252 returns
  (backend/models/baselines.py); GBM uses the fitted drift and the full 10-year window.
