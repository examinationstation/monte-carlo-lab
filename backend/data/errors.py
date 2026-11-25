"""Exceptions raised by the data layer.

Hierarchy:
    DataError                      no data in range / invalid frame / generic data failure
      InvalidRequest               caller mistake (start > end, unknown source name)
      SourceUnavailable            a source cannot be used (missing key, unsupported asset class)
        UpstreamError              transient upstream failure (network, rate limit) after retries
RetryableSourceError (not a DataError) is internal: fetchers raise it, the loader retries it.
"""
from __future__ import annotations


class DataError(Exception):
    """The requested data could not be produced (no rows, bad prices, unusable range)."""


class InvalidRequest(DataError):
    """The caller asked for something invalid (start after end, unknown source name)."""


class SourceUnavailable(DataError):
    """A source cannot be used at all (missing API key, unsupported asset class, library missing)."""


class UpstreamError(SourceUnavailable):
    """A source failed for network / transient reasons even after retries."""


class RetryableSourceError(Exception):
    """Transient failure inside a fetcher (network, rate limit, empty reply). Retried with backoff."""
