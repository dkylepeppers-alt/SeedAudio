# Audiobook Studio

[![CI](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml/badge.svg)](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml)

Turn your writing into a full-cast audiobook from your phone.

**[Open the app](https://dkylepeppers-alt.github.io/SeedAudio/)**, then choose **Add to Home screen** in your browser's menu.

## How it works

1. **Add your text:** tap **Start a book** and paste a chapter, or open a whole book: EPUB, Word or text. The app splits it into chapters and you tick the ones to add.
2. **Prepare with AI:** one tap finds the characters and gives each a voice, then respells tricky words so they are said right, then works out who says each line, then directs the performance and adds tags. The AI only points at where a tag goes, so your words never change. If a reply comes back broken or cut off, the app keeps what it can use and asks again for the rest. For more expressive reading, open **Tags** on the Script tab and run an optional second pass that only adds tags. While the app works you can browse it or switch to other apps: it reconnects after a dropped connection and offers to continue if the phone closes it. The model list shows prices where the service publishes them, what a NanoGPT subscription covers, filters for everything the service tells about its models, and sorting by most capable, newest, cheapest and more. Every AI step takes optional guidance in your own words, such as “Mara is Scottish and dry”. Lines you delete from the script can be brought back. The wand beside your guidance, a line's direction or a character's description improves your note, or writes one. Star the voices you like and they come first, in the list and in AI casting. A chat app such as ChatGPT or Claude can do this step instead.
3. **Cast and Script:** hear each voice, change any of them, and tap a line to change who says it and how. Play single lines, show only one character or what still needs work, and compare takes of a line.
4. **Listen:** record a short sample, then the whole chapter. You see the price first. The finished chapter opens in the player, which keeps your place and speed, carries on into the next chapter, has a sleep timer, and shows the text as it is read. Save or share a chapter, or the whole book as one MP3 with its cover and chapter marks.

If a recording is interrupted, record again. Finished lines are kept, and submitted ones are picked up without paying twice.

## Background sound and effects

On the Listen tab, tap **Background** for a sound under the whole chapter or under each scene, and open any line to add an effect after it. Rain, sea, thunder, footsteps and others come with the app and cost nothing.

Tap **Describe a sound** to have a new one made from your words by ElevenLabs Sound Effects or ByteDance Seed Audio, or **Let AI choose** to get suggestions for the whole chapter, with your guidance if you like. It looks through the sounds you already have before suggesting new ones. Everything you made or added is under **Your sounds** on the first screen and in **Background sound**, where you can listen, rename, save or delete. With automatic saving, they are also in a “Your sounds” folder under their own names. Untick what you do not want, see the price, and add the rest. It uses the SpicyAPI or NanoGPT key you already have. Sounds you made stay available in every book.

## Your key

One [SpicyAPI](https://spicyapi.ai) or [NanoGPT](https://nano-gpt.com) key runs everything. Add either one in **Settings > API keys**, and the app offers to switch to it. The app also asks for a key the first time it is needed. It encrypts each key on your phone and sends it only to its own service. In Settings you can require your fingerprint or screen lock.

## Other models and services

Change these in Settings.

| Job | Services |
| --- | --- |
| Writer, for casting and directing | SpicyAPI or NanoGPT (Claude, GPT, Gemini and others), OpenRouter, OpenAI, Google Gemini, or any OpenAI-compatible service |
| Voices | Any SpicyAPI or NanoGPT text-to-speech model, OpenAI, or any service with an OpenAI-compatible speech endpoint |

The default voices are Seed TTS 3.0, the only ones with demos. Acting cues such as `[whispering]` also work with ElevenLabs v3 and v4, Gemini, HeyGen, Fish Audio, MiniMax 2.8, Grok, Inworld and Voxtral 3 voices. The app writes each cue the way the chosen model expects, and leaves out any that the model cannot perform. A service must allow browser apps to work here.

To cast and direct without a writer key, tap **Use a chat app** and copy the request into ChatGPT, Gemini, Claude or another chat app.

## Your data

Books, recordings and keys stay in your browser, and text goes only to the services you choose. Clearing the site's data would delete them, so the app can keep a copy for you: choose a folder once, and every recording, script and finished chapter is saved there by itself. On a phone whose browser cannot open folders, the copies go to Downloads instead. If your phone takes the permission back, the app asks for one tap to continue. **Restore backup** brings everything back. Keys are never part of a backup.

The book menu shows what each book has cost so far, including the AI writing. **Settings > Storage** clears earlier takes and unused sounds.

## Command line

The original kit also runs from a terminal with Python 3.10 or later, curl and FFmpeg. Start with [START-HERE.md](START-HERE.md). The app and the command line keep separate projects.

## What's in the repo

```text
app/                 The phone app
studio.py            Command-line runner
START-HERE.md        Command-line walkthrough
AGENTS.md            Command-line instructions for AI models
MODEL-HANDOFF.md     Single-file version for text-only models
Casting.html         Offline casting page and source of the voice demos
docs/                Plan format and command-line reference
skills/              Script-writing and tagging skills
templates/           Blank book files
examples/Signal/     Sample chapter
tools/               Audio engine, voice catalog and app builder
tests/               Offline tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to change the project.
