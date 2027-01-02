# Contributing

Every change serves the [mission](MISSION.md). [AGENTS.md](AGENTS.md) says what must never break, which places belong together and what has been decided.

The app in `app/` is plain HTML, CSS and JavaScript with no bundler. `tools/build_app.py` copies it to `_site/` and stamps the version that phones look for.

Development uses [uv](https://docs.astral.sh/uv/).

```bash
uv sync
uv run playwright install chromium
uv run python tools/build_app.py
uv run python -m http.server -d _site
```

Open <http://localhost:8000>.

## Tests

```bash
uv run ruff check
uv run pytest
```

The tests use generated tones and simulated services. They need no key and cost nothing. To use an existing browser, set `CHROMIUM` to its executable. Each also runs by itself, and saves phone-sized screenshots when you name an existing folder, such as `uv run python tests/app.py shots`.

| File | Covers |
| --- | --- |
| `tests/app.py` | The full flow from text to recording, with every service |
| `tests/guards.py` | What protects work, time and money: two tabs, full phones, missing files, unknown prices. One check each, which you can run by name |
| `tests/library.py` | Whole books, listening, sounds and backups |
| `tests/promises.py` | The author's words, double charges, saving to Downloads, chat apps, large text |
| `tests/updates.py` | Saving after a restart and installing updates |
| `terminal/tests/` | The old command-line kit. Needs curl and FFmpeg |

A merge to `main` is published to phones at once when exactly the same files already passed on their pull request. Otherwise it is published once the tests pass there.

## Included files

`app/vendor/lamejs.js` is [@breezystack/lamejs](https://www.npmjs.com/package/@breezystack/lamejs) 1.2.7, copied unchanged. `app/fonts/` holds [Newsreader](https://www.npmjs.com/package/@fontsource-variable/newsreader) 6.0.2 and [Figtree](https://www.npmjs.com/package/@fontsource-variable/figtree) 6.0.0, Latin only, under the SIL Open Font License.
