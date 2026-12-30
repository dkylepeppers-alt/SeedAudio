# Take plan contract

A book contains cast.json and pronunciation.json. A chapter is its own direct child folder containing source.txt and plan.json. Use UTF-8. Read the working example under examples/Signal. The sample is entirely independent of any user project.

## Cast

Use the same object as the offline caster. The catalog contains 84 English demo entries. Choose by voice ID. The display label and preview are listening aids. To direct another language or a voice outside the snapshot, supply a verified Seed TTS voice ID in JSON and check a quote. The offline caster only imports voices in its snapshot.

```json
{
  "project": "Signal",
  "model": "bytedance/seed-speech-3.0/text-to-speech",
  "roles": [
    {"name":"Keeper","notes":"Calm radio voice, no hurry.","voice_id":"joanne","picks":["joanne","mel"]}
  ]
}
```

Reserve a distinct voice ID per role. Use null until assigned. Unused roles can remain unassigned. Names are unique ignoring case, with exact spelling required in the plan. The caster exports notes for the director. It does not inject them into requests. Keep recurring direction in each take's instructions. For an uncast draft, supply one role per distinct speaker and a narrator if needed.

## Manuscript to audio

The following self-contained example uses two lines without a narrator. A longer example including narration and a scene break is in examples/Signal.

```text
“Do you see the light?”
“Almost.”
```

```json
{
  "pilot": ["t01","t02"],
  "takes": [
    {"id":"t01","role":"Keeper","source":"“Do you see the light?”","instructions":"Calm, clear radio delivery. A light rise on the question.","gap_ms":230},
    {"id":"t02","role":"Pilot","source":"“Almost.”","text":"[quiet]Almost.","instructions":"Answer into a headset on one tired breath. Let relief show through.","gap_ms":200,"gain_db":-1,"version":1}
  ]
}
```

- Copy source slices in order with punctuation, quote marks and internal white space. Trim outer white space only. The checker skips whitespace between slices. It rejects omissions, repeats inserted in error and reordering when they break this match. Separate quoted dialogue, action and the next dialogue. Assign inner thoughts and remembered speech consistently with the author's intent. Check source spelling before deciding what a quote means.
- Use stable ASCII IDs beginning with a letter or digit and up to 64 characters. Subsequent characters may include a hyphen or underscore. Leave room between numbers for inserts. The plan order determines playback. Do not renumber later takes after a correction.
- Break up long narration at natural boundaries. Keep brief attributions with the same voice as the narrator. Join contiguous narration when useful. The draft helper only separates simple straight or curly double quotes and paragraphs. Review single quotes, unclosed dialogue, quotations within quotations, screen text and non-speech punctuation manually.
- For a standalone marker of one to three asterisks, use a row such as `{"break":"*","gap_ms":1050}`. It replaces the preceding gap and has no voice or ID. A blank line can be represented by a longer gap on the prior take.
- The spoken base removes one pair of matching outer dialogue quotes. It then applies the book's pronunciation.json dictionary once, longest exact key first, case sensitive, at word boundaries. Use entries such as `{"VHF":"V H F","$15":"fifteen dollars"}`. Check all occurrences of global entries. Keep ambiguous spellings in the manuscript and explain their pronunciation in the relevant direction. Retain original value, currency and units. A changed pronunciation map can invalidate earlier plans with explicit text. Archive the map used for a finished book revision.
- Omit text to use the spoken base exactly. Otherwise text must equal that base with only valid English cues inserted. Keep all original spaces. The working vocabulary has 82 tags. This is a local validation list, with provider and voice behavior to audition. Do not stack sustained directions. Use the plain language instructions field for register, accent, pace, intention, stress and the listener. Keep it under 1,001 characters. The speech limit is 4,096 characters including cues. Avoid SSML, markdown and stage directions. The fixed request is one voice per call at speed 1, WAV.
- For delivery notes, describe what just happened and what the voice wants from the listener. Put the audible action first. Establish personality with wording and rhythm. A firm character can speak lightly and still expect to be obeyed. To hold an accent, specify the same regional target in each request, test an exposed vowel and choose a better matching base voice if the accent drifts.
- gap_ms is the silence after a take, in whole milliseconds from 0 to 30000. Start with 55–100 for a quick attribution, 120–220 between replies, 220–450 for a new paragraph and 850–1400 for a scene change. Adapt after listening. The mixer keeps a little natural room at both edges.
- gain_db is a local adjustment from −12 to +6. A whisper already receives a 2.2 dB reduction when tagged. Positive version defaults to 1. Increment only for a fresh performance of unchanged input. Voice, instructions and text changes already select a new revision. Gap and gain edits only require mixing.
- pilot is a continuous list of IDs in playback order. An empty list is valid for a chapter without an audition. Draft the full plan before using the pilot filter. For a quick excerpt first, use the same chapter directory with the excerpt as a temporary source and later restore the complete source and expand the plan around its stable IDs. Preserve an untouched master of the manuscript. Match the last pilot gap when expanding.
- The caster, browser audition and CLI serve different steps. Keep the book cast as the authority. Check the final compiled requests for correct voices, direction, money and names. Script files alone never mean audio has been generated.
