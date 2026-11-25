"""Symbol classification and a small built-in symbol search (no network)."""
from __future__ import annotations

import re

from core.types import AssetClass

_SYMBOL_RE = re.compile(r"^(\^?[A-Z0-9][A-Z0-9.\-=]{0,14})(/[A-Z0-9]{2,10})?$")


def classify(symbol: str) -> AssetClass:
    """'crypto' if the symbol contains '/' (e.g. BTC/USD), else 'equity'."""
    return "crypto" if "/" in symbol else "equity"


_EQUITIES = [
    ("SPY", "SPDR S&P 500 ETF Trust"), ("QQQ", "Invesco QQQ Trust (Nasdaq-100)"),
    ("IWM", "iShares Russell 2000 ETF"), ("DIA", "SPDR Dow Jones Industrial Average ETF"),
    ("VTI", "Vanguard Total Stock Market ETF"), ("VOO", "Vanguard S&P 500 ETF"),
    ("IVV", "iShares Core S&P 500 ETF"), ("EFA", "iShares MSCI EAFE ETF"),
    ("EEM", "iShares MSCI Emerging Markets ETF"), ("TLT", "iShares 20+ Year Treasury Bond ETF"),
    ("GLD", "SPDR Gold Shares"), ("SLV", "iShares Silver Trust"),
    ("XLF", "Financial Select Sector SPDR Fund"), ("XLK", "Technology Select Sector SPDR Fund"),
    ("XLE", "Energy Select Sector SPDR Fund"), ("ARKK", "ARK Innovation ETF"),
    ("AAPL", "Apple Inc."), ("MSFT", "Microsoft Corporation"), ("GOOGL", "Alphabet Inc. Class A"),
    ("AMZN", "Amazon.com, Inc."), ("NVDA", "NVIDIA Corporation"), ("META", "Meta Platforms, Inc."),
    ("TSLA", "Tesla, Inc."), ("BRK-B", "Berkshire Hathaway Inc. Class B"),
    ("JPM", "JPMorgan Chase & Co."), ("V", "Visa Inc."), ("JNJ", "Johnson & Johnson"),
    ("WMT", "Walmart Inc."), ("XOM", "Exxon Mobil Corporation"), ("UNH", "UnitedHealth Group Inc."),
    ("PG", "Procter & Gamble Company"), ("HD", "The Home Depot, Inc."),
    ("KO", "The Coca-Cola Company"), ("DIS", "The Walt Disney Company"),
    ("NFLX", "Netflix, Inc."), ("AMD", "Advanced Micro Devices, Inc."),
    ("INTC", "Intel Corporation"), ("COST", "Costco Wholesale Corporation"),
    ("BA", "The Boeing Company"), ("^VIX", "CBOE Volatility Index"),
]
_CRYPTO = [
    ("BTC/USD", "Bitcoin"), ("ETH/USD", "Ethereum"), ("SOL/USD", "Solana"),
    ("XRP/USD", "XRP"), ("ADA/USD", "Cardano"), ("DOGE/USD", "Dogecoin"),
    ("LTC/USD", "Litecoin"), ("DOT/USD", "Polkadot"), ("LINK/USD", "Chainlink"),
    ("AVAX/USD", "Avalanche"),
]

_BUILTIN: list[dict] = (
    [{"symbol": s, "name": n, "asset_class": "equity", "valid": True} for s, n in _EQUITIES]
    + [{"symbol": s, "name": n, "asset_class": "crypto", "valid": True} for s, n in _CRYPTO]
)


def search_symbols(q: str, limit: int = 10) -> list[dict]:
    """Filter the built-in list by symbol prefix / substring / name substring.

    Keys: symbol, name, asset_class, valid. Built-ins are valid=True. If `q` is a
    syntactically valid symbol that is not built in, it is appended with valid=False
    (so the UI can still offer it). Empty query returns the first `limit` built-ins.
    """
    limit = max(0, int(limit))
    raw = (q or "").strip()
    if not raw:
        return [dict(d) for d in _BUILTIN[:limit]]
    up = raw.upper()
    low = raw.lower()
    ranked: list[tuple[int, int, dict]] = []
    for i, d in enumerate(_BUILTIN):
        sym = d["symbol"]
        if sym == up:
            rank = 0
        elif sym.startswith(up) or sym.lstrip("^").startswith(up):
            rank = 1
        elif up in sym:
            rank = 2
        elif low in d["name"].lower():
            rank = 3
        else:
            continue
        ranked.append((rank, i, d))
    ranked.sort(key=lambda t: (t[0], t[1]))
    out = [dict(d) for _, _, d in ranked]
    if not any(d["symbol"] == up for d in out) and _SYMBOL_RE.match(up):
        out.append({"symbol": up, "name": "Unverified symbol", "asset_class": classify(up), "valid": False})
    return out[:limit]
