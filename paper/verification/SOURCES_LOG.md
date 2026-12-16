# Sources Log: Phase 1 verification

Checked December 11, 2026. Three reviewer agents that did not write the documents checked
references [1] to [14] in parallel. The orchestrator checked [15], the repo-based numbers and every
derived number, and re-confirmed the two most serious findings ([3] DOI, [14] link) before editing.

**Limit:** doi.org and the Crossref API were blocked in this session. Each DOI was matched through
publisher, RePEc, Numdam, Scilit, JSTOR or library records instead. Click each DOI once in a
browser before submitting.

## Summary

| Ref | Source | Verdict | What changed |
|---|---|---|---|
| [1] | Bachelier 1900 | FIXED | "First paper to treat prices as random" softened to "credited as the first mathematical model of Brownian motion, five years before Einstein" |
| [2] | Osborne 1959 | VERIFIED | Wording: "Naval Research Laboratory" (not "U.S. Navy"), "changes in the logarithm of prices" |
| [3] | Metropolis & Ulam 1949 | FIXED | DOI could not be confirmed, so it was replaced with the JSTOR stable URL printed on the paper. "Named the method" corrected: the name was coined earlier at Los Alamos |
| [4] | Summerscales / LANL 2023 | FIXED | Author is the issue editor ("Ed."). Date: the web page is dated November 1, 2023 (URL slug "1123"); an earlier check read "First Quarter 2023" from a PDF header, so the web date is cited. Re-checked Dec 13 |
| [5] | Black & Scholes 1973 | FIXED | "Nobel-winning formula" reworded: 1997 prize went to Scholes and Merton; Black died 1995. The paper's own words are "continuous random walk, lognormal prices" (that is, GBM) |
| [6] | Boyle 1977 | FIXED | "First to use" changed to "first to propose" Monte Carlo for option pricing |
| [7] | Glasserman 2003 | FIXED | "The standard textbook" changed to "a leading textbook". Antithetic (sec. 4.2), quasi-Monte Carlo (ch. 5) and the 1/sqrt(n) error rule (sec. 1.1.1) all confirmed |
| [8] | Vanguard VCMM | FIXED | PDF dated September 2026 confirmed. "10,000 Monte Carlo simulations" changed to "10,000 simulations for each modeled asset class" (the source's own wording) |
| [9] | Damodaran, NYU Stern | FIXED | Title and date updated to the current page: "1928-2025", updated January 5, 2026 |
| [10] | Carlson 2025 | FIXED | Added date (Jan 14, 2025). Note added: 9.94% is a compound return, so compare with GEOMEAN, not AVERAGE |
| [11] | VIX via FRED | FIXED | Access date added, as FRED's citation format requires. "Annualized, 30-day" moved to a new Cboe source [16] because the FRED page does not say it |
| [12] | Mandelbrot 1963 | VERIFIED | "Called fat tails" changed to "now called fat tails" (Mandelbrot did not use the term) |
| [13] | Cont 2001 | FIXED | Table 3: "Crash asymmetry" renamed to Cont's "Gain/loss asymmetry"; "Regime changes" marked as not in Cont's list |
| [14] | FactSet 2017 | FIXED | Author (Sara B. Potter) and date (Sept 7, 2017) added. Live link reported dead, so an archived copy was added. Template changed from "largest crash in market history" to "the S&P 500's largest one-day percentage drop" |
| [15] | Your GitHub repo | VERIFIED | Matches commit b1db55a. The repo is private, so make it public before submitting |
| [16] | Doar 2023, Cboe Insights | NEW | Supports "the VIX is an annualized, 30-day expected volatility of the S&P 500" |

No source FAILED. No replacement sources were needed.

## Evidence (one supporting line per source, under 15 words)

- [1] Numdam: "Annales scientifiques de l'École Normale Supérieure, Serie 3, Volume 17 (1900), pp. 21-86"
- [2] Osborne abstract: "precisely the probability distribution for a particle in Brownian motion"
- [2] Square-root-of-time (re-checked Dec 13): Osborne's stated distribution is phi(Y) = exp(-Y^2/2 sigma^2 tau)/sqrt(2 pi sigma^2 tau) (abstract, INFORMS / JSTOR PDF), so the variance is sigma^2 tau and the spread grows as sigma times the square root of the time interval tau.
- [3] Paper header: "Vol. 44, No. 247. (Sep., 1949), pp. 335-341"
- [4] LANL: "first used to calculate neutron diffusion paths for the hydrogen bomb"
- [5] Paper: "random walk in continuous time with a variance rate proportional to..."
- [6] EconPapers: "Options: A Monte Carlo approach", J. Financial Economics, 4(3), 323-338
- [7] Sec. 1.1.1: "The form of the standard error σ/√n is a central feature"
- [8] VCMM PDF: "derived from 10,000 simulations for each modeled asset class"
- [9] Page: S&P 500 column labeled "includes dividends"; Excel file linked
- [10] Carlson: "Stocks +9.94%" for 1928-2024
- [11] FRED: "VIX measures market expectation of near term volatility"
- [12] Mandelbrot: "Large price changes are much more frequent than predicted by the" Gaussian
- [13] Cont's facts include heavy tails, volatility clustering, gain/loss asymmetry, leverage effect
- [14] FactSet: "the S&P 500 lost 20.5% of its value"
- [16] Cboe: "a reading of constant, 30-day expected volatility of the S&P 500"

## Numbers re-checked

- Model report: 128 numbers checked against the repo docs and code. All matched except four I
  measured this session (code line counts, test-function count, a table width).
- Usage guide: 66 numbers checked against the repo and the brief. The 6 derived values were
  recomputed in Python: sqrt(252) = 15.87, 0.15/sqrt(252) = 0.0095, ln(0.795) = -0.229,
  sqrt(2) = 1.41. Doubling 100, 200, 400 matches `engines/summary.py`.

## Open items for you

1. Click each DOI once in a browser ([1], [2], [5], [6], [7], [12], [13]).
2. Make the repo public before submitting so [15] opens for readers.
3. In the article, cite Mandelbrot [12] only for the observation (big moves are more common than a
   bell curve predicts), not for his stable-law model, which Cont [13] says the data rule out.
