# Seed TTS 3.0 audio controls

The app reads the four lists of tags below. They are what Seed voices perform, and the names a script uses for tags that several voices share. `providers.js` says how each other voice writes them. ElevenLabs, Fish Audio and Inworld have guidance of their own, in the `tags-` files beside this one.

Choose the profile from the destination. Core and full are local names used by the checker. They are never sent to the service.

| Destination | Profile | Submission |
| --- | --- | --- |
| SpicyAPI `bytedance/seed-speech-3.0/text-to-speech` | full as a working list, 80+ advertised | `instructions` up to 1,000 plain-language characters, unbilled. `text` 1–4,096 characters with cues. One `voice_id` per take. Han characters count twice for billing. |
| Unknown editor or wrapper | core, if inline tags are enabled | Paste only the spoken block. Check the editor if tags are read aloud. |
| BytePlus unidirectional HTTP | full | Put the block in `text`. Maximum 10,000 characters. |
| BytePlus or Volcengine bidirectional WebSocket | core | Use the `content` of a text event. Keep complete tags with their phrases. |
| Volcengine HTTP with `fidelity_boost` true or omitted | core | True is the documented default. |
| Volcengine HTTP with `fidelity_boost` false | full | Keep the quality setting the user chose. |
| fal `bytedance/seed-tts/v3` | full | Use `text`. Include tags in the 10,000-character cap. Keep overall direction in the separate `voice_instruction` field. |
| Inline parsing disabled | plain | Omit all tags. |
| Verified SSML input | separate mode | Submit the complete XML in `ssml` on interfaces that support it. |

Use only the English spellings below, including for non-English speech. The four code blocks are also the checker's catalog. Core has 19 sustained directions and 17 vocal events. Full adds 35 directions and 11 events. Some wrappers and voices have narrower support.

## Core directions

```text
[angry] [crying] [desperate] [disgusted] [excited] [fearful] [frustrated] [happy] [muttering] [nervous] [panicked] [sad] [sarcastic] [shouting] [stammering] [surprised] [tired] [trembling] [whispering]
```

## Core events

```text
[chuckles] [clears throat] [coughs] [exhales sharply] [gasps] [giggles] [groans] [inhales deeply] [laughs] [pants] [scoffs] [sighs] [sneezes] [sniffs] [sobs] [wheezing] [yawns]
```

## Additional full directions

```text
[bored] [commanding] [confident] [curious] [disappointed] [distressed] [embarrassed] [fast] [guilty] [high pitch] [hopeless] [hurried] [in pain] [indifferent] [laughing] [loud] [low pitch] [panting] [pleading] [puzzled] [quiet] [reassuring] [serious] [slow] [soft] [sympathetic] [thoughtful] [very fast] [very high pitch] [very loud] [very low pitch] [very quiet] [very slow] [weak] [worried]
```

## Additional full events

```text
[clicks tongue] [cries] [exhales] [grunts] [inhales] [laughing hysterically] [screams] [smacks lips] [swallows] [wails] [whimpers]
```

## Directing a performance

- For speech through laughter use `[laughing]` in full. A distinct laugh takes `[laughs]`. Similarly distinguish `[crying]` from `[sobs]`, `[panting]` from `[pants]`, and `[shouting]` from `[screams]`. An event is a sound at one point. It cannot substitute for a continuing style.
- Keep volume, intimacy and secrecy distinct. Someone reassuring a child may speak softly and still use a voiced tone. Reserve whispering for an actual whisper. In core, leave a soft tone to the writing if whispering would change the scene.
- A direction can persist through punctuation. Volcengine documents that an event leaves the direction intact and automatic chunking may lose it. Use a new direction at a genuine turn. Make each independent take self-contained. For an essential return to ordinary speech, split takes. There is no listed neutral reset.
- For fixed silence with tags, separate the speech and schedule the gap in editing. Scenario documents `<speak>Wait.<break time="600ms"/>Go.</speak>` as a possible form of SSML input. Check the target before using any SSML element. Escape XML text. Never mix tag syntaxes.
- Keep spelling inside square brackets exact. Unsupported bracketed strings can disappear or be spoken. Check literal links, editorial insertions and bracketed names before treating a passage as synthesis-ready.

## Sources checked 2026-12-29

Follow the named provider when it differs from general guidance. Recheck its current docs for changes to controls or input limits, especially when the user reports a mismatch.

- [BytePlus model overview](https://docs.byteplus.com/en/docs/byteplusvoice/seed-tts-3) and [tag and text enhancement guide](https://docs.byteplus.com/en/docs/byteplusvoice/audiotags) for the two vocabularies, spoken-text preservation and cue placement.
- [BytePlus HTTP](https://docs.byteplus.com/en/docs/byteplusvoice/seed-tts-3-0-http-streaming) and [WebSocket](https://docs.byteplus.com/en/docs/byteplusvoice/seed-tts-3-0-websocket) for voice selection and input fields.
- [Volcengine inline tag guide](https://docs.volcengine.com/docs/doubao-voice/audio-emotion-tag-inline-best-practices?lang=zh) and [HTTP reference](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-http-streaming?lang=zh) for the fidelity setting, parser behavior and scope.
- [fal API](https://fal.ai/models/bytedance/seed-tts/v3/api) and [Scenario guide](https://help.scenario.com/articles/1454983484-Seed-TTS-3.0%3A-The-Essentials) for those specific integrations.
- [BytePlus skill catalog](https://docs.byteplus.com/en/docs/byteplusvoice/speech-cli-skills) for the distinction between text enhancement with `seedtts30-pe` and synthesis with `seedtts30`.
- [SpicyAPI Seed TTS 3.0](https://spicyapi.ai/models/seed-speech-3-0) for field names, limits, billing and voice selection.
