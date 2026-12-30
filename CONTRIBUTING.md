# Contributing

Development uses [uv](https://docs.astral.sh/uv/). You also need curl and FFmpeg.

```bash
uv sync
uv run playwright install chromium
uv run ruff check
uv run pytest
```

The tests use generated tones and simulated API responses. They need no key and cost nothing. The browser test is skipped when Chromium is missing. To use an existing browser, set `CHROMIUM` to its executable.

`python tests/smoke.py` runs the core test with no packages installed.

## Before you change something

- **`tools/engine.py`**: approving a pilot records this file's hash. Any edit, even formatting, makes the runner reject pilots approved earlier.
- **`MODEL-HANDOFF.md`**: it contains full copies of `AGENTS.md`, `docs/PLAN.md`, both skills, their references and the Signal example. Update the copy along with the original.
- **Voices**: the catalog appears in `tools/voices.json`, `Casting.html` and `MODEL-HANDOFF.md`. Keep all three the same.
- **Tags**: the checker reads its vocabulary from the four code blocks in `skills/seed-tts-script-writer/references/tags.md`.
- **Runtime dependencies**: keep `studio.py` and `tools/` on the Python standard library.

The tests fail if the handoff or voice catalogs drift apart.
