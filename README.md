# Audiobook Studio

[![CI](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml/badge.svg)](https://github.com/dkylepeppers-alt/SeedAudio/actions/workflows/ci.yml)

Turn your writing into a full-cast audiobook from your phone.

**[Open the app](https://dkylepeppers-alt.github.io/SeedAudio/)**, then choose **Add to Home screen** in your browser's menu.

## How it works

1. **Add your text:** tap **Start a book** and paste a chapter, or open a whole book: EPUB, Word or text. The app splits it into chapters and you tick the ones to add.
2. **Prepare with AI:** one tap finds the characters, respells tricky words, works out who says each line, chooses a voice for everyone and directs the performance. Your words never change. You can add a wish in your own words, such as “Mara is Scottish and dry”.
3. **Cast and Script:** hear any voice, change it, and tap a line to change who says it and how. Play single lines, show only one character or what still needs work, and compare takes of a line. Tap the picture frame beside a voice and AI describes that character from your book and paints them, from the chest or the knees up, or use a picture of your own. It becomes their face in the app, and covers and scenes can show them as they look there.
4. **Sounds:** add a background or an effect, if you like.
5. **Cover:** in the book menu, **Change the cover > Make one with AI** reads your book, describes a cover and paints it. Add a wish of your own, edit the description, re-roll the same one or ask for a new idea. Tap the characters who should be on it, and their own pictures go along as references: AI gives each one its part in the description. Every cover you make is kept, and the app can set the title on it.
6. **Listen:** record a short sample, about a minute with as many of your voices as it can hold, then the whole chapter. The finished chapter opens in the player and is put together again by itself after a change. The player keeps your place and speed, carries on into the next chapter, has a sleep timer, and shows the text as it is read, with your scene pictures. Save or share a chapter, or the whole book as one MP3 with its cover and chapter marks.

If a recording is interrupted, record again. Finished lines are kept. With SpicyAPI, lines already sent are picked up without paying twice. The other services cannot say what became of a line whose answer never arrived, so the app tells you and asks before it sends one again.

## More about preparing

- **While it works** you can browse the app or switch to another. It reconnects after a dropped connection, asks again for parts of a reply that are missing, and offers to continue if the phone closes it. Nothing stops to ask about a price. The book menu shows what everything cost.
- **Several things at once:** record one chapter while AI prepares another, or work on two books. Only the chapter a job is about waits until it is done. Tap the top of the screen to see everything that is running, or to stop one of them.
- **Dividers and figures:** “* * *” and “-----” become pauses, and “$1,000” is read as “one thousand dollars”. Every reading can be changed under **Tools > Pronunciation**.
- **Made for your voices:** directions and tags are written for the voice model you chose. Each voice gets tags from its own maker’s list. ElevenLabs, Fish Audio and Inworld take tags in plain language, ElevenLabs can make a sound as it speaks, such as “[door slams]”, and Eleven v4 reads exact sounds in IPA.
- **Words in brackets** in your manuscript, such as a sign that says “[keep out]”, are read aloud. Only cues that voices know, such as “[sighs]”, are performed.
- **More tags:** **Tools > Tags** on the Script tab runs an optional second pass over the tags only. It adds more, or chooses them all again.
- **Who tells the story:** when a character tells it as “I”, that character reads the narration too, and there is no separate narrator. If AI got it wrong, tap **Told by** on the Cast tab, or open **Who tells the story** in the chapter menu or a line, and give the narration to someone else at once: in one scene, the chapter or every chapter. In a book without quotation marks, AI first tells narration from speech, so this takes no more taps there. You can go back.
- **One character at a time:** to change how one character or the narrator is performed, open **Direct the script again > Only one character** in the chapter menu. You can also show one speaker on the Script tab and tap **Direct again**, or start from **Edit character**. Say what should be different. Everyone else keeps their directions and recordings.
- **The wand** beside a box improves what you wrote, or writes it for you.
- **Favorites:** star the voices you like and they come first, in the list and in AI casting.
- **ElevenLabs’ Voice Library:** with a NanoGPT model that takes any ElevenLabs voice, such as Eleven v4, tap **Search ElevenLabs voices** in a character’s voice list. Search, filter by voice, age, accent, language and more, hear the free previews, and save the ones you like. It needs an ElevenLabs key, which is used only for searching. NanoGPT still does the recording.
- **Your own voices:** in a character’s voice list, tap **Add a voice by its ID** to keep a voice the list does not have, such as one from ElevenLabs’ Voice Library or a clone your service made. Give it a name and say how it sounds. It stays in the list, and AI can suggest it. The service decides which IDs it accepts.
- **Going back:** lines you delete can be brought back, and a script that was directed again can be switched to the version before. After directing one character, only their lines switch.

## Rendering style

Every picture of a book shares one rendering style, so covers, characters and scenes look like they belong together. The app asks for it before the first picture, and **Rendering style** in the book menu changes it. Choose from highly detailed digital illustration, ultra-detailed photorealistic, Pixar-inspired 3D, hand-painted anime, graphic novel, classical oil painting, watercolor and ink, storybook gouache, vintage engraving and black-and-white film noir, each shown with a sample. Add your own words to one, describe a style of your own, or let AI choose for each picture. Pictures you already made stay as they are.

## Scene pictures

**Scene pictures** in the chapter menu or under **Tools** on the Script tab paints moments of a chapter. AI reads the chapter and suggests the ones worth seeing, or you pick a line yourself. AI then describes the moment as your text tells it, and whoever is there can look like their own picture. Each one shows from its line on, in the player until the scene changes, while reading along and in the script. They stay in the app and in your backups, and are not part of the finished MP3.

## Sounds

Everything besides the voices is on the **Sounds** tab: a background for the whole chapter or for one scene, and effects after a line. Tap a circle to hear a sound under your recording, or a row to change it. Rain, sea, thunder, footsteps and others come with the app and cost nothing.

**Make a new one** turns your words into a sound with a SpicyAPI or NanoGPT model you choose. **Suggest sounds with AI** reads the chapter and proposes a list, with your guidance if you like. It looks through the sounds you already have before suggesting new ones. Untick what you do not want and add the rest. You can also make sounds without a book: open **Sounds** on the home screen, describe one, let the wand sharpen it, and it is ready for every chapter. That is also where you listen to, rename, save or delete your sounds. With automatic saving, they are also in a “Your sounds” folder under their own names.

## Services and models

The app has no favorites. The first time a job needs a model, you choose a service and tap a model, and you can change it any time in **Settings**. It remembers the last one you used with each service.

| Job | Services |
| --- | --- |
| Writer, for casting and directing | [SpicyAPI](https://spicyapi.ai), [NanoGPT](https://nano-gpt.com), [OpenRouter](https://openrouter.ai), OpenAI, Google Gemini, or any OpenAI-compatible service |
| Voices | SpicyAPI, NanoGPT, OpenRouter, OpenAI, or any service with an OpenAI-compatible speech endpoint |
| Sounds and music | SpicyAPI, NanoGPT |
| Covers, character pictures and scene pictures | SpicyAPI, NanoGPT, OpenRouter, OpenAI, Google Gemini, or any service with an OpenAI-compatible image endpoint |

The list is the same for every job. It shows prices where the service publishes them, what a NanoGPT subscription covers, and has search, sorting and filters for everything the service tells about its models. For pictures, the filter **Character references** shows the models that take your characters’ pictures along. The others paint from words only.

You can hear any voice before you cast it. Seed TTS 3.0 voices have free previews. Other voices read a line of that character from your book, which costs a fraction of a cent to a few cents, once. If you give them the part, that line is already recorded. Acting cues such as `[whispering]` work with Seed TTS, ElevenLabs v3 and v4, Gemini, HeyGen, Fish Audio, MiniMax 2.8, Grok, Inworld and Voxtral 3 voices. The app writes each cue the way the chosen model expects, and leaves out any that the model cannot perform. A service must allow browser apps to work here.

To cast and direct without a writer key, tap **Use a chat app** and copy each request into ChatGPT, Gemini, Claude or another chat app. It takes the same steps in the same order, with the same choices for tags.

The app asks for a service's key the first time it is needed. It encrypts each key on your phone and sends it only to its own service. In Settings you can require your fingerprint or screen lock.

## Your data

Books, recordings and keys stay in your browser, and text goes only to the services you choose. Clearing the site's data would delete them, so the app can keep a copy for you: choose a folder once, and every recording, script and finished chapter is saved there by itself. On a phone whose browser cannot open folders, the copies go to Downloads instead, after each job. A browser does not say whether a download arrived, so **Settings > Automatic saving** can send the last files again. If your phone takes the permission back, your next tap asks for it again and saving carries on. **Settings > Automatic saving > Save to Downloads instead** needs no folder permission. **Restore backup** brings everything back. If a backup came in several parts, choose them together. The app says so when one is missing. Keys are never part of a backup.

The book menu shows what each book has cost so far, including the AI writing. **Settings > Storage** clears earlier takes, unused sounds and unused pictures.

## Updates

New versions download while you use the app and install themselves when you are not in the middle of something. You stay on the same screen. **Settings > Check for updates** does it right away.

## What's in the repo

```text
app/              The app
tests/            Its tests, with simulated services
tools/            Builds the app for publishing
MISSION.md        What the app is for, and the standard every change is held to
AGENTS.md         How to work on it: what must never break and what belongs together
CONTRIBUTING.md   Running and testing it
terminal/         An older command-line kit, no longer in use
```
