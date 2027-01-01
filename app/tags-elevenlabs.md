# ElevenLabs tags: Eleven v4 and v3

The app reads this file. “What the AI is told” goes into every request that directs or tags lines for an ElevenLabs voice, word for word, and the tags below it go along as examples. Everything after that is for people who work on the app. Nothing here is ever spoken.

Eleven v4 and v3 take the same tags. ElevenLabs recommends v4.

## What the AI is told

This voice takes plain-language tags. Write your own, in one to five lowercase words with no punctuation. Each one must be something a listener hears:
  - how the words are said: warmly, low gravelly voice, rushed, barely holding back tears, strong french accent
  - a human sound or a pause: laughs softly, shaky breath, gulps, long pause
  - a sound of the scene: door slams, gunshot, gentle footsteps, leaves rustling. It is made together with the voice, so put it exactly where it is heard. Go through every line for these, narration above all, since that is where doors shut, glasses are set down and phones ring. Tag each distinct sound the text says or clearly implies happens at that moment, right after the words that tell of it, up to two in a line. Small everyday sounds count. Leave out a sound that is only remembered, imagined, denied or talked about, and add none to a line that has "sound_after". No music and no background that goes on under the words.
  This voice makes both manners and noises, so describe a manner by the voice itself: low gravelly voice, not gravelly, which could be taken for a noise. Never tag what can only be seen, such as a grin.
  Put a manner right before the words it colors, and a human sound where it happens.
  Choose what suits the voice that reads the character. A grave voice giggles badly, and a soft one shouts badly.
  When narration tells that someone laughed or sighed, the narrator does not laugh or sigh. Tag how the narrator tells it, if anything.

## Tags known to work

How the words are said:

```text
[whispering] [shouting] [laughing] [crying] [sarcastic] [curious] [excited] [happy] [sad] [angry] [thoughtful] [surprised] [muttering] [mischievously] [annoyed] [appalled] [dismissive] [professional] [strong french accent]
```

Human sounds and pauses:

```text
[laughs] [starts laughing] [laughs harder] [laughing hysterically] [gentle laugh] [chuckles] [giggles] [sighs] [frustrated sigh] [happy gasp] [exhales] [exhales sharply] [inhales deeply] [clears throat] [wheezing] [snorts] [swallows] [gulps] [short pause] [long pause]
```

Sounds of the scene:

```text
[gunshot] [applause] [clapping] [explosion]
```

## For people who work on the app

- **Same names where possible.** The lists use the names in `tags-seed.md` where ElevenLabs has them too, so those tags survive a change of voice model. Any other tag is left out when another voice reads the line.
- **Spelling.** The app writes `[whispering]` and `[shouting]` as `[whispers]` and `[shouts]` for these voices. Changing that would make paid recordings look unrecorded.
- **Exact sounds.** Only v4 reads the phonetic alphabet, between slashes: `/ʃɪˈvɔːn/`. Stress marks help. Results vary by voice, so a word that matters is worth a listen.
- **Pauses.** SSML such as `<break>` does not work. The app leaves silence between lines itself. Inside a line, use a pause tag.
- **Capitals and “...”** also change the delivery. The app does not use them, because the author's words stay as written.
- **Sounds of the scene.** ElevenLabs lists them as tags, but the prompt behind its own Enhance button leaves them out. The app asks for them on purpose.
- **Accents.** In the voice's own language, v4 keeps its regional accent. Foreign accents may come out more native.

Checked 2027-01-01 against ElevenLabs' [prompting guide](https://elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices#prompting-eleven-v4) and [Eleven v4 page](https://elevenlabs.io/docs/overview/capabilities/text-to-speech/eleven-v4). “door slams”, “gentle footsteps” and “leaves rustling” are the app's own examples.
