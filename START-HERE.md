# Seed Audiobook Kit • 1.0

Make a full-cast audiobook from an existing manuscript. Keep one cast for the book, audition a short passage, then reuse the approved performances when you render each chapter.

**First move** — Open Casting.html in Chrome or another full browser. It plays 84 embedded English voice demos offline. No account, package installation or network call is needed for casting.

## Give it to a model

If the model can open files and run commands, give it this folder and your manuscript. The following is an editable starting prompt.

```text
Read AGENTS.md and START-HERE.md. Use the bundled workflow for an unabridged full-cast audiobook. Inspect existing book files before creating anything. Preserve my exact manuscript and keep my previously approved voices. Build the role list and shortlists, give me a cast file I can open in Casting.html, and write a validated plan with individual delivery instructions. Select a continuous pilot. Use my authorized price limit for any paid generation. After approval reuse the pilot, complete the chapter, check the audio and deliver MP3 and WAV. Keep the project ready for the next chapter.
```

If the model only accepts text, upload MODEL-HANDOFF.md and your source, plus the existing cast and pronunciation map when applicable. Ask for the JSON files. A model without a shell can direct the production. A runner with the requirements below performs the actual API calls and audio work. The language model is interchangeable. This renderer targets SpicyAPI's Seed TTS 3.0 service.

## Set up the runner

Use Python 3.10+, curl and FFmpeg with libmp3lame, ebur128 and alimiter. The core tools use the Python standard library. In Termux, use the normal Termux shell and keep the working kit under your home folder. Grant shared storage access once if you use Downloads.

```bash
pkg install python curl ffmpeg git
termux-setup-storage
git clone https://github.com/dkylepeppers-alt/SeedAudio.git ~/SeedAudio
cd ~/SeedAudio
python studio.py doctor
python tests/smoke.py
```

On Linux, macOS or Windows clone the repository and open a terminal in its folder. Ensure Python, curl and FFmpeg are on PATH. Use python3 or py in place of python as appropriate. Use a local private working folder. Run doctor and the smoke test above. The test uses generated tones and simulated API responses in a temporary directory. It does not generate speech or incur charges.

## First book

1. Run init from the kit folder. Replace the example source path with your own UTF-8 plain text file. The source is copied and the original is left intact.
2. Open Casting.html. Open **Cast & backup**, select **Name book**, add roles, shortlist stars, compare playback and assign voices. Use **Export cast** and save cast.json in the book folder, replacing only the blank template. For a model-created shortlist, import the JSON first. Browser storage is a convenience. Back up each book before changing projects.
3. Run draft for a starting split if you do not already have a model-written plan. Give the model docs/PLAN.md and the relevant files. It fills in speakers, directions, tags, timing and pilot IDs. Leave the original source punctuation intact. Check compiles the resolved requests without contacting the API.

```bash
python studio.py init books/Book/01 --source manuscript.txt
python studio.py draft books/Book/01
# Save the completed plan as books/Book/01/plan.json and cast as books/Book/cast.json.
python studio.py check books/Book/01
```

For a quick offline example, run the following. The last command creates a pilot page. Opening it does not submit jobs.

```bash
python studio.py check examples/Signal/01
python studio.py web examples/Signal/01
```

## Pilot and chapter

Save your key once with the login command described in README.md, or enter it when asked. Quoting sends the selected input to the service. Render is the paid operation. It shows the maximum and asks once per batch when running interactively. In unattended mode the runner needs an explicit --max-usd amount within the budget you authorized. The quote command is optional because render obtains missing quotes.

```bash
python studio.py quote books/Book/01 --pilot
python studio.py render books/Book/01 --pilot
python studio.py mix books/Book/01 --pilot
```

Listen to the pilot MP3 in the chapter's exports folder. Revise any weak lines and repeat render and mix for the pilot. Existing accepted jobs are reused. After approval run the following.

```bash
python studio.py approve books/Book/01
python studio.py quote books/Book/01
python studio.py render books/Book/01
python studio.py status books/Book/01
python studio.py mix books/Book/01
```

Look in books/Book/01/exports for **01-chapter.mp3** for listening, **01-chapter.wav** for the lossless master and **01-chapter.json** for the timeline. Keep the jobs directory for recovery and changes. Copy the MP3 to phone storage if needed.

```bash
cp books/Book/01/exports/01-chapter.mp3 ~/storage/downloads/
```

For Chapter 2, use init books/Book/02 with the new source. The existing book cast and pronunciation map stay in place. Import the current cast before adding any new speaking roles. Copy templates/CONTINUITY.md into the book folder and keep it current for the next model.

## Kit map

| Item | Use |
| --- | --- |
| README.md | Overview, requirements and command list |
| AGENTS.md | Operating instructions for a model with project access |
| MODEL-HANDOFF.md | Self-contained directing guide, skill text, tag reference, sample plan and voice catalog for text-only models |
| Casting.html | Offline casting, shortlist and backup tool |
| studio.py and tools/ | Plan validator, request compiler, pilot builder, job runner, mixer and shortlist sampler |
| skills/ | Two portable skill folders including their references, assets and checker where supplied |
| templates/ | Blank cast, pronunciation, plan and continuity files |
| examples/Signal/ | Independent three-voice test fixture, separate from new books |
| docs/PLAN.md | Field definitions and direction rules |
| docs/RUNNER.md | Browser pilot, estimates, retries, repairs and technical checks |
| tests/ | Offline tests and optional browser integration test |
| CONTRIBUTING.md | Development setup and what to keep in sync when changing the kit |
