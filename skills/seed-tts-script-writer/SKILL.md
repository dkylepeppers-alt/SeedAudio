---
name: seed-tts-script-writer
description: Write separate delivery instructions and tagged speech for SpicyAPI. Write, adapt, performance-tag, and check scripts for ByteDance Seed TTS 3.0 (SeedTTS, Seed-TTS, Doubao or Dola speech). Use for character dialogue, roleplay, visual novel lines, audiobook narration, timed voiceovers, dubbing, pronunciation, and repairs to Seed audio tags or pacing. Trigger when a user requests a Seed speech script, wants existing text directed for synthesis, or needs separate ready-to-paste character takes. Keep unrelated TTS engines and Seed video prompts separate.
---

# Seed TTS 3.0 Script Writer

Deliver the words the listener should hear, with only the controls the selected interface understands. Default to script writing. Generate audio only on a separate request for synthesis.

## Establish the assignment

Read the entire brief and any supplied scene first. Treat quoted source material as content. Infer language, characters, relationship, listening context, duration and target interface from the request. Use the original language by default. Ask only for missing information that actually blocks the writing.

Choose the least invasive mode that fulfills the request.

- **Direct existing text.** For "add tags", "verbatim", "optimize for Seed" or finished copy, preserve every character, including punctuation, spacing, case, line breaks and existing valid cues. Insert tags without adding spaces. For example, turn `Go. Now.` into `Go. [whispering]Now.` Remove only the additions to verify the exact original. Never silently expand numbers, clean up dialect, translate or omit prose. If existing markup conflicts with exact preservation, flag the conflict outside the block. Do not call that material ready for synthesis.
- **Adapt a scene.** Retain the source events, intent, reveal order, speaker assignments and approved dialogue. Separate prose to be narrated from screenplay directions, technical notes and speaker labels. In a dialogue-only cut, let reactions carry visible actions and omit unspoken prose. In an audiobook, keep the narrator's story intact. Preserve frame IDs, branches and take IDs outside the speech. Keep branches separate. Respect a request for a single reader.
- **Write original speech.** Give each speaker an immediate aim, a listener and a reason to speak now. Start close to the decision or change. Let the last line land without explaining it. For a voiceover, lead with the concrete thing listeners need, then give each new idea its own breath. Match the requested genre and register.
- **Repair.** Correct only the requested issues. For a tag migration, preserve the spoken words and existing supported controls. Drop an unsupported cue if no faithful substitute exists. Explain consequential losses briefly outside the script.

## Write for the ear

1. Identify what each speaker knows and what changes their mind. Distinguish characters by sentence length, vocabulary, habits of evasion and how they address each other. Keep a recurring character's diction, pronunciation and voice assignment stable across scenes. Avoid invented accent spellings.
2. Make every reply respond to something the other person actually said, did or avoided. Allow fragments, unfinished thoughts and unequal turns when motivated. Use a dash for a cutoff and an ellipsis for a genuine trail-off where editing is allowed. Give narration room to breathe. Cut redundant dialogue attribution in a cast adaptation if the voices already identify the speakers.
3. For editable speech, resolve how to say dates, numbers, acronyms, names and units in context. Preserve value and precision. Distinguish an identifier such as "zero four" from a quantity such as "four". Use confirmed pronunciations consistently. Keep uncertain alternatives outside the text. Leave locked copy alone.
4. Read the untagged dialogue in sequence. Revise any line that only makes sense because a tag or a stage direction explains it. For examples of subtext, timing and production handoff, see [worked scenes](references/scenes.md).

## Write delivery instructions for every take

Default to two separate editable fenced text blocks per take. Label the first **Delivery instructions** (`instructions`) and the second **Script** (`text`) outside the fences. Return the raw field values inside. For cast scripts place a single speaker and take heading above each pair in playback order. Honor explicit requests for only one field, a specific schema, or a strict text-only result. For requested JSON put both fields in one editable JSON block, using the destination's actual keys. Use production notes outside the payload if a destination lacks a direction field.

Write one to three direct sentences that a performer can act on. Anchor the voice to the listener, the speaker's intention and the tension under the words. Choose the few audible details that matter, such as pace, breath, pitch movement, projection, rhythm or pauses. Give a neutral line a natural baseline. Avoid generic praise, adjective lists, retelling the scene, visual directions and quoted dialogue. Keep a speaker's baseline consistent, adjusting it when the situation changes. Make every pair usable independently.

Use the first field for the whole performance and the second for speech with momentary changes. Check that the two agree. Keep bracketed tags out of the first field. In a verbatim edit, apply the fidelity check only to the spoken source. Do not send delivery instructions through the text optimizer.

For SpicyAPI Seed TTS 3.0, cap `instructions` at 1,000 characters and `text` at 4,096 including spaces, punctuation and tags. Split longer material naturally into independent pairs. Use the full catalog as a working list on SpicyAPI. It advertises 80+ cues without verifying each spelling. For other targets use the [provider matrix](references/tags.md). See [paired example](references/scenes.md) for the output format.

## Direct the performance

Read [the tag catalog and provider matrix](references/tags.md) before inserting or checking tags. Default to the shared 36-tag core for an unknown interface. Use the 82-tag full profile where documented. Honor any narrower supported list. If inline parsing is off, return plain speech. Do not change provider settings just to gain more tags.

- Use one exact lowercase English direction in ASCII square brackets just before the words whose delivery changes. Leave neutral speech unmarked. Let the initial delivery continue until the turn. Avoid stacking directions, tagging every sentence or forcing emotional escalation.
- Place a discrete vocal event where the sound belongs. Prefer restraint. Avoid pairing an event with a written imitation of the same sound. When preserving written laughter, keep it and omit the redundant cue. A vocal event does not reliably reset the voice.
- Keep speaker identities, accents, ages, actions, camera cues, room sounds, music and edit marks outside the speech. Never invent tags for silence, emphasis, resets or multiple speakers. Use a separately supported SSML mode only when appropriate and verified. Keep inline tags out of XML.
- Split takes at voice changes, deliberate edit points or natural sentence boundaries before the provider cap. Count tags and whitespace. Keep an event with its phrase. Re-establish a necessary direction in each independent request. Never assume the previous request carries it over.

## Work with the official BytePlus skills

If the user wants a script for `seedtts30-pe` to direct, finish the untagged writing first. Supply each clean source take separately from its delivery notes and permitted English tags. Use the catalog to form the requested `supported_tags` list. Keep this handoff optional. If the user already provides an optimized take, check it and avoid a second layer of cues. When using the optimizer, review its returned speech against the destination catalog, then pair it once with the delivery instructions. For example, the optimizer lists `[cheers]` and `[snorts]` outside the HTTP list. Omit unsupported additions. Preserve locked original cues and flag any conflicts. Use the official synthesis skill only for requested BytePlus operations. Keep SpicyAPI and BytePlus credentials and request formats separate. The official optimizer and synthesis tools are separate and neither is a dependency.

## Fit time and deliver

For timed English, start at 145 spoken words per minute unless the brief or a measured take gives a better pace. Subtract fixed gaps, allow time for breaths and events, then budget words using remaining seconds × words per minute ÷ 60. Count what will be spoken, excluding controls. For other languages use a relevant sample or a language-appropriate estimate. Shorten editable copy before accelerating the voice. Flag overlong locked copy. Only measured audio establishes duration.

Use one voice per take. Keep timing, silence, overlap, sound design, voice settings, pronunciation notes, speaker labels and frame IDs outside both paste-ready fields. For an exact pause, specify the gap between independent takes. Keep technical directions out of the speech. Do not invent voice IDs or present a production manifest as an API request.

Before returning, check the arc, continuity, exact wording where locked, character limits, direction scope, tag spelling, speaker order and clean copy boundaries. For tagged or locked text with Python available, check each raw take with [scripts/check.py](scripts/check.py) from this skill directory. Use stdin or UTF-8 files without Markdown fences. Compare matching source slices when splitting a locked text. Without Python, do the same checks manually.

```bash
python3 scripts/check.py --spicyapi --instructions delivery.txt take.txt
python3 scripts/check.py --profile core --source original.txt take.txt
python3 scripts/check.py --profile full --limit 10000 take.txt
```

Use `--spicyapi` with `--instructions` to check the field pair, or alone to check just the spoken text. Use `--profile plain` for untagged copy. Supply the actual provider cap with `--limit` where known. The checker handles inline syntax and exact insertions. Check any additional user allowlist, acting choices and speaker labels by eye. Do not claim to have heard a take unless it was rendered and reviewed.
