import * as C from './core.js';
import * as P from './providers.js';
import * as S from './store.js';
import * as A from './audio.js';
import {$, h, icon, btn, iconBtn, field, filePick, art, cover, hueOf, SCENE_COUNT, sheet, ask, askText, listRow, menu, searchList, matches} from './ui.js';

// Rounded up, so the price shown is never below the real maximum.
const usd = n => {
  const places = n < 0.1 ? 4 : 2, up = Math.ceil(n * 10 ** places - 1e-6) / 10 ** places;
  return '$' + up.toFixed(places).replace(/(\.\d\d\d*?)0+$/, '$1');
};
const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const count = (n, one) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
const wordsIn = s => s.trim().split(/\s+/).filter(Boolean).length;
const length = s => { const m = Math.round(wordsIn(s) / 150); return m < 1 ? 'under a minute' : `about ${m} min`; };

let settings, tags, demos, books = [], book = null, chapter = null, mixed = null, have = new Set(), working = null;
let route = {view: 'library', depth: 0};

// ---------- messages and the working screen ----------
let hideTimer;
function say(text, bad = false, undo = null) {
  clearTimeout(hideTimer);
  $('status').hidden = !text;
  $('status').className = bad ? 'bad' : '';
  $('message').textContent = text || '';
  $('undo').hidden = !undo;
  $('undo').onclick = () => { say(''); undo(); };
  if (text && !bad && !text.includes('Check:')) hideTimer = setTimeout(() => say(''), undo ? 10000 : 5000);
}
// Shows where the running job is. `done` of `total` counts lines, or whatever `unit` says.
function stage(title, note = '', done = null, total = 0, unit = 'line') {
  const job = working;
  if (!job) return;
  if (job.title !== title) {
    Object.assign(job, {title, began: Date.now()});
    if (!job.steps.includes(title)) job.steps.push(title);
    $('steps').replaceChildren(...job.steps.length > 1 ? job.steps.map((s, i) => { const at = job.steps.indexOf(title); return h('li', {className: i < at ? 'done' : i === at ? 'current' : ''}, i < at ? icon('check') : h('i'), s); }) : []);
  }
  Object.assign(job, {note, done, total, unit});
  tell(job);
  live(job);
}
function tell(job) {
  const {title, note, done, total, unit} = job, part = total ? done / total : null, spent = (Date.now() - job.began) / 1000, left = part && spent > 6 ? spent / part - spent : 0;
  const eta = left > 90 ? `about ${Math.round(left / 60)} min left` : left > 5 ? 'about a minute left' : '';
  const wait = job.asking ? Math.round((Date.now() - job.asking) / 1000) : 0;
  $('stage-title').textContent = title;
  $('stage-note').textContent = note;
  for (const b of [$('bar'), $('job-bar')]) if (part == null) b.removeAttribute('value'); else b.value = part;
  if (job.stopped) job.hint = 'Stopping. Finishing what is already under way.';
  $('stage-count').textContent = job.hint || [total && `${Math.min(done, total)} of ${count(total, unit)}`, eta, wait > 4 && `${modelName(settings.writer.model)} has been thinking for ${wait} s`].filter(Boolean).join(' · ') || 'Getting started';
  $('job-title').textContent = title;
  $('job-note').textContent = job.hint || [job.chapter?.name, eta].filter(Boolean).join(' · ');
  $('job-part').textContent = part == null ? '' : Math.floor(part * 100) + '%';
  document.title = (part == null ? '' : Math.floor(part * 100) + '% · ') + title;
  if (navigator.mediaSession && player.paused) {
    const text = [title, part != null && Math.floor(part * 100) + '%'].filter(Boolean).join(' ');
    if (job.shown !== text) { job.shown = text; navigator.mediaSession.metadata = new MediaMetadata({title: text, artist: job.chapter?.name || 'Audiobook Studio', artwork: [{src: 'icon-512.png', sizes: '512x512', type: 'image/png'}]}); }
  }
}
// While you browse, the open screen follows the job. Never under a finger or during a scroll.
let touched = 0, drawn = 0;
for (const e of ['scroll', 'pointerdown', 'pointerup']) addEventListener(e, () => { touched = Date.now(); }, {passive: true});
function live(job) {
  const now = Date.now();
  if (!job.small || route.view === 'new' || now - touched < 1500 || now - drawn < 1500 || !voice.paused || !player.paused || document.querySelector('dialog')) return;
  drawn = now;
  draw();
}
function shrink(job, small) {
  job.small = small;
  $('stage').hidden = small;
  $('job').hidden = !small;
  document.querySelectorAll('header,main,#dock').forEach(e => { e.inert = !small; });
  if (small) draw();
}
// Phones pause a page once you leave it, unless it is playing sound. This tone is far too quiet and low to hear.
const hum = new Audio();
let humming = 0;
function startHum() {
  humming++;
  if (!hum.src) {
    const rate = 8000, n = rate * 10, b = new DataView(new ArrayBuffer(44 + n * 2)), word = (at, t) => [...t].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
    word(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); word(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
    b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); word(36, 'data'); b.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round(40 * Math.sin(2 * Math.PI * 40 * i / rate)), true);
    hum.src = URL.createObjectURL(new Blob([b], {type: 'audio/wav'}));
    hum.loop = true;
  }
  hum.play().catch(() => {});
}
const stopHum = () => { if (!--humming) hum.pause(); };
// Sound from another app can silence the tone, so it starts again when you come back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && humming && hum.paused) hum.play().catch(() => {}); });
async function notify(title, body) {
  if (!document.hidden || window.Notification?.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  reg?.showNotification(title, {body, tag: 'job', icon: 'icon-512.png'}).catch(() => {});
}
const watching = job => chapter === job.chapter && !job.small;
// Things a running job relies on stay as they are until it is done.
function locked(any = false) {
  if (!working || !any && working.book !== book) return false;
  say(`You can change this once “${working.chapter?.name || 'the current job'}” is finished.`);
  return true;
}
// Waits for the connection to come back, or for a moment, whichever is first.
const pause = ms => new Promise(ok => {
  const go = () => { clearTimeout(t); removeEventListener('online', go); document.removeEventListener('visibilitychange', go); ok(); }, t = setTimeout(go, ms);
  addEventListener('online', go); document.addEventListener('visibilitychange', go);
});
async function steady(fn, job = working, most = 5) {
  for (let tries = 1; ; tries++) {
    try { const x = await fn(); if (job) job.hint = ''; return x; }
    catch (e) {
      const lost = P.dropped(e), busy = e.busy;
      if (job?.stopped || !lost && !busy || tries > (busy || e.link ? 2 : most)) { if (job) job.hint = ''; throw e; }
      if (job) { job.hint = lost ? 'Connection lost. Trying again.' : 'The service is busy. Trying again.'; tell(job); }
      await pause(busy ? tries * 4000 : Math.min(1000 * 2 ** (tries - 1), 10000));
    }
  }
}
const patient = fn => () => fn().catch(e => { throw Object.assign(e, {busy: e.status === 429 || e.status >= 500}); });
// For quick lookups you are waiting on, so they give up sooner.
const lookup = fn => steady(patient(fn), null, 3);
// The interrupted job being picked up again, for the next call to work().
let picking = null;
const keepPlace = job => job.saved && S.put('kv', 'unfinished', job.saved);
// Optional wishes for the AI, remembered with the chapter. What you wrote for the whole preparation carries over to each step.
const guideOf = (c, kind) => (c.guide?.[kind] ?? c.guide?.prepare ?? '').trim();
const HINTS = {prepare: 'Mara is Scottish and dry. Keep the narrator warm and slow. Go easy on the tags.', cast: 'The guard and the captain are the same person. Make the villain sound older.',
  words: 'Saoirse is said “seer-sha”. Leave the place names alone.', direct: 'More tension in the storm scene. Let Ann sound tired.', tags: 'More breaths and pauses, no laughing.'};
function guideField(kind) {
  const c = chapter, note = h('textarea', {rows: 3, maxLength: 2000, value: guideOf(c, kind), placeholder: 'For example: ' + HINTS[kind]});
  note.oninput = () => { c.guide = {...c.guide, [kind]: note.value}; };
  note.onchange = saveBook;
  return field('Guidance for the AI (optional)', note);
}
// A last word before an AI job starts.
function brief(kind, title, text, run) {
  if (locked(true)) return;
  const d = sheet(title, h('p', {className: 'soft'}, text), guideField(kind), btn('Start', () => { d.shut(); run(); }, 'main', 'spark'));
}
const briefCast = () => brief('cast', 'Find characters', 'AI looks for anyone missing and picks missing voices. The cast you have stays.', autoCast);
// One job at a time, here and in other tabs. It belongs to the chapter it started on, whatever is on screen.
async function work(title, fn, {steps = [title], resume = null} = {}) {
  const from = picking;
  picking = null;
  if (working) { locked(true); return false; }
  const job = working = {stopped: false, small: false, steps: steps.filter(Boolean), book, chapter};
  // Enough to carry on if the phone closes the app: what was running, and which lines are done.
  job.guide = from ? from.guide || '' : resume?.kind in HINTS ? guideOf(chapter, resume.kind) : '';
  job.saved = resume && {done: {}, ...from, ...resume, guide: job.guide, book: book.id, chapter: chapter.id};
  let lock, end = ['', false], fine = false;
  const awake = async () => { if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen').catch(() => null); };
  voice.pause(); player.pause(); say('');
  startHum();
  if (navigator.mediaSession) for (const x of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto']) navigator.mediaSession.setActionHandler(x, null);
  stage(title);
  $('stage-art').replaceChildren(book ? art(book) : '');
  $('stop').hidden = false;
  $('tell').hidden = window.Notification?.permission !== 'default';
  shrink(job, false);
  const tick = setInterval(() => tell(job), 1000);
  document.addEventListener('visibilitychange', awake);
  try {
    await navigator.locks.request('studio-work', {ifAvailable: true}, async held => {
      if (!held) throw Error('The app is already working in another tab.');
      await keepPlace(job);
      await awake();
      end = [await fn(job) || '', false];
      fine = !job.stopped;
    });
  } catch (e) { end = [e.name === 'NotAllowedError' ? 'Unlock was cancelled.' : e.message, true]; }
  clearInterval(tick);
  document.removeEventListener('visibilitychange', awake);
  if (resume) await S.del('kv', 'unfinished');
  stopHum();
  lock?.release().catch(() => {});
  if (navigator.mediaSession) navigator.mediaSession.metadata = null;
  if (!player.paused) showPlayer();
  working = null;
  document.querySelectorAll('header,main,#dock').forEach(e => { e.inert = false; });
  // A half-typed chapter keeps its cursor.
  if (route.view !== 'new') draw(); else document.title = 'Audiobook Studio';
  $('stage').hidden = $('job').hidden = true;
  const away = job.chapter && !watching(job), name = job.chapter?.name;
  notify(end[1] ? 'Something needs a look' : `${name || 'Your book'} is ready`, end[0] || 'Tap to open it.');
  say(away ? `${name}: ${end[0] || 'finished.'}` : end[0], end[1]);
  return fine && job;
}

// ---------- shared helpers ----------
const saveBook = () => S.put('books', book.id, book);
const keyFor = base => S.vault.keys[P.hostOf(base)] || '';
const serviceName = base => ({'api.spicyapi.ai': 'SpicyAPI', 'nano-gpt.com': 'NanoGPT', 'openrouter.ai': 'OpenRouter', 'api.openai.com': 'OpenAI',
  'generativelanguage.googleapis.com': 'Google Gemini'})[P.hostOf(base)] || P.hostOf(base);
// "google/gemini-3.8-flash/chat" reads as "Gemini 3.8 Flash".
const modelName = m => (m.replace(/\/(chat|text-to-speech)$/, '').split('/').pop() || m).split('-').map(w => /^(gpt|tts|ai|hd)$/i.test(w) ? w.toUpperCase() : w[0]?.toUpperCase() + w.slice(1)).join(' ');
const pasteInto = input => btn('Paste', async () => {
  try { const t = await navigator.clipboard.readText(); if (t) { input.value = t; input.dispatchEvent(new Event('input')); } } catch { input.focus(); }
}, 'wide', 'paste');
// Asks for a missing key on the spot, then carries on with whatever needed it.
async function askKey(base) {
  const name = serviceName(base);
  const key = await askText(`Your ${name} key`, '', {type: 'password', placeholder: 'Paste your API key'},
    h('p', {className: 'soft'}, `Copy it from your ${name} account. It is encrypted on this phone and only ever sent to ${name}.`));
  if (key) {
    await S.vault.save({...S.vault.keys, [P.hostOf(base)]: key});
    // Another key may see other models and prices.
    for (const k of await S.keysOf('kv')) if (String(k).startsWith('models ') && P.hostOf(k.split(' ')[2]) === P.hostOf(base)) await S.del('kv', k);
  }
  return key;
}
async function needKey(base) {
  if (S.vault.locked) await S.vault.unlock();
  if (!keyFor(base) && !await askKey(base)) throw Error(`A ${serviceName(base)} key is needed for this step.`);
  return keyFor(base);
}
function saveFile(blob, name) {
  const a = h('a', {href: URL.createObjectURL(blob), download: name});
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const fileName = s => s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Audiobook';
const personOf = name => { const i = book.roles.findIndex(r => r.name === name); return name === 'Narrator' ? 'p0' : 'p' + (1 + Math.max(0, i - 1) % 8); };
const initials = name => name.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map(w => w.match(/[\p{L}\p{N}]/u)[0].toUpperCase()).join('') || '?';
const face = (name, small) => h('span', {className: `face ${small ? 'small ' : ''}${name ? personOf(name) : 'who'}`, ariaHidden: 'true'}, name ? initials(name) : '?');

// Short clips: voice demos and single takes. The button that started one shows its state.
const voice = new Audio();
let voiceBtn = null;
function hear(src, button) {
  const again = voiceBtn === button && !voice.paused;
  voice.pause();
  if (again) return;
  player.pause();
  voiceBtn = button;
  voice.src = src;
  voice.play().catch(e => { if (e.name !== 'AbortError') say('This audio could not be played.', true); });
}
function markVoice() {
  const mark = (b, name) => { b.classList.toggle('playing', name === 'pause'); b.querySelector('svg').replaceWith(icon(name)); };
  document.querySelectorAll('.playing').forEach(b => mark(b, 'play'));
  if (!voice.paused && voiceBtn) mark(voiceBtn, 'pause');
}
for (const e of ['play', 'pause', 'ended']) voice.addEventListener(e, markVoice);
const badge = () => h('span', {className: 'badge'}, icon('play'));
const demoList = () => P.demosFor(settings.voice, demos);
const demo = id => demoList().find(d => d.id === id);
const demoSrc = id => new URL(`voices/${demo(id).clip}.mp3`, location.href).href;
const voiceName = id => demo(id)?.name || id;

// ---------- moving between screens ----------
async function open(next) {
  route = next;
  book = books.find(b => b.id === route.book) || null;
  chapter = book?.chapters.find(c => c.id === route.chapter) || null;
  if (route.view === 'chapter' && !chapter) route.view = book ? 'book' : 'library';
  if (route.view === 'book' && !book) route.view = 'library';
  if (mixed?.id !== chapter?.id) {
    player.pause();
    mixed = chapter && await S.get('audio', 'mix ' + chapter.id) || null;
  }
  voice.pause();
  const show = () => { draw(); scrollTo(0, 0); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    const t = document.startViewTransition(show);
    t.ready.catch(() => {});
    await t.updateCallbackDone;
  } else show();
}
function nav(next, replace = false) {
  const to = {...next, depth: route.depth + (replace ? 0 : 1)};
  history[replace ? 'replaceState' : 'pushState'](to, '');
  return open(to);
}
const openBook = b => { b.opened = Date.now(); S.put('books', b.id, b); return nav({view: 'book', book: b.id}); };
const openChapter = (c, replace) => nav({view: 'chapter', book: book.id, chapter: c.id, tab: recordedCount(c) ? 'listen' : 'cast'}, replace);
const go = tab => nav({...route, tab}, true);
addEventListener('popstate', e => {
  if (working && !working.small) { history.pushState(route, ''); return shrink(working, true); }
  open(e.state || {view: 'library', depth: 0});
});
$('back').onclick = () => {
  if (route.depth > 0) history.back();
  else nav(route.view === 'chapter' ? {view: 'book', book: book.id} : {view: 'library'}, true);
};

// ---------- library ----------
const recordedCount = c => C.speeches(c.rows).filter(r => r.role && have.has(P.takeKey(settings.voice, books.find(b => b.chapters.includes(c)), r))).length;
function chapterState(c) {
  if (working?.chapter === c) return [`${working.title}${working.total ? ` · ${Math.floor(100 * working.done / working.total)}%` : ''}`, 'half'];
  const n = recordedCount(c), all = C.speeches(c.rows).length;
  if (!isCast(c)) return ['Not prepared yet', ''];
  if (all && n === all) return ['Ready to listen', 'full'];
  if (n) return [`${n} of ${count(all, 'line')} recorded`, 'half'];
  return ['Ready to record', 'half'];
}
function libraryView() {
  if (!books.length) return {view: 'welcome', action: ['Start a book', () => nav({view: 'new'}), 'plus'], body: [
    h('div', {className: 'hero'}, art({id: 'welcome', cover: 0})),
    h('div', {className: 'welcome'}, h('h1', {}, 'Your story, performed by a full cast'),
      h('p', {className: 'soft'}, 'Paste a chapter. AI finds the characters, gives each one a voice and directs the performance. You press play.')),
    h('div', {className: 'row'}, btn('Try a sample', () => nav({view: 'new', sample: true}), 'even'), filePick('Restore backup', '.json,application/json', restore))]};
  return {action: ['New book', () => nav({view: 'new'}), 'plus'], body: [h('div', {className: 'head'}, h('h1', {}, 'Your books')),
    h('div', {className: 'shelf'}, recent().map(b => h('button', {type: 'button', onclick: e => { e.currentTarget.querySelector('.cover').style.viewTransitionName = 'cover'; openBook(b); }},
      tinted(cover(b), b), h('small', {}, b.chapters.length ? `${count(b.chapters.length, 'chapter')} · ${chapterState(b.chapters.at(-1))[0]}` : 'No chapters yet'))))]};
}
// The book you opened last comes first, on the wide spot.
const recent = () => books.toSorted((a, b) => (b.opened || 0) - (a.opened || 0));
const tinted = (e, b) => { e.style.setProperty('--h', hueOf(b)); return e; };
function bookView() {
  const c = cover(book);
  c.style.viewTransitionName = 'cover';
  return {title: '', more: bookMenu, action: ['Add a chapter', () => nav({view: 'new', book: book.id}), 'plus'], body: [
    h('div', {className: 'book'}, c, h('h1', {}, book.title), book.roles.length > 1 && faces()),
    book.chapters.length ? h('div', {className: 'group'}, book.chapters.map(c => {
      const [text, dot] = chapterState(c);
      return listRow(h('span', {className: 'dot ' + dot}), c.name, working?.chapter === c ? text : `${text} · ${length(c.source)}`, () => openChapter(c));
    })) : h('p', {className: 'soft'}, 'No chapters yet.')]};
}
const faces = () => h('div', {className: 'faces'}, book.roles.slice(0, 7).map(r => face(r.name, true)));
const bookMenu = () => menu(book.title, [
  ['Rename', '', async () => { const t = await askText('Book title', book.title); if (t) { book.title = t; await saveBook(); draw(); } }],
  ['Change the cover', 'Also changes the app’s colours for this book', () => {
    const d = sheet('Choose a cover'), grid = h('div', {className: 'covers'}, Array.from({length: SCENE_COUNT}, (_, i) => h('button', {type: 'button', ariaLabel: `Cover ${i + 1}`, ariaPressed: String(book.cover === i),
      onclick: async () => { book.cover = i; await saveBook(); d.shut(); draw(); }}, art({...book, cover: i}))));
    d.fill('Choose a cover', grid);
  }],
  ['Pronunciation', 'How names, initials and odd words are said', editWords],
  ['Save a backup', 'Text, cast and script of all your books', backup],
  ['Settings', 'AI services, API keys and backups', openSettings],
  ['Delete book', '', async () => {
    if (locked()) return;
    if (!await ask(`Delete “${book.title}”?`, 'Delete book', 'Its chapters, script and recordings will be gone for good.', null, 'main')) return;
    for (const c of book.chapters) await dropAudio(book, c);
    await S.del('books', book.id);
    books = books.filter(b => b !== book);
    await nav({view: 'library'}, true);
  }, 'bad']]);
async function dropAudio(b, c) {
  for (const r of c.rows) {
    if (!r.role) continue;
    const k = P.takeKey(settings.voice, b, r);
    const shared = books.some(x => x.chapters.some(y => y !== c && y.rows.some(q => q.role && P.takeKey(settings.voice, x, q) === k)));
    if (!shared && have.delete(k)) await S.del('audio', k);
  }
  await S.del('audio', 'mix ' + c.id);
}
const backup = () => saveFile(new Blob([JSON.stringify({app: 'audiobook-studio', books, stars: settings.stars || []})], {type: 'application/json'}), 'Audiobook backup.json');
async function restore(f) {
  if (locked(true)) return;
  let x;
  try { x = JSON.parse(await f.text()); } catch { x = {}; }
  if (x.app !== 'audiobook-studio' || !Array.isArray(x.books)) return say('That is not a backup from this app.', true);
  for (const b of x.books) {
    if (books.some(y => y.id === b.id) && !await ask(`Replace “${b.title}”?`, 'Use the backup copy')) continue;
    await S.put('books', b.id, b);
  }
  if (Array.isArray(x.stars)) {
    settings.stars = [...new Set([...settings.stars || [], ...x.stars.filter(k => typeof k === 'string')])];
    await S.put('kv', 'settings', settings);
  }
  books = await S.all('books');
  await nav({view: 'library'}, true);
  say('Backup restored.');
}

// ---------- adding a chapter ----------
const SAMPLE = `The VHF radio clicked twice.

“Do you see the light?”

“Almost,” came the reply.

*

Out beyond the pier, the fog lifted.`;
let draft = {};
function newView() {
  const mine = draft.book === (book?.id || '') && !route.sample ? draft : {};
  const title = h('input', {placeholder: 'My book', autocomplete: 'off', value: mine.title || (route.sample ? 'Signal' : '')});
  const name = h('input', {value: mine.name || 'Chapter ' + ((book?.chapters.length || 0) + 1), autocomplete: 'off'});
  const area = h('textarea', {className: 'words', rows: 9, placeholder: 'Paste or write your chapter here', value: mine.text || (route.sample ? SAMPLE : '')});
  const size = h('p', {className: 'soft'});
  // Kept as you type, so switching apps to copy more text loses nothing.
  const changed = () => {
    size.textContent = area.value.trim() ? `${count(wordsIn(area.value), 'word')} · ${length(area.value)} of audio` : '';
    draft = {book: book?.id || '', title: title.value, name: name.value, text: area.value};
    S.put('kv', 'draft', draft);
  };
  for (const e of [title, name, area]) e.oninput = changed;
  if (area.value) changed();
  return {title: book?.title || 'New book', action: ['Continue', async () => {
    const source = area.value;
    if (!source.trim()) { area.focus(); return say('Paste some text first.', true); }
    const c = {id: crypto.randomUUID(), name: name.value.trim() || 'Chapter', source, rows: C.split(source)};
    if (!book) {
      book = {id: crypto.randomUUID(), title: title.value.trim() || 'My book', cover: books.length % SCENE_COUNT, roles: [{name: 'Narrator', notes: '', voice_id: null}], pronunciation: {}, chapters: [], opened: Date.now()};
      books.push(book);
    }
    book.chapters.push(c);
    await saveBook();
    draft = {}; S.del('kv', 'draft');
    navigator.storage?.persist?.();
    say('');
    await openChapter(c, true);
  }], body: [h('div', {className: 'head'}, h('h1', {}, book ? 'Add a chapter' : 'Start with your text')),
    !book && field('Book title', title), field('Chapter', name),
    h('div', {className: 'stack'}, h('div', {className: 'row'}, h('span', {className: 'grow'}, pasteInto(area)), filePick('Open a file', '.txt,.md,text/plain', async f => { area.value = await f.text(); changed(); }, 'button', 'file')),
      field('Text', area), size)]};
}

// ---------- writer AI, directly or through any chat app ----------
// The wand passes no job, so it never mixes with one running in another book.
async function askWriter(prompt, job = working) {
  const w = settings.writer;
  const key = await needKey(w.base);
  if (job) job.asking = Date.now();
  // Busy services usually recover within seconds, so a long chapter should not stop for one.
  try {
    return await steady(patient(() => P.chat(w, key, prompt)), job);
  } finally { if (job) job.asking = 0; }
}
const voiceChoices = () => demoList().length ? demoList() : settings.voice.voices || [];
// Stars follow a voice between services that share it. Other voices are remembered with their model.
const starKey = id => demo(id)?.clip || `${settings.voice.model} ${id}`;
const starred = id => !!settings.stars?.includes(starKey(id));
const starredIds = () => new Set(voiceChoices().map(v => v.id ?? v).filter(starred));
async function toggleStar(id) {
  const k = starKey(id), was = settings.stars || [];
  settings.stars = was.includes(k) ? was.filter(x => x !== k) : [...was, k];
  await S.put('kv', 'settings', settings);
}
const voiceIds = () => {
  const v = settings.voice.voices?.length ? settings.voice.voices : demoList().length ? demoList().map(d => d.id) : null;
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
async function castNow(job) {
  const {book: b, chapter: c} = job, parts = C.sections(c.source), at = job.saved?.cast || {next: 0, all: {roles: [], pronunciation: {}}}, all = at.all;
  for (const [i, part] of parts.entries()) {
    if (i < at.next) continue;
    stage('Finding your characters', parts.length > 1 ? `Reading part ${i + 1} of ${parts.length}` : `Reading ${c.name}`);
    // Later parts see who was found so far, so nobody is cast twice.
    const known = {...b, roles: [...b.roles, ...all.roles.filter(r => !b.roles.some(x => x.name.toLowerCase() === String(r.name).toLowerCase())).map(r => ({name: r.name, notes: r.notes || '', voice_id: r.voice_id}))]};
    for (let tries = 1; ; tries++) {
      try {
        const got = C.readCast(await askWriter(C.guided(C.castPrompt(known, part, voiceChoices(), starredIds()), job.guide)));
        const names = new Set(all.roles.map(r => String(r.name).toLowerCase()));
        all.roles.push(...got.roles.filter(r => !names.has(String(r.name).toLowerCase())));
        all.pronunciation = {...got.pronunciation, ...all.pronunciation};
        break;
      } catch (e) { if (!e.unreadable || tries === 3) throw e; }
    }
    at.next = i + 1;
    if (job.saved) { job.saved.cast = at; await keepPlace(job); }
  }
  const done = useCast(b, c, all);
  await S.put('books', b.id, b);
  return done;
}
const lostTags = n => n ? [`${count(n, 'tag')} did not fit and ${n > 1 ? 'were' : 'was'} left out`] : [];
// Works through lines in small parts. Lines missing from a reply are asked for again, in smaller parts.
async function eachPart(job, title, rows, size, prompt, apply) {
  const b = job.book, notes = [], did = job.saved ? job.saved.done[title] ||= [] : [], before = new Set(did), todo = rows.filter(r => !before.has(r.id)), queue = C.batches(todo, size).map(part => ({part, tries: 1}));
  let done = rows.length - todo.length, fails = 0, lost = 0;
  while (queue.length && !job.stopped) {
    const {part, tries} = queue.shift();
    stage(title, part.find(C.isSpeech)?.source || part[0].source, done, rows.length);
    let missing = part, error = null;
    try {
      const got = apply(part, C.readLines(await askWriter(C.guided(prompt(part), job.guide))));
      missing = got.missing;
      notes.push(...got.notes);
      lost += got.lost || 0;
      did.push(...part.filter(r => !missing.includes(r)).map(r => r.id));
      await S.put('books', b.id, b);
      await keepPlace(job);
    } catch (e) { if (!e.unreadable) throw e; error = e; }
    const none = missing.length === part.length;
    done += part.length - missing.length;
    fails = none ? fails + 1 : 0;
    if (fails >= (done ? 7 : 3)) throw error || Error('The model keeps leaving out lines. Try again, or choose another writer model in Settings.');
    if (!missing.length || tries === 4) continue;
    const half = none ? Math.ceil(missing.length / 2) : missing.length;
    queue.unshift(...C.batches(missing, half).map(part => ({part, tries: tries + 1})));
  }
  return [...notes, ...lostTags(lost)];
}
const findSpeakers = (job, all) => {
  const b = job.book, rows = job.chapter.rows;
  return eachPart(job, 'Working out who says what', C.speeches(rows).filter(r => all || C.needsSpeaker(r)), C.SPEAKERS,
    part => C.speakerPrompt(b, rows, part), (part, got) => C.applySpeakers(b, part, got));
};
const perform = (job, all) => {
  const b = job.book, rows = job.chapter.rows;
  return eachPart(job, 'Directing the performance', C.speeches(rows).filter(r => r.role && (all || C.needsDirection(r))), C.DIRECTIONS,
    part => C.directPrompt(b, rows, part, tagSet()), (part, got) => C.applyDirection(part, got, tagSet()));
};
// Respells what a voice would misread. Words already heard in a recording are left for you to change.
const usedInRecording = b => (word, row) => row ? recordedIn(b, row) : b.chapters.some(c => C.speeches(c.rows).some(r => C.hasWord(r, word) && recordedIn(b, r)));
const wordNotes = held => held.length ? [`${[...new Set(held)].slice(0, 4).join(', ')} left as is, already recorded. Change ${held.length > 1 ? 'them' : 'it'} in Pronunciation`] : [];
async function findWords(job) {
  const {book: b, chapter: c} = job, parts = C.batches(c.rows, C.WORDS), rows = C.speeches(c.rows).length, added = [], held = [];
  for (const [i, part] of parts.entries()) {
    if (job.stopped) return {added, held};
    if (i < (job.saved?.words || 0)) continue;
    stage('Checking tricky words', 'Names, initials, numbers and odd spellings', i * C.WORDS, rows);
    for (let tries = 1; ; tries++) {
      try {
        const got = C.applyWords(b, part, C.readWords(await askWriter(C.guided(C.wordPrompt(b, part), job.guide))), usedInRecording(b));
        added.push(...got.added); held.push(...got.held);
        break;
      } catch (e) { if (!e.unreadable || tries === 3) throw e; }
    }
    await S.put('books', b.id, b);
    if (job.saved) { job.saved.words = i + 1; await keepPlace(job); }
  }
  c.words = true;
  await S.put('books', b.id, b);
  return {added, held};
}
const autoWords = async () => {
  const ran = await work('Checking tricky words', async job => {
    const {added, held} = await findWords(job);
    return (job.stopped ? 'Stopped. ' : '') + (added.length ? `Found ${count(added.length, 'tricky word')}.` : 'No new tricky words.') + notesText(wordNotes(held));
  }, {resume: {kind: 'words'}});
  if (ran && watching(ran)) editWords();
};
async function directNow(job, redo = '') {
  const c = job.chapter, notes = [];
  if (!redo && !c.words) {
    // A problem here should not hold up the rest of the script.
    try {
      const {added, held} = await findWords(job);
      if (added.length) notes.push(`${count(added.length, 'tricky word')} respelled, see Pronunciation`);
      notes.push(...wordNotes(held));
    } catch (e) { if (!e.unreadable) throw e; notes.push('tricky words were not checked, try again in Pronunciation'); }
  }
  if (job.stopped) return notes;
  if (redo !== 'performance') notes.push(...await findSpeakers(job, redo === 'both'));
  if (!job.stopped) notes.push(...await perform(job, !!redo));
  const left = C.speeches(c.rows).filter(r => !r.role || !r.instructions).length;
  if (settings.retag && tagSet().size && !left && !job.stopped) {
    const more = await retag(job, C.speeches(c.rows).filter(r => !recordedIn(job.book, r)), false);
    notes.push(...more.notes);
  }
  if (left && !job.stopped) notes.push(`${count(left, 'line')} still to direct, tap Continue directing`);
  return notes;
}
// The optional tagging pass. What it changed is remembered, so it can be undone.
async function retag(job, rows, fresh) {
  const {book: b, chapter: c} = job, title = 'Second pass on the tags';
  const undo = new Map(job.saved?.done[title]?.length ? (c.retagged || []).map(([id, was]) => [id, was]) : []);
  const was = new Map(rows.map(r => [r, undo.has(r.id) ? undo.get(r.id) ?? undefined : r.text])), total = () => rows.reduce((n, r) => n + C.tagCount(r), 0);
  const start = rows.reduce((n, r) => n + C.tagCount({...r, text: was.get(r)}), 0), changed = () => rows.filter(r => r.text !== was.get(r));
  // Kept up to date after every part, so an interrupted pass can be undone too.
  const note = () => { if (changed().length) c.retagged = changed().map(r => [r.id, was.get(r) ?? null, r.text ?? null]); };
  const notes = await eachPart(job, title, rows, C.RETAG, part => C.tagPrompt(b, c.rows, part, tagSet(), fresh), (part, got) => { const x = C.applyTags(part, got, tagSet(), fresh); note(); return x; });
  return {notes, added: total() - start, lines: changed().length};
}
const tagPass = (rows, fresh) => work('Second pass on the tags', async job => {
  const x = await retag(job, rows, fresh);
  return (job.stopped ? 'Stopped. ' : '') + (x.lines ? `${count(x.lines, 'line')} changed, ${x.added < 0 ? count(-x.added, 'tag') + ' fewer' : count(x.added, 'more tag')}. Undo it under Tags.` : 'The tags are fine as they are.') + notesText(x.notes);
}, {resume: {kind: 'tags', fresh, ids: rows.map(r => r.id)}});
function tagSheet() {
  if (locked()) return;
  const all = lines(), n = all.reduce((x, r) => x + C.tagCount(r), 0), done = all.filter(recorded).length;
  const include = h('input', {type: 'checkbox'}), always = h('input', {type: 'checkbox', checked: !!settings.retag, onchange: async () => { settings.retag = always.checked; await S.put('kv', 'settings', settings); }});
  const line = (input, title, small) => h('label', {className: 'item switch'}, input, h('span', {className: 'grow'}, title, h('small', {}, small)));
  const run = fresh => () => {
    const rows = all.filter(r => include.checked || !recorded(r));
    if (!rows.length) { msg.textContent = 'Every line is already recorded. Turn on “Include recorded lines” to change them.'; return; }
    d.shut();
    tagPass(rows, fresh);
  };
  const msg = h('p', {className: 'bad', role: 'alert'});
  const d = sheet('Tags', h('p', {className: 'soft'}, `${n ? `This chapter has ${count(n, 'tag')}.` : 'This chapter has no tags yet.'} A second pass goes over the script again for tags only: sighs, laughs, whispers and changes of tone. Words and directions stay the same.`), guideField('tags'), msg,
    btn('Add more tags', run(false), 'main', 'spark'), btn('Redo all tags', run(true), 'wide'),
    chapter.retagged?.length > 0 && btn('Undo the last tag pass', async () => {
      const byId = new Map(all.map(r => [r.id, r]));
      // Lines edited since then keep the edit.
      for (const [id, was, now] of chapter.retagged) { const r = byId.get(id); if (r && (r.text ?? null) === now) { if (was == null) delete r.text; else r.text = was; } }
      delete chapter.retagged;
      await saveBook(); d.shut(); draw(); say('Tags put back.');
    }, 'wide'),
    h('div', {className: 'group'}, done > 0 && line(include, 'Include recorded lines', `${count(done, 'line')} would need recording again if changed`),
      line(always, 'Always do a second pass', 'Adds it to Prepare with AI and Direct the script')));
}
// One tap from text to a cast and a directed script.
const STEPS = ['Checking tricky words', 'Working out who says what', 'Directing the performance'], secondPass = () => settings.retag && tagSet().size > 0 && 'Second pass on the tags';
const prepare = () => work('Finding your characters', async job => {
  const found = await castNow(job);
  if (chapter === job.chapter) await go('cast');
  if (job.stopped) return 'Stopped. Your cast is saved.';
  const notes = await directNow(job);
  return job.stopped ? 'Stopped. Finished parts are saved.' : found + notesText(notes).replace('Check:', found.includes('Check:') ? 'Also:' : 'Check:');
}, {steps: ['Finding your characters', ...STEPS, secondPass()], resume: {kind: 'prepare'}});
const autoCast = () => work('Finding your characters', castNow, {resume: {kind: 'cast'}});
const autoDirect = redo => {
  const uncast = !isCast(chapter);
  return work(uncast ? 'Finding your characters' : redo === 'performance' ? STEPS[2] : redo || chapter.words ? STEPS[1] : STEPS[0], async job => {
    if (uncast) await castNow(job);
    const notes = await directNow(job, redo);
    return job.stopped ? 'Stopped. Finished parts are saved.' : 'Script ready.' + notesText(notes);
  }, {steps: [uncast && 'Finding your characters', !redo && !chapter.words && STEPS[0], redo !== 'performance' && STEPS[1], STEPS[2], secondPass()], resume: {kind: 'direct', redo: redo || ''}});
};
const tagSet = () => P.usesTags(settings.voice) ? tags : new Set();

function pasteSheet(kind) {
  if (locked()) return;
  const cast = kind === 'cast', retagging = kind === 'tags', b = book, all = lines();
  // Only what is still to do, or everything when the script is already finished.
  const left = test => { const x = all.filter(test); return x.length || all.some(r => C.needsSpeaker(r) || C.needsDirection(r)) ? x : all; };
  const who = left(C.needsSpeaker), how = left(r => !r.role || !r.instructions);
  const parts = cast ? [null] : retagging ? C.batches(all.filter(r => !recorded(r)), C.RETAG).map(part => ({part})) : [...chapter.words ? [] : C.batches(all, C.WORDS).map(part => ({part, words: true})), ...C.batches(who, C.SPEAKERS).map(part => ({part, who: true})), ...C.batches(how, C.DIRECTIONS).map(part => ({part}))];
  if (!parts.length) return say('Every line is already recorded.');
  const d = sheet('');
  function step(i) {
    const {part, who, words} = parts[i] || {};
    const kind = cast ? 'cast' : retagging ? 'tags' : words ? 'words' : 'direct';
    const prompt = cast ? C.castPrompt(b, chapter.source, voiceChoices(), starredIds()) : retagging ? C.tagPrompt(b, chapter.rows, part, tagSet(), false) : words ? C.wordPrompt(b, part) : who ? C.speakerPrompt(b, chapter.rows, part) : C.directPrompt(b, chapter.rows, part, tagSet());
    const area = h('textarea', {rows: 6, placeholder: 'Paste the whole reply here'}), msg = h('p', {className: 'bad', role: 'alert'});
    const copy = btn('Copy the request', async () => {
      try { await navigator.clipboard.writeText(C.guided(prompt, guideOf(chapter, kind))); copy.textContent = 'Copied ✓'; }
      catch { saveFile(new Blob([C.guided(prompt, guideOf(chapter, kind))], {type: 'text/plain'}), 'request.txt'); }
    }, 'main');
    d.fill(cast ? 'Use a chat app' : parts.length > 1 ? `Use a chat app · part ${i + 1} of ${parts.length}` : 'Use a chat app',
      h('p', {className: 'soft'}, 'Works with ChatGPT, Gemini, Claude or any other. No key needed.'), guideField(kind),
      h('h2', {}, '1. Send this to your chat app'), copy,
      h('h2', {}, '2. Paste its reply here'), area, pasteInto(area), msg,
      btn(i + 1 < parts.length ? 'Use reply and continue' : 'Use reply', async () => {
        try {
          let done;
          if (cast) done = useCast(b, chapter, C.readCast(area.value));
          else if (words) {
            C.applyWords(b, part, C.readWords(area.value), usedInRecording(b));
            if (!parts[i + 1]?.words) chapter.words = true;
          } else {
            const got = C.readLines(area.value);
            if (!part.some(r => got.has(r.id))) throw Error('This reply is for different lines.');
            const x = retagging ? C.applyTags(part, got, tagSet(), false) : who ? C.applySpeakers(b, part, got) : C.applyDirection(part, got, tagSet());
            const open = lines().filter(r => !r.role || !r.instructions).length;
            done = (open ? `${count(open, 'line')} still to direct.` : 'Script ready.') + notesText([...x.notes, ...lostTags(x.lost)]);
          }
          await saveBook(); draw();
          if (i + 1 < parts.length) return step(i + 1);
          d.shut();
          await go(cast ? 'cast' : 'script');
          say(done);
        } catch (e) { msg.textContent = e.message; }
      }, 'main'));
  }
  step(0);
}

// ---------- a chapter ----------
const lines = () => C.speeches(chapter.rows);
const recordedIn = (b, r) => !!r.role && have.has(P.takeKey(settings.voice, b, r));
const recorded = r => recordedIn(book, r);
const chapterMenu = () => menu(chapter.name, [
  ['Read the original text', count(wordsIn(chapter.source), 'word'), () => sheet(chapter.name, h('div', {className: 'full'}, chapter.source))],
  isCast(chapter) && ['Look for characters again', 'Keeps the cast you have', briefCast],
  isCast(chapter) && ['Direct the script again', 'Your words stay the same', () => menu('Direct the script again', [
    ['Only the performance', 'Keeps who says what. Replaces directions, pauses and tags.', () => brief('direct', 'Direct again', 'Replaces directions, pauses and tags. Who says what stays.', () => autoDirect('performance'))],
    ['Speakers and performance', 'Starts over, including lines you changed', () => brief('direct', 'Start the script over', 'AI works out who says each line and how, including lines you changed.', () => autoDirect('both'))]])],
  isCast(chapter) && ['Use a chat app', 'Do the AI steps in ChatGPT, Claude or another app', () => menu('Use a chat app', [['Find characters', '', () => pasteSheet('cast')], ['Direct the script', '', () => pasteSheet('direct')], tagSet().size > 0 && ['Second pass on the tags', 'Adds tags, keeps the ones you have', () => pasteSheet('tags')]])],
  chapter.rows.some(r => r.cut) && ['Deleted lines', `${count(chapter.rows.filter(r => r.cut).length, 'line')} you can bring back`, deletedLines],
  ['Pronunciation', 'How names, initials and odd words are said', editWords],
  ['Rename chapter', '', async () => { const t = await askText('Chapter name', chapter.name); if (t) { chapter.name = t; await saveBook(); draw(); } }],
  ['Settings', 'AI services, API keys and backups', openSettings],
  ['Delete chapter', '', async () => {
    if (locked()) return;
    if (!await ask(`Delete “${chapter.name}”?`, 'Delete chapter', 'Its script and recordings will be gone for good.')) return;
    await dropAudio(book, chapter);
    book.chapters = book.chapters.filter(c => c !== chapter);
    await saveBook(); $('back').click();
  }, 'bad']]);
function setupView() {
  const step = (ic, title, text) => h('div', {}, icon(ic), h('span', {}, h('b', {}, title), h('small', {}, text)));
  return {action: ['Prepare with AI', prepare, 'spark'], body: [h('div', {className: 'head'}, h('h1', {}, chapter.name), h('p', {className: 'soft'}, `${count(wordsIn(chapter.source), 'word')} · ${length(chapter.source)} of audio`)),
    h('div', {className: 'excerpt'}, chapter.source.trim().slice(0, 500)),
    h('div', {className: 'steps'}, step('cast', 'Finds who speaks', 'Every character gets their own voice.'), step('script', 'Directs each line', 'Tone, pace and pauses. Your words never change.'), step('listen', 'Then it’s your call', 'Hear the voices and change anything before you record.')),
    guideField('prepare'),
    btn('Set it up another way', () => menu('Set it up another way', [
      ['Use a chat app', 'ChatGPT, Claude, Gemini or any other. No key needed.', () => pasteSheet('cast')],
      ['Do it by hand', 'Choose the roles, voices and directions yourself', async () => { chapter.cast = true; await saveBook(); go('cast'); }]]), 'quiet wide')]};
}
function chapterView() {
  if (!isCast(chapter)) return {title: book.title, more: chapterMenu, ...setupView()};
  return {title: book.title, more: chapterMenu, tabs: true, ...({cast: castView, script: scriptView, listen: listenView}[route.tab] || castView)()};
}

// ---------- cast ----------
function castView() {
  const silent = book.roles.filter(r => !r.voice_id).length, said = new Map();
  for (const r of lines()) said.set(r.role, (said.get(r.role) || 0) + 1);
  return {action: silent && voiceChoices().length ? ['Choose missing voices with AI', briefCast, 'spark'] : ['See the script', () => go('script')], body: [
    h('div', {className: 'head'}, h('h1', {}, 'Meet your cast'), h('p', {className: 'soft'}, silent ? `${silent} still need${silent > 1 ? '' : 's'} a voice.` : 'Tap a face to hear them. Tap a voice to change it.')),
    h('div', {className: 'stack'}, book.roles.map(r => {
      const d = demo(r.voice_id), who = personOf(r.name), n = said.get(r.name);
      return h('div', {className: 'role'},
        d ? h('button', {type: 'button', className: 'face ' + who, ariaLabel: `Hear ${d.name}`, onclick: e => hear(demoSrc(d.id), e.currentTarget)}, initials(r.name), badge()) : face(r.name),
        h('span', {}, h('h2', {}, r.name), h('small', {}, n ? count(n, 'line') : 'Not in this chapter')),
        iconBtn('more', `Edit ${r.name}`, () => editRole(r)),
        r.notes && h('p', {className: 'soft'}, r.notes),
        h('button', {type: 'button', className: 'voice' + (r.voice_id ? '' : ' need'), onclick: () => pickVoice(r)}, r.voice_id ? voiceName(r.voice_id) : 'Choose a voice', icon('next')));
    })),
    btn('Someone missing?', () => menu('Someone missing?', [['Look again with AI', 'Keeps the cast you have', briefCast], ['Add them myself', '', () => editRole()]]), 'quiet wide')]};
}
// Everything with a special pronunciation: book-wide words, then readings that belong to one line.
function wordList() {
  const here = route.view === 'chapter' ? lines() : [], rows = book.chapters.flatMap(c => C.speeches(c.rows));
  const wide = Object.entries(book.pronunciation).map(([word, say]) => ({word, say, why: book.why?.[word], rows: here.filter(r => C.hasWord(r, word)), all: rows.filter(r => C.hasWord(r, word))}));
  return [...wide, ...here.flatMap(row => Object.entries(row.say || {}).map(([word, say]) => ({word, say, why: row.why?.[word], row, rows: [row], all: [row]})))];
}
function editWords() {
  if (locked()) return;
  const d = sheet('Pronunciation'), inChapter = route.view === 'chapter';
  function fill() {
    const list = wordList();
    d.fill('Pronunciation', h('p', {className: 'soft'}, list.length ? 'Tap a word to change how it is said.' : 'Names, initials, numbers and words like “lead” that a voice could get wrong.'),
      list.length > 0 && h('div', {className: 'group'}, list.map(x => listRow(null, `${x.word} → ${x.say}`,
        [x.why, x.row ? `Only line ${lines().indexOf(x.row) + 1}` : inChapter ? x.rows.length ? count(x.rows.length, 'line') + ' here' : 'Not in this chapter' : count(x.all.length, 'line')].filter(Boolean).join(' · '), () => editWord(x, fill)))),
      inChapter && btn(chapter.words ? 'Check for tricky words again' : 'Find tricky words with AI', () => { d.shut(); brief('words', 'Find tricky words', 'AI looks for names, initials, numbers and other words a voice could get wrong.', autoWords); }, 'main', 'spark'),
      btn('Add a word', () => editWord(null, fill), 'wide', 'plus'));
  }
  fill();
}
function editWord(x, done) {
  const word = h('input', {value: x?.word || '', autocomplete: 'off', autocapitalize: 'none', placeholder: 'Siobhan'}), say = h('input', {value: x?.say || '', autocomplete: 'off', autocapitalize: 'none', placeholder: 'shivawn'});
  const msg = h('p', {className: 'bad', role: 'alert'}), used = x ? x.all.filter(recorded).length : 0;
  const drop = () => {
    if (x.row) { delete x.row.say[x.word]; if (!Object.keys(x.row.say).length) delete x.row.say; }
    else delete book.pronunciation[x.word];
  };
  const finish = async () => { await saveBook(); d.shut(); draw(); done(); };
  const d = sheet(x ? x.word : 'Add a word', x?.why && h('p', {className: 'soft'}, x.why), field('Written as', word), field('Said as', say),
    h('p', {className: 'soft'}, 'Spell it the way it sounds, in small letters. For initials, put spaces between them: V H F.'),
    used > 0 && h('p', {className: 'soft'}, `${count(used, 'recorded line')} will need recording again if you change this.`), msg,
    btn('Save', async () => { if (await keepWord()) await finish(); }, 'main'),
    x?.rows.length > 0 && btn('Try it in a line', async () => {
      if (!await keepWord()) return;
      await finish();
      document.querySelectorAll('dialog').forEach(e => e.shut?.());
      openLine(x.rows[0]);
    }, 'wide', 'play'),
    x && btn('Remove', async () => { drop(); await finish(); }, 'quiet wide bad'));
  async function keepWord() {
    const w = word.value.trim(), t = say.value.trim();
    if (!w || !t) { msg.textContent = 'Fill in both boxes.'; return false; }
    if (x) drop();
    if (x?.row) { x.row.say = {...x.row.say, [w]: t}; if (x.why) x.row.why = {...x.row.why, [w]: x.why}; }
    else { book.pronunciation[w] = t; if (x?.why) book.why = {...book.why, [w]: x.why}; }
    return true;
  }
}
function editRole(r) {
  if (locked()) return;
  const name = h('input', {value: r?.name || '', autocomplete: 'off'}), notes = h('textarea', {rows: 4, value: r?.notes || ''}), msg = h('p', {className: 'bad', role: 'alert'});
  const d = sheet(r ? 'Edit character' : 'Add a character', field('Name', name), magic('How they sound', notes, 'Improve this description', note => {
    if (!name.value.trim()) throw Error('Enter a name first.');
    // This chapter comes first, then the rest of the book.
    const rows = [chapter, ...book.chapters.filter(c => c !== chapter)].filter(Boolean).flatMap(c => C.speeches(c.rows)), v = demo(r?.voice_id);
    return C.rolePrompt(book, rows, r, name.value.trim(), v ? [v.name, v.sex, v.accent, v.note].filter(Boolean).join(', ') : '', note);
  }), msg,
    btn('Save', async () => {
      const n = name.value.trim();
      if (!n || book.roles.some(x => x !== r && x.name.toLowerCase() === n.toLowerCase())) { msg.textContent = 'Use a name no one else has.'; return; }
      if (r) {
        for (const c of book.chapters) for (const x of c.rows) if (x.role === r.name) x.role = n;
        Object.assign(r, {name: n, notes: notes.value.trim()});
      } else book.roles.push({name: n, notes: notes.value.trim(), voice_id: null});
      await saveBook(); d.shut(); draw();
    }, 'main'),
    r && r.name !== 'Narrator' && btn('Remove character', async () => {
      if (!await ask(`Remove ${r.name}?`, 'Remove', 'Their lines will need a new speaker.')) return;
      book.roles = book.roles.filter(x => x !== r);
      for (const c of book.chapters) for (const x of c.rows) if (x.role === r.name) x.role = null;
      await saveBook(); d.shut(); draw();
    }, 'quiet wide bad'));
}
function pickVoice(role) {
  if (locked()) return;
  const ids = settings.voice.voices || [];
  const known = demoList(), named = new Set(known.map(d => d.id)), items = [...known, ...ids.filter(id => !named.has(id)).map(id => ({id, name: id}))];
  // The voice in use comes first, then starred ones.
  const rank = v => v.id === role.voice_id ? 0 : starred(v.id) ? 1 : 2;
  items.sort((a, b) => rank(a) - rank(b));
  let pick = role.voice_id;
  const d = sheet('Voice for ' + role.name), yes = btn('', () => use(pick), 'main');
  const use = async id => {
    const other = book.roles.find(r => r !== role && r.voice_id === id);
    if (other && !await ask(`${other.name} already has this voice`, 'Use it for both')) return;
    role.voice_id = id;
    voice.pause();
    await saveBook(); d.shut(); draw();
  };
  const label = () => { yes.disabled = !pick; yes.textContent = pick ? `Use ${voiceName(pick)}` : 'Choose a voice'; };
  label();
  const own = btn('Type a voice ID', async () => { const id = await askText('Voice ID', role.voice_id || '', {autocapitalize: 'none'}); if (id) use(id); }, items.length ? 'quiet wide' : 'main');
  // Tapping a voice plays it and marks it, so you can listen your way down the list.
  const row = v => {
    const other = book.roles.find(r => r !== role && r.voice_id === v.id);
    const tone = v.sex === 'Female' ? 'p3' : v.sex === 'Male' ? 'p2' : 'p7';
    const star = iconBtn('star', `Star ${v.name}`, async () => { await toggleStar(v.id); star.setAttribute('aria-pressed', starred(v.id)); }, 'icon star');
    star.setAttribute('aria-pressed', starred(v.id));
    return h('div', {className: 'pair'}, h('button', {type: 'button', className: 'item' + (v.id === pick ? ' on' : ''), onclick: e => {
      const el = e.currentTarget;
      d.querySelectorAll('.item.on').forEach(x => x.classList.remove('on'));
      el.classList.add('on');
      pick = v.id; label();
      if (v.note) hear(demoSrc(v.id), el.querySelector('.face'));
    }}, h('span', {className: 'face ' + tone}, v.name[0].toUpperCase(), v.note && badge()),
    h('span', {className: 'grow'}, h('b', {}, v.name), h('small', {}, [v.sex, v.accent].filter(Boolean).join(' · ')), v.note && h('small', {}, v.note), other && h('small', {}, `Used by ${other.name}`))), star);
  };
  const accents = [...new Set(items.map(v => v.accent).filter(Boolean))];
  d.fill('Voice for ' + role.name, role.notes && h('p', {className: 'soft'}, role.notes),
    items.length > 0 && searchList(items, v => [v.id, v.name, v.sex, v.accent, v.kind, v.note, starred(v.id) && 'Starred'].filter(Boolean).join(' '), row, 'Search voices', ['Starred', ...items.some(v => v.sex) ? ['Female', 'Male', ...accents] : []]),
    own, items.length > 0 && h('div', {className: 'foot'}, yes));
  const end = d.onclose;
  d.onclose = () => { voice.pause(); end(); };
}

// ---------- script ----------
const show = text => text.split(/(\[[a-z ]+\])/).map((x, i) => i % 2 ? h('span', {className: 'cue'}, x.slice(1, -1)) : x);
function scriptView() {
  const all = lines(), ready = all.filter(r => r.role && r.instructions).length, done = ready === all.length, tricky = wordList().filter(x => x.rows.length).length, tagged = all.reduce((n, r) => n + C.tagCount(r), 0);
  const shown = chapter.rows.filter(r => !r.cut);
  let last;
  return {action: done ? recordAction() : [ready ? 'Continue directing' : 'Direct with AI', () => brief('direct', ready ? 'Continue directing' : 'Direct the script', ready ? `AI works on the ${count(all.length - ready, 'line')} still to do.` : 'AI works out who says each line and how.', () => autoDirect()), 'spark'], body: [
    h('div', {className: 'head'}, h('h1', {}, 'The script'), h('p', {className: 'soft'}, done ? 'Tap any line to change who says it and how.' : `${ready} of ${count(all.length, 'line')} ready.`),
      h('div', {className: 'tools'}, btn(tricky ? `Pronunciation · ${count(tricky, 'word')}` : 'Check pronunciation', editWords, 'chip'),
        done && tagSet().size > 0 && btn(tagged ? `Tags · ${tagged}` : 'Add tags', tagSheet, 'chip'))),
    h('div', {className: 'page'}, shown.map((r, i) => {
      if (r.break && (!i || shown[i - 1].break)) return null;
      if (r.break) { last = null; return h('p', {className: 'break'}, '•••'); }
      const state = r.error ? ['Problem', 'bad'] : recorded(r) ? ['', 'check'] : !r.role || !r.instructions ? ['To direct', ''] : null, again = last === r.role && !state;
      last = r.role;
      return h('button', {type: 'button', className: 'line', onclick: () => openLine(r)},
        !again && h('span', {className: 'who ' + (r.role ? personOf(r.role) : 'none')}, r.role || 'Who says this?', state && h('span', {className: 'state ' + state[1], ariaLabel: state[1] === 'check' ? 'Recorded' : null}, state[1] === 'check' ? icon('check') : state[0])),
        show(r.text != null && C.isSpeech(r) ? r.source[0] + r.text + r.source.at(-1) : r.text ?? r.source));
    }))]};
}
// Deleting hides a line from the script, the recording and the AI. Its place and any recording are kept.
async function cutLines(rows, cut) {
  if (locked()) return;
  const c = chapter;
  for (const r of rows) if (cut) r.cut = true; else delete r.cut;
  await saveBook(); draw();
  say(cut ? 'Line deleted.' : rows.length > 1 ? `${count(rows.length, 'line')} brought back.` : 'Line brought back.', false, cut && (() => { if (chapter === c) cutLines(rows, false); }));
}
function deletedLines() {
  const gone = chapter.rows.filter(r => r.cut), d = sheet('Deleted lines');
  const back = rows => () => { d.shut(); cutLines(rows, false); };
  d.fill('Deleted lines', h('p', {className: 'soft'}, 'Tap a line to put it back where it was.'),
    h('div', {className: 'group'}, gone.map(r => listRow(null, C.stripTags(r.text ?? r.source), r.role || 'No speaker yet', back([r]), 'plus'))),
    gone.length > 1 && btn('Bring them all back', back(gone), 'wide'));
}
// A text box with a wand that improves what you wrote, or writes it for you when it is empty.
function magic(label, input, name, request) {
  const note = h('p', {className: 'soft', role: 'status', hidden: true});
  const wand = iconBtn('wand', name, async () => {
    const was = input.value;
    wand.disabled = input.readOnly = true;
    startHum();
    wand.classList.add('busy');
    note.hidden = false;
    note.textContent = was.trim() ? 'Improving what you wrote' : 'Writing a suggestion';
    try {
      const got = C.readLines(await askWriter(request(was.trim()), null)).values().next().value;
      const better = C.stripTags(String(got.instructions || '')).trim().slice(0, 1000);
      if (!better) throw Error('Nothing useful came back. Try again.');
      input.value = better;
      note.replaceChildren('Improved. ', btn('Undo', () => { input.value = was; note.hidden = true; }, 'quiet'));
    } catch (e) { note.textContent = e.message; }
    stopHum();
    wand.classList.remove('busy');
    wand.disabled = input.readOnly = false;
  }, 'icon wand');
  return [h('div', {className: 'magic'}, field(label, input), wand), note];
}
async function openLine(r) {
  if (locked()) return;
  const key = r.role && P.takeKey(settings.voice, book, r), blob = key && await S.get('audio', key);
  const all = lines(), at = all.indexOf(r), said = C.wordsIn(r, book.pronunciation);
  let who = r.role;
  const people = h('div', {className: 'chips', role: 'group', ariaLabel: 'Speaker'}, book.roles.map(x => h('button', {type: 'button', className: 'chip', ariaPressed: String(x.name === who), onclick: e => {
    who = x.name;
    for (const c of people.children) c.setAttribute('aria-pressed', c === e.currentTarget);
  }}, face(x.name, true), x.name)));
  const how = h('textarea', {rows: 3, maxLength: 1000, value: r.instructions}), words = h('textarea', {rows: 2, className: 'words', value: r.text ?? C.unquote(r.source)});
  const slider = (label, value, min, max, step, text) => {
    const out = h('span', {}, text(value)), input = h('input', {type: 'range', min, max, step, value, oninput: e => { out.textContent = text(+e.target.value); }});
    return [h('label', {}, h('span', {className: 'between'}, label, out), input), input];
  };
  const [gapField, gap] = slider('Pause after', Math.min(r.gap_ms, 3000), 0, 3000, 10, v => (v / 1000).toFixed(2) + ' s');
  const [dbField, db] = slider('Volume', r.gain_db, -12, 6, 1, v => (v > 0 ? '+' : '') + v + ' dB');
  const save = async () => {
    const t = words.value.trim(), before = JSON.stringify(r);
    if (who !== r.role) r.who = !!who;
    r.role = who || null;
    r.instructions = how.value.trim();
    if (!t || t === C.unquote(r.source)) delete r.text; else r.text = t;
    if (+gap.value !== Math.min(r.gap_ms, 3000)) r.gap_ms = +gap.value;
    r.gain_db = +db.value;
    if (JSON.stringify(r) !== before) { delete r.error; await saveBook(); draw(); }
  };
  const url = blob && URL.createObjectURL(blob);
  const d = sheet(`Line ${at + 1} of ${all.length}`,
    r.error && h('p', {className: 'bad'}, r.error),
    r.link && h('div', {className: 'row'}, h('a', {href: r.link, target: '_blank', rel: 'noopener noreferrer', className: 'button'}, 'Download take'),
      filePick('Add that file', 'audio/*', async f => {
        try { const buf = await f.arrayBuffer(); await A.decode(buf.slice(0)); await keep(r, key, buf); await saveBook(); d.shut(); draw(); }
        catch (x) { d.shut(); say(x.message, true); }
      })),
    people, field('Words', words), said.length > 0 && h('p', {className: 'soft'}, 'Said as: ' + said.map(([w, s]) => `${w} → ${s}`).join(', ')), magic('How to say it', how, 'Improve this direction', note => C.polishPrompt(book, chapter.rows, r, who, words.value.trim(), note)),
    h('details', {}, h('summary', {}, 'Pause and volume'), gapField, dbField),
    h('div', {className: 'row'}, blob && btn('Play', e => hear(url, e.currentTarget), 'even', 'play'),
      btn(blob ? 'Record again' : 'Record this line', async () => {
        await save();
        if (!r.role) return ask('Choose who says this line first', 'OK');
        const now = P.takeKey(settings.voice, book, r), job = await S.get('jobs', now);
        const dead = ['failed', 'expired', 'cancelled', 'canceled'].includes(job?.state) || job?.pending && Date.now() - job.at > 23 * 3600e3;
        if (have.has(now) || dead) { r.version++; await saveBook(); }
        d.shut();
        const ran = await record([r]);
        if (ran && watching(ran) && recorded(r)) openLine(r);
      }, blob ? 'even' : 'main')),
    all.length > 1 && btn('Delete line', async () => { await save(); d.shut(); await cutLines([r], true); }, 'quiet wide bad', 'bin'),
    h('div', {className: 'row'}, btn('Previous', async () => { d.shut(); openLine(all[at - 1]); }, 'quiet even'), btn('Next', async () => { d.shut(); openLine(all[at + 1]); }, 'quiet even')));
  const [prev, next] = [...d.querySelectorAll('.quiet.even')];
  prev.disabled = at === 0; next.disabled = at + 1 === all.length;
  d.done = () => { voice.pause(); if (url) URL.revokeObjectURL(url); return save(); };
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
// `after` runs on the same working screen, so recording flows straight into the finished chapter.
const record = (rows, after, sample) => work('Getting the price', async job => {
  const stopWith = text => { job.stopped = true; return text; };
  const v = settings.voice, b = job.book, bad = C.problems(b, rows);
  if (bad.length) throw Error('Before recording: ' + bad.slice(0, 4).join('; ').replace(/\bt0*(\d+)/g, 'line $1') + (bad.length > 4 ? '…' : '') + '.');
  const key = await needKey(v.base);
  const todo = [], seen = new Set();
  for (const r of rows) {
    const k = P.takeKey(v, b, r);
    if (!have.has(k) && !seen.has(k)) { seen.add(k); todo.push({r, k, req: P.takeRequest(v, b, r), job: await S.get('jobs', k) || {}}); }
  }
  if (!todo.length) return after ? await after(job) : 'These lines are already recorded.';
  const store = t => j => S.put('jobs', t.k, j);
  if (v.type === 'spicy') {
    let n = 0;
    await each(todo, 3, async t => {
      if (job.stopped) return;
      t.max = await steady(() => P.quote(v, key, t.req, t.job, store(t)));
      stage('Getting the price', 'Nothing is bought until you say so.', ++n, todo.length);
    });
    if (job.stopped) return stopWith('Stopped. Nothing was bought.');
    notify('Ready to record', 'The price is in. Tap to check it.');
    const total = todo.reduce((s, t) => s + t.max, 0);
    if (total && !await ask(todo.length > 1 ? 'Ready to record?' : 'Record this line?', 'Record', '', [h('p', {className: 'price'}, usd(total)), h('p', {className: 'soft'}, `The most ${serviceName(v.base)} will charge for ${count(todo.length, 'line')}. It keeps going while you do other things.`)])) return stopWith('Nothing was bought.');
  } else if (v.rate || v.flat) {
    const total = todo.reduce((s, t) => s + P.estimate(v, t.req), 0);
    if (!await ask('Ready to record?', 'Record', '', [h('p', {className: 'price'}, usd(total)), h('p', {className: 'soft'}, `About what ${count(todo.length, 'line')} cost at ${serviceName(v.base)}’s listed price. It keeps going while you do other things.`)])) return stopWith('Nothing was bought.');
  } else if (!await ask(`Record ${count(todo.length, 'line')}?`, 'Record', `${serviceName(v.base)} bills you at its own rates and gives no price here. It keeps going while you do other things.`)) return stopWith('Nothing was bought.');
  let done = 0, failed = 0, fatal = null;
  stage('Recording', `${todo[0].r.role}: ${todo[0].r.source}`, 0, todo.length);
  await each(todo, 3, async t => {
    if (job.stopped || fatal) return;
    try {
      const get = () => P.render(v, key, t.req, t.job, store(t), t.max);
      // SpicyAPI picks a dropped line up again without a second charge. Others would bill it twice.
      const buf = await (v.type === 'spicy' ? steady(get) : get());
      await A.decode(buf.slice(0));
      await keep(t.r, t.k, buf);
      done++;
    } catch (e) {
      failed++;
      t.r.error = e.message;
      if (e.link) t.r.link = e.link;
      if (e.fatal) fatal = e;
    }
    if (!job.stopped) stage('Recording', `${t.r.role}: ${t.r.source}`, done + failed, todo.length);
  });
  await S.put('books', b.id, b);
  if (fatal) throw fatal;
  if (job.stopped) return `Stopped with ${done} recorded. Tap record to continue.`;
  if (failed) throw Error(`${done} recorded, ${failed} had a problem. Tap record to try again, or open the marked lines in Script.`);
  return after ? await after(job) : '';
}, {steps: ['Getting the price', 'Recording', after && 'Putting it together'], resume: after ? {kind: 'record', sample: !!sample} : {kind: 'line', id: rows[0].id}});

// ---------- the finished chapter ----------
// A mix is out of date once any take, pause or volume in it changes.
const mixOf = (rows, b = book) => rows.map(r => [P.takeKey(settings.voice, b, r), r.gap_ms, r.gain_db].join()).reduce((n, t) => { for (let i = 0; i < t.length; i++) n = Math.imul(n ^ t.charCodeAt(i), 16777619); return n >>> 0; }, 2166136261) + ' ' + rows.length;
const sampleOf = () => lines().slice(0, 8);
function mixTakes({book: b, chapter: c}, rows, title, wantWav) {
  const v = settings.voice, takes = [];
  for (const [i, r] of c.rows.entries()) {
    if (r.break || !rows.includes(r)) continue;
    const next = c.rows.slice(i + 1).find(x => !x.cut), k = P.takeKey(v, b, r);
    takes.push({id: r.id, load: () => S.get('audio', k), gap: next?.break ? next.gap_ms : r.gap_ms,
      db: (r.gain_db || 0) - (/\[whispering\]/.test(r.text || '') ? 2.2 : 0)});
  }
  stage(title, c.name, 0, takes.length);
  return A.mix(takes, n => stage(title, c.name, n, takes.length), wantWav);
}
async function buildMix(job, rows) {
  const {book: b, chapter: c} = job, sig = mixOf(rows, b), {mp3, seconds, cues} = await mixTakes(job, rows, 'Putting it together');
  const mix = {id: c.id, sig, sample: rows.length < C.speeches(c.rows).length, mp3, seconds, cues};
  if (chapter === c) mixed = mix;
  await S.put('audio', 'mix ' + c.id, mix);
}
// Playback only starts by itself if you stayed to wait for it.
const playIfWaiting = job => { if (job && watching(job) && !document.hidden) togglePlay(); };
const makeMix = async rows => playIfWaiting(await work('Putting it together', async job => { await buildMix(job, rows); if (!watching(job)) return 'Ready to listen.'; }, {resume: {kind: 'record', sample: rows.length < lines().length}}));
async function recordAndMix(rows) {
  playIfWaiting(await record(rows, async job => {
    await buildMix(job, rows);
    if (watching(job)) await go('listen'); else return 'Ready to listen.';
  }, rows.length < lines().length));
}
function recordAction() {
  const all = lines(), n = all.filter(recorded).length, sample = sampleOf();
  if (n === all.length) return ['Listen', () => go('listen'), 'listen'];
  return all.length <= 10 || sample.every(recorded) ? [n ? 'Record the rest' : 'Record the chapter', () => recordAndMix(all)] : ['Record a short sample', () => recordAndMix(sample)];
}
// The mix that fits the script as it is now, if there is one.
function current() {
  if (mixed?.id !== chapter.id) return null;
  const all = lines();
  if (mixed.sig === mixOf(all) && all.every(recorded)) return mixed;
  return mixed.sample && !all.every(recorded) && mixed.sig === mixOf(sampleOf()) ? mixed : null;
}
const player = new Audio();
let playing = null, onTick = () => {}, speed = 1;
function loadPlayer() {
  if (playing?.mix === mixed) return;
  if (playing) URL.revokeObjectURL(playing.url);
  playing = {mix: mixed, url: URL.createObjectURL(mixed.mp3), title: chapter.name, by: book.title};
  player.src = playing.url;
}
function showPlayer() {
  if (navigator.mediaSession && playing) {
    navigator.mediaSession.metadata = new MediaMetadata({title: playing.title, artist: playing.by, artwork: [{src: 'icon-512.png', sizes: '512x512', type: 'image/png'}]});
    for (const [name, fn] of [['play', () => player.play()], ['pause', () => player.pause()], ['seekbackward', () => skip(-15)], ['seekforward', () => skip(15)], ['seekto', e => seek(e.seekTime)]]) navigator.mediaSession.setActionHandler(name, fn);
  }
}
const seek = t => { player.currentTime = Math.max(0, Math.min(mixed.seconds, t)); onTick(); };
const skip = n => seek(player.currentTime + n);
function togglePlay() {
  if (!current()) return;
  voice.pause();
  loadPlayer();
  player.playbackRate = speed;
  if (player.paused) player.play().catch(() => {}); else player.pause();
}
for (const e of ['timeupdate', 'play', 'pause', 'ended']) player.addEventListener(e, () => onTick());
player.addEventListener('play', showPlayer);

function playerView(mix) {
  loadPlayer();
  const byId = new Map(lines().map(r => [r.id, r])), BARS = 72, W = 360;
  const at = t => mix.cues.findLast(c => c.start <= t) || mix.cues[0];
  // Each bar takes the colour of whoever is speaking.
  const wave = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  wave.setAttribute('class', 'wave'); wave.setAttribute('viewBox', `0 0 ${W} 64`); wave.setAttribute('preserveAspectRatio', 'none');
  const loud = mix.cues.reduce((m, c) => c.levels.reduce((n, x) => Math.max(n, x), m), 1);
  const bars = Array.from({length: BARS}, (_, i) => {
    const a = i / BARS * mix.seconds, b = (i + 1) / BARS * mix.seconds;
    let peak = 0, who = at((a + b) / 2);
    for (const c of mix.cues) if (c.end > a && c.start < b)
      for (let k = Math.max(0, Math.floor((a - c.start) * 10)); k < c.levels.length && c.start + k / 10 < b; k++) if (c.levels[k] > peak) { peak = c.levels[k]; who = c; }
    const tall = 5 + 57 * (peak / loud) ** 1.4, bar = document.createElementNS(wave.namespaceURI, 'rect');
    for (const [k, v] of Object.entries({x: i * W / BARS + 1, y: 32 - tall / 2, width: W / BARS - 2, height: tall, rx: 1.5, class: personOf(byId.get(who.id)?.role)})) bar.setAttribute(k, v);
    wave.append(bar);
    return bar;
  });
  const range = h('input', {type: 'range', min: 0, max: mix.seconds, step: .1, ariaLabel: 'Position', oninput: () => seek(+range.value)});
  const goBtn = iconBtn('play', 'Play', togglePlay, 'icon go'), now = h('span'), lineBtn = h('button', {type: 'button', className: 'now', onclick: () => { player.pause(); openLine(shown); }});
  let shown;
  onTick = () => {
    if (!wave.isConnected) return;
    const t = player.currentTime, row = byId.get(at(t).id);
    range.value = t;
    range.setAttribute('aria-valuetext', `${time(t)} of ${time(mix.seconds)}`);
    now.textContent = time(t);
    bars.forEach((b, i) => b.classList.toggle('done', (i + .5) / BARS <= t / mix.seconds));
    const state = player.paused ? 'Play' : 'Pause';
    if (goBtn.ariaLabel !== state) { goBtn.ariaLabel = state; goBtn.replaceChildren(icon(state.toLowerCase())); }
    if (row !== shown) {
      shown = row;
      lineBtn.replaceChildren(face(row.role), h('span', {className: 'grow'}, h('small', {}, row.role), h('q', {}, C.stripTags(row.text != null && C.isSpeech(row) ? row.source[0] + row.text + row.source.at(-1) : row.text ?? row.source))), icon('next'));
    }
  };
  const jump = (name, label, n) => { const b = iconBtn(name, label, () => skip(n)); b.append(h('i', {}, '15')); return b; };
  const pace = btn(speed + '×', () => { speed = {1: 1.25, 1.25: 1.5, 1.5: .85, .85: 1}[speed]; player.playbackRate = speed; pace.textContent = speed + '×'; }, 'speed');
  pace.ariaLabel = 'Speed';
  setTimeout(onTick);
  return h('div', {className: 'player'}, cover(book), h('div', {className: 'head'}, h('h1', {}, chapter.name), mix.sample && h('p', {className: 'soft'}, `Sample, first ${mix.cues.length} lines`)),
    h('div', {className: 'scrub'}, wave, range), h('div', {className: 'times'}, now, h('span', {}, time(mix.seconds))),
    h('div', {className: 'transport'}, pace, jump('back15', 'Back 15 seconds', -15), goBtn, jump('fwd15', 'Forward 15 seconds', 15), h('span')),
    lineBtn, !mix.sample && btn('Save or share', exportMenu, 'wide', 'share'));
}
const exportName = () => fileName(`${book.title} - ${chapter.name}${mixed.sample ? ' sample' : ''}`);
function exportMenu() {
  const name = exportName(), file = new File([mixed.mp3], name + '.mp3', {type: 'audio/mpeg'});
  menu('Save or share', [
    navigator.canShare?.({files: [file]}) && ['Share', 'Send it to another app', () => navigator.share({files: [file], title: chapter.name}).catch(() => {})],
    ['Save MP3', 'Best for listening', () => saveFile(mixed.mp3, name + '.mp3')],
    ['Save WAV', 'Full quality, for editing. Much larger.', async () => {
      const rows = mixed.sample ? sampleOf() : lines();
      work('Making the WAV', async job => { saveFile((await mixTakes(job, rows, 'Making the WAV', true)).wav, name + '.wav'); });
    }]]);
}
function listenView() {
  const all = lines(), n = all.filter(recorded).length, done = n === all.length, mix = current(), words = chapter.source;
  const undirected = all.some(r => !r.role || !r.instructions);
  if (mix) return {action: mix.sample && ['Record the rest', () => recordAndMix(all)], body: [playerView(mix)]};
  if (done) return {action: ['Put the chapter together', () => makeMix(all)], body: [h('div', {className: 'player'}, cover(book), h('div', {className: 'head'}, h('h1', {}, 'Every line is recorded'), h('p', {className: 'soft'}, 'Join them into one chapter. This is free and happens on your phone.')))]};
  const ring = h('div', {className: 'ring', role: 'img', ariaLabel: `${n} of ${all.length} lines recorded`}, h('b', {}, String(n)), h('small', {}, `of ${count(all.length, 'line')}`));
  ring.style.setProperty('--p', 100 * n / all.length);
  const [first] = recordAction();
  return {action: undirected ? ['Finish the script first', () => go('script')] : recordAction(), body: [h('div', {className: 'player'}, n ? ring : cover(book), h('div', {className: 'head'}, h('h1', {}, n ? 'Keep going' : 'Ready for the recording'),
    h('p', {className: 'soft'}, n ? 'Lines you already have are never bought twice.' : `${count(all.length, 'line')}, ${length(words)} of audio. You see the price before anything is bought.`)), faces()),
  !undirected && /sample/.test(first) && btn('Record the whole chapter', () => recordAndMix(all), 'wide')]};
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
    // Every service has a place for its key, in use or not.
    const hosts = [...[P.VOICES, P.WRITERS].flatMap(x => Object.values(x).map(p => p[1])), settings.voice.base, settings.writer.base]
      .filter((b, i, a) => P.hostOf(b) && a.findIndex(x => P.hostOf(x) === P.hostOf(b)) === i);
    const lock = h('input', {type: 'checkbox', checked: !!S.vault.lock});
    lock.onchange = guard(msg, async () => { try { await S.vault.setLock(lock.checked); } finally { lock.checked = !!S.vault.lock; } });
    const pick = (label, small, kind) => listRow(null, label, `${small}: ${modelName(settings[kind].model)} on ${serviceName(settings[kind].base)}`, () => openService(kind, fill));
    d.fill('Settings', msg,
      h('h2', {}, 'AI models'), h('div', {className: 'group'}, pick('Writer', 'Casts and directs', 'writer'), pick('Voices', 'Performs the lines', 'voice')),
      h('h2', {}, 'API keys'), h('div', {className: 'group'},
        hosts.map(b => keyRow(b, guard(msg, async () => { const had = keyFor(b); if (!await askKey(b)) return; fill(); if (!had) offerService(b, fill); }))),
        canLock && h('label', {className: 'item switch'}, lock, h('span', {className: 'grow'}, 'Ask for my fingerprint', h('small', {}, 'Or your screen lock, before keys are used')))),
      h('p', {className: 'soft'}, 'Keys are encrypted on this phone and never included in backups.'),
      Object.keys(S.vault.keys).length > 0 && btn('Remove saved keys', async () => { if (!locked(true) && await ask('Remove all saved keys?', 'Remove')) { await S.vault.forget(); fill(); } }, 'quiet wide bad'),
      h('h2', {}, 'Your books'), h('p', {className: 'soft'}, 'Books are kept on this phone only. Save a backup now and then.'),
      h('div', {className: 'row'}, btn('Save backup', backup, 'even'), filePick('Restore', '.json,application/json', f => { d.shut(); restore(f); })));
  }
  fill();
}
const keyRow = (base, onclick) => listRow(null, serviceName(base) + ' key', keyFor(base) ? 'Saved. Tap to change it.' : 'Tap to add your key', onclick, keyFor(base) ? 'check' : 'plus');
// A new key usually means you want to use that service, so switching is one tap.
function offerService(base, done) {
  const name = serviceName(base), type = Object.keys(P.SUGGESTED.voice).find(k => P.hostOf(P.VOICES[k][1]) === P.hostOf(base));
  if (!type || [settings.writer, settings.voice].some(x => P.hostOf(x.base) === P.hostOf(base))) return;
  const use = (...kinds) => async () => {
    try {
      for (const kind of kinds) await useService(kind, {type, base: (kind === 'voice' ? P.VOICES : P.WRITERS)[type][1], model: P.SUGGESTED[kind][type]});
      done(); draw();
    } catch (e) { ask(e.message, 'OK'); }
  };
  menu(`Use ${name} now?`, [['For everything', 'Casting, directing and voices', use('writer', 'voice')], ['Only for casting and directing', modelName(P.SUGGESTED.writer[type]), use('writer')],
    ['Only for voices', modelName(P.SUGGESTED.voice[type]), use('voice')], ['Not now', 'The key stays saved', () => {}]]);
}
async function useService(kind, cfg) {
  if (working) throw Error('Wait for the current job to finish before switching.');
  const voice = kind === 'voice';
  if (voice && ['spicy', 'nano'].includes(cfg.type)) {
    const key = await needKey(cfg.base);
    Object.assign(cfg, await lookup(() => P.describe(cfg, key)));
  }
  else {
    if (cfg.type !== 'custom') await needKey(cfg.base);
    if (voice) Object.assign(cfg, {fields: null, rate: null, flat: null, voices: cfg.type === 'openai' ? ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'] : []});
  }
  if (voice) await swapVoices(settings.voice, cfg);
  settings[kind] = cfg;
  await S.put('kv', 'settings', settings);
}
// Each role remembers its voice per model, so switching back restores the old cast.
async function swapVoices(from, to) {
  const id = v => v.base + ' ' + v.model;
  if (id(from) === id(to)) return;
  // Services that share a voice under different IDs keep the cast as it is.
  const theirs = P.demosFor(from, demos), ours = P.demosFor(to, demos);
  const twin = v => { const d = theirs.find(x => x.id === v); return d && ours.find(x => x.clip === d.clip)?.id; };
  const fixed = to.fields && !to.fields.voice_id ? 'Built-in voice' : null;
  for (const b of books) {
    for (const r of b.roles) {
      r.voices = {...r.voices, [id(from)]: r.voice_id};
      r.voice_id = fixed || r.voices[id(to)] || twin(r.voice_id) || null;
    }
    await S.put('books', b.id, b);
  }
}
const ago = at => { const m = Math.floor((Date.now() - at) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : count(Math.floor(m / 1440), 'day') + ' ago'; };
const PRICED = {
  writer: {nano: 'Plan means your NanoGPT subscription covers it. Plan ×2 uses more of it. Prices are per million tokens: sent, then received.', openrouter: 'Prices are per million tokens: sent, then received.',
    spicy: 'SpicyAPI lists one price per million tokens. It lines up with what others charge for text received.'},
  voice: {nano: 'Prices are per 1,000 characters of text, unless they say otherwise.', spicy: 'Prices are per 1,000 characters of text, unless they say otherwise.'},
};
// The list is kept on the phone, so it opens at once. It is fetched again after a day or when you ask.
async function modelPicker(kind, cfg, pick) {
  const slot = `models ${kind}1 ${cfg.base}`;
  const load = async () => {
    const key = await needKey(cfg.base), list = await lookup(() => (kind === 'voice' ? P.voiceModels : P.writerModels)(cfg, key));
    const got = {at: Date.now(), list: list.sort((a, b) => label(a).localeCompare(label(b), 'en', {numeric: true, sensitivity: 'base'}))};
    await S.put('kv', slot, got);
    return got;
  };
  const label = x => x.name || modelName(x.id);
  let saved = await S.get('kv', slot);
  if (!saved || Date.now() - saved.at > 864e5) try { saved = await load(); } catch (e) { if (!saved) throw e; }
  const on = new Map(), d = sheet('Choose a model');
  const has = (x, group) => x.facets[group] || [], chosen = () => [...on.values()].reduce((n, s) => n + s.size, 0);
  // Choices within a group widen the list, choices in different groups narrow it.
  const fits = (x, skip) => [...on].every(([group, set]) => group === skip || !set.size || has(x, group).some(v => set.has(v)));
  const toggle = (group, v) => { const set = on.get(group) || new Set(); if (!set.delete(v)) set.add(v); on.set(group, set); };
  const find = h('input', {type: 'search', placeholder: 'Search models', ariaLabel: 'Search models', autocapitalize: 'none', oninput: () => show()});
  const list = h('div', {className: 'group long'}), info = h('p', {className: 'soft', role: 'status'}), chips = h('div', {className: 'chips'});
  const ORDERS = {name: ['Name', () => 0], cheap: ['Cheapest', (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9)], fresh: ['Newest', (a, b) => b.created - a.created], reads: ['Reads most', (a, b) => b.reads - a.reads]};
  let order = 'name';
  const row = x => listRow(null, label(x), x.id, () => { d.shut(); pick(x.id); }, x.cost ? h('span', {className: 'cost' + (x.plan ? ' plan' : '')}, x.cost) : x.id === cfg.model ? 'check' : null, x.id === cfg.model ? 'on' : '');
  const found = () => saved.list.filter(x => fits(x) && matches(`${x.id} ${label(x)} ${has(x, 'Maker')}`, find.value));
  function show() {
    // The model in use stays on top.
    const hits = found().sort(ORDERS[order][1]).sort((a, b) => (b.id === cfg.model) - (a.id === cfg.model));
    list.replaceChildren(...hits.map(row));
    list.hidden = !hits.length;
    const all = saved.list.length;
    info.textContent = `${hits.length === all ? count(all, 'model') : `${hits.length} of ${count(all, 'model')}`} · Updated ${ago(saved.at)}`;
  }
  // Only what this service tells us, and only where it would make a difference.
  const groups = () => [...new Set(saved.list.flatMap(x => Object.keys(x.facets)))].map(g => {
    const n = new Map();
    for (const x of saved.list) for (const v of has(x, g)) n.set(v, (n.get(v) || 0) + 1);
    return [g, [...n].sort((a, b) => P.BANDS.indexOf(a[0]) - P.BANDS.indexOf(b[0]) || b[1] - a[1]).map(([v]) => v), n];
  }).filter(([, values, n]) => values.length > 1 || values.length && n.get(values[0]) < saved.list.length);
  function filters() {
    const f = sheet('Filters'), body = h('div', {className: 'stack'}), done = btn('', () => f.shut(), 'main'), wide = new Set();
    const paint = () => {
      body.replaceChildren(...groups().map(([g, values]) => {
        const some = wide.has(g) || values.length < 16 ? values : values.filter((v, i) => i < 12 || on.get(g)?.has(v));
        return h('section', {className: 'facet'}, h('h2', {}, g), h('div', {className: 'tools'}, some.map(v => {
          const n = saved.list.filter(x => fits(x, g) && has(x, g).includes(v)).length, picked = !!on.get(g)?.has(v);
          const b = btn(v, () => { toggle(g, v); paint(); }, 'chip');
          b.append(h('small', {}, String(n)));
          b.setAttribute('aria-pressed', picked);
          b.disabled = !n && !picked;
          return b;
        }), some.length < values.length && btn(`${values.length - some.length} more`, () => { wide.add(g); paint(); }, 'quiet')));
      }));
      done.textContent = `Show ${count(found().length, 'model')}`;
      clear.disabled = !chosen();
    };
    const clear = btn('Clear filters', () => { on.clear(); paint(); }, 'quiet wide');
    f.fill('Filters', body, h('div', {className: 'foot'}, done, clear));
    f.done = () => { bar(); show(); };
    paint();
  }
  function bar() {
    const quick = groups().find(([g]) => g === 'Cost')?.[1].filter(v => /^(Plan|Paid|Free)$/.test(v)) || [], picked = [...on].flatMap(([g, set]) => [...set].map(v => [g, v])).filter(([g, v]) => g !== 'Cost' || !quick.includes(v));
    const chip = (g, v) => { const b = btn(v, () => { toggle(g, v); bar(); show(); }, 'chip'); b.setAttribute('aria-pressed', !!on.get(g)?.has(v)); return b; };
    const sort = h('select', {className: 'chip', ariaLabel: 'Sort by', onchange: e => { order = e.target.value; show(); }}, Object.entries(ORDERS).filter(([k]) => k === 'name' || saved.list.some(x => x[{cheap: 'price', fresh: 'created', reads: 'reads'}[k]])).map(([k, [text]]) => h('option', {value: k}, text)));
    sort.value = order;
    chips.replaceChildren(...groups().length ? [btn(chosen() ? `Filters · ${chosen()}` : 'Filters', filters, 'chip', 'gear')] : [], ...['Plan', 'Free', 'Paid'].filter(v => quick.includes(v)).map(v => chip('Cost', v)), sort, ...picked.map(([g, v]) => chip(g, v)));
  }
  const again = iconBtn('refresh', 'Refresh the list', async () => {
    again.disabled = true; again.classList.add('busy');
    info.textContent = 'Loading models';
    try { saved = await load(); bar(); show(); } catch (e) { show(); info.textContent = e.message; }
    again.disabled = false; again.classList.remove('busy');
  });
  d.fill('Choose a model', PRICED[kind][cfg.type] && h('p', {className: 'soft'}, PRICED[kind][cfg.type]), h('div', {className: 'seek'}, find, again), chips, info, list);
  bar(); show();
}
function openService(kind, done) {
  const voice = kind === 'voice', presets = voice ? P.VOICES : P.WRITERS, title = voice ? 'Voice model' : 'Writer model', cfg = structuredClone(settings[kind]);
  const d = sheet(title), msg = h('p', {className: 'bad', role: 'alert'});
  async function apply() {
    if (!cfg.base.startsWith('https://') || !P.hostOf(cfg.base)) throw Error('Enter an https:// address.');
    if (!cfg.model) throw Error('Choose a model.');
    await useService(kind, cfg);
    d.shut(); done(); draw();
  }
  function fill() {
    const type = h('select', {onchange: e => {
      Object.assign(cfg, {type: e.target.value, base: presets[e.target.value][1], model: P.SUGGESTED[kind][e.target.value] || ''});
      fill();
    }}, Object.entries(presets).map(([k, p]) => h('option', {value: k}, p[0])));
    type.value = cfg.type;
    const choose = listRow(null, cfg.model ? modelName(cfg.model) : 'Choose a model', cfg.model || ' ', async () => {
      const small = choose.querySelector('small');
      msg.textContent = ''; choose.disabled = true; small.textContent = 'Loading models';
      try { await modelPicker(kind, cfg, id => { cfg.model = id; fill(); }); } catch (e) { msg.textContent = e.message; }
      small.textContent = cfg.model; choose.disabled = false;
    });
    d.fill(title, field('Service', type),
      cfg.type === 'custom' && field('Address', h('input', {type: 'url', value: cfg.base, placeholder: 'https://example.com/v1', autocapitalize: 'none', oninput: e => { cfg.base = e.target.value.trim().replace(/\/+$/, ''); }})),
      h('div', {className: 'group'}, P.hostOf(cfg.base) && keyRow(cfg.base, async () => { if (await askKey(cfg.base)) fill(); }), choose),
      btn('Type a model name', async () => { const m = await askText('Model name', cfg.model, {autocapitalize: 'none'}); if (m) { cfg.model = m; fill(); } }, 'quiet wide'),
      voice && h('p', {className: 'soft'}, 'Voices belong to one model. After changing it, choose new voices in Cast. Switch back and your old cast returns.'),
      msg, btn('Save', async e => { const b = e.currentTarget; b.disabled = true; try { await apply(); } catch (x) { msg.textContent = x.message; b.disabled = false; } }, 'main'));
  }
  fill();
}

// ---------- shell ----------
function draw() {
  const v = {library: libraryView, book: bookView, new: newView, chapter: chapterView}[route.view](), dark = matchMedia('(prefers-color-scheme:dark)').matches;
  document.documentElement.style.setProperty('--h', book ? hueOf(book) : 275);
  document.body.dataset.view = v.view || route.view;
  document.querySelector('meta[name=theme-color]').content = v.view === 'welcome' ? '#2b2350' : dark ? '#15131c' : '#ffffff';
  $('title').textContent = v.title || '';
  if (!working) document.title = book ? `${book.title} · Audiobook Studio` : 'Audiobook Studio';
  $('more').replaceChildren(icon(v.more ? 'more' : 'gear'));
  $('more').ariaLabel = v.more ? 'More' : 'Settings';
  $('more').onclick = v.more || openSettings;
  $('tabs').hidden = !v.tabs;
  for (const b of $('tabs').children) if (b.dataset.tab === route.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  const y = scrollY, [label, fn, ic] = v.action || [];
  $('action').hidden = !label;
  $('view').replaceChildren(...v.body.flat().filter(Boolean));
  $('action').replaceChildren(...(ic ? [icon(ic)] : []), label || '');
  $('action').onclick = fn;
  scrollTo(0, y);
}
$('back').append(icon('back'));
$('dismiss').append(icon('close'));
for (const b of $('tabs').children) { b.prepend(icon(b.dataset.tab)); b.onclick = () => { if (b.dataset.tab !== route.tab) go(b.dataset.tab); }; }
$('stop').onclick = () => { if (working) { working.stopped = true; $('stop').hidden = true; tell(working); } };
$('dismiss').onclick = () => say('');
$('shrink').onclick = () => { if (working) shrink(working, true); };
$('job').onclick = () => { if (working) shrink(working, false); };
$('tell').onclick = async () => { await Notification.requestPermission(); $('tell').hidden = Notification.permission !== 'default'; };
addEventListener('beforeunload', e => { if (working) e.preventDefault(); });

try {
  [demos, tags] = await Promise.all([fetch('voices.json').then(r => r.json()), fetch('tags.md').then(r => r.text()).then(C.parseTags)]);
  settings = await S.get('kv', 'settings') || structuredClone(P.DEFAULTS);
  await S.vault.load();
  books = await S.all('books');
  have = new Set(await S.keysOf('audio'));
  draft = await S.get('kv', 'draft') || {};
  // A reload stays where you were. A fresh start opens your books.
  const to = history.state?.view ? history.state : {view: 'library', depth: 0};
  history.replaceState(to, '');
  await open(to);
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  // The phone closed the app in the middle of something.
  // Another tab may still be busy with it, so this only counts when nothing is running.
  const idle = await navigator.locks.request('studio-work', {ifAvailable: true}, x => !!x);
  const cut = idle && await S.get('kv', 'unfinished'), b = cut && books.find(x => x.id === cut.book), c = b?.chapters.find(x => x.id === cut.chapter);
  if (cut) await S.del('kv', 'unfinished');
  if (c && await ask('Pick up where you left off?', 'Continue', `“${c.name}” was interrupted. Everything finished so far is saved.`)) {
    book = b;
    await openChapter(c, true);
    const rows = id => lines().filter(r => id.includes(r.id));
    if (['tags', 'line'].includes(cut.kind)) await go('script');
    picking = cut;
    await ({cast: autoCast, words: autoWords, tags: () => tagPass(rows(cut.ids), cut.fresh), record: () => recordAndMix(cut.sample ? sampleOf() : lines()), line: () => record(rows([cut.id])),
      direct: () => autoDirect(cut.redo), prepare: () => isCast(c) ? autoDirect() : prepare()})[cut.kind]();
  }
} catch (e) { say('The app could not start: ' + e.message, true); }
