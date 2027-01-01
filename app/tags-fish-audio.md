# Fish Audio tags: S3 Pro, Drama 3 and the S2 models

The app reads this file. “What the AI is told” goes into every request that directs or tags lines for a Fish Audio voice, word for word, and the tags below it go along as examples. Everything after that is for people who work on the app.

## What the AI is told

This voice takes plain-language tags. Write your own, in one to five lowercase words with no punctuation. Each one must be something a listener hears:
  - how the words are said: warm and happy, whispering nervously, slightly sad, very excited
  - a human sound or a pause: sighing, panting, break
  Use one main emotion for a sentence and put it at the start of that sentence. A sound goes where it is heard. “emphasis” goes right before the word to stress.
  Set the strength with slightly, very or extremely. Let feelings change step by step, and leave plain sentences without a tag.
  A tag works together with the words, so never ask for a feeling the sentence speaks against.
  Never tag what can only be seen, such as a grin, and no sounds of the scene, such as a door.

## Tags known to work

```text
[happy] [sad] [angry] [excited] [calm] [nervous] [confident] [surprised] [satisfied] [delighted] [scared] [worried] [upset] [frustrated] [embarrassed] [disgusted] [moved] [proud] [relaxed] [grateful] [curious] [sarcastic] [disdainful] [anxious] [hysterical] [indifferent] [uncertain] [doubtful] [confused] [disappointed] [regretful] [guilty] [ashamed] [jealous] [hopeful] [nostalgic] [lonely] [bored] [sympathetic] [determined] [resigned]
```

```text
[whispering] [shouting] [screaming] [soft tone] [in a hurry tone] [emphasis] [laughing] [chuckling] [sobbing] [crying loudly] [sighing] [groaning] [panting] [gasping] [yawning] [clear throat] [break]
```

## For people who work on the app

- S3 Pro and Drama 3 also take tags that wrap words, such as `<whisper>…</whisper>`. The app does not use them.
- Fish Audio lists crowd laughter too. The app leaves it out, because nothing else of the scene is documented.

Checked 2027-01-01 against Fish Audio's [emotion control guide](https://docs.fish.audio/developer-guide/core-features/emotions).
