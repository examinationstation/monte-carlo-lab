"""Map raw EngineResult / FitResult extras onto the optional SimResult fields."""
from __future__ import annotations

from datetime import date
from typing import Any, Optional

import numpy as np
import pandas as pd

from api.schemas import AssetFan, RiskStats
from engines.summary import summarise

_VAR_LEVELS = {"p05": 0.05, "p25": 0.25, "p50": 0.50, "p75": 0.75, "p95": 0.95}
_REGIME_KEYS = ("labels", "transition_matrix", "history_states", "state_means", "state_vols")
_CHUNK_CELLS = 2_000_000


def jsonable(x: Any) -> Any:
    """Recursively convert numpy / pandas / date values to JSON-safe python."""
    if isinstance(x, dict):
        return {str(k): jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [jsonable(v) for v in x]
    if isinstance(x, np.ndarray):
        return jsonable(x.tolist())
    if isinstance(x, np.generic):
        return jsonable(x.item())
    if isinstance(x, (pd.Timestamp, date)):
        return x.isoformat()
    if isinstance(x, float) and not np.isfinite(x):
        return None
    return x


def variance_quantiles(var_paths: np.ndarray, ppy: int) -> dict[str, list[float]]:
    """Per-step quantiles of ANNUALISED vol = sqrt(daily variance * ppy)."""
    n, w = var_paths.shape
    qs = list(_VAR_LEVELS.values())
    out = np.empty((len(qs), w))
    cols = max(1, _CHUNK_CELLS // max(1, n))
    for a in range(0, w, cols):
        blk = np.sqrt(np.maximum(var_paths[:, a:a + cols].astype(np.float64), 0.0) * ppy)
        out[:, a:a + cols] = np.quantile(blk, qs, axis=0)
    out = np.maximum.accumulate(out, axis=0)
    return {k: [float(v) for v in out[i]] for i, k in enumerate(_VAR_LEVELS)}


def asset_fan(name: str, paths2d: np.ndarray, S0: float, seed: int) -> AssetFan:
    s = summarise(paths2d, S0, None, None, 0, seed)
    return AssetFan(name=name, S0=float(S0), quantiles=s["quantiles"], stats=RiskStats(**s["stats"]))


def multi_asset(paths: np.ndarray, extra: dict, names: list[str], S0: np.ndarray,
                returns: Optional[pd.DataFrame], fit_params: dict, seed: int) -> dict[str, Any]:
    """assets / portfolio / correlation for (n_assets, n_paths, h+1) paths."""
    assets = [asset_fan(names[i], paths[i], float(S0[i]), seed) for i in range(paths.shape[0])]
    out: dict[str, Any] = {"assets": assets}
    pp = extra.get("portfolio_paths")
    if pp is not None:
        out["portfolio"] = asset_fan("portfolio", np.asarray(pp), float(np.asarray(pp)[0, 0]), seed)
    inp = fit_params.get("correlation", fit_params.get("corr"))
    if inp is None and returns is not None:
        inp = returns.corr().to_numpy()
    sim = extra.get("sim_correlation")
    if inp is not None or sim is not None:
        out["correlation"] = {
            "names": list(names),
            "input": jsonable(inp) if inp is not None else None,
            "simulated": jsonable(sim) if sim is not None else None,
        }
    return out


def regimes(regime_paths: np.ndarray, history: dict[str, Any],
            hist_dates: Optional[list[date]]) -> dict[str, Any]:
    rp = np.asarray(regime_paths)
    means = history.get("state_means")
    k = len(means) if means is not None else int(rp.max()) + 1
    labels = history.get("labels") or [f"state {i}" for i in range(k)]
    share = [[float(v) for v in (rp == i).mean(axis=0)] for i in range(k)]
    hs = history.get("history_states")
    out: dict[str, Any] = {
        "labels": list(labels),
        "transition_matrix": jsonable(history.get("transition_matrix")),
        "history_states": jsonable(hs),
        "state_means": jsonable(means),
        "state_vols": jsonable(history.get("state_vols")),
        "regime_share": share,
    }
    if hs is not None and hist_dates is not None:
        out["history_dates"] = [d.isoformat() for d in hist_dates[-len(hs):]] if len(hs) <= len(hist_dates) else None
    return out


def diagnostics(history: dict[str, Any], extra: dict[str, Any], has_regimes: bool,
                param_keys: Optional[set] = None) -> dict[str, Any]:
    """Fit history + extras, minus regime keys (own field) and keys already shown in params."""
    drop = set(param_keys or ())
    d = {k: v for k, v in history.items()
         if not (has_regimes and k in _REGIME_KEYS) and k not in drop}
    jc = extra.get("jump_counts")
    if jc is not None:
        jc = np.asarray(jc)
        d.setdefault("jumps", {"mean_per_path": float(jc.mean()), "p_any_jump": float((jc > 0).mean()),
                               "max": int(jc.max())})
    d.update(extra.get("diagnostics") or {})
    return jsonable(d)
