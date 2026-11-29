"""Data layer: prices from yfinance / twelvedata / ccxt / deterministic sample, parquet-cached.

Public API: classify, load_prices, search_symbols, cache_path and the exceptions
DataError, InvalidRequest, SourceUnavailable, UpstreamError.
"""
from .cache import cache_path
from .errors import DataError, InvalidRequest, NoData, SourceUnavailable, UpstreamError
from .loader import load_prices
from .multi import align_returns, asset_class_mix, load_many
from .symbols import classify, search_symbols

__all__ = ["classify", "load_prices", "search_symbols", "cache_path",
           "load_many", "align_returns", "asset_class_mix",
           "DataError", "NoData", "InvalidRequest", "SourceUnavailable", "UpstreamError"]
