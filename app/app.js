import * as C from './core.js';
import * as P from './providers.js';
import * as S from './store.js';
import * as A from './audio.js';

const $ = id => document.getElementById(id);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
const btn = (label, onclick, className = '') => h('button', {type: 'button', onclick, className}, label);
const field = (label, input) => h('label', {}, label, input);
// Rounded up, so the price shown is never below the real maximum.
const usd = n => {
  const places = n < 0.1 ? 4 : 2, up = Math.ceil(n * 10 ** places - 1e-6) / 10 ** places;
  return '$' + up.toFixed(places).replace(/(\.\d\d\d*?)0+$/, '$1');
};

let settings, tags, demos, books = [], book, chapter, tab = 'text', have = new Set(), working = null, blobs = [];
const player = new Audio();
const blobUrl = b => { const u = URL.createObjectURL(b); blobs.push(u); return u; };

// ---------- shared helpers ----------
let hideTimer;
function say(text, bad = false, part = null) {
  const s = $('status');
  clearTimeout(hideTimer);
  s.hidden = !text;
  $('message').textContent = text || '';
  s.className = bad ? 'bad' : '';
  $('bar').hidden = !working;
  if (part == null) $('bar').removeAttribute('value'); else $('bar').value = part;
  $('stop').hidden = !working || working.stopped;
  $('dismiss').hidden = !!working;
  if (text && !working && !bad && !text.includes('Check:')) hideTimer = setTimeout(() => say(''), 5000);
}
const saveBook = () => S.put('books', book.id, book);
const keyFor = base => S.vault.keys[P.hostOf(base)] || '';
const serviceName = base => ({'api.spicyapi.ai': 'SpicyAPI', 'openrouter.ai': 'OpenRouter', 'api.openai.com': 'OpenAI',
  'generativelanguage.googleapis.com': 'Google Gemini'})[P.hostOf(base)] || P.hostOf(base);

// Bottom sheets. They stack, and the phone's back button closes the top one.
function sheet(title, ...kids) {
  const d = h('dialog');
  const body = h('div', {className: 'sheet'});
  d.shut = () => d.close();
  d.fill = (t, ...k) => {
    body.replaceChildren(h('div', {className: 'top'}, h('h1', {className: 'grow'}, t), h('button', {type: 'button', className: 'plain', ariaLabel: 'Close', onclick: d.shut}, '✕')),
      ...k.flat().filter(x => x != null && x !== false));
    d.scrollTop = 0;
  };
  d.append(body);
  d.fill(title, ...kids);
  d.onclick = e => { if (e.target === d) d.close(); };
  d.onclose = () => { player.pause(); d.remove(); d.done?.(); };
  document.body.append(d);
  d.showModal();
  return d;
}
function ask(question, yes = 'Yes', detail = '') {
  return new Promise(ok => {
    let answer = false;
    const d = sheet(question, detail && h('p', {}, detail),
      btn(yes, () => { answer = true; d.shut(); }, 'main'), btn('Cancel', () => d.shut(), 'wide'));
    d.done = () => ok(answer);
  });
}
function askText(title, value = '', props = {}) {
  return new Promise(ok => {
    let answer = null;
    const input = h('input', {value, autocomplete: 'off', ariaLabel: title, enterKeyHint: 'done', ...props});
    const save = () => { if (input.value.trim()) { answer = input.value.trim(); d.shut(); } };
    input.onkeydown = e => { if (e.key === 'Enter') save(); };
    const d = sheet(title, input, btn('Save', save, 'main'));
    d.done = () => ok(answer);
    input.focus();
  });
}
// Asks for a missing key on the spot, then carries on with whatever needed it.
async function needKey(base) {
  if (S.vault.locked) await S.vault.unlock();
  if (!keyFor(base)) {
    const name = serviceName(base), key = await askText(`Your ${name} key`, '', {type: 'password', placeholder: 'Paste your API key'});
    if (!key) throw Error(`A ${name} key is needed for this step.`);
    await S.vault.save({...S.vault.keys, [P.hostOf(base)]: key});
  }
  return keyFor(base);
}
// One job at a time, here and in other tabs. Keeps the screen on so the phone does not pause it.
async function work(fn) {
  if (working) return;
  const job = working = {stopped: false};
  let lock, end = ['', false];
  $('view').inert = $('action').inert = true;
  try {
    await navigator.locks.request('studio-work', {ifAvailable: true}, async held => {
      if (!held) throw Error('The app is already working in another tab.');
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      end = [await fn(job) || '', false];
    });
  } catch (e) { end = [e.name === 'NotAllowedError' ? 'Unlock was cancelled.' : e.message, true]; }
  lock?.release().catch(() => {});
  working = null;
  $('view').inert = $('action').inert = false;
  say(...end);
  draw();
}
function saveFile(blob, name) {
  const a = h('a', {href: URL.createObjectURL(blob), download: name});
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const fileName = s => s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Audiobook';
const filePick = (label, accept, use, className = 'button wide') =>
  h('label', {className}, label, h('input', {type: 'file', className: 'file', accept, onchange: e => { if (e.target.files[0]) use(e.target.files[0]); e.target.value = ''; }}));
const COLORS = 6;
const colorOf = name => 'c' + Math.max(0, book.roles.findIndex(r => r.name === name)) % COLORS;

// ---------- books and chapters ----------
async function newBook(title) {
  book = {id: crypto.randomUUID(), title, roles: [{name: 'Narrator', notes: '', voice_id: null}], pronunciation: {}, chapters: []};
  books.push(book);
  await saveBook();
  await choose(book, null);
}
async function choose(b, c) {
  book = b;
  chapter = c === undefined ? b?.chapters.at(-1) || null : c;
  await S.put('kv', 'last', {book: book?.id, chapter: chapter?.id});
  draw();
}
function openBooks() {
  const d = sheet('Your books');
  const fill = () => d.fill('Your books',
    books.map(b => h('div', {className: 'card'}, h('div', {className: 'row'}, h('h2', {className: 'grow'}, b.title),
      btn('Edit', async () => {
        const e = sheet(b.title, btn('Rename', async () => {
          const t = await askText('Book title', b.title);
          if (t) { b.title = t; await S.put('books', b.id, b); e.shut(); fill(); draw(); }
        }, 'wide'), btn('Delete book', async () => {
          if (!await ask(`Delete “${b.title}”?`, 'Delete book', 'Its chapters and script will be gone for good.')) return;
          await S.del('books', b.id);
          books = books.filter(x => x !== b);
          if (book === b) await choose(books[0] || null);
          e.shut(); fill();
        }, 'wide bad'));
      }, 'plain')),
      b.chapters.map(c => btn(c.name, () => { d.shut(); mixed = null; choose(b, c); }, c === chapter ? 'wide left on' : 'wide left')),
      btn('+ Add chapter', () => { d.shut(); tab = 'text'; choose(b, null); }, 'plain'))),
    btn('+ New book', async () => { const t = await askText('Book title'); if (t) { d.shut(); tab = 'text'; await newBook(t); } }, 'main'),
    h('p', {className: 'soft'}, 'Books are kept in this browser only. Save a backup now and then.'),
    h('div', {className: 'pair'},
      btn('Save backup', () => saveFile(new Blob([JSON.stringify({app: 'audiobook-studio', books})], {type: 'application/json'}), 'Audiobook backup.json')),
      filePick('Restore', '.json,application/json', async f => { if (await restore(f)) fill(); }, 'button')));
  fill();
}
async function restore(f) {
  let x;
  try { x = JSON.parse(await f.text()); } catch { x = {}; }
  if (x.app !== 'audiobook-studio' || !Array.isArray(x.books)) { await ask('That is not a backup from this app', 'OK'); return false; }
  for (const b of x.books) {
    if (books.some(y => y.id === b.id) && !await ask(`Replace “${b.title}”?`, 'Use the backup copy')) continue;
    await S.put('books', b.id, b);
  }
  books = await S.all('books');
  await choose(books.find(b => b.id === book?.id) || books[0] || null);
  return true;
}

function textView() {
  if (chapter) {
    const rows = C.speeches(chapter.rows);
    return {action: ['Next: cast the voices', () => go('cast')], body: [h('h1', {}, chapter.name),
      h('p', {className: 'soft'}, `${rows.length} lines · ${chapter.source.trim().split(/\s+/).length.toLocaleString()} words`),
      h('div', {className: 'card prose'}, chapter.source.slice(0, 1500) + (chapter.source.length > 1500 ? '…' : '')),
      btn('+ Add another chapter', () => choose(book, null), 'wide'),
      btn('Delete this chapter', async () => {
        if (!await ask(`Delete “${chapter.name}”?`, 'Delete chapter', 'Its script will be gone for good.')) return;
        book.chapters = book.chapters.filter(c => c !== chapter);
        await saveBook(); await choose(book);
      }, 'plain bad')]};
  }
  const title = h('input', {placeholder: 'My book', autocomplete: 'off'});
  const name = h('input', {value: 'Chapter ' + ((book?.chapters.length || 0) + 1), autocomplete: 'off'});
  const area = h('textarea', {rows: 11, placeholder: 'Paste your chapter here'});
  return {action: ['Continue', async () => {
    const source = area.value;
    if (!source.trim()) return say('Paste some text first.', true);
    if (!book) await newBook(title.value.trim() || 'My book');
    const c = {id: crypto.randomUUID(), name: name.value.trim() || 'Chapter', source, rows: C.split(source)};
    book.chapters.push(c);
    await saveBook();
    navigator.storage?.persist?.();
    say('');
    tab = 'cast';
    await choose(book, c);
    scrollTo(0, 0);
  }], body: [h('h1', {}, book ? 'Add a chapter' : 'Start your audiobook'),
    !book && h('p', {}, 'Paste your text. An AI casts and directs it, and you hear every voice before you pay for a recording.'),
    !book && field('Book title', title), field('Chapter', name), field('Text', area),
    filePick('Open a text file instead', '.txt,.md,text/plain', async f => { area.value = await f.text(); })]};
}

// ---------- writer AI, directly or through any chat app ----------
async function askWriter(prompt) {
  const w = settings.writer;
  const key = await needKey(w.base);
  return C.parseReply(await P.chat(w, key, prompt));
}
const voiceChoices = () => P.usesDemos(settings.voice) ? demos : settings.voice.voices || [];
const voiceIds = () => {
  const v = settings.voice.voices?.length ? settings.voice.voices : P.usesDemos(settings.voice) ? demos.map(d => d.id) : null;
  return v && new Set(v);
};
const notesText = n => n.length ? ` Check: ${n.slice(0, 3).join('; ').replace(/\bt0*(\d+)/g, 'line $1')}${n.length > 3 ? ` and ${n.length - 3} more` : ''}.` : '';

// Casting is per chapter. Choosing a narrator by hand does not count.
const isCast = c => c.cast || C.speeches(c.rows).some(r => r.role && r.role !== 'Narrator');
function useCast(b, c, reply) {
  const before = new Set(b.roles.map(r => r.name)), notes = C.applyCast(b, reply, voiceIds());
  if (!isCast(c)) C.reopen(c);
  c.cast = true;
  const added = b.roles.filter(r => !before.has(r.name)).map(r => r.name), silent = b.roles.filter(r => !r.voice_id).length;
  return (added.length ? `Found ${added.slice(0, 6).join(', ')}${added.length > 6 ? ` and ${added.length - 6} more` : ''}.`
    : b.roles.length > 1 ? 'No new characters in this chapter.' : 'No speaking characters found, so the Narrator reads it all.')
    + (silent ? ` ${silent} still need${silent > 1 ? '' : 's'} a voice.` : '') + notesText(notes);
}
async function castNow() {
  say('Finding the characters…');
  const b = book, c = chapter, done = useCast(b, c, await askWriter(C.castPrompt(b, c.source, voiceChoices())));
  await S.put('books', b.id, b);
  return done;
}
const autoCast = () => work(castNow);
const autoDirect = () => work(async job => {
  if (!isCast(chapter)) await castNow();
  if (job.stopped) return 'Stopped. Your cast is saved.';
  const b = book, rows = chapter.rows, notes = [];
  const todo = C.batches(rows).filter(x => x.some(r => !r.role || !r.instructions));
  const list = todo.length ? todo : C.batches(rows);
  for (const [i, part] of list.entries()) {
    if (job.stopped) return 'Stopped. Finished parts are saved.';
    say(`Writing directions, part ${i + 1} of ${list.length}…`, false, i / list.length);
    const prompt = C.directPrompt(b, rows, part, tagSet());
    let reply;
    try { reply = await askWriter(prompt); } catch (e) { if (e.status || !/JSON/.test(e.message)) throw e; reply = await askWriter(prompt); }
    notes.push(...C.applyDirection(b, part, reply, tagSet()));
    await S.put('books', b.id, b);
  }
  return 'Script ready.' + notesText(notes);
});
const tagSet = () => P.usesTags(settings.voice) ? tags : new Set();

function pasteSheet(kind) {
  const cast = kind === 'cast', parts = cast ? [null] : C.batches(chapter.rows);
  const d = sheet('');
  function step(i) {
    const prompt = cast ? C.castPrompt(book, chapter.source, voiceChoices()) : C.directPrompt(book, chapter.rows, parts[i], tagSet());
    const area = h('textarea', {rows: 6, placeholder: 'Paste the whole reply here'}), msg = h('p', {className: 'bad', role: 'alert'});
    const copy = btn('Copy request', async () => {
      try { await navigator.clipboard.writeText(prompt); copy.textContent = 'Copied ✓'; }
      catch { saveFile(new Blob([prompt], {type: 'text/plain'}), 'request.txt'); }
    }, 'main');
    d.fill(cast ? 'Use a chat app' : parts.length > 1 ? `Use a chat app · part ${i + 1} of ${parts.length}` : 'Use a chat app',
      h('p', {}, 'Works with ChatGPT, Gemini, Claude or any other. No key needed for this step.'),
      h('h2', {}, '1. Send this to the chat app'), copy,
      h('h2', {}, '2. Paste its reply here'), area, msg,
      btn(i + 1 < parts.length ? 'Use reply and continue' : 'Use reply', async () => {
        try {
          const reply = C.parseReply(area.value);
          const done = cast ? useCast(book, chapter, reply) : 'Script ready.' + notesText(C.applyDirection(book, parts[i], reply, tagSet()));
          await saveBook(); draw();
          if (i + 1 < parts.length) return step(i + 1);
          d.shut();
          say(done);
        } catch (e) { msg.textContent = e.message; }
      }, 'main'));
  }
  step(0);
}

// ---------- cast ----------
const demo = id => demos.find(d => d.id === id);
function playDemo(id) {
  const src = new URL(`voices/${id}.mp3`, location.href).href;
  if (player.src === src && !player.paused) return player.pause();
  player.src = src;
  player.play().catch(() => say('This demo could not be played.', true));
}
const voiceName = id => demo(id)?.name || id;
function castView() {
  const canDemo = P.usesDemos(settings.voice), fresh = !isCast(chapter);
  const ready = book.roles.every(r => r.voice_id);
  return {action: fresh ? ['Find characters with AI', autoCast] : ready ? ['Next: direct the script', () => go('script')] : ['Find missing voices with AI', autoCast], body: [h('h1', {}, 'Cast'),
    fresh && h('p', {}, 'The AI reads your chapter, finds who speaks and suggests a voice for each. You can change anything.'),
    book.roles.map((r, i) => h('div', {className: 'card role c' + i % COLORS},
      h('div', {className: 'row'}, h('h2', {className: 'grow'}, r.name), btn('Edit', () => editRole(r), 'plain')),
      r.notes && h('p', {className: 'soft clamp'}, r.notes),
      h('div', {className: 'row'}, canDemo && demo(r.voice_id) && playButton(r.voice_id),
        btn(r.voice_id ? voiceName(r.voice_id) : 'Choose a voice', () => pickVoice(r), 'grow left')))),
    h('div', {className: 'pair'}, btn('+ Add role', () => editRole()), btn('Use a chat app', () => pasteSheet('cast'))),
    fresh ? btn('Skip, no new characters', async () => { chapter.cast = true; await saveBook(); draw(); }, 'wide') : btn('Check for characters again', autoCast, 'wide'),
    btn('Pronunciation' + (Object.keys(book.pronunciation).length ? ` (${Object.keys(book.pronunciation).length})` : ''), editWords, 'wide')]};
}
function editWords() {
  const area = h('textarea', {rows: 7, autocapitalize: 'none', placeholder: 'VHF = V H F\nSiobhan = Shivawn',
    value: Object.entries(book.pronunciation).map(([k, v]) => `${k} = ${v}`).join('\n')});
  const d = sheet('Pronunciation', h('p', {}, 'One per line: how it is written = how to say it. Applies to the whole book.'), area, btn('Save', async () => {
    book.pronunciation = Object.fromEntries(area.value.split('\n').map(l => l.split('=')).filter(p => p.length > 1 && p[0].trim() && p.slice(1).join('=').trim())
      .map(([k, ...v]) => [k.trim(), v.join('=').trim()]));
    await saveBook(); d.shut(); draw();
  }, 'main'));
}
function editRole(r) {
  const name = h('input', {value: r?.name || '', autocomplete: 'off'}), notes = h('textarea', {rows: 4, value: r?.notes || ''}), msg = h('p', {className: 'bad', role: 'alert'});
  const d = sheet(r ? 'Edit role' : 'Add role', field('Name', name), field('How they sound', notes), msg,
    btn('Save', async () => {
      const n = name.value.trim();
      if (!n || book.roles.some(x => x !== r && x.name.toLowerCase() === n.toLowerCase())) { msg.textContent = 'Use a name no other role has.'; return; }
      if (r) {
        for (const c of book.chapters) for (const x of c.rows) if (x.role === r.name) x.role = n;
        Object.assign(r, {name: n, notes: notes.value.trim()});
      } else book.roles.push({name: n, notes: notes.value.trim(), voice_id: null});
      await saveBook(); d.shut(); draw();
    }, 'main'),
    r && r.name !== 'Narrator' && btn('Remove role', async () => {
      if (!await ask(`Remove ${r.name}?`, 'Remove', 'Their lines will need a new speaker.')) return;
      book.roles = book.roles.filter(x => x !== r);
      for (const c of book.chapters) for (const x of c.rows) if (x.role === r.name) x.role = null;
      await saveBook(); d.shut(); draw();
    }, 'plain bad'));
}
function playButton(id) {
  return h('button', {type: 'button', className: 'round', ariaLabel: `Hear ${voiceName(id)}`, onclick: () => playDemo(id)}, icon('play'));
}
// Search box over a long list, for voices and models.
function searchList(items, match, view, hint) {
  const list = h('div'), find = h('input', {type: 'search', placeholder: hint, ariaLabel: hint, autocapitalize: 'none', oninput: show});
  function show() {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = items.filter(v => { const all = match(v).toLowerCase().split(/[\s,;./:_-]+/); return words.every(w => all.some(x => x.startsWith(w)) || match(v).toLowerCase().includes(w) && w.length > 5); });
    list.replaceChildren(...hits.slice(0, 80).map(view), hits.length > 80 ? h('p', {className: 'soft'}, `Search to see ${hits.length - 80} more.`) : hits.length ? '' : h('p', {className: 'soft'}, 'Nothing matches.'));
  }
  show();
  return [items.length > 8 && find, list];
}
function pickVoice(role) {
  const ids = settings.voice.voices || [];
  const items = P.usesDemos(settings.voice) ? [...demos, ...ids.filter(id => !demo(id)).map(id => ({id, name: id}))] : ids.map(id => ({id, name: id}));
  const d = sheet('Voice for ' + role.name);
  const use = async (id, other) => {
    if (other && !await ask(`${other.name} already uses this voice`, 'Use it for both')) return;
    role.voice_id = id;
    await saveBook(); d.shut(); draw();
  };
  const own = btn('Type a voice ID', async () => { const id = await askText('Voice ID', role.voice_id || '', {autocapitalize: 'none'}); if (id) use(id); }, items.length ? 'plain' : 'main');
  d.fill('Voice for ' + role.name, role.notes && h('p', {className: 'soft clamp'}, role.notes),
    items.length > 0 && searchList(items, v => [v.id, v.name, v.sex, v.accent, v.kind, v.note].join(' '), v => {
      const other = book.roles.find(r => r !== role && r.voice_id === v.id);
      return h('div', {className: 'item'}, v.note && playButton(v.id),
        h('button', {type: 'button', className: 'grow left plain' + (v.id === role.voice_id ? ' chosen' : ''), onclick: () => use(v.id, other)},
          h('span', {}, h('b', {}, v.name), h('small', {}, [other ? 'Used by ' + other.name : '', v.sex, v.accent, v.note].filter(Boolean).join(' · ')))));
    }, 'Search, such as british female'), own);
}

// ---------- script ----------
const recorded = r => !!r.role && have.has(P.takeKey(settings.voice, book, r));
function rowView(r) {
  if (r.break) return h('p', {className: 'break'}, '• • •');
  const state = r.error ? ['Problem', 'bad'] : recorded(r) ? ['Recorded', 'good'] : !r.role || !r.instructions ? ['Needs direction', ''] : ['', ''];
  return h('button', {type: 'button', className: 'line ' + (r.role ? colorOf(r.role) : 'none'), onclick: () => openLine(r)},
    h('span', {className: 'who'}, h('b', {}, r.role || 'Who says this?'), h('small', {className: state[1]}, state[0])),
    h('span', {}, (r.text ?? r.source).split(/(\[[a-z ]+\])/).map((x, i) => i % 2 ? h('i', {className: 'cue'}, x.slice(1, -1)) : x)));
}
async function openLine(r) {
  const key = r.role && P.takeKey(settings.voice, book, r), blob = key && await S.get('audio', key);
  const rows = C.speeches(chapter.rows), at = rows.indexOf(r);
  const role = h('select', {}, h('option', {value: ''}, 'Choose a speaker'), book.roles.map(x => h('option', {value: x.name}, x.name)));
  role.value = r.role || '';
  const how = h('textarea', {rows: 3, maxLength: 1000, value: r.instructions}), words = h('textarea', {rows: 3, value: r.text ?? C.unquote(r.source)});
  const slider = (label, value, min, max, step, show) => {
    const out = h('output', {}, show(value)), input = h('input', {type: 'range', min, max, step, value, oninput: e => { out.textContent = show(+e.target.value); }});
    return [h('label', {}, h('span', {className: 'who'}, label, out), input), input];
  };
  const [gapField, gap] = slider('Pause after', Math.min(r.gap_ms, 3000), 0, 3000, 10, v => (v / 1000).toFixed(2) + ' s');
  const [dbField, db] = slider('Volume', r.gain_db, -12, 6, 1, v => (v > 0 ? '+' : '') + v + ' dB');
  const save = async () => {
    const t = words.value.trim(), before = JSON.stringify(r);
    r.role = role.value || null;
    r.instructions = how.value.trim();
    if (!t || t === C.unquote(r.source)) delete r.text; else r.text = t;
    if (+gap.value !== Math.min(r.gap_ms, 3000)) r.gap_ms = +gap.value;
    r.gain_db = +db.value;
    if (JSON.stringify(r) !== before) { delete r.error; mixed = null; await saveBook(); draw(); }
  };
  const d = sheet(`Line ${at + 1} of ${rows.length}`,
    blob && h('audio', {controls: true, src: URL.createObjectURL(blob)}),
    r.error && h('p', {className: 'bad'}, r.error),
    r.link && h('div', {className: 'pair'}, h('a', {href: r.link, target: '_blank', rel: 'noopener noreferrer', className: 'button'}, 'Download take'),
      filePick('Add that file', 'audio/*', async f => {
        try { const buf = await f.arrayBuffer(); await A.decode(buf.slice(0)); await keep(r, key, buf); await saveBook(); d.shut(); draw(); }
        catch (x) { say(x.message, true); d.shut(); }
      }, 'button')),
    field('Speaker', role), field('How to say it', how), field('Words', words), gapField, dbField,
    btn(blob ? 'Record again' : 'Record this line', async () => {
      await save();
      if (!r.role) return ask('Choose who says this line first', 'OK');
      const now = P.takeKey(settings.voice, book, r), job = await S.get('jobs', now);
      const dead = ['failed', 'expired', 'cancelled', 'canceled'].includes(job?.state) || job?.pending && Date.now() - job.at > 23 * 3600e3;
      if (have.has(now) || dead) { r.version++; await saveBook(); }
      d.shut();
      record([r]);
    }, 'main'),
    h('div', {className: 'pair'}, at > 0 ? btn('← Previous', async () => { d.shut(); openLine(rows[at - 1]); }) : h('span'),
      at + 1 < rows.length ? btn('Next →', async () => { d.shut(); openLine(rows[at + 1]); }) : h('span')));
  d.done = save;
}
function scriptView() {
  const rows = C.speeches(chapter.rows), ready = rows.filter(r => r.role && r.instructions).length, all = ready === rows.length;
  return {action: all ? ['Next: record and listen', () => go('listen')] : [ready ? 'Continue directing with AI' : 'Direct with AI', autoDirect], body: [h('h1', {}, 'Script'),
    h('p', {className: 'soft'}, all ? 'Tap any line to change it.' : ready ? `${ready} of ${rows.length} lines are ready.` : 'The AI marks who says each line and how. Your words stay the same.'),
    h('div', {className: 'pair'}, btn('Use a chat app', () => pasteSheet(isCast(chapter) ? 'direct' : 'cast')), all && btn('Direct again', async () => {
      if (await ask('Direct the whole chapter again?', 'Replace directions', 'This replaces every speaker and direction in this chapter.')) autoDirect();
    })),
    chapter.rows.map(rowView)]};
}

// ---------- recording and listening ----------
async function keep(r, key, buffer) {
  await S.put('audio', key, new Blob([buffer]));
  have.add(key);
  delete r.error; delete r.link;
}
async function each(list, n, fn) {
  const queue = [...list];
  await Promise.all(Array.from({length: n}, async () => { while (queue.length) await fn(queue.shift()); }));
}
const record = rows => work(async job => {
  const v = settings.voice, b = book, bad = C.problems(b, rows);
  if (bad.length) throw Error('Before recording: ' + bad.slice(0, 4).join('; ').replace(/\bt0*(\d+)/g, 'line $1') + (bad.length > 4 ? '…' : '') + '.');
  const key = await needKey(v.base);
  const todo = [], seen = new Set();
  for (const r of rows) {
    const k = P.takeKey(v, b, r);
    if (!have.has(k) && !seen.has(k)) { seen.add(k); todo.push({r, k, req: P.takeRequest(v, b, r), job: await S.get('jobs', k) || {}}); }
  }
  if (!todo.length) return 'These lines are already recorded.';
  const store = t => j => S.put('jobs', t.k, j);
  if (v.type === 'spicy') {
    let n = 0;
    await each(todo, 3, async t => {
      if (job.stopped) return;
      t.max = await P.quote(v, key, t.req, t.job, store(t));
      say(`Getting the price, ${++n} of ${todo.length}…`, false, n / todo.length);
    });
    if (job.stopped) return 'Stopped. Nothing was bought.';
    const total = todo.reduce((s, t) => s + t.max, 0);
    if (total && !await ask(`Record ${todo.length} line${todo.length > 1 ? 's' : ''} for up to ${usd(total)}?`, 'Record')) return 'Nothing was bought.';
  } else if (!await ask(`Record ${todo.length} line${todo.length > 1 ? 's' : ''}?`, 'Record', `${serviceName(v.base)} bills you at its own rates and gives no price here.`)) return 'Nothing was bought.';
  let done = 0, failed = 0, fatal = null;
  say(`Recording, 0 of ${todo.length}. Keep the app open.`, false, 0);
  await each(todo, 3, async t => {
    if (job.stopped || fatal) return;
    try {
      const buf = await P.render(v, key, t.req, t.job, store(t), t.max);
      await A.decode(buf.slice(0));
      await keep(t.r, t.k, buf);
      done++;
    } catch (e) {
      failed++;
      t.r.error = e.message;
      if (e.link) t.r.link = e.link;
      if (e.fatal) fatal = e;
    }
    if (!job.stopped) say(`Recording, ${done} of ${todo.length}. Keep the app open.`, false, (done + failed) / todo.length);
  });
  await S.put('books', b.id, b);
  if (fatal) throw fatal;
  if (job.stopped) return `Stopped with ${done} recorded. Record again to continue.`;
  if (failed) throw Error(`${done} recorded, ${failed} had a problem. Record again to retry, or open the marked lines in Script.`);
  return 'Recorded. Press play to listen.';
});

let mixed = null;
const makeMix = (rows, name) => work(async () => {
  const v = settings.voice, takes = [];
  for (const [i, r] of chapter.rows.entries()) {
    if (r.break || !rows.includes(r)) continue;
    const next = chapter.rows[i + 1], k = P.takeKey(v, book, r);
    takes.push({load: () => S.get('audio', k), gap: next?.break ? next.gap_ms : r.gap_ms,
      db: (r.gain_db || 0) - (/\[whispering\]/.test(r.text || '') ? 2.2 : 0)});
  }
  say('Mixing…');
  mixed = {chapter: chapter.id, name, ...await A.mix(takes, n => say(`Mixing, ${n} of ${takes.length}…`, false, n / takes.length))};
  return '';
});
function listenView() {
  const rows = C.speeches(chapter.rows), n = rows.filter(recorded).length, all = n === rows.length;
  const sample = rows.slice(0, 8), sampled = sample.every(recorded), short = rows.length <= 8;
  const time = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const mine = mixed?.chapter === chapter.id && mixed, file = mine && fileName(`${book.title} - ${chapter.name}${mine.name}`);
  const full = mine && !mine.name;
  return {action: all ? full ? ['Save MP3', () => saveFile(mine.mp3, file + '.mp3')] : ['Build the chapter', () => makeMix(rows, '')]
    : short || sampled ? [n ? 'Record the rest' : 'Record the chapter', () => record(rows)] : ['Record a short sample', () => record(sample)],
  body: [h('h1', {}, 'Listen'),
    h('progress', {max: rows.length, value: n, ariaLabel: 'Lines recorded'}),
    h('p', {className: 'soft'}, `${n} of ${rows.length} lines recorded. You see the price before you pay.`),
    mine && h('div', {className: 'card'}, h('h2', {}, `${chapter.name}${mine.name} · ${time(mine.seconds)}`),
      h('audio', {controls: true, src: blobUrl(mine.mp3)}),
      h('div', {className: 'pair'}, !full && btn('Save MP3', () => saveFile(mine.mp3, file + '.mp3')), btn('Save WAV', () => saveFile(mine.wav, file + '.wav')))),
    !all && !short && sampled && !mine && btn('Play the sample', () => makeMix(sample, ' sample'), 'wide'),
    !all && !short && !sampled && btn('Record the whole chapter', () => record(rows), 'wide'),
    h('p', {className: 'soft'}, 'To fix a line, tap it in Script and record it again. Then build the chapter once more.')]};
}

// ---------- settings ----------
async function openSettings() {
  if (S.vault.locked) { try { await S.vault.unlock(); } catch { return say('Unlock your keys to open settings.', true); } }
  const d = sheet('Settings'), canLock = !!window.PublicKeyCredential;
  const guard = (msg, fn) => async e => {
    const el = e.currentTarget;
    msg.textContent = '';
    if (el) el.disabled = true;
    try { await fn(); } catch (x) { msg.textContent = x.name === 'NotAllowedError' ? 'The fingerprint step was cancelled.' : x.message; }
    if (el) el.disabled = false;
  };
  function fill() {
    const msg = h('p', {className: 'bad', role: 'alert'});
    const hosts = [...new Set([settings.voice.base, settings.writer.base])].filter((b, i, a) => a.findIndex(x => P.hostOf(x) === P.hostOf(b)) === i);
    const lock = h('input', {type: 'checkbox', checked: !!S.vault.lock});
    lock.onchange = guard(msg, async () => { try { await S.vault.setLock(lock.checked); } finally { lock.checked = !!S.vault.lock; } });
    const pick = (label, kind) => h('button', {type: 'button', className: 'wide left', onclick: () => openService(kind, fill)},
      h('span', {}, h('b', {}, label), h('small', {}, `${serviceName(settings[kind].base)} · ${settings[kind].model}`)));
    d.fill('Settings', msg,
      h('div', {className: 'card'}, h('h2', {}, 'API keys'),
        hosts.map(b => h('div', {className: 'row'}, h('span', {className: 'grow'}, serviceName(b), h('small', {}, keyFor(b) ? 'Saved ✓' : 'Not added yet')),
          btn(keyFor(b) ? 'Change' : 'Add', guard(msg, async () => {
            const k = await askText(`Your ${serviceName(b)} key`, '', {type: 'password', placeholder: 'Paste your API key'});
            if (k) { await S.vault.save({...S.vault.keys, [P.hostOf(b)]: k}); fill(); }
          })))),
        canLock && h('label', {className: 'check'}, lock, 'Ask for my fingerprint or screen lock'),
        h('p', {className: 'soft'}, 'Encrypted on this phone and sent only to the service they belong to. Never included in backups.'),
        Object.keys(S.vault.keys).length > 0 && btn('Remove saved keys', async () => { if (await ask('Remove all saved keys?', 'Remove')) { await S.vault.forget(); fill(); } }, 'plain bad')),
      h('div', {className: 'card'}, h('h2', {}, 'AI services'), pick('Voices', 'voice'), pick('Writer', 'writer'),
        h('p', {className: 'soft'}, 'The writer casts and directs. The voices record. Each service bills you for what you use.')));
  }
  fill();
}
// Each role remembers its voice per model, so switching back restores the old cast.
async function swapVoices(from, to) {
  const id = v => v.base + ' ' + v.model;
  if (id(from) === id(to)) return;
  const fixed = to.fields && !to.fields.voice_id ? 'Built-in voice' : null;
  for (const b of books) {
    for (const r of b.roles) {
      r.voices = {...r.voices, [id(from)]: r.voice_id};
      r.voice_id = fixed || r.voices[id(to)] || null;
    }
    await S.put('books', b.id, b);
  }
}
function openService(kind, done) {
  const voice = kind === 'voice', presets = voice ? P.VOICES : P.WRITERS, title = voice ? 'Voices' : 'Writer', cfg = structuredClone(settings[kind]);
  const d = sheet(title), msg = h('p', {className: 'bad', role: 'alert'});
  async function apply() {
    if (!cfg.base.startsWith('https://') || !P.hostOf(cfg.base)) throw Error('Enter an https:// address.');
    if (!cfg.model) throw Error('Choose a model.');
    if (voice && cfg.type === 'spicy') Object.assign(cfg, await P.describe(cfg, await needKey(cfg.base)));
    else if (voice) Object.assign(cfg, {fields: null, voices: cfg.type === 'openai' ? ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'] : []});
    if (voice) await swapVoices(settings.voice, cfg);
    settings[kind] = cfg;
    await S.put('kv', 'settings', settings);
    mixed = null;
    d.shut(); done(); draw();
  }
  function fill() {
    const type = h('select', {onchange: e => {
      const def = P.DEFAULTS[kind];
      Object.assign(cfg, {type: e.target.value, base: presets[e.target.value][1], model: e.target.value === def.type ? def.model : ''});
      fill();
    }}, Object.entries(presets).map(([k, p]) => h('option', {value: k}, p[0])));
    type.value = cfg.type;
    const choose = btn(cfg.model || 'Choose a model', async () => {
      msg.textContent = ''; choose.disabled = true;
      try {
        const list = await (voice ? P.voiceModels : P.writerModels)(cfg, await needKey(cfg.base));
        const m = sheet('Choose a model');
        m.fill('Choose a model', searchList(list, x => x, x => btn(x, () => { cfg.model = x; m.shut(); fill(); }, 'wide left plain' + (x === cfg.model ? ' chosen' : '')), 'Search, such as claude'));
      } catch (e) { msg.textContent = e.message; }
      choose.disabled = false;
    }, 'wide left');
    d.fill(title, field('Service', type),
      cfg.type === 'custom' && field('Address', h('input', {type: 'url', value: cfg.base, placeholder: 'https://example.com/v1', autocapitalize: 'none', oninput: e => { cfg.base = e.target.value.trim().replace(/\/+$/, ''); }})),
      h('p', {className: 'label'}, 'Model'), choose,
      btn('Type a model name', async () => { const m = await askText('Model name', cfg.model, {autocapitalize: 'none'}); if (m) { cfg.model = m; fill(); } }, 'plain'),
      voice && h('p', {className: 'soft'}, 'Voices belong to one model. After changing it, choose new voices in Cast. Switch back and your old cast returns.'),
      msg, btn('Save', async e => { const b = e.currentTarget; b.disabled = true; try { await apply(); } catch (x) { msg.textContent = x.message; b.disabled = false; } }, 'main'));
  }
  fill();
}

// ---------- shell ----------
function icon(name) {
  const paths = {play: 'M8 5v14l11-7z'};
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]); svg.append(path);
  return svg;
}
function go(t) { tab = t; say(''); draw(); scrollTo(0, 0); }
function draw() {
  blobs.splice(0).forEach(u => URL.revokeObjectURL(u));
  $('title').textContent = book ? `${book.title}${chapter ? ' · ' + chapter.name : ''}` : 'Audiobook Studio';
  $('title').disabled = !book;
  if (!chapter) tab = 'text';
  document.querySelectorAll('[data-tab]').forEach(b => {
    b.disabled = !chapter && b.dataset.tab !== 'text';
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  const y = scrollY, {body, action: [label, fn]} = {text: textView, cast: castView, script: scriptView, listen: listenView}[tab]();
  $('view').replaceChildren(...body.flat().filter(Boolean));
  $('action').textContent = label;
  $('action').onclick = fn;
  scrollTo(0, y);
}
$('title').onclick = () => { if (!working) openBooks(); };
$('gear').onclick = () => { if (!working) openSettings(); };
$('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b && !working) go(b.dataset.tab); };
$('stop').onclick = () => { if (working) { working.stopped = true; $('stop').hidden = true; $('message').textContent = 'Stopping…'; } };
$('dismiss').onclick = () => say('');
addEventListener('beforeunload', e => { if (working) e.preventDefault(); });

try {
  [demos, tags] = await Promise.all([fetch('voices.json').then(r => r.json()), fetch('tags.md').then(r => r.text()).then(C.parseTags)]);
  settings = await S.get('kv', 'settings') || structuredClone(P.DEFAULTS);
  await S.vault.load();
  books = await S.all('books');
  have = new Set(await S.keysOf('audio'));
  const last = await S.get('kv', 'last'), b = books.find(x => x.id === last?.book) || books[0] || null;
  book = b;
  chapter = b?.chapters.find(c => c.id === last?.chapter) || b?.chapters.at(-1) || null;
  draw();
  navigator.serviceWorker?.register('sw.js').catch(() => {});
} catch (e) { say('The app could not start: ' + e.message, true); }
