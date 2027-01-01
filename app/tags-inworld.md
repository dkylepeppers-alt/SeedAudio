# Inworld tags: TTS-2

The app reads this file. “What the AI is told” goes into every request that directs or tags lines for an Inworld TTS-2 voice, word for word, and the tags below it go along as examples. Everything after that is for people who work on the app.

## What the AI is told

This voice takes plain-language tags of two kinds. Write them in one to six lowercase words with no punctuation:
  - a manner, in your own words, before the words it is for: say sadly in a low voice, barely holding back rage, very quiet, say with deliberate pauses. A fuller description works better than one bare word.
  - a human sound, exactly where it happens. Use only the sounds in the list below.
  A manner lasts until the next one, not just for the sentence, and a sound does not end it. Write reset where the voice should go back to normal within the line.
  One manner at the start is enough for a line that keeps one delivery. Never ask for two opposite things in one tag, or for a manner the words speak against.
  shout, scream, sing, hum and mumble are manners here, so they last too.
  Never tag what can only be seen, such as a grin, and no sounds of the scene, such as a door.

## Tags known to work

Human sounds:

```text
[laughs] [sighs] [breathe] [clears throat] [coughs] [yawns] [chuckles] [giggles] [gasps] [pants] [groans] [grunts] [scoffs] [snorts] [cries] [sobs] [wails] [whimpers] [sniffs] [sneezes] [swallows] [gulps]
```

Manners:

```text
[whispering] [shouting] [very loud] [very quiet] [very fast] [very slow] [say playfully] [say with force] [say in a low tone] [reset]
```

## For people who work on the app

- Inworld matches sounds whatever the ending, so `[sighs]` and `[sigh]` are the same. The first six sounds are the most reliable.
- TTS-2 Flash performs the sounds but ignores every manner. It has its own list in `providers.js`.

Checked 2027-01-01 against Inworld's [steering guide](https://docs.inworld.ai/tts/capabilities/audio-markups).
