"""Phone app end to end in Chromium. Every provider is simulated. Run: python tests/app.py [screenshot folder]"""
import array, base64, functools, http.server, io, json, math, os, re, struct, sys, tempfile, threading, time, urllib.parse, wave, zlib
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import build_app

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
KEY = "test-key-123456"
NANO_KEY = "nano-key-654321"
ROUTER_KEY = "router-key-24680"
TEXT = (ROOT / "tests/signal.txt").read_text(encoding="utf-8").replace("\n*\n", "\n* * *\n")
assert "* * *" in TEXT
HEADERS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, idempotency-key"}

CORE_CHECKS = r"""Promise.all([import('./core.js'), import('./providers.js'), import('./figures.js')]).then(async ([C, P, F]) => {
  const lines = t => C.speeches(C.split(t)).map(r => (r.role ? 'N:' : '?:') + r.source).join('|');
  const same = (a, b) => { if (a !== b) throw Error(a + ' should be ' + b); };
  same(lines("‘Don’t go,’ said Ann. ‘It’s late.’"), "?:‘Don’t go,’|N:said Ann.|?:‘It’s late.’");
  same(lines("'Don't go,' said Ann. 'It's late.'"), "?:'Don't go,'|N:said Ann.|?:'It's late.'");
  same(lines("'Yes!' the boys' father cried."), "?:'Yes!'|N:the boys' father cried.");
  same(lines("The ’90s were James’ best. 'Tis true."), "N:The ’90s were James’ best. 'Tis true.");
  same(lines("“He said, ‘go,’ and I went,” said Bo."), "?:“He said, ‘go,’ and I went,”|N:said Bo.");
  same(lines("« Bonjour, » dit-il."), "?:« Bonjour, »|N:dit-il.");
  const old = "It rained. ‘Go,’ said Ann.";
  const c = {source: old, rows: [{id: 't0001', role: 'Narrator', source: old, instructions: 'Flat.', gap_ms: 1}]};
  C.reopen(c);
  same(C.speeches(c.rows).map(r => r.role).join(), 'Narrator,,Narrator');
  const book = {roles: [{name: 'Narrator', notes: '', voice_id: 'a'}], pronunciation: {}};
  C.applySpeakers(book, [c.rows[1]], C.readLines('{"id":"t0002","role":"Ann"}'));
  same(book.roles.map(r => r.name).join(), 'Narrator,Ann');
  same(c.rows[1].role, 'Ann');
  const tags = new Set(['[whispering]', '[sighs]', '[angry]']);
  // Prices and phone numbers are put in words before any AI reads the text. The manuscript itself stays as it is.
  const aloud = t => { const rows = C.speeches(C.split(t)); F.sayFigures(t, rows, {}, () => false); if (rows.map(r => r.source).join(' ') !== t) throw Error('changed ' + t); return rows.map(r => C.spokenText(r, {})).join(' '); };
  for (const [a, b] of [['$1,000', 'one thousand dollars'], ['£1000', 'one thousand pounds'], ['€1000', 'one thousand euros'], ['¥1000', 'one thousand yen'],
    ['$1,234.56', 'one thousand two hundred thirty-four dollars and fifty-six cents'], ['555-555-5555', 'five five five, five five five, five five five five'],
    ['It cost $1.', 'It cost one dollar.'], ['£2.01 or $0.50?', 'two pounds and one penny or fifty cents?'], ['$2.5m, then $3 million', 'two point five million dollars, then three million dollars'],
    ['Tips of $5–$10.', 'Tips of five to ten dollars.'], ['A $500 reward? Only $500!', 'A five hundred dollar reward? Only five hundred dollars!'], ['Two $20 bills.', 'Two twenty dollar bills.'],
    ['Call (555) 010-0199.', 'Call five five five, zero one zero, zero one nine nine.'], ['On 2026-12-31 in 1984 for US$5.', 'On 2026-12-31 in 1984 for US$5.'], ['Das kostet $5 und nicht mehr.', 'Das kostet $5 und nicht mehr.']]) same(aloud(a), b);
  same(C.placeTags('Pay $1,000 now.', [{tag: 'angry', before: '1,000 now'}], tags).text, 'Pay [angry]$1,000 now.');
  const put = (source, ...t) => C.placeTags(source, t, tags).text;
  same(put('“Well, don’t you see it? See it now.”', {tag: '[Whispering]', before: "don't you"}, {tag: 'angry', before: 'see it now'}), 'Well, [whispering]don’t you see it? [angry]See it now.');
  same(put('“He said (loudly) go.”', {tag: 'angry', before: 'loudly go'}, {tag: 'sighs', before: 'END'}), 'He said [angry](loudly) go.[sighs]');
  same(put('“Go.”', {tag: 'made up', before: 'Go'}, {tag: 'angry', before: 'not there'}), 'Go.');
  same(C.placeTags('Go.', [{tag: 'nope', before: 'Go'}], tags).lost + '', '1');
  const row = {id: 't0001', role: 'Ann', source: '“I will not go there.”'};
  C.applyDirection([row], C.readLines('{"takes":[{"id":"t0001","instructions":"Firm.","text":"I won’t. [angry]Not go there"}]}'), tags);
  same(row.text, 'I will [angry]not go there.');
  // Fenced, thinking aloud, inner quotes, raw line breaks, trailing commas, a cut-off end, and short IDs.
  const broken = '<think>{"id":"t9","role":"No"}</think>Sure!\n```json\n{"takes":[{"id":"t1","instructions":"Say "no" firmly.\nThen stop.","gap_ms":90,"tags":[{"tag":"angry","before":"I will"}]},\n'
    + '{"id":2,"instructions":"Calm.","gap_ms":100,},\n{"id":"t0003","instructions":"Cut off he';
  const got = C.readLines(broken);
  same([...got.keys()].join(), 't0001,t0002,t0003');
  same(got.get('t0001').instructions + got.get('t0001').gap_ms + got.get('t0001').tags[0].tag, 'Say "no" firmly. Then stop.90angry');
  same(got.get('t0002').instructions, 'Calm.');
  same(got.get('t0003').instructions + '', 'undefined');
  same(C.readLines('[{"role":"Ann","id":"t0004"}]').get('t0004').role, 'Ann');
  same(C.readCast('{"roles":[{"name":"Ann","notes":"Old "salt".","voice_id":"x"},{"name":"Bo","no').roles.map(r => r.name + r.voice_id).join(), 'Annx');
  try { C.readLines('I cannot help with that.'); same('read', 'refused'); } catch (e) { if (!e.unreadable || !e.message.includes('I cannot help')) throw e; }
  const tr = {id: 't0001', role: 'Ann', source: '“Go. Now, please.”', text: '[angry]Go. Right now, please.'};
  const retag = (fresh, reply) => { C.applyTags([tr], C.readLines(reply), tags, fresh); return tr.text; };
  same(retag(false, '{"id":"t1","tags":[{"tag":"whispering","before":"Go"},{"tag":"sighs","before":"right now"}]}'), '[angry]Go. [sighs]Right now, please.');
  same(retag(true, '{"id":"t1","tags":[{"tag":"whispering","before":"Go"}]}'), '[whispering]Go. Right now, please.');
  same(C.applyTags([tr], C.readLines('{"id":"t1","tags":[{"tag":"si'), tags, true).missing.length + tr.text, '1[whispering]Go. Right now, please.');
  same(retag(true, '{"id":"t1","tags":[]}'), 'Go. Right now, please.');
  const wb = {pronunciation: {Ann: 'an'}}, wr = C.speeches(C.split('The lead pipe hit Siobhan’s van.\nThey lead in 1984. Siobhan read XIV.'));
  const found = C.readWords('```\n{"word":"Siobhan","say":"shi-VAWN","why":"Irish"}\n{"id":"t1","word":"lead","say":"led"}\n{"word":"XIV","say":"/fɔr/"},\n{"word":"missing","say":"x"}\n{"word":"Ann","say":"anne"}\n{"word":"1984","say":"nineteen eighty-four","id":2}\n{"word":"van","sa');
  same(JSON.stringify(C.applyWords(wb, wr, found, w => w === '1984')), '{"added":["Siobhan","lead"],"held":["1984"]}');
  same(wr.map(r => C.spokenText(r, wb.pronunciation, P.tagWriter({model: C.SEED}))).join('|'), 'The led pipe hit shi-vawn’s van.|They lead in 1984. shi-vawn read XIV.');
  same(C.readWords('NONE').length + '', '0');
  try { C.readWords('Sorry, I'); same('read', 'refused'); } catch (e) { if (!e.unreadable) throw e; }
  // Every model gets tags in its own spelling, and none that it would read aloud.
  const cues = {id: 't0001', role: 'Ann', source: 'x', text: '[whispering]Go  now.[sighs] [sad][tired]Please, [wheezing]Ann.', version: 1}, say = model => C.spokenText(cues, {}, P.tagWriter({model}));
  same(say(C.SEED), cues.text);
  same(say('bytedance/seed-tts-3.0'), cues.text);
  same(say('Elevenlabs-V3'), '[whispers] Go now. [sighs] [sad] [tired] Please, [wheezing] Ann.');
  same(say('elevenlabs/v4/text-to-speech'), say('elevenlabs/eleven-v4'));
  same(say('google/gemini-3.8-flash-tts'), '<whispers> Go now. <sigh> Please, Ann.');
  same(say('xai/grok-tts/text-to-speech'), '<whisper>Go now. [sigh] Please, Ann.</whisper>');
  same(say('Minimax-Speech-2.8-HD'), 'Go now. (sighs) Please, Ann.');
  same(say('voxtral-mini-tts-3-0'), 'Go now. [sigh] [emotion=tired] Please, Ann.');
  same(say('inworld/realtime-tts-2'), '[whisper] Go now. [sigh] [sad] [tired] Please, [wheezing] Ann.');
  same(say('openai/tts-1'), 'Go  now. Please, Ann.');
  same(P.tagWriter({model: 'minimax/speech-02-turbo'}) + '', 'null');
  same([...P.performed({model: 'minimax/speech-2.8-hd/text-to-speech'}, tags)].join(), '[sighs]');
  same([...P.performed({model: 'tts-1'}, tags)].length + '', '0');
  // ElevenLabs and Fish Audio take tags in anyone's words, and ElevenLabs also makes sounds. Other voices never hear those tags.
  const guides = Object.fromEntries(await Promise.all(P.GUIDES.map(async k => [k, C.readGuide(await (await fetch(`tags-${k}.md`)).text())]))), shared = C.parseTags(await (await fetch('tags-seed.md')).text());
  const nano = model => ({type: 'nano', model}), free = P.performed(nano('elevenlabs/eleven-v4'), tags, guides), fish = P.performed(nano('fish-audio/s3-pro'), tags, guides);
  same([free.open, free.effects, free.told, fish.open, fish.effects, P.performed({model: C.SEED}, tags).open].join(), 'true,true,false,true,false,');
  const er = {id: 't0001', role: 'Ann', source: '“Wait. Who is there?”', version: 1};
  C.applyDirection([er], C.readLines('{"id":"t1","instructions":"Afraid.","tags":[{"tag":"Low, gravelly voice","before":"Wait"},{"tag":"door slams","before":"Who is"},{"tag":"tense music","before":"there"},{"tag":"sighs","before":"END"}]}'), free);
  same(er.text, '[low gravelly voice]Wait. [door slams]Who is there?[sighs]');
  same(er.free.join(), '[low gravelly voice],[door slams]');
  same(C.spokenText(er, {}, P.tagWriter(nano('elevenlabs/eleven-v4'))), '[low gravelly voice] Wait. [door slams] Who is there? [sighs]');
  same(C.spokenText(er, {}, P.tagWriter({model: C.SEED})), 'Wait. Who is there?[sighs]');
  same(C.spokenText(er, {}, P.tagWriter(nano('gemini-3.1-flash-tts-preview'))), 'Wait. Who is there? [sighs]');
  const ask = (t, rows = [er]) => C.directPrompt({roles: []}, rows, rows, t), told = P.performed({type: 'spicy', model: 'elevenlabs/v4/text-to-speech', fields: {instructions: true}}, tags, guides);
  same([ask(free).includes('door slams'), ask(free).includes('It hears only the words and the tags'), ask(told).includes('It hears only the words'), ask(fish).includes('door slams'), ask(tags).includes('Allowed tags: whispering')].join(), 'true,true,false,false,true');
  // Each maker's own file says how its voices take tags, and lists tags from that maker and not from Seed.
  const steer = P.performed(nano('inworld/realtime-tts-2'), tags, guides);
  for (const k of P.GUIDES) {
    if (guides[k].advice.length < 300 || guides[k].known.length < 20 || /people who work|^#/m.test(guides[k].advice)) throw Error('The guidance for ' + k + ' cannot be read');
    for (const t of guides[k].known) if (!P.hearable(t)) throw Error(k + ' lists ' + t + ', which the app would leave out');
  }
  same([ask(free), ask(free), ask(steer), ask(fish), ask(fish)].map((t, i) => t.includes(['gunshot, applause', 'in pain', 'lasts until the next one', 'in a hurry tone', 'gunshot'][i])).join(), 'true,false,true,true,false');
  for (const x of ['elevenlabs/v4/text-to-speech', 'elevenlabs/eleven-v4-turbo', 'Elevenlabs-V3', 'elevenlabs/eleven-v3-conversational']) same(P.performed(nano(x), tags, guides).guide, guides.elevenlabs);
  // The same model goes by other names at other services. Whatever it is called, it takes its tags, and only its maker's.
  const hears = {'x-ai/grok-voice-tts-1.0': '[sigh]', 'xai-tts': '[sigh]', 'inworld/inworld-tts-2': '[sigh]', 'inworld/inworld-tts-2-flash': '[sigh]', 'heygen/voice-1/text-to-speech': '[sighs]', 'heygen/heygen-voice-1-turbo:free': '[sighs]', 'qwen-audio-3.1-tts-plus': '[sighing]', 'alibaba/qwen-audio-3.0-tts-flash/text-to-speech': '[sighing]', 'qwen/qwen-audio-3.1-tts-next': '', 'canopylabs/orpheus-3b-0.1-ft': '<sigh>', 'resembleai/chatterbox-turbo': '[sigh]', 'resembleai/chatterbox-multilingual': ''};
  for (const [model, sigh] of Object.entries(hears)) same(model + P.tagWriter({model})?.('[sighs]'), model + (sigh || undefined));
  same([...P.performed({model: 'heygen/heygen-voice'}, shared)].filter(t => ['[in pain]', '[weak]', '[whispering]'].includes(t)).join(), '[whispering]');
  // Recordings from before such a change are found by what was sent then. Models that did not change have nothing older.
  const bk = {roles: [{name: 'Ann', voice_id: 'v'}], pronunciation: {}}, had = model => P.olderKeys({...nano(model), base: 'b'}, bk, cues).map(x => JSON.parse(x.key)[1].input).join('|');
  same(had('heygen/heygen-voice'), '[whispering] Go now. [sighs] [sad] [tired] Please, [wheezing] Ann.');
  same(had('qwen-audio-3.1-tts-plus'), 'Go  now. Please, Ann.');
  same(had('elevenlabs/eleven-v4') + had('fish-audio/s3-pro') + had('xai-tts') + had(C.SEED), '');
  same(had('inworld/realtime-tts-2'), '');
  // A voice that makes sounds is asked for them in narration too. Other voices keep plain narration free of tags.
  const again = t => C.tagPrompt({roles: []}, [er], [er], t, true);
  same([free, told, fish, tags].map(t => [ask(t).includes('narration above all'), ask(t).includes('Plain narration needs none') || ask(t).includes('Most lines need none'), again(t).includes('What does the scene itself sound like')].join('/')).join(), 'true/false/true,true/false/true,false/true/false,false/true/false');
  // Voices are chosen by who says most. Everyone gets the best voice nobody has yet, and up to three suggestions with a reason.
  const play = [['Narrator', 'It was a long and quiet night at the light.'], ['Bo', '“Yes.”'], ['Ann', '“I have waited here for eleven years, and you say yes?”'], ['Bo', '“Yes.”'], ['Cy', '“Hm.”']].map(([role, source], i) => ({id: 't000' + (i + 1), role, source}));
  same(C.castWeight(play).map(x => x.name).join(), 'Ann,Narrator,Bo,Cy');
  same([...C.castWeight(play)[0].with][0].join(), 'Bo,2');
  // Narration is what stands outside quotation marks. The later pieces of a long speech belong to the speech, and a book without marks leaves dialogue alone.
  const rant = C.speeches(C.split('“' + 'I went on and on about it. '.repeat(60).trim() + '” Then I slept.')).map((r, i, all) => ({...r, role: i < all.length - 1 ? 'Bo' : 'Narrator'}));
  same(rant.length > 2 && C.narration(rant).map(r => r.source).join('|'), 'Then I slept.');
  same(C.retold(rant, rant, 'Ann').length, 1);
  // Another quotation inside does not end the speech, and neither does deleting its first piece. Half a speech is still speech.
  const inner = [{role: 'Bo', source: '“' + 'a'.repeat(880) + ' ‘never.’'}, {role: 'Bo', source: 'b'.repeat(60) + '”'}, {role: 'Narrator', source: 'He left.'}];
  for (const rows of [inner, [{...inner[0], cut: true}, ...inner.slice(1)]]) same(C.narration(rows).map(r => r.source).join('|'), 'He left.');
  same(C.narration(inner, [inner[1]]).length, 0);
  // Without marks, whoever talks most is not taken for the teller, unless they are known to be.
  const me0 = [{id: 't0001', role: null, source: '“Hi.”'}];
  const plain = [['Bo', 'Go now.'], ['Bo', 'Go.'], ['Narrator', 'It rained.']].map(([role, source]) => ({role, source}));
  same(C.retold(plain, plain, 'Ann').map(r => r.source).join('|'), 'It rained.');
  // Once it is known which lines are spoken, the rest moves too.
  same(C.unsorted(plain, plain, 'Ann').length + ',' + C.unsorted(plain, plain, 'Bo').length, '2,0');
  const sorted = plain.map((r, i) => ({...r, id: 't000' + (i + 1)}));
  same(C.applyKinds(sorted, C.readLines('{"id":"t1","kind":"narration"}\n{"id":"t2","kind":"speech"}')).missing.map(r => r.id).join(), 't0003');
  same(C.retold(sorted, sorted, 'Ann').map(r => r.id).join(), 't0001,t0003');
  if (!C.speakerPrompt({roles: []}, sorted, sorted).includes('"kind":"narration"}') || C.speakerPrompt({roles: []}, me0, me0).includes('"kind"')) throw Error('The kind is asked for where nothing marks speech');
  // A Narrator who speaks aloud is the “I” of the story, so their words go to the name they get.
  const me = [['Narrator', 'I waited.'], ['Narrator', '“Come in,”'], ['Bo', '“No.”']].map(([role, source]) => ({role, source}));
  same(C.retold(me, me, 'Ann').length, 2);
  const dashes = [['Narrator', 'It rained.'], ['Narrator', 'Hard.'], ['Bo', '— Go.']].map(([role, source]) => ({role, source}));
  same(C.retold(dashes, dashes, 'Ann').map(r => r.source).join('|'), 'It rained.|Hard.');
  same(C.readCast('{"told_by":["Ann"],"roles":[{"name":"Ann","notes":""}]}').told.join(), 'Ann');
  same(C.readCast('{"roles":[{"name":"Ann","notes":""}]}').told.length, 0);
  const troupe = {pronunciation: {}, roles: ['Cy', 'Bo', 'Ann', 'Narrator'].map(name => ({name, notes: '', voice_id: name === 'Narrator' ? 'george' : null}))}, ids = new Set(['george', 'sarah', 'brian', 'will']);
  const vp = C.voicesPrompt(troupe, play, ['Cy', 'Bo', 'Ann'], [...ids].map(id => P.voiceInfo(id, null, 'elevenlabs/eleven-v4')), new Set(['will']));
  for (const x of ['george | Male | Middle-aged | British | Warm, captivating storyteller', 'will | Male | Young | American | Relaxed, laid-back optimist | FAVORITE', '"has_voice":"george"', '"talks_with":["Bo"]']) if (!vp.includes(x)) throw Error('Missing ' + x + ' in ' + vp);
  if (vp.indexOf('{"name":"Ann","notes"') > vp.indexOf('{"name":"Cy","notes"')) throw Error('The lead comes first');
  const pick3 = '{"name":"Cy","voices":[{"id":"sarah","why":"Dry"},{"id":"Brian","why":"Deep"}]}\n{"name":"Ann","voices":[{"id":"george","why":"Warm"},{"id":"sarah","why":"Says "no" well"},{"id":"nobody","why":"x"}]}\n{"name":"Bo","voices":[{"id":"sarah","why":"a"}]}';
  const told3 = C.applyVoices(troupe, play, C.readCast(pick3), ['Cy', 'Bo', 'Ann'], ids, x => x, 'm');
  same(troupe.roles.map(r => r.voice_id).join(), 'brian,,sarah,george');
  same([troupe.roles[2].picks.model, troupe.roles[2].picks.list.map(p => p.id + ':' + p.why).join('/'), told3.map(n => n.text).join()].join(' '), 'm george:Warm/sarah:Says "no" well Bo: sarah already plays Ann');
  same([P.voiceInfo('River', 'River (female)', 'elevenlabs/v4/text-to-speech').sex, P.voiceInfo('sarah', null, 'openai/tts-1').note + ''].join(), 'Female,undefined');
  // NanoGPT takes any ElevenLabs voice ID for v4, so the voices that replace the retired ones are listed by name.
  const real = window.fetch;
  window.fetch = async () => new Response(JSON.stringify({data: ['elevenlabs/eleven-v4', 'Elevenlabs-V3'].map((id, i) => ({id, description: i ? 'Natural voices.' : 'Inline audio tags and custom voice IDs.', supported_parameters: {max_chars: 3000, voices: ['Brian']}}))}));
  const lists = await Promise.all(['elevenlabs/eleven-v4', 'Elevenlabs-V3'].map(model => P.describe({type: 'nano', base: 'https://nano-gpt.com/api/v1', model}, 'k')));
  window.fetch = real;
  same(lists.map(x => x.voices.length).join(), '19,1');
  same(Object.values(P.voiceInfo('8dEUmyPMdDdK91vboYih', null, 'elevenlabs/eleven-v4')).slice(1).join(), 'Sawyer,Male,American,Middle-aged,Midnight storyteller');
  // The writer knows which voice model will read the script, and writes only what that model can use.
  const able = v => { const t = P.performed(v, tags); t.name = 'Test Voice'; t.voice = () => 'Joanne, Female, American'; return t; }, brief = v => C.voiceBrief(able(v));
  for (const [v, want] of [[{type: 'spicy', model: C.SEED}, 'Never ask for the same thing in both'], [nano('gpt-4o-mini-tts'), 'performs no tags'], [nano('Minimax-Speech-2.8-HD'), 'as well as the allowed tags can'],
    [nano('elevenlabs/eleven-v4'), 'then say it in tags'], [nano('Kokoro-82m'), 'It hears only the words. It gets no instructions']]) if (!brief(v).includes(want) || !brief(v).includes('is Test Voice.')) throw Error(v.model + ': ' + brief(v));
  const cast = {roles: [{name: 'Ann', notes: 'Dry.', voice_id: 'j'}]}, deaf = able(nano('Minimax-Speech-2.8-HD'));
  same([C.directPrompt(cast, [er], [er], deaf), C.tagPrompt(cast, [er], [er], deaf, true)].map(p => p.includes('read by Joanne, Female, American') && p.includes('Test Voice')).join(), 'true,true');
  same([C.polishPrompt(cast, [er], er, 'Ann', 'Wait.', '', deaf), C.polishPrompt(cast, [er], er, 'Ann', 'Wait.', '', able({type: 'spicy', model: C.SEED}))].map(p => p.includes('under 160')).join(), 'true,false');
  // Dividers are pauses, never lines. What can be said stays a line, and every other word stays put.
  const cuts = t => C.split(t).map(r => r.break ? '|' : r.source).join(' ');
  for (const m of ['*', '* * *', '***', '-----', '- - -', '———', '~~~', '#', '###', '• • •', '⁂', '_____', '=====', '. . .', '-*-', '\\* \\* \\*', '✦ ✦ ✦', '* * *\u200b', '--oOo--']) same(cuts('Before it.\n\n' + m + '\n\nAfter it.'), 'Before it. | After it.');
  for (const m of ['?', '!', '“…”', '&', '$', '7', 'xxx', '“—”', '— he ran.']) same(cuts('A.\n' + m + '\nB.').includes('|'), false);
  same(cuts('He left. * * * Morning came. ----- “Up!” said Ann.'), 'He left. | Morning came. | “Up!” said Ann.');
  same(cuts('Mr. — — left ----- that night, f*** it, “Wait” — “No.”').includes('|'), false);
  const moved = {source: 'One.\n* * *\nTwo.\nOne.\nTwo.', rows: ['One.', '* * *', 'Two.', 'One.', 'Two.'].map((source, i) => ({id: 't000' + (i + 1), role: null, source, ...i === 3 && {say: {One: 'wun'}}, ...i === 4 && {cut: true}}))};
  C.reopen(moved);
  same(moved.rows.map(r => r.break ? '|' : r.id + (r.say ? 'say' : '') + (r.cut ? 'cut' : '')).join(' '), 't0001 | t0002 t0003say t0004cut');
  // Eleven v4 reads exact sounds. Every other voice keeps the respelling, and a line's own reading wins.
  const ib = {roles: [], pronunciation: {Mara: 'mah-ra'}}, ir = C.speeches(C.split('Siobhan’s lead met Mara and Ross’s van.')), v4 = P.tagWriter(nano('elevenlabs/eleven-v4'));
  if (!C.wordPrompt(ib, ir, true).includes('- Mara: mah-ra') || C.wordPrompt(ib, ir).includes('ipa')) throw Error('The word request is wrong');
  C.applyWords(ib, ir, C.readWords('{"word":"Siobhan","say":"shivawn","ipa":"/ʃɪˈvɔːn/"}\n{"word":"Mara","say":"mah-ra","ipa":"ˈmɑːrə"}\n{"word":"Ross","say":"ross","ipa":"rɒs"}\n{"word":"lead","say":"led","ipa":"LED","id":"t1"}'), () => false);
  same(C.spokenText(ir[0], ib.pronunciation, v4, ib.ipa), '/ʃɪˈvɔːnz/ led met /ˈmɑːrə/ and /rɒsɪz/ van.');
  same(C.spokenText(ir[0], ib.pronunciation, P.tagWriter(nano('Elevenlabs-V3')), ib.ipa), 'shivawn’s led met mah-ra and ross’s van.');
  same(C.spokenText({...ir[0], say: {...ir[0].say, Mara: 'marra'}}, ib.pronunciation, v4, ib.ipa).includes('met marra and') + '', 'true');
  same(ask(free, [{...er, fx: {kind: 'knock'}}]).includes('"sound_after":"knock"') + '', 'true');
  same(JSON.stringify(P.voiceInfo('Emily_v3.1', 'Emily (female, English)')), '{"id":"Emily_v3.1","name":"Emily","sex":"Female","accent":"English"}');
  same(JSON.stringify(P.voiceInfo('ara', 'Ara · female · multilingual')), '{"id":"ara","name":"Ara","sex":"Female"}');
  same(P.voiceInfo('Calm_Woman').name, 'Calm Woman');
  const kb = {roles: [{name: 'Ann', voice_id: 'v'}], pronunciation: {}}, kv = model => ({type: 'nano', base: 'https://n', model});
  same(P.plainKey(kv('bytedance/seed-tts-3.0'), kb, cues) + '', 'null');
  same(JSON.parse(P.plainKey(kv('Elevenlabs-V3'), kb, cues))[1].input, 'Go  now. Please, Ann.');
  const long = 'A line of text.\n'.repeat(6000);
  same(C.sections(long).join(''), long);
  return 'ok';
})"""


def tone(seconds=0.8):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setparams((1, 2, 24000, 0, "NONE", "NONE"))
        w.writeframes(array.array("h", [int(6000 * math.sin(k * 0.06)) for k in range(int(24000 * seconds))]).tobytes())
    return b.getvalue()


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def painting(shade=0, size=64):
    """A small PNG: a sky that gets lighter toward the sea, in a color that depends on `shade`."""
    pixel = lambda x, y: (40 + y * 3, (60 + shade * 50 + y) % 200, (120 - shade * 40) % 200) if (x - 40) ** 2 + (y - 30) ** 2 > 90 else (255, 240, 200)
    rows = b"".join(b"\0" + bytes(v for x in range(size) for v in pixel(x, y)) for y in range(size))
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows)) + part(b"IEND", b"")


def picture_model(id, price, required=(), **props):
    """A picture model as SpicyAPI lists it, with what it accepts."""
    family, task = id.rsplit("/", 1)
    return {"model": id, "family": family, "familyDisplayName": family.split("/")[1].title(), "provider": "x", "modality": "image", "tasks": ["image-to-image" if task == "edit" else task], "enabled": True, "available": True,
            "inputSchema": {"required": ["prompt", *required], "properties": {"prompt": {"maxLength": 5000}, "aspect_ratio": {"enum": ["16:9", "1:1"]}, **props}}, "pricing": [{"variant": "1k", "price": price}], "startingPrice": {"unit": "per_image", "price": price}}


IMAGES = [
    picture_model("x/paint/text-to-image", "0.002", resolution={"enum": ["4k", "1k", "2k"], "default": "2k"}),
    picture_model("x/paint/edit", "0.003", ["image_urls"], prompt={"maxLength": 5000, "x-ui": {"reference_tokens": {"image_urls": "@image_{index}"}}}, image_urls={"maxItems": 2}),
    picture_model("x/paint-lora/text-to-image", "0.02"),
    # Takes characters itself, and its version for pictures only changes one.
    picture_model("x/own/text-to-image", "0.01", reference_image_urls={"maxItems": 9, "description": "Optional reference images guiding style, palette, or subject identity."}),
    picture_model("x/own/edit", "0.01", ["image_url"], image_url={"description": "Primary source image to edit."}, reference_image_urls={"maxItems": 8}),
    picture_model("x/style/text-to-image", "0.01", reference_image_urls={"maxItems": 10, "description": "Reference images that steer the style of the result."}),
    picture_model("x/repaint/text-to-image", "0.01"),
    picture_model("x/repaint/edit", "0.01", ["image_url"], image_url={"description": "Source image. The result keeps its aspect ratio."}),
    picture_model("x/one/text-to-image", "0.01"),
    picture_model("x/one/edit", "0.01", ["image_url"], image_url={"description": "The photo to edit: one JPEG, PNG or WebP image."}),
    picture_model("x/off/text-to-image", "0.01"),
    {**picture_model("x/off/edit", "0.01", ["image_urls"], image_urls={"maxItems": 4}), "available": False},
]


def parts(prompt):
    """Gives every reference picture a part, as the prompt asks."""
    return "".join(f"The figure from Image {n} waits. " for n in re.findall(r"^- Image (\d+): ", prompt, re.M))


class Fake:
    """SpicyAPI chat, catalog and jobs. Loses the first createTask reply to prove a retry reuses the same purchase."""

    def __init__(self):
        self.calls, self.tasks, self.lose, self.slow, self.nano_takes, self.router_takes = [], {}, True, 0, [], []
        self.chapter, self.asked, self.cast_prompt, self.voices_prompt = False, [], "", ""
        self.hold, self.held, self.drop, self.fail = False, [], 0, True
        self.stall, self.retagged, self.lists, self.prompts = None, [], 0, []
        self.covers, self.people, self.painted, self.cut, self.stuck = [], [], [], False, None
        self.scenes, self.moments, self.noimages, self.room = [], [], 0, 0

    def __call__(self, route):
        req = route.request
        url = req.url
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers=HEADERS)
        if url.startswith("https://media.example/picture"):
            assert "authorization" not in req.headers
            return route.fulfill(status=200, headers=HEADERS, body=painting(len(self.tasks)), content_type="image/png")
        if url.startswith("https://media.example/"):
            assert "authorization" not in req.headers
            return route.fulfill(status=200, headers=HEADERS, body=tone(), content_type="audio/wav")
        if url.startswith("https://nano-gpt.com/api/subscription/v1/"):
            return self.nano(route, url.split("nano-gpt.com", 1)[1])
        if url.startswith("https://nano-gpt.com/api/v1/"):
            return self.nano(route, url.split("/api/v1", 1)[1])
        if url.startswith("https://openrouter.ai/api/v1/") and url != "https://openrouter.ai/api/v1/models":
            return self.router(route, url.split("/api/v1", 1)[1])
        if url == "https://openrouter.ai/api/v1/models":
            assert "authorization" not in req.headers
            arena = lambda elo: {"design_arena": [{"arena": "models", "elo": elo}] * 4}
            known = [{"id": f"y/known-{i}", "benchmarks": {**arena(1200 + 20 * i), "artificial_analysis": {"intelligence_index": 20 + 2 * i}}} for i in range(12)]
            return route.fulfill(headers=HEADERS, json={"data": [*known, {"id": "x/model-7:batch", "benchmarks": {"artificial_analysis": {"intelligence_index": 61}}}, {"id": "x/model-3", "benchmarks": arena(1300)}]})
        assert url.startswith("https://api.spicyapi.ai/"), url
        path = url.split(".ai", 1)[1]
        self.calls.append(path)
        if req.headers.get("authorization") != "Bearer " + KEY:
            return route.fulfill(status=401, headers=HEADERS, json={"code": 401, "msg": "Missing credentials"})
        if path.endswith("/models"):
            return route.fulfill(headers=HEADERS, json={"data": [{"id": "x/writer/chat", "task": "chat"}, {"id": "x/soon/chat", "task": "chat"}, {"id": "x/video", "task": "video"}]})
        if "/api/v1/models?task=chat" in path:
            price = {"unit": "per_1k_tokens", "price": "0.0031875"}
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"items": [{"model": "x/writer/chat", "familyDisplayName": "Writer", "available": True, "startingPrice": price},
                                                                                        {"model": "x/soon/chat", "available": False, "startingPrice": price}]}})
        if "/api/v1/models?modality=image&includeSchema=1" in path:
            if self.noimages:
                self.noimages -= 1
                return route.fulfill(status=503, headers=HEADERS, json={"code": 503, "msg": "Not now"})
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"items": [m for m in IMAGES if urllib.parse.unquote(path.partition("&search=")[2]) in m["model"]]}})
        if "/api/v1/models?task=text-to-audio" in path:
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"items": [{"model": "x/music/text-to-audio", "familyDisplayName": "Some Music", "startingPrice": {"unit": "per_request", "price": "0.12"}}, *[
                {"model": f"bytedance/seed-audio-{n}/text-to-audio", "startingPrice": {"unit": "per_second", "price": "0.004"}} for n in ("1.0", "1.5")],
                {"model": "elevenlabs/sound-effects-v3/text-to-audio", "startingPrice": {"unit": "per_second", "price": "0.0036"}}]}})
        if "/api/v1/models?" in path:
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"items": [
                {"model": "x/plain/text-to-speech", "familyDisplayName": "Plain", "startingPrice": {"unit": "per_1k_characters", "price": "0.01"}},
                {"model": "bytedance/seed-speech-3.0/text-to-speech", "familyDisplayName": "Seed Speech 3.0", "startingPrice": {"unit": "per_1k_characters", "price": "0.02"}}]}})
        if "/api/v1/models/" in path and "text-to-audio" in path:
            model = path.split("/api/v1/models/")[1]
            music, eleven = "music" in model, "elevenlabs" in model
            props = {"prompt": {"maxLength": 1000}, **({"duration_seconds": {"minimum": .5, "maximum": 30}, "loop": {}, "prompt_influence": {}} if eleven else {"instrumental": {}} if music else {})}
            price = {"unit": "per_request", "price": "0.12"} if music else {"unit": "per_second", "price": "0.0036" if eleven else "0.004"}
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"model": model, "familyDisplayName": "Some Music" if music else "ElevenLabs Sound Effects V3" if eleven else "Seed Audio 1.5", "inputSchema": {"properties": props}, "startingPrice": price}})
        if "/api/v1/models/" in path:
            props = {"text": {}, "voice_id": {"enum": ["ann", "bob", "cid"], "x-ui": {"enum_labels": {"ann": "Anneliese (female, English)"}}}}
            if "seed-speech-3.0" in path:
                props = {"text": {}, "voice_id": {}, "instructions": {}, "output_format": {"enum": ["mp3", "wav"]}}
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"inputSchema": {"properties": props}, "startingPrice": {"unit": "per_second", "price": "0.004"}}})
        if path.endswith("/chat/completions") and self.drop:
            self.drop -= 1
            return route.abort()
        if path.endswith("/chat/completions") and self.stall:
            self.stall -= 1
        elif path.endswith("/chat/completions") and (self.hold or self.stall == 0):
            return self.held.append(route)
        if path.endswith("/chat/completions"):
            prompt = req.post_data_json["messages"][0]["content"]
            self.prompts.append(prompt)
            ids = [json.loads(x) for x in re.findall(r'^\{"id":"t\d+",.*"line".*$', prompt, re.M)]
            say = lambda text: route.fulfill(headers=HEADERS, json={"choices": [{"message": {"content": text}}]})
            if "You are choosing voices" in prompt:
                self.voices_prompt = prompt
                want = json.loads("[" + prompt.split("Choose for: ")[1].split("\n")[0].rstrip(".") + "]")
                ids = [x.split(" | ")[0] for x in prompt.split("Voices:\n")[1].split("\n\n")[0].split("\n")]
                return say("\n".join(json.dumps({"name": n, "voices": [{"id": ids[(i + k) % len(ids)], "why": f"Suits {n}, reason {k + 1}"} for k in range(3)]})
                                     for i, n in enumerate(want)))
            if self.chapter:
                return self.long(ids, prompt, say)
            if "art director of a publishing house" in prompt:
                self.covers.append(prompt)
                return say(json.dumps({"id": "cover", "instructions": f"{parts(prompt)}A lone lighthouse at dusk, idea {len(self.covers)}. No text."}))
            if "illustrator of a book. Describe" in prompt:
                self.scenes.append(prompt)
                return say(json.dumps({"id": "scene", "instructions": f"{parts(prompt)}A grey harbor in the rain, view {len(self.scenes)}. No text."}))
            if "illustrator of a book. Choose" in prompt:
                self.moments.append(prompt)
                ids = re.findall(r'^\{"id":"(t\d+)"', prompt, re.M)
                return say('{"at":"%s","name":"The boat comes in","who":["Mara","Nobody"]}\n{"at":"%s","name":"Tom at the door","who":["Tom"]}\n{"at":"t9999","name":"Lost"}' % (ids[1], ids[-1]))
            if "character designer for a book" in prompt:
                self.people.append(prompt)
                return say(json.dumps({"id": "person", "instructions": f"A weathered woman in a yellow raincoat, look {len(self.people)}. Watercolor."}))
            if "Describe how one character sounds" in prompt:
                self.polish = prompt
                return say('{"id":"role","instructions":"Low, weathered and unhurried."}')
            if "Describe one " in prompt and "sound designer" in prompt:
                self.polish = prompt
                return say('{"id":"sound","instructions":"Wind moaning through an old stone lighthouse, heard from inside."}')
            if "Respell one word" in prompt:
                self.polish = prompt
                return say('{"id":"say","instructions":"FAWG"}')
            if "Write the guidance it should follow" in prompt:
                self.polish = prompt
                return say('{"id":"guide","instructions":"Keep the lamp room windy and lonely. No music."}')
            if "one line of a full-cast" in prompt:
                self.polish = prompt
                return say('{"id":"t0002","instructions":"Low and urgent, [quiet]almost pleading."}')
            if "tagging editor" in prompt:
                assert len(ids) == 1 or '"line": "[quiet]Almost,"' in prompt or '"line":"[quiet]Almost,"' in prompt
                return say("\n".join(json.dumps({"id": x["id"], "tags": [{"tag": "sighs", "before": "almost"}] if "Almost" in x["line"]
                           else [{"tag": "sighs", "before": "see the light"}] if "light" in x["line"] else []}) for x in ids))
            if "sound designer" in prompt:
                return say(self.sounds)
            if "Find the words" in prompt:
                return say('{"word":"VHF","say":"V H F","why":"radio initials"}\n{"word":"nowhere","say":"no wear"}\n{"word":"light","say":"LITE","why":"a lamp","id":"t2"}')
            if "You are casting" in prompt:
                self.cast_prompt = prompt
                assert TEXT.strip() in prompt
                out = {"roles": [{"name": "Narrator", "notes": "Unhurried and observant.", "voice_id": "audiobookjeremy"},
                                 {"name": "Keeper", "notes": "Calm over a marine radio.", "voice_id": "joanne"},
                                 {"name": "Pilot", "notes": "Tired, relieved.", "voice_id": "bruce"}]}
            else:
                who = {"“Do you see the light?”": "Keeper", "“Almost,”": "Pilot"}
                if "marking up" in prompt:
                    return say("\n".join(json.dumps({"id": x["id"], "role": who.get(x["line"], "Narrator")}) for x in ids))
                takes = [{"id": x["id"], "instructions": "Read this calmly.", "gap_ms": 200, "tags": []} for x in ids]
                assert [x["speaker"] for x in ids if x["line"] in who] == [who[x["line"]] for x in ids if x["line"] in who]
                for t, x in zip(takes, ids):
                    if x["line"] == "“Almost,”":
                        t["tags"] = [{"tag": "quiet", "before": "almost"}]
                    if "clicked" in x["line"]:
                        t["tags"] = [{"tag": "quiet", "before": "somebody rewrote this"}]
                out = {"takes": takes}
            return route.fulfill(headers=HEADERS, json={"choices": [{"message": {"content": "Here:\n```json\n" + json.dumps(out) + "\n```"}}]})
        if path.endswith("/quote"):
            data = {"quoteId": "q", "currency": "USD", "estimatedCost": "0.002", "maxCharge": "0.002", "expiresAt": "2099-01-01T00:00:00Z"}
        elif path.endswith("/createTask"):
            idem, body = req.headers["idempotency-key"], req.post_data_json
            assert body["expectedCost"] == "0.002" and body["quoteId"] == "q"
            if self.fail and "Almost" in body["input"]["text"]:
                self.fail = False
                return route.fulfill(status=500, headers=HEADERS, json={"msg": "Try later"})
            assert self.tasks.setdefault(idem, body) == body
            if self.lose:
                self.lose = False
                return route.abort()
            data = {"taskId": "job_" + idem}
        else:
            assert path.split("job_")[1] in self.tasks
            data = {"state": "processing"} if SHOTS and time.time() < self.slow else {"state": "succeeded", "settled": True, "cost": "0.002", "output": {"assets": [{"url": "https://media.example/" + ("picture" if re.search("text-to-image|/edit$", self.tasks[path.split("job_")[1]]["model"]) else "a")}]}}
        route.fulfill(headers=HEADERS, json={"code": 200, "data": data})


    def long(self, ids, prompt, say):
        """A weak model: refuses once, cuts long replies off, breaks quotes and forgets lines."""
        if "You are casting" in prompt:
            self.cast_prompt = prompt
            return say('{"roles":[{"name":"Narrator","notes":"Calm."},{"name":"Ann","notes":"Says "now" a lot.","voice_id":"joanne_en"},{"name":"Bo","notes":"Gru')
        if "Find the words" in prompt:
            return say("NONE")
        kind = "speakers" if "marking up" in prompt else "tags" if "tagging editor" in prompt else "directions"
        self.asked.append((kind, len(ids)))
        if kind == "tags":
            self.retagged += [x["id"] for x in ids]
        if len(self.asked) == 1:
            return say("I would be glad to help with your chapter!")
        rows = ['{"id":"%s","role":"%s"}' % (x["id"], "Ann" if "Ann" in x["line"] else "Bo" if "“" in x["line"] else "Narrator") if kind == "speakers"
                else '{"id":"%s","tags":[{"tag":"sighs","before":"END"}]}' % x["id"] if kind == "tags"
                else '{"id":"%s","instructions":"Say "it" softly.","gap_ms":150,"tags":[{"tag":"quiet","before":"line number"}]}' % x["id"] for x in ids]
        text = "\n".join(rows[1:] if len(rows) > 5 else rows)
        say(text[:int(len(text) * 0.7)] if len(rows) > 20 else text)

    def router(self, route, path):
        """OpenRouter lists voices in one place, and formats and voice names in another. This model only sends bare samples."""
        assert route.request.headers.get("authorization") == "Bearer " + ROUTER_KEY
        if path == "/models?output_modalities=speech":
            return route.fulfill(headers=HEADERS, json={"data": [{"id": "x/open-voice", "name": "X: Open Voice", "supported_voices": ["mara", "finn"], "created": 9, "pricing": {"prompt": "0.00001", "completion": "0"}}]})
        if path == "/audio/speech/models":
            return route.fulfill(headers=HEADERS, json={"data": [{"id": "x/open-voice", "output_modalities": [{"type": "speech", "supported_parameters": {"response_format": {"values": ["pcm"]}, "voice": {"values": ["mara", "finn"]}}}]}]})
        assert path == "/audio/speech", path
        self.router_takes.append(route.request.post_data_json)
        route.fulfill(headers=HEADERS, body=tone()[44:], content_type="audio/pcm;rate=24000;channels=1")

    def nano(self, route, path):
        """NanoGPT returns the audio itself and lists music models among its voices."""
        self.calls.append("nano" + path)
        if route.request.headers.get("authorization") != "Bearer " + NANO_KEY:
            return route.fulfill(status=401, headers=HEADERS, json={"error": {"message": "Malformed API key."}})
        if path.startswith("/image-models"):
            one = lambda id, price, **more: {"id": id, "name": id.split("/")[1].title(), "architecture": {"input_modalities": ["text"]}, "tags": ["text-to-image"], "pricing": {"per_image": price}, "supported_parameters": {"resolutions": list(price), **({"max_prompt_characters": self.room} if self.room else {})}, **more}
            return route.fulfill(headers=HEADERS, json={"data": [one("x/brush", {"512x512": .01, "1024x1024": .03, "2048x2048": .2}), one("x/fixer", {"auto": .04}, tags=["image-edit"]), one("x/crayon", {"1024x1024": .01}),
                one("x/brush/edit", {"1024x1024": .05}, tags=["image-edit"], architecture={"input_modalities": ["text", "image"]}, supported_parameters={"resolutions": ["1024x1024"], "max_input_images": 2})]})
        if path == "/images/generations":
            self.painted.append(route.request.post_data_json)
            if self.cut:
                self.cut = False
                return route.abort()
            return route.fulfill(headers=HEADERS, json={"data": [{"b64_json": base64.b64encode(painting(len(self.painted))).decode()}]})
        if path.startswith("/audio-models"):
            return route.fulfill(headers=HEADERS, json={"data": [
                {"id": "bytedance/seed-tts-3.0", "created": int(time.time()), "pricing": {"per_thousand_chars": 0.02},
                 "supported_parameters": {"max_chars": 10000, "voices": ["joanne_en", "adrian_en", "spencer_en", "dean_en", "tina_zh"]}},
                {"id": "some/music", "pricing": {"per_generation": 0.1}, "supported_parameters": {}}]})
        if path.startswith("/api/subscription"):
            return route.fulfill(headers=HEADERS, json={"data": [{"id": "x/model-0", "name": "Model 0"}, {"id": "x/extra", "name": "Extra", "owned_by": "zhipu"}]})
        if path.startswith("/models"):
            self.lists += 1
            if self.lists == 1:
                return route.abort()
            model = lambda i, plan, by=1, price=1.25: {"id": f"x/model-{i}", "name": f"Model {i}", "subscription": {"included": plan, "inputTokenMultiplier": by},
                                                       "pricing": {"prompt": price, "completion": price and 20}, "created": i, "owned_by": "openai" if i % 2 else "gemini", "capabilities": {"reasoning": i > 5}}
            return route.fulfill(headers=HEADERS, json={"data": [model(0, True), model(1, True, 2), model(2, False), model(3, False, 1, None), *[model(i, False) for i in range(4, 12)], {**model(12, False), "available": False}]})
        assert path == "/audio/speech", path
        if self.stuck is not None:
            return self.stuck.append(route)
        self.nano_takes.append(route.request.post_data_json)
        route.fulfill(headers=HEADERS, body=tone(), content_type="audio/wav")


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        site = Path(tmp) / "site"
        build_app.build(site)
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        home = f"http://localhost:{server.server_port}/"
        b = p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        ctx = b.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2, is_mobile=True, has_touch=True,
                            accept_downloads=True, color_scheme=os.getenv("SCHEME", "light"))
        fake, errors = Fake(), []
        ctx.route(re.compile("^https://"), fake)
        pg = ctx.new_page()
        pg.set_default_timeout(6000)
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Content Security" in m.text else None)
        shot = 0

        def snap(name):
            nonlocal shot
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), name + " scrolls sideways"
            small = pg.evaluate("""[...document.querySelectorAll('button,.button,select')].filter(e => e.offsetParent && !e.closest('[inert]'))
                .filter(e => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map(e => e.textContent)""")
            assert not small, f"{name} has small tap targets: {small}"
            if SHOTS:
                shot += 1
                pg.wait_for_timeout(450)
                pg.screenshot(path=str(SHOTS / f"{shot:02}-{name}.png"))

        def tap(name):
            pg.get_by_role("button", name=name, exact=True).last.click()

        def message(text):
            try:
                pg.locator("#message", has_text=text).wait_for()
            except Exception as e:
                raise AssertionError(f"Expected {text!r}, saw {pg.locator('#message').text_content()!r}") from e

        def tab(name):
            pg.locator(f'[data-tab="{name}"]').click()

        def until(ready):
            for _ in range(120):
                if ready():
                    return
                pg.wait_for_timeout(50)
            raise AssertionError(pg.locator("#stage").inner_text() + pg.locator("#message").text_content())

        def heading(text):
            pg.get_by_role("heading", name=text, exact=True).wait_for()

        pg.goto(home)
        heading("Your story, performed by a full cast")
        snap("welcome")
        # Nothing is chosen for you. A service comes first, then its key, then a tap on a model.
        row = lambda text: pg.get_by_role("button", name=re.compile(text)).last.click()
        tap("Settings")
        assert pg.get_by_role("button", name=re.compile("Not chosen yet")).count() == 4
        snap("first-settings")
        row("^Writer")
        heading("Which service do you use?")
        snap("service")
        row("^SpicyAPI")
        assert pg.get_by_role("link", name="Get a key from SpicyAPI").get_attribute("href") == "https://spicyapi.ai"
        snap("key")
        pg.get_by_label("Your SpicyAPI key").fill(KEY)
        tap("Save")
        pg.locator(".cost").first.wait_for(state="attached")
        assert pg.locator(".cost").all_text_contents() == ["$3.19"]
        snap("writers")
        row("^Writer ?.*3.19")
        pg.get_by_role("button", name=re.compile("^Writer.*Writer on SpicyAPI")).wait_for()
        tap("Close")
        tap("Start a book")
        pg.get_by_label("Book title").fill("Signal")
        pg.get_by_label("Text", exact=True).fill(TEXT)
        pg.wait_for_timeout(100)
        pg.reload()  # A half-finished chapter survives the app being closed.
        assert pg.get_by_label("Text", exact=True).input_value() == TEXT
        snap("text")
        tap("Continue")
        heading("Chapter 1")
        pg.get_by_label("Guidance for the AI (optional)").fill("Keep it salty & cost $& nothing.")
        snap("setup")

        # One tap casts and directs. A dropped connection is retried, and the phone closing the app loses nothing.
        fake.hold = True
        tap("Prepare with AI")
        # The voices are still missing, so the app asks at the moment it needs them, at the service you already use.
        pg.get_by_role("heading", name="Voices").wait_for()
        assert pg.locator("dialog[open]").last.locator('[aria-pressed="true"]').count() == 0  # No service is filled in for you.
        row("^SpicyAPI")
        snap("pick-voices")
        row("^Seed Speech 3.0")
        heading("Finding your characters")
        pg.locator("#steps li").nth(3).wait_for()
        assert pg.locator("#steps .current").inner_text() == "Finding your characters"
        assert pg.evaluate("getComputedStyle(document.querySelector('#steps .current')).backgroundColor") == "rgba(0, 0, 0, 0)"
        assert pg.evaluate("navigator.mediaSession.metadata.title") == "Finding your characters"
        snap("working")
        until(lambda: fake.held)
        pg.reload()
        heading("Pick up where you left off?")
        snap("resume")
        fake.hold, fake.drop = False, 1
        fake.held.clear()
        tap("Continue")
        message("Found Keeper, Pilot.")
        tap("See")
        # Respelled words are news, not a problem.
        heading("Good to know")
        pg.get_by_role("button", name=re.compile("^2 tricky words respelled: VHF, light")).wait_for()
        pg.get_by_role("button", name=re.compile("^1 tag did not fit and was left out")).wait_for()
        snap("check")
        tap("Close")
        heading("Meet your cast")
        assert pg.locator(".chip.warn").count() == 0
        assert sum("chat/completions" in c for c in fake.calls) == 6, fake.calls
        # Guidance reaches every step, also after the app was closed.
        assert len(fake.prompts) == 4 and all(p.count("Keep it salty & cost $& nothing.") == 1 for p in fake.prompts)
        snap("cast")
        # You choose which of a character's lines the voices read, and it is remembered.
        pg.locator(".role", has=pg.get_by_role("heading", name="Narrator", exact=True)).locator(".voice").click()
        pick = pg.locator("dialog .item.card")
        was = pick.locator("b").text_content()
        pick.click()
        heading("Audition line")
        snap("audition-lines")
        pg.locator("dialog").last.locator(".long .item").filter(has_not_text=was).first.click()
        pick.filter(has_not_text=was).wait_for()
        snap("audition-chosen")
        # AI suggests three voices with a reason each. They come first, and nothing changes until one is chosen.
        tap("Suggest voices")
        pg.get_by_text("Suits Narrator, reason 1").wait_for()
        assert pg.locator(".why").count() == 3 and "Out beyond the pier" in fake.voices_prompt
        tap("Suggested")
        assert pg.locator(".pair").count() == 3
        snap("suggested")
        tap("Close")
        assert pg.locator(".role .voice").first.inner_text() == "Dean"
        tap("Hear Joanne")
        pg.locator(".playing").wait_for()
        pg.get_by_role("button", name="Joanne", exact=True).click()
        tap("Female")
        tap("British")
        pg.get_by_role("button", name=re.compile("^H ?Harriet")).click()
        tap("Star Harriet")
        snap("voices")
        tap("Use Harriet")
        pg.get_by_role("button", name="Harriet", exact=True).click()
        tap("Star Joanne")
        tap("Close")
        pg.get_by_role("button", name="Harriet", exact=True).click()
        tap("Starred")
        assert pg.locator(".pair").count() == 2
        assert pg.locator('.pair [aria-pressed="true"]').count() == 2
        snap("starred")
        pg.get_by_role("button", name=re.compile("^J ?Joanne")).click()
        tap("Use Joanne")
        pg.get_by_role("button", name="Joanne", exact=True).wait_for()
        # The wand works on a character too, from what they say and the voice they have.
        tap("Edit Keeper")
        how = pg.get_by_label("How they sound")
        assert how.input_value() == "Calm over a marine radio."
        tap("Improve this description")
        pg.get_by_text("Improved.").wait_for()
        assert how.input_value() == "Low, weathered and unhurried."
        assert '"Calm over a marine radio."' in fake.polish and "The voice already chosen: Joanne" in fake.polish
        assert "<lines_they_speak>\n“Do you see the light?”\n</lines_they_speak>" in fake.polish and "- Pilot: Tired, relieved." in fake.polish and "- Keeper:" not in fake.polish
        snap("character")
        tap("Undo")
        assert how.input_value() == "Calm over a marine radio."
        tap("Improve this description")
        pg.get_by_text("Improved.").wait_for()
        tap("Save")
        pg.get_by_text("Low, weathered and unhurried.").wait_for()
        tap("Edit Keeper")
        how.fill("Calm over a marine radio.")
        tap("Save")
        pg.get_by_text("Calm over a marine radio.").wait_for()
        # A new character needs a name first, and nothing is sent without one.
        tap("Someone missing?")
        pg.get_by_role("button", name=re.compile("^Add them myself")).click()
        sent = len(fake.prompts)
        tap("Improve this description")
        pg.get_by_text("Enter a name first.").wait_for()
        assert len(fake.prompts) == sent
        tap("Close")
        tap("See the script")
        heading("The script")
        snap("script")
        tap("Tools")
        snap("tools")
        tap("Close")
        tap("Tools")
        row("^Pronunciation ?2 words")
        pg.get_by_role("button", name=re.compile("VHF → V H F ?radio initials · 1 line here")).wait_for()
        snap("words")
        pg.get_by_role("button", name=re.compile("light → lite ?a lamp · Only line 2")).click()
        snap("word")
        pg.get_by_label("Said as").fill("lyte")  # Trying a word keeps the edit.
        tap("Try it in a line")
        pg.get_by_text("Said as: light → lyte").wait_for()
        snap("said-as")
        tap("Close")
        tap("Tools")
        row("^Pronunciation ?2 words")
        pg.get_by_role("button", name=re.compile("light → lyte")).click()
        tap("Remove")
        tap("Add a word")
        pg.get_by_label("Written as").fill("fog")
        tap("Suggest how to say it")
        pg.get_by_text("Suggested.").wait_for()
        assert pg.get_by_label("Said as").input_value() == "fawg" and 'Word: "fog"' in fake.polish
        snap("word-wand")
        tap("Save")
        pg.get_by_role("button", name=re.compile("fog → fawg")).click()
        tap("Remove")
        tap("Close")
        # The optional tagging pass adds to what is there, never on top of it, and can be undone.
        tap("Tools")
        row("^Tags")
        assert pg.get_by_label("Guidance for the AI (optional)").input_value() == "Keep it salty & cost $& nothing."
        pg.get_by_label("Guidance for the AI (optional)").fill("More sighs.")
        snap("tags")
        tap("Add more tags")
        message("1 line changed, 1 more tag. Undo it under Tags.")
        assert "More sighs." in fake.prompts[-1] and "salty" not in fake.prompts[-1]
        assert pg.locator(".line", has_text="Do you").text_content().endswith("“Do you sighssee the light?”")
        assert pg.locator(".line", has_text="Almost").locator(".cue").count() == 1
        tap("Tools")
        row("^Tags")
        tap("Undo the last tag pass")
        message("Tags put back.")
        tap("Tools")
        row("^Tags")
        pg.get_by_label("Always do a second pass").check()
        tap("Close")
        pg.locator(".line", has_text="Do you see the light?").click()
        snap("line")
        # The wand on the words adds tags and nothing else.
        tap("Add tags to this line")
        pg.get_by_text("Tags added.").wait_for()
        assert pg.get_by_label("Words").input_value() == "Do you [sighs]see the light?"
        snap("tag-wand")
        tap("Undo")
        assert pg.get_by_label("Words").input_value() == "Do you see the light?"
        # The wand works from your note, can be undone, and never writes tags into the direction.
        pg.get_by_label("How to say it").fill("more urgent")
        pg.evaluate("const p = Audio.prototype.play; window.sounds = new Set(); HTMLMediaElement.prototype.play = function () { sounds.add(this); return p.call(this); }; 0")
        fake.hold = True
        tap("Improve this direction")
        until(lambda: fake.held)
        assert pg.evaluate("[...sounds].filter(a => a.loop && !a.paused).length") == 1
        fake.hold = False
        fake(fake.held.pop())
        pg.get_by_text("Improved.").wait_for()
        assert pg.evaluate("[...sounds].filter(a => !a.paused).length") == 0
        assert '"more urgent"' in fake.polish and "Speaker: Keeper (Calm over a marine radio.)" in fake.polish
        assert pg.get_by_label("How to say it").input_value() == "Low and urgent, almost pleading."
        snap("wand")
        tap("Undo")
        assert pg.get_by_label("How to say it").input_value() == "more urgent"
        pg.get_by_label("How to say it").fill("Read this calmly.")
        tap("Close")

        # Nothing is bought until you tap it, and then it starts without asking about a price.
        assert not any("createTask" in c for c in fake.calls)
        tab("listen")
        heading("Ready for the recording")
        snap("ready")
        tap("Record the chapter")
        message("1 had a problem. Tap record to try again. 1 thing to check.")
        snap("problem")
        fake.slow = time.time() + 2
        tap("Record the rest")
        if SHOTS:
            pg.get_by_role("heading", name=re.compile("^Recording")).wait_for()
            snap("recording")

        # Recording runs straight into the finished chapter and its player.
        pg.locator(".wave").wait_for()
        assert len(fake.tasks) == 5, "A retry must not buy a take twice"
        sent = [t["input"]["text"] for t in fake.tasks.values()]
        assert "The V H F radio clicked twice." in sent and "[quiet]Almost," in sent
        pg.locator(".now", has_text="Do you see the light?").wait_for()
        snap("player")
        pg.get_by_label("Position").fill("4.5")
        pg.locator(".now", has_text="came the reply.").wait_for()
        tap("Save or share")
        snap("share")
        with pg.expect_download() as d:
            pg.get_by_role("button", name=re.compile("^Save MP3")).click()
        assert d.value.suggested_filename == "Signal - Chapter 1.mp3" and d.value.path().stat().st_size > 20000
        tap("Save or share")
        with pg.expect_download() as d:
            pg.get_by_role("button", name=re.compile("^Save WAV")).click()
        with wave.open(str(d.value.path())) as w:
            seconds = w.getnframes() / w.getframerate()
        assert 6 < seconds < 8, seconds

        # The finished chapter is still there after a restart, and the back button walks home.
        pg.locator("#stage").wait_for(state="hidden")
        pg.reload()
        pg.locator(".wave").wait_for()
        pg.go_back()
        heading("Your books")
        snap("library")
        pg.locator(".shelf button").click()
        heading("Signal")
        pg.locator("#view").get_by_text(re.compile("Ready to listen|left$|Finished · ")).wait_for()
        snap("book")
        tap("More")
        snap("book-menu")
        pg.get_by_role("button", name=re.compile("^Change the cover")).click()
        snap("covers")
        tap("Cover 6")
        pg.get_by_role("button", name=re.compile("^Chapter 1")).click()
        pg.locator(".wave").wait_for()

        # Changing a pause makes the mix out of date. It is joined again by itself, for free.
        tab("script")
        pg.locator(".line", has_text="Do you see the light?").click()
        pg.get_by_text("Pause and volume").click()
        pg.get_by_label("Pause after").fill("900")
        tap("Close")
        before = len(fake.calls)
        tap("Listen")
        pg.locator(".wave").wait_for()
        assert len(fake.calls) == before

        # Keys: encrypted at rest, still there after a restart, lockable with a passkey.
        stored = """async () => { const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
            const v = await new Promise(r => { const q = d.transaction('kv').objectStore('kv').getAll(); q.onsuccess = () => r(q.result); });
            return v.map(x => x?.data ? new TextDecoder().decode(x.data) : JSON.stringify(x)).join(); }"""
        assert KEY not in pg.evaluate(stored) and KEY not in pg.evaluate("JSON.stringify({...localStorage})")
        cdp = ctx.new_cdp_session(pg)
        cdp.send("WebAuthn.enable")
        cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {"protocol": "ctap2", "ctap2Version": "ctap2_1", "transport": "internal",
                 "hasResidentKey": True, "hasUserVerification": True, "isUserVerified": True, "hasPrf": True}})
        tap("Back")
        heading("Signal")
        tap("Back")
        heading("Your books")
        tap("Settings")
        snap("settings")
        pg.get_by_label("Ask for my fingerprint").check()
        pg.wait_for_function(f"({stored})().then(x => x.includes('salt'))")
        pg.reload()
        assert pg.evaluate("import('./store.js').then(async s => { await s.vault.load(); return s.vault.locked; })")
        tap("Settings")
        pg.get_by_role("button", name=re.compile("^SpicyAPI key ?Saved")).wait_for()

        # Another voice model brings its own voices and drops Seed-only fields.
        row("^Voices")
        pg.get_by_role("button", name=re.compile("^Seed Speech 3.0 ?In use")).wait_for()
        snap("model")
        row("^Plain")
        pg.get_by_role("button", name=re.compile("^Voices.*Plain on SpicyAPI")).wait_for()
        tap("Close")
        pg.locator(".shelf button").click()
        pg.get_by_role("button", name=re.compile("^Chapter 1")).click()
        tab("cast")
        assert pg.get_by_role("button", name="Choose a voice").count() == 3
        pg.get_by_role("button", name="Choose a voice").nth(1).click()
        # While another tab is at work, nothing can be bought here too.
        pg.evaluate("() => { navigator.locks.request('studio-work', () => new Promise(r => { window.letGo = r; })); }")
        bought = len(fake.tasks)
        tap("Hear Bob")
        pg.locator("dialog [role=status]", has_text="already working in another tab").wait_for()
        pg.evaluate("window.letGo()")
        assert len(fake.tasks) == bought
        # A voice without a ready-made preview reads a line of the character's from the story. It costs once and is kept.
        line = pg.locator("dialog .item", has_text="Audition line, from your story").locator("b").text_content()
        snap("audition")
        before = len(fake.tasks)
        tap("Hear Anneliese")
        pg.locator("dialog .playing").wait_for()
        assert len(fake.tasks) == before + 1
        said = list(fake.tasks.values())[-1]["input"]["text"]
        assert re.sub(r"\W", "", re.sub(r"\[.*?\]", "", said)) == re.sub(r"\W", "", line), (said, line)
        pg.locator("dialog .playing").click()
        tap("Hear Anneliese")
        pg.locator("dialog .playing").wait_for()
        assert len(fake.tasks) == before + 1, "A sample is bought once"
        pg.get_by_role("button", name=re.compile("^Anneliese ?Female · English ?Kept on your phone, free to play$")).click()
        tap("Use Anneliese")
        tab("script")
        pg.locator(".line", has_text="Do you see the light?").click()
        # The audition was a real take, so the line needs no recording and costs nothing more.
        tap("Play")
        tap("Close")
        assert len(fake.tasks) == before + 1
        assert list(fake.tasks.values())[-1]["input"] == {"text": "Do you see the light?", "voice_id": "ann"}

        # Switching back restores the first cast and its finished chapter.
        tap("Back")
        heading("Signal")
        tap("Back")
        heading("Your books")
        tap("Settings")
        pg.get_by_role("button", name=re.compile("^Voices")).click()
        tap("Type a model name")
        pg.get_by_label("Model name").fill("bytedance/seed-speech-3.0/text-to-speech")
        tap("Save")
        pg.get_by_role("button", name=re.compile("^Voices.*Seed Speech")).wait_for()
        tap("Close")
        pg.locator(".shelf button").click()
        pg.get_by_role("button", name=re.compile("^Chapter 1")).click()
        pg.locator(".wave").wait_for()
        tab("cast")
        pg.get_by_role("button", name="Joanne", exact=True).wait_for()

        # NanoGPT has the same Seed voices under other IDs, so the cast carries over.
        tap("Back")
        heading("Signal")
        tap("Back")
        heading("Your books")
        tap("Settings")
        # Its key has a place in Settings before the service is ever chosen, and adding it offers the switch.
        pg.get_by_text(re.compile("^Add another service")).click()
        snap("services")
        pg.get_by_role("button", name=re.compile("^NanoGPT key ?Tap to add")).click()
        pg.get_by_label("Your NanoGPT key").fill(NANO_KEY)
        tap("Save")
        heading("Use NanoGPT for")
        pg.get_by_role("button", name=re.compile("^Choose a sound maker ?Not chosen yet")).wait_for()
        snap("nano-offer")
        # Writer models show what a subscription covers. The list survives a dropped connection.
        row("^Choose a writer")
        pg.get_by_role("button", name=re.compile("^Model 1 ")).wait_for()
        assert fake.lists == 2
        assert sorted(set(pg.locator(".cost").all_text_contents())) == ["$1.25 · $20.00", "Plan", "Plan ×2", "Varies"]
        snap("plan")
        pg.get_by_role("button", name="Plan", exact=True).click()
        assert sorted(pg.locator(".cost").all_text_contents()) == ["Plan", "Plan", "Plan ×2"]
        pg.get_by_role("button", name="Plan", exact=True).click()
        pg.get_by_role("button", name="Paid", exact=True).click()
        assert pg.locator(".cost").count() == 10 and pg.locator(".cost.plan").count() == 0
        pg.get_by_role("button", name="Paid", exact=True).click()
        # Filters combine across groups and say how many models each would leave.
        tap("Filters")
        pg.locator(".facet .chip", has_text="Reasoning").click()
        pg.locator(".facet .chip", has_text="Google").click()
        snap("filters")
        tap("Show 3 models")
        pg.get_by_role("button", name=re.compile("^Sort by")).click()
        row("^Newest")
        assert pg.locator(".long .item b").all_text_contents() == ["Model 10", "Model 8", "Model 6"]
        pg.get_by_role("button", name=re.compile("^Sort by")).click()
        row("^Benchmark score")
        pg.get_by_text("3 of 13 models").wait_for()
        snap("filtered")
        tap("Filters · 2")
        tap("Clear filters")
        tap("Show 13 models")
        # Measured scores come first, then estimated ones, then models nobody has scored, newest first.
        pg.get_by_text(re.compile("^Score 61")).wait_for()
        pg.get_by_text(re.compile("^Score about 30")).wait_for()
        assert pg.locator(".long .item b").all_text_contents()[:4] == ["Model 7", "Model 3", "Model 11", "Model 10"]
        snap("capable")
        pg.get_by_role("button", name=re.compile("^Sort by")).click()
        row("^Cheapest")
        # A tap chooses, and the offer goes on with what is left. The list is kept, and fetched again only when asked.
        row("^Model 1 .*Plan ×2")
        heading("Use NanoGPT for")
        pg.get_by_role("button", name=re.compile("^Choose a writer")).wait_for(state="detached")
        row("^Done")
        row("^Writer.*Model 1 on NanoGPT")
        pg.get_by_role("button", name=re.compile("^Model 1 ?In use")).wait_for()
        assert fake.lists == 2 and pg.get_by_role("button", name="Sort by: Cheapest").count() == 1
        tap("Refresh the list")
        until(lambda: fake.lists == 3)
        # Back to SpicyAPI for writing. It still knows which model you used there.
        tap("SpicyAPI")
        row("^Writer ?Used last")
        pg.get_by_role("button", name=re.compile("^Writer.*Writer on SpicyAPI")).wait_for()
        row("^Voices")
        tap("NanoGPT")
        pg.get_by_role("button", name=re.compile("^Seed TTS 3.0|seed-tts-3.0")).last.wait_for()
        assert pg.get_by_text("some/music").count() == 0
        # NanoGPT dates every voice model with the time of the request. That is no release date, so none is shown.
        assert pg.locator("dialog").last.get_by_text(re.compile(r" 20\d\d$|^Newest")).count() == 0
        snap("nano-models")
        row("[Ss]eed.[Tt][Tt][Ss].3.0")
        pg.get_by_role("button", name=re.compile("^Voices.*NanoGPT")).wait_for()
        assert NANO_KEY not in pg.evaluate(stored)
        tap("Close")
        pg.locator(".shelf button").click()
        pg.get_by_role("button", name=re.compile("^Chapter 1")).click()
        tab("cast")
        pg.get_by_role("button", name="Joanne", exact=True).wait_for()
        tap("Hear Joanne")
        pg.locator(".playing").wait_for()
        tab("script")
        tap("Record the chapter")
        pg.locator(".wave").wait_for()
        assert len(fake.nano_takes) == 5
        assert {"model": "bytedance/seed-tts-3.0", "voice": "joanne_en", "input": "Do you see the light?", "instructions": "Read this calmly."} in fake.nano_takes

        # A deleted line leaves the script and the audio. It comes back in place, with its recording.
        tab("script")
        heading("The script")
        before = pg.locator(".line").all_inner_texts()

        def delete(text):
            pg.locator(".line", has_text=text).click()
            tap("Delete line")
            pg.locator(".line", has_text=text).wait_for(state="detached")
            message("Line deleted.")

        delete("Do you see the light?")
        snap("deleted")
        tap("Undo")
        message("Line brought back.")
        assert pg.locator(".line").all_inner_texts() == before
        delete("Do you see the light?")
        delete("came the reply")
        tab("listen")
        pg.locator(".wave").wait_for()
        cues = """async () => { const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
            const a = await new Promise(r => { const q = d.transaction('audio').objectStore('audio').getAll(); q.onsuccess = () => r(q.result); });
            return a.filter(x => x.cues).map(x => x.cues.map(c => [c.id, c.start, c.end])).at(-1); }"""
        kept = pg.evaluate(cues)
        assert len(kept) == 3 and kept[2][1] - kept[1][2] > 0.8, kept  # The scene break keeps its pause.
        pg.reload()
        tap("More")
        pg.get_by_role("button", name=re.compile("^Deleted lines ?2 lines")).click()
        snap("deleted-lines")
        tap("Bring them all back")
        message("2 lines brought back.")
        tab("script")
        heading("The script")
        assert pg.locator(".line").all_inner_texts() == before
        tab("listen")
        pg.locator(".wave").wait_for()
        assert len(pg.evaluate(cues)) == 5 and len(fake.nano_takes) == 5
        tab("cast")

        # Dialogue styles, apostrophes, and a chapter that was directed without casting.
        assert pg.evaluate(CORE_CHECKS) == "ok"

        tap("More")
        pg.get_by_role("button", name=re.compile("^Settings ?AI services")).click()
        heading("API keys")
        tap("Close")

        # A long chapter with a model that keeps breaking its replies still ends up complete, word for word.
        tap("Back")
        heading("Signal")
        pg.get_by_role("button", name=re.compile("Add a chapter")).first.click()
        story = "\n\n".join(f"“Ann speaks line number {i}, clearly.”\n\n“Then comes line number {i}.”\n\nThey waited{'' if i != 5 else ' with $1,234.56 in cash and rang 555-010-0199'}." for i in range(60))
        pg.get_by_label("Text", exact=True).fill(story)
        tap("Continue")
        fake.chapter = fake.hold = True
        tap("Prepare with AI")
        # The app stays usable while it works, and the job stays with its own chapter.
        tap("Keep using the app")
        pg.locator("#job", has_text="Finding your characters").wait_for()
        tap("Back")
        heading("Signal")
        pg.get_by_text(re.compile("^Finding your characters")).nth(1).wait_for()
        snap("browse")
        pg.get_by_role("button", name=re.compile("^Chapter 1")).click()
        tab("script")
        pg.locator(".line", has_text="Do you see the light?").click()
        pg.locator("dialog h1", has_text=" of 5").wait_for()
        snap("busy")
        tap("Close")
        fake.hold = False
        until(lambda: fake.held)
        fake(fake.held.pop())
        message("Chapter 2: Found Ann, Bo.")
        assert pg.locator("#job").is_hidden()
        heading("The script")
        assert pg.locator(".line").count() == 5
        tap("Back")
        heading("Signal")
        pg.get_by_role("button", name=re.compile("^Chapter 2")).click()
        pg.locator("#stage").wait_for(state="hidden", timeout=20000)
        assert "Do not choose voices yet" in fake.cast_prompt and "joanne_en" in fake.voices_prompt and len(re.findall(r"\| FAVORITE$", fake.voices_prompt, re.M)) == 1
        rows = pg.evaluate("""async () => { const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
            const b = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
            return b[0].chapters[1].rows; }""")
        bad = [r for r in rows if not r["role"] or r["instructions"] != 'Say "it" softly.']
        assert not bad, (len(bad), bad[:2], fake.asked, pg.locator("#message").text_content())
        assert len(rows) == 180 and all(r["role"] and r["instructions"] == 'Say "it" softly.' for r in rows)
        assert [r["role"] for r in rows[:3]] == ["Ann", "Bo", "Narrator"]
        assert all(re.sub(r"\[[a-z ]+\]", "", r.get("text", r["source"].strip("“”"))) == r["source"].strip("“”") for r in rows)
        assert rows[0]["text"] == "Ann speaks [quiet]line number 0, clearly.[sighs]"
        assert ("tags", 30) in fake.asked and all(r["text"].count("[sighs]") == 1 for r in rows)
        assert len(fake.asked) < 60, fake.asked
        # Its price and phone number were put in words first, on the phone. They can be changed like any other word.
        assert rows[17]["say"] == {"$1,234.56": "one thousand two hundred thirty-four dollars and fifty-six cents", "555-010-0199": "five five five, zero one zero, zero one nine nine"}, rows[17]
        assert sum("say" in r for r in rows) == 1 and "$1,234.56" in rows[17]["source"]
        pg.get_by_role("button", name=re.compile("to check$|^Good to know$")).last.click()
        row("^2 prices and phone numbers spelled out: \\$1,234.56, 555-010-0199")
        heading("Pronunciation")
        pg.get_by_role("button", name=re.compile("^\\$1,234.56 → one thousand .*Price · Only line 18")).wait_for()
        snap("figures")
        tap("Close")
        tab("script")
        heading("The script")
        snap("long")

        # Closing the app halfway through a tag pass loses nothing: finished lines are not redone, and undo covers both halves.
        stored_rows = """async () => { const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
            const b = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
            const cut = await new Promise(r => { const q = d.transaction('kv').objectStore('kv').get('unfinished ' + b[0].chapters[1].id); q.onsuccess = () => r(q.result); });
            return [b[0].chapters[1].rows.map(r => r.text), Object.values(cut?.done || {}).flat()]; }"""
        texts = pg.evaluate(stored_rows)[0]

        def interrupted():
            until(lambda: fake.held)
            pg.reload()
            heading("Pick up where you left off?")
            fake.hold, fake.stall = False, None
            fake.held.clear()
            tap("Continue")

        fake.stall = 3
        tap("Tools")
        row("^Tags")
        tap("Redo all tags")
        until(lambda: fake.held)
        done = pg.evaluate(stored_rows)[1]
        assert 20 < len(done) < 100, len(done)
        fake.retagged = []
        interrupted()
        quiet = sum("[quiet]" in t for t in texts)
        message(f"{quiet} lines changed, {quiet} tags fewer.")
        assert not set(done) & set(fake.retagged) and set(done) | set(fake.retagged) == {r["id"] for r in rows}
        tap("Tools")
        row("^Tags")
        tap("Undo the last tag pass")
        message("Tags put back.")
        assert pg.evaluate(stored_rows) == [texts, []]

        # The same goes for redoing the direction, casting again and a short sample.
        fake.stall = 2
        tap("More")
        pg.get_by_role("button", name=re.compile("^Direct the script again")).click()
        pg.get_by_role("button", name=re.compile("^Only the performance")).click()
        pg.get_by_label("Guidance for the AI (optional)").fill("Storm scene tense.")
        snap("guidance")
        fake.prompts = []
        tap("Start")
        until(lambda: fake.held)
        done = pg.evaluate(stored_rows)[1]
        asked = len(fake.asked)
        interrupted()
        message("Script ready.")
        assert len(fake.prompts) > 4 and all("Storm scene tense." in p for p in fake.prompts)
        redone = sum(n for kind, n in fake.asked[asked:] if kind == "directions")
        assert done and 180 - len(done) <= redone, (len(done), redone)
        assert not any(kind == "speakers" for kind, n in fake.asked[asked:])
        fake.hold = True
        tap("More")
        pg.get_by_role("button", name=re.compile("^Look for characters again")).click()
        tap("Start")
        interrupted()
        message("No new characters in this chapter.")
        pg.evaluate("""async () => { const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
            const s = d.transaction('books', 'readwrite').objectStore('books'), b = await new Promise(r => { const q = s.getAll(); q.onsuccess = () => r(q.result[0]); });
            for (const [i, v] of ['joanne_en', 'adrian_en', 'spencer_en', 'dean_en', 'tina_zh'].entries()) if (b.roles[i]) b.roles[i].voice_id = v;
            await new Promise(r => { s.put(b, b.id).onsuccess = r; }); }""")
        pg.reload()
        tab("listen")
        fake.stuck, before = [], len(fake.nano_takes)
        tap("Record a short sample")
        until(lambda: fake.stuck)
        pg.reload()
        fake.stuck = None
        heading("Pick up where you left off?")
        tap("Continue")
        # Lines that were on their way may have been paid for.
        pg.get_by_role("heading", name="Record these lines again?").wait_for()
        pg.get_by_text("may have charged").wait_for()
        snap("sent-before")
        tap("Cancel")
        message("Nothing was bought.")
        assert len(fake.nano_takes) == before
        tab("cast")

        # OpenRouter's voices work too. Bare samples from a model become a file that plays, and a model that takes no directions gets none.
        tap("Back")
        heading("Signal")
        tap("Back")
        tap("Settings")
        row("^Voices")
        tap("OpenRouter")
        pg.get_by_label("Your OpenRouter key").fill(ROUTER_KEY)
        tap("Save")
        row("^Open Voice")
        pg.get_by_role("button", name=re.compile("^Voices ?Open Voice on OpenRouter. Goes by the words, not by directions.")).wait_for()
        tap("Close")
        pg.locator(".shelf button").click()
        row("^Chapter 1")
        tab("cast")
        pg.get_by_role("button", name="Choose a voice").first.click()
        tap("Hear Mara")
        pg.locator("dialog .playing").wait_for()
        assert list(fake.router_takes[0]) == ["model", "voice", "input", "response_format"] and fake.router_takes[0]["response_format"] == "pcm"
        snap("open-voices")
        tap("Close")
        # The installed app still opens with no connection.
        pg.evaluate("navigator.serviceWorker.ready.then(() => 1)")
        pg.reload()
        ctx.set_offline(True)
        pg.reload()
        heading("Meet your cast")
        assert not errors, errors
        b.close()
        server.shutdown()
    print("PASS. Phone app flow with simulated providers. No paid calls.")


if __name__ == "__main__":
    main()
