"""Pytest entry point: runs the standalone checks and catches drift between copies."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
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
    return (ROOT / name).read_text(encoding="utf-8")


def run(script):
    result = subprocess.run([sys.executable, str(ROOT / script)], capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr


def test_smoke():
    run("tests/smoke.py")


@pytest.mark.parametrize("script", ["tests/browser.py", "tests/app.py", "tests/library.py", "tests/updates.py"])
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
