"""Strategy plugin registry and built-in strategies (contract rev 5)."""
from backtest.strategies.registry import get, names, reload_user, validate_params

__all__ = ["get", "names", "validate_params", "reload_user"]
