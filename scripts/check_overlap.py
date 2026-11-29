"""Fail if two tasks in the same wave own the same file, one owns a parent dir of the
other's, or their glob patterns can match the same path.

Usage: backend\\.venv\\Scripts\\python.exe scripts/check_overlap.py docs/plans/wave1.json
(Works on Python 3.8+.)
"""
from __future__ import annotations

import json
import sys
from pathlib import PurePosixPath

GLOB_CHARS = set("*?[")


def clean(p: str) -> str:
    p = p.replace("\\", "/").rstrip("/")
    if p.endswith("/**"):
        p = p[:-3]
    return p


def _segments(p: str) -> list:
    """Segments of a pattern, where a trailing literal (a file or directory) owns
    everything below it, so it gets an implicit trailing `**`."""
    raw = p.replace("\\", "/").strip("/")
    segs = [x for x in raw.split("/") if x not in ("", ".")]
    if not segs or segs[-1] == "**" or not (GLOB_CHARS & set(segs[-1])):
        if not segs or segs[-1] != "**":
            segs.append("**")
    return segs


def _seg_meet(p: str, q: str) -> bool:
    """True if some single path segment matches both glob segments (* and ?)."""
    from functools import lru_cache

    @lru_cache(maxsize=None)
    def f(i: int, j: int) -> bool:
        if i == len(p) and j == len(q):
            return True
        if i < len(p) and p[i] == "*" and (f(i + 1, j) or (j < len(q) and f(i, j + 1))):
            return True
        if j < len(q) and q[j] == "*" and (f(i, j + 1) or (i < len(p) and f(i + 1, j))):
            return True
        if i == len(p) or j == len(q) or p[i] == "*" or q[j] == "*":
            return False
        if p[i] in "?[" or q[j] in "?[" or p[i] == q[j]:
            return f(i + 1, j + 1)
        return False

    return f(0, 0)


def overlaps(a: str, b: str) -> bool:
    """Can some path match both patterns? `**` matches zero or more segments."""
    sa, sb = _segments(a), _segments(b)
    from functools import lru_cache

    @lru_cache(maxsize=None)
    def g(i: int, j: int) -> bool:
        if i == len(sa) and j == len(sb):
            return True
        if i < len(sa) and sa[i] == "**" and (g(i + 1, j) or (j < len(sb) and g(i, j + 1))):
            return True
        if j < len(sb) and sb[j] == "**" and (g(i, j + 1) or (i < len(sa) and g(i + 1, j))):
            return True
        if i == len(sa) or j == len(sb) or sa[i] == "**" or sb[j] == "**":
            return False
        return _seg_meet(sa[i], sb[j]) and g(i + 1, j + 1)

    return g(0, 0)


def main(path: str) -> int:
    with open(path, encoding="utf-8") as f:
        plan = json.load(f)
    bad = []
    for wave in plan["waves"]:
        tasks = wave.get("tasks")
        if not isinstance(tasks, list):
            print("NOTE: wave %s skipped: 'tasks' is not a list" % wave.get("wave"))
            continue
        tasks = [t for t in tasks if isinstance(t, dict)]
        for t in tasks:
            for k in ("id", "owns", "verify"):
                if k not in t:
                    bad.append("wave %s: task missing '%s': %s" % (wave["wave"], k, t.get("id")))
        for i, t1 in enumerate(tasks):
            for t2 in tasks[i + 1:]:
                for f1 in t1.get("owns", []):
                    for f2 in t2.get("owns", []):
                        if overlaps(f1, f2):
                            bad.append("wave %s: %s and %s overlap on %s / %s"
                                       % (wave["wave"], t1["id"], t2["id"], f1, f2))
    for b in bad:
        print("FAIL", b)
    if not bad:
        print("OK: no ownership overlap")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
