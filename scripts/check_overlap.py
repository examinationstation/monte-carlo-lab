"""Fail if two tasks in the same wave own the same file, one owns a parent dir of the
other's, or their glob patterns can match the same path.

Usage: backend\\.venv\\Scripts\\python.exe scripts/check_overlap.py docs/plans/wave1.json
(Works on Python 3.8+.)
"""
from __future__ import annotations

import fnmatch
import json
import sys
from pathlib import PurePosixPath

GLOB_CHARS = set("*?[")


def clean(p: str) -> str:
    p = p.replace("\\", "/").rstrip("/")
    if p.endswith("/**"):
        p = p[:-3]
    return p


def static_prefix(p: str) -> PurePosixPath:
    parts = []
    for part in PurePosixPath(p).parts:
        if GLOB_CHARS & set(part):
            break
        parts.append(part)
    return PurePosixPath(*parts) if parts else PurePosixPath(".")


def overlaps(a: str, b: str) -> bool:
    a, b = clean(a), clean(b)
    ga, gb = bool(GLOB_CHARS & set(a)), bool(GLOB_CHARS & set(b))
    if not ga and not gb:
        pa, pb = PurePosixPath(a), PurePosixPath(b)
        return pa == pb or pa in pb.parents or pb in pa.parents
    if ga and not gb:
        return fnmatch.fnmatch(b, a) or PurePosixPath(b) in static_prefix(a).parents or PurePosixPath(b) == static_prefix(a)
    if gb and not ga:
        return overlaps(b, a)
    # both globs: conservative - overlap if static prefixes nest
    sa, sb = static_prefix(a), static_prefix(b)
    return sa == sb or sa in sb.parents or sb in sa.parents


def main(path: str) -> int:
    with open(path, encoding="utf-8") as f:
        plan = json.load(f)
    bad = []
    for wave in plan["waves"]:
        tasks = wave["tasks"]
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
