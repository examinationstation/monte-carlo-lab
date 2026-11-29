"""Exceptions raised by the data layer.

Hierarchy:
    DataError                      invalid frame / generic data failure (HTTP 422)
      NoData                       no rows in range / unknown symbol (HTTP 404)
      InvalidRequest               caller mistake (start > end, unknown source name)
      SourceUnavailable            a source cannot be used (missing key, unsupported asset class)
        UpstreamError              transient upstream failure (network, rate limit) after retries
RetryableSourceError (not a DataError) is internal: fetchers raise it, the loader retries it.
"""
from __future__ import annotations


class DataError(Exception):
    """The requested data could not be produced (no rows, bad prices, unusable range)."""


class NoData(DataError):
    """The source answered but there is nothing in the range (maps to HTTP 404; other plain
    DataErrors such as "fewer than 2 rows" or bad prices are caller/data problems, HTTP 422)."""


class InvalidRequest(DataError):
    """The caller asked for something invalid (start after end, unknown source name)."""


class SourceUnavailable(DataError):
    """A source cannot be used at all (missing API key, unsupported asset class, library missing)."""


class UpstreamError(SourceUnavailable):
    """A source failed for network / transient reasons even after retries."""


class RetryableSourceError(Exception):
    """Transient failure inside a fetcher (network, rate limit, empty reply). Retried with backoff."""
