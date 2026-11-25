"""Historical stress-window presets for the backtest "stress" mode.

Each preset is a closed date window (both ends inclusive, calendar days, UTC) with the
asset classes it applies to: "equity", "crypto", or "any" (applies to both).
``overlapping`` keeps only the presets that contain at least MIN_ROWS bars of an index.
"""
from __future__ import annotations

import pandas as pd

MIN_ROWS = 5

SCENARIOS: dict[str, dict] = {
    "gfc_2008": {
        "start": "2007-10-09",
        "end": "2009-03-09",
        "asset_class": "equity",
        "label": "Global financial crisis bear market (2007-2009)",
    },
    "covid_2020": {
        "start": "2020-02-19",
        "end": "2020-03-23",
        "asset_class": "any",
        "label": "COVID-19 crash (Feb-Mar 2020)",
    },
    "rates_2022": {
        "start": "2022-01-03",
        "end": "2022-10-12",
        "asset_class": "equity",
        "label": "2022 rate-hike bear market",
    },
    "crypto_2018": {
        "start": "2017-12-17",
        "end": "2018-12-15",
        "asset_class": "crypto",
        "label": "Crypto bear market 2018",
    },
    "crypto_may_2021": {
        "start": "2021-05-12",
        "end": "2021-07-20",
        "asset_class": "crypto",
        "label": "Crypto drawdown May-July 2021",
    },
    "crypto_2022": {
        "start": "2022-04-01",
        "end": "2022-11-21",
        "asset_class": "crypto",
        "label": "Crypto bear market 2022",
    },
    "volmageddon_2018": {
        "start": "2018-01-26",
        "end": "2018-02-08",
        "asset_class": "equity",
        "label": "Volmageddon volatility spike (Feb 2018)",
    },
}

_ASSET_CLASSES = ("equity", "crypto", "any")


def overlapping(index: pd.DatetimeIndex, asset_class: str) -> list[str]:
    """Preset names applicable to ``asset_class`` with >= MIN_ROWS bars of ``index`` inside them.

    ``asset_class`` is "equity", "crypto" or "any" (any = every preset). A preset applies to a
    query when its own asset_class equals the query or is "any". The window is
    [start 00:00, end + 1 day) so the end date is included whatever the bar time.
    Index values are compared in UTC; a tz-naive index is taken to be UTC already.
    """
    if not isinstance(index, pd.DatetimeIndex):
        raise TypeError("index must be a pandas DatetimeIndex")
    if asset_class not in _ASSET_CLASSES:
        raise ValueError(f"asset_class must be one of {list(_ASSET_CLASSES)}, got {asset_class!r}")

    idx = index.tz_convert("UTC").tz_localize(None) if index.tz is not None else index
    out: list[str] = []
    for name, spec in SCENARIOS.items():
        if asset_class != "any" and spec["asset_class"] not in (asset_class, "any"):
            continue
        start = pd.Timestamp(spec["start"])
        end = pd.Timestamp(spec["end"]) + pd.Timedelta(days=1)
        inside = int(((idx >= start) & (idx < end)).sum())
        if inside >= MIN_ROWS:
            out.append(name)
    return out
