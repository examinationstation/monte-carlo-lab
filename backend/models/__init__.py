"""Forecasting models (contract rev 4). Public API:

    from models.registry import get_model, available, describe
    from models.evaluate import rolling_origin, final_forecast, origin_seed
    from models.conformal import conformalize
    from models.features import build_features, feature_names, make_supervised, latest_features
    from models import _common   # shared helpers
"""
from .registry import available, describe, get_model

__all__ = ["get_model", "available", "describe"]
