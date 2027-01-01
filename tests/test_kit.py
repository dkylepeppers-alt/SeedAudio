"""Pytest entry point: runs the standalone checks, and catches drift between copies and guides that name what is gone."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT / "terminal"
HANDOFF_PARTS = [
    "AGENTS.md",
    "docs/PLAN.md",
    "skills/seed-tts-script-writer/SKILL.md",
    "skills/seed-tts-script-writer/references/tags.md",
    "skills/seed-tts-script-writer/references/scenes.md",
    "skills/seedtts30-pe/SKILL.md",
    "examples/Signal/cast.json",
    "examples/Signal/pronunciation.json",
    "examples/Signal/01/source.txt",
    "examples/Signal/01/plan.json",
]


def read(name):
    return (KIT / name).read_text(encoding="utf-8")


def run(script):
    result = subprocess.run([sys.executable, str(ROOT / script)], capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr


def test_smoke():
    run("terminal/tests/smoke.py")


@pytest.mark.parametrize("script", ["tests/app.py", "tests/guards.py", "tests/library.py", "tests/promises.py", "tests/updates.py", "terminal/tests/browser.py"])
def test_in_browser(script):
    sync_api = pytest.importorskip("playwright.sync_api")
    if not os.getenv("CHROMIUM"):
        with sync_api.sync_playwright() as p:
            if not Path(p.chromium.executable_path).exists():
                pytest.skip("Chromium is not installed. Run: uv run playwright install chromium")
    run(script)


@pytest.mark.parametrize("name", HANDOFF_PARTS)
def test_handoff_contains_current(name):
    assert read(name).strip() in read("MODEL-HANDOFF.md"), f"Copy the new {name} into MODEL-HANDOFF.md"


def test_voice_catalogs_match():
    voices = json.loads(read("tools/voices.json"))
    embedded = json.loads(re.search(r"const voices=(.*?);\n", read("Casting.html"))[1])
    assert [{k: v[k] for k in voices[0]} for v in embedded] == voices
    handoff = read("MODEL-HANDOFF.md")
    for v in voices:
        row = " | ".join(v[k] for k in ("id", "name", "sex", "accent", "kind", "note"))
        assert f"| {row} |" in handoff


def test_guide_names_what_exists():
    """The guide is only useful while the functions and files it points at are there."""
    guide = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
    code = "".join(p.read_text(encoding="utf-8") for p in (ROOT / "app").glob("*.js"))
    for name in re.findall(r"`([^`]+)`", guide):
        if "/" in name or "." in name:
            assert any((base / name).exists() for base in (ROOT, ROOT / "app")), f"AGENTS.md names {name}"
        else:
            assert re.search(rf"\b{re.escape(name)}\b", code), f"AGENTS.md names {name}"
