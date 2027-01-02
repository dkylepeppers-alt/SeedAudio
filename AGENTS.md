# Working on Audiobook Studio

This repository is a phone app, Audiobook Studio, in `app/`. Everything else supports it. Read [MISSION.md](MISSION.md) before changing anything: it is the standard every change is held to. [CONTRIBUTING.md](CONTRIBUTING.md) says how to run and test the app.

`terminal/` holds an older command-line kit. It is not in use, the app needs nothing from it, and its guides do not apply to the app. Leave it alone unless asked.

**Names.** The app is Audiobook Studio. SeedAudio is only the name of this repository. The database on the phone is called `seed-audiobook`, and that name must never change: a new one would open an empty app.

## What must never break

- **Recordings are filed under the exact request that made them.** `takeKey` in `providers.js` is the service, the whole request and the take number. Anything that changes what `takeRequest` or `spokenText` return for a line that exists, even a space, makes a paid recording look unrecorded. If that is unavoidable, work out the key from before and carry the recordings over, as `plainKey`, `olderKeys`, `adoptOlder` and `adoptTakes` do.
- **Nobody pays twice without being told.** SpicyAPI can say what became of a request, so it is picked up again. The other services cannot, so a request is noted as `sent` before it goes out, and the app asks before sending it again. A finished download link is kept until the audio is stored.
- **The author's words reach the voice.** AI replies only point at places in a line and never supply its words. Brackets in the manuscript are words, unless they hold a cue voices know. Use `plainWords`, `cutTags` and `tagCount` for lines, and give `stripTags` the manuscript line.
- **Messages are true.** Never say something is saved, finished or free unless the code has checked it.
- **Two tabs never undo each other.** Books, settings and sounds are saved with `put` or `putAll` in `store.js`, which bring in what another tab saved. Before anything is paid for, `catchUp` looks at what is there now.
- **Jobs run side by side.** Each keeps the chapters in its `on` as they are, and nothing else waits (`locked`, `voiceLocked`, `roleLocked`, `wordsLocked`). Pass `job` to `stage` and `askWriter`. Recording counts on the voices and pronunciations it began with, so whatever changes those asks `taken` first. One tab at a time works on a book (`atDesk`), and a line is bought under its `take` lock.
- **Old data keeps working.** Books, settings and backups from every earlier version must open. New fields are optional.

## Where things live

| File | What it does |
| --- | --- |
| `app.js` | Screens, jobs and everything you tap |
| `core.js` | Splitting the text, prompts, reading AI replies, tags. No browser features |
| `providers.js` | Services, models, prices, requests, recording keys |
| `keep.js` | Automatic saving, backups, restoring |
| `audio.js`, `beds.js`, `export.js` | Mixing, built-in sounds, finished files |
| `import.js`, `figures.js` | Opening books, prices and phone numbers in words |
| `store.js`, `ui.js`, `update.js`, `sw.js` | Storage and keys, building blocks, updates, offline use |
| `voices.json`, `voices/` | Seed voice previews |
| `styles/` | A sample picture of each rendering style |
| `tags-seed.md` | The tags Seed voices perform. Their names are also the shared names in every script |
| `tags-elevenlabs.md`, `tags-fish-audio.md`, `tags-inworld.md` | What the AI is told about tags for that maker's voices, sent word for word, with examples |

## If you change one, check the others

Most oversights here were a change made in one place and missed in its twin.

| Changing | Also look at |
| --- | --- |
| An AI step | Its prompt and reader in `core.js`, `JOBS` there, and in `app.js`: `HINTS`, `STEPS`, `directNow`, `autoCast`, `prepare`, picking up after an interruption (end of the file), and the chat-app route (`pasteSheet`) |
| Directing again | The whole chapter and one character (`who`) share `directNow`, `swapScript` and `pasteSheet`. One character starts from the chapter menu, the Script tab, Edit character and the chat-app menu, and has guidance of its own (`onlyKey`), which follows a new name |
| Text boxes with a wand | Line, character, word, sound and guidance boxes all use `magic` |
| One service | All of them, for writing, voices, sounds and pictures: `describe`, `voiceModels`, `writerModels`, `soundModels`, `pictureModels`, `describePicture`, `takeRequest` |
| Recording a line | Also auditions (`hearing`), made sounds (`soundMaking`) and made covers, character pictures and scene pictures (`pictureBuying`): all four pay |
| Who tells the story (`told` in a chapter) | `castPrompt` asks, and `speakerPrompt` and `applySpeakers` keep to it, with a writer model and by chat app. `tellSheet` changes it from the cast, the chapter menu and a line, through `handOver`, and `tellNow` adds AI. Without quotation marks, `said` on a line notes whether it is spoken aloud: `speakerPrompt` asks for it, and `kindPrompt` where it is missing. A Narrator who reads nothing is `idle`: no voice, no place in the cast. Ask `voiceless` who still needs a voice |
| Anything that rewrites lines | Run it through `keeping`, so earlier takes stay within reach, and keep `redone` so you can go back |
| Anything you type | It survives the app being closed: the draft of a chapter, guidance (`typedGuides`), and lines and characters (`keepTyping`) |
| A paid request that can fail | `quote` and `render` decide what happens next for lines, auditions, sounds and pictures: pick up, download again or start over. |
| Tags or voice models | `DIALECTS` in `providers.js`, the maker's `tags-` file, and how tags show in the script, the line editor, Tags and the player. Go by the maker's own documentation, never by another maker's list, and look for the model under every name the services give it |
| How a book's cover looks | `cover` on screen and `coverFile` for the lock screen and finished files, both with and without `titled` |
| The picture maker (`studio`) | Covers, characters and scenes share it: `coverOf`, `personOfBook` and `sceneOfBook` say what differs, and `makersOf` lists them all. A character's pictures are in `look`, whose `id` stays when the name changes |
| The rendering style of a book (`style`) | `STYLES` holds what the painter is told, and `rendered` puts it around the words of every cover, character and scene. `styleRule` tells the AI that writes the description, because a color or medium named there beats the style. Try new wording live on several models, and make a new `styles/` picture for it |
| Characters as references (`refs`) | The prompt gives each picture its part as “Image 1”, in the order tapped (`roleCall`, `refNote`). `describePicture` says for every service how many a model takes, and `pictureRequest` sends them the way that service asks |
| Scene pictures (`views` in a chapter) | `scenes` in a chapter is background sound. A picture follows its line by number and words (`rowOf`), and shows in the script, the player and while reading along |
| How a character looks | `face` and `looks`, used in the cast, the line editor, the book and the player |
| Something stored with a book | Backup and restore in `keep.js`, deleting, and Storage |
| Saving to a folder | Saving to Downloads, and the sentences in `keepLine` |
| Words on a button | The tests, the README, and the same thing said elsewhere |

## One word, one meaning

- **Demo**: the finished book that plays without a key.
- **Short sample**: the first minute or so you record of your own chapter.
- **Preview**: a voice speaking a short line that is not from your book.
- **Audition**: a voice reading a line of your book.
- **Take**: one recording of a line.

## Decided by the owner

Do not reopen these or undo them as a side effect. Add to the list when the owner decides something new.

- Nothing stops for a price: not AI writing, covers, character pictures, recording, auditions or made sounds. It was added several times and taken out each time. What everything cost is shown afterwards under “What it cost”. The one question left is about a request that may have been charged already.
- No service, model or voice is preferred or preselected.
- Jobs about different things run at the same time. The app is never held up for an unrelated one.
- Work is saved automatically. There are no reminders to make a backup by hand.
- The app is used on a phone. Nothing may need a computer or a terminal.
- If something asked for already exists, say so and point to it. Do not build it again.
- The terminal version is out of use.

## Before you call it done

1. Run the tests. Add one for what you changed, and make sure it fails without the change.
2. Walk through it at phone size as a first-time user and look at the screenshots, in light and dark and with large text.
3. Update the README if what it says is no longer so.
4. Say plainly what has not been tried for real, such as paid requests or a real phone.
