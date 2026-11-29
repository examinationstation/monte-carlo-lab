import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from check_overlap import main, overlaps  # noqa: E402


def test_double_star_middle_zero_dirs():
    assert overlaps("a/**/x.ts", "a/x.ts")


def test_double_star_vs_subtree():
    assert overlaps("a/**/x.ts", "a/y/**")


def test_ts_vs_tsx_disjoint():
    assert not overlaps("a/*.ts", "a/*.tsx")
    assert not overlaps("a/x*.ts", "a/y*.ts")


def test_dirs_and_files():
    assert overlaps("a/b", "a/b/c.py")
    assert overlaps("a/**", "a/b/c.py")
    assert not overlaps("a/b", "a/c")
    assert overlaps("src/*.ts", "src/x.ts")


def test_string_tasks_skipped(tmp_path, capsys):
    plan = {"waves": [{"wave": "B", "tasks": "see below"},
                      {"wave": "C", "tasks": [{"id": "1", "owns": ["a/x"], "verify": "v"},
                                              {"id": "2", "owns": ["b/x"], "verify": "v"}]}]}
    f = tmp_path / "p.json"
    f.write_text(json.dumps(plan), encoding="utf-8")
    assert main(str(f)) == 0
    assert "skipped" in capsys.readouterr().out
