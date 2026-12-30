# Seed Audiobook Kit

[![CI](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml/badge.svg)](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml)

Turn a manuscript into a full-cast audiobook with ByteDance Seed TTS 3.0, rendered through [SpicyAPI](https://spicyapi.ai/models/seed-speech-3-0).

- **Cast** from 84 English voice demos that play offline in your browser.
- **Plan** each line's speaker, delivery and timing, checked word for word against the manuscript.
- **Pilot** a short passage and lock it once you approve the performance.
- **Render** the chapter under a price ceiling, resuming after interruptions without paying twice for finished takes.
- **Mix** to a WAV master, a 192 kbps MP3 and a timeline.

An AI model can direct the production, or you can write the plan yourself.

## Requirements

- Python 3.10 or later. The runner has no Python package dependencies.
- `curl` and FFmpeg (with `libmp3lame`) on your PATH.
- A SpicyAPI key, only for quotes, renders and fetches.

| System | Install |
| --- | --- |
| Debian or Ubuntu | `sudo apt install python3 curl ffmpeg` |
| macOS | `brew install python ffmpeg` |
| Windows | `winget install Python.Python.3.13 Gyan.FFmpeg` |
| Termux | `pkg install python curl ffmpeg git` |

## Quick start

Use `python3` or `py` if that is how Python is named on your system.

```bash
git clone https://github.com/dkylepeppers-alt/SeedAudio.git
cd SeedAudio
python studio.py doctor                  # Check the tools
python studio.py check examples/Signal/01  # Validate the sample chapter
```

Those commands are free and offline. Open `Casting.html` in a browser to hear the voices.

To start your own book:

```bash
python studio.py init books/MyBook/01 --source manuscript.txt
python studio.py draft books/MyBook/01
```

Then assign voices, finish the plan and render a pilot by following [START-HERE.md](START-HERE.md). Everything under `books/` is ignored by Git, so back up your books separately.

## Working with an AI model

- **Can open files and run commands:** open this folder in it. `AGENTS.md` holds the instructions, and `CLAUDE.md` imports them for Claude Code. Both skills are linked into `.claude/skills` and `.agents/skills`.
- **Text only:** upload [MODEL-HANDOFF.md](MODEL-HANDOFF.md) with your manuscript and ask for the JSON files.

## Commands

Run as `python studio.py <command> <chapter>`.

| Command | Use | Contacts the API |
| --- | --- | --- |
| `doctor` | Check Python, curl and FFmpeg. Takes no chapter. | No |
| `init` | Create a chapter folder | No |
| `draft` | Split the manuscript into a starting plan | No |
| `check` | Validate the source, cast, plan and cues | No |
| `web` | Build a browser page for the pilot | No |
| `quote` | Get the maximum price | Yes, free |
| `render` | Submit takes and download them | Yes, **paid** |
| `fetch` | Download takes already submitted | Yes, free |
| `import-jobs` | Attach jobs from a browser pilot | No |
| `status` | Report progress and cost from saved state | No |
| `mix` | Assemble the WAV, MP3 and timeline | No |
| `approve` | Lock the pilot | No |

## Layout

```text
studio.py            Command-line runner
Casting.html         Offline casting room with embedded voice demos
START-HERE.md        Walkthrough from manuscript to finished chapter
AGENTS.md            Operating instructions for AI models
MODEL-HANDOFF.md     Single-file version for text-only models
docs/PLAN.md         Cast, plan and direction reference
docs/RUNNER.md       Recovery, repairs and audio details
skills/              Script-writing and tag-enhancement skills
templates/           Blank book files
examples/Signal/     Sample three-voice chapter
tools/               Audio engine, voice catalog, pilot page, demo reel
tests/               Offline tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to change the kit itself.
