"""Read-only view of docs/ for the Omega console (GET /console). Never writes, never raises."""
from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path

from api.schemas import ConsoleInfo, VerifyReport, WaveStatus

MAX_BYTES = 200_000
VERDICT_MAX = 300
_ROOT = Path(__file__).resolve().parents[3]         # backend/api/services/console.py -> repo root

_LINK = re.compile(r"\[([^\]]*)\]\([^)]*\)")


def docs_dir() -> Path:
    return _ROOT / "docs"


def strip_md(text: str) -> str:
    t = _LINK.sub(r"\1", text)
    t = t.replace("**", "").replace("__", "").replace("`", "")
    t = re.sub(r"(?<!\w)\*(?!\s)|(?<!\s)\*(?!\w)", "", t)
    return re.sub(r"\s+", " ", t).strip()


def _read(path: Path) -> str:
    try:
        with path.open("rb") as f:
            return f.read(MAX_BYTES).decode("utf-8", errors="replace").lstrip("﻿")
    except OSError:
        return ""


def parse_waves(plan: str) -> list[WaveStatus]:
    """Rows of the `| Wave | Status | Gate |` table in PLAN.md (a missing cell becomes '')."""
    out: list[WaveStatus] = []
    in_table = False
    for line in plan.splitlines():
        s = line.strip()
        if not s.startswith("|"):
            if in_table:
                break
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if not in_table:
            if len(cells) >= 2 and cells[0].lower() == "wave" and cells[1].lower() == "status":
                in_table = True
            continue
        if set("".join(cells)) <= set("-: "):
            continue
        cells += [""] * (3 - len(cells))
        out.append(WaveStatus(wave=strip_md(cells[0]), status=strip_md(cells[1]), gate=strip_md(cells[2])))
    return out


def parse_next(plan: str) -> str | None:
    last = None
    for line in plan.splitlines():
        if "**NEXT:" in line:
            last = line
    if last is None:
        return None
    i = last.index("**NEXT:")
    return strip_md(last[i:]) or None


def parse_verdict(md: str) -> str | None:
    for line in md.splitlines():
        if "PASS" in line or "FAIL" in line:
            return strip_md(line.lstrip("# ").strip())[:VERDICT_MAX]
    return None


def count_decisions(md: str) -> int:
    return sum(1 for line in md.splitlines() if re.match(r"^\s*\|\s*\d+\s*\|", line))


def reports(vdir: Path) -> list[VerifyReport]:
    items = []
    try:
        for p in vdir.glob("*.md"):
            try:
                items.append((p.stat().st_mtime, p))
            except OSError:
                continue
    except OSError:
        return []
    items.sort(key=lambda t: (t[0], t[1].name), reverse=True)
    out = []
    for mtime, p in items:
        md = _read(p)
        out.append(VerifyReport(
            name=p.stem, modified=datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat(),
            verdict=parse_verdict(md), markdown=md))
    return out


def build_console() -> ConsoleInfo:
    try:
        d = docs_dir()
        plan = _read(d / "PLAN.md")
        return ConsoleInfo(
            waves=parse_waves(plan), next_step=parse_next(plan), reports=reports(d / "verify"),
            clarifications=_read(d / "CLARIFICATIONS.md"), lessons=_read(d / "LESSONS.md"),
            decisions=count_decisions(_read(d / "DECISIONS.md")))
    except Exception:  # noqa: BLE001 - the console is a convenience; it must never 500
        return ConsoleInfo(waves=[], next_step=None, reports=[], clarifications="", lessons="", decisions=0)
