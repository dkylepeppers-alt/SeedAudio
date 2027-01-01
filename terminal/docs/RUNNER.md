# Production and recovery

## Casting and pilot options

Use tools/voices.json to search and build shortlists without loading the embedded MP3s into an LLM's context. The casting tool imports and exports the same cast shape that the CLI reads. Star candidates per role, press Play in order, release a selected voice to reassign it or remove an obsolete role. Replacing a cast import replaces the active browser list. The export is the book's durable copy.

To make a shareable MP3 reel from the built-in previews, use a new output filename and the exact role name. The assigned voice plays first, followed by the other starred voices. A matching cue text file gives playback times and IDs.

```bash
python tools/reel.py examples/Signal/cast.json Keeper Keeper.mp3
```

The default pilot path is the CLI, which reuses exactly the same processed clips and timings as the chapter. The optional browser path lets you audition on a phone before generating the remaining takes. Use it in place of the initial CLI render. Generate a page from a checked plan before any pilot jobs exist.

```bash
python studio.py web books/Book/01
```

Open the generated pilot.html in one full browser tab. It contains the selected passage and instructions. The key field is local to that page session. Use Get free quote, then Render if the total is acceptable. If a signed download cannot be fetched by the browser, use the row's manual file picker. Keep the page open. Use Save pilot WAV and **Save take sheet**. That sheet contains job records. Changes to text or instructions in the browser must first be mirrored in the chapter plan. The CLI checks the exact request before attaching any jobs.

```bash
python studio.py import-jobs books/Book/01 --sheet Pilot-Takes.json
python studio.py fetch books/Book/01 --pilot
python studio.py mix books/Book/01 --pilot
```

Audition the CLI mix before approval. The browser has a separate lightweight mixer, so the preview levels can differ. The CLI reuses the original synthesis jobs. Import does not read the preview WAV. If tasks have expired, keep local originals and inspect the task log before starting over. Do not start a second render in another tab or the CLI while browser jobs are active.

## Batch behavior

- The chapter runner sends only per-take model input to the fixed service. Media downloads use separate HTTPS requests with no API authorization header. State files contain task records and quotes. Protect them along with manuscript, audio and requests. Keep one runner active per chapter and keep all state together.
- Live quotes use decimal USD. A render ceiling covers all new or unresolved submissions in that invocation, including holds that may have already been placed. A subsequent invocation has its own ceiling. For a book budget, deduct prior spending using each chapter's report. If quotes expire before submission, the CLI renews them and stops on a price increase over the individual allowance. The provider can reject a stale quote. A new quote must be checked before resubmitting. Never silently increase the approved limit.
- Paid tools run only when requested. Example for a batch explicitly authorized up to one dollar, using two workers.

```bash
python studio.py render books/Book/01 --max-usd 1.00 --workers 2
```

- After interruption, run status then fetch with the original key. Render again to cover unsubmitted work. Check the current maximum. The local state is saved before submitting. A lost response is retried with the original request and idempotency key. Automatic retries for uncertain jobs stop after 23 hours. Investigate uncertain or terminal jobs in the provider console. A 40901 clears a rejected quote for renewal. Do not delete the job ledger or increment a version to bypass an unknown charge.
- If a process crashed and left .studio-lock, first verify the runner is no longer active, then remove that empty directory. A locked pilot protects its exact role selection, requests, original hashes, gaps, trims and processing version. If you approve a later change to the pilot, archive approved.json and the earlier exports before editing. Re-mix, listen and approve again.
- For a failed or expired job, inspect the error first. For a confirmed retake, increment version on the affected row only. Changing the instructions, voice, text or version automatically creates a distinct revision directory for that ID. Changing only gap_ms or gain_db is local. An edited role affects every take assigned to that role. The chapter report includes prior revisions in the all-settled total. Unsettled prices are not final. Fetch again to refresh them.

```bash
python studio.py status books/Book/01
python studio.py fetch books/Book/01
python studio.py quote books/Book/01 --only t0010,t0012
python studio.py render books/Book/01 --only t0010,t0012
python studio.py mix books/Book/01
```

## Audio quality

The CLI accepts 24 kHz mono 16-bit PCM WAVE. It checks headers and complete samples, flags near silence and rejects missing takes. Edge trimming retains about 45 ms at the head and 65 ms at the tail when available. A high-pass filter, short fades, per-take loudness gain near −19.5 LUFS, whisper offset and peak limiting keep changes of speaker controlled. These are mix settings, not a guarantee of final platform loudness compliance. The chapter gets half a second of room at each end plus the planned gaps. The cached pilot clips are checked against the approved hashes. The mixer verifies each clip against the assembled PCM, encodes the MP3 at 192 kbps and decodes both exports to check integrity. The MP3 encoder uses 48 kHz for bitrate compatibility. The master stays at the original 24 kHz.

For a listening pass use the seconds in the timeline. Check scene entries, fast attributions, the first instance of each voice, rare words, whispers, amounts, pauses and the last sentence. Compare voice identity and accent against the approved exchange. Check for skipped, repeated or misread words by ear. A source match does not prove pronunciation. The timeline exposes measured take duration, trim amounts, original loudness, applied gain and hashes. Save review notes by stable ID. A local meter check is available with FFmpeg.

```bash
ffmpeg -hide_banner -i books/Book/01/exports/01-chapter.wav -af ebur128=peak=true -f null -
```

## Scope and references

The browser catalog is a curated snapshot of English voice previews from the public BytePlus voice list matched to SpicyAPI IDs. The labels are for casting. The API identifier is authoritative. Playback is offline. A preview demonstrates a base voice, while the pilot tests performance with the actual script. The included text skills are the installed copies. They can be read directly without registering them. A host with compatible skill support can install each folder with SKILL.md at its root. Host-specific metadata is optional for manual use. This package contains no provider runtime or language model.

- [Seed TTS 3.0 model](https://spicyapi.ai/models/seed-speech-3-0)
- [BytePlus voice catalog](https://docs.byteplus.com/en/docs/byteplusvoice/voicelist-3-0)
- [Key scope](https://docs.spicyapi.ai/docs/authentication)
- [Quotes](https://docs.spicyapi.ai/docs/quotes-and-compatibility)
- [Task lifecycle](https://docs.spicyapi.ai/docs/tasks)
- [Retry and replay behavior](https://docs.spicyapi.ai/docs/idempotency)

The optional tests/browser.py requires Python Playwright and Chromium. Install both with the commands in [CONTRIBUTING.md](../../CONTRIBUTING.md) or set CHROMIUM to an existing browser executable. The test intercepts network requests locally. The regular smoke test needs neither browser dependency.
