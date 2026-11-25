"""Backtest suite (Wave 4). Submodules are imported explicitly by callers; this package init
deliberately imports nothing so parallel builders never break each other."""
from __future__ import annotations


class Cancelled(Exception):
    """Raised by long-running backtest loops when the user's cancel() callback returns True."""


__all__ = ["Cancelled"]
