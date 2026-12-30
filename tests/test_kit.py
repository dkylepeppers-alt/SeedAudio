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


def test_browser():
    sync_api = pytest.importorskip("playwright.sync_api")
    if not os.getenv("CHROMIUM"):
        with sync_api.sync_playwright() as p:
            if not Path(p.chromium.executable_path).exists():
                pytest.skip("Chromium is not installed. Run: uv run playwright install chromium")
    run("tests/browser.py")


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


def test_saved_key(monkeypatch, capsys):
    keyring = pytest.importorskip("keyring")
    monkeypatch.syspath_prepend(str(ROOT))
    import studio

    class Memory(keyring.backend.KeyringBackend):
        priority = 1
        name = "test memory"
        data = {}

        def get_password(self, service, user):
            return self.data.get((service, user))

        def set_password(self, service, user, password):
            self.data[service, user] = password

        def delete_password(self, service, user):
            del self.data[service, user]

    previous = keyring.get_keyring()
    keyring.set_keyring(Memory())
    try:
        monkeypatch.delenv("SPICY_API_KEY", raising=False)
        monkeypatch.setattr(sys.stdin, "isatty", lambda: True, raising=False)
        monkeypatch.setattr(studio.getpass, "getpass", lambda prompt: "saved-test-key")
        monkeypatch.setattr(studio.engine, "client", lambda key: key)
        studio.login()
        monkeypatch.setattr(studio.getpass, "getpass", lambda prompt: "typed-test-key")
        assert studio.auth() == "saved-test-key"
        monkeypatch.setenv("SPICY_API_KEY", "environment-key")
        assert studio.auth() == "environment-key"
        monkeypatch.delenv("SPICY_API_KEY")
        studio.logout()
        assert studio.auth() == "typed-test-key"
        assert "test-key" not in capsys.readouterr().out
    finally:
        keyring.set_keyring(previous)
