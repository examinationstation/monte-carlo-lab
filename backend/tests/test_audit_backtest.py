"""Regression tests for audit findings A3-01, A3-04..A3-08, A3-11 and A6-1 (backend half)."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).parent))
from strategy_conformance import make_frame  # noqa: E402
from test_backtest_modes import PPY, go  # noqa: E402

from backtest import Cancelled, modes  # noqa: E402
from backtest.modes import expand_grid  # noqa: E402
from backtest.optimise import run_optimise  # noqa: E402
from backtest.strategies import registry  # noqa: E402
from core.types import CostModel  # noqa: E402

COSTS = CostModel()

PLUGIN_HEAD = '''
import pandas as pd
from backtest.strategies.builtin import BaseStrategy
'''


# ----------------------------------------------------------------------------- A6-1 / A3-01
def test_expand_grid_dedups_values_keeping_order():
    cells = expand_grid({"fast": [10, 10, 20, 10], "slow": [100]})
    assert cells == [{"fast": 10, "slow": 100}, {"fast": 20, "slow": 100}]


@pytest.mark.parametrize("method", ["random", "optuna"])
def test_search_counts_only_distinct_configs(method):
    f = make_frame(900, seed=4)
    space = {"fast": [5, 9], "slow": [30, 34]}        # 5 x 5 = 25 integer configs at most
    out = run_optimise(f, "sma_cross", space, method, 60, "sharpe", 0.3, costs=COSTS, ppy=PPY,
                       asset_class="equity", seed=2)
    keys = [tuple(sorted(t["params"].items())) for t in out.trials]
    assert len(keys) == len(set(keys))
    assert out.n_trials == len(keys) <= 25
    assert out.trial_matrix.returns.shape[1] == len(keys)
    again = run_optimise(f, "sma_cross", space, method, 60, "sharpe", 0.3, costs=COSTS, ppy=PPY,
                         asset_class="equity", seed=2)
    assert [t["params"] for t in again.trials] == [t["params"] for t in out.trials]    # deterministic


# ----------------------------------------------------------------------------- A3-04
@pytest.mark.parametrize("mode,kw", [
    ("walk_forward", dict(train_bars=60, test_bars=60, refit_every=60)),
])
def test_no_defined_train_score_is_not_a_selection(mode, kw):
    f = make_frame(500, seed=1)
    res = go(mode, f, param_grid={"fast": [20, 30], "slow": [100, 150]}, **kw)
    sels = res.main.meta["selections"]
    assert any(s["config"] is None for s in sels)
    assert all(s["params"] == {} for s in sels if s["config"] is None)
    assert any("no config had a defined train score" in w for w in res.warnings)


def test_select_best_none_when_all_undefined():
    R = np.zeros((50, 3))
    assert modes._select_best(R, np.arange(50), "sharpe", PPY) is None


# ----------------------------------------------------------------------------- A3-05 / A3-07 / A3-06
@pytest.fixture
def plugins(tmp_path, monkeypatch):
    monkeypatch.setattr(registry, "USER_DIR", tmp_path)
    registry.reload_user()
    yield tmp_path
    registry.reload_user()
    for k in [k for k in sys.modules if k.startswith("strategies_user.")]:
        sys.modules.pop(k, None)


def test_plugin_systemexit_is_skipped(plugins, caplog):
    (plugins / "bad_exit.py").write_text("raise SystemExit(3)\n")
    (plugins / "bad_kb.py").write_text("raise KeyboardInterrupt()\n")
    with caplog.at_level("WARNING"):
        names = registry.names()
    assert "sma_cross" in names
    assert "bad_exit.py" in caplog.text and "SystemExit" in caplog.text


def test_plugin_registered_in_sys_modules_before_exec(plugins):
    (plugins / "dc_plugin.py").write_text(
        "from __future__ import annotations\nfrom dataclasses import dataclass\n"
        "@dataclass\nclass Box:\n    x: int = 1\n"
        + PLUGIN_HEAD +
        "class S(BaseStrategy):\n    name='dc_plugin'\n    defaults={}\n    space={}\n"
        "    def warmup(self,p): return 1\n"
        "    def raw(self, frame, p, ppy): return (frame['adj_close']>0).to_numpy(dtype=float)\n"
        "STRATEGY = S()\n")
    assert "dc_plugin" in registry.names()


LEAK = PLUGIN_HEAD + '''
class S(BaseStrategy):
    name = "{name}"
    defaults = {{}}
    space = {{}}
    def warmup(self, p): return 2
    def raw(self, frame, p, ppy):
        c = frame["adj_close"].astype(float)
        return (c.pct_change().{shift} > 0).to_numpy(dtype=float)
STRATEGY = S()
'''


def test_leaky_plugin_is_refused_and_causal_plugin_runs(plugins):
    (plugins / "leaky.py").write_text(LEAK.format(name="leaky", shift="shift(-1)"))
    (plugins / "okay.py").write_text(LEAK.format(name="okay", shift="shift(1)"))
    f = make_frame(300, seed=2)
    with pytest.raises(ValueError, match="not causal"):
        go("split", f, strategy="leaky", params={})
    go("split", f, strategy="okay", params={})


# ----------------------------------------------------------------------------- A3-08 / A3-11
@pytest.mark.parametrize("name", ["arima", "ets"])
def test_rolling_origin_first_origin_at_min_obs(name):
    from models.evaluate import rolling_origin
    f = make_frame(300, seed=3)
    recs = rolling_origin(f, 252, name, 5, 120, 1, n_samples=50, seed=1, max_origins=2)
    assert len(recs) >= 1


def test_rolling_origin_polls_cancel_per_origin():
    from models.evaluate import rolling_origin
    f = make_frame(400, seed=3)
    calls = {"n": 0}

    def cancel():
        calls["n"] += 1
        return calls["n"] > 3

    with pytest.raises(Cancelled):
        rolling_origin(f, 252, "random_walk", 5, 200, 1, n_samples=20, seed=1, max_origins=60, cancel=cancel)
    assert calls["n"] == 4


def test_deep_training_polls_cancel_each_epoch():
    pytest.importorskip("torch")
    from models._common import cancel_hook
    from models.registry import get_model
    rng = np.random.default_rng(0)
    r = rng.standard_t(5, 700) * 0.01
    close = 100.0 * np.exp(np.concatenate([[0.0], np.cumsum(r)]))
    f = pd.DataFrame({"open": close, "high": close, "low": close, "close": close, "adj_close": close,
                      "volume": 1.0}, index=pd.bdate_range("2010-01-04", periods=close.size, tz="UTC"))
    m = get_model("lstm", max_epochs=50)
    epochs = {"n": 0}

    def cancel():
        epochs["n"] += 1
        return epochs["n"] > 2

    m.fit(f, 252)
    with pytest.raises(Cancelled), cancel_hook(cancel):
        m.predict(5, 50, 1)
    assert epochs["n"] == 3
