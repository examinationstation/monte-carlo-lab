"""GET /console: parses docs/ read-only; missing files give empty values, never 500."""
from __future__ import annotations

import os

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.routes import console as console_routes
from api.schemas import ConsoleInfo
from api.services import console as svc

PLAN = """# PLAN

## Status

| Wave | Status | Gate |
|---|---|---|
| 0 Orient | **DONE** 2026-11-24 | env + `scaffold` builds |
| 1 [Risk](x.md) first | **DONE**. Thin e2e | SPY -> fan chart |
| 2 Engines | **IN PROGRESS** | |
| 3 Short |

## Other

| a | b |
|---|---|
| not | a wave |

  - **NEXT: old step.**
  - **NEXT: Wave 5 (UI).** Read `docs/verify/wave4.md` first.
"""


@pytest.fixture()
def docs(tmp_path, monkeypatch):
    d = tmp_path / "docs"
    (d / "verify").mkdir(parents=True)
    monkeypatch.setattr(svc, "docs_dir", lambda: d)
    return d


@pytest.fixture()
def client():
    app = FastAPI()
    app.include_router(console_routes.router)
    return TestClient(app)


def test_parse_everything(docs, client):
    (docs / "PLAN.md").write_text(PLAN, encoding="utf-8")
    old, new = docs / "verify" / "wave1.md", docs / "verify" / "wave2.md"
    old.write_text("# W1\nall fine\n## Verdict: PASS (ok)\n", encoding="utf-8")
    new.write_text("# W2\nVerdict: FAIL on x\n", encoding="utf-8")
    os.utime(old, (1_000_000, 1_000_000))
    os.utime(new, (2_000_000, 2_000_000))
    (docs / "CLARIFICATIONS.md").write_text("Q1?", encoding="utf-8")
    (docs / "LESSONS.md").write_text("- lesson", encoding="utf-8")
    (docs / "DECISIONS.md").write_text("| # | D |\n|---|---|\n| 1 | a |\n| 2 | b |\n| 10 | c |\n", encoding="utf-8")
    r = client.get("/console")
    assert r.status_code == 200
    c = ConsoleInfo.model_validate(r.json())
    assert [(w.wave, w.status, w.gate) for w in c.waves] == [
        ("0 Orient", "DONE 2026-11-24", "env + scaffold builds"),
        ("1 Risk first", "DONE. Thin e2e", "SPY -> fan chart"),
        ("2 Engines", "IN PROGRESS", ""),
        ("3 Short", "", ""),
    ]
    assert c.next_step == "NEXT: Wave 5 (UI). Read docs/verify/wave4.md first."
    assert [x.name for x in c.reports] == ["wave2", "wave1"]            # newest first
    assert c.reports[0].verdict == "Verdict: FAIL on x"
    assert c.reports[1].verdict == "Verdict: PASS (ok)"
    assert c.reports[1].modified.startswith("1970-01-12") and c.reports[1].markdown.startswith("# W1")
    assert c.clarifications == "Q1?" and c.lessons == "- lesson" and c.decisions == 3


def test_missing_docs_gives_empty_not_500(tmp_path, monkeypatch, client):
    monkeypatch.setattr(svc, "docs_dir", lambda: tmp_path / "nope")
    r = client.get("/console")
    assert r.status_code == 200
    assert r.json() == {"waves": [], "next_step": None, "reports": [], "clarifications": "",
                        "lessons": "", "decisions": 0}


def test_report_without_verdict_and_size_cap(docs, client):
    (docs / "verify" / "big.md").write_text("x" * 300_000, encoding="utf-8")
    (docs / "LESSONS.md").write_bytes(b"\xff\xfe bad bytes " + b"y" * 300_000)
    c = ConsoleInfo.model_validate(client.get("/console").json())
    assert c.reports[0].verdict is None and len(c.reports[0].markdown) == svc.MAX_BYTES
    assert len(c.lessons) <= svc.MAX_BYTES


def test_unexpected_error_does_not_500(monkeypatch, client):
    def boom():
        raise RuntimeError("boom")

    monkeypatch.setattr(svc, "docs_dir", boom)
    assert client.get("/console").status_code == 200


def test_real_repo_docs_and_main_mounts_it():
    from api.main import app

    r = TestClient(app).get("/console")
    assert r.status_code == 200
    info = ConsoleInfo.model_validate(r.json())
    assert len(info.waves) >= 7 and info.decisions > 5 and info.next_step.startswith("NEXT:")
    assert any(w.wave.startswith("5") for w in info.waves) and info.reports
