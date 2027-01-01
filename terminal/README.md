# Seed Audiobook Kit

The command-line kit that came before the phone app. It is kept as it was and is not in use. The app shares nothing with it, and the two keep separate projects.

Start with [START-HERE.md](START-HERE.md). [AGENTS.md](AGENTS.md) guides an AI model that produces an audiobook with it.

If you change it:

- **`tools/engine.py`**: approving a pilot records this file's hash, so any edit makes the runner reject pilots approved earlier.
- **`MODEL-HANDOFF.md`**: holds full copies of `AGENTS.md`, `docs/PLAN.md`, both skills, their references and the Signal example. Update the copy with the original.
- **Voices**: `tools/voices.json`, `Casting.html` and `MODEL-HANDOFF.md` list the same ones.
- **Dependencies**: only the Python standard library, curl and FFmpeg.

`tests/smoke.py` and `tests/browser.py` check it, and the tests fail if the copies drift apart.
