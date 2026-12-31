# Contributing

Every change serves the [mission](MISSION.md). Check yours against its development standard before you open a pull request.

Development uses [uv](https://docs.astral.sh/uv/). You also need curl and FFmpeg.

```bash
uv sync
uv run playwright install chromium
uv run ruff check
uv run pytest
```

The tests use generated tones and simulated API responses. They need no key and cost nothing. The browser test is skipped when Chromium is missing. To use an existing browser, set `CHROMIUM` to its executable.

`python tests/smoke.py` runs the core test with no packages installed.

## The phone app

`app/` is plain HTML, CSS and JavaScript with no bundler. `tools/build_app.py` adds the voice demos, voice catalog and tag list, then writes `_site/`.

```bash
uv run python tools/build_app.py
uv run python -m http.server -d _site
```

Open <http://localhost:8000>. `uv run python tests/app.py shots` runs the full flow and saves phone-sized screenshots in an existing `shots` folder. `tests/library.py` does the same for whole books, listening, sounds and backups, and `tests/updates.py` for saving after a restart and installing updates. Merges to `main` publish the app through GitHub Pages.

To try the app on real Android, with its keyboard, back button, folder screen and permissions, start the emulated phone and walk through it:

```bash
tools/phone.sh install          # about 2.9 GB, once
tools/phone.sh start            # in the background: up to 25 minutes without KVM
uv run python tests/phone.py shots
tools/phone.sh stop
```

It needs x86-64 Linux, 6 GB of memory and 12 GB of disk. It is too slow for CI, so run it before calling a change to saving, input or navigation complete.

`app/vendor/lamejs.js` is [@breezystack/lamejs](https://www.npmjs.com/package/@breezystack/lamejs) 1.2.7, copied unchanged. `app/fonts/` holds [Newsreader](https://www.npmjs.com/package/@fontsource-variable/newsreader) 6.0.2 and [Figtree](https://www.npmjs.com/package/@fontsource-variable/figtree) 6.0.0, Latin only, under the SIL Open Font License.

## Before you change something

- **`tools/engine.py`**: approving a pilot records this file's hash. Any edit, even formatting, makes the runner reject pilots approved earlier.
- **`MODEL-HANDOFF.md`**: it contains full copies of `AGENTS.md`, `docs/PLAN.md`, both skills, their references and the Signal example. Update the copy along with the original.
- **Voices**: the catalog appears in `tools/voices.json`, `Casting.html` and `MODEL-HANDOFF.md`. Keep all three the same.
- **Tags**: the checker reads its vocabulary from the four code blocks in `skills/seed-tts-script-writer/references/tags.md`.
- **Runtime dependencies**: keep `studio.py` and `tools/` on the Python standard library.

The tests fail if the handoff or voice catalogs drift apart.
