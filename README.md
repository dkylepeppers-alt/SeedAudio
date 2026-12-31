# Audiobook Studio

[![CI](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml/badge.svg)](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml)

Turn your writing into a full-cast audiobook from your phone.

**[Open the app](https://dkylepeppers-alt.github.io/SeedAudio/)**, then choose **Add to Home screen** in your browser's menu.

## How it works

1. **Add your text:** tap **Start a book** and paste a chapter, or open a whole book: EPUB, Word or text. The app splits it into chapters and you tick the ones to add.
2. **Prepare with AI:** one tap turns dividers such as “* * *” and “-----” into pauses and puts prices and phone numbers in words (“$1,000” is read as “one thousand dollars”; your text stays as it is, and every reading can be changed under **Tools > Pronunciation**), then finds the characters and gives each a voice, then respells tricky words so they are said right, then works out who says each line, then directs the performance and adds tags. The writer knows which voice model you chose, and writes only directions and tags that model can use. The AI only points at where a tag goes, so your words never change. ElevenLabs and Fish Audio voices take tags in plain language, and ElevenLabs can also make a sound as it speaks, such as “[door slams]”. Eleven v4 also reads exact sounds in IPA, which you can add to any word under Pronunciation. If a reply comes back broken or cut off, the app keeps what it can use and asks again for the rest. For more expressive reading, open **Tools > Tags** on the Script tab and run an optional second pass that only adds tags. While the app works you can browse it or switch to other apps: it reconnects after a dropped connection and offers to continue if the phone closes it. Every AI step takes optional guidance in your own words, such as “Mara is Scottish and dry”. Lines you delete from the script can be brought back. The wand beside your guidance, a line's direction or a character's description improves your note, or writes one. Star the voices you like and they come first, in the list and in AI casting. A chat app such as ChatGPT or Claude can do this step instead.
3. **Cast and Script:** hear any voice, change it, and tap a line to change who says it and how. Play single lines, show only one character or what still needs work, and compare takes of a line.
4. **Sounds:** add a background or an effect, if you like.
5. **Listen:** record a short sample, then the whole chapter. You see the price first. The finished chapter opens in the player and is put together again by itself after a change. The player keeps your place and speed, carries on into the next chapter, has a sleep timer, and shows the text as it is read. Save or share a chapter, or the whole book as one MP3 with its cover and chapter marks.

If a recording is interrupted, record again. Finished lines are kept, and submitted ones are picked up without paying twice.

## Sounds

Everything besides the voices is on the **Sounds** tab: a background for the whole chapter or for one scene, and effects after a line. Tap a circle to hear a sound under your recording, or a row to change it. Rain, sea, thunder, footsteps and others come with the app and cost nothing.

**Make a new one** turns your words into a sound with a SpicyAPI or NanoGPT model you choose, and shows the price on the button. **Suggest sounds with AI** reads the chapter and proposes a list, with your guidance if you like. It looks through the sounds you already have before suggesting new ones. Untick what you do not want and add the rest. You can also make sounds without a book: open **Sounds** on the home screen, describe one, let the wand sharpen it, and it is ready for every chapter. That is also where you listen to, rename, save or delete your sounds. With automatic saving, they are also in a “Your sounds” folder under their own names.

## Services and models

The app has no favorites. The first time a job needs a model, you choose a service and tap a model, and you can change it any time in **Settings**. It remembers the last one you used with each service.

| Job | Services |
| --- | --- |
| Writer, for casting and directing | [SpicyAPI](https://spicyapi.ai), [NanoGPT](https://nano-gpt.com), [OpenRouter](https://openrouter.ai), OpenAI, Google Gemini, or any OpenAI-compatible service |
| Voices | SpicyAPI, NanoGPT, OpenRouter, OpenAI, or any service with an OpenAI-compatible speech endpoint |
| Sounds and music | SpicyAPI, NanoGPT |

The list is the same for all three jobs. It shows prices where the service publishes them, what a NanoGPT subscription covers, and has search, sorting and filters for everything the service tells about its models.

You can hear any voice before you cast it. Seed TTS 3.0 voices have free previews. Other voices speak one short line, which costs a fraction of a cent to a few cents, once. Acting cues such as `[whispering]` work with Seed TTS, ElevenLabs v3 and v4, Gemini, HeyGen, Fish Audio, MiniMax 2.8, Grok, Inworld and Voxtral 3 voices. The app writes each cue the way the chosen model expects, and leaves out any that the model cannot perform. A service must allow browser apps to work here.

To cast and direct without a writer key, tap **Use a chat app** and copy the request into ChatGPT, Gemini, Claude or another chat app.

The app asks for a service's key the first time it is needed. It encrypts each key on your phone and sends it only to its own service. In Settings you can require your fingerprint or screen lock.

## Your data

Books, recordings and keys stay in your browser, and text goes only to the services you choose. Clearing the site's data would delete them, so the app can keep a copy for you: choose a folder once, and every recording, script and finished chapter is saved there by itself. On a phone whose browser cannot open folders, the copies go to Downloads instead. If your phone takes the permission back, your next tap asks for it again and saving carries on. **Settings > Automatic saving > Save to Downloads instead** needs no folder permission. **Restore backup** brings everything back. Keys are never part of a backup.

The book menu shows what each book has cost so far, including the AI writing. **Settings > Storage** clears earlier takes and unused sounds.

## Updates

New versions download while you use the app and install themselves when you are not in the middle of something. You stay on the same screen. **Settings > Check for updates** does it right away.

## Command line

The original kit also runs from a terminal with Python 3.10 or later, curl and FFmpeg. Start with [START-HERE.md](START-HERE.md). The app and the command line keep separate projects.

## What's in the repo

```text
app/                 The phone app
studio.py            Command-line runner
START-HERE.md        Command-line walkthrough
MISSION.md           What the app is for, and the standard every change is held to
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
