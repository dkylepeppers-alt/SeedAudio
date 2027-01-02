import * as C from './core.js';
import * as P from './providers.js';
import * as S from './store.js';
import * as A from './audio.js';
import * as K from './keep.js';
import * as U from './update.js';
import * as X from './export.js';
import * as B from './beds.js';
import {sayFigures} from './figures.js';
import {readBook, splitText, TYPES} from './import.js';
import {$, h, icon, btn, iconBtn, field, filePick, art, cover, coverFile, ownPicture, keptPicture, refPicture, facePicture, hueOf, SCENE_COUNT, sheet, ask, askText, listRow, menu, searchList, matches} from './ui.js';

// Rounded up, so the price shown is never below the real maximum.
const usd = n => '$' + cents(n).toFixed(2);
const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const count = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
// As dollars are shown: to the next cent.
const cents = n => Math.ceil(n * 100 - 1e-6) / 100;
const wordsIn = s => s.trim().split(/\s+/).filter(Boolean).length;
const length = s => { const m = Math.round(wordsIn(s) / 150); return m < 1 ? 'under a minute' : `about ${m} min`; };

const guides = {};
let settings, tags, demos, books = [], book = null, chapter = null, mixed = null, have = new Set();
let route = {view: 'library', depth: 0};

// ---------- jobs ----------
// Jobs run side by side, as long as they are about different chapters. `on` holds the chapters a job works with, which stay as they are until it is done.
// `front` is the job that fills the screen. The others are behind the button at the top.
const jobs = new Set();
let front = null;
const jobOn = c => [...jobs].find(j => j.on.includes(c)), jobIn = (b, test = () => true) => [...jobs].find(j => j.book === b && test(j)), anyJob = () => [...jobs][0];
const nameOf = j => j.chapter?.name || j.title;

// ---------- messages and the working screen ----------
let hideTimer;
// `act` adds a button: a label and what it does.
function say(text, bad = false, act = null) {
  clearTimeout(hideTimer);
  $('status').hidden = !text;
  $('status').className = bad ? 'bad' : '';
  $('message').textContent = text || '';
  $('undo').hidden = !act;
  $('undo').textContent = act?.[0] || '';
  $('undo').onclick = () => { say(''); act[1](); };
  if (text && !bad) hideTimer = setTimeout(() => say(''), act ? 12000 : 5000);
  telling = false;
  if (!text && news.length) tellNext();
}
// Jobs can end at the same moment. What one has to say waits until the message of another was seen.
const news = [];
let telling = false;
function tellNext() { say(...news.shift()); telling = true; }
function report(...message) {
  if (!message[0]) return;
  news.push(message);
  if (!telling || $('status').hidden) tellNext();
}
// A change that could not be saved is always said, wherever it was made.
const whyNot = e => e?.name === 'QuotaExceededError' ? 'Your phone is out of space.' : e.message;
addEventListener('unhandledrejection', e => {
  const x = e.reason;
  if (x?.gone) { e.preventDefault(); say(x.message, true); dropBook(x.gone); }
  else if (x?.name === 'QuotaExceededError') { e.preventDefault(); say('Your phone is out of space, so your last change was not saved.', true); }
});

// ---------- other tabs ----------
// What is saved in another tab shows up here, and what is on screen follows once nothing is in the way.
const isTake = k => !String(k).startsWith('mix ');
let behind = false;
S.others(async ({store, key, gone}) => {
  // Still opening: everything is read in a moment anyway.
  if (!settings) return;
  if (store === 'audio') {
    if (isTake(key)) { if (gone) have.delete(key); else have.add(key); }
    else if (key === 'mix ' + chapter?.id && (!playing || playing.mix !== mixed)) mixed = await S.get('audio', key) || null;
  } else if (store === 'books') {
    const b = books.find(x => x.id === key);
    if (b) { if (!await S.pull('books', key, b)) dropBook(key); }
    else if (!gone) { const x = await S.get('books', key); if (x && !books.some(y => y.id === key)) books.push(x); }
  } else if (key === 'settings') await S.pull('kv', key, settings);
  else if (key === 'sounds') await S.pull('kv', key, shelf);
  else if (key === 'draft') return S.pull('kv', key, draft);
  else return;
  if (!behind) { behind = true; keepUp(); }
});
function keepUp() {
  if (front || route.view === 'new' || typing() || document.querySelector('dialog') || Date.now() - touched < 800) return setTimeout(keepUp, 1000);
  behind = false;
  if (chapter && !book?.chapters.includes(chapter)) return nav({view: 'book', book: book.id}, true);
  draw();
}
function dropBook(id) {
  const b = books.find(x => x.id === id);
  if (!b) return;
  if (playing?.book === b) unload();
  books = books.filter(x => x !== b);
  document.querySelectorAll('dialog').forEach(d => { d.done = null; d.shut?.(); });
  if (book === b) nav({view: 'library'}, true); else draw();
}
// The book and the recordings as they are on the phone right now. Everything that is paid for looks here first.
async function catchUp(b) {
  if (b && books.includes(b) && !await S.pull('books', b.id, b)) throw Object.assign(Error(`“${b.title}” was deleted in another tab.`), {gone: b.id});
  // What a job beside this one stores or deletes meanwhile still counts.
  const was = new Set(have), now = new Set((await S.keysOf('audio')).filter(isTake));
  for (const k of have) if (!was.has(k)) now.add(k);
  for (const k of was) if (!have.has(k)) now.delete(k);
  have = now;
}
let tabId;
const thisTab = () => tabId ??= navigator.locks.request('tab ' + crypto.randomUUID(), async lock => (await navigator.locks.query()).held.find(x => x.name === lock.name).clientId);
const elsewhere = async () => { const me = await thisTab(); return (await navigator.locks.query()).held.some(x => x.name === 'studio-work' && x.clientId !== me); };
// Before anything is deleted or replaced that a job here or in another tab may need.
async function busy(job) {
  if (blocked(job)) return true;
  if (!await elsewhere()) return false;
  say('The app is working in another tab. Try again once that is done.');
  return true;
}
// Work outside the working screen that an update must not cut short, opening the app included, and trips to a file picker or the share sheet.
let holds = 1, picker = false;
async function held(fn) { holds++; try { return await fn(); } finally { holds--; } }
addEventListener('pointerdown', () => { picker = false; }, true);
addEventListener('click', e => { if (e.target.type === 'file') picker = true; }, true);
const UPDATE = 'Update', typing = () => document.activeElement?.matches('input,textarea,select');
const calm = () => !jobs.size && !holds && !picker && !K.state.busy && player.paused && voice.paused && route.view !== 'new' && !document.querySelector('dialog') && !typing() && ($('status').hidden || $('undo').textContent === UPDATE);
async function update() { say('Updating'); if (!await U.apply()) say('The app is busy in another tab. The update waits until that is done.'); }
// Waits its turn behind other messages and a running job.
function offer() {
  if (jobs.size || !$('status').hidden) setTimeout(offer, 3000); else say('A new version is ready.', false, [UPDATE, update]);
}
// Shows where a job is. `done` of `total` counts lines, or whatever `unit` says.
function stage(job, title, note = '', done = null, total = 0, unit = 'line') {
  if (job.title !== title) {
    Object.assign(job, {title, began: Date.now()});
    if (!job.steps.includes(title)) job.steps.push(title);
    if (front === job) showSteps(job);
  }
  Object.assign(job, {note, done, total, unit});
  tell(job);
  live();
}
const showSteps = job => { const at = job.steps.indexOf(job.title); $('steps').replaceChildren(...job.steps.length > 1 ? job.steps.map((s, i) => h('li', {className: i < at ? 'done' : i === at ? 'current' : ''}, i < at ? icon('check') : h('i'), s)) : []); };
const partOf = job => job.total ? Math.min(1, job.done / job.total) : null, percent = part => part == null ? '' : Math.floor(part * 100) + '%';
const setBar = (bar, part) => { if (part == null) bar.removeAttribute('value'); else bar.value = part; };
function etaOf(job) {
  const part = partOf(job), spent = (Date.now() - job.began) / 1000, left = part && spent > 6 ? spent / part - spent : 0;
  return left > 90 ? `about ${Math.round(left / 60)} min left` : left > 5 ? 'about a minute left' : '';
}
function tell(job) {
  if (job.stopped) job.hint = 'Stopping. Finishing what is already under way.';
  if (front === job) {
    const wait = job.asking ? Math.round((Date.now() - job.asking) / 1000) : 0;
    $('stage-title').textContent = job.title;
    $('stage-note').textContent = job.note;
    setBar($('bar'), partOf(job));
    $('stage-count').textContent = job.hint || [job.total && `${Math.min(job.done, job.total)} of ${count(job.total, job.unit)}`, etaOf(job), wait > 4 && `${modelName(settings.writer.model)} has been thinking for ${wait} s`].filter(Boolean).join(' · ') || 'Getting started';
  }
  tellAll();
}
// The button at the top, the name of the page and the lock screen: one job by its name, several together.
function tellAll() {
  const all = [...jobs], one = front || all.length === 1 && all[0];
  $('job').hidden = $('job-bar').hidden = !all.length || !!front;
  if (!all.length) return;
  const part = one ? partOf(one) : all.reduce((n, j) => n + (partOf(j) || 0), 0) / all.length, title = one ? one.title : `${all.length} jobs running`;
  setBar($('job-bar'), part);
  $('job-title').textContent = title;
  $('job-note').textContent = one ? one.hint || [one.chapter?.name, etaOf(one)].filter(Boolean).join(' · ') : all.map(nameOf).join(', ');
  $('job-part').replaceChildren(one ? percent(part) : icon('next'));
  document.title = (one && part != null ? percent(part) + ' · ' : '') + title;
  if (navigator.mediaSession && player.paused) {
    const text = [title, one && percent(part)].filter(Boolean).join(' ');
    if (shownJob !== text) { shownJob = text; navigator.mediaSession.metadata = new MediaMetadata({title: text, artist: one && one.chapter?.name || 'Audiobook Studio', artwork: [{src: 'icon-512.png', sizes: '512x512', type: 'image/png'}]}); }
  }
}
let shownJob = '';
const stopJob = job => { job.stopped = true; job.halt?.abort(); if (front === job) $('stop').hidden = true; tell(job); };
// Everything that is running, each with its own progress. Tap one to see it in full.
function jobsSheet() {
  const d = sheet('Running now'), group = h('div', {className: 'group'});
  let rows = new Map();
  const paint = () => {
    if (!jobs.size) return d.shut();
    if (rows.size !== jobs.size || [...jobs].some(j => !rows.has(j))) {
      rows = new Map([...jobs].map(j => {
        const title = h('b'), small = h('small'), bar = h('progress', {className: 'bar', max: 1, ariaLabel: 'Progress'}), stop = btn('Stop', () => { stopJob(j); paint(); }, 'chip');
        stop.ariaLabel = `Stop ${nameOf(j)}`;
        return [j, {title, small, bar, stop, el: h('div', {className: 'pair'}, h('button', {type: 'button', className: 'item', onclick: () => { d.shut(); if (jobs.has(j)) shrink(j, false); }}, h('span', {className: 'grow'}, title, small, bar)), stop)}];
      }));
      group.replaceChildren(...[...rows.values()].map(x => x.el));
    }
    for (const [j, x] of rows) {
      x.title.textContent = nameOf(j);
      x.small.textContent = [j.chapter && j.title, j.hint || [percent(partOf(j)), etaOf(j)].filter(Boolean).join(' · ')].filter(Boolean).join(' · ');
      setBar(x.bar, partOf(j));
      x.stop.hidden = j.stopped;
    }
  };
  d.fill('Running now', group);
  paint();
  const tick = setInterval(paint, 500);
  d.done = () => clearInterval(tick);
}
// While you browse, the open screen follows the job. Never under a finger or during a scroll.
let touched = 0, drawn = 0;
for (const e of ['scroll', 'pointerdown', 'pointerup']) addEventListener(e, () => { touched = Date.now(); }, {passive: true});
function live() {
  const now = Date.now();
  if (front || route.view === 'new' || now - touched < 1500 || now - drawn < 1500 || !voice.paused || !player.paused && (route.tab === 'listen' || route.view === 'read') || document.querySelector('dialog')) return;
  drawn = now;
  draw();
}
function shrink(job, small) {
  front = small ? null : job;
  $('stage').hidden = small;
  document.querySelectorAll('header,main,#dock').forEach(e => { e.inert = !small; });
  if (small) { tellAll(); return draw(); }
  $('stage-art').replaceChildren(job.book || book ? art(job.book || book) : '');
  $('stop').hidden = job.stopped;
  $('tell').hidden = window.Notification?.permission !== 'default';
  showSteps(job); tell(job);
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
async function notify(title, body, tag) {
  if (!document.hidden || window.Notification?.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  reg?.showNotification(title, {body, tag, icon: 'icon-512.png'}).catch(() => {});
}
const watching = job => chapter === job.chapter && (jobs.has(job) ? front === job : job.seen);
// What a running job relies on stays as it is until that job is done. Everything else can be changed meanwhile.
function blocked(job) {
  if (!job) return false;
  say(`You can change this once “${nameOf(job)}” is finished.`);
  return true;
}
const locked = (c = chapter) => blocked(jobOn(c));
// Recording goes by the voices and pronunciations as they were when it began. Casting and directing go by who is in the cast.
const plays = (j, r) => !!j.rows && [...j.rows].some(x => x.role === r.name);
const voiceLocked = r => blocked(jobIn(book, j => plays(j, r))), roleLocked = r => blocked(r && jobIn(book, j => plays(j, r) || ['prepare', 'cast', 'direct', 'tell'].includes(j.kind)));
const wordsLocked = () => locked() || blocked(jobIn(book, j => j.rows));
// What you type in a sheet stays on the phone until it is saved there, so closing the app in between loses nothing.
const TYPED = 'typed ', typedOf = key => { try { const x = JSON.parse(localStorage.getItem(TYPED + key)); return Date.now() - x.at < 7 * 864e5 ? x : null; } catch { return null; } };
const untype = key => { try { localStorage.removeItem(TYPED + key); } catch { /* Nothing was kept. */ } };
// Answers a card that offers what was typed before, if there is any, and `done` for once the sheet has saved.
function keepTyping(key, name, ...inputs) {
  const was = inputs.map(x => x.value), old = typedOf(key);
  let changed = false;
  for (const x of inputs) x.addEventListener('input', () => {
    changed = true;
    const now = inputs.map(y => y.value);
    if (S.same(now, was)) return untype(key);
    try { localStorage.setItem(TYPED + key, JSON.stringify({at: Date.now(), name, now})); } catch { /* It is still on screen. */ }
  });
  const put = () => { inputs.forEach((x, i) => { x.value = old.now[i]; x.dispatchEvent(new Event('input')); }); card.remove(); };
  const card = old && old.now.length === inputs.length && !S.same(old.now, was) && h('div', {className: 'card typed'}, h('b', {}, 'You changed this before, but it was not saved.'), h('small', {}, `“${old.now.find((x, i) => x !== was[i]).slice(0, 90)}”`),
    h('div', {className: 'row'}, btn('Discard it', () => { untype(key); card.remove(); }, 'even quiet'), btn('Bring it back', put, 'even strong')));
  return {card, done: () => { if (changed || !card) untype(key); }};
}
// After the app was closed in the middle of typing, this leads back to it.
function typedBefore() {
  let last = null;
  try {
    for (const k of Object.keys(localStorage).filter(k => k.startsWith(TYPED))) {
      const x = typedOf(k.slice(TYPED.length)), [kind, id, where, line] = k.slice(TYPED.length).split(' '), b = books.find(y => y.id === id), c = b?.chapters.find(y => y.id === where), r = c?.rows.find(y => y.id === line && !y.cut);
      if (!x || kind !== 'line' || !r) { if (!x || kind === 'line') localStorage.removeItem(k); continue; }
      if (!last || x.at > last.at) last = {at: x.at, name: x.name, open: async () => { await nav({view: 'chapter', book: b.id, chapter: c.id, tab: 'script'}); openLine(r); }};
    }
  } catch { return; }
  if (last) say(`${last.name} has changes that were not saved.`, false, ['See', last.open]);
}
// Waits for a moment, or until the job is stopped. A lost connection may come back sooner, but a busy service gets all the time it asked for.
const pause = (ms, early, halt) => new Promise(ok => {
  const go = () => { clearTimeout(t); removeEventListener('online', go); document.removeEventListener('visibilitychange', go); halt?.removeEventListener('abort', go); ok(); }, t = setTimeout(go, ms);
  halt?.addEventListener('abort', go);
  if (early) { addEventListener('online', go); document.addEventListener('visibilitychange', go); }
});
async function steady(fn, job = null, most = 5) {
  for (let tries = 1; ; tries++) {
    try { const x = await fn(); if (job) job.hint = ''; return x; }
    catch (e) {
      // A service that is asked too much refuses without charging, and says how long to wait. A daily limit is not worth waiting for.
      const full = e.status === 429 && !(e.wait > 60), lost = P.dropped(e), busy = e.busy || full;
      if (job?.stopped || e.final || e.wait > 60 || !lost && !busy || tries > (e.link || busy && !full ? 2 : most)) { if (job) job.hint = ''; throw e; }
      if (job) { job.hint = lost ? 'Connection lost. Trying again.' : 'The service is busy. Trying again.'; tell(job); }
      await pause(full && e.wait ? e.wait * 1000 : busy ? tries * 4000 : Math.min(1000 * 2 ** (tries - 1), 10000), lost, job?.halt?.signal);
      // Nothing more is sent once you tapped Stop.
      if (job?.stopped) { job.hint = ''; throw Object.assign(e, {halted: true}); }
    }
  }
}
const patient = fn => () => fn().catch(e => { throw Object.assign(e, {busy: e.status === 429 || e.status >= 500}); });
// For quick lookups you are waiting on, so they give up sooner.
const lookup = fn => steady(patient(fn), null, 3);
// Everything that is paid for. SpicyAPI picks a dropped request up again without a second charge. Others might bill it twice,
// so there only a refusal is tried again by itself.
const paying = (v, get, job = null) => steady(v.type === 'spicy' ? get : () => get().catch(e => { throw Object.assign(e, {final: e.status !== 429}); }), job);
// The interrupted job being picked up again, for the next call to work().
let picking = null;
// Every chapter has its own note about the job that is running on it.
const noteAt = id => 'unfinished ' + id, settleUp = x => S.delIf('kv', noteAt(x.chapter), y => y.owner === x.owner);
const keepPlace = job => job.saved && S.put('kv', noteAt(job.saved.chapter), job.saved);
// Optional wishes for the AI, remembered with the chapter. What you wrote for the whole preparation carries over to each of its steps.
const guideOf = (c, kind) => (c.guide?.[kind] ?? (kind === 'sounds' || kind === 'scenes' || kind.startsWith('only:') ? '' : c.guide?.prepare) ?? '').trim();
// Wishes for one character are kept apart from those for the chapter. Both are sent, and the character's own count for more.
const onlyKey = who => 'only:' + encodeURIComponent(who);
const guideFor = (c, kind, who) => {
  const all = guideOf(c, kind), own = who ? guideOf(c, onlyKey(who)) : '';
  return own && all ? `For the whole chapter: ${all}\nFor ${who}, which comes first where the two differ: ${own}` : own || all;
};
const HINTS = {prepare: 'Mara is Scottish and dry. Keep the narrator warm and slow. Go easy on the tags.', cast: 'The guard and the captain are the same person. Make the villain sound older.',
  words: 'Saoirse is said “seer-sha”. Leave the place names alone.', direct: 'More tension in the storm scene. Let Ann sound tired.', only: 'Drier and more tired. Slower in the last scene. Fewer sighs.', tags: 'More breaths and pauses, no laughing.', sounds: 'A lonely, windy feel. No music. Leave the last scene silent.', scenes: 'Mostly places and weather. Keep the stranger’s face a surprise.'};
// Guidance goes into the book once you stop typing. Until then it is kept aside, so nothing is lost if the app closes at once.
async function typedGuides() {
  for (const k of Object.keys(localStorage).filter(k => k.startsWith(TYPED + 'guide '))) {
    const key = k.slice(TYPED.length), x = typedOf(key), [, id, where, kind] = key.split(' '), b = books.find(y => y.id === id), c = b?.chapters.find(y => y.id === where);
    if (x && c && guideOf(c, kind) !== x.now[0]) { c.guide = {...c.guide, [kind]: x.now[0]}; await S.put('books', b.id, b); }
    untype(key);
  }
}
function guideField(job, who = '') {
  const b = book, c = chapter, kind = who ? onlyKey(who) : job, whole = who && guideOf(c, job), note = h('textarea', {rows: 3, maxLength: 2000, value: guideOf(c, kind), placeholder: 'For example: ' + HINTS[who ? 'only' : job]});
  const key = ['guide', b.id, c.id, kind].join(' ');
  let timer = 0;
  const keep = async () => {
    if (!timer) return;
    clearTimeout(timer); timer = 0;
    await S.put('books', b.id, b);
    if (!timer) untype(key);
  };
  note.oninput = () => {
    c.guide = {...c.guide, [kind]: note.value};
    try { localStorage.setItem(TYPED + key, JSON.stringify({at: Date.now(), now: [note.value]})); } catch { /* It is saved in a moment. */ }
    clearTimeout(timer); timer = setTimeout(keep, 500);
  };
  note.onchange = keep;
  return [whole && h('p', {className: 'soft'}, `What you asked for the whole chapter still counts: “${whole.length > 120 ? whole.slice(0, 110).trimEnd() + '…' : whole}”`),
    ...magic('Guidance for the AI (optional)', note, 'Improve this guidance', was => C.guidePrompt(b, c, who ? 'only' : job, was, who))];
}
// A last word before an AI job starts.
function brief(kind, title, text, run, who = '') {
  if (locked()) return;
  const d = sheet(title, h('p', {className: 'soft'}, text), guideField(kind, who), btn('Start', async () => {
    if (!await ready('writer', kind === 'cast' && 'voice')) return;
    d.shut(); run();
  }, 'main', 'spark'));
}
const briefCast = () => brief('cast', 'Find characters', 'AI looks for anyone missing and picks missing voices. The cast you have stays.', autoCast);
// One tab at a time works on a book, with as many jobs as you like.
const desks = new Map();
async function atDesk(b, fn) {
  if (!b) return fn();
  while (desks.get(b.id)?.closing) await desks.get(b.id).over;
  let d = desks.get(b.id);
  if (!d) {
    desks.set(b.id, d = {n: 0});
    d.got = new Promise(ok => { d.over = navigator.locks.request('work ' + b.id, {ifAvailable: true}, held => { ok(!!held); return held && new Promise(done => { d.leave = done; }); }); });
  }
  d.n++;
  try {
    if (!await d.got) throw Error(`“${b.title}” is being worked on in another tab.`);
    return await fn();
  } finally { if (!--d.n) { d.closing = true; d.leave?.(); await d.over; if (desks.get(b.id) === d) desks.delete(b.id); } }
}
// The chapters of a book share a cast, so looking for characters and voices goes one chapter after the other. Nobody is found twice, and the rest runs side by side.
// Answers null if the job was stopped while it waited.
async function inTurn(job, title, fn) {
  const other = jobIn(job.book, j => j.casting);
  if (other) stage(job, title, `Waiting until ${nameOf(other)} has its characters`);
  try {
    return await navigator.locks.request('cast ' + job.book.id, {signal: job.halt.signal}, async () => {
      if (job.stopped) return null;
      job.casting = true;
      try { return await fn(); } finally { job.casting = false; }
    });
  } catch (e) { if (job.stopped && e.name === 'AbortError') return null; throw e; }
}
// A job belongs to the chapter it started on, whatever is on screen. The first one fills the screen, and more of them start out of the way.
async function work(title, fn, {steps = [title], resume = null, book: b = book, chapter: c = chapter, on = c ? [c] : []} = {}) {
  const from = picking?.cut, {begun, small = jobs.size > 0} = picking || {};
  picking = null;
  if (blocked([...jobs].find(j => j.on.some(x => on.includes(x))))) return false;
  if (joining && on.includes(joining.chapter)) joining.stopped = true;
  const job = {stopped: false, halt: new AbortController(), steps: steps.filter(Boolean), book: b, chapter: c, on, kind: resume?.kind, began: Date.now()};
  // Enough to carry on if the phone closes the app: what was running, and which lines are done.
  job.guide = from ? from.guide || '' : resume?.kind in HINTS ? guideFor(c, resume.kind, resume.who) : '';
  job.saved = resume && {done: {}, ...from, ...resume, owner: crypto.randomUUID(), guide: job.guide, book: b.id, chapter: c.id};
  jobs.add(job);
  let lock, end = ['', false], fine = false, mine = false;
  const awake = async () => { if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen').catch(() => null); };
  // You can go on listening while another job starts out of the way.
  if (!small) { voice.pause(); player.pause(); say(''); }
  startHum();
  if (navigator.mediaSession && player.paused) for (const x of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto']) navigator.mediaSession.setActionHandler(x, null);
  stage(job, title);
  if (!small) shrink(job, false); else if (route.view !== 'new') draw();
  begun?.();
  const tick = setInterval(() => tell(job), 1000);
  document.addEventListener('visibilitychange', awake);
  try {
    await navigator.locks.request('studio-work', {ifAvailable: true, mode: 'shared'}, async held => {
      if (!held) throw Error('The app is already working in another tab.');
      await atDesk(b, async () => {
        mine = true;
        await catchUp(b);
        if (on.some(x => !b.chapters.includes(x))) throw Error('This chapter was deleted in another tab.');
        await keepPlace(job);
        await awake();
        const got = await fn(job) || '';
        end = typeof got === 'string' ? [got, false] : [got.text, false, got.notes, got.act];
        fine = !job.stopped;
      });
    });
  } catch (e) { end = e.halted ? ['Stopped. Everything finished so far is saved.', false] : [e.name === 'NotAllowedError' ? 'Unlock was cancelled.' : whyNot(e), true, e.notes]; if (e.gone) setTimeout(() => dropBook(e.gone)); }
  clearInterval(tick);
  document.removeEventListener('visibilitychange', awake);
  // Only whoever wrote the note takes it away. It may belong to a job in another tab.
  if (mine && resume) await settleUp(job.saved);
  stopHum();
  lock?.release().catch(() => {});
  job.seen = front === job;
  jobs.delete(job);
  if (navigator.mediaSession && !jobs.size) { navigator.mediaSession.metadata = null; shownJob = ''; }
  if (!player.paused) showPlayer();
  if (end[2]?.length && c && books.includes(b)) { c.notes = end[2]; await S.put('books', b.id, b); }
  if (front === job) {
    front = null;
    document.querySelectorAll('header,main,#dock').forEach(e => { e.inert = false; });
  }
  // A half-typed chapter keeps its cursor.
  if (route.view !== 'new') draw(); else if (!jobs.size) document.title = 'Audiobook Studio';
  $('stage').hidden = !front;
  tellAll();
  const away = c && !watching(job), name = c?.name;
  const list = c && end[0] && (end[2] || end[1]) ? notesOf(b, c) : [], todo = list.filter(n => !isNews(n)).length, more = todo ? ` ${count(todo, 'thing')} to check.` : '';
  notify(end[1] ? 'Something needs a look' : `${name || 'Your book'} is ready`, end[0] || 'Tap to open it.', 'job ' + (c?.id || title));
  report((away ? `${name}: ${end[0] || 'finished.'}` : end[0]) + more, end[1], list.length && !end[3] || more ? ['See', () => checkList(b, c)] : end[3] || null);
  K.finished();
  return fine && job;
}
// Opens the chapter a finished job belongs to, wherever you are by now.
const visit = (job, tab) => nav({view: 'chapter', book: job.book.id, chapter: job.chapter.id, tab});

// ---------- shared helpers ----------
const saveBook = () => S.put('books', book.id, book);
const keyFor = base => S.vault.keys[P.hostOf(base)] || '';
const serviceName = base => ({'api.spicyapi.ai': 'SpicyAPI', 'nano-gpt.com': 'NanoGPT', 'openrouter.ai': 'OpenRouter', 'api.openai.com': 'OpenAI',
  'generativelanguage.googleapis.com': 'Google Gemini', 'api.elevenlabs.io': 'ElevenLabs'})[P.hostOf(base)] || P.hostOf(base);
// "google/gemini-3.8-flash/chat" reads as "Gemini 3.8 Flash".
const modelName = m => (m.replace(/\/(chat|text-to-[a-z]+)$/, '').replace(/\/(v[\d.]+)$/, '-$1').split('/').pop() || m).split('-').map(w => /^(gpt|tts|ai|hd)$/i.test(w) ? w.toUpperCase() : w[0]?.toUpperCase() + w.slice(1)).join(' ').replace(/^Elevenlabs/, 'ElevenLabs');
const pasteInto = input => btn('Paste', async () => {
  try { const t = await navigator.clipboard.readText(); if (t) { input.value = t; input.dispatchEvent(new Event('input')); } } catch { input.focus(); }
}, 'wide', 'paste');
// Asks for a missing key on the spot, then carries on with whatever needed it.
async function askKey(base) {
  const name = serviceName(base);
  const key = await askText(`Your ${name} key`, '', {type: 'password', placeholder: 'Paste your API key'},
    h('p', {className: 'soft'}, `Copy it from your ${name} account. It is encrypted on this phone and only ever sent to ${name}.`),
    P.KEYS[P.hostOf(base)] && h('a', {href: P.KEYS[P.hostOf(base)], target: '_blank', rel: 'noopener noreferrer', className: 'button wide'}, `Get a key from ${name}`));
  if (key) {
    await S.vault.save({...S.vault.keys, [P.hostOf(base)]: key});
    // Another key may see other models and prices, and may be someone else's money.
    rates = {};
    for (const k of await S.keysOf('kv')) if (String(k).startsWith('models ') && P.hostOf(k.split(' ')[2]) === P.hostOf(base)) await S.del('kv', k);
  }
  return key;
}
async function needKey(base) {
  if (S.vault.locked) await S.vault.unlock();
  if (!keyFor(base) && !await askKey(base)) throw Error(`${/^[AEIO]/.test(serviceName(base)) ? 'An' : 'A'} ${serviceName(base)} key is needed for this step.`);
  return keyFor(base);
}
function saveFile(blob, name) {
  const a = h('a', {href: URL.createObjectURL(blob), download: name});
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const fileName = s => s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Audiobook';
const personOf = (name, b = book) => { const i = b.roles.findIndex(r => r.name === name); return name === 'Narrator' ? 'p0' : 'p' + (1 + Math.max(0, i - 1) % 8); };
const initials = name => name.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map(w => w.match(/[\p{L}\p{N}]/u)[0].toUpperCase()).join('') || '?';
const face = (name, small) => h('span', {className: `face ${small ? 'small ' : ''}${name ? personOf(name) : 'who'}`, ariaHidden: 'true'}, name ? looks(name) : '?');
// A character's picture, or their initials.
const looks = (name, b = book) => { const src = b.roles.find(r => r.name === name)?.look?.picture; return src ? h('img', {src, alt: ''}) : initials(name); };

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
// Until a voice model is chosen, the sample book still knows the names of its cast.
const demo = id => (settings.voice.model ? demoList() : P.demosFor(P.FIRST.voice, demos)).find(d => d.id === id);
const demoSrc = id => new URL(`voices/${demo(id).clip}.mp3`, location.href).href;
// The line a character auditions with: the one you chose, or one of theirs that is long enough to judge a voice by and short enough to be cheap.
// It stays the same for every voice, so they can be compared. Someone with no lines yet borrows one from the story.
function auditionLine(role, b = book) {
  const at = role.audition, picked = at && b.chapters.find(c => c.id === at.chapter)?.rows.find(r => r.id === at.id && r.role === role.name && !r.cut && !r.break);
  if (picked) return picked;
  const length = r => C.plainWords(r).length, score = r => Math.abs(length(r) - 110) + 30 * C.tagCount(r), best = rows => rows.reduce((a, x) => a && score(a) <= score(x) ? a : x, null);
  const chapters = b.chapters.map(c => C.speeches(c.rows)), own = chapters.map(rows => rows.filter(r => r.role === role.name));
  return best(own.find(rows => rows.some(r => length(r) >= 40)) || own.flat()) || best(chapters.flat().filter(r => C.isSpeech(r) === (role.name !== 'Narrator')));
}
// An audition is a real take of that line. Give the character this voice, and the line is already recorded.
function audition(role, id, b = book) {
  const row = auditionLine(role, b);
  if (!row) return null;
  const own = row.role === role.name, as = {...b, roles: [{...role, voice_id: id}]}, x = own ? row : {...row, role: role.name, instructions: ''};
  return {row, key: P.takeKey(settings.voice, as, x), req: P.takeRequest(settings.voice, as, x), counts: own && !!row.instructions};
}
// A face in the cast plays the character's own recording once there is one.
async function hearRole(role, button) {
  const mine = [chapter, ...book.chapters.filter(c => c !== chapter)].flatMap(c => C.speeches(c.rows)).filter(r => r.role === role.name && recordedIn(book, r)), line = auditionLine(role), r = mine.includes(line) ? line : mine[0];
  return r ? hearLine(r, button) : hearVoice(role.voice_id, button, undefined, role);
}
// A voice with nothing to read speaks one short line, once. The clip is kept on the phone and played from there after that.
const SAMPLE = 'The lamp went out just after midnight. Nobody spoke. Then, somewhere below, a door opened.';
let samples = new Set();
const sampleKey = id => `demo ${settings.voice.base} ${settings.voice.model} ${id}`;
const hearVoice = (...x) => held(() => hearing(...x));
// Auditions run beside each other and beside jobs. The same line is bought once, here or in another tab.
const alone = (k, fn) => navigator.locks.request('studio-work', {ifAvailable: true, mode: 'shared'}, got => {
  if (!got) throw Error('The app is already working in another tab.');
  return navigator.locks.request('take ' + k, fn);
});
// Lines being read right now. AI keeps the words in them as they are, or what was paid for would no longer fit its line.
const reads = new Map();
// A line that has its recording after all is no longer a problem.
function settled(b) {
  const rows = b.chapters.flatMap(c => C.speeches(c.rows)).filter(r => r.error && recordedIn(b, r));
  for (const r of rows) { delete r.error; delete r.link; }
  return rows.length > 0;
}
// Auditions are saved like any recording, once you are done choosing rather than after each one.
let unsaved = false;
const auditioned = () => { if (unsaved && !document.querySelector('dialog')) { unsaved = false; K.finished(); } };
async function hearing(id, button, tell = text => say(text, !!text && !/^Making/.test(text)), role = null, story = !demo(id)) {
  if (!story) return hear(demoSrc(id), button);
  const v = settings.voice, b = book, c = chapter, shelf = role && auditionLine(role) ? 'audio' : 'kv';
  let part = shelf === 'audio' && audition(role, id), k = part ? part.key : sampleKey(id), blob = await S.get(shelf, k);
  if (!blob) {
    button.disabled = true;
    const buy = async () => {
      if (b) await catchUp(b);
      // Another tab may have changed the line or how it is said. What is there now is read.
      if (part) {
        part = audition(b.roles.find(r => r.name === role.name) || role, id, b);
        if (!part) throw Error('This line was removed in another tab.');
        k = part.key; reads.set(button, part.row);
      }
      return alone(k, async () => {
        // Another job or tab may have made it in the meantime.
        if (blob = await S.get(shelf, k)) { if (part) have.add(k); else samples.add(k); return true; }
        const key = await needKey(v.base), job = await S.get('jobs', k) || {}, save = j => S.put('jobs', k, j);
        const req = part ? part.req : P.takeRequest(v, {roles: [{name: 'x', voice_id: id}], pronunciation: {}}, {role: 'x', source: SAMPLE, text: SAMPLE, instructions: 'Read naturally.', version: 1});
        const again = unsure([job], v);
        if (again && !await ask('Hear this voice again?', part ? 'Hear the line' : 'Make a preview', '', [again])) return false;
        tell(part ? `Making ${voiceName(id)}’s audition` : `Making a preview of ${voiceName(id)}`);
        const get = () => P.render(v, key, req, job, save), buf = await paying(v, get);
        await A.decode(buf.slice(0));
        await S.put(shelf, k, blob = new Blob([buf]));
        if (part) await settle(k, job);
        // The receipt of a take stays with it, like that of any recording.
        if (part) have.add(k); else { await S.del('jobs', k); samples.add(k); }
        await addCost(b, c, {voice: voiceCost(v, job, req), ...part && {takes: 1}});
        if (part) unsaved = true;
        return true;
      });
    };
    try {
      // While a line of the book is read, no other tab may change what it says. A preview belongs to no book.
      const bought = await (part ? atDesk(b, buy) : buy());
      if (!bought) return;
      if (part && settled(b)) await S.put('books', b.id, b);
      tell('');
      auditioned();
    } catch (e) { return tell(e.message); } finally { button.disabled = false; reads.delete(button); }
  }
  if (button.isConnected) hear(clip(blob), button);
}
// Voices you added by their ID, as the lists show them. A name you gave one stays with its ID at that service, whichever model is chosen.
const asVoice = x => ({id: x.voice, name: x.name, sex: x.sex || undefined, age: x.age || undefined, accent: x.accent || undefined, note: x.note || undefined, saved: x.key});
const savedVoices = () => (settings.mine || []).filter(x => P.voiceFits(x, settings.voice)).map(asVoice);
const savedAs = id => { const all = (settings.mine || []).filter(x => x.voice === id && x.home.startsWith(settings.voice.base + ' ')), x = all.find(y => P.voiceFits(y, settings.voice)) || all[0]; return x && asVoice(x); };
const voiceInfo = id => demo(id) || savedAs(id) || P.voiceInfo(id, settings.voice.names?.[id], settings.voice.model), voiceName = id => voiceInfo(id).name;

// ---------- moving between screens ----------
async function open(next) {
  route = next;
  book = books.find(b => b.id === route.book) || null;
  chapter = book?.chapters.find(c => c.id === route.chapter) || null;
  if (['chapter', 'read'].includes(route.view) && !chapter) route.view = book ? 'book' : 'library';
  if (route.view === 'book' && !book) route.view = 'library';
  if (mixed?.id !== chapter?.id) {
    mixed = chapter && await S.get('audio', 'mix ' + chapter.id) || null;
    // Coming back to what is playing must not start it again.
    if (playing && mixed && playing.chapter.id === mixed.id && playing.mix.sig === mixed.sig && playing.mix.seconds === mixed.seconds) mixed = playing.mix;
  }
  voice.pause();
  const show = () => { draw(); scrollTo(0, 0); };
  if (document.startViewTransition && !document.hidden && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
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
// Saving when it was opened also brings in what another tab changed.
const openBook = async b => {
  b.opened = Date.now();
  try { await S.put('books', b.id, b); } catch (e) { if (e.gone) throw e; }
  return nav({view: 'book', book: b.id});
};
const openChapter = (c, replace) => nav({view: 'chapter', book: book.id, chapter: c.id, tab: recordedCount(c) || performed(c) ? 'listen' : 'cast'}, replace);
const go = tab => nav({...route, tab}, true);
// The two halves of home, and the parts of a chapter.
const HOME = [['library', 'Books', 'books'], ['sounds', 'Sounds', 'sounds']], PARTS = [['cast', 'Cast'], ['script', 'Script'], ['sounds', 'Sounds'], ['listen', 'Listen']];
addEventListener('popstate', e => {
  if (front) { history.pushState(route, ''); return shrink(front, true); }
  open(e.state || {view: 'library', depth: 0});
});
$('back').onclick = () => {
  if (route.depth > 0) history.back();
  else nav(route.view === 'read' ? {view: 'chapter', book: book.id, chapter: chapter.id, tab: 'listen'} : route.view === 'chapter' ? {view: 'book', book: book.id} : {view: 'library'}, true);
};

// ---------- library ----------
const recordedCount = c => { const b = books.find(b => b.chapters.includes(c)); return C.speeches(c.rows).filter(r => recordedIn(b, r)).length; };
function chapterState(c) {
  const job = jobOn(c);
  if (job) return [[job.title, percent(partOf(job))].filter(Boolean).join(' · '), 'half'];
  const n = recordedCount(c), all = C.speeches(c.rows).length, spot = places[c.id];
  if (!all) return ['Nothing to read aloud yet', ''];
  if (!isCast(c)) return ['Not prepared yet', ''];
  if (all && n === all || performed(c)) return [spot?.done ? 'Finished' : spot?.t > 5 ? left(spot.of - spot.t) : 'Ready to listen', 'full'];
  if (n) return [`${n} of ${count(all, 'line')} recorded`, 'half'];
  // A cast alone is not enough to record: every line needs a speaker and a direction first.
  const ready = C.speeches(c.rows).filter(r => r.role && r.instructions).length;
  return [ready === all ? 'Ready to record' : ready ? `${ready} of ${count(all, 'line')} directed` : 'Ready to direct', 'half'];
}
async function trySample() {
  let b = books.find(b => b.sample);
  if (!b) {
    say('Opening the demo');
    try {
      const [x, mp3] = await Promise.all([fetch('sample.json').then(r => r.json()), fetch('sample.mp3').then(r => { if (!r.ok) throw Error(); return r.blob(); })]), c = x.book.chapters[0];
      b = {...x.book, id: 'sample', sample: true, opened: Date.now()};
      c.script = scriptOf(C.speeches(c.rows));
      await S.put('audio', 'mix ' + c.id, {...x.mix, id: c.id, script: c.script, mp3: new Blob([mp3], {type: 'audio/mpeg'})});
      books.push(b);
      await S.put('books', b.id, b);
      await swapVoices(P.FIRST.voice, settings.voice, [b]);
    } catch { return say('The demo could not be loaded. Check your connection.', true); }
    say('');
  }
  await nav({view: 'book', book: b.id});
  await nav({view: 'chapter', book: b.id, chapter: b.chapters[0].id, tab: 'listen'});
}
function libraryView() {
  if (!books.length) return {view: 'welcome', tabs: HOME, action: ['Start a book', () => nav({view: 'new'}), 'plus'], body: [
    h('div', {className: 'hero'}, art({id: 'welcome', cover: 0})),
    h('div', {className: 'welcome'}, h('h1', {}, 'Your story, performed by a full cast'),
      h('p', {className: 'soft'}, 'Paste a chapter or open a whole book. AI finds the characters, gives each one a voice and directs the performance. You press play.')),
    h('div', {className: 'row'}, btn('Hear a demo', trySample, 'even'), btn('Restore backup', restoreMenu, 'even'))]};
  return {tabs: HOME, body: [h('div', {className: 'between'}, h('h1', {}, 'Your books'), btn('New book', () => nav({view: 'new'}), 'chip lead', 'plus')), keepCard(),
    h('div', {className: 'shelf'}, recent().map(b => h('button', {type: 'button', ariaLabel: [b.title, b.author && `by ${b.author}`, stateOf(b)].filter(Boolean).join(', '), onclick: e => { e.currentTarget.querySelector('.cover').style.viewTransitionName = 'cover'; openBook(b); }},
      tinted(cover(b), b), h('span', {}, b.picture && !b.titled && h('b', {}, b.title), h('small', {}, stateOf(b))))))]};
}
const stateOf = b => b.chapters.length ? `${count(b.chapters.length, 'chapter')} · ${chapterState(lastHeard(b) || b.chapters.at(-1))[0]}` : 'No chapters yet';
const lastHeard = b => b.chapters.find(c => c.id === places[b.id]?.chapter);
// The book you opened last comes first, on the wide spot.
const recent = () => books.toSorted((a, b) => (b.opened || 0) - (a.opened || 0));
const tinted = (e, b) => { e.style.setProperty('--h', hueOf(b)); return e; };
// Where to pick the book up: the chapter you were in, or the one after it once that is finished.
function onward(b) {
  const c = lastHeard(b);
  if (!c) return null;
  const to = places[c.id]?.done ? b.chapters[b.chapters.indexOf(c) + 1] : c;
  return to && chapterState(to)[1] === 'full' ? to : null;
}
async function listenOn(c) {
  const b = book;
  await nav({view: 'chapter', book: b.id, chapter: c.id, tab: 'listen'});
  if (!current()) { if (joining?.chapter === c) joining.play = true; } else if (player.paused || playing?.chapter !== c) togglePlay();
}
function bookView() {
  const c = cover(book), go = onward(book), add = () => nav({view: 'new', book: book.id});
  c.style.viewTransitionName = 'cover';
  return {title: '', more: bookMenu, action: !book.chapters.length ? ['Add a chapter', add, 'plus'] : go && !playing?.on ? [`${places[go.id]?.t ? 'Continue' : 'Play'} ${go.name}`, () => listenOn(go), 'play'] : null, body: [
    h('div', {className: 'book'}, c, h('div', {className: 'head'}, h('h1', {}, book.title), book.author && h('p', {className: 'soft'}, book.author)), book.roles.length > 1 && faces()),
    book.chapters.length ? h('div', {className: 'group'}, book.chapters.map(c => {
      const [text, dot] = chapterState(c);
      return listRow(h('span', {className: 'dot ' + dot}), c.name, jobOn(c) || / left$/.test(text) ? text : `${text} · ${length(c.source)}`, () => openChapter(c));
    }), listRow(icon('plus'), 'Add a chapter', '', add, null)) : h('p', {className: 'soft'}, 'Add the first chapter to get started.')]};
}
// Drag a handle to move a chapter, or use the arrow keys on it.
function arrange() {
  const b = book, d = sheet('Arrange chapters'), list = h('div', {className: 'group sorting'});
  const row = c => {
    const grip = iconBtn('grip', `Move ${c.name}`, null, 'icon grip'), e = h('div', {className: 'item'}, h('span', {className: 'grow'}, c.name), grip);
    e.chapter = c;
    grip.onkeydown = k => { const to = k.key === 'ArrowUp' ? e.previousSibling : k.key === 'ArrowDown' ? e.nextSibling : null; if (!to) return; k.preventDefault(); if (k.key === 'ArrowUp') to.before(e); else to.after(e); grip.focus(); };
    grip.onpointerdown = p => {
      grip.setPointerCapture(p.pointerId);
      e.classList.add('held');
      const timer = setInterval(() => { const box = d.getBoundingClientRect(); if (y > box.bottom - 90) d.scrollTop += 8; else if (y < box.top + 110) d.scrollTop -= 8; move(); }, 16);
      let y = p.clientY;
      const move = () => {
        const up = e.previousSibling?.getBoundingClientRect(), down = e.nextSibling?.getBoundingClientRect();
        // The row under the finger stays put and its neighbour moves, or the finger would lose hold of it.
        if (up && y < up.top + up.height / 2) e.after(e.previousSibling); else if (down && y > down.top + down.height / 2) e.before(e.nextSibling);
      };
      grip.onpointermove = m => { y = m.clientY; };
      grip.onpointerup = grip.onpointercancel = () => { clearInterval(timer); grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; e.classList.remove('held'); };
    };
    return e;
  };
  list.append(...b.chapters.map(row));
  d.fill('Arrange chapters', h('p', {className: 'soft'}, 'Drag the handles to change the order.'), list, h('div', {className: 'foot'}, btn('Done', () => d.shut(), 'main')));
  d.done = async () => {
    const order = [...list.children].map(e => e.chapter);
    if (order.some((c, i) => c !== b.chapters[i])) { b.chapters = order; await S.put('books', b.id, b); upNext = null; if (!player.paused) showPlayer(); draw(); }
  };
}
async function coverSheet() {
  const b = book, d = sheet('Choose a cover'), done = async () => { await S.put('books', b.id, b); freshArt(b); d.shut(); draw(); }, msg = h('p', {className: 'bad', role: 'alert'}), made = coversOf(b);
  const shots = await Promise.all(made.map(x => madePicture(x.file)));
  d.fill('Choose a cover', btn(made.length ? 'Make another with AI' : 'Make one with AI', () => { d.shut(); studio(coverOf(b)); }, 'wide strong', 'wand'),
    filePick('Use my own picture', 'image/*', async f => { try { const x = await ownPicture(f); wearCover(b, x); await done(); } catch (e) { msg.textContent = whyNot(e); } }, 'button wide', 'file'), msg,
    made.length > 0 && [h('h2', {}, 'Made for this book'), h('div', {className: 'covers'}, made.map((x, i) => h('button', {type: 'button', ariaLabel: `Made cover ${i + 1}`, ariaPressed: String(b.made === x.file), onclick: () => { d.shut(); studio(coverOf(b), x.file); }}, h('img', {src: shots[i], alt: '', className: 'art'})))), h('h2', {}, 'Ready-made')],
    h('div', {className: 'covers'}, Array.from({length: SCENE_COUNT}, (_, i) => h('button', {type: 'button', ariaLabel: `Cover ${i + 1}`, ariaPressed: String(!b.picture && b.cover === i),
      onclick: async () => { wearCover(b, {cover: i}); await done(); }}, art({...b, picture: null, cover: i})))));
}
// What the book wears: a scene, your own picture, or a made one, which is also kept in full under `made`.
function wearCover(b, x) {
  for (const k of ['picture', 'hue', 'titled', 'made']) delete b[k];
  Object.assign(b, x);
}

// ---------- pictures made from a description ----------
// Every picture ever made stays until you clear it, as each one was paid for.
const still = list => (list || []).filter(x => have.has(x.file)), coversOf = b => still(b.covers);
// The three things that get a picture: a book, a character and a scene. `slot` is the lock and the receipt, `idea` what was typed.
const coverOf = b => ({
  b, slot: 'cover ' + b.id, idea: 'cover idea ' + b.id, file: 'cover ', kind: 'cover', one: 'cover', it: 'the cover', cast: true, title: 'Make a cover', here: 'for this book', name: `“${b.title}”`, paints: 'Paints the cover', save: `${b.title} cover`,
  hint: 'For example: The lighthouse in a storm, no people.', empty: 'Leave this empty and AI describes one from your book',
  list: () => b.covers || [], put: list => { if (list.length) b.covers = list; else delete b.covers; }, worn: () => b.made, there: () => true,
  prompt: (...x) => C.coverPrompt(b, ...x), about: () => C.digest(b),
});
// A character is known by `look.id`, so a new name or a change in another tab does not lose their pictures.
function personOfBook(b, r) {
  const {id} = r.look, now = () => b.roles.find(x => x.look?.id === id) || r;
  return {
    b, slot: `person ${b.id} ${id}`, idea: 'person idea ' + id, file: 'person ', kind: 'person', one: 'picture', it: 'them', title: `Picture of ${now().name}`, here: `of ${now().name}`, name: now().name, paints: 'Paints the picture', save: now().name, person: now,
    hint: 'For example: In her sixties, weathered, a yellow raincoat.', empty: 'Leave this empty and AI describes them from your book',
    list: () => now().look.made || [], put: list => { const l = now().look; if (list.length) l.made = list; else delete l.made; }, worn: () => now().look.file, there: () => b.roles.some(x => x.look?.id === id),
    prompt: (...x) => C.personPrompt(b, now(), ...x), about: () => C.passages(b, now().name),
  };
}
// A scene is one moment of a chapter, known by its own `id` and placed by the `line` it begins with.
function sceneOfBook(b, c, v) {
  const {id} = v, where = () => b.chapters.find(x => x.id === c.id), now = () => where()?.views?.find(x => x.id === id) || v, line = () => rowOf(c, now())?.id;
  return {
    b, slot: `scene ${b.id} ${id}`, idea: 'scene idea ' + id, file: 'scene ', kind: 'scene', one: 'picture', it: 'the scene', cast: true, chapter: c, scene: now, title: 'Paint a scene', here: 'for this scene', name: `“${sceneName(c, v)}”`, paints: 'Paints the scene', save: `${b.title} ${sceneName(c, v)}`,
    hint: 'For example: Seen from the boat, in heavy rain.', empty: 'Leave this empty and AI describes the moment from your chapter',
    list: () => now().made || [], put: list => { const v = now(); if (list.length) v.made = list; else delete v.made; }, worn: () => now().file, there: () => !!where()?.views?.some(x => x.id === id),
    prompt: (...x) => C.scenePrompt(b, c, {...now(), line: line()}, ...x), about: () => C.sceneText(c, line()),
    // Until you choose, it starts with whoever is there.
    start: () => now().who || C.present(b, c, line()),
  };
}
const makersOf = b => [coverOf(b), ...b.roles.filter(r => r.look).map(r => personOfBook(b, r)), ...b.chapters.flatMap(c => scenesIn(b, c))], scenesIn = (b, c) => (c.views || []).map(v => sceneOfBook(b, c, v));
// Characters whose picture can go along as a reference, and the ones chosen for this picture, in the order they are numbered.
const pictured = b => b.roles.filter(r => r.look?.file && have.has(r.look.file));
const refsOf = (x, idea) => x.cast ? (idea.refs || []).map(id => pictured(x.b).find(r => r.look.id === id)).filter(Boolean) : [];
const castKey = refs => refs.map(r => r.look.id).join();
// Whether AI has a description to write. A change in who is in the picture means everyone's part has to be given out again.
const ownWords = idea => !!idea.text.trim() && !idea.fresh && !(idea.text === idea.wrote && idea.guide !== idea.from);
// The same goes for a description AI wrote with another rendering style in mind.
// `wrote` is what AI described by itself, and `polished` what its wand made of the words in the box.
const byAI = idea => !!idea.text && (idea.text === idea.wrote || idea.text === idea.polished?.text);
const needsWords = ({b}, idea, refs) => !ownWords(idea) || castKey(refs) !== (idea.cast || '') || byAI(idea) && C.styleOf(b) !== (idea.text === idea.wrote ? idea.styled || '' : idea.polished.styled);
const takesOnly = (s, n) => !s.refs ? `${s.name} paints from words only. Choose a model that takes pictures, or leave the characters out.` : n > s.refs.most ? `${s.name} takes up to ${count(s.refs.most, 'character')}. Leave out ${n - s.refs.most}, or choose another model.` : '';
const shown = new Map();
async function madePicture(file) {
  if (!shown.has(file)) { const blob = await S.get('audio', file); if (!blob) return ''; shown.set(file, URL.createObjectURL(blob)); }
  return shown.get(file);
}
async function pictureTerms() {
  const key = await needKey(settings.picture.base);
  return {key, s: await lookup(() => P.describePicture(settings.picture, key))};
}
// Pictures being made right now, by slot. They carry on when their sheet is closed.
const painting = new Map();
// A purchase that can still be picked up without paying again.
const openOrder = x => !!x && !!(x.job.taskId || x.job.link || x.job.pending && Date.now() - x.job.at < 23 * 3600e3);
function paintPicture(x, idea, terms) {
  const job = {began: Date.now(), note: '', idea};
  painting.set(x.slot, job);
  startHum();
  job.done = held(() => navigator.locks.request(x.slot, {ifAvailable: true}, got => { if (!got) throw Error(`A ${x.one} ${x.here} is being made already.`); return pictureBuying(x, job, terms); }))
    .finally(() => { stopHum(); painting.delete(x.slot); });
  return job;
}
// The order and its receipt stay on the phone until the picture is stored, so an interrupted one is picked up.
async function pictureBuying(x, job, terms) {
  const {b, slot} = x, idea = job.idea, frame = x.person ? C.FRAMES[idea.view][1] : '';
  await catchUp(b);
  if (!x.there()) throw Error(x.scene ? 'This scene was removed in another tab.' : `${x.name} is no longer in the cast.`);
  let old = await S.get('jobs', slot);
  // It was stored and counted, and the app closed before its receipt was cleared.
  if (old?.order.file && x.list().some(y => y.file === old.order.file)) {
    await S.del('jobs', slot);
    if (!terms) return old.order.file;
    old = null;
  }
  const resumed = openOrder(old);
  let order = old?.order, key, deal = old?.job || {};
  if (resumed) key = await needKey(order.s.base);
  else {
    if (!terms) throw Error(`Try again to make a new ${x.one}.`);
    const got = await terms;
    let {s} = got;
    key = got.key;
    // A choice the app made for you fits the model. One you made is never cut short in silence.
    if (idea.auto) idea.refs = (idea.refs || []).slice(0, s.refs?.most || 0);
    const refs = refsOf(x, idea), wrong = refs.length && takesOnly(s, refs.length);
    if (wrong) throw Error(wrong);
    if (refs.length) s = P.withRefs(s);
    // The style as it is now counts for the description, its size and the picture, even if it is changed meanwhile.
    const look = {style: structuredClone(b.style)}, whole = t => C.rendered(look, [t, frame, C.refNote(t, refs.length)].filter(Boolean).join(' '), refs.length), fits = t => whole(t).length <= s.chars;
    const room = s.chars - whole(refs.map((r, i) => `Image ${i + 1}`).join(' ')).length;
    // New guidance calls for a new description, unless you wrote this one yourself.
    if (needsWords(x, idea, refs)) {
      const styled = C.styleOf(look);
      if (styled && room < 120) throw Error(`${s.name} takes up to ${count(s.chars, 'character')}, which leaves no room for a description beside the rendering style. Shorten your own words for the style, or choose another model.`);
      job.note = refs.length ? 'Giving everyone their part' : 'Writing the description';
      const note = ownWords(idea) ? idea.text.trim() : '';
      const tried = [...new Set([...x.list().map(y => y.text), idea.text])].filter(Boolean);
      const got = plainText(1500)(C.readLines(await askWriter(C.guided(x.prompt(note, note ? [] : tried, Math.min(900 + 70 * refs.length, 1500, room), refs), idea.guide.trim()), null, b, x.chapter || null)));
      if (!got) throw Error('No description came back. Try again, or describe ' + x.it + ' yourself.');
      Object.assign(idea, {text: got, wrote: got, from: idea.guide, cast: castKey(refs), styled});
      await S.put('kv', x.idea, {...idea, fresh: false});
      job.wrote?.();
    }
    // Nobody should have to shorten what AI wrote, for this model or one chosen later.
    if (byAI(idea) && !fits(idea.text.trim())) {
      const short = C.fitted(idea.text.trim(), fits);
      if (short) {
        if (idea.text === idea.wrote) idea.wrote = short; else idea.polished = {...idea.polished, text: short};
        idea.text = short;
        await S.put('kv', x.idea, {...idea, fresh: false});
        job.wrote?.();
      }
    }
    const text = idea.text.trim(), words = whole(text);
    if (words.length > s.chars) throw Error(`${s.name} takes up to ${count(s.chars, 'character')}, and the description${C.styleOf(look) ? ' with the rendering style' : ''} has ${words.length.toLocaleString()}. Shorten it, or choose another model.`);
    const again = unsure([deal], order?.s || s);
    if (again && !await ask(`Make a ${x.one} again?`, 'Make it again', '', [again])) throw Error('Nothing was bought.');
    // Small enough for every service, however many go along.
    const pictures = await Promise.all(refs.map(async r => { const blob = await S.get('audio', r.look.file); if (!blob) throw Error(`The picture of ${r.name} is no longer on your phone. Make a new one, or leave them out.`); return refPicture(blob, Math.floor(1.3e6 / refs.length)); }));
    order = {s, text, req: P.pictureRequest(s, words, pictures), ...x.person && {view: idea.view}, file: x.file + crypto.randomUUID()}; deal = {};
  }
  const {s, req, text, file, view} = order, save = j => S.put('jobs', slot, {order, job: j});
  job.note = resumed ? `Picking up your ${x.one}` : `Painting your ${x.one}`;
  try {
    const get = () => P.render(s, key, req, deal, save), blob = await keptPicture(new Blob([await paying(s, get)]));
    const cost = {picture: s.type === 'spicy' ? paidFor(deal) : deal.cost ?? s.price};
    // The picture and what it cost are stored in one step, so neither can be there without the other.
    x.put([...x.list(), {file, text, model: s.name, ...view && {view}}]);
    const payers = [b, x.chapter && b.chapters.find(c => c.id === x.chapter.id)].filter(Boolean);
    for (const y of payers) countCost(y, cost);
    try { await S.putAll([['audio', file, blob], ['books', b.id, b]]); } catch (e) { x.put(x.list().filter(y => y.file !== file)); for (const y of payers) countCost(y, cost, -1); throw e; }
    have.add(file);
  } catch (e) {
    const dead = ['failed', 'expired', 'cancelled', 'canceled'].includes(deal.state);
    // Nothing is left to pick up or to ask about.
    if (dead || !openOrder({job: deal}) && !deal.sent && !deal.lost) await S.del('jobs', slot);
    throw dead ? Error(`This ${x.one} could not be made. Try again, or describe it another way.`) : e;
  }
  await S.del('jobs', slot);
  K.finished();
  return file;
}
// Every character gets a name for their pictures the first time. `then` runs once the maker is closed.
async function personStudio(r, pick = '', then) {
  const b = book;
  // One tab at a time, so two of them never give the same character different names.
  const there = await navigator.locks.request('looks ' + b.id, async () => {
    await catchUp(b);
    if (!b.roles.includes(r)) return false;
    if (!r.look) { r.look = {id: crypto.randomUUID()}; await S.put('books', b.id, b); }
    return true;
  });
  if (!there) { draw(); return say(`${r.name} is no longer in the cast.`, true); }
  return studio(personOfBook(b, r), pick, then);
}
// How every picture of a book is rendered: a preset, your own words, or both.
const styleShot = key => h('img', {src: `styles/${key}.jpg`, alt: '', className: 'art'});
const styleRow = (b, open) => listRow(h('span', {className: 'thumb'}, C.STYLES[b.style?.key] ? styleShot(b.style.key) : icon('image')), C.styleName(b) || 'Choose a rendering style', C.STYLES[b.style?.key] && !b.style.text ? 'Rendering style of this book' : b.style?.key !== 'free' && b.style?.text || (b.style?.key ? 'Rendering style of this book' : 'Every picture of this book shares it'), open);
function styleSheet(b, then) {
  let key = b.style?.key || '';
  const text = h('textarea', {rows: 2, maxLength: C.STYLE_WORDS, value: b.style?.text || ''}), msg = h('p', {className: 'soft', role: 'status'});
  const typed = keepTyping(['style', b.id].join(' '), 'Rendering style', text), box = magic('In your own words', text, 'Improve this style', was => C.stylePrompt(b, key, was), {read: plainText(C.STYLE_WORDS)});
  const tile = (k, name, small) => h('button', {type: 'button', value: k, ariaLabel: `${name}. ${small}`, onclick: () => { key = key === k ? '' : k; msg.textContent = ''; show(); }}, h('span', {}, styleShot(k)), h('b', {}, name), h('small', {}, small));
  const tiles = h('div', {className: 'styles', role: 'group', ariaLabel: 'Rendering styles'}, Object.entries(C.STYLES).map(([k, [name, small]]) => tile(k, name, small)));
  const free = h('button', {type: 'button', value: 'free', className: 'button wide', onclick: () => { key = key === 'free' ? '' : 'free'; msg.textContent = ''; show(); }}, icon('spark'), 'Let AI choose for each picture');
  const about = h('p', {className: 'soft'});
  const show = () => {
    for (const y of [...tiles.children, free]) y.setAttribute('aria-pressed', y.value === key);
    about.textContent = key === 'free' ? 'Each picture may look different. Your own words are not used.' : key ? 'Added to the style you chose below. You can leave this empty.' : 'Describe a style of your own, or choose one below and add to it.';
    text.placeholder = key && key !== 'free' ? 'For example: Cold blues and greys, one warm light.' : 'For example: Cut-paper collage with torn edges, in teal and orange.';
  };
  const use = async () => {
    const own = text.value.trim();
    if (!key && !own) { msg.textContent = 'Choose a style, or describe your own.'; return; }
    const was = b.style;
    b.style = {...key && {key}, ...own && {text: own}};
    try { await S.put('books', b.id, b); } catch (e) { if (was) b.style = was; else delete b.style; msg.textContent = whyNot(e); return; }
    typed.done(); d.shut(); then ? then() : say(`Pictures of “${b.title}” will use this style.`);
  };
  const d = sheet('Rendering style', h('p', {className: 'soft'}, `Every cover, character and scene of this book is painted this way, so they look like they belong together.${makersOf(b).some(x => still(x.list()).length) ? ' Pictures you already made stay as they are.' : ''}`),
    typed.card, h('div', {className: 'party'}, box, about), tiles, free, h('div', {className: 'foot'}, msg, btn('Use this style', use, 'main')));
  show();
}
// Describe a picture, make it, look at it, make another, and use the one you like.
async function studio(x, pick = '', then) {
  const {b} = x, slot = x.idea, idea = {guide: '', text: '', wrote: '', from: '', view: settings.framing || 'chest', auto: true, ...await S.get('kv', slot), fresh: false};
  const starting = (moved = false) => { if (x.cast && idea.auto && (!idea.text.trim() || moved && idea.text === idea.wrote)) { const names = x.start?.() || []; idea.refs = pictured(b).filter(r => names.includes(r.name)).map(r => r.look.id); } };
  starting();
  // Where a scene begins, which you can move.
  const place = h('div'), showPlace = () => { const r = rowOf(x.chapter, x.scene()); place.replaceChildren(listRow(icon('lines'), r ? quoted(r, 90) : 'Choose where it begins', r ? 'Shows from this line on' : 'Its line is no longer in the script', () => pickLine(async r => {
    Object.assign(x.scene(), {line: r.id, text: r.source}); delete x.scene().who;
    await S.put('books', b.id, b);
    // A description AI wrote belongs to the line it was written for.
    if (idea.text && idea.text === idea.wrote) { idea.from = null; keep(); }
    showPlace(); starting(true);
    if (model && idea.auto) idea.refs = (idea.refs || []).slice(0, model.refs?.most || 0);
    keep(); paintPeople(); draw();
  }), 'next', 'card')); };
  if (x.scene) showPlace();
  const d = sheet(x.title), view = h('div', {className: 'canvas'}), strip = h('div', {className: 'covers strip', role: 'group', ariaLabel: x.kind === 'cover' ? 'Covers made for this book' : `Pictures ${x.here}`}), who = h('div', {className: 'group'}), msg = h('p', {className: 'soft', role: 'status'}), note = h('p', {className: 'soft'}), foot = h('div', {className: 'foot'});
  const guide = h('textarea', {rows: 2, maxLength: 1000, value: idea.guide, placeholder: x.hint}), text = h('textarea', {rows: 4, maxLength: 4000, value: idea.text, placeholder: x.empty});
  const titled = h('input', {type: 'checkbox', checked: b.made ? !!b.titled : true, onchange: () => paint()}), title = h('label', {className: 'switch'}, titled, h('span', {className: 'grow'}, 'Title on the cover', h('small', {}, 'Set by the app, always spelled right')));
  let terms = null, most = 900, turn = 0, bad = '';
  const keep = () => S.put('kv', slot, {...idea, fresh: false});
  const look = h('div', {className: 'group styled'}), showStyle = () => look.replaceChildren(styleRow(b, () => styleSheet(b, showStyle)));
  showStyle();
  guide.oninput = () => { idea.guide = guide.value; keep(); };
  text.oninput = () => {
    idea.text = text.value;
    // Words that give everyone a part are sent as they are.
    const refs = refsOf(x, idea);
    if (C.namesAll(idea.text, refs.length)) idea.cast = castKey(refs);
    fresh.hidden = !idea.text.trim(); keep();
  };
  // The last choice is where the next character starts.
  const frames = h('div', {className: 'tools', role: 'group', ariaLabel: 'How much to show', hidden: !x.person}, Object.entries(C.FRAMES).map(([k, [name]]) => h('button', {type: 'button', className: 'chip', ariaPressed: String(idea.view === k), onclick: e => {
    idea.view = settings.framing = k;
    for (const y of frames.children) y.setAttribute('aria-pressed', y === e.currentTarget);
    keep(); S.put('kv', 'settings', settings);
  }}, name)));
  const fresh = btn('New idea', () => make(true), 'wide', 'spark');
  // Who is in the picture. Their own pictures go to the painter, numbered in the order you tap them.
  const people = h('div', {className: 'chips', role: 'group', ariaLabel: 'Characters in the picture'}), about = h('p', {className: 'soft', role: 'status'}), party = h('div', {className: 'party', hidden: true}, h('b', {}, 'Characters in the picture'), people, about);
  let model = null;
  function paintPeople() {
    const can = pictured(b), refs = refsOf(x, idea), all = x.cast ? [...can, ...b.roles.filter(r => !can.includes(r) && r.name !== 'Narrator')] : [], busy = painting.has(x.slot);
    party.hidden = !all.length;
    const at = people.scrollLeft;
    people.replaceChildren(...all.map(r => {
      const n = refs.indexOf(r) + 1, has = can.includes(r);
      return h('button', {type: 'button', className: 'chip', disabled: busy, ariaPressed: has ? String(n > 0) : null, ariaLabel: has ? n ? `${r.name}, Image ${n}` : r.name : `Make a picture of ${r.name} first`, onclick: () => has ? choose(r) : personStudio(r, '', () => { if (pictured(b).includes(r) && !refsOf(x, idea).includes(r)) choose(r); load(); })},
        face(r.name, true), r.name, has ? n > 0 && h('small', {}, `Image ${n}`) : icon('plus'));
    }));
    people.scrollLeft = at;
    const wrong = model && takesOnly(model, refs.length);
    about.className = refs.length && wrong ? 'bad' : 'soft';
    about.textContent = refs.length ? wrong || (model?.refs.maybe ? 'Their pictures go along as references. This service does not say whether it takes them.' : 'Their pictures go along as references, and AI gives each one a part in the description.')
      : model && !model.refs ? `${model.name} paints from words only. To show your characters as you pictured them, choose a model that takes pictures.` : can.length ? 'Tap who should be in it, and they look like their own pictures.' : 'Give a character a picture first, and they can appear here with the same face.';
  }
  function choose(r) {
    const now = refsOf(x, idea).map(y => y.look.id), {id} = r.look;
    Object.assign(idea, {auto: false, refs: now.includes(id) ? now.filter(y => y !== id) : [...now, id]});
    keep(); paintPeople();
  }
  async function load() {
    const now = ++turn;
    terms = model = null; note.textContent = '';
    who.replaceChildren(listRow(icon('wand'), settings.picture.model ? chosenName('picture') : 'Choose a picture model', settings.picture.model ? `${x.paints}, on ${serviceName(settings.picture.base)}` : `It paints the ${x.one} from the description`, async () => { if (await chooseModel('picture')) load(); }));
    paint();
    if (!settings.picture.model) return;
    // Looked up ahead, so a tap starts at once. A tap that comes sooner waits for it.
    terms = pictureTerms();
    try { const {s} = await terms; if (now === turn) { most = Math.min(900, s.chars); model = s; starting(); if (idea.auto) idea.refs = (idea.refs || []).slice(0, s.refs?.most || 0); paintPeople(); } }
    catch (e) { if (now === turn) { terms = null; note.textContent = e.message; } }
  }
  async function paint() {
    const job = painting.get(x.slot), made = still(x.list());
    if (!made.some(y => y.file === pick)) pick = (made.find(y => y.file === x.worn()) || made.at(-1))?.file || '';
    const mine = pick, shots = await Promise.all(made.map(y => madePicture(y.file)));
    if (mine !== pick || job !== painting.get(x.slot)) return;
    const at = made.findIndex(y => y.file === pick);
    paintPeople();
    view.hidden = at < 0 && !job;
    view.classList.toggle('busy', !!job);
    view.replaceChildren(x.person ? h('span', {className: `cover own person ${personOf(x.person().name, b)}`}, at < 0 ? initials(x.person().name) : h('img', {src: shots[at], alt: `Picture ${at + 1} ${x.here}`, className: 'art'})) : x.scene ? h('span', {className: 'cover own scene'}, at < 0 ? icon('image') : h('img', {src: shots[at], alt: `Picture ${at + 1} ${x.here}`, className: 'art'})) : tinted(at < 0 ? cover(b) : cover({...b, picture: shots[at], titled: titled.checked}), b));
    strip.hidden = made.length < 2;
    strip.replaceChildren(...made.map((y, i) => h('button', {type: 'button', ariaLabel: x.kind === 'cover' ? `Made cover ${i + 1}` : `Picture ${i + 1}`, ariaPressed: String(y.file === pick), onclick: () => { pick = y.file; paint(); }}, h('img', {src: shots[i], alt: '', className: 'art'}))));
    save.hidden = at < 0;
    title.hidden = at < 0 || x.kind !== 'cover';
    plain.hidden = !x.person || !x.worn();
    gone.hidden = !x.scene || !!job || !made.length && !x.scene().name && !idea.text.trim() && !idea.guide.trim();
    fresh.hidden = !idea.text.trim();
    guide.readOnly = text.readOnly = !!job;
    const go = btn(at < 0 ? `Make a ${x.one}` : 'Re-roll', () => make(false), at < 0 ? 'main' : 'even', at < 0 ? 'wand' : 'refresh'), worn = pick === x.worn() && (x.kind !== 'cover' || titled.checked === !!b.titled);
    for (const y of [go, fresh, ...frames.children, ...who.children, ...look.children]) y.disabled = !!job;
    if (own) own.hidden = !!job;
    foot.replaceChildren(msg, at < 0 ? go : h('div', {className: 'row pair'}, go, btn(worn ? 'In use' : `Use this ${x.one}`, worn ? () => d.shut() : use, 'even strong', worn ? 'check' : undefined)));
  }
  async function use() {
    try {
      const file = pick;
      // Storage in another tab may be clearing pictures nothing wears.
      await navigator.locks.request('covers', async () => {
        const blob = await S.get('audio', file);
        if (!blob) { have.delete(file); paint(); throw Error(`This ${x.one} was deleted in another tab. Choose another one.`); }
        if (x.person) Object.assign(x.person().look, {file, picture: await facePicture(blob, x.list().find(y => y.file === file)?.view)});
        else if (x.scene) x.scene().file = file;
        else wearCover(b, {...await ownPicture(blob), made: file, ...titled.checked && {titled: true}});
        await S.put('books', b.id, b);
      });
      if (x.kind === 'cover') freshArt(b);
    } catch (e) { msg.textContent = whyNot(e); return; }
    d.shut(); draw();
  }
  const save = btn('Save this picture', () => S.get('audio', pick).then(y => saveFile(y, `${fileName(x.save)}.jpg`)), 'quiet wide', 'save');
  const plain = btn('Show initials instead', async () => { const l = x.person().look; delete l.file; delete l.picture; await S.put('books', b.id, b); d.shut(); draw(); }, 'quiet wide');
  const gone = btn('Remove this scene', async () => { if (await dropScene(x)) { d.done = null; d.shut(); draw(); then?.(); } }, 'quiet wide bad', 'bin');
  // A picture of your own joins the made ones, and is used at once.
  const own = x.kind !== 'cover' && filePick('Use my own picture', 'image/*', async f => {
    try {
      const file = x.file + crypto.randomUUID(), blob = await keptPicture(f);
      await catchUp(b);
      x.put([...x.list(), {file, text: ''}]);
      try { await S.putAll([['audio', file, blob], ['books', b.id, b]]); } catch (e) { x.put(x.list().filter(y => y.file !== file)); throw e; }
      have.add(file); K.finished(); pick = file;
      await use();
    } catch (e) { msg.textContent = whyNot(e); }
  }, 'button wide', 'file');
  async function make(anew, resume) {
    bad = ''; msg.textContent = '';
    if (!resume) {
      if (!settings.picture.model) { if (await chooseModel('picture')) load(); return; }
      // Every picture of a book shares one style, so it is chosen before the first one.
      if (!C.styleChosen(b)) return styleSheet(b, () => { showStyle(); make(anew); });
      if ((anew || needsWords(x, idea, refsOf(x, idea))) && !await ready('writer')) { msg.textContent = `Choose a writer model, or describe ${x.it} yourself${refsOf(x, idea).length ? ' and say who is who, as in “the woman from Image 1”' : ''}.`; return; }
    }
    if (painting.has(x.slot)) return;
    idea.fresh = anew;
    if (!resume) { note.textContent = ''; terms ||= pictureTerms(); }
    follow(paintPicture(x, idea, terms));
  }
  async function follow(job) {
    job.seen = d;
    const tell = () => { msg.textContent = `${job.note || 'Getting ready'}. ${Math.round((Date.now() - job.began) / 1000)} s so far, usually under a minute.`; }, tick = setInterval(tell, 1000);
    job.wrote = () => { Object.assign(idea, job.idea); text.value = idea.text; paintPeople(); };
    tell(); paint();
    d.scrollTop = 0;
    try { pick = await job.done; } catch (e) { bad = whyNot(e); }
    clearInterval(tick);
    idea.fresh = false;
    // Another sheet for the same book has taken over.
    if (job.seen !== d) return;
    if (!d.open) return bad ? say(`The ${x.one} ${x.person ? 'of' : 'for'} ${x.name} was not made. ${bad}`, true) : say(`A ${x.one} ${x.person ? 'of' : 'for'} ${x.name} is ready.`, false, ['See', () => studio(x, pick, then)]);
    msg.textContent = bad;
    paint();
  }
  if (then) d.done = then;
  let styled = '';
  const wand = (label, box, name, request, max, then) => magic(label, box, name, request, {read: got => { const t = plainText(max)(got); then?.(t); return t; }});
  d.fill(x.title, x.scene && place, view, strip, title, look, frames, party,
    wand('Guidance for the AI (optional)', guide, 'Improve this guidance', was => C.guidePrompt(b, {source: x.about()}, x.kind, was, x.person?.().name), 1000),
    wand('Description', text, 'Improve this description', was => { styled = C.styleOf(b); return C.guided(x.prompt(was, was ? [] : x.list().map(y => y.text).filter(Boolean), Math.min(1500, most + 70 * refsOf(x, idea).length), refsOf(x, idea)), idea.guide.trim()); }, 1500, got => { idea.polished = {text: got, styled}; }), fresh, who, note, own, save, plain, gone, foot);
  const now = painting.get(x.slot);
  if (now) { paint(); follow(now); } else if (openOrder(await S.get('jobs', x.slot))) make(false, true);
  await load();
}
// Everything ever made for one book, character or scene.
async function dropMade(x) {
  for (const y of x.list()) if (have.delete(y.file)) await S.del('audio', y.file);
  await S.del('kv', x.idea); await S.del('jobs', x.slot);
}

// ---------- pictures of scenes ----------
// A chapter keeps them as `views`: {id, line, text, name, who, made, file}. `file` is the one in use, and a moment AI suggested has none yet.
// The line it begins with is known by its number and its words, as numbers can move. If that line was deleted, the next one takes its place.
function rowOf(c, v) {
  const on = r => !r.break && !r.cut, same = r => !v.text || r.source === v.text, i = c.rows.findIndex(r => r.id === v.line && same(r));
  // The same words elsewhere count only if they are there once, as nothing tells two of them apart.
  if (i < 0) { const all = v.text ? c.rows.filter(r => on(r) && same(r)) : []; return all.length === 1 ? all[0] : null; }
  return c.rows.slice(i).find(on) || c.rows.slice(0, i).findLast(on) || null;
}
const quoted = (r, n = 60) => { const t = C.unquote(r.source); return `“${t.length > n ? t.slice(0, n).trimEnd() + '…' : t}”`; };
const sceneName = (c, v) => v.name || (rowOf(c, v) ? C.unquote(rowOf(c, v).source).slice(0, 40).trimEnd() : 'Scene');
// Where each picture stands in the script, and which one belongs to every line: from its own line to the next picture or the end of the scene.
function viewsAlong(c) {
  const at = new Map(), during = new Map();
  for (const v of c.views || []) if (v.file && have.has(v.file)) { const r = rowOf(c, v); if (r) at.set(r.id, [...at.get(r.id) || [], v]); }
  let now = null;
  if (at.size) for (const r of c.rows) { if (r.cut) continue; if (r.break) { now = null; continue; } now = at.get(r.id)?.at(-1) || now; if (now) during.set(r.id, now); }
  return {at, during};
}
// A made picture as it loads from storage.
function shot(file, alt = '') {
  const img = h('img', {alt, className: 'art', src: shown.get(file) || ''});
  if (!shown.has(file)) { img.hidden = true; madePicture(file).then(src => { if (src) { img.src = src; img.hidden = false; } }); }
  return img;
}
const openScene = (v, then, pick) => studio(sceneOfBook(book, chapter, v), pick, then);
// Starts a picture at a line. If nothing comes of it, no empty scene stays behind.
async function paintLine(r, then) {
  const b = book, c = chapter, desk = fn => navigator.locks.request('looks ' + b.id, fn);
  let fresh = false;
  // One tab at a time looks for the scene and starts it, so two of them never paint the same moment twice.
  const v = await desk(async () => {
    await catchUp(b);
    if (!b.chapters.includes(c) || !c.rows.includes(r) || r.cut) return null;
    const old = c.views?.find(v => rowOf(c, v) === r);
    if (old) return old;
    fresh = true;
    const v = {id: crypto.randomUUID(), line: r.id, text: r.source};
    c.views = [...c.views || [], v];
    await S.put('books', b.id, b);
    return v;
  });
  if (!v) { draw(); return say('This line is no longer in the script.', true); }
  const x = sceneOfBook(b, c, v);
  return studio(x, '', async () => {
    // Nothing goes while another tab is painting it.
    if (fresh) await desk(() => allLocks([x.slot], async () => {
      await S.pull('books', b.id, b);
      const idea = await S.get('kv', x.idea);
      if (!x.there() || x.list().length || painting.has(x.slot) || idea?.text.trim() || idea?.guide.trim() || await S.get('jobs', x.slot)) return;
      await S.del('kv', x.idea); c.views = (c.views || []).filter(y => y.id !== v.id); if (!c.views.length) delete c.views; await S.put('books', b.id, b);
    }));
    then?.();
  });
}
async function dropScene(x) {
  const c = x.chapter, n = x.list().length;
  if (n && !await ask('Remove this scene?', 'Remove', `${n > 1 ? `Its ${count(n, 'picture')} are` : 'Its picture is'} deleted too. Getting ${n > 1 ? 'them' : 'it'} back would mean paying for new ones.`)) return false;
  const done = await allLocks([x.slot], async () => {
    await dropMade(x);
    c.views = (c.views || []).filter(v => v.id !== x.scene().id);
    if (!c.views.length) delete c.views;
    await S.put('books', x.b.id, x.b);
    return true;
  });
  if (!done) say('A picture of this scene is being made. Remove it once that is done.');
  return done;
}
function pickLine(then) {
  const d = sheet('Where does it begin?');
  d.fill('Where does it begin?', h('p', {className: 'soft'}, 'The picture shows from this line on.'), searchList(lines(), r => `${r.role || ''} ${r.source}`, r => listRow(null, C.plainWords(r), r.role || '', () => { d.shut(); then(r); }), 'Search the script'));
}
const briefScenes = () => brief('scenes', 'Find scenes to paint', 'AI reads the chapter and suggests moments worth a picture. You paint the ones you like.', findScenes);
async function findScenes() {
  let found = 0;
  const job = await work('Finding scenes', async job => {
    const {book: b, chapter: c, guide} = job;
    stage(job, 'Finding scenes', `Reading ${c.name}`);
    const rows = C.speeches(c.rows), had = c.views || [];
    if (!rows.length) return 'There are no lines to paint. Add text or bring deleted lines back.';
    const got = C.readMoments(await askWriter(C.guided(C.momentsPrompt(b, rows, had), guide), job), b, rows, had);
    if (!got.length) return had.length ? 'AI found no other moments to paint.' : 'AI found no moment to paint. Choose one yourself.';
    found = got.length;
    c.views = [...c.views || [], ...got.map(x => ({id: crypto.randomUUID(), ...x, text: rows.find(r => r.id === x.line).source}))];
    await S.put('books', b.id, b);
    return watching(job) ? '' : {text: `${count(found, 'scene')} to paint.`, act: ['See', async () => { await visit(job, 'script'); scenesSheet(); }]};
  }, {resume: {kind: 'scenes'}});
  if (job && found && watching(job) && !document.querySelector('dialog')) scenesSheet();
}
function scenesSheet() {
  const c = chapter, empty = !lines().length, at = v => { const r = rowOf(c, v); return r ? c.rows.indexOf(r) : Infinity; }, list = [...c.views || []].sort((a, b) => at(a) - at(b)), d = sheet('Scene pictures');
  const find = btn(list.length ? 'Find more with AI' : 'Find scenes with AI', () => { d.shut(); briefScenes(); }, list.length ? 'wide' : 'wide strong', 'spark');
  d.fill('Scene pictures', h('p', {className: 'soft'}, empty ? 'This chapter has no lines right now. Add text or bring deleted lines back to paint more.' : list.length ? 'They show while you listen and read along, each from its own line on.' : 'Paint moments of this chapter. They show while you listen and read along, and your characters can look like their own pictures.'),
    list.length > 0 && h('div', {className: 'group'}, list.map(v => {
      const made = still(v.made), file = have.has(v.file) ? v.file : made.at(-1)?.file, r = rowOf(c, v);
      return listRow(h('span', {className: 'thumb'}, file ? shot(file) : icon('image')), sceneName(c, v), [painting.has(`scene ${book.id} ${v.id}`) ? 'Being painted' : have.has(v.file) ? '' : made.length ? 'Not in use yet' : 'Not painted yet', r && v.name && quoted(r)].filter(Boolean).join(' · '), () => { d.shut(); openScene(v, scenesSheet); });
    })), !empty && find, !empty && btn('Choose a moment yourself', () => { d.shut(); pickLine(r => paintLine(r, scenesSheet)); }, 'wide', 'plus'));
}
function titleSheet() {
  const b = book, title = h('input', {value: b.title, autocomplete: 'off'}), author = h('input', {value: b.author || '', autocomplete: 'off', placeholder: 'Shown in audiobook players'});
  const d = sheet('Title and author', field('Title', title), field('Author', author), btn('Save', async () => { b.title = title.value.trim() || b.title; b.author = author.value.trim(); await S.put('books', b.id, b); freshArt(b); d.shut(); draw(); mini(); }, 'main'));
}
const faces = () => h('div', {className: 'faces'}, book.roles.slice(0, 7).map(r => face(r.name, true)));
const bookMenu = () => menu(book.title, [
  ['Title and author', '', titleSheet],
  ['Change the cover', 'Make one with AI, with your characters in it if you like, use your own picture or pick a ready-made one', coverSheet],
  ['Rendering style', C.styleName(book) || 'One look for covers, characters and scenes', () => styleSheet(book)],
  book.chapters.length > 1 && ['Arrange chapters', 'Change their order', arrange],
  ['Save the whole book', 'One file with the cover and chapters', exportBook],
  ['What it cost', book.spent ? usd(spentOf(book.spent)) + ' so far' : 'Recordings and AI writing', costSheet],
  ['Pronunciation', 'How names, initials and odd words are said', editWords],
  ['Settings', 'AI services, API keys and backups', openSettings],
  ['Delete book', '', async () => {
    if (await busy(jobIn(book))) return;
    // A picture being paid for would lose its receipt, here or in another tab.
    const b = book, painted = () => say('A picture for this book is being made. Delete the book once that is done.');
    if ((await navigator.locks.query()).held.some(x => x.name === 'cover ' + b.id || ['person', 'scene'].some(k => x.name.startsWith(`${k} ${b.id} `)))) return painted();
    if (!await ask(`Delete “${book.title}”?`, 'Delete book', 'Its chapters, script and recordings will be gone for good.' + (K.state.mode ? ' Finished MP3s you already saved stay on your phone.' : ''), null, 'main')) return;
    const all = makersOf(b);
    const gone = await allLocks(all.map(x => x.slot), async () => {
      if (playing?.book === b) unload();
      for (const c of b.chapters) await dropAudio(b, c);
      for (const x of all) await dropMade(x);
      await S.del('books', b.id);
      return true;
    });
    if (!gone) return painted();
    books = books.filter(x => x !== b);
    await nav({view: 'library'}, true);
  }, 'bad']]);
// Runs with every one of these locks held, or answers false when one is taken.
const allLocks = ([name, ...rest], fn) => name ? navigator.locks.request(name, {ifAvailable: true}, got => got ? allLocks(rest, fn) : false) : fn();
// Every recording a script can still use: the take in use, and earlier ones kept for comparing.
const takeKeys = (b, r) => r.role ? [P.takeKey(settings.voice, b, r), ...(r.takes || []).map(t => t.key)] : [];
async function dropAudio(b, c) {
  const others = new Set(books.flatMap(x => x.chapters.filter(y => y !== c).flatMap(y => y.rows.flatMap(r => takeKeys(x, r)))));
  const sounds = new Set(books.flatMap(x => soundKeys({chapters: x.chapters.filter(y => y !== c)})));
  for (const k of [...c.rows.flatMap(r => takeKeys(b, r)).filter(k => !others.has(k)), ...soundKeys({chapters: [c]}).filter(k => !sounds.has(k) && !shelf.some(x => x.file === k))]) if (have.delete(k)) await S.del('audio', k);
  for (const x of scenesIn(b, c)) await dropMade(x);
  if (playing?.chapter === c) unload();
  await S.del('audio', 'mix ' + c.id);
}

// ---------- keeping copies outside the browser ----------
// Everything that matters for a copy. Opening a book is not a change, and neither is a service updating its voices or prices.
const booksMark = () => hashOf([JSON.stringify(books.filter(b => !b.sample).map(b => ({...b, opened: 0}))), JSON.stringify(shelf), JSON.stringify(settings.stars || []), ...settings.mine?.length ? [JSON.stringify(settings.mine)] : [],
  // Only once there is one, so an update alone does not count as a change.
  ...settings.picture.model ? [settings.picture.base + ' ' + settings.picture.model] : [], ...['writer', 'voice', 'sound'].map(k => [settings[k].type, settings[k].base, settings[k].model].join(' '))]);
const booksText = () => JSON.stringify({app: 'audiobook-studio', books: books.filter(b => !b.sample), stars: settings.stars || [], mine: settings.mine || [], sounds: shelf, voice: {...settings.voice, seen: 0}, writer: settings.writer, sound: settings.sound, picture: settings.picture});
// A model from a backup is used only if it is one this app could have saved.
const fits = (cfg, all) => typeof cfg?.model === 'string' && typeof cfg.base === 'string' && cfg.base.startsWith('https://') && Object.hasOwn(all, cfg.type) && (cfg.type === 'custom' || all[cfg.type][1] === cfg.base);
const keeper = {
  sounds: () => everySound().map(({file, name}) => ({file, name})),
  books: () => ({text: booksText(), mark: booksMark(), count: books.filter(b => !b.sample).length + shelf.length}),
  download: saveFile,
  chapters: () => new Set(books.flatMap(b => b.chapters.map(c => c.id))),
  // Finished chapters as they should appear in the folder, numbered in book order.
  async finished() {
    const out = [];
    for (const b of books.filter(b => !b.sample)) for (const [i, c] of b.chapters.entries()) {
      const mix = await wholeMix(b, c);
      if (!mix) continue;
      out.push({id: c.id, book: b.title, name: `${String(i + 1).padStart(2, '0')} ${c.name}`, make: () => chapterMp3(b, c, mix),
        sig: hashOf([mix.sig, b.title, b.author || '', c.name, String(i), String(b.chapters.length), String(b.cover), b.picture || '', ...b.titled ? ['titled'] : []])});
    }
    return out;
  },
};
const keepLine = () => {
  const k = K.state, where = k.mode === 'folder' ? `“${k.handle.name}”` : 'Downloads';
  return !k.mode ? 'Books, recordings and finished chapters, without you doing anything' : k.paused ? k.asked ? `Paused. Your phone needs your OK to use ${where}.` : 'Carries on with your next tap' : k.gone ? `The folder ${where} is gone. Choose it again.`
    : k.error ? `Could not save: ${k.error}` : k.busy ? `Saving to ${where}` : k.at && k.mode === 'downloads' && k.mark !== booksMark() ? 'Your latest changes are not in Downloads yet. They go there after the next job, or tap to save now.' : k.at ? k.mode === 'downloads' ? `Everything was sent to Downloads ${ago(k.at)}.` : `Everything is in ${where}. Saved ${ago(k.at)}.` : `Saves to ${where} after each job`;
};
// A card only when something needs you: nothing is saved yet, or saving has stopped.
function keepCard() {
  const k = K.state, paid = books.some(b => !b.sample && (b.spent?.takes || b.spent?.sounds)) || shelf.some(x => x.text) || [...have].some(x => !/^(mix|sound) /.test(x));
  const card = (title, text, ...buttons) => h('div', {className: 'card keep'}, h('div', {className: 'row'}, icon('folder'), h('div', {className: 'grow'}, h('b', {}, title), h('small', {}, text))), h('div', {className: 'row'}, buttons.filter(Boolean)));
  if (k.mode && k.paused) return k.asked ? card('Automatic saving is paused', `Allow the app to use “${k.handle.name}” again, or save to Downloads, which needs no folder permission.`, btn('Use Downloads', useDownloads, 'even quiet'), btn('Turn back on', () => K.resume().catch(e => say(e.message, true)), 'even strong')) : null;
  if (k.mode && (k.gone || k.error)) return card('Automatic saving stopped', keepLine(), !k.gone && k.mode === 'folder' && btn('Change folder', chooseFolder, 'even quiet'), btn(k.gone ? 'Choose a folder' : 'Try again', k.gone ? chooseFolder : () => K.save(), 'even strong'));
  if (k.mode || !paid || Date.now() - k.later < 14 * 864e5) return null;
  return card('Keep your recordings safe', 'They are only in this browser. Clearing its data would delete them.', btn('Not now', async () => { await K.later(); draw(); }, 'even quiet'), btn(K.canFolder() ? 'Choose a folder' : 'Save automatically', K.canFolder() ? chooseFolder : useDownloads, 'even strong'));
}
const chooseFolder = () => held(choosing);
async function choosing() {
  let got;
  try { got = await K.choose(); } catch (e) { if (e.name !== 'AbortError') say('That folder cannot be used. Try another, or make a new one.', true); return; }
  let {handle, old} = got, lost = 0;
  if (old) {
    const list = await old.read('books.json').then(f => f.text()).then(JSON.parse).catch(() => null), missing = (list?.books || []).filter(b => !books.some(x => x.id === b.id));
    if (missing.length && await ask('This folder has a backup', `Bring back ${count(missing.length, 'book')}`, missing.slice(0, 5).map(b => b.title).join(', ') + '. You can also start fresh here. The old backup is kept either way.')) { const got = await bringBack(old, true); if (!got) return; lost = got.missing; old = null; }
    else if (!missing.length) old = null;
  }
  say(`Saving to “${handle.name}”`);
  await K.use(handle, old);
  draw();
  if (!K.state.paused && !K.state.error && !K.state.gone) say(`Done. New work is saved to “${handle.name}” from now on.${lacking(lost)}`, lost > 0);
  else say(keepLine(), true);
}
async function useDownloads() { await K.downloads(); draw(); say('From now on, new work goes to Downloads after each job. If your browser asks, allow it to save several files.'); K.save(); }
function keepMenu() {
  const k = K.state;
  if (!k.mode) return K.canFolder() ? chooseFolder() : useDownloads();
  if (k.gone) return chooseFolder();
  if (k.paused) return K.resume().catch(e => say(e.message, true));
  menu('Automatic saving', [['Save now', keepLine(), async () => { say('Saving'); await K.save(); say(keepLine(), !!(K.state.error || K.state.gone)); }], K.canFolder() && [k.mode === 'folder' ? 'Change the folder' : 'Use a folder instead', 'Files already saved stay where they are', chooseFolder], k.mode === 'downloads' && k.was && ['Download the last files again', 'If one of them did not arrive', async () => { await K.again(); say(keepLine(), !!K.state.error); }],
    k.mode === 'downloads' && ['Download everything again', 'One file with all books and recordings', backup], k.mode === 'folder' && ['Save to Downloads instead', 'Needs no folder permission. Recordings arrive as zip files after each job.', useDownloads], ['Turn off', 'Files already saved stay on your phone', async () => { await K.off(); draw(); }]]);
}
async function backup() {
  await work('Making a backup', async job => {
    const {blob} = await K.pack(new Set(), (n, all) => { if (!(n % 5) || n === all) stage(job, 'Making a backup', 'Books, scripts and recordings', n, all, 'file'); });
    if (job.stopped) return 'Stopped.';
    const send = () => saveFile(blob, 'Audiobook backup.zip');
    send();
    return {text: 'Backup sent to Downloads.', act: ['Download again', send]};
  }, {book: null, chapter: null});
}
const pickFiles = use => { const x = filePick('', '.zip,.json,application/zip,application/json', use, 'button', null, true); picker = true; x.querySelector('input').click(); };
function restoreMenu() {
  const files = () => pickFiles(async f => restore(() => K.openFiles(f)));
  if (!K.canFolder()) return files();
  menu('Restore a backup', [['From a folder', 'The one you chose for automatic saving', () => restore(K.openFolder)], ['From a backup file', 'If it came in parts, choose all of them', files]]);
}
const restore = open => held(() => restoring(open));
async function restoring(open) {
  if (await busy(anyJob())) return;
  try {
    const from = await open();
    if (!from) return say('There is no backup in that folder.', true);
    const got = await bringBack(from);
    if (!got) return;
    if (books.some(b => !b.spent)) await oldCosts();
    if (route.view !== 'library') await nav({view: 'library'}, true); else draw();
    say(`Backup restored${got.takes ? `, with ${count(got.takes, 'recording')}` : ''}.` + lacking(got.missing));
  } catch (e) { if (e.name !== 'AbortError') say(whyNot(e), true); }
}
const lacking = n => n ? ` ${count(n, 'recording')} ${n > 1 ? 'are' : 'is'} still missing. Restore again with the other files to add ${n > 1 ? 'them' : 'it'}.` : '';
async function bringBack(from, onlyMissing) {
  let x;
  try { x = JSON.parse(await (await from.read('books.json')).text()); } catch { x = {}; }
  if (x.app !== 'audiobook-studio' || !Array.isArray(x.books)) { say('That is not a backup from this app.', true); return null; }
  // Nothing is replaced before you know what the backup lacks.
  for (;;) {
    const {all, missing} = await K.survey(from, have, (n, of) => say(`Checking recordings, ${n} of ${of}`));
    say('');
    if (!missing) break;
    let more = null;
    const d = [h('p', {className: 'soft'}, `${missing === all ? 'None' : `${all - missing}`} of the ${count(all, 'recording')} in this backup ${all - missing === 1 ? 'is' : 'are'} in what you chose. If it came in parts, choose the others too. Recordings that stay away would have to be paid for again.`), h('div', {}, filePick('Choose more files', '.zip,application/zip', f => { more = [...f]; d[1].closest('dialog').shut(); }, 'button main wide', null, true))];
    const go = await ask('Some recordings are missing', 'Restore without them', '', d, 'wide');
    if (more) { const next = await K.openFiles([...from.files || [], ...more]); from = from.files ? next : K.both(from, next); } else if (go) break; else return null;
  }
  const first = !books.some(b => !b.sample), voiced = fits(x.voice, P.VOICES);
  // On an empty phone the models come back too. Recordings belong to the voice model they were made with.
  if (!jobs.size) {
    if (voiced && (first || !settings.voice.model)) settings.voice = x.voice;
    if (fits(x.writer, P.WRITERS) && (first || !settings.writer.model)) settings.writer = x.writer;
    if (first || !settings.sound.model) { if (fits(x.sound, P.SOUNDS)) settings.sound = x.sound; else if (x.maker) settings.sound = P.soundBefore(x.maker, P.SOUNDS[settings.voice.type] ? settings.voice.type : 'spicy'); }
    if (fits(x.picture, P.PICTURES) && (first || !settings.picture.model)) settings.picture = x.picture;
    rates = {};
    await S.put('kv', 'settings', settings);
  }
  // Saved voices come before the books, as they decide which characters keep their voice under the model in use here.
  if (Array.isArray(x.mine)) {
    const had = new Set((settings.mine || []).map(y => y.key)), text = y => typeof y === 'string' ? y : '';
    settings.mine = [...settings.mine || [], ...x.mine.filter(y => y && [y.key, y.voice, y.home, y.name].every(z => typeof z === 'string' && z) && !had.has(y.key) && had.add(y.key))
      .map(y => ({key: y.key, voice: y.voice, home: y.home, made: text(y.made), name: y.name, sex: text(y.sex), ...y.age && {age: text(y.age)}, ...y.accent && {accent: text(y.accent)}, note: text(y.note)}))];
    await S.put('kv', 'settings', settings);
  }
  for (const b of x.books) {
    const mine = books.find(y => y.id === b.id);
    // An identical book needs no question.
    if (mine && (onlyMissing || JSON.stringify(mine) === JSON.stringify(b) || !await ask(`Replace “${b.title}”?`, 'Use the backup copy'))) continue;
    await S.put('books', b.id, b, true);
    // With another model in use here, the cast waits under the one it was made for.
    if (voiced) await swapVoices(x.voice, settings.voice, [b]);
  }
  if (Array.isArray(x.stars)) {
    settings.stars = [...new Set([...settings.stars || [], ...x.stars.filter(k => typeof k === 'string')])];
    await S.put('kv', 'settings', settings);
  }
  if (Array.isArray(x.sounds)) {
    shelf.push(...x.sounds.filter(y => typeof y?.file === 'string' && y.file.startsWith('sound ') && typeof y.name === 'string' && !shelf.some(z => z.file === y.file)).map(({file, name, effect, text}) => ({file, name, effect: !!effect, text: typeof text === 'string' ? text : undefined})));
    await S.put('kv', 'sounds', shelf);
  }
  books = await S.all('books');
  const got = await K.recordings(from, have, (n, all) => say(`Bringing back recordings, ${n} of ${all}`));
  await adoptTakes(settings.voice, true);
  return got;
}

// ---------- adding a chapter ----------
const newBook = (title, more) => ({id: crypto.randomUUID(), title: title || 'My book', cover: books.length % SCENE_COUNT, roles: [{name: 'Narrator', notes: '', voice_id: null}], pronunciation: {}, chapters: [], opened: Date.now(), ...more});
const newChapter = (name, source) => ({id: crypto.randomUUID(), name: name || 'Chapter', source, rows: C.split(source)});
const SILENT = 'There is nothing to read aloud in this text yet.', speaks = text => C.speeches(C.split(text)).length > 0;
// Adds chapters, and takes the text out of the draft in the same save. If that fails, both stay as they were.
// `slot` is the draft they came from. Chapters from a file leave what you typed alone, and it moves along with a new book.
async function addChapters(b, chapters, slot, from) {
  const had = b.chapters, left = {...draft}, fresh = !books.includes(b);
  if (from) { delete left[slot]; } else if (fresh && left['']?.text.trim()) { left[b.id] = {...left[''], name: ''}; delete left['']; }
  b.chapters = [...had, ...chapters];
  try { await S.putAll([['books', b.id, b], ['kv', 'draft', left]]); } catch (e) { b.chapters = had; throw e; }
  draft = left;
  if (fresh) books.push(b);
  book = b;
  navigator.storage?.persist?.();
}
// Lets you choose what to bring in from a file or a long paste. Resolves once chapters were added.
function pickChapters(found, text, slot, typed) {
  found.chapters = found.chapters.filter(c => speaks(c.text));
  if (!found.chapters.length) { say(SILENT, true); return Promise.resolve(false); }
  return new Promise(ok => {
    let added = false;
    const d = sheet(found.title || 'Choose chapters'), on = new Set(found.chapters.filter(c => !c.extra)), go = btn('', add, 'main'), sum = h('p', {className: 'soft', role: 'status'}), msg = h('p', {className: 'bad', role: 'alert'});
    if (!on.size) found.chapters.forEach(c => on.add(c));
    const boxes = found.chapters.map(c => { const box = h('input', {type: 'checkbox', checked: on.has(c), onchange: () => { if (box.checked) on.add(c); else on.delete(c); paint(); }}); return h('label', {className: 'item switch'}, box, h('span', {className: 'grow'}, c.name, h('small', {}, `${count(c.words, 'word')} · ${c.text.replace(/\s+/g, ' ').slice(0, 60)}`))); });
    const paint = () => { const words = [...on].reduce((n, c) => n + c.words, 0), mins = Math.round(words / 150); go.disabled = !on.size; go.textContent = `Add ${count(on.size, 'chapter')}`; sum.textContent = `${count(words, 'word')}, ${mins < 90 ? `about ${Math.max(1, mins)} min` : `about ${Math.round(mins / 60)} hours`} of audio`; };
    async function add() {
      go.disabled = true;
      msg.textContent = '';
      const picked = found.chapters.filter(c => on.has(c)), b = book || newBook(found.title, {author: found.author || ''});
      if (!book && found.picture) Object.assign(b, await ownPicture(found.picture).catch(() => ({})));
      try { await addChapters(b, picked.map(c => newChapter(c.name, c.text)), slot, typed); }
      catch (e) {
        if (e.gone) throw e;
        msg.textContent = `Nothing was added. ${whyNot(e)}`; go.textContent = 'Try again'; go.disabled = false; return;
      }
      const waiting = !typed && draft[b.id]?.text.trim();
      added = true;
      d.shut();
      await nav({view: 'book', book: book.id}, true);
      say(`${count(on.size, 'chapter')} added. Open one to prepare it.${waiting ? ' The text you typed is still there under Add a chapter.' : ''}`);
    }
    const all = btn('All or none', () => { const none = on.size < found.chapters.length; for (const [i, l] of boxes.entries()) { l.querySelector('input').checked = none; if (none) on.add(found.chapters[i]); else on.delete(found.chapters[i]); } paint(); }, 'chip');
    d.fill(found.title || 'Choose chapters', found.author && h('p', {className: 'soft'}, found.author), h('p', {className: 'soft'}, text), h('div', {className: 'between'}, sum, all), h('div', {className: 'group'}, boxes), h('div', {className: 'foot'}, msg, go));
    d.done = () => ok(added);
    paint();
  });
}
// A menu that answers with what was picked, or null.
const choice = (title, items) => new Promise(ok => {
  let got = null;
  const d = sheet(title);
  d.fill(title, h('div', {className: 'group'}, items.map(([name, small, x]) => listRow(null, name, small, () => { got = x; d.shut(); }, null))), btn('Cancel', () => d.shut(), 'quiet wide'));
  d.done = () => ok(got);
});
// Text you have not added yet: one for a new book, and one for each book you are adding to.
let draft = {};
function newView() {
  const slot = book?.id || '', mine = draft[slot] || {};
  const title = h('input', {placeholder: 'My book', autocomplete: 'off', value: mine.title || ''});
  const name = h('input', {value: mine.name || 'Chapter ' + ((book?.chapters.length || 0) + 1), autocomplete: 'off'});
  const area = h('textarea', {className: 'words', rows: 9, placeholder: 'Paste or write your chapter here', value: mine.text || ''});
  const size = h('p', {className: 'soft'}), warn = h('p', {className: 'bad', role: 'alert'});
  // Kept as you type, so switching apps to copy more text loses nothing.
  const changed = () => {
    size.textContent = area.value.trim() ? `${count(wordsIn(area.value), 'word')} · ${length(area.value)} of audio` : '';
    draft[slot] = {title: title.value, name: name.value, text: area.value};
    S.put('kv', 'draft', draft).then(() => { warn.textContent = ''; }, e => { warn.textContent = `This text is not kept if you leave. ${whyNot(e)}`; });
  };
  async function open(f) {
    say(`Reading ${f.name}`);
    try {
      const got = await readBook(f);
      say('');
      if (got.chapters.length > 1) return pickChapters({...got, title: book ? '' : got.title}, 'Untick anything you do not want read aloud.', slot, false);
      const text = got.chapters[0].text, how = area.value.trim() && area.value.trim() !== text.trim() ? await choice('You already have text here', [['Add it after my text', 'Both stay, one after the other', 'after'], ['Replace my text', `With “${f.name}”`, 'instead']]) : 'instead';
      if (!how) return;
      area.value = how === 'after' ? `${area.value.trimEnd()}\n\n${text}` : text;
      if (!book && !title.value) title.value = got.title;
      changed();
    } catch (e) { say(e.message, true); }
  }
  for (const e of [title, name, area]) e.oninput = changed;
  if (area.value) changed();
  return {title: book?.title || 'New book', action: ['Continue', async () => {
    const source = area.value;
    if (!source.trim()) { area.focus(); return say('Paste some text first.', true); }
    if (!speaks(source)) { area.focus(); return say(SILENT, true); }
    const parts = splitText(source);
    if (parts.length > 1 && await ask(`This looks like ${count(parts.length, 'chapter')}`, 'Split it into chapters', 'You choose which ones to add. Or cancel to keep it as one.')) {
      return pickChapters({title: book ? '' : title.value.trim() || 'My book', chapters: parts}, 'Untick anything you do not want read aloud.', slot, true);
    }
    const c = newChapter(name.value.trim(), source);
    try { await addChapters(book || newBook(title.value.trim()), [c], slot, true); }
    catch (e) {
      if (e.gone) throw e;
      return say(`Not added. ${whyNot(e)} Your text is still here.`, true, ['Save a copy', () => saveFile(new Blob([source], {type: 'text/plain'}), fileName(c.name) + '.txt')]);
    }
    say('');
    await openChapter(c, true);
  }], body: [h('div', {className: 'head'}, h('h1', {}, book ? 'Add a chapter' : 'Start with your text'), h('p', {className: 'soft'}, 'Paste a chapter, or open a whole book: EPUB, Word or text.')),
    h('div', {className: 'stack'}, h('div', {className: 'row'}, h('span', {className: 'grow'}, pasteInto(area)), filePick('Open a file', TYPES, open, 'button', 'file')),
      field('Text', area), size, warn),
    !book && field('Book title', title), field('Chapter', name)]};
}

// ---------- what a book has cost ----------
// Kept per book and per chapter. `loose` counts requests a service gives no price for.
function countCost(x, {voice, writer, sound, picture, takes = 0, words = 0, plan = false}, by = 1) {
  const s = x.spent ||= {voice: 0, writer: 0, takes: 0, words: 0, loose: 0, plan: 0};
  s.voice += by * (voice || 0); s.writer += by * (writer || 0); s.takes += by * takes; s.words += by * words; s.plan += plan ? by : 0;
  if (sound !== undefined) { s.sound = (s.sound || 0) + by * (sound || 0); s.sounds = (s.sounds || 0) + by; }
  if (picture !== undefined) { s.picture = (s.picture || 0) + by * (picture || 0); s.pictures = (s.pictures || 0) + by; }
  if (voice === null || writer === null || sound === null || picture === null) s.loose += by;
}
function addCost(b, c, cost) {
  for (const x of b ? [b, c].filter(Boolean) : [loose]) countCost(x, cost);
  return b ? S.put('books', b.id, b) : S.put('kv', 'spent', loose);
}
// What a SpicyAPI receipt says. Without one the request counts as having no price, never as the most it could have been.
const paidFor = job => job.cost == null || !Number.isFinite(Number(job.cost)) ? null : Number(job.cost);
// Sounds made without a book, and the wand's help with them.
const loose = {};
// The price of the writer in use, from the kept model list. It is fetched once if it was never opened.
const listSlot = (kind, base) => `models ${kind}2 ${base}`;
let rates = {};
async function rateOf(w) {
  const id = w.base + ' ' + w.model;
  if (!(id in rates)) {
    let saved = await S.get('kv', listSlot('writer', w.base));
    if (!saved && w.type !== 'custom') { saved = {at: Date.now(), list: await P.writerModels(w, keyFor(w.base))}; await S.put('kv', listSlot('writer', w.base), saved); }
    rates[id] = saved?.list.find(m => m.id === w.model) || null;
  }
  return rates[id];
}
// Books from before costs were counted: SpicyAPI's receipts are still on the phone.
async function oldCosts() {
  const jobs = new Set(await S.keysOf('jobs'));
  if (!jobs.size) return;
  for (const b of books.filter(b => !b.spent)) for (const c of b.chapters) for (const r of C.speeches(c.rows)) {
    if (!r.role) continue;
    const k = P.takeKey(settings.voice, b, r), paid = jobs.has(k) && have.has(k) && Number((await S.get('jobs', k))?.cost);
    if (paid) await addCost(b, c, {voice: paid, takes: 1});
  }
}
const spentOf = s => (s?.voice || 0) + (s?.writer || 0) + (s?.sound || 0) + (s?.picture || 0);
function costSheet() {
  const s = book.spent, money = n => n ? usd(n) : '$0.00', busy = book.chapters.filter(c => c.spent);
  sheet('What it cost', h('p', {className: 'price'}, money(spentOf(s))),
    !s ? h('p', {className: 'soft'}, 'Nothing has been spent on this book yet.') : [
      h('div', {className: 'group'}, h('div', {className: 'item'}, h('span', {className: 'grow'}, h('b', {}, 'Recordings'), h('small', {}, count(s.takes, 'line'))), money(s.voice)),
        h('div', {className: 'item'}, h('span', {className: 'grow'}, h('b', {}, 'AI writing'), h('small', {}, s.plan && !s.writer ? 'Covered by your NanoGPT plan' : `${count(s.words, 'token')}${s.plan ? ', partly covered by your plan' : ''}`)), money(s.writer)),
        s.sounds > 0 && h('div', {className: 'item'}, h('span', {className: 'grow'}, h('b', {}, 'Made sounds'), h('small', {}, count(s.sounds, 'sound'))), money(s.sound)),
        s.pictures > 0 && h('div', {className: 'item'}, h('span', {className: 'grow'}, h('b', {}, 'Pictures'), h('small', {}, count(s.pictures, 'picture'))), money(s.picture))),
      busy.length > 1 && [h('h2', {}, 'By chapter'), h('div', {className: 'group'}, busy.map(c => h('div', {className: 'item'}, h('span', {className: 'grow'}, c.name), money(spentOf(c.spent)))))],
      h('p', {className: 'soft'}, 'AI writing, and voices from services without a receipt, are worked out from listed prices, so your bill may differ slightly.' + (s.loose ? ` ${count(s.loose, 'request')} had no listed price and ${s.loose > 1 ? 'are' : 'is'} not included.` : ''))]);
}

// ---------- writer AI, directly or through any chat app ----------
// The wand passes no job, so it never mixes with one running in another book.
async function askWriter(prompt, job = null, b = job?.book || book, c = job?.chapter || chapter) {
  if (!settings.writer.model && (job || !await ready('writer'))) throw Error('Choose a writer model first, in Settings.');
  const w = settings.writer;
  const key = await needKey(w.base);
  if (job) job.asking = Date.now();
  // Busy services usually recover within seconds, so a long chapter should not stop for one.
  try {
    return await steady(patient(() => P.chat(w, key, prompt, async usage => {
      const rate = await rateOf(w).catch(() => null), cost = P.chatCost(usage, rate);
      // The reply is here and paid for, so trouble with the sums must not lose it.
      await addCost(b, c, {writer: cost, plan: !!rate?.plan && !cost, words: (usage?.prompt_tokens || 0) + (usage?.completion_tokens || 0)}).catch(() => {});
    })), job);
  } finally { if (job) job.asking = 0; }
}
// Every voice there is to choose from, by you or by AI: what the service lists and what you saved.
const voiceChoices = () => {
  const mine = savedVoices(), own = new Set(mine.map(v => v.id));
  return [...(demoList().length ? demoList() : (settings.voice.voices || []).map(voiceInfo)).filter(v => !own.has(v.id)), ...mine];
};
// Stars follow a voice between services that share it. Other voices are remembered with their model.
const starKey = id => demo(id)?.clip || savedVoices().find(v => v.id === id)?.saved || `${settings.voice.model} ${id}`;
const starred = id => !!settings.stars?.includes(starKey(id));
const starredIds = () => new Set(voiceChoices().map(v => v.id).filter(starred));
async function toggleStar(id) {
  const k = starKey(id), was = settings.stars || [];
  settings.stars = was.includes(k) ? was.filter(x => x !== k) : [...was, k];
  await S.put('kv', 'settings', settings);
}
const voiceIds = () => {
  const v = settings.voice.voices?.length ? settings.voice.voices : demoList().length ? demoList().map(d => d.id) : null, mine = savedVoices().map(x => x.id);
  return v || mine.length ? new Set([...v || [], ...mine]) : null;
};
// What still needs a look in a chapter: lines that could not be recorded, then what the last AI job noted. Settled things drop out.
function notesOf(b, c) {
  const rows = C.speeches(c.rows), at = new Map(rows.map((r, i) => [r.id, i + 1]));
  return [...rows.filter(r => r.error).map(r => ({text: `Line ${at.get(r.id)}: ${r.error}`, line: r.id})),
    ...(c.notes || []).filter(n => n.role ? voiceless(b).some(r => r.name === n.role) : n.take ? rows.some(r => r.id === n.line && P.takeKey(settings.voice, b, r) === n.take) : n.line ? rows.some(r => r.id === n.line && !b.roles.some(x => x.name === r.role)) : true)];
}
// Respelled words and left-out tags are good to know, but nothing is wrong.
const isNews = n => !!n.to && !n.bad;
async function checkList(b = book, c = chapter) {
  if (chapter !== c) await nav({view: 'chapter', book: b.id, chapter: c.id, tab: 'script'});
  const list = notesOf(b, c), todo = list.filter(n => !isNews(n)), news = list.filter(isNews), name = todo.length || !news.length ? 'Things to check' : 'Good to know', d = sheet(name);
  const open = n => async () => {
    d.shut();
    if (n.role) { if (route.tab !== 'cast') await go('cast'); return pickVoice(b.roles.find(r => r.name === n.role)); }
    if (route.tab !== 'script') await go('script');
    if (n.line) openLine(c.rows.find(r => r.id === n.line)); else if (n.to === 'tags') tagSheet(); else if (n.to === 'words') editWords();
  };
  const part = (some, ic) => some.length > 0 && h('div', {className: 'group'}, some.map(n => listRow(icon(ic), n.text, n.role ? 'Choose a voice' : n.line ? 'Open the line' : n.to === 'tags' ? 'Open Tags' : n.to === 'words' ? 'Open Pronunciation' : '', open(n))));
  d.fill(name, h('p', {className: 'soft'}, todo.length ? 'Tap one to go to it.' : news.length ? 'Nothing needs fixing. Tap one to see it.' : 'Nothing left to check.'),
    part(todo, 'alert'), todo.length > 0 && news.length > 0 && h('h2', {}, 'Good to know'), part(news, 'check'),
    c.notes?.length > 0 && btn('Clear the list', async () => { delete c.notes; await S.put('books', b.id, b); d.shut(); draw(); }, 'quiet wide'));
}
const checkChip = () => { const list = notesOf(book, chapter), n = list.filter(x => !isNews(x)).length; return n ? btn(`${n} to check`, () => checkList(), 'chip warn', 'alert') : list.length > 0 && btn('Good to know', () => checkList(), 'chip note', 'check'); };

// Casting is per chapter. Choosing a narrator by hand does not count.
const isCast = c => c.cast || C.speeches(c.rows).some(r => r.role && r.role !== 'Narrator');
// Who tells this chapter: as you chose, or as AI found when it read it.
const toldBy = (b, c) => (c.told || []).filter(n => b.roles.some(r => r.name === n));
const tellersOf = (b, c, part = c.rows) => C.tellers(c.rows, part, toldBy(b, c));
const toldElsewhere = (b, c) => [...new Set(b.chapters.filter(x => x !== c).flatMap(x => toldBy(b, x)))];
// In a book told by its characters the Narrator reads nothing, and needs neither a voice nor a place in the cast.
const idle = (b, r) => {
  if (r.name !== 'Narrator') return false;
  const rows = b.chapters.filter(isCast).flatMap(c => C.speeches(c.rows));
  return rows.some(x => x.role) && !rows.some(x => x.role === 'Narrator');
};
const voiceless = b => b.roles.filter(r => !r.voice_id && !idle(b, r));
// `keep` leaves who tells the story as it was known.
function useCast(b, c, reply, keep = !!c.told) {
  const before = new Set(b.roles.map(r => r.name));
  // How someone sounds is read for lines without a direction of their own, so it is not filled in once such a line was paid for.
  const bare = b.roles.filter(r => !r.notes && b.chapters.some(x => C.speeches(x.rows).some(y => y.role === r.name && !y.instructions && taken(b, y))));
  const notes = C.applyCast(b, reply, voiceIds(), voiceName, voiceModelKey(), usedInRecording(b));
  for (const r of bare) r.notes = '';
  const told = b.roles.filter(r => reply.told?.some(n => n.toLowerCase() === r.name.toLowerCase())).map(r => r.name);
  if (told.length && !keep) c.told = told;
  if (!isCast(c)) C.reopen(c);
  c.cast = true;
  const added = b.roles.filter(r => !before.has(r.name)).map(r => r.name), none = b.roles.length;
  return {notes, text: (added.length ? `Found ${added.slice(0, 6).join(', ')}${added.length > 6 ? ` and ${added.length - 6} more` : ''}.`
    : none > 1 ? 'No new characters in this chapter.' : 'No speaking characters found, so the Narrator reads it all.')};
}
const silentIn = b => { const n = voiceless(b).length; return n ? ` ${n} still need${n > 1 ? '' : 's'} a voice.` : ''; };
// Suggestions belong to the voice model they were made for.
const voiceModelKey = () => settings.voice.base + ' ' + settings.voice.model;
const picksOf = role => role.picks?.model === voiceModelKey() ? role.picks.list : [];
// Lines of this chapter, or of the whole book for someone who is not in it.
const linesAbout = (b, c, names) => c && C.speeches(c.rows).some(r => names.includes(r.role)) ? c.rows : b.chapters.flatMap(x => x.rows);
// Gives everyone without a voice one, with two more to choose from. Voices you have stay.
const voicesNow = async job => job.stopped || !voiceless(job.book).length ? [] : await inTurn(job, VOICES, () => voicesTurn(job)) || [];
async function voicesTurn(job) {
  const {book: b, chapter: c} = job, names = voiceless(b).map(r => r.name);
  if (!names.length || job.stopped) return [];
  await freshVoice();
  const voices = voiceChoices();
  if (!voices.length) return [];
  stage(job, VOICES, names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : ''));
  const rows = linesAbout(b, c, names);
  for (let tries = 1; ; tries++) {
    try {
      const notes = C.applyVoices(b, rows, C.readCast(await askWriter(C.guided(C.voicesPrompt(b, rows, names, voices, starredIds()), job.guide), job)), names, voiceIds(), voiceName, voiceModelKey());
      await S.put('books', b.id, b);
      return notes;
    } catch (e) {
      if (!e.unreadable) throw e;
      // The script can be directed without voices, so this does not hold it up.
      if (tries === 3) return names.map(n => ({text: `${n} still needs a voice`, role: n}));
    }
  }
}
// Lines like * * * or ----- become pauses. In a chapter from before the app knew them, one with a recording or a sound waits until the script is directed again.
function clearDividers(b, c, all) {
  if (!isCast(c)) { const was = JSON.stringify(c.rows); C.reopen(c); return was !== JSON.stringify(c.rows); }
  const gone = r => !r.break && !r.cut && !r.fx && C.isDivider(r.source) && (all || !recordedIn(b, r));
  if (!c.rows.some(gone)) return false;
  c.rows = c.rows.map(r => gone(r) ? {break: r.source, gap_ms: 1100} : r);
  return true;
}
// The first step for every chapter: prices and phone numbers in words. It is done here, once, and costs nothing.
function spellFigures(b, c) {
  const cleared = clearDividers(b, c);
  if (c.figures) return cleared;
  c.figures = sayFigures(c.source, C.speeches(c.rows), b.pronunciation, r => recordedIn(b, r));
  return true;
}
// Said once, when the job that found them is done.
function figureNote(c) {
  const list = [...new Set(c.figures || [])];
  if (!list.length || c.figuresTold) return [];
  c.figuresTold = true;
  return [{text: `${count(list.length, 'price or phone number', 'prices and phone numbers')} spelled out: ${list.slice(0, 5).join(', ')}${list.length > 5 ? ' and more' : ''}`, to: 'words'}];
}
async function castNow(job) {
  if (spellFigures(job.book, job.chapter)) await S.put('books', job.book.id, job.book);
  await freshVoice();
  return inTurn(job, 'Finding your characters', () => castTurn(job));
}
async function castTurn(job) {
  const {book: b, chapter: c} = job, parts = C.sections(c.source), at = job.saved?.cast || {next: 0, all: {roles: [], pronunciation: {}}}, all = at.all;
  all.told ||= [];
  for (const [i, part] of parts.entries()) {
    if (i < at.next) continue;
    stage(job, 'Finding your characters', parts.length > 1 ? `Reading part ${i + 1} of ${parts.length}` : `Reading ${c.name}`);
    // Later parts see who was found so far, so nobody is cast twice.
    const known = {...b, roles: [...b.roles, ...all.roles.filter(r => !b.roles.some(x => x.name.toLowerCase() === String(r.name).toLowerCase())).map(r => ({name: r.name, notes: r.notes || '', voice_id: r.voice_id}))]};
    for (let tries = 1; ; tries++) {
      try {
        const got = C.readCast(await askWriter(C.guided(C.castPrompt(known, part, [], undefined, [...new Set([...toldElsewhere(b, c), ...all.told])]), job.guide), job));
        const names = new Set(all.roles.map(r => String(r.name).toLowerCase()));
        all.roles.push(...got.roles.filter(r => !names.has(String(r.name).toLowerCase())));
        all.told.push(...got.told);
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
const lostTags = n => n ? [{text: `${count(n, 'tag')} did not fit and ${n > 1 ? 'were' : 'was'} left out`, to: 'tags'}] : [];
// Works through lines in small parts. Lines missing from a reply are asked for again, in smaller parts.
// `c` is the chapter, as line numbers start over in each.
async function eachPart(job, title, rows, size, prompt, apply, c = job.chapter) {
  const b = job.book, notes = [], key = c === job.chapter ? title : `${title} ${c.id}`, did = job.saved ? job.saved.done[key] ||= [] : [], before = new Set(did), todo = rows.filter(r => !before.has(r.id)), queue = C.batches(todo, size).map(part => ({part, tries: 1}));
  let done = rows.length - todo.length, fails = 0, lost = 0;
  while (queue.length && !job.stopped) {
    const {part, tries} = queue.shift();
    stage(job, title, part.find(C.isSpeech)?.source || part[0].source, done, rows.length);
    let missing = part, error = null;
    try {
      const got = apply(part, C.readLines(await askWriter(C.guided(prompt(part), job.guide), job)));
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
// The take a line has now, as it is remembered once the line changes.
const takeNow = (b, r) => recordedIn(b, r) ? {key: P.takeKey(settings.voice, b, r), version: r.version, role: r.role, text: r.text ?? null, instructions: r.instructions, say: r.say ? {...r.say} : null, ...r.ipa && {ipa: {...r.ipa}}} : null;
const keepOld = (b, r, was) => { if (was && P.takeKey(settings.voice, b, r) !== was.key && !r.takes?.some(t => t.key === was.key)) r.takes = [...r.takes || [], was]; };
// Whatever changes recorded lines goes through here, so what was paid for stays within reach.
function keeping(b, rows, change) {
  const was = rows.map(r => takeNow(b, r)), got = change();
  rows.forEach((r, i) => keepOld(b, r, was[i]));
  return got;
}
const findSpeakers = (job, all) => {
  const b = job.book, rows = job.chapter.rows;
  return eachPart(job, 'Working out who says what', C.speeches(rows).filter(r => all || C.needsSpeaker(r)), C.SPEAKERS,
    part => C.speakerPrompt(b, rows, part, toldBy(b, job.chapter)), (part, got) => keeping(b, part, () => C.applySpeakers(b, part, got, toldBy(b, job.chapter))));
};
const perform = (job, all, who = '', c = job.chapter) => {
  const b = job.book, rows = c.rows;
  return eachPart(job, 'Directing the performance', C.speeches(rows).filter(r => r.role && (!who || r.role === who) && (all || C.needsDirection(r))), C.DIRECTIONS,
    part => C.directPrompt(b, rows, part, tagSet()), (part, got) => keeping(b, part, () => C.applyDirection(part, got, tagSet())), c);
};
// The script as it was before AI directed it again. Going back swaps the two, so nothing is ever lost.
const SCRIPT = ['version', 'role', 'who', 'text', 'instructions', 'say', 'ipa', 'why', 'gap_ms'];
const scriptNow = (c, who = '') => C.speeches(c.rows).filter(r => !who || r.role === who).map(r => ({id: r.id, ...Object.fromEntries(SCRIPT.filter(k => r[k] !== undefined).map(k => [k, r[k]]))}));
const keepScript = (c, who) => Object.assign(c, {redone: scriptNow(c, who), redoneFor: c.voiceModel, redoneTold: c.told});
async function swapScript(b, ...chapters) {
  const some = chapters.filter(c => c.redone);
  if (!some.length || some.some(c => locked(c))) return;
  for (const c of some) swapOne(b, c);
  await S.put('books', b.id, b); draw();
  say('The other version of the script is back.', false, ['Undo', () => swapScript(b, ...some)]);
}
function swapOne(b, c) {
  const now = scriptNow(c), was = new Map(c.redone.map(x => [x.id, x])), rows = C.speeches(c.rows).filter(r => was.has(r.id));
  keeping(b, rows, () => { for (const r of rows) for (const k of SCRIPT) if (was.get(r.id)[k] === undefined) delete r[k]; else r[k] = was.get(r.id)[k]; });
  // Someone removed since then leaves their lines open.
  for (const r of rows) if (r.role && !b.roles.some(x => x.name === r.role)) r.role = null;
  // After one character was directed again, only their lines go back and forth.
  c.redone = now.filter(x => was.has(x.id));
  [c.voiceModel, c.redoneFor] = [c.redoneFor, c.voiceModel];
  [c.told, c.redoneTold] = [c.redoneTold, c.told];
  delete c.retagged;
}
// Respells what a voice would misread. Words already heard in a recording are left for you to change.
const taken = (b, r) => recordedIn(b, r) || [...jobs].some(j => j.rows?.has(r)) || [...reads.values()].includes(r);
const usedInRecording = b => (word, row) => row ? taken(b, row) : b.chapters.some(c => C.speeches(c.rows).some(r => C.hasWord(r, word) && taken(b, r)));
const wordNotes = held => [...new Set(held)].map(C.heldWord);
async function findWords(job) {
  if (spellFigures(job.book, job.chapter)) await S.put('books', job.book.id, job.book);
  const {book: b, chapter: c} = job, parts = C.batches(c.rows, C.WORDS), rows = C.speeches(c.rows).length, added = [], held = [];
  for (const [i, part] of parts.entries()) {
    if (job.stopped) return {added, held};
    if (i < (job.saved?.words || 0)) continue;
    stage(job, 'Checking tricky words', 'Names, initials, numbers and odd spellings', i * C.WORDS, rows);
    for (let tries = 1; ; tries++) {
      try {
        const got = C.applyWords(b, part, C.readWords(await askWriter(C.guided(C.wordPrompt(b, part, P.readsIpa(settings.voice)), job.guide), job)), usedInRecording(b));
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
    return {text: (job.stopped ? 'Stopped. ' : '') + (added.length ? `Found ${count(added.length, 'tricky word')}.` : 'No new tricky words.'), notes: [...figureNote(job.chapter), ...wordNotes(held)]};
  }, {resume: {kind: 'words'}});
  if (ran && watching(ran)) editWords();
};
// `who` directs the lines of one character and leaves everyone else as they are.
async function directNow(job, redo = '', who = '') {
  const c = job.chapter, notes = [];
  delete c.chat;
  if (redo && !job.saved?.redone) { keepScript(c, who); if (!who) clearDividers(job.book, c, true); if (job.saved) job.saved.redone = true; await S.put('books', job.book.id, job.book); await keepPlace(job); }
  if (!redo && !c.words) {
    // A problem here should not hold up the rest of the script.
    try {
      const {added, held} = await findWords(job);
      if (added.length) notes.push({text: `${count(added.length, 'tricky word')} respelled: ${[...new Set(added)].slice(0, 5).join(', ')}${added.length > 5 ? ' and more' : ''}`, to: 'words'});
      notes.push(...wordNotes(held));
    } catch (e) { if (!e.unreadable) throw e; notes.push({text: 'Tricky words were not checked. Try again in Pronunciation', to: 'words', bad: true}); }
  }
  if (job.stopped) return notes;
  notes.unshift(...figureNote(c));
  if (redo !== 'performance') notes.push(...await findSpeakers(job, redo === 'both'));
  if (redo !== 'performance') notes.push(...await voicesNow(job));
  if (!job.stopped) notes.push(...await perform(job, !!redo, who));
  const mine = C.speeches(c.rows).filter(r => !who || r.role === who), left = mine.filter(r => !r.role || !r.instructions).length;
  if (!left && !job.stopped && !who && (redo || !c.voiceModel)) writtenFor(c);
  if (settings.retag && tagSet().size && !left && !job.stopped) {
    const more = await retag(job, mine.filter(r => !recordedIn(job.book, r)), false);
    notes.push(...more.notes);
  }
  if (left && !job.stopped) notes.push({text: `${count(left, 'line')} still to direct. Tap Continue directing in Script`});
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
  const notes = await eachPart(job, title, rows, C.RETAG, part => C.tagPrompt(b, c.rows, part, tagSet(), fresh), (part, got) => { const x = keeping(b, part, () => C.applyTags(part, got, tagSet(), fresh)); note(); return x; });
  return {notes, added: total() - start, lines: changed().length};
}
const tagPass = (rows, fresh) => work('Second pass on the tags', async job => {
  const x = await retag(job, rows, fresh);
  return {notes: x.notes, text: (job.stopped ? 'Stopped. ' : '') + (x.lines ? `${count(x.lines, 'line')} changed, ${x.added < 0 ? count(-x.added, 'tag') + ' fewer' : count(x.added, 'more tag')}. Undo it under Tags.` : 'The tags are fine as they are.')};
}, {resume: {kind: 'tags', fresh, ids: rows.map(r => r.id)}});
// `chat` makes the same pass by way of a chat app.
function tagSheet(chat = false) {
  if (locked()) return;
  const can = tagSet(), skipped = lines().flatMap(r => C.cutTags(r.text || '', r.source).filter((t, i) => i % 2 && !can.has(t))).length;
  const all = lines(), n = all.reduce((x, r) => x + C.tagCount(r), 0), done = all.filter(recorded).length;
  const include = h('input', {type: 'checkbox'}), always = h('input', {type: 'checkbox', checked: !!settings.retag, onchange: async () => { settings.retag = always.checked; await S.put('kv', 'settings', settings); }});
  const line = (input, title, small) => h('label', {className: 'item switch'}, input, h('span', {className: 'grow'}, title, h('small', {}, small)));
  const run = fresh => async () => {
    if (!chat && !await ready('writer')) return;
    const rows = all.filter(r => include.checked || !recorded(r));
    if (!rows.length) { msg.textContent = 'Every line is already recorded. Turn on “Include recorded lines” to change them.'; return; }
    d.shut();
    if (chat) pasteSheet('tags', '', false, {rows, fresh}); else tagPass(rows, fresh);
  };
  const msg = h('p', {className: 'bad', role: 'alert'});
  const d = sheet('Tags', h('p', {className: 'soft'}, `${n ? `This chapter has ${count(n, 'tag')}.` : 'This chapter has no tags yet.'} A second pass goes over the script again for tags only: ${tagSet().effects ? 'tone, accents, sighs and laughs, and sounds such as a slammed door, which the voice makes itself' : 'sighs, laughs, whispers and changes of tone'}. Words and directions stay the same.`), skipped > 0 && h('p', {className: 'soft'}, `${count(skipped, 'tag')} here ${skipped > 1 ? 'are' : 'is'} beyond ${modelName(settings.voice.model)}. The script keeps ${skipped > 1 ? 'them' : 'it'} for other models and leaves ${skipped > 1 ? 'them' : 'it'} out of the recording.`), guideField('tags'), msg,
    btn('Add more tags', run(false), 'main', 'spark'), btn('Redo all tags', run(true), 'wide'),
    chapter.retagged?.length > 0 && btn('Undo the last tag pass', async () => {
      const byId = new Map(all.map(r => [r.id, r]));
      // Lines edited since then keep the edit.
      for (const [id, was, now] of chapter.retagged) { const r = byId.get(id); if (r && (r.text ?? null) === now) { if (was == null) delete r.text; else r.text = was; } }
      delete chapter.retagged;
      await saveBook(); d.shut(); draw(); say('Tags put back.');
    }, 'wide'),
    h('div', {className: 'group'}, done > 0 && line(include, 'Include recorded lines', `${count(done, 'line')} would need recording again if changed`),
      line(always, 'Always do a second pass', 'Adds it to Prepare with AI and Direct the script, also in a chat app')));
}
// One tap from text to a cast and a directed script.
const STEPS = ['Checking tricky words', 'Working out who says what', 'Directing the performance'], VOICES = 'Choosing the voices', secondPass = () => settings.retag && tagSet().size > 0 && 'Second pass on the tags';
const prepare = async () => await ready('writer', 'voice') && work('Finding your characters', async job => {
  const found = await castNow(job);
  if (chapter === job.chapter) await go('cast');
  if (job.stopped) return 'Stopped. Your cast is saved.';
  const notes = await directNow(job);
  return job.stopped ? 'Stopped. Finished parts are saved.' : {text: found.text + silentIn(job.book), notes: [...found.notes, ...notes]};
}, {steps: ['Finding your characters', ...STEPS.slice(0, 2), voiceChoices().length && VOICES, STEPS[2], secondPass()], resume: {kind: 'prepare'}});
const autoCast = () => work('Finding your characters', async job => { const x = await castNow(job); if (!x) return 'Stopped.'; const open = voiceless(job.book).length && voiceChoices().length;
  // Voices are chosen from what people say, so that comes first.
  const more = [...open && !job.stopped ? await findSpeakers(job) : [], ...await voicesNow(job)];
  return {text: x.text + silentIn(job.book), notes: [...figureNote(job.chapter), ...x.notes, ...more]}; }, {steps: ['Finding your characters', ...voiceChoices().length && (!isCast(chapter) || voiceless(book).length) ? [lines().some(C.needsSpeaker) && STEPS[1], VOICES] : []], resume: {kind: 'cast'}});
const autoDirect = async (redo, who = '') => {
  // Without a voice model there is no knowing what it can perform.
  if (!await ready('voice')) return;
  const uncast = !isCast(chapter);
  return work(uncast ? 'Finding your characters' : redo === 'performance' ? STEPS[2] : redo || chapter.words ? STEPS[1] : STEPS[0], async job => {
    const cast = uncast ? (await castNow(job))?.notes || [] : [], notes = job.stopped ? [] : await directNow(job, redo, who);
    return job.stopped ? 'Stopped. Finished parts are saved.' : {text: who ? `New directions for ${who}.` : 'Script ready.', notes: [...cast, ...notes], act: redo && ['Undo', () => swapScript(job.book, job.chapter)]};
  }, {steps: [uncast && 'Finding your characters', !redo && !chapter.words && STEPS[0], redo !== 'performance' && STEPS[1], redo !== 'performance' && voiceChoices().length && (uncast || voiceless(book).length) && VOICES, STEPS[2], secondPass()], resume: {kind: 'direct', redo: redo || '', who}});
};
// What the chosen voice model can do with a script. Every request that directs or tags lines goes by this.
const tagSet = () => Object.assign(P.performed(settings.voice, tags, guides), {name: settings.voice.model && modelName(settings.voice.model), voice: id => { const x = voiceInfo(id); return [x.name, x.sex, x.accent].filter(Boolean).join(', '); }});
const abilities = () => { const t = tagSet(); return JSON.stringify([!!t.told, !!t.open, !!t.effects, [...t].sort()]); };
// A script is written for one voice model. This is set once a chapter is directed, and compared when another model is chosen.
const writtenFor = c => { c.voiceModel = {name: tagSet().name, can: abilities()}; };
const otherVoice = c => c.voiceModel && settings.voice.model && c.voiceModel.can !== abilities();
function fitScript() {
  if (locked()) return;
  const now = tagSet();
  brief('direct', `Direct for ${now.name}`, `This script was directed for ${chapter.voiceModel.name}. ${now.name} ${now.told ? now.size ? 'follows directions and performs tags' : 'follows directions but performs no tags' : now.size ? 'hears only words and tags' : 'hears only the words'}, so directing it again will suit it better. Who says what stays.` + redoNote(), () => autoDirect('performance'));
}

// The same first step for whoever prepares a chapter without a writer model.
function figuresByHand() {
  if (!spellFigures(book, chapter)) return;
  const more = figureNote(chapter);
  if (more.length) chapter.notes = [...chapter.notes || [], ...more];
  return saveBook();
}
// The AI steps by way of a chat app: the same steps in the same order, with you carrying the requests and replies.
// `kind` is prepare, cast, direct or tags. `redo` starts a finished script over, and `going` carries on with one that was left half done.
// `pass.who` directs one character only.
async function pasteSheet(kind, redo = '', going = false, pass = {}) {
  // Casting and tags depend on the voice model, here as with a writer model.
  if (locked() || ['prepare', 'cast'].includes(kind) && !await ready('voice')) return;
  // One character's pass leaves the lines of everyone else alone.
  if (!['tags', 'sort'].includes(kind) && !pass.who && !(going && chapter.chat?.by)) figuresByHand();
  const b = book, c = chapter, tagging = kind === 'tags', sorting = kind === 'sort', finding = kind === 'cast' || kind === 'prepare';
  let texts = new Map(lines().map(r => [r, r.text]));
  const left = going && c.chat;
  if (left) redo = left.redo;
  const who = (left ? left.by : pass.who) || '', theirs = r => !who || r.role === who;
  // Starting the whole chapter over halfway keeps the script from before that. One character's half only holds their lines, so it will not do.
  let before = redo && !left && (!c.chat || who || c.chat.by) && {script: scriptNow(c, who), model: c.voiceModel, told: c.told};
  const notes = [], silent = () => voiceless(b).map(r => r.name);
  const some = (ids, test) => lines().filter(r => ids ? ids.includes(r.id) : theirs(r) && (redo || test(r)));
  const byLine = (area, part, use) => {
    const got = C.readLines(area);
    if (!part.some(r => got.has(r.id))) throw Error('This reply is for different lines.');
    if (before) Object.assign(c, {redone: before.script, redoneFor: before.model, redoneTold: before.told});
    before = null;
    const x = keeping(b, part, () => use(got)), told = new Set(part.filter(r => !x.missing.includes(r)).map(r => r.id));
    notes.push(...x.notes, ...lostTags(x.lost));
    return told;
  };
  // What is still open of a script being redone, so closing the app in between loses nothing.
  const open = {who: [], how: []}, track = (list, told) => { open[list] = open[list].filter(id => !told.has(id)); if (redo) c.chat = {redo, ...who && {by: who}, who: open.who, how: open.how}; };
  const known = !!c.told, told = [];
  const findStep = part => ({kind: 'cast', name: 'Find the characters', prompt: () => C.castPrompt(b, part, [], undefined, [...new Set([...toldElsewhere(b, c), ...told])]), use: area => { const got = C.readCast(area); told.push(...got.told); const x = useCast(b, c, {...got, told}, known); notes.push(...x.notes); }});
  const voiceStep = {kind: 'cast', name: 'Choose the voices', skip: () => !silent().length || !voiceChoices().length, prompt: () => C.voicesPrompt(b, linesAbout(b, c, silent()), silent(), voiceChoices(), starredIds()),
    use: area => { const names = silent(); notes.push(...C.applyVoices(b, linesAbout(b, c, names), C.readCast(area), names, voiceIds(), voiceName, voiceModelKey())); }};
  const rest = () => {
    const needed = kind !== 'cast' || silent().length > 0 && voiceChoices().length > 0, unsure = needed && redo !== 'performance' ? some(left?.who, C.needsSpeaker) : [], how = kind === 'cast' ? [] : some(left?.how, r => !r.role || !r.instructions);
    open.who = unsure.map(r => r.id); open.how = how.map(r => r.id);
    return [...kind === 'cast' || redo || c.words ? [] : C.batches(lines(), C.WORDS).map((part, i, all) => ({kind: 'words', name: 'Check tricky words', prompt: () => C.wordPrompt(b, part, P.readsIpa(settings.voice)),
      use: area => { notes.push(...wordNotes(C.applyWords(b, part, C.readWords(area), usedInRecording(b)).held)); if (i === all.length - 1) c.words = true; }})),
    ...C.batches(unsure, C.SPEAKERS).map(part => ({kind: 'direct', name: 'Work out who says what', prompt: () => C.speakerPrompt(b, c.rows, part, toldBy(b, c)), use: area => track('who', byLine(area, part, got => C.applySpeakers(b, part, got, toldBy(b, c))))})),
    ...redo === 'performance' ? [] : [voiceStep],
    ...C.batches(how, C.DIRECTIONS).map(part => ({kind: 'direct', name: 'Direct the performance', prompt: () => C.directPrompt(b, c.rows, part, tagSet()), use: area => track('how', byLine(area, part, got => C.applyDirection(part, got, tagSet())))}))];
  };
  const tagSteps = (rows, fresh) => C.batches(rows, C.RETAG).map(part => ({kind: 'tags', name: fresh ? 'Choose the tags' : 'Add tags', prompt: () => C.tagPrompt(b, c.rows, part, tagSet(), fresh), use: area => {
    byLine(area, part, got => C.applyTags(part, got, tagSet(), fresh));
    const changed = lines().filter(r => r.text !== texts.get(r));
    if (changed.length) c.retagged = changed.map(r => [r.id, texts.get(r) ?? null, r.text ?? null]);
  }}));
  // Once every line is directed, the second pass follows by itself if you asked for that. Which lines it takes is known only then.
  const second = () => settings.retag && tagSet().size && kind !== 'cast' && !tagging ? [{name: 'Add tags', grow: () => {
    if (lines().some(r => theirs(r) && (!r.role || !r.instructions)) || open.who.length || open.how.length) return [];
    texts = new Map(lines().map(r => [r, r.text]));
    return tagSteps(lines().filter(r => theirs(r) && !recorded(r)), false);
  }}] : [];
  const sortSteps = () => pass.list.flatMap(([x, rows]) => C.batches(rows, C.SPEAKERS).map(part => ({kind, name: 'Tell narration from speech', prompt: () => C.kindPrompt(b, x.rows, part), use: area => byLine(area, part, got => C.applyKinds(part, got))})));
  const steps = sorting ? sortSteps() : tagging ? tagSteps(pass.rows || lines().filter(r => !recorded(r)), !!pass.fresh) : finding ? C.sections(c.source).map(findStep) : [...rest(), ...second()];
  let finds = finding ? steps.length : 0;
  if (!steps.some(x => !x.grow)) return say(tagging ? 'Every line is already recorded.' : 'There is nothing left to do here.');
  const d = sheet('Use a chat app');
  async function finish() {
    if (sorting) { await saveBook(); d.shut(); draw(); return pass.done(); }
    const undone = redo ? new Set([...open.who, ...open.how]).size : lines().filter(r => !r.role || !r.instructions).length;
    if (!undone && !who && ['prepare', 'direct'].includes(kind) && (redo || !c.voiceModel) && settings.voice.model) writtenFor(c);
    if (!undone) delete c.chat;
    await saveBook(); d.shut();
    await go(kind === 'cast' ? 'cast' : 'script');
    const list = notesOf(b, c), todo = list.filter(n => !isNews(n)).length;
    say((tagging ? c.retagged?.some(([id]) => lines().some(r => r.id === id && r.text !== texts.get(r))) ? 'Tags updated. Undo it under Tags.' : 'The tags are fine as they are.' : kind === 'cast' ? 'Your cast is ready.' + silentIn(b) : undone ? `${count(undone, 'line')} still to direct.` : who ? `New directions for ${who}.` : 'Script ready.' + silentIn(b)) + (todo ? ` ${count(todo, 'thing')} to check.` : ''), false, redo ? ['Undo', () => swapScript(b, c)] : list.length ? ['See', () => checkList()] : null);
    K.finished();
  }
  async function step(i) {
    for (;;) { if (steps[i]?.grow) steps.splice(i, 1, ...steps[i].grow()); else if (steps[i]?.skip?.()) i++; else break; }
    const now = steps[i];
    if (!now) return finish();
    const asked = now.prompt(), todo = steps.slice(i + 1).filter(x => !x.skip?.()).length;
    const area = h('textarea', {rows: 6, placeholder: 'Paste the whole reply here'}), msg = h('p', {className: 'bad', role: 'alert'});
    const copy = btn('Copy the request', async () => {
      const text = C.guided(asked, guideFor(c, now.kind, who));
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied ✓'; }
      catch { saveFile(new Blob([text], {type: 'text/plain'}), 'request.txt'); }
    }, 'main');
    d.fill('Use a chat app', h('p', {className: 'soft'}, `${i ? '' : 'Works with ChatGPT, Gemini, Claude or any other. No writer key needed. '}Step ${i + 1}${i < finds ? '' : ` of ${i + 1 + todo}`}: ${now.name.toLowerCase()}.${i ? ' What you have done so far is saved.' : ''}`), !sorting && guideField(now.kind, who),
      h('h2', {}, '1. Send this to your chat app'), copy,
      h('h2', {}, '2. Paste its reply here'), area, pasteInto(area), msg,
      btn(todo || i < finds && kind !== 'cast' ? 'Use reply and continue' : 'Use reply', async () => {
        try {
          now.use(area.value);
          if (notes.length) c.notes = [...c.notes || [], ...notes.splice(0)];
          if (i === finds - 1) steps.push(...rest(), ...second());
          await saveBook(); draw();
          await step(i + 1);
        } catch (e) { msg.textContent = e.message; }
      }, 'main'));
  }
  step(0);
}
const KEEPS_WHO = 'Keeps who says what, and your wording. Replaces directions, pauses and tags.', STARTS_OVER = 'Works out both again. Your wording stays.';
// Who has directions in this chapter, most lines first.
const directed = () => { const n = new Map(); for (const r of lines()) if (r.role && r.instructions) n.set(r.role, (n.get(r.role) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
// The choice to direct one character. With a single speaker that is the whole script.
const oneOnly = use => directed().length > 1 && ['Only one character', 'You choose who. Everyone else stays as they are.', () => {
  const d = sheet('Who should sound different?');
  d.fill('Who should sound different?', h('div', {className: 'group'}, directed().map(([name, n]) => listRow(face(name, true), name, count(n, 'line'), () => { d.shut(); use(name); }))));
}];
const directOne = name => brief('direct', `Direct ${name} again`, `Replaces the directions, pauses and tags of ${count(lines().filter(r => r.role === name).length, 'line')}. Their words stay the same, and so does everyone else.` + redoNote(name), () => autoDirect('performance', name), name);
// A finished script can be started over in part or whole, just as with a writer model.
function pasteDirect() {
  const all = lines(), again = redo => () => pasteSheet('direct', redo);
  const open = all.filter(r => C.needsSpeaker(r) || C.needsDirection(r)).length, one = oneOnly(name => pasteSheet('direct', 'performance', false, {who: name}));
  if (!chapter.chat && open) return one ? menu('Direct the script', [['Finish the script', `${count(open, 'line')} still to direct`, () => pasteSheet('direct')], one]) : pasteSheet('direct');
  menu('Direct the script again', [chapter.chat && ['Carry on', `${count(new Set([...chapter.chat.who, ...chapter.chat.how]).size, 'line')} left from last time${chapter.chat.by ? ` for ${chapter.chat.by}` : ''}`, () => pasteSheet('direct', '', true)],
    ['Only the performance', KEEPS_WHO, again('performance')], one, ['Speakers and performance', STARTS_OVER, again('both')]]);
}

// ---------- a chapter ----------
const lines = () => C.speeches(chapter.rows);
const recordedIn = (b, r) => !!r.role && have.has(P.takeKey(settings.voice, b, r));
const recorded = r => recordedIn(book, r);
const redoNote = (who = '') => { const n = lines().filter(r => (!who || r.role === who) && recorded(r)).length; return n ? ` ${count(n, 'recorded line')} would need recording again. You can go back to the script you have now, and to its recordings.` : ' You can go back to the script you have now.'; };
const chapterMenu = () => menu(chapter.name, [
  ['Read the original text', count(wordsIn(chapter.source), 'word'), () => sheet(chapter.name, h('div', {className: 'full'}, chapter.source))],
  isCast(chapter) && C.narration(chapter.rows).length > 0 && ['Who tells the story', tellersOf(book, chapter).length ? `${nameList(tellersOf(book, chapter))} now` : '', () => tellSheet()],
  isCast(chapter) && ['Look for characters again', 'Keeps the cast you have', briefCast],
  isCast(chapter) && ['Direct the script again', 'Your words stay the same', () => menu('Direct the script again', [
    ['Only the performance', KEEPS_WHO, () => brief('direct', 'Direct again', 'Replaces directions, pauses and tags. Who says what stays.' + redoNote(), () => autoDirect('performance'))],
    oneOnly(directOne),
    ['Speakers and performance', STARTS_OVER, () => brief('direct', 'Start the script over', 'AI works out who says each line and how, also where you changed that. Your wording stays.' + redoNote(), () => autoDirect('both'))],
    chapter.redone && ['Switch to the version before', chapter.redone.length < lines().length ? `For the ${count(chapter.redone.length, 'line')} directed last, with the recordings. You can switch back.` : 'The script as it was, with its recordings. You can switch back.', () => swapScript(book, chapter)]])],
  isCast(chapter) && ['Use a chat app', 'Do the AI steps in ChatGPT, Claude or another app', () => menu('Use a chat app', [['Find characters', 'Keeps the cast you have', () => pasteSheet('cast')], ['Direct the script', '', pasteDirect], tagSet().size > 0 && ['Second pass on the tags', 'Add more, or choose them all again', () => tagSheet(true)]])],
  chapter.rows.some(r => r.cut) && ['Deleted lines', `${count(chapter.rows.filter(r => r.cut).length, 'line')} you can bring back`, deletedLines],
  ['Scene pictures', chapter.views?.length ? count(chapter.views.length, 'scene') : 'Paint moments of this chapter, to see while you listen', scenesSheet],
  ['Pronunciation', 'How names, initials and odd words are said', editWords],
  ['Rename chapter', '', async () => { const t = await askText('Chapter name', chapter.name); if (t) { chapter.name = t; await saveBook(); draw(); } }],
  ['Settings', 'AI services, API keys and backups', openSettings],
  ['Delete chapter', '', async () => {
    if (await busy(jobOn(chapter))) return;
    if (!await ask(`Delete “${chapter.name}”?`, 'Delete chapter', 'Its script and recordings will be gone for good.')) return;
    const b = book, c = chapter, gone = await allLocks(scenesIn(b, c).map(x => x.slot), async () => {
      await dropAudio(b, c);
      b.chapters = b.chapters.filter(x => x !== c);
      await S.put('books', b.id, b);
      return true;
    });
    if (gone) $('back').click(); else say('A picture for this chapter is being made. Delete the chapter once that is done.');
  }, 'bad']]);
function setupView() {
  const step = (ic, title, text) => h('div', {}, icon(ic), h('span', {}, h('b', {}, title), h('small', {}, text)));
  return {action: ['Prepare with AI', prepare, 'spark'], body: [h('div', {className: 'head'}, h('h1', {}, chapter.name), h('p', {className: 'soft'}, `${count(wordsIn(chapter.source), 'word')} · ${length(chapter.source)} of audio`)),
    h('div', {className: 'excerpt'}, chapter.source.trim().slice(0, 500)),
    h('div', {className: 'steps'}, step('cast', 'Finds who speaks', 'Every character gets their own voice.'), step('script', 'Directs each line', 'Tone, pace and pauses. Your words never change.'), step('listen', 'Then it’s your call', 'Hear the voices and change anything before you record.')),
    guideField('prepare'),
    btn('Set it up another way', () => menu('Set it up another way', [
      ['Use a chat app', 'ChatGPT, Claude, Gemini or any other. No writer key needed.', () => pasteSheet('prepare')],
      ['Do it by hand', 'Choose the roles, voices and directions yourself', async () => { figuresByHand(); chapter.cast = true; await saveBook(); go('cast'); }]]), 'quiet wide')]};
}
// A chapter without a word to read, such as one that was only a divider. Lines you deleted can come back.
function emptyView() {
  const gone = chapter.rows.filter(r => r.cut), write = () => textSheet();
  return {action: gone.length ? ['Bring lines back', deletedLines, 'plus'] : ['Add the text', write, 'plus'], body: [h('div', {className: 'head'}, h('h1', {}, chapter.name),
    h('p', {className: 'soft'}, gone.length ? 'Every line of this chapter is deleted, so there is nothing to read aloud.' : 'There is nothing to read aloud here yet.')), gone.length > 0 && btn('Write new text', write, 'quiet wide')]};
}
function textSheet() {
  if (locked()) return;
  const b = book, c = chapter, area = h('textarea', {className: 'words', rows: 9, placeholder: 'Paste or write your chapter here', value: speaks(c.source) ? c.source : ''}), typed = keepTyping(['text', b.id, c.id].join(' '), c.name, area), msg = h('p', {className: 'bad', role: 'alert'});
  const d = sheet('Text of the chapter', typed.card, field('Text', area), pasteInto(area), msg, btn('Save', async () => {
    if (!speaks(area.value)) { msg.textContent = SILENT; return; }
    // Lines you deleted stay under Deleted lines, with their recordings. The new ones are numbered after them.
    const fresh = newChapter(c.name, area.value), gone = c.rows.filter(r => r.cut && r.id);
    let n = Math.max(0, ...gone.map(r => +r.id.slice(1) || 0));
    for (const r of fresh.rows) if (r.id) r.id = 't' + String(++n).padStart(4, '0');
    for (const k of ['cast', 'words', 'figures', 'figuresTold', 'notes', 'redone', 'redoneTold', 'told', 'retagged', 'chat', 'scenes', 'ideas', 'voiceModel']) delete c[k];
    // Scene pictures stay with the words they were made for. Words that come more than once are matched in their order.
    // Where it is not clear which one is meant, the picture waits until you place it.
    const last = c.rows.slice(-C.split(c.source).length);
    for (const v of c.views || []) {
      const [was, now] = [last, fresh.rows].map(rows => rows.filter(r => !r.break && r.source === v.text)), n = was.findIndex(r => r.id === v.line);
      v.line = (n < 0 ? now.length === 1 && now[0] : was.length === now.length && now[n])?.id || '';
    }
    Object.assign(c, {source: fresh.source, rows: [...gone, ...fresh.rows]});
    await S.put('books', b.id, b); typed.done(); d.shut(); go('cast');
  }, 'main'));
}
function chapterView() {
  if (!lines().length) return {title: book.title, more: chapterMenu, ...emptyView()};
  if (!isCast(chapter)) return {title: book.title, more: chapterMenu, ...setupView()};
  return {title: book.title, more: chapterMenu, tabs: PARTS, ...({cast: castView, script: scriptView, sounds: soundsView, listen: listenView}[route.tab] || castView)()};
}

// ---------- cast ----------
const nameList = list => list.map(x => x[0]).join(', ').replace(/, ([^,]*)$/, ' and $1');
// Moves the narration. `plan` holds who gets it, in which chapters, and the line ids when it is about one scene.
const planned = (x, plan) => plan.lines ? x.rows.filter(r => plan.lines.includes(r.id)) : x.rows;
function handOver(b, chapters, plan, keep) {
  const changed = [];
  let n = 0;
  for (const x of chapters) {
    const rows = C.retold(x.rows, planned(x, plan), plan.name);
    if (rows.length) { keepScript(x); keeping(b, rows, () => C.retell(rows, plan.name, keep)); changed.push(x); n += rows.length; }
    // Remembered for the next time AI works out who says what. After a change to one scene, several people may tell the chapter.
    x.told = plan.lines ? C.tellers(x.rows, x.rows, [...toldBy(b, x), plan.name]).map(y => y[0]) : [plan.name];
  }
  return {changed, n};
}
// The same with AI: it tells narration from speech where nothing marks it, and directs the lines that changed hands.
const SORTING = 'Telling narration from speech';
function tellNow(plan) {
  const on = book.chapters.filter(x => plan.chapters.includes(x.id)), open = x => C.unsorted(x.rows, planned(x, plan), plan.name);
  return work(on.some(x => open(x).length) ? SORTING : STEPS[2], async job => {
    const b = job.book, s = job.saved, notes = [];
    for (const x of on) await eachPart(job, SORTING, open(x), C.SPEAKERS, part => C.kindPrompt(b, x.rows, part), C.applyKinds, x);
    if (job.stopped) return s.changed ? 'Stopped. Finished parts are saved.' : 'Stopped. Nothing has changed hands yet.';
    const left = on.reduce((n, x) => n + open(x).length, 0), {changed} = handOver(b, on, plan, false);
    if (left) notes.push({text: `${count(left, 'line')} could not be told apart and stayed as they were`});
    s.changed = [...new Set([...s.changed || [], ...changed.map(x => x.id)])];
    await S.put('books', b.id, b); await keepPlace(job);
    for (const x of on) if (s.changed.includes(x.id)) notes.push(...await perform(job, false, plan.name, x));
    const back = on.filter(x => s.changed.includes(x.id));
    return {text: job.stopped ? 'Stopped. Finished parts are saved.' : back.length ? `${plan.name} now tells the story.` : `${plan.name} already reads all the narration here.`, notes, act: back.length > 0 && ['Undo', () => swapScript(b, ...back)]};
  }, {steps: [on.some(x => open(x).length) && SORTING, STEPS[2]], on, resume: {kind: 'tell', ...plan}});
}
// Gives the narration to one person: in a scene, the chapter or the whole book. Started from a line, it begins with the scene that line is in.
function tellSheet(row = null, first = {}) {
  if (locked()) return;
  const b = book, c = chapter, parts = scenes(c).filter(x => C.narration(c.rows, x).length), others = b.chapters.filter(x => x !== c && isCast(x) && C.narration(x.rows).length);
  const opening = x => { const s = C.unquote(x.find(r => !r.cut).source); return s.length > 32 ? s.slice(0, 30).trimEnd() + '…' : s; };
  const where = h('select', {onchange: () => { pick = null; paint(); }}, [['chapter', 'This whole chapter'], ...others.length ? [['book', 'Every chapter that has a cast']] : [], ...parts.length > 1 ? parts.map((x, i) => [i, `Scene ${i + 1}: ${opening(x)}`]) : []].map(([k, name]) => h('option', {value: k}, name)));
  if (row && parts.length > 1) where.value = String(parts.findIndex(x => x.includes(row)));
  const people = h('div', {className: 'group'}), info = h('p', {className: 'soft', role: 'status'});
  const go = btn('', () => change(false), 'main', 'spark'), only = btn('', () => change(true), 'wide'), chat = btn('Sort the lines in a chat app', () => { const at = where.value, name = pick; d.shut(); pasteSheet('sort', '', false, {list: unsure(name), done: () => tellSheet(row, {at, pick: name})}); }, 'quiet wide');
  let pick = first.pick || null;
  if (first.at) where.value = first.at;
  // Every chapter this touches, with the lines that change hands.
  const partOf = x => parts[where.value] || x.rows, some = () => where.value === 'book' ? [c, ...others] : [c];
  const moves = name => some().map(x => [x, C.retold(x.rows, partOf(x), name)]).filter(([, rows]) => rows.length);
  const unsure = name => some().map(x => [x, C.unsorted(x.rows, partOf(x), name)]).filter(([, rows]) => rows.length);
  const now = () => { const n = new Map(); for (const x of some()) for (const [name, k] of tellersOf(b, x, partOf(x))) n.set(name, (n.get(name) || 0) + k); return n; };
  function paint() {
    const has = now();
    pick ||= [...has].sort((x, y) => y[1] - x[1])[0]?.[0] || 'Narrator';
    people.replaceChildren(...b.roles.map(r => {
      const on = r.name === pick, small = [r.name === 'Narrator' && 'None of the characters', has.has(r.name) && `Reads ${count(has.get(r.name), 'line')} now`].filter(Boolean).join(' · ');
      const e = listRow(face(r.name, true), r.name, small, () => { pick = r.name; paint(); [...people.children].find(x => x.ariaPressed === 'true')?.focus(); }, on ? 'check' : '', on ? 'on' : '');
      e.ariaPressed = String(on);
      return e;
    }));
    const list = moves(pick), rows = list.flatMap(x => x[1]), paid = list.reduce((n, [, some]) => n + some.filter(r => recordedIn(b, r)).length, 0), aimed = rows.some(r => r.instructions), open = unsure(pick).length > 0;
    info.textContent = open ? `This text has no quotation marks. AI reads it, tells narration from speech, and gives the narration to ${pick}.` : !rows.length ? `${pick} already reads all the narration here.` : `${count(rows.length, 'line')} will go to ${pick}.${paid ? ` ${count(paid, 'recorded line')} would need recording again.` : ''}`;
    go.hidden = !open && !aimed; only.hidden = open || !rows.length; chat.hidden = !open;
    go.replaceChildren(icon('spark'), open ? 'Change with AI' : 'Change and direct');
    only.textContent = aimed ? 'Change and keep the directions' : 'Change';
    only.className = go.hidden ? 'main' : 'wide';
  }
  async function change(keep) {
    if (!keep && !await ready('writer', 'voice')) return;
    const all = some(), lines = parts[where.value]?.map(r => r.id) || null;
    if (all.some(x => locked(x))) return;
    const plan = {name: pick, chapters: all.map(x => x.id), lines};
    d.shut();
    if (!keep) return tellNow(plan);
    const {changed, n} = handOver(b, all, plan, true);
    await S.put('books', b.id, b); draw();
    say(`${plan.name} now reads ${count(n, 'more line')}.`, false, ['Undo', () => swapScript(b, ...changed)]);
  }
  const d = sheet('Who tells the story?', h('p', {className: 'soft'}, 'If a character tells it as “I”, choose them. They then read the narration as well as their own lines. What others say stays theirs, and you can go back to the script you have now.'),
    where.options.length > 1 && field('Where', where), people, btn('Add someone else', () => { d.shut(); editRole(); }, 'quiet wide', 'plus'), h('div', {className: 'foot'}, info, go, only, chat));
  paint();
}
function castView() {
  const silent = voiceless(book).length, tell = tellersOf(book, chapter), said = new Map();
  for (const r of lines()) said.set(r.role, (said.get(r.role) || 0) + 1);
  return {action: silent && voiceChoices().length ? ['Choose missing voices with AI', briefCast, 'spark'] : ['See the script', () => go('script')], body: [
    h('div', {className: 'head'}, h('h1', {}, 'Meet your cast'), h('p', {className: 'soft'}, silent ? jobIn(book, j => j.casting || j.chapter === chapter && ['prepare', 'cast', 'direct'].includes(j.kind)) ? 'Voices are chosen once it is clear who says what.' : `${silent} still need${silent > 1 ? '' : 's'} a voice.` : 'Tap a face to hear them, a voice to change it, or the frame to picture them.'), checkChip() && h('div', {className: 'tools'}, checkChip())),
    !tell.length && C.narration(chapter.rows).length > 0 && listRow(face('', true), 'Who tells the story?', 'Tap to choose who reads the narration', () => tellSheet(), 'next', 'card'),
    tell.length > 0 && listRow(face(tell[0][0], true), `Told by ${tell[0][0]}`, tell.length > 1 ? `${count(tell.slice(1).reduce((n, x) => n + x[1], 0), 'line')} of narration read by ${nameList(tell.slice(1))}. Tap to change it.` : 'Tap to change who reads the narration', () => tellSheet(), 'next', 'card'),
    h('div', {className: 'stack'}, book.roles.filter(r => !idle(book, r)).map(r => {
      const d = r.voice_id && (settings.voice.model || demo(r.voice_id)), who = personOf(r.name), n = said.get(r.name);
      return h('div', {className: 'role'},
        d ? h('button', {type: 'button', className: 'face ' + who, ariaLabel: `Hear ${voiceName(r.voice_id)}`, onclick: e => hearRole(r, e.currentTarget)}, looks(r.name), badge()) : face(r.name),
        h('span', {}, h('h2', {}, r.name), h('small', {}, n ? count(n, 'line') : 'Not in this chapter')),
        iconBtn('more', `Edit ${r.name}`, () => editRole(r)),
        r.notes && h('p', {className: 'soft'}, r.notes),
        h('span', {className: 'tools'}, h('button', {type: 'button', className: 'voice' + (r.voice_id ? '' : ' need'), onclick: () => pickVoice(r)}, r.voice_id ? voiceName(r.voice_id) : 'Choose a voice', icon('next')),
          iconBtn('image', r.look?.picture ? `Change the picture of ${r.name}` : `Make a picture of ${r.name}`, () => personStudio(r), 'icon look')));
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
  if (wordsLocked()) return;
  const d = sheet('Pronunciation'), inChapter = route.view === 'chapter';
  function fill() {
    const list = wordList();
    d.fill('Pronunciation', h('p', {className: 'soft'}, list.length ? 'Tap a word to change how it is said.' : 'Names, initials, numbers and words like “lead” that a voice could get wrong.'),
      list.length > 0 && h('div', {className: 'group'}, list.map(x => listRow(null, `${x.word} → ${P.readsIpa(settings.voice) && ipaOf(x) ? `/${ipaOf(x)}/` : x.say}`,
        [x.why, x.row ? `Only line ${lines().indexOf(x.row) + 1}` : inChapter ? x.rows.length ? count(x.rows.length, 'line') + ' here' : 'Not in this chapter' : count(x.all.length, 'line')].filter(Boolean).join(' · '), () => editWord(x, fill)))),
      inChapter && btn(chapter.words ? 'Check for tricky words again' : 'Find tricky words with AI', () => { d.shut(); brief('words', 'Find tricky words', 'AI looks for names, initials, numbers and other words a voice could get wrong.', autoWords); }, 'main', 'spark'),
      btn('Add a word', () => editWord(null, fill), 'wide', 'plus'));
  }
  fill();
}
// Exact sounds for a word, beside its respelling. Eleven v4 uses them, other voices use the respelling.
const ipaOf = x => (x.row || book).ipa?.[x.word] || '';
function setIpa(at, word, ipa) {
  const {[word]: _, ...rest} = at.ipa || {};
  if (ipa) rest[word] = ipa;
  if (Object.keys(rest).length) at.ipa = rest; else delete at.ipa;
}
function editWord(x, done) {
  const word = h('input', {value: x?.word || '', autocomplete: 'off', autocapitalize: 'none', placeholder: 'Siobhan'}), say = h('input', {value: x?.say || '', autocomplete: 'off', autocapitalize: 'none', placeholder: 'shivawn'});
  const exact = P.readsIpa(settings.voice), ipa = h('input', {value: x ? ipaOf(x) : '', autocomplete: 'off', autocapitalize: 'none', placeholder: 'ʃɪˈvɔːn'});
  const msg = h('p', {className: 'bad', role: 'alert'}), used = x ? x.all.filter(recorded).length : 0;
  const drop = () => {
    setIpa(x.row || book, x.word);
    if (x.row) { delete x.row.say[x.word]; if (!Object.keys(x.row.say).length) delete x.row.say; }
    else delete book.pronunciation[x.word];
  };
  const finish = async () => { await saveBook(); d.shut(); draw(); done(); };
  const d = sheet(x ? x.word : 'Add a word', x?.why && h('p', {className: 'soft'}, x.why), field('Written as', word), magic('Said as', say, 'Suggest how to say it', was => {
    const w = word.value.trim();
    if (!w) throw Error('Enter the word first.');
    return C.sayPrompt(book, w, x ? x.all : book.chapters.flatMap(c => C.speeches(c.rows)).filter(r => C.hasWord(r, w)), was);
  }, {read: C.readSay, busy: 'Working out how it is said', done: 'Suggested.'}), exact && magic('Exact sounds, in IPA (optional)', ipa, 'Suggest the exact sounds', () => {
    const w = word.value.trim();
    if (!w) throw Error('Enter the word first.');
    return C.ipaPrompt(w, say.value.trim(), x ? x.all : book.chapters.flatMap(c => C.speeches(c.rows)).filter(r => C.hasWord(r, w)));
  }, {read: C.readIpa, busy: 'Working out the sounds', done: 'Suggested.'}),
    h('p', {className: 'soft'}, 'Spell it the way it sounds, in small letters. For initials, put spaces between them: V H F.' + (exact ? ` ${modelName(settings.voice.model)} uses the exact sounds when there are any, and other voices use the respelling.` : '')),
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
    if (!w || !t) { msg.textContent = 'Fill in how it is written and how it is said.'; return false; }
    const sounds = exact ? C.cleanIpa(ipa.value) : x ? ipaOf(x) : '';
    if (exact && ipa.value.trim() && !sounds) { msg.textContent = 'The exact sounds can only hold phonetic letters and marks.'; return false; }
    if (x) drop();
    if (x?.row) { x.row.say = {...x.row.say, [w]: t}; if (x.why) x.row.why = {...x.row.why, [w]: x.why}; }
    else { book.pronunciation[w] = t; if (x?.why) book.why = {...book.why, [w]: x.why}; }
    setIpa(x?.row || book, w, sounds);
    return true;
  }
}
function editRole(r) {
  if (roleLocked(r)) return;
  const name = h('input', {value: r?.name || '', autocomplete: 'off'}), notes = h('textarea', {rows: 4, value: r?.notes || ''}), msg = h('p', {className: 'bad', role: 'alert'});
  const typed = keepTyping(['role', book.id, r?.name.replace(/\s+/g, '_') || ''].join(' '), r?.name || 'A new character', name, notes);
  const mine = r && chapter ? directed().find(([name]) => name === r.name)?.[1] : 0;
  const pic = h('div', {className: 'group'}), showPic = () => { if (r) pic.replaceChildren(listRow(face(r.name), r.look?.picture ? 'Change the picture' : 'Make a picture', 'See how they look, with AI or your own picture', () => personStudio(r, '', showPic)), ...mine ? [listRow(h('span', {className: 'face soft-fill'}, icon('spark')), 'Direct their lines again', `${count(mine, 'line')} in this chapter. Everyone else stays as they are.`, async () => { if (await keep()) directOne(r.name); })] : []); };
  showPic();
  const d = sheet(r ? 'Edit character' : 'Add a character', typed.card, r && pic, field('Name', name), magic('How they sound', notes, 'Improve this description', note => {
    if (!name.value.trim()) throw Error('Enter a name first.');
    // This chapter comes first, then the rest of the book.
    const rows = [chapter, ...book.chapters.filter(c => c !== chapter)].filter(Boolean).flatMap(c => C.speeches(c.rows)), v = demo(r?.voice_id);
    return C.rolePrompt(book, rows, r, name.value.trim(), v ? [v.name, v.sex, v.accent, v.note].filter(Boolean).join(', ') : '', note);
  }), msg,
    btn('Save', keep, 'main'),
    r && r.name !== 'Narrator' && btn('Remove character', async () => {
      if (!await ask(`Remove ${r.name}?`, 'Remove', 'Their lines will need a new speaker.')) return;
      const b = book;
      let at, theirs;
      // Nobody is removed while a picture of them is being paid for, and none can be started until they are gone.
      const gone = await navigator.locks.request('looks ' + b.id, async () => {
        await catchUp(b);
        return allLocks(r.look ? [personOfBook(b, r).slot] : [], async () => {
          at = b.roles.indexOf(r); theirs = b.chapters.flatMap(c => c.rows).filter(x => x.role === r.name);
          b.roles = b.roles.filter(x => x !== r);
          for (const x of theirs) x.role = null;
          await S.put('books', b.id, b);
          return true;
        });
      });
      if (!gone) { msg.textContent = `A picture of ${r.name} is being made. Remove them once that is done.`; return; }
      d.shut(); draw();
      say(`${r.name} removed.`, false, ['Undo', async () => {
        if (blocked(jobIn(b)) || b.roles.some(x => x.name === r.name)) return;
        b.roles.splice(at, 0, r);
        for (const x of theirs) x.role ??= r.name;
        await S.put('books', b.id, b); draw();
      }]);
    }, 'quiet wide bad'));
  async function keep() {
    const n = name.value.trim();
    if (!n || book.roles.some(x => x !== r && x.name.toLowerCase() === n.toLowerCase())) { msg.textContent = 'Use a name no one else has.'; return false; }
    if (r) {
      // Earlier takes and the script from before know people by name too.
      for (const c of book.chapters) for (const x of [...c.rows, ...c.rows.flatMap(y => y.takes || []), ...c.redone || [], ...c.notes || []]) if (x.role === r.name) x.role = n;
      for (const c of n === r.name ? [] : book.chapters) {
        if (c.chat?.by === r.name) c.chat.by = n;
        const {[onlyKey(r.name)]: own, ...rest} = c.guide || {};
        if (own != null) c.guide = {...rest, [onlyKey(n)]: own};
        for (const k of ['told', 'redoneTold']) if (c[k]) c[k] = c[k].map(y => y === r.name ? n : y);
        for (const v of c.views || []) if (v.who) v.who = v.who.map(y => y === r.name ? n : y);
      }
      Object.assign(r, {name: n, notes: notes.value.trim()});
    } else book.roles.push({name: n, notes: notes.value.trim(), voice_id: null});
    await saveBook(); typed.done(); d.shut(); draw();
    return true;
  }
}
// Puts a voice in the list, or changes one that is there.
async function keepVoice(v, x) {
  const home = P.voiceHome(v), one = {key: `${home} ${x.voice}`, home, made: v.base + ' ' + v.model, ...x}, was = settings.mine || [];
  settings.mine = was.some(y => y.key === one.key) ? was.map(y => y.key === one.key ? one : y) : [...was, one];
  try { await S.put('kv', 'settings', settings); } catch (e) { settings.mine = was; throw e; }
  return asVoice(one);
}
// Searches ElevenLabs' own library. Hearing a voice there plays its free clip. Resolves with the voice you saved, or null.
function librarySheet() {
  return new Promise(ok => {
    const v = settings.voice, d = sheet('Voice Library'), on = {...settings.library?.filters}, seen = new Map();
    let sort = P.LIBRARY_SORTS[settings.library?.sort] ? settings.library.sort : Object.keys(P.LIBRARY_SORTS)[0], done = null, pick = null, turn = 0, page = 0, wait;
    const find = h('input', {type: 'search', placeholder: 'One word, such as gravelly', ariaLabel: 'Search the Voice Library', autocapitalize: 'none', enterKeyHint: 'search', oninput: () => { clearTimeout(wait); wait = setTimeout(load, 600); }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(wait); find.blur(); load(); } }});
    const chips = h('div', {className: 'chips'}), info = h('p', {className: 'soft', role: 'status'}), list = h('div', {className: 'group long', hidden: true}), more = btn('Show more', () => load(true), 'even wide'), retry = btn('Try again', () => load(), 'even wide');
    const note = h('p', {className: 'soft', role: 'status'}), save = btn('', keep, 'main'), foot = h('div', {className: 'foot', hidden: true}, note, save);
    const named = (k, x) => P.LIBRARY_FILTERS[k][1].find(y => y[0] === x)?.[1] || x, toggle = (k, x) => { if (on[k] === x) delete on[k]; else on[k] = x; };
    const remember = () => { settings.library = {sort, filters: {...on}}; S.put('kv', 'settings', settings).catch(() => {}); };
    const changed = () => { remember(); bar(); load(); };
    function bar() {
      const chip = (k, x) => { const b = btn(named(k, x), () => { toggle(k, x); changed(); }, 'chip'); b.setAttribute('aria-pressed', on[k] === x); return b; }, n = Object.keys(on).length;
      const by = btn(P.LIBRARY_SORTS[sort], () => menu('Sort by', Object.entries(P.LIBRARY_SORTS).map(([k, name]) => [name, '', () => { sort = k; changed(); }, k === sort ? 'on' : ''])), 'chip drop');
      by.ariaLabel = `Sort by: ${P.LIBRARY_SORTS[sort]}`;
      chips.replaceChildren(by, btn(n ? `Filters · ${n}` : 'Filters', filters, 'chip', 'gear'), chip('gender', 'female'), chip('gender', 'male'), ...Object.entries(on).filter(([k, x]) => k !== 'gender' || x === 'neutral').map(([k, x]) => chip(k, x)));
    }
    function filters() {
      const f = sheet('Filters'), parts = h('div', {className: 'stack'}), was = JSON.stringify(on), clear = btn('Clear filters', () => { for (const k of Object.keys(on)) delete on[k]; paint(); }, 'quiet wide');
      const paint = () => {
        parts.replaceChildren(...Object.entries(P.LIBRARY_FILTERS).map(([k, [title, values]]) => h('section', {className: 'facet'}, h('h2', {}, title), h('div', {className: 'tools'}, values.map(([x, name]) => {
          const b = btn(name, () => { toggle(k, x); paint(); }, 'chip');
          b.setAttribute('aria-pressed', on[k] === x);
          return b;
        })))));
        clear.disabled = !Object.keys(on).length;
      };
      f.fill('Filters', parts, h('div', {className: 'foot'}, btn('Show voices', () => f.shut(), 'main'), clear));
      f.done = () => { if (JSON.stringify(on) !== was) changed(); };
      paint();
    }
    async function play(x, button) {
      if (voiceBtn === button && !voice.paused) return voice.pause();
      const kept = seen.get(x.id);
      if (kept.loading) return;
      kept.loading = true;
      try {
        kept.clip ||= new Blob([await P.previewClip(x.preview)], {type: 'audio/mpeg'});
        if (d.open && pick === x) { note.textContent = ''; hear(clip(kept.clip), button); }
      } catch (e) { if (d.open && pick === x) note.textContent = `The preview could not be loaded. ${e.message}`; }
      finally { kept.loading = false; }
    }
    const inList = id => voiceChoices().find(y => y.id === id);
    const row = x => {
      const has = inList(x.id), tone = x.sex === 'Female' ? 'p3' : x.sex === 'Male' ? 'p2' : 'p7';
      const own = h('span', {className: 'face ' + tone}, x.name[0].toUpperCase(), x.preview && badge());
      return h('button', {type: 'button', className: 'item', onclick: e => {
        const el = e.currentTarget;
        for (const o of list.querySelectorAll('.on')) { o.classList.remove('on'); o.removeAttribute('aria-current'); }
        el.classList.add('on'); el.setAttribute('aria-current', 'true');
        if (pick !== x) voice.pause();
        pick = x; foot.hidden = false; save.disabled = false; note.textContent = x.preview ? '' : 'This voice has no preview.';
        save.textContent = has ? `Use ${has.name} from your list` : `Save ${x.name}`;
        if (x.preview) play(x, own);
      }}, own, h('span', {className: 'grow'}, h('b', {}, x.name), h('small', {}, [x.sex, x.accent, x.age].filter(Boolean).join(' · ')), x.note && h('small', {className: 'brief'}, x.note), has && h('small', {className: 'why'}, icon('check'), 'In your list')));
    };
    async function keep() {
      const has = inList(pick.id);
      if (has) { done = has; return d.shut(); }
      save.disabled = true;
      try { done = await keepVoice(v, {voice: pick.id, name: pick.name, sex: pick.sex, age: pick.age, accent: pick.accent, note: pick.note}); d.shut(); }
      catch (e) { save.disabled = false; note.textContent = `The voice was not saved. ${whyNot(e)}`; }
    }
    // A slow answer to an earlier search is dropped.
    async function load(next = false) {
      const now = ++turn, at = next === true ? page + 1 : 0;
      retry.hidden = true; more.disabled = true;
      info.textContent = at ? 'Loading more voices' : 'Searching';
      try {
        const got = await P.searchLibrary(await needKey(P.LIBRARY), {search: find.value.trim(), sort, filters: on, page: at});
        if (now !== turn || !d.open) return;
        page = at;
        if (!at) { voice.pause(); seen.clear(); list.replaceChildren(); pick = null; foot.hidden = true; d.scrollTop = 0; }
        const fresh = got.voices.filter(x => !seen.has(x.id));
        for (const x of fresh) seen.set(x.id, {});
        list.append(...fresh.map(row));
        list.hidden = !seen.size;
        more.hidden = !got.more;
        info.textContent = seen.size ? `${count(Math.max(got.total, seen.size), 'voice').replace(/\d{4,}/, n => Number(n).toLocaleString('en'))}. Tap one to hear it for free.` : 'No voice matches. Use one word, or fewer filters.';
      } catch (e) { if (now === turn && d.open) { info.textContent = e.message; retry.hidden = false; more.hidden = true; } }
      finally { if (now === turn) more.disabled = false; }
    }
    more.hidden = retry.hidden = true;
    d.fill('Voice Library', h('p', {className: 'soft'}, 'Voices from ElevenLabs. Save one to cast it and let AI suggest it.'), find, chips, info, retry, list, more, foot);
    d.done = () => { clearTimeout(wait); turn++; voice.pause(); ok(done); };
    bar();
    load();
  });
}
// Adds a voice by its ID, or changes what you said about one. AI casting goes by these words, as it cannot hear. Resolves with the voice, or null.
function voiceSheet(id, x = null) {
  return new Promise(ok => {
    let done = null, sex = x?.sex || '';
    const v = settings.voice, title = x ? 'Edit voice' : 'Add a voice', d = sheet(title), msg = h('p', {className: 'bad', role: 'alert'});
    const code = h('input', {value: id, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'Paste it here'}), name = h('input', {value: x?.name || '', autocomplete: 'off', maxLength: 40, placeholder: 'What you call it'});
    const note = h('textarea', {value: x?.note || '', rows: 3, maxLength: 200, placeholder: 'Older Irish man, deep and gravelly, slow storyteller'});
    const kinds = h('div', {className: 'chips', role: 'group', ariaLabel: 'Kind of voice'}, ['Female', 'Male', 'Neutral'].map(k => {
      const b = btn(k, () => { sex = sex === k ? '' : k; for (const c of kinds.children) c.setAttribute('aria-pressed', c.textContent === sex); }, 'chip');
      b.setAttribute('aria-pressed', k === sex);
      return b;
    }));
    const save = btn('Save voice', async () => {
      const voiceId = x ? x.voice : code.value.trim(), called = name.value.trim(), listed = !x && voiceChoices().find(y => y.id === voiceId);
      if (!voiceId || !called) { msg.textContent = voiceId ? 'Give the voice a name.' : 'Paste the voice ID first.'; (voiceId ? name : code).focus(); return; }
      if (listed) { msg.textContent = `That voice is already in the list, as ${listed.name}.`; return; }
      save.disabled = true;
      try { done = await keepVoice(v, {...x, voice: voiceId, name: called, sex, note: note.value.trim().replace(/\s+/g, ' ')}); } catch (e) { save.disabled = false; msg.textContent = `The voice was not saved. ${whyNot(e)}`; return; }
      d.shut();
    }, 'main');
    const gone = x && btn('Remove voice', async () => {
      if (!await ask(`Remove ${x.name}?`, 'Remove', 'It leaves the list and AI casting. Characters who have it keep it, under its ID, and recordings stay.')) return;
      const star = starKey(x.voice);
      settings.mine = settings.mine.filter(y => y.key !== x.key);
      if (settings.stars) settings.stars = settings.stars.filter(k => k !== star);
      await S.put('kv', 'settings', settings);
      done = {gone: true}; d.shut();
    }, 'quiet wide bad');
    d.fill(title, x ? h('p', {className: 'soft code'}, 'Voice ID: ' + x.voice) : [h('p', {className: 'soft'}, `For ${chosenName('voice')} on ${serviceName(v.base)}.${P.ownVoicesOnly(v) ? ' It lists only its own voices for this model, so it may turn down other IDs.' : ''}`), field('Voice ID', code)],
      field('Name', name), h('div', {className: 'named'}, 'Kind of voice', kinds), field('How it sounds', note), h('p', {className: 'soft'}, 'AI reads this when it suggests voices. Mention age, accent and character.'), msg, save, gone);
    d.addEventListener('input', () => { msg.textContent = ''; });
    d.done = () => ok(done);
  });
}
async function pickVoice(role) {
  if (voiceLocked(role) || !await ready('voice')) return;
  await Promise.race([freshVoice(), new Promise(r => setTimeout(r, 2000))]);
  const listAll = () => { const all = voiceChoices(), named = new Set(all.map(v => v.id)); return [...all, ...(settings.voice.voices || []).filter(id => !named.has(id)).map(voiceInfo)]; };
  let items = listAll(), added = null;
  // A voice you just added comes first, then the one in use, what AI suggests, starred ones and the others you saved.
  const why = id => picksOf(role).find(p => p.id === id), rank = v => { const i = picksOf(role).findIndex(p => p.id === v.id); return v.id === added ? -1 : v.id === role.voice_id ? 0 : i >= 0 ? 1 + i : starred(v.id) ? 4 : v.saved ? 5 : 6; };
  let pick = role.voice_id;
  const d = sheet('Voice for ' + role.name), yes = btn('', () => use(pick), 'main'), note = h('p', {className: 'soft', role: 'status'});
  const use = async id => {
    const other = book.roles.find(r => r !== role && r.voice_id === id);
    if (other && !await ask(`${other.name} already has this voice`, 'Use it for both')) return;
    const b = book, was = role.voice_id, n = was === id ? 0 : b.chapters.flatMap(c => C.speeches(c.rows)).filter(r => r.role === role.name && recordedIn(b, r)).length;
    if (n && !await ask(`Change the voice of ${role.name}?`, 'Change the voice', `${count(n, 'recorded line')} would need recording again. If you go back to ${voiceName(was)}, the recordings you have come back too.`)) return;
    role.voice_id = id;
    settled(b);
    voice.pause();
    await saveBook(); d.shut(); draw();
    if (n) say(`${role.name} has a new voice.`, false, ['Undo', async () => { if (blocked(jobIn(b, j => plays(j, role)))) return; role.voice_id = was; await S.put('books', b.id, b); draw(); }]);
  };
  // Voices with a free preview can read the line too. The others always do.
  const tell = text => { note.textContent = text; }, read = btn('', () => hearVoice(pick, read, tell, role, true), 'even');
  const toHear = id => heard(id) ? 'Kept on your phone, free to play' : settings.voice.free ? 'Free to hear' : 'Costs a little to hear, once';
  const label = () => { yes.disabled = !pick; yes.textContent = pick ? `Use ${voiceName(pick)}` : 'Choose a voice'; read.hidden = !pick || !demo(pick) || !auditionLine(role); read.replaceChildren(icon('play'), `Hear ${pick ? voiceName(pick) : ''} read the line`); note.textContent = read.hidden ? '' : `The preview is free. The line: ${toHear(pick).replace(/^./, x => x.toLowerCase())}`; };
  const heard = id => { const x = audition(role, id); return x ? have.has(x.key) : samples.has(sampleKey(id)); };
  label();
  // The line everyone reads, and a way to choose another.
  const script = h('div', {}), theirs = () => book.chapters.flatMap(c => C.speeches(c.rows).filter(r => r.role === role.name).map(r => ({c, r})));
  const words = r => C.plainWords(r), showLine = () => {
    const r = auditionLine(role), t = r && words(r), many = theirs().length > 1;
    const text = t && (t.length > 160 ? t.slice(0, 150).trimEnd() + '…' : t);
    script.replaceChildren(...!r ? [] : [many ? listRow(icon('lines'), text, 'Audition line, from your story. Tap to change it.', chooseLine, 'next', 'card')
      : h('div', {className: 'item card'}, icon('lines'), h('span', {className: 'grow'}, h('b', {}, text), h('small', {}, 'Audition line, from your story')))]);
  };
  const chooseLine = () => {
    const s = sheet('Audition line');
    s.fill('Audition line', h('p', {className: 'soft'}, `Every voice you try for ${role.name} reads this line. A sentence or two with some feeling tells you most.`),
      searchList(theirs(), x => words(x.r), ({c, r}) => listRow(null, words(r), book.chapters.length > 1 ? c.name : '', async () => { voice.pause(); role.audition = {chapter: c.id, id: r.id}; await saveBook(); s.shut(); showLine(); label(); }, r === auditionLine(role) ? 'check' : null), 'Search their lines'));
  };
  showLine();
  // A voice ID someone typed before voices could be saved is filled in, so it only needs a name.
  const again = text => { items = listAll(); accents = accentsOf(); paint(); label(); tell(text); draw(); };
  const gained = x => {
    if (!x) return;
    pick = added = x.id;
    again(x.saved ? `${x.name} is saved, and AI can suggest it. Hear it once to check that ${serviceName(settings.voice.base)} can use it.` : '');
  };
  const own = btn('Add a voice by its ID', async () => gained(await voiceSheet(role.voice_id && !items.some(v => v.id === role.voice_id) ? role.voice_id : '')), items.length ? 'quiet wide' : 'main');
  // Only where the model takes any ElevenLabs voice.
  const seek = settings.voice.any && btn('Search ElevenLabs voices', async () => {
    voice.pause();
    try { await needKey(P.LIBRARY); } catch (e) { return tell(e.message); }
    gained(await librarySheet());
  }, 'even wide', 'search');
  const edit = async v => {
    const x = await voiceSheet(v.id, settings.mine.find(y => y.key === v.saved));
    if (!x) return;
    if (x.gone && pick === v.id) pick = role.voice_id;
    again(x.gone ? `${v.name} is no longer in the list.` : 'Saved.');
  };
  // Tapping a voice plays it and marks it, so you can listen your way down the list.
  const row = v => {
    const other = book.roles.find(r => r !== role && r.voice_id === v.id);
    const tone = v.sex === 'Female' ? 'p3' : v.sex === 'Male' ? 'p2' : 'p7';
    const star = iconBtn('star', `Star ${v.name}`, async () => { await toggleStar(v.id); star.setAttribute('aria-pressed', starred(v.id)); }, 'icon star');
    star.setAttribute('aria-pressed', starred(v.id));
    const price = !demo(v.id) && h('small', {}, toHear(v.id)), own = price && h('button', {type: 'button', className: 'face ' + tone, ariaLabel: `Hear ${v.name}`, onclick: async e => { await hearVoice(v.id, e.currentTarget, tell, role); price.textContent = toHear(v.id); }}, v.name[0].toUpperCase(), badge());
    return h('div', {className: 'pair'}, own, h('button', {type: 'button', className: 'item' + (v.id === pick ? ' on' : ''), onclick: e => {
      const el = e.currentTarget;
      d.querySelectorAll('.item.on').forEach(x => x.classList.remove('on'));
      el.classList.add('on');
      pick = v.id; label();
      if (heard(v.id)) hearVoice(v.id, own || el.querySelector('.face'), tell, role, true); else if (demo(v.id)) hear(demoSrc(v.id), el.querySelector('.face'));
    }}, demo(v.id) && h('span', {className: 'face ' + tone}, v.name[0].toUpperCase(), badge()),
    h('span', {className: 'grow'}, h('b', {}, v.name), h('small', {}, [v.sex, v.accent, v.age].filter(Boolean).join(' · ')), v.note && h('small', {className: 'brief'}, v.note), price, why(v.id) && h('small', {className: 'why'}, icon('spark'), why(v.id).why || 'Suggested by AI'), other && h('small', {}, `Used by ${other.name}`))), v.saved && iconBtn('more', `Edit ${v.name}`, () => edit(v), 'icon'), star);
  };
  const accentsOf = () => [...new Set(items.map(v => v.accent).filter(Boolean))];
  let accents = accentsOf();
  // Asks for this one character. Nothing is changed until you choose.
  const ask3 = btn('', () => held(async () => {
    if (!await ready('writer')) return;
    ask3.disabled = true; ask3.replaceChildren(icon('spark'), 'Reading their lines…'); tell('');
    // The voice in use and earlier suggestions make room for new ones, while there are enough others.
    const b = book, rows = linesAbout(b, chapter, [role.name]), fresh = voiceChoices().filter(v => v.id !== role.voice_id && !why(v.id)), as = {...role, voice_id: role.voice_id || '-', picks: null}, model = voiceModelKey(), ids = voiceIds();
    try {
      const reply = C.readCast(await askWriter(C.voicesPrompt(b, rows, [role.name], fresh.length > 5 ? fresh : voiceChoices(), starredIds()), null));
      // Another voice model was chosen in the meantime, so these mean nothing now.
      if (voiceModelKey() !== model) return;
      C.applyVoices({...b, roles: b.roles.map(r => r === role ? as : r)}, rows, reply, [role.name], ids, voiceName, model);
      if (as.picks) { role.picks = as.picks; await S.put('books', b.id, b); }
      if (!d.open) return;
      paint();
      if (!as.picks) tell('No suggestion fits. Try again, or choose one yourself.');
    } catch (e) { tell(e.message); } finally { ask3.disabled = false; ask3.replaceChildren(icon('spark'), picksOf(role).length ? 'Suggest others' : 'Suggest voices'); }
  }), 'even wide');
  ask3.replaceChildren(icon('spark'), picksOf(role).length ? 'Suggest others' : 'Suggest voices');
  const paint = () => { items.sort((a, b) => rank(a) - rank(b)); d.fill('Voice for ' + role.name, role.notes && h('p', {className: 'soft'}, role.notes), items.length > 0 && script, items.length > 3 && ask3, seek,
    items.length > 0 && searchList(items, v => [v.id, v.name, v.sex, v.accent, v.age, v.kind, v.note, v.saved && 'Saved', starred(v.id) && 'Starred', why(v.id) && 'Suggested'].filter(Boolean).join(' '), row, 'Search voices', [...picksOf(role).length ? ['Suggested'] : [], 'Starred', ...items.some(v => v.saved) ? ['Saved'] : [], ...items.some(v => v.sex) ? ['Female', 'Male', ...accents] : []]),
    own, items.length > 0 && h('div', {className: 'foot'}, note, read, yes)); };
  paint();
  const end = d.onclose;
  d.onclose = () => { voice.pause(); end(); setTimeout(auditioned); };
}

// ---------- script ----------
const show = (text, source) => { const can = tagSet(); return C.cutTags(text, source).map((x, i) => i % 2 ? h('span', {className: can.has(x) ? 'cue' : 'cue off'}, x.slice(1, -1)) : x); };
// What the script shows: everything, one speaker, or only lines that need something. Kept while you stay in the chapter.
let sift = {chapter: '', by: ''};
const TESTS = {problem: r => !!r.error || !r.role || !r.instructions, unrecorded: r => !recorded(r)};
async function hearLine(r, button) {
  const blob = await S.get('audio', P.takeKey(settings.voice, book, r));
  if (blob) hear(clip(blob), button);
}
let clipUrl = null;
const clip = blob => { if (clipUrl) URL.revokeObjectURL(clipUrl); return clipUrl = URL.createObjectURL(blob); };
function scriptView() {
  const all = lines(), ready = all.filter(r => r.role && r.instructions).length, done = ready === all.length, tricky = wordList().filter(x => x.rows.length).length, tagged = all.reduce((n, r) => n + C.tagCount(r), 0);
  if (sift.chapter !== chapter.id) sift = {chapter: chapter.id, by: ''};
  const n = {problem: all.filter(TESTS.problem).length, unrecorded: all.filter(TESTS.unrecorded).length}, said = new Map();
  for (const r of all) if (r.role) said.set(r.role, (said.get(r.role) || 0) + 1);
  if (sift.by && !(sift.by in TESTS ? n[sift.by] : said.has(sift.by.slice(1)))) sift.by = '';
  const by = sift.by, fits = r => !by || !r.break && (by in TESTS ? TESTS[by](r) : r.role === by.slice(1)), shown = chapter.rows.filter(r => !r.cut && fits(r));
  const showing = !by ? 'All lines' : by === 'problem' ? 'Problems' : by === 'unrecorded' ? 'Not recorded' : by.slice(1), show1 = (key, label, k) => [label, count(k, 'line'), () => { sift.by = key; draw(); scrollTo(0, 0); }, by === key ? 'on' : ''];
  const some = said.size > 1 || n.problem > 0 && done || n.unrecorded > 0 && n.unrecorded < all.length;
  const choose = () => menu('Show', [show1('', 'All lines', all.length), n.problem > 0 && done && show1('problem', 'Problems', n.problem), n.unrecorded > 0 && n.unrecorded < all.length && show1('unrecorded', 'Not recorded', n.unrecorded), ...said.size > 1 ? [...said].sort((a, b) => b[1] - a[1]).map(([name, k]) => show1('@' + name, name, k)) : []]);
  const tools = () => menu('Script tools', [['Pronunciation', tricky ? `${count(tricky, 'word')} respelled in this chapter` : 'Names, initials and words a voice could get wrong', editWords],
    ['Scene pictures', chapter.views?.length ? count(chapter.views.length, 'scene') : 'Paint moments of this chapter', scenesSheet],
    done && tagSet().size > 0 && ['Tags', tagged ? `${tagSet().open ? count(tagged, 'tag') : count(tagged, 'sigh, laugh or whisper', 'sighs, laughs and whispers')} in the script` : tagSet().effects ? 'Tone, sighs, laughs and sounds the voice makes' : 'Sighs, laughs, whispers and changes of tone', tagSheet]]);
  // Each scene opens with the sound under it.
  const beds = new Map(), starts = new Map();
  if (!by) for (const scene of scenes(chapter)) { const x = bedOf(chapter, scene); if (x) { starts.set(scene, scene[0]); beds.set(scene[0], {scene, x}); } }
  const {at: shots} = by ? {at: new Map()} : viewsAlong(chapter);
  let last;
  return {action: done ? recordAction() : [ready ? 'Continue directing' : 'Direct with AI', () => brief('direct', ready ? 'Continue directing' : 'Direct the script', ready ? `AI works on the ${count(all.length - ready, 'line')} still to do.` : 'AI works out who says each line and how.', () => autoDirect()), 'spark'], body: [
    h('div', {className: 'head'}, h('div', {className: 'between'}, h('h1', {}, 'The script'), btn('Tools', tools, 'chip', 'gear')), h('p', {className: 'soft'}, done ? 'Tap any line to change who says it and how.' : `${ready} of ${count(all.length, 'line')} ready.`),
      h('div', {className: 'tools'}, checkChip(), done && otherVoice(chapter) && btn(`Directed for ${chapter.voiceModel.name}`, fitScript, 'chip note', 'spark'), some && btn(showing, choose, 'chip drop' + (by ? ' lit' : '')), by[0] === '@' && directed().some(([name]) => name === by.slice(1)) && btn('Direct again', () => directOne(by.slice(1)), 'chip', 'spark'))),
    h('div', {className: 'page'}, shown.map((r, i) => {
      if (r.break && (!i || shown[i - 1].break)) return null;
      if (r.break) { last = null; return h('p', {className: 'break'}, '•••'); }
      const under = !by && beds.get(r), scene = under && r === starts.get(under.scene) && h('p', {className: 'cue sound under'}, icon('note'), soundName(under.x));
      const ok = recorded(r), state = r.error ? 'Problem' : !ok && (!r.role || !r.instructions) ? 'To direct' : '', again = !by && last === r.role && !state;
      last = r.role;
      const line = h('button', {type: 'button', className: 'line', onclick: () => openLine(r)},
        !again && h('span', {className: 'who ' + (r.role ? personOf(r.role) : 'none')}, r.role || 'Who says this?', state && h('span', {className: 'state' + (r.error ? ' bad' : '')}, state)),
        show(r.text != null && C.isSpeech(r) ? r.source[0] + r.text + r.source.at(-1) : r.text ?? r.source, r.source), r.fx && h('span', {className: 'cue sound'}, icon('note'), soundName(r.fx)));
      const seen = (shots.get(r.id) || []).map(v => h('button', {type: 'button', className: 'shot', ariaLabel: `Scene picture: ${sceneName(chapter, v)}`, onclick: () => openScene(v)}, shot(v.file)));
      return [scene, ...seen, h('div', {className: 'said'}, line, ok && iconBtn('play', 'Play this line', e => hearLine(r, e.currentTarget), 'icon hear'))];
    }).flat())]};
}
// Deleting hides a line from the script, the recording and the AI. Its place and any recording are kept.
async function cutLines(rows, cut) {
  if (locked()) return;
  const c = chapter;
  for (const r of rows) if (cut) r.cut = true; else delete r.cut;
  await saveBook(); draw();
  say(cut ? 'Line deleted.' : rows.length > 1 ? `${count(rows.length, 'line')} brought back.` : 'Line brought back.', false, cut && ['Undo', () => { if (chapter === c) cutLines(rows, false); }]);
}
function deletedLines() {
  const gone = chapter.rows.filter(r => r.cut), d = sheet('Deleted lines');
  const back = rows => () => { d.shut(); cutLines(rows, false); };
  d.fill('Deleted lines', h('p', {className: 'soft'}, 'Tap a line to put it back where it was.'),
    h('div', {className: 'group'}, gone.map(r => listRow(null, C.plainWords(r), r.role || 'No speaker yet', back([r]), 'plus'))),
    gone.length > 1 && btn('Bring them all back', back(gone), 'wide'));
}
// A text box with a wand that improves what you wrote, or writes it for you when it is empty. `read` takes the new text from the reply.
const plainText = max => got => C.stripTags(String(got.values().next().value.instructions || '')).trim().slice(0, max);
function magic(label, input, name, request, {read = plainText(1000), busy = '', done = 'Improved.'} = {}) {
  const note = h('p', {className: 'soft', role: 'status', hidden: true});
  const wand = iconBtn('wand', name, async () => {
    if (input.readOnly) return;
    const was = input.value;
    let asked;
    try { asked = request(was.trim()); } catch (e) { note.hidden = false; note.textContent = e.message; return; }
    if (!await ready('writer')) return;
    wand.disabled = input.readOnly = true;
    startHum();
    wand.classList.add('busy');
    note.hidden = false;
    note.textContent = busy || was.trim() ? busy || 'Improving what you wrote' : 'Writing a suggestion';
    try {
      const better = read(C.readLines(await askWriter(asked, null)));
      if (!better) throw Error('Nothing useful came back. Try again.');
      // Changes count the same as typing.
      const put = x => { input.value = x; for (const e of ['input', 'change']) input.dispatchEvent(new Event(e)); };
      put(better);
      note.replaceChildren(done + ' ', btn('Undo', () => { put(was); note.hidden = true; }, 'quiet'));
    } catch (e) { note.textContent = e.message; }
    stopHum();
    wand.classList.remove('busy');
    wand.disabled = input.readOnly = false;
  }, 'icon wand');
  return [h('div', {className: 'magic'}, field(label, input), wand), note];
}
// Earlier takes that would still be right for this line, given the voices and pronunciation in use now.
async function takesOf(r, key) {
  return (r.takes || []).filter(t => t.key !== key && have.has(t.key) && P.takeKey(settings.voice, book, putBack({...r}, t)) === t.key);
}
function putBack(r, t) {
  Object.assign(r, {version: t.version, role: t.role, instructions: t.instructions});
  if (t.text == null) delete r.text; else r.text = t.text;
  if (t.say) r.say = {...t.say}; else delete r.say;
  if (t.ipa) r.ipa = {...t.ipa}; else delete r.ipa;
  return r;
}
function takeList(r, now, others, again) {
  const list = [...now ? [now] : [], ...others].sort((a, b) => a.version - b.version);
  const play = t => { const b = h('button', {type: 'button', className: 'face take', ariaLabel: `Play take ${list.indexOf(t) + 1}`, onclick: async e => { const el = e.currentTarget, blob = await S.get('audio', t.key); if (blob) hear(clip(blob), el); }}, icon('play')); return b; };
  return [h('h2', {}, now ? 'Compare takes' : 'Earlier takes'), h('div', {className: 'group'}, list.map((t, i) => h('div', {className: 'item'}, play(t), h('span', {className: 'grow'}, h('b', {}, `Take ${i + 1}`), h('small', {}, t === now ? 'In use' : (now ? t.instructions !== now.instructions ? 'Different direction' : t.text !== now.text ? 'Different words or tags' : '' : t.instructions))),
    t === now ? icon('check') : btn('Use', async () => {
      if (now && !r.takes.some(x => x.key === now.key)) r.takes.push(now);
      putBack(r, t);
      r.takes = r.takes.filter(x => x.key !== t.key);
      delete r.error;
      await saveBook(); draw(); again();
    }, 'chip')))),
  now && btn('Keep only the one in use', async () => {
    if (!await ask(`Delete ${count(others.length, 'other take')}?`, 'Delete', 'Getting them back would mean paying to record again.')) return;
    const used = new Set(books.flatMap(b => b.chapters.flatMap(c => c.rows.filter(x => x !== r).flatMap(x => takeKeys(b, x)))));
    for (const t of others) if (!used.has(t.key) && have.delete(t.key)) await S.del('audio', t.key);
    r.takes = r.takes.filter(t => !others.includes(t));
    if (!r.takes.length) delete r.takes;
    await saveBook(); again();
  }, 'quiet wide')];
}
async function openLine(r) {
  if (locked()) return;
  const b = book, c = chapter;
  const key = r.role && P.takeKey(settings.voice, book, r), blob = key && await S.get('audio', key);
  const all = lines(), at = all.indexOf(r), said = C.wordsIn(r, book.pronunciation);
  let who = r.role;
  const people = h('div', {className: 'chips', role: 'group', ariaLabel: 'Speaker'}, book.roles.map(x => h('button', {type: 'button', className: 'chip', ariaPressed: String(x.name === who), onclick: e => {
    who = x.name;
    for (const p of people.children) p.setAttribute('aria-pressed', p === e.currentTarget);
  }}, face(x.name, true), x.name)));
  const how = h('textarea', {rows: 3, maxLength: 1000, value: r.instructions}), words = h('textarea', {rows: 2, className: 'words', value: r.text ?? C.unquote(r.source)});
  // The tag wand works on the line as it stands in the boxes. Only tags are added, never words.
  let draft;
  const tagging = () => draft = {...r, role: who, text: words.value.trim() || C.unquote(r.source), instructions: how.value.trim()};
  const slider = (label, value, min, max, step, text) => {
    const out = h('span', {}, text(value)), input = h('input', {type: 'range', min, max, step, value, oninput: e => { out.textContent = text(+e.target.value); }});
    return [h('label', {}, h('span', {className: 'between'}, label, out), input), input];
  };
  // Before a new scene the silence belongs to the scene change, so that is the one to set.
  const hold = C.pauses(chapter.rows).get(r) || r, rest = hold.gap_ms ?? 1100;
  const [gapField, gap] = slider(hold === r ? 'Pause after' : 'Pause before the next scene', rest, 0, Math.max(C.LONGEST, rest), 10, v => (v / 1000).toFixed(2) + ' s');
  const [dbField, db] = slider('Volume', r.gain_db, -12, 6, 1, v => (v > 0 ? '+' : '') + v + ' dB');
  // What this sheet says about the recording. Another tab may make one while it is open.
  const shownKey = P.takeKey(settings.voice, b, r), shown = have.has(shownKey);
  const typed = keepTyping(['line', b.id, c.id, r.id].join(' '), `Line ${at + 1}`, words, how);
  // Only what you changed here is written, as the line may have changed in another tab.
  const first = {who, words: words.value, how: how.value, gap: gap.value, db: db.value};
  let owed = false;
  const save = async () => {
    const now = {who, words: words.value, how: how.value, gap: gap.value, db: db.value}, before = JSON.stringify([r, hold]);
    if (now.who !== first.who) { r.who = !!who; r.role = who || null; }
    if (now.how !== first.how) r.instructions = how.value.trim();
    if (now.words !== first.words) {
      const t = C.tidyTags(words.value.trim(), r.source);
      if (!t || t === C.unquote(r.source)) delete r.text; else r.text = t;
      C.noteFree(r, tagSet());
    }
    if (now.gap !== first.gap) hold.gap_ms = +gap.value;
    if (now.db !== first.db) r.gain_db = +db.value;
    keepTake();
    // Until it is really saved, the next try saves it again.
    if (JSON.stringify([r, hold]) !== before) owed = true;
    if (owed) { delete r.error; await S.put('books', b.id, b); owed = false; draw(); }
    Object.assign(first, now);
    typed.done();
  };
  const url = blob && URL.createObjectURL(blob), was = blob && {key, version: r.version, role: r.role, text: r.text ?? null, instructions: r.instructions, say: r.say ? {...r.say} : null, ...r.ipa && {ipa: {...r.ipa}}};
  // Before a recorded line changes, the take it had is noted down, so you can go back to it.
  const keepTake = () => { if (was && P.takeKey(settings.voice, book, r) !== key && !r.takes?.some(t => t.key === key)) r.takes = [...r.takes || [], was]; };
  const others = await takesOf(r, key), view = c.views?.find(v => rowOf(c, v) === r);
  const d = sheet(`Line ${at + 1} of ${all.length}`, typed.card,
    r.error && h('p', {className: 'bad'}, r.error),
    r.link && h('div', {className: 'row'}, h('a', {href: r.link, target: '_blank', rel: 'noopener noreferrer', className: 'button'}, 'Download take'),
      filePick('Add that file', 'audio/*', async f => {
        try { const buf = await f.arrayBuffer(); await A.decode(buf.slice(0)); await keep(r, key, buf); await saveBook(); d.shut(); draw(); }
        catch (x) { d.shut(); say(x.message, true); }
      })),
    people, tagSet().size ? magic('Words', words, 'Add tags to this line', () => C.tagPrompt(book, chapter.rows.map(x => x === r ? tagging() : x), [draft], tagSet(), false), {busy: 'Finding the right tags', done: 'Tags added.', read: got => {
      const had = C.tagCount(draft);
      C.applyTags([draft], got, tagSet(), false);
      if (C.tagCount(draft) <= had) throw Error('This line is fine without more tags.');
      return draft.text;
    }}) : field('Words', words), tagSet().open && h('p', {className: 'soft'}, tagSet().effects ? 'Put a direction or a sound in brackets where it belongs, like [barely a whisper] or [door slams]. The voice makes both.' : 'Put a direction in brackets where it belongs, in your own words, like [barely a whisper].'), said.length > 0 && h('p', {className: 'soft'}, 'Said as: ' + said.map(([w, s]) => `${w} → ${s}`).join(', ')), magic('How to say it', how, 'Improve this direction', note => C.polishPrompt(book, chapter.rows, r, who, words.value.trim(), note, tagSet())),
    undirectable(settings.voice) && h('p', {className: 'soft'}, `${modelName(settings.voice.model)} hears only the words${tagSet().size ? ' and tags. The wand on the words turns this direction into tags.' : ', not this direction.'}`),
    C.narration(c.rows).includes(r) && listRow(icon('cast'), 'Who tells the story', 'Give all the narration to someone else at once', () => { d.shut(); tellSheet(r); }, 'next', 'card'),
    listRow(icon('note'), 'Sound after this line', soundName(r.fx), () => { d.shut(); effectSheet(r); }, 'next', 'card'),
    listRow(icon('image'), 'Picture of this moment', view ? sceneName(c, view) : 'Shows while you listen, from this line on', () => { d.shut(); paintLine(r); }, 'next', 'card'),
    h('details', {}, h('summary', {}, 'Pause and volume'), gapField, dbField),
    others.length > 0 && takeList(r, was, others, () => { d.shut(); openLine(r); }),
    all.length > 1 && btn('Delete line', async () => { await save(); d.shut(); await cutLines([r], true); }, 'quiet wide bad', 'bin'),
    h('div', {className: 'foot row'}, iconBtn('back', 'Previous', async () => { d.shut(); openLine(all[at - 1]); }), blob && iconBtn('play', 'Play', e => hear(url, e.currentTarget), 'icon soft-fill'),
      btn(blob ? 'Record again' : 'Record this line', async () => {
        await save();
        if (!r.role) return ask('Choose who says this line first', 'OK');
        const k = P.takeKey(settings.voice, book, r), had = k === shownKey ? shown : have.has(k);
        await catchUp(b);
        if (!had && have.has(k)) { settled(b); await saveBook(); d.shut(); draw(); return say('This line was already recorded in another tab.'); }
        // A new take needs a number that was never bought, also when that take was deleted since.
        const again = had && have.has(k), dead = async () => { const k = P.takeKey(settings.voice, book, r); return have.has(k) || (await S.get('jobs', k))?.state === 'succeeded'; };
        if (again) { r.version = Math.max(r.version, ...(r.takes || []).map(t => t.version)) + 1; while (await dead()) r.version++; }
        keepTake();
        await saveBook();
        d.shut();
        const ran = await record([r]);
        // No new take came of it, so the line keeps the one it had.
        if (again && was && !recorded(r) && r.takes?.some(t => t.key === key)) { putBack(r, was); r.takes = r.takes.filter(t => t.key !== key); if (!r.takes.length) delete r.takes; delete r.error; await saveBook(); draw(); }
        if (ran && watching(ran) && recorded(r)) openLine(r);
      }, 'main'), iconBtn('next', 'Next', async () => { d.shut(); openLine(all[at + 1]); })));
  const [prev, next] = ['Previous', 'Next'].map(x => d.querySelector(`.foot [aria-label=${x}]`));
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
// Requests that left the phone with no answer. Only SpicyAPI can say what became of one, and only for a day.
const lost = j => j.sent || j.lost || j.pending && !j.taskId && Date.now() - j.at > 23 * 3600e3;
const unsure = (jobs, v) => {
  const n = jobs.filter(j => lost(j) && !j.link).length, name = serviceName(v.base);
  return n > 0 && h('p', {className: 'bad'}, `${n > 1 || jobs.length > 1 ? `${count(n, 'line')} of these ${n > 1 ? 'were' : 'was'}` : 'This was'} sent before and the answer never arrived. ${name} may have charged for ${n > 1 ? 'them' : 'it'} then, and would charge again.`);
};
const settle = async (k, job) => { if (job.sent || job.link) await S.del('jobs', k); };
// What a recording or an audition cost: the receipt, or the listed price.
const voiceCost = (v, job, req) => v.type === 'spicy' ? paidFor(job) : v.free ? 0 : v.rate || v.flat ? P.estimate(v, req) : null;
// Nothing waits for a price. The only question is about lines that may have been paid for already.
// `after` runs on the same working screen, so recording flows straight into the finished chapter.
const record = async (rows, after, sample) => await ready('voice') && work('Recording', async job => {
  await freshVoice();
  const v = settings.voice, b = job.book, bad = C.problems(b, rows);
  if (bad.length) throw Object.assign(Error(bad.length > 1 ? 'Some things are needed before recording.' : bad[0].text + ' before recording.'), {notes: bad});
  const key = await needKey(v.base);
  job.rows = new Set(rows);
  const todo = [], seen = new Set(), flying = async () => (await navigator.locks.query()).held.map(x => x.name), before = await flying();
  // What another tab recorded or deleted in the meantime is not bought here.
  for (const r of rows.filter(r => !r.cut && job.chapter.rows.includes(r))) {
    const k = P.takeKey(v, b, r);
    if (!have.has(k) && !seen.has(k)) { seen.add(k); todo.push({r, k, req: P.takeRequest(v, b, r), job: await S.get('jobs', k) || {}}); }
  }
  if (!todo.length) { if (settled(b)) await S.put('books', b.id, b); return after ? await after(job) : 'These lines are already recorded.'; }
  const store = t => j => S.put('jobs', t.k, j);
  // A line another chapter or an audition is waiting for right now is not lost. Its turn comes once the answer is there.
  const waiting = new Set([...before, ...await flying()]);
  for (const t of todo) if (waiting.has('take ' + t.k)) t.job = {};
  const again = unsure(todo.map(t => t.job), v);
  if (again && !await ask(todo.length > 1 ? 'Record these lines again?' : 'Record this line again?', 'Record', '', [again])) { job.stopped = true; return 'Nothing was bought.'; }
  let done = 0, failed = 0, fatal = null;
  const cost = t => addCost(b, job.chapter, {voice: voiceCost(v, t.job, t.req), takes: 1});
  stage(job, 'Recording', `${todo[0].r.role}: ${todo[0].r.source}`, 0, todo.length);
  // The same words in the same voice may be in another chapter that is being recorded, or in an audition. They are bought once.
  await each(todo, 3, t => navigator.locks.request('take ' + t.k, {signal: job.halt.signal}, async () => {
    if (job.stopped || fatal) return;
    try {
      if (await S.get('audio', t.k)) { have.add(t.k); delete t.r.error; delete t.r.link; }
      else {
        const now = await S.get('jobs', t.k) || {};
        if (lost(now) && !now.link && !lost(t.job)) throw Error('This line was sent and the answer never arrived. Tap record to decide whether to send it again.');
        t.job = now;
        const buf = await paying(v, () => P.render(v, key, t.req, t.job, store(t)), job);
        await A.decode(buf.slice(0));
        await keep(t.r, t.k, buf);
        await settle(t.k, t.job);
        await cost(t);
      }
      done++;
    } catch (e) {
      if (e.halted) return;
      failed++;
      t.r.error = e.message;
      if (e.link) t.r.link = e.link;
      if (e.fatal) fatal = e;
    }
    if (!job.stopped) stage(job, 'Recording', `${t.r.role}: ${t.r.source}`, done + failed, todo.length);
  }).catch(e => { if (!job.stopped || e.name !== 'AbortError') throw e; }));
  await S.put('books', b.id, b);
  if (fatal) throw fatal;
  if (job.stopped) return `Stopped with ${done} recorded. Tap record to continue.`;
  if (failed) throw Error(`${done} recorded, ${failed} had a problem. Tap record to try again.`);
  return after ? await after(job) : '';
}, {steps: ['Recording', after && 'Putting it together'], resume: after ? {kind: 'record', sample: !!sample} : {kind: 'line', id: rows[0].id}});

// ---------- background sound and effects ----------
// A sound is {kind, db} or, for a file of your own, {file, name, db}. The chapter has one, and any scene can have its own.
const scenes = c => {
  const out = [];
  let open = true;
  for (const r of c.rows) { if (r.cut) continue; if (r.break) { open = true; continue; } if (open) out.push([]); open = false; out.at(-1).push(r); }
  return out;
};
// A scene is known by its lines, so deleting its first line does not lose the choice.
const sceneKey = (c, scene) => scene.find(r => c.scenes && Object.hasOwn(c.scenes, r.id))?.id;
const bedOf = (c, scene) => { const k = sceneKey(c, scene), x = k ? c.scenes[k] : c.bed; return x || null; };
const bedsOf = c => new Map(scenes(c).flatMap(scene => { const x = bedOf(c, scene); return scene.map(r => [r, x]); }));
// A sound renamed under Your sounds goes by its new name everywhere.
const soundName = x => x ? x.file && shelf.find(y => y.file === x.file)?.name || x.name || B.BEDS[x.kind]?.[0] || B.EFFECTS[x.kind] || 'Your sound' : 'None';
let heard = new Map();
async function soundOf(x, effect) {
  if (!x) return null;
  const id = JSON.stringify([x.kind || x.file, !!effect]);
  if (!heard.has(id)) {
    if (heard.size > 9) heard = new Map();
    let data;
    if (x.file) {
      const blob = await S.get('audio', x.file);
      // A missing file costs the sound, never the chapter.
      if (!blob) return null;
      data = await A.samples(blob);
      data = effect ? B.peak(data.slice(0, 24000 * 60)) : B.loop(data);
    } else data = effect ? B.effect(x.kind) : B.bed(x.kind);
    heard.set(id, data);
  }
  const data = heard.get(id);
  return {id: id + x.db, data, db: x.db, wait: data.length <= 24000 * 7};
}
const soundKeys = b => b.chapters.flatMap(c => [c.bed, ...Object.values(c.scenes || {}), ...c.rows.map(r => r.fx)]).map(x => x?.file).filter(Boolean);
async function ownSound(f, effect) {
  if (f.size > 60e6) throw Error('Choose a sound file under 60 MB.');
  const blob = new Blob([await f.arrayBuffer()], {type: f.type}), x = await A.samples(blob).catch(() => { throw Error('That sound could not be opened.'); });
  if (x.length < 2400) throw Error('That sound is too short.');
  const got = await shelve(blob, f.name.replace(/\.[^.]+$/, '').slice(0, 60), effect);
  K.finished();
  return got;
}
// Your own and made sounds, for use in any book.
let shelf = [];
async function shelve(blob, name, effect, text) {
  const file = 'sound ' + crypto.randomUUID();
  await S.put('audio', file, blob);
  have.add(file);
  shelf.unshift({file, name, effect, text});
  await S.put('kv', 'sounds', shelf);
  return {file, name, db: effect ? -6 : -20};
}
// What a restored backup brings back is known only from the books that use it.
function shelfOf(effect) {
  const all = new Map(shelf.filter(x => x.effect === effect && have.has(x.file)).map(x => [x.file, x.name]));
  for (const c of books.flatMap(b => b.chapters)) for (const x of effect ? c.rows.map(r => r.fx) : [c.bed, ...Object.values(c.scenes || {})]) if (x?.file && have.has(x.file) && !all.has(x.file)) all.set(x.file, x.name);
  return [...all].map(([file, name]) => ({file, name}));
}

const allSounds = effect => shelfOf(effect).map(x => ({...x, effect, text: shelf.find(y => y.file === x.file)?.text}));
const everySound = () => [...allSounds(false), ...allSounds(true)];
const usedIn = file => books.flatMap(b => b.chapters.filter(c => soundKeys({chapters: [c]}).includes(file)).map(c => ({b, c})));
// Every sound you made or added, from all books: make, listen, rename, save or delete. It needs no book.
function shelfView() {
  const where = x => { const at = usedIn(x.file); return !at.length ? 'Not used yet' : at.length > 1 ? `Used in ${count(at.length, 'chapter')}` : `Used in ${at[0].c.name}, ${at[0].b.title}`; };
  const row = x => { const el = h('div', {className: 'pair'}, listRow(h('span', {className: 'face ' + (x.effect ? 'p3' : 'p2')}, icon('play')), x.name, '', async e => {
    const lead = e.currentTarget.querySelector('.face'), blob = await S.get('audio', x.file);
    if (blob) hear(clip(blob), lead); else say('This sound is no longer on your phone.', true);
  }, null), iconBtn('more', `Options for ${x.name}`, () => menu(x.name, [
    x.text && ['Make another like it', 'Start from the same words', () => makeSheet(x.effect, x.text)],
    ['Rename', '', async () => {
      const name = (await askText('Name of the sound', x.name, {maxLength: 60}))?.trim();
      if (!name) return;
      const own = shelf.find(y => y.file === x.file);
      if (own) own.name = name; else shelf.push({file: x.file, name, effect: x.effect});
      await S.put('kv', 'sounds', shelf);
      draw();
    }],
    ['Save to Downloads', 'As an audio file', async () => { const blob = await S.get('audio', x.file); if (blob) saveFile(blob, fileName(x.name) + await K.kindOf(blob)); }],
    ['Delete', '', () => remove(x), 'bad']]))), text = el.querySelector('.grow');
    if (x.text && x.text !== x.name) text.append(h('small', {}, x.text));
    text.append(h('small', {}, where(x)));
    return el;
  };
  async function remove(x) {
    const at = usedIn(x.file);
    // Chapters that use it, and ones where it is about to be added.
    if ([...at.map(y => y.c), ...[...jobs].map(j => j.chapter).filter(c => c?.ideas?.some(y => y.file === x.file))].some(c => locked(c)) || !await ask(`Delete “${x.name}”?`, 'Delete sound', at.length ? `It is used in ${count(at.length, 'chapter')} and will be taken out there. The audio is put together again for free.` : 'No chapter uses it.')) return;
    const is = y => y?.file === x.file;
    for (const {b, c} of at) {
      if (is(c.bed)) delete c.bed;
      for (const k of Object.keys(c.scenes || {})) if (is(c.scenes[k])) c.scenes[k] = null;
      for (const r of c.rows) if (is(r.fx)) delete r.fx;
      await S.put('books', b.id, b);
    }
    voice.pause();
    shelf = shelf.filter(y => !is(y));
    await S.put('kv', 'sounds', shelf);
    await S.del('audio', x.file);
    have.delete(x.file);
    draw();
  }
  const add = filePick('Add a file', 'audio/*', f => menu('Use it as', [false, true].map(effect => [effect ? 'An effect' : 'A background', effect ? 'Heard once, right after a line' : 'Plays softly under the voices', async () => {
    try { await ownSound(f, effect); draw(); } catch (e) { say(e.message, true); }
  }])), 'button chip', 'file');
  const part = (title, list) => list.length > 0 && h('div', {className: 'stack'}, h('h2', {}, title), h('div', {className: 'group'}, list.map(row))), any = everySound().length, spent = spentOf(loose.spent);
  const idea = (name, text, effect) => listRow(h('span', {className: 'face ' + (effect ? 'p3' : 'p2')}, icon('wand')), name, effect ? 'Effect' : 'Background', () => makeSheet(effect, text));
  return {tabs: HOME, action: ['Make a sound', () => makeSheet(false), 'wand'], body: [
    h('div', {className: 'head'}, h('div', {className: 'between'}, h('h1', {}, 'Your sounds'), add), h('p', {className: 'soft'}, any ? 'Tap one to hear it. They are ready in the Sounds tab of every chapter.' : 'Describe a sound and AI makes it. Use it in any book, whenever you need it.')),
    !any && h('div', {className: 'stack'}, h('h2', {}, 'Try one of these'), h('div', {className: 'group'}, idea('Rain on a tin roof', 'Steady rain on a tin roof, heard from inside', false), idea('Crackling fire', 'A log fire crackling quietly in a stone fireplace, close by', false), idea('Creaking gate', 'An old iron gate slowly creaks open, then clangs shut', true))),
    part('Backgrounds', allSounds(false)), part('Effects', allSounds(true)), spent > 0 && h('p', {className: 'soft'}, `Made here so far for about ${usd(spent)}.`)]};
}
// Making a sound without a chapter around it.
function makeSheet(effect, text = '') {
  const d = sheet('Make a sound'), foot = h('div', {className: 'foot'}), box = h('div', {className: 'stack'}), panels = [false, true].map(fx => makePanel(d, fx, null, async made => {
    d.shut();
    await nav({...route, view: 'sounds'}, true);
    say(`“${made.name}” is ready.`);
    const blob = await S.get('audio', made.file);
    if (blob) hear(clip(blob), document.querySelector(`[aria-label="Options for ${CSS.escape(made.name)}"]`)?.parentElement.querySelector('.face') || $('view'));
  }));
  const modes = h('div', {className: 'modes', role: 'group', ariaLabel: 'What to make'}, ['Background', 'Effect'].map((name, i) => btn(name, () => { if (effect !== !!i) { const was = panels[+effect].area.value; effect = !!i; show(was); } }, 'chip')));
  function show(carry) {
    [...modes.children].forEach((b, i) => b.setAttribute('aria-pressed', effect === !!i));
    const p = panels[+effect];
    box.replaceChildren(p.el); foot.replaceChildren(p.go);
    if (carry && !p.area.value) p.area.value = carry;
    about.textContent = effect ? 'Heard once, right after a line.' : 'Plays softly under the voices.';
    p.start();
  }
  const about = h('p', {className: 'soft'});
  d.fill('Make a sound', modes, about, box, foot);
  show(text);
}
// The sounds you have, under short keys the AI can answer with. What a sound was made from says more than its name.
function ownSounds() {
  let n = 0;
  const list = effect => Object.fromEntries(allSounds(effect).slice(0, 60).map(x => ['my' + ++n, x]));
  return {beds: list(false), effects: list(true)};
}

// ---------- sounds made from a description ----------
// The chosen model and its limits.
async function soundTerms() {
  const key = await needKey(settings.sound.base);
  return {key, s: await lookup(() => P.describeSound(settings.sound, key))};
}
const NO_EFFECTS = s => `${s.name} makes music only. Choose another model to make effects.`;
// A suggested effect gets the length the action takes, within what the model can do.
const ideaLength = (s, x) => { const list = P.soundLengths(s, x.effect); return x.effect && x.seconds && list.length ? list.reduce((a, b) => Math.abs(b - x.seconds) < Math.abs(a - x.seconds) ? b : a) : P.usualLength(s, x.effect); };
// The first words of a description, never cut in the middle of one.
const shortName = text => { const t = text.trim().replace(/\s+/g, ' '); return (t.length > 40 ? t.slice(0, 41).replace(/\s+\S*$/, '').slice(0, 40) : t).replace(/[\s.,;:]+$/, ''); };
// The job record stays until the sound is safely stored, so asking for the same one again picks it up and never pays twice.
const makeSound = (...x) => held(() => soundMaking(...x));
const soundAsk = ({s}, {text, effect, seconds, follow = .3}) => { const req = P.soundRequest(s, text, effect, seconds, follow === .3 ? 0 : follow); return {req, id: 'sound ' + JSON.stringify([s.base, req])}; };
async function soundMaking(terms, x, b = book, c = chapter, on = null) {
  if (x.effect && !terms.s.effects) throw Error(NO_EFFECTS(terms.s));
  // The same sound in two tabs would be paid for twice.
  return navigator.locks.request('take ' + soundAsk(terms, x).id, {ifAvailable: true}, got => { if (!got) throw Error('This sound is being made already.'); return soundBuying(terms, x, b, c, on); });
}
async function soundBuying({s, key}, {text, name, effect, seconds, follow = .3}, b, c, on) {
  const {req, id} = soundAsk({s}, {text, effect, seconds, follow}), job = await S.get('jobs', id) || {}, save = j => S.put('jobs', id, j);
  let buf;
  startHum();
  try {
    const again = unsure([job], s);
    if (again && !await ask('Make this sound again?', 'Make it again', '', [again])) throw Error('Nothing was bought.');
    const get = () => P.render(s, key, req, job, save);
    buf = await paying(s, get, on);
    await A.decode(buf.slice(0));
  } catch (e) {
    const dead = ['failed', 'expired', 'cancelled', 'canceled'].includes(job.state);
    throw dead ? Error('This sound could not be made. Try describing it another way.') : e;
  } finally { stopHum(); }
  const made = await shelve(new Blob([buf]), name || shortName(text), effect, text.trim());
  await S.del('jobs', id);
  await addCost(b, c, {sound: s.type === 'spicy' ? paidFor(job) : P.soundCost(s, seconds)});
  return made;
}
// Which model makes new sounds. Tapping it opens the same list as in Settings.
const makerRow = then => listRow(icon('wand'), settings.sound.model ? chosenName('sound') : 'Choose a sound model', settings.sound.model ? `Makes new sounds, on ${serviceName(settings.sound.base)}` : 'To make sounds that do not come with the app', async () => { if (await chooseModel('sound')) then(); });
// The panel for making a sound. What you typed is kept until the sound exists, so closing the app in between loses nothing.
function makePanel(d, effect, near, use) {
  const slot = effect ? 'effect idea' : 'bed idea', b = book, c = chapter, area = h('textarea', {rows: 3, maxLength: 400, placeholder: effect ? 'An old iron gate slowly creaks open, then clangs shut' : 'Steady rain on a tin roof, heard from inside'});
  const long = h('select'), longField = field('Length', long), msg = h('p', {className: 'soft', role: 'status'}), who = h('div', {className: 'group'});
  const follow = h('select', {}, [[.3, 'Freely'], [.6, 'Closely'], [.9, 'To the letter']].map(([n, name]) => h('option', {value: n}, name))), followField = field('Follows your words', follow);
  let terms = null, was = {}, turn = 0;
  const keepIdea = () => S.put('kv', slot, {text: area.value, seconds: +long.value, follow: +follow.value});
  const show = () => { go.disabled = !terms || effect && !terms.s.effects; };
  // Lengths depend on who makes it.
  async function load() {
    const now = ++turn;
    terms = null;
    who.replaceChildren(makerRow(load));
    longField.hidden = followField.hidden = true;
    show();
    if (!settings.sound.model) { msg.textContent = ''; return; }
    msg.textContent = 'Looking up the model';
    try {
      const got = await soundTerms(), list = P.soundLengths(got.s, effect), want = +long.value || was.seconds;
      if (now !== turn) return;
      terms = got;
      long.replaceChildren(...list.map(n => h('option', {value: n}, n === .5 ? 'Half a second' : n >= 60 ? count(n / 60, 'minute') : count(n, 'second'))));
      long.value = list.includes(want) ? want : P.usualLength(got.s, effect);
      longField.hidden = !list.length; followField.hidden = !got.s.follow;
      msg.textContent = effect && !got.s.effects ? NO_EFFECTS(got.s) : '';
    } catch (e) { if (now === turn) msg.textContent = e.message; }
    show();
  }
  const go = btn('Make it', async () => {
    if (!area.value.trim()) return area.focus();
    keepIdea();
    const fixed = [go, long, follow, ...who.children], began = Date.now(), tick = setInterval(() => { msg.textContent = `Making your sound. ${Math.round((Date.now() - began) / 1000)} s so far, usually under a minute.`; }, 1000);
    for (const x of fixed) x.disabled = true;
    area.readOnly = true;
    msg.textContent = 'Making your sound';
    try {
      const made = await makeSound(terms, {text: area.value, effect, seconds: +long.value, follow: +follow.value}, b, c);
      await S.del('kv', slot);
      area.value = '';
      K.finished();
      msg.textContent = '';
      if (d.open) use(made); else { if (route.view === 'sounds') draw(); say(`“${made.name}” is ready. Find it under Sounds.`); }
    } catch (e) { msg.textContent = e.message; if (!d.open) say(e.message, true); }
    clearInterval(tick);
    for (const x of fixed) x.disabled = false;
    area.readOnly = false;
  }, 'main');
  area.oninput = follow.onchange = long.onchange = keepIdea;
  const el = h('div', {className: 'stack'}, magic('What it sounds like', area, 'Improve this description', was => C.soundIdeaPrompt(c?.rows, near, effect, was, allSounds(effect).map(x => x.text || x.name)), {read: plainText(400)}), who, h('div', {className: 'row even2'}, longField, followField), msg);
  return {el, go, area, start: async () => { was = await S.get('kv', slot) || {}; if (!area.value) area.value = was.text || ''; if (was.follow) follow.value = was.follow; if (!terms) await load(); }};
}
// AI reads the chapter and suggests sounds. The list is kept with the chapter until you add or dismiss it.
const briefSounds = () => brief('sounds', 'Let AI choose', 'AI reads the chapter and suggests backgrounds and a few effects. It looks through the sounds you have before suggesting new ones. You pick which ones to add.', chooseSounds);
const suggestSounds = () => chapter.ideas?.length ? !locked() && ideaSheet() : briefSounds();
async function chooseSounds() {
  const job = await work('Choosing sounds', async job => {
    const {book: b, chapter: c, guide} = job;
    stage(job, 'Choosing sounds', `Reading ${c.name}`);
    const list = scenes(c), own = ownSounds(), got = C.readSounds(await askWriter(C.guided(C.soundPrompt(list, B.BEDS, B.EFFECTS, own), guide), job), list, B.BEDS, B.EFFECTS, own);
    if (!got.length) return 'AI would leave this chapter quiet.';
    c.ideas = got;
    await S.put('books', b.id, b);
    if (!watching(job)) return {text: `${count(got.length, 'sound')} suggested.`, act: ['See', async () => { await visit(job, 'sounds'); if (chapter === c && c.ideas?.length) ideaSheet(); }]};
  }, {resume: {kind: 'sounds'}});
  if (job && watching(job) && chapter.ideas?.length) ideaSheet();
}
async function ideaSheet() {
  const c = chapter, list = scenes(c), at = new Map(c.rows.map(r => [r.id, r])), ideas = c.ideas.filter(x => at.has(x.id) && !at.get(x.id).cut && (!x.file || have.has(x.file))), on = new Set(ideas), d = sheet('Suggested sounds');
  const go = btn('', add, 'main'), sum = h('p', {className: 'soft', role: 'status'});
  let terms = null;
  const places = x => x.effect ? `After “${at.get(x.id).source.slice(0, 50)}”` : list.length > 1 ? `Scene ${list.findIndex(s => s.some(r => r.id === x.id)) + 1}` : 'Whole chapter';
  const who = h('div', {className: 'group'}), load = async () => {
    terms = null;
    who.replaceChildren(makerRow(load));
    if (!settings.sound.model) return paint();
    sum.textContent = 'Looking up the model';
    try { terms = await soundTerms(); paint(); } catch (e) { paint(); sum.textContent = e.message; }
  };
  const paint = () => {
    const make = [...on].filter(x => x.make), wrong = terms && !terms.s.effects && make.some(x => x.effect);
    who.hidden = !make.length;
    go.disabled = !on.size || make.length > 0 && !terms || wrong;
    go.textContent = `Add ${count(on.size, 'sound')}`;
    sum.textContent = !make.length ? 'You already have these.' : wrong ? NO_EFFECTS(terms.s) : terms ? `${count(make.length, 'new sound')} will be made.` : settings.sound.model ? '' : `${count(make.length, 'sound')} would be new. Choose a model to make ${make.length > 1 ? 'them' : 'it'}, or untick ${make.length > 1 ? 'them' : 'it'}.`;
  };
  async function add() {
    const chosen = [...on];
    d.shut();
    await addIdeas(chosen, terms);
  }
  d.fill('Suggested sounds', h('p', {className: 'soft'}, 'Untick anything you do not want. You can change each one later.'),
    h('div', {className: 'group'}, ideas.map(x => { const box = h('input', {type: 'checkbox', checked: true, onchange: () => { if (box.checked) on.add(x); else on.delete(x); paint(); }}); return h('label', {className: 'item switch'}, box, h('span', {className: 'grow'}, x.name, h('small', {}, [places(x), x.make ? `New: ${x.make}` : (x.file ? 'One of your sounds' : 'Comes with the app')].join(' · ')))); })), who, sum,
    btn('Ask again', () => { d.shut(); briefSounds(); }, 'quiet wide'), btn('Dismiss these', async () => { delete c.ideas; await saveBook(); d.shut(); draw(); }, 'quiet wide'), h('div', {className: 'foot'}, go));
  paint();
  if (ideas.some(x => x.make)) await load();
}
const addIdeas = (chosen, terms) => work('Adding sounds', async job => {
  const {book: b, chapter: c} = job, list = scenes(c);
  // Whatever is not finished stays on the list for next time.
  c.ideas = chosen;
  await S.put('books', b.id, b);
  let done = 0, bad = null;
  await each([...chosen].sort((x, y) => !!x.make - !!y.make), 3, async x => {
    if (job.stopped || bad?.fatal) return;
    try {
      const row = c.rows.find(r => r.id === x.id), db = x.effect ? -6 : -20, got = x.file ? {file: x.file, name: x.name, db} : x.kind ? {kind: x.kind, db} : await makeSound(terms, {text: x.make, name: x.name, effect: x.effect, seconds: ideaLength(terms.s, x)}, b, c, job);
      if (x.effect) row.fx = got; else if (list.length < 2) c.bed = got; else setScene(c, list.find(s => s.includes(row)), got);
      c.ideas = c.ideas.filter(y => y !== x);
      if (!c.ideas.length) delete c.ideas;
      await S.put('books', b.id, b);
      stage(job, 'Adding sounds', x.name, ++done, chosen.length, 'sound');
    } catch (e) { if (!e.halted) bad = e; }
  });
  if (bad) throw Error(`${done ? `${count(done, 'sound')} added. ` : ''}${bad.message}`);
  return job.stopped ? `Stopped with ${done} added. The rest are kept in the Sounds tab.` : {text: `${count(done, 'sound')} added.`, act: chapter === c && route.tab === 'sounds' ? null : ['See', () => visit(job, 'sounds')]};
});
// One sheet for one sound: pick what you have, or make something new. `trial` gets the choice and returns something to listen to.
// `same` names the chapter's sound where a scene can simply follow it. That choice is undefined, and silence is null.
function pickSound(title, {now, effect, near, trial, keep, same, voiced}) {
  if (locked()) return;
  const kinds = Object.entries(effect ? B.EFFECTS : B.BEDS).map(([k, v]) => [k, [v].flat()]), usual = effect ? -6 : -20, msg = h('p', {className: 'soft', role: 'status'});
  let pick = now ? {...now} : now, turn = 0, url, making = false;
  const d = sheet(title), have = h('div', {className: 'stack'}), out = h('span'), vol = h('input', {type: 'range', min: -36, max: effect ? 3 : -8, step: 1, ariaLabel: 'Loudness'}), volume = h('label', {}, h('span', {className: 'between'}, 'Loudness', out), vol);
  const word = v => v < -30 ? 'Barely there' : v < -24 ? 'Soft' : v < -17 ? 'Clear' : v < -8 ? 'Strong' : 'Loud';
  async function play(button) {
    const mine = ++turn;
    voice.pause();
    if (!pick) { msg.textContent = ''; return; }
    msg.textContent = 'Getting it ready';
    try {
      const blob = await trial(pick);
      if (mine !== turn || !d.open) return;
      if (url) URL.revokeObjectURL(url);
      msg.textContent = '';
      hear(url = URL.createObjectURL(blob), button);
    } catch (e) { msg.textContent = e.message; }
  }
  const make = makePanel(d, effect, near, x => { pick = x; making = false; paint(); play(null); });
  const done = btn('', async () => { await keep(pick); d.shut(); }, 'main'), foot = h('div', {className: 'foot'});
  const modes = h('div', {className: 'modes', role: 'group', ariaLabel: 'How to choose'}, ['Pick one', 'Make a new one'].map((name, i) => btn(name, () => { if (making === !!i) return; making = !!i; turn++; voice.pause(); paint(); d.scrollTop = 0; if (making) make.start(); }, 'chip')));
  const label = () => { done.textContent = pick ? `Use ${soundName(pick)}` : pick === undefined && same != null ? 'Same as the chapter' : 'No sound'; };
  const paint = () => {
    [...modes.children].forEach((b, i) => b.setAttribute('aria-pressed', making === !!i));
    have.hidden = making; make.el.hidden = !making;
    foot.replaceChildren(...making ? [make.go] : [msg, ...pick ? [volume] : [], done]);
    if (making) return;
    const row = (title, small, on, use) => { const b = listRow(null, title, small, async () => { await use(); paint(); play(null); }, on ? 'check' : null, on ? 'on' : ''); b.setAttribute('aria-pressed', on); return b; };
    const mine = shelfOf(effect);
    if (pick?.file && !mine.some(x => x.file === pick.file)) mine.unshift(pick);
    have.replaceChildren(...voiced ? [listRow(icon('spark'), 'Let the voice make it', `${modelName(settings.voice.model)} can play a sound as it speaks. Nothing extra to make.`, async () => { voice.pause(); if (await voiced()) d.shut(); }, 'next', 'card')] : [], h('div', {className: 'group'}, same != null && row('Same as the chapter', same, pick === undefined, () => { pick = undefined; }), row('None', '', pick === null || pick === undefined && same == null, () => { pick = null; })),
      ...mine.length ? [h('h2', {}, 'Your sounds'), h('div', {className: 'group'}, mine.map(x => row(soundName(x), '', pick?.file === x.file, () => { pick = {file: x.file, name: x.name, db: pick?.db ?? usual}; })))] : [],
      h('h2', {}, 'Comes with the app'), h('div', {className: 'group'}, kinds.map(([k, [name, small]]) => row(name, small, pick?.kind === k, () => { pick = {kind: k, db: pick?.db ?? usual}; }))),
      filePick('Use a file from my phone', 'audio/*', async f => { msg.textContent = 'Opening your sound'; try { pick = await ownSound(f, effect); paint(); play(null); } catch (e) { msg.textContent = e.message; } }, 'button wide', 'file'));
    if (pick) { vol.value = pick.db; out.textContent = word(pick.db); }
    label();
  };
  vol.oninput = () => { pick.db = +vol.value; out.textContent = word(pick.db); };
  vol.onchange = () => play(null);
  d.fill(title, modes, have, make.el, foot);
  d.done = () => { turn++; voice.pause(); if (url) URL.revokeObjectURL(url); };
  paint();
}
// A few recorded lines with the sound under them, or the sound alone when nothing is recorded yet.
async function trialOf(rows, bed, fx) {
  const some = rows.filter(recorded).slice(0, 3), sound = await soundOf(bed || fx, !!fx);
  if (!sound) throw Error('This sound is no longer on your phone.');
  const takes = some.length && !fx ? some.map(r => ({id: r.id, load: () => S.get('audio', P.takeKey(settings.voice, book, r)), gap: 700, db: r.gain_db || 0, bed: sound})) : [];
  if (takes.length) return (await A.mix(takes, () => {})).mp3;
  const x = new Int16Array(24000 * (fx ? sound.data.length / 24000 : 8)), gain = 32767 * 10 ** (sound.db / 20);
  for (let i = 0; i < x.length; i++) x[i] = Math.max(-32768, Math.min(32767, sound.data[i % sound.data.length] * gain * Math.min(1, i / 2400, (x.length - i) / 4800)));
  return A.wav([x]);
}
// Undefined gives the scene back to the chapter's sound.
function setScene(c, scene, x) {
  c.scenes = {...c.scenes};
  for (const r of scene) delete c.scenes[r.id];
  if (x !== undefined) c.scenes[scene[0].id] = x;
  if (!Object.keys(c.scenes).length) delete c.scenes;
}
// Some voices make sounds of the scene while they speak, so there is nothing separate to make or pay for.
async function voicedSound(r) {
  const text = await askText('What should be heard?', '', {placeholder: 'door slams', maxLength: 50, autocapitalize: 'none'}, h('p', {className: 'soft'}, 'A few plain words. It comes at the end of the line. To move it, open the line and put the brackets somewhere else.'));
  if (!text) return false;
  const tag = '[' + text.toLowerCase().replace(/[^a-z]+/g, ' ').trim() + ']';
  if (!P.hearable(tag)) { say('Use up to six plain words for something you can hear, such as “door slams”.', true); return false; }
  keeping(book, [r], () => { r.text = `${r.text ?? C.unquote(r.source)} ${tag}`; C.noteFree(r, tagSet()); });
  await saveBook(); draw();
  say(`${modelName(settings.voice.model)} will make “${tag.slice(1, -1)}” when you record this line.`);
  return true;
}
const effectSheet = r => pickSound('Sound after this line', {voiced: tagSet().effects && (() => voicedSound(r)), now: r.fx, effect: true, near: [r], trial: x => trialOf([r], null, x), keep: async x => { if (x) r.fx = x; else delete r.fx; await saveBook(); draw(); }});
const wholeSheet = () => { const c = chapter; pickSound('Whole chapter', {now: c.bed, effect: false, near: lines(), trial: x => trialOf(lines(), x), keep: async x => { if (x) c.bed = x; else delete c.bed; await saveBook(); draw(); }}); };
function sceneSheet(scene, i) {
  const c = chapter, k = sceneKey(c, scene);
  pickSound(`Scene ${i + 1}`, {now: k ? c.scenes[k] : undefined, effect: false, near: scene, trial: x => trialOf(scene, x), same: soundName(c.bed), keep: async x => { setScene(c, scene, x); await saveBook(); draw(); }});
}
// An effect belongs to a line, so adding one starts with the line.
function addEffect() {
  if (locked()) return;
  const all = lines(), d = sheet('After which line?');
  d.fill('After which line?', searchList(all, r => `${r.role || ''} ${r.source}`, r => listRow(null, C.plainWords(r), [r.role, r.fx && soundName(r.fx)].filter(Boolean).join(' · '), () => { d.shut(); effectSheet(r); }), 'Search the script'));
}
// Everything you hear besides the voices, in one place.
function soundsView() {
  const c = chapter, all = lines(), list = scenes(c), fx = all.filter(r => r.fx), quiet = !c.bed && !Object.values(c.scenes || {}).some(Boolean) && !fx.length;
  const head = text => h('div', {className: 'head'}, h('h1', {}, 'Sounds'), h('p', {className: 'soft'}, text));
  const row = (title, small, x, rows, effect, open) => h('div', {className: 'pair'}, x ? h('button', {type: 'button', className: 'face take', ariaLabel: `Hear ${soundName(x)}`, onclick: async e => {
    const el = e.currentTarget;
    el.disabled = true;
    try { hear(clip(await (effect ? trialOf(rows, null, x) : trialOf(rows, x))), el); } catch { say('This sound is no longer on your phone.', true); }
    el.disabled = false;
  }}, icon('play')) : h('span', {className: 'face none'}, icon('note')), listRow(null, title, small, open));
  const first = scene => `“${C.unquote(scene[0].source).slice(0, 44)}”`;
  const action = c.ideas?.length ? [`See ${count(c.ideas.length, 'suggestion')}`, suggestSounds, 'spark'] : quiet && !performed(c) ? ['Suggest sounds with AI', suggestSounds, 'spark'] : recordAction();
  return {action, body: [head(performed(c) ? 'This chapter came with sounds of its own. Anything you add here plays along with them.' : quiet ? 'Add rain under a scene, or a door closing after a line. The voices always stay in front.' : 'Tap a circle to listen, or a row to change it.'),
    h('div', {className: 'stack'}, h('h2', {}, 'Background'), h('div', {className: 'group'}, row('Whole chapter', soundName(c.bed), c.bed, all, false, wholeSheet),
      list.length > 1 && list.map((scene, i) => { const k = sceneKey(c, scene), x = bedOf(c, scene); return row(`Scene ${i + 1}`, `${k ? soundName(x) : c.bed ? 'Same as the chapter' : 'None'} · ${first(scene)}`, k && x, scene, false, () => sceneSheet(scene, i)); }))),
    h('div', {className: 'stack'}, h('h2', {}, 'Effects'), h('div', {className: 'group'}, fx.map(r => row(soundName(r.fx), `After ${first([r])}`, r.fx, [r], true, () => effectSheet(r))), listRow(icon('plus'), 'Add an effect', fx.length ? '' : 'Heard once, right after a line', addEffect, null))),
    (!quiet || performed(c)) && !c.ideas?.length && btn(quiet ? 'Suggest sounds with AI' : 'Suggest more with AI', suggestSounds, 'quiet wide', 'spark')]};
}

// ---------- the finished chapter ----------
const hashOf = list => list.reduce((n, t) => { for (let i = 0; i < t.length; i++) n = Math.imul(n ^ t.charCodeAt(i), 16777619); return n >>> 0; }, 2166136261);
// A mix is out of date once any take, pause, volume or sound in it changes.
function mixOf(rows, b = book, c = chapter) {
  const beds = bedsOf(c), sounds = rows.map(r => beds.get(r) || r.fx ? JSON.stringify([beds.get(r), r.fx]) : '');
  // A scene change counts once it differs from the usual pause, so chapters joined before this was noticed stay as they are.
  const at = C.pauses(c.rows), scene = r => { const x = at.get(r); return x && x !== r && x.gap_ms !== 1100 ? ' scene ' + x.gap_ms : ''; };
  return hashOf(rows.map((r, i) => [P.takeKey(settings.voice, b, r), r.gap_ms, r.gain_db].join() + sounds[i] + scene(r))) + ' ' + rows.length;
}
// The sample book comes with finished audio but no single takes, so its mix goes with the script alone.
const scriptOf = rows => hashOf(rows.map(r => [r.role, r.text ?? r.source, r.instructions, r.gap_ms, r.gain_db, r.version].join())) + ' ' + rows.length;
const performed = c => !!c.script && c.script === scriptOf(C.speeches(c.rows));
// A short stretch that says the most about the recording: about a minute, with as many different voices as it can hold.
const sampleOf = () => C.sampleRows(lines());
// The lines a mix was made of.
const mixRows = mix => { const ids = new Set(mix.cues.map(x => x.id)); return lines().filter(r => ids.has(r.id)); };
async function mixTakes(job, rows, title, wantWav, at = (n, of) => stage(job, title, job.chapter.name, n, of)) {
  const {book: b, chapter: c} = job, v = settings.voice, takes = [], silence = C.pauses(c.rows), beds = bedsOf(c), whispers = tagSet().has('[whispering]');
  for (const r of c.rows) {
    if (r.break || !rows.includes(r)) continue;
    const k = P.takeKey(v, b, r);
    takes.push({id: r.id, load: () => S.get('audio', k), gap: (silence.get(r) || r).gap_ms, bed: await soundOf(beds.get(r)), fx: await soundOf(r.fx, true),
      db: (r.gain_db || 0) - (whispers && /\[whispering\]/.test(r.text || '') ? 2.2 : 0)});
  }
  at(0, takes.length);
  return A.mix(takes, n => at(n, takes.length), wantWav);
}
// Sounds over a chapter that came as finished audio.
const laidOver = c => { const beds = bedsOf(c), rows = C.speeches(c.rows); return rows.some(r => beds.get(r) || r.fx) ? hashOf(rows.map(r => JSON.stringify([beds.get(r), r.fx]))) + '' : ''; };
async function layOver(c) {
  const mix = await S.get('audio', 'mix ' + c.id), dry = mix.dry || mix.mp3, beds = [], fx = [], of = bedsOf(c), rows = new Map(C.speeches(c.rows).map(r => [r.id, r])), over = laidOver(c);
  for (const [i, cue] of mix.cues.entries()) {
    const r = rows.get(cue.id), x = r && await soundOf(of.get(r)), one = r && await soundOf(r.fx, true), last = beds.at(-1), end = mix.cues[i + 1]?.start ?? mix.seconds;
    if (x) { if (last?.id === x.id && last.to === cue.start) last.to = end; else beds.push({...x, from: i ? cue.start : 0, to: end}); }
    if (one) fx.push({...one, at: cue.end});
  }
  return {...mix, over, dry, mp3: over ? await A.over(dry, beds, fx) : dry};
}
async function buildMix(job, rows, at) {
  const {book: b, chapter: c} = job;
  if (performed(c)) {
    const mix = await layOver(c);
    if (job.stopped || mix.over !== laidOver(c)) return;
    if (chapter === c) mixed = mix;
    return S.put('audio', 'mix ' + c.id, mix);
  }
  const sig = mixOf(rows, b, c), {mp3, seconds, cues} = await mixTakes(job, rows, 'Putting it together', false, at);
  // Changed in the meantime: this one would be out of date before it was heard.
  if (at && (job.stopped || sig !== mixOf(C.speeches(c.rows), b, c))) return;
  const mix = {id: c.id, sig, sample: rows.length < C.speeches(c.rows).length, mp3, seconds, cues};
  // A sample never replaces a chapter that was finished before.
  if (mix.sample) { const was = await S.get('audio', 'mix ' + c.id), full = was && (was.sample ? was.before : {mp3: was.mp3, seconds: was.seconds}); if (full) mix.before = full; }
  if (chapter === c) mixed = mix;
  await S.put('audio', 'mix ' + c.id, mix);
}
// Playback only starts by itself if you stayed to wait for it.
const playIfWaiting = job => { if (job && watching(job) && !document.hidden) togglePlay(); };
// Joining is free and needs no decision, so opening a chapter that changed does it. You can go on working, which only makes it start over.
let joining = null;
const stuck = new Map(), joinSig = c => performed(c) ? laidOver(c) : mixOf(C.speeches(c.rows), books.find(b => b.chapters.includes(c)), c);
async function join(show) {
  const b = book, c = chapter, sig = joinSig(c);
  if (jobOn(c)) return;
  if (joining) { joining.show = show; if (joining.chapter !== c || joining.sig !== sig) joining.stopped = true; return; }
  const job = joining = {book: b, chapter: c, sig, show, stopped: false};
  try {
    await buildMix(job, C.speeches(c.rows), (n, of) => { if (job.stopped) throw Error('Stopped'); job.show(n, of); });
    stuck.delete(c.id);
  } catch (e) { if (!job.stopped) stuck.set(c.id, [sig, e.message]); }
  joining = null;
  if (chapter !== c && route.view !== 'chapter' || jobOn(chapter)) return;
  if (!['listen', 'sounds'].includes(route.tab) && route.view !== 'read') return;
  const on = chapter === c && !player.paused && playing?.chapter === c;
  draw();
  // It carries on from the same place if you were listening, or were about to.
  if (chapter === c && (on || job.play) && current()) togglePlay();
}
function joinView(small = '') {
  const c = chapter, bad = stuck.get(c.id);
  if (bad && bad[0] === joinSig(c)) return null;
  const bar = h('progress', {max: 1, ariaLabel: 'Progress'}), text = h('p', {className: 'soft', role: 'status'}, small || 'It will be ready in a moment. You can keep using the app.');
  if (!jobOn(c)) setTimeout(() => { if (chapter === c && bar.isConnected) join((n, of) => { bar.value = n / of; }); });
  return h('div', {className: 'player'}, cover(book), h('div', {className: 'head'}, h('h1', {}, 'Putting it together'), text), bar);
}
const makeMix = async rows => playIfWaiting(await work('Putting it together', async job => { await buildMix(job, rows); if (!watching(job)) return 'Ready to listen.'; }, {resume: {kind: 'record', sample: rows.length < lines().length}}));
async function recordAndMix(rows) {
  playIfWaiting(await record(rows, async job => {
    await buildMix(job, rows);
    if (watching(job)) await go('listen'); else return 'Ready to listen.';
  }, rows.length < lines().length));
}
function recordAction() {
  const all = lines(), n = all.filter(recorded).length, sample = sampleOf();
  if (all.length && n === all.length || performed(chapter)) return ['Listen', () => go('listen'), 'listen'];
  return all.length <= 10 || current()?.sample || sample.every(recorded) ? [n ? 'Record the rest' : 'Record the chapter', () => recordAndMix(all)] : ['Record a short sample', () => recordAndMix(sample)];
}
// Whether a stored mix is the whole chapter as its script is now.
function whole(mix, b, c) {
  const rows = C.speeches(c.rows);
  return !!mix && rows.length > 0 && (mix.script ? mix.script === scriptOf(rows) && (mix.over || '') === laidOver(c) : !mix.sample && mix.sig === mixOf(rows, b, c) && rows.every(r => recordedIn(b, r)));
}
const wholeMix = async (b, c) => { const mix = await S.get('audio', 'mix ' + c.id); return whole(mix, b, c) ? mix : null; };
// The mix that fits the open script, if there is one.
function current() {
  if (mixed?.id !== chapter.id) return null;
  if (whole(mixed, book, chapter)) return mixed;
  return mixed.sample && !lines().every(recorded) && mixed.sig === mixOf(mixRows(mixed)) ? mixed : null;
}

// ---------- the player. It keeps going on every screen ----------
const player = new Audio();
// What is loaded: {mix, url, book, chapter}. `onTick` belongs to the open screen, the small bar has its own.
let playing = null, onTick = () => {}, places = {}, kept = 0, upNext = null, sleep = null;
const left = s => { const m = Math.round(s / 60); return m < 1 ? 'under a minute left' : m < 90 ? `${m} min left` : `${Math.floor(m / 60)} h ${m % 60} min left`; };
function loadPlayer(b = book, c = chapter, mix = mixed) {
  if (playing?.mix === mix) return;
  keepSpot(true);
  if (playing) { URL.revokeObjectURL(playing.url); if (playing.art) URL.revokeObjectURL(playing.art); }
  const now = playing = {mix, url: URL.createObjectURL(mix.mp3), book: b, chapter: c};
  upNext = null;
  player.src = playing.url;
  const spot = !mix.sample && places[c.id]?.t;
  if (spot && !nearEnd(spot, mix)) player.currentTime = spot;
  freshArt(b);
}
// The lock screen shows the cover as it was when playing began, so a new one is drawn for it.
function freshArt(b) {
  const now = playing;
  if (now?.book !== b) return;
  coverFile(b, 512).then(blob => { if (playing !== now) return; if (now.art) URL.revokeObjectURL(now.art); now.art = URL.createObjectURL(blob); if (navigator.mediaSession?.metadata || !player.paused) showPlayer(); }).catch(() => {});
}
function unload() {
  player.pause(); keepSpot(true);
  if (playing) URL.revokeObjectURL(playing.url);
  playing = null; player.removeAttribute('src'); sleep = null; mini();
}
const nearEnd = (t, mix) => t > mix.seconds - Math.min(3, mix.seconds * .03);
// Your place in each chapter, saved every few seconds and whenever you stop.
function keepSpot(now) {
  if (!playing || playing.mix.sample || !player.currentTime || !now && Date.now() - kept < 5000) return;
  kept = Date.now();
  const {mix, chapter: c, book: b} = playing, done = player.ended || nearEnd(player.currentTime, mix);
  places[c.id] = {t: done ? 0 : player.currentTime, of: mix.seconds, done, at: kept};
  places[b.id] = {chapter: c.id};
  S.put('kv', 'places', places);
}
const beside = (b, c, step) => { const i = b.chapters.indexOf(c); return i < 0 ? null : b.chapters[i + step]; };
// Whether what was made ready is still the next chapter, as it is now.
const fresh = (x, was) => x?.after === was && x.chapter && beside(was.book, was.chapter, 1) === x.chapter && whole(x.mix, was.book, x.chapter);
// The chapter after this one, if it is recorded.
async function following(b, c) {
  const next = beside(b, c, 1);
  if (!next) return null;
  let mix = await wholeMix(b, next);
  // Joining what is recorded is free, so the story goes on without a tap.
  const rows = C.speeches(next.rows);
  if (!mix && !jobOn(next) && !joining && rows.length && (performed(next) || rows.every(r => recordedIn(b, r)))) {
    const job = joining = {book: b, chapter: next, sig: joinSig(next), stopped: false, show: () => {}};
    try { await buildMix(job, rows, (n, of) => { if (job.stopped) throw Error('Stopped'); job.show(n, of); }); } catch { /* It is tried again, and explained, when the chapter is opened. */ }
    joining = null;
    mix = await wholeMix(b, next);
  }
  return mix ? {chapter: next, mix} : null;
}
async function playChapter(b, c, mix, from) {
  loadPlayer(b, c, mix);
  if (from != null) player.currentTime = from;
  player.playbackRate = settings.speed || 1;
  await player.play().catch(() => {});
}
async function ended() {
  const was = playing;
  keepSpot(true);
  if (!was || was.mix.sample) return;
  if (sleep?.end) { sleep = null; return refresh(); }
  const next = fresh(upNext, was) ? upNext : await following(was.book, was.chapter);
  if (!next || playing !== was) return;
  const here = chapter === was.chapter && ['chapter', 'read'].includes(route.view) && (route.view === 'read' || route.tab === 'listen');
  await playChapter(was.book, next.chapter, next.mix, 0);
  if (here && !document.querySelector('dialog')) { history.replaceState({...route, chapter: next.chapter.id}, ''); await open({...route, chapter: next.chapter.id}); }
}
function tick() {
  if (!playing) return;
  if (!player.paused) {
    keepSpot();
    if (sleep?.at) {
      const s = (sleep.at - Date.now()) / 1000;
      // The last few seconds fade, so it never stops mid-word at full volume.
      player.volume = Math.max(0, Math.min(1, s / 8));
      if (s <= 0) { sleep = null; player.pause(); player.volume = 1; refresh(); }
    }
    // Ready before it is needed, since a locked phone gives little time between chapters.
    if (!playing.mix.sample && player.currentTime > playing.mix.seconds - 90 && (upNext?.after !== playing || upNext.chapter && !fresh(upNext, playing))) { const after = playing; upNext = {after}; following(after.book, after.chapter).then(x => { if (playing === after) upNext = x ? {...x, after} : null; }); }
  }
  onTick(); mini();
}
const refresh = () => { mini(); if (route.tab === 'listen' && route.view === 'chapter' && !document.querySelector('dialog')) draw(); };
function showPlayer() {
  if (!navigator.mediaSession || !playing) return;
  const {book: b, chapter: c, art, mix} = playing;
  // Looked up when it is pressed, as the order may have changed.
  const jump = step => beside(b, c, step) && (async () => { const to = beside(b, c, step), mix = to && await wholeMix(b, to); if (mix) playChapter(b, to, mix, 0); });
  navigator.mediaSession.metadata = new MediaMetadata({title: c.name, artist: b.author || b.title, album: b.title, artwork: [art ? {src: art, sizes: '512x512', type: 'image/jpeg'} : {src: 'icon-512.png', sizes: '512x512', type: 'image/png'}]});
  for (const [name, fn] of [['play', () => player.play()], ['pause', () => player.pause()], ['seekbackward', () => skip(-15)], ['seekforward', () => skip(15)], ['seekto', e => seek(e.seekTime)], ['previoustrack', jump(-1)], ['nexttrack', jump(1)]]) navigator.mediaSession.setActionHandler(name, fn || null);
  try { navigator.mediaSession.setPositionState({duration: Math.max(mix.seconds, player.currentTime), playbackRate: player.playbackRate, position: player.currentTime}); } catch { /* Not on this browser. */ }
}
const seek = t => { if (!playing) return; player.currentTime = Math.max(0, Math.min(playing.mix.seconds, t)); keepSpot(true); tick(); if (!player.paused) showPlayer(); };
const skip = n => seek(player.currentTime + n);
function togglePlay() {
  if (!current()) return;
  voice.pause();
  loadPlayer();
  toggle();
}
function toggle() {
  voice.pause();
  player.playbackRate = settings.speed || 1;
  if (player.paused) player.play().catch(() => {}); else player.pause();
}
for (const e of ['timeupdate', 'play', 'pause']) player.addEventListener(e, tick);
player.addEventListener('pause', () => keepSpot(true));
player.addEventListener('ended', ended);
player.addEventListener('play', showPlayer);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepSpot(true); });

player.addEventListener('play', () => { if (playing && !playing.on) { playing.on = true; if (route.view === 'book') draw(); else mini(); } });
const inPlayer = () => playing && route.view === 'chapter' && route.tab === 'listen' && chapter === playing.chapter;
const playMark = (b, name = player.paused ? 'Play' : 'Pause') => { if (b.dataset.is !== name) { b.dataset.is = name; b.ariaLabel = name; b.querySelector('svg').replaceWith(icon(name.toLowerCase())); } };
// The bar above the buttons, wherever you are, and the controls while you read along.
let miniFor = null;
function mini() {
  const read = route.view === 'read', show = !!playing && (playing.on || read) && !playing.mix.sample && !inPlayer(), box = $('mini'), tiny = !read && !$('action').hidden;
  box.hidden = !show;
  if (!show) { miniFor = null; return; }
  if (miniFor?.playing !== playing || miniFor.read !== read || miniFor.tiny !== tiny) {
    const {book: b, chapter: c} = playing, go = iconBtn('play', 'Play', toggle, 'icon play'), bar = h('i'), small = h('small');
    const jump = (name, label, n) => { const x = iconBtn(name, label, () => skip(n)); x.append(h('i', {}, '15')); return x; };
    box.className = read ? 'read' : tiny ? 'tiny' : '';
    // Next to a main button it shrinks to one round button, so the two never stack.
    box.replaceChildren(...tiny ? [go] : read ? [h('span', {className: 'grow'}, small), jump('back15', 'Back 15 seconds', -15), go, jump('fwd15', 'Forward 15 seconds', 15), h('span', {className: 'grow'}, follow)]
      : [h('button', {type: 'button', className: 'grow', ariaLabel: `Open the player: ${c.name}`, onclick: () => nav({view: 'chapter', book: b.id, chapter: c.id, tab: 'listen'}, route.view === 'chapter')}, cover(b), h('span', {className: 'grow'}, h('b', {}, c.name), small)), go, iconBtn('close', 'Stop listening', () => { unload(); draw(); })], h('span', {className: 'track'}, bar));
    miniFor = {playing, read, tiny, go, bar, small};
  }
  const t = player.currentTime, all = playing.mix.seconds;
  playMark(miniFor.go);
  miniFor.bar.style.width = 100 * t / all + '%';
  miniFor.small.textContent = read ? `${time(t)} / ${time(all)}` : `${left((all - t) / (settings.speed || 1))} · ${playing.book.title}`;
}
const speeds = () => menu('Speed', [.75, .85, 1, 1.15, 1.25, 1.5, 1.75, 2].map(x => [x + '×', x === 1 ? 'Normal' : '', async () => { settings.speed = x; player.playbackRate = x; await S.put('kv', 'settings', settings); draw(); mini(); }, x === (settings.speed || 1) ? 'on' : '']));
function sleepSheet() {
  const set = x => () => { sleep = x; player.volume = 1; refresh(); if (x && player.paused) toggle(); };
  menu('Stop playing', [...[10, 15, 30, 45, 60].map(m => [`In ${m} minutes`, '', set({at: Date.now() + m * 60000})]), ['At the end of this chapter', '', set({end: true})], sleep && ['Keep playing', 'Turn the timer off', set(null)]]);
}

const spokenRow = row => C.plainWords(row, true);
const cueAt = (mix, t) => mix.cues.findLast(c => c.start <= t + .05) || mix.cues[0];
function playerView(mix) {
  loadPlayer();
  const byId = new Map(lines().map(r => [r.id, r])), BARS = 72, W = 360;
  const at = t => cueAt(mix, t);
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
  const goBtn = iconBtn('play', 'Play', togglePlay, 'icon go'), now = h('span'), rest = h('span'), lineBtn = h('button', {type: 'button', className: 'now', ariaLabel: 'Read along', onclick: () => nav({view: 'read', book: book.id, chapter: chapter.id, tab: 'listen'})});
  // The picture of the scene takes the place of the cover while its lines are heard.
  const {during} = viewsAlong(chapter), front = h('div', {className: 'front'}, cover(book));
  for (const v of new Set(during.values())) madePicture(v.file);
  let shown, seen = null;
  onTick = () => {
    if (!wave.isConnected) return;
    const t = player.currentTime, row = byId.get(at(t).id);
    range.value = t;
    range.setAttribute('aria-valuetext', `${time(t)} of ${time(mix.seconds)}`);
    now.textContent = time(t);
    rest.textContent = sleep?.at ? `Stops in ${Math.max(1, Math.ceil((sleep.at - Date.now()) / 60000))} min` : sleep?.end ? 'Stops after this chapter' : '';
    bars.forEach((b, i) => b.classList.toggle('done', (i + .5) / BARS <= t / mix.seconds));
    playMark(goBtn);
    if (row !== shown) {
      shown = row;
      const v = during.get(row.id) || null;
      if (v !== seen) { seen = v; front.replaceChildren(v ? h('span', {className: 'cover own scene'}, shot(v.file, sceneName(chapter, v))) : cover(book)); }
      lineBtn.replaceChildren(face(row.role), h('span', {className: 'grow'}, h('small', {}, row.role), h('q', {}, spokenRow(row))), icon('lines'));
    }
  };
  const jump = (name, label, n) => { const b = iconBtn(name, label, () => skip(n)); b.append(h('i', {}, '15')); return b; };
  const pace = btn((settings.speed || 1) + '×', speeds, 'speed'), moon = iconBtn('moon', 'Sleep timer', sleepSheet, 'icon' + (sleep ? ' lit' : ''));
  pace.ariaLabel = 'Speed';
  setTimeout(onTick);
  const next = !mix.sample && book.chapters[book.chapters.indexOf(chapter) + 1];
  return h('div', {className: 'player'}, front, h('div', {className: 'head'}, h('h1', {}, chapter.name), mix.sample && h('p', {className: 'soft'}, `Short sample, ${mix.cues.length > 1 ? `lines ${lines().findIndex(r => r.id === mix.cues[0].id) + 1} to ${lines().findIndex(r => r.id === mix.cues.at(-1).id) + 1}` : `line ${lines().findIndex(r => r.id === mix.cues[0].id) + 1}`}`)),
    h('div', {className: 'scrub'}, wave, range), h('div', {className: 'times'}, now, rest, h('span', {}, time(mix.seconds))),
    h('div', {className: 'transport'}, pace, jump('back15', 'Back 15 seconds', -15), goBtn, jump('fwd15', 'Forward 15 seconds', 15), mix.sample ? h('span') : moon),
    lineBtn, !mix.sample && btn('Save or share', exportMenu, 'wide', 'share'), btn('Scene pictures', scenesSheet, 'quiet wide', 'image'),
    next && listRow(null, 'Up next', next.name, () => nav({view: 'chapter', book: book.id, chapter: next.id, tab: 'listen'}, true), 'next', 'card'));
}

// The script as you listen. It follows the voice until you scroll away.
const follow = btn('Follow', () => { tracking = true; readNow?.(true); }, 'chip');
let tracking = true, readNow = null;
function readView() {
  const mix = current();
  if (!mix) return {title: chapter.name, body: [(performed(chapter) || lines().every(recorded)) && joinView() || h('p', {className: 'soft'}, 'This chapter changed. Record the new lines to read along.')]};
  loadPlayer();
  tracking = true;
  const cues = new Map(mix.cues.map(c => [c.id, c])), spots = new Map();
  const {at: shots} = viewsAlong(chapter);
  let last, was = null;
  const page = h('div', {className: 'page reading'}, chapter.rows.filter(r => !r.cut).map((r, i, all) => {
    if (r.break) { last = null; return i && !all[i - 1].break ? h('p', {className: 'break'}, '•••') : null; }
    const cue = cues.get(r.id), again = last === r.role;
    if (!cue) return null;
    last = r.role;
    const e = h('button', {type: 'button', className: 'line', onclick: () => { tracking = true; seek(cue.start); if (player.paused) toggle(); }}, !again && h('span', {className: 'who ' + personOf(r.role)}, r.role), spokenRow(r));
    spots.set(r.id, e);
    return [...(shots.get(r.id) || []).map(v => h('span', {className: 'shot'}, shot(v.file, sceneName(chapter, v)))), e];
  }).flat());
  const loose = () => { if (tracking) { tracking = false; follow.hidden = false; } };
  page.addEventListener('touchmove', loose, {passive: true}); page.addEventListener('wheel', loose, {passive: true});
  follow.hidden = true;
  onTick = readNow = force => {
    if (!page.isConnected) return;
    const e = spots.get(cueAt(mix, player.currentTime).id);
    follow.hidden = tracking;
    if (e === was && force !== true) return;
    was?.removeAttribute('aria-current');
    e.setAttribute('aria-current', 'true');
    if (tracking) { const box = e.getBoundingClientRect(); scrollTo({top: scrollY + box.top - innerHeight * .3, behavior: was && !document.hidden && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant'}); }
    was = e;
  };
  setTimeout(() => { onTick(); mini(); }, 60);
  return {title: chapter.name, more: () => menu('Read along', [['Speed', (settings.speed || 1) + '×', speeds], ['Sleep timer', '', sleepSheet]]), body: [page]};
}

// ---------- finished files ----------
const pictures = new Map();
async function pictureOf(b) {
  const id = [b.id, b.title, b.cover, b.hue, b.picture?.length, b.made, b.titled].join();
  if (!pictures.has(id)) pictures.set(id, new Uint8Array(await (await coverFile(b)).arrayBuffer()));
  return pictures.get(id);
}
const infoOf = async b => ({album: b.title, author: b.author, picture: await pictureOf(b).catch(() => null)});
const chapterMp3 = async (b, c, mix) => X.chapterFile(mix.mp3, {...await infoOf(b), title: c.name, track: `${b.chapters.indexOf(c) + 1}/${b.chapters.length}`});
const exportName = () => fileName(`${book.title} - ${chapter.name}${mixed.sample ? ' sample' : ''}`);
const shareable = file => navigator.canShare?.({files: [file]});
const share = file => (picker = true) && navigator.share({files: [file], title: file.name.replace(/\.mp3$/, '')}).catch(e => { if (e.name !== 'AbortError') say('Your phone could not share this file. Save it instead.', true); });
async function exportMenu() {
  const name = exportName(), mix = mixed, file = new File([await chapterMp3(book, chapter, mix)], name + '.mp3', {type: 'audio/mpeg'}), rows = mix.sample ? mixRows(mix) : lines();
  menu('Save or share', [
    shareable(file) && ['Share', 'Send it to another app', () => share(file)],
    ['Save MP3', 'Best for listening. Has the title and cover inside.', () => saveFile(file, name + '.mp3')],
    rows.every(recorded) && ['Save WAV', 'Full quality, for editing. Much larger.', async () => {
      work('Making the WAV', async job => { saveFile((await mixTakes(job, rows, 'Making the WAV', true)).wav, name + '.wav'); });
    }],
    book.chapters.length > 1 && ['The whole book', 'Every finished chapter in one file', exportBook]]);
}
async function exportBook() {
  const b = book, parts = [], loose = [];
  // Chapters with every line recorded only need joining, which is free.
  for (const c of b.chapters) { const rows = C.speeches(c.rows); if (rows.length && rows.every(r => recordedIn(b, r)) && !await wholeMix(b, c)) loose.push(c); }
  if (loose.length && !await work('Putting it together', async job => {
    for (const c of loose) { if (job.stopped) return 'Stopped.'; await buildMix({book: b, chapter: c}, C.speeches(c.rows), (n, of) => stage(job, 'Putting it together', c.name, n, of)); }
  }, {book: b, chapter: null, on: loose})) return;
  for (const c of b.chapters) { const mix = await wholeMix(b, c); if (mix) parts.push({name: c.name, mp3: mix.mp3, seconds: mix.seconds}); }
  if (!parts.length) return say('No chapter is finished yet. Record one first.', true);
  const missing = b.chapters.length - parts.length, file = new File([X.bookFile(parts, {...await infoOf(b), title: b.title})], fileName(b.title) + '.mp3', {type: 'audio/mpeg'}), mins = Math.max(1, Math.round(parts.reduce((n, p) => n + p.seconds, 0) / 60));
  const d = sheet('The whole book');
  d.fill('The whole book', h('p', {className: 'soft'}, `${count(parts.length, 'chapter')}, ${mins} min, ${Math.max(1, Math.round(file.size / 1e6))} MB. One MP3 with the cover inside and a mark at each chapter, so audiobook players can jump between them.`),
    missing > 0 && h('p', {className: 'bad'}, `${count(missing, 'chapter')} not finished yet, so ${missing > 1 ? 'they are' : 'it is'} left out.`),
    btn('Save MP3', () => { d.shut(); saveFile(file, file.name); }, 'main', 'save'), shareable(file) && btn('Share', () => { d.shut(); share(file); }, 'wide', 'share'));
}
// The finished chapter as it was before the script changed.
function olderSheet(mix) {
  const b = book, c = chapter, d = sheet('Before your changes', h('p', {className: 'soft'}, `The finished chapter as it was, ${time(mix.seconds)} long. It stays here until every line is recorded again.`),
    btn('Play', e => hear(clip(mix.mp3), e.currentTarget), 'wide', 'play'), btn('Save MP3', async () => saveFile(await chapterMp3(b, c, mix), fileName(`${b.title} - ${c.name}`) + '.mp3'), 'wide', 'save'));
  d.done = () => voice.pause();
}
function listenView() {
  const all = lines(), n = all.filter(recorded).length, done = n === all.length, mix = current(), words = chapter.source;
  const undirected = all.some(r => !r.role || !r.instructions);
  const was = mixed?.id === chapter.id && (mixed.sample ? mixed.before : mix ? null : mixed), older = !!was && btn('Hear it as it was before', () => olderSheet(was), 'quiet wide');
  if (mix) return {action: book.sample ? ['Start your own book', () => nav({view: 'new'}), 'plus'] : mix.sample && ['Record the rest', () => recordAndMix(all)], body: [playerView(mix), older]};
  if (done || performed(chapter)) {
    const view = joinView();
    return view ? {body: [view, older]} : {action: ['Try again', () => { stuck.delete(chapter.id); draw(); }], body: [h('div', {className: 'player'}, cover(book), h('div', {className: 'head'}, h('h1', {}, 'Every line is recorded'), h('p', {className: 'bad'}, `Putting them together did not work. ${stuck.get(chapter.id)[1]}`))), older]};
  }
  const ring = h('div', {className: 'ring', role: 'img', ariaLabel: `${n} of ${all.length} lines recorded`}, h('b', {}, String(n)), h('small', {}, `of ${count(all.length, 'line')}`));
  ring.style.setProperty('--p', 100 * n / all.length);
  const [first] = recordAction();
  return {action: undirected ? ['Finish the script first', () => go('script')] : recordAction(), body: [h('div', {className: 'player'}, n ? ring : cover(book), h('div', {className: 'head'}, h('h1', {}, n ? 'Keep going' : 'Ready for the recording'),
    h('p', {className: 'soft'}, n ? 'Lines you already have are never bought twice.' : `${count(all.length, 'line')}, ${length(words)} of audio.`)), faces()),
  !undirected && /sample/.test(first) && btn('Record the whole chapter', () => recordAndMix(all), 'wide'), older]};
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
    const hosts = [...[P.VOICES, P.WRITERS, P.SOUNDS, P.PICTURES].flatMap(x => Object.values(x).map(p => p[1])), ...Object.keys(KINDS).map(k => settings[k].base), P.LIBRARY]
      .filter((b, i, a) => P.hostOf(b) && a.findIndex(x => P.hostOf(x) === P.hostOf(b)) === i);
    const inUse = Object.keys(KINDS).map(k => P.hostOf(settings[k].base)), used = hosts.filter(b => keyFor(b) || inUse.includes(P.hostOf(b))), spare = hosts.filter(b => !used.includes(b));
    const row = b => keyRow(b, guard(msg, async () => { const had = keyFor(b); if (!await askKey(b)) return; fill(); if (!had) offerService(b, fill); }));
    const lock = h('input', {type: 'checkbox', checked: !!S.vault.lock});
    lock.onchange = guard(msg, async () => { try { await S.vault.setLock(lock.checked); } finally { lock.checked = !!S.vault.lock; } });
    const pick = kind => listRow(null, KINDS[kind].title, settings[kind].model ? `${chosenName(kind)} on ${serviceName(settings[kind].base)}${kind === 'voice' && undirectable(settings.voice) ? `. Goes by the words${P.usesTags(settings.voice) ? ' and tags' : ''}, not by directions.` : ''}` : 'Not chosen yet', async () => { if (await chooseModel(kind)) fill(); });
    d.fill('Settings', msg,
      h('h2', {}, 'AI models'), h('div', {className: 'group'}, Object.keys(KINDS).map(pick)),
      h('h2', {}, 'API keys'), h('div', {className: 'group'}, used.map(row),
        canLock && h('label', {className: 'item switch'}, lock, h('span', {className: 'grow'}, 'Ask for my fingerprint', h('small', {}, 'Or your screen lock, before keys are used')))),
      spare.length > 0 && h('details', {className: 'fold'}, h('summary', {}, used.length ? `Add another service · ${spare.length}` : 'Add a key'), spare.map(row)),
      h('p', {className: 'soft'}, 'Keys are encrypted on this phone and never included in backups.'),
      Object.keys(S.vault.keys).length > 0 && btn('Remove saved keys', async () => { if (!blocked(anyJob()) && await ask('Remove all saved keys?', 'Remove')) { await S.vault.forget(); fill(); } }, 'quiet wide bad'),
      h('h2', {}, 'Your books'), h('div', {className: 'group'}, listRow(icon('folder'), K.state.mode ? `Automatic saving is ${K.state.paused && K.state.asked ? 'paused' : 'on'}` : K.canFolder() ? 'Save to a folder automatically' : 'Save to Downloads automatically', keepLine(), () => { d.shut(); keepMenu(); }),
        listRow(icon('save'), 'Save a full backup', 'Everything in one file, recordings included', () => { d.shut(); backup(); }), listRow(icon('file'), 'Restore a backup', 'From a folder or a file', () => { d.shut(); restoreMenu(); }),
        listRow(icon('bin'), 'Storage', 'See what recordings take up, and clear old ones', () => { d.shut(); storageSheet(); })),
      U.supported && [h('h2', {}, 'This app'), h('div', {className: 'group'}, updateRow(d))]);
  }
  fill();
}
// New versions arrive by themselves. This is for whoever would rather not wait.
function updateRow(d) {
  const row = listRow(icon('refresh'), U.state.ready ? 'Update now' : 'Check for updates', U.state.ready ? 'A new version is ready. You stay where you are.' : 'New versions install by themselves', async () => {
    const note = row.querySelector('small'), tell = text => { note.textContent = text; };
    if (row.ariaBusy === 'true') return;
    row.ariaBusy = 'true';
    try {
      tell('Checking');
      if (!U.state.ready && !await U.check()) tell('You have the newest version');
      else if (jobs.size || holds) tell('A new version is ready. It can install once the current job is finished.');
      else { d.shut(); await update(); }
    } catch { tell(navigator.onLine ? 'Could not check just now. Try again in a minute.' : 'You are offline. Try again once you are connected.'); }
    row.ariaBusy = 'false';
  }, null);
  row.querySelector('small').setAttribute('role', 'status');
  return row;
}
// The made pictures in use, and the lists that hold them all.
const wornBy = b => [b.made, ...b.roles.map(r => r.look?.file), ...b.chapters.flatMap(c => c.views || []).map(v => v.file)].filter(Boolean), isPicture = k => /^(cover|person|scene) /.test(k);
// Recordings no script uses any more, split by whether they belong to the voice model in use.
async function storageSheet() {
  const d = sheet('Storage', h('p', {className: 'soft'}, 'Adding it up'));
  const used = new Set(books.flatMap(b => [...soundKeys(b), ...b.chapters.flatMap(c => c.rows.filter(r => r.role).map(r => P.takeKey(settings.voice, b, r)))])), old = [], other = [], idle = [], spare = [], worn = new Set(books.flatMap(wornBy));
  let all = 0, spareSize = 0, oldSize = 0, otherSize = 0, idleSize = 0;
  for (const k of await S.keysOf('audio')) {
    const x = await S.get('audio', k), size = (x?.mp3?.size || x?.size || 0) + (x?.before?.mp3.size || 0);
    all += size;
    if (k.startsWith('mix ') || used.has(k)) continue;
    if (isPicture(k)) { if (!worn.has(k)) { spare.push(k); spareSize += size; } continue; }
    if (k.startsWith('sound ')) { idle.push(k); idleSize += size; continue; }
    const [base, req] = JSON.parse(k), mine = base === settings.voice.base && req.model === settings.voice.model;
    if (mine) { old.push(k); oldSize += size; } else { other.push(k); otherSize += size; }
  }
  const demoSize = (await Promise.all([...samples].map(k => S.get('kv', k)))).reduce((n, x) => n + (x?.size || 0), 0);
  all += demoSize;
  const mb = n => n < 1e9 ? `${Math.ceil(n / 1e6)} MB` : `${(n / 1e9).toFixed(1)} GB`;
  const clear = (all, what, detail = 'Getting them back would mean paying to record again.') => async () => {
    d.shut();
    if (await busy(anyJob()) || !await ask(`Delete ${what}?`, 'Delete', detail)) return;
    await navigator.locks.request('covers', () => clearing(all));
  };
  const clearing = async all => {
    // Another tab may have put one of these pictures to use since the list was made.
    const now = new Set((await Promise.all(books.map(async b => { await S.pull('books', b.id, b); return wornBy(b); }))).flat()), list = all.filter(k => !now.has(k));
    const gone = new Set(list);
    for (const k of list) { await S.del('audio', k); have.delete(k); }
    for (const b of books) {
      let changed = false;
      for (const r of b.chapters.flatMap(c => c.rows)) if (r.takes?.some(t => gone.has(t.key))) { r.takes = r.takes.filter(t => !gone.has(t.key)); if (!r.takes.length) delete r.takes; changed = true; }
      if (changed) await S.put('books', b.id, b);
    }
    for (const b of books) {
      const lists = makersOf(b).filter(x => x.list().some(y => gone.has(y.file)));
      for (const x of lists) x.put(x.list().filter(y => !gone.has(y.file)));
      if (lists.length) await S.put('books', b.id, b);
    }
    if (shelf.some(x => gone.has(x.file))) { shelf = shelf.filter(x => !gone.has(x.file)); await S.put('kv', 'sounds', shelf); }
    draw();
    say('Space cleared.');
  };
  d.fill('Storage', h('p', {className: 'soft'}, `${[...have].some(isPicture) ? 'Audio and pictures take' : 'Audio takes'} up ${mb(all)} on this phone.`), h('div', {className: 'group'},
    old.length > 0 && listRow(icon('bin'), 'Clear earlier takes', `${count(old.length, 'recording')} no script uses now, ${mb(oldSize)}`, clear(old, count(old.length, 'earlier take'))),
    other.length > 0 && listRow(icon('bin'), 'Clear takes from other voice models', `${count(other.length, 'recording')}, ${mb(otherSize)}. Needed if you switch back to that model.`, clear(other, 'recordings from other voice models')),
    idle.length > 0 && listRow(icon('bin'), 'Clear unused sounds', `${count(idle.length, 'sound')} no chapter uses now, ${mb(idleSize)}`, clear(idle, count(idle.length, 'unused sound'), `${idle.slice(0, 6).map(k => soundName({file: k})).join(', ')}${idle.length > 6 ? ` and ${idle.length - 6} more` : ''}. Sounds you made would have to be bought again.`)),
    spare.length > 0 && listRow(icon('bin'), 'Clear unused pictures', `${count(spare.length, 'made picture')} no book uses now, ${mb(spareSize)}`, clear(spare, count(spare.length, 'unused picture'), 'Getting them back would mean paying for new ones.')),
    samples.size > 0 && listRow(icon('bin'), 'Clear voice previews', `${count(samples.size, 'short clip')} of voices you tried, ${mb(demoSize)}`, async () => { d.shut(); if (!await ask('Delete the voice previews?', 'Delete', 'Hearing one of these voices again would make a new preview.')) return; for (const k of samples) await S.del('kv', k); samples = new Set(); say('Space cleared.'); }),
    everySound().length > 0 && listRow(icon('note'), 'Your sounds', 'Listen first, or delete them one by one', () => { d.shut(); nav({view: 'sounds'}); })),
  !old.length && !other.length && !idle.length && !spare.length && !samples.size && h('p', {className: 'soft'}, 'There is nothing to clear. Every recording is in use.'));
}
const keyRow = (base, onclick) => listRow(null, serviceName(base) + ' key', keyFor(base) ? 'Saved. Tap to change it.' : 'Tap to add your key', onclick, keyFor(base) ? 'check' : 'plus');
// The four kinds of model, each chosen the same way.
const KINDS = {
  writer: {title: 'Writer', services: P.WRITERS, list: P.writerModels, does: 'Writing', about: 'Finds the characters, directs every line and suggests sounds.'},
  voice: {title: 'Voices', services: P.VOICES, list: P.voiceModels, does: 'voices', about: 'Performs the lines. Your cast and recordings stay with the model they were made with, so you can always switch back.'},
  sound: {title: 'Sounds', services: P.SOUNDS, list: P.soundModels, does: 'sounds', about: 'Makes new backgrounds, effects and music from your words.'},
  picture: {title: 'Pictures', services: P.PICTURES, list: P.pictureModels, does: 'pictures', about: 'Paints covers, characters and scenes from a description.'},
};
// Some voices take no written directions, only the words and perhaps tags.
const undirectable = v => !!v.model && !P.directed(v);
const chosenName = kind => { const {name, model} = settings[kind]; return name && name !== model ? name : modelName(model); };
const offers = type => { const all = Object.values(KINDS).filter(k => k.services[type]).map(k => k.does); return all.length < 2 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`; };
// Makes sure there is a model for each kind before a job that needs it. False when you back out.
async function ready(...kinds) {
  for (const k of kinds) if (k && !settings[k].model && !await chooseModel(k)) return false;
  return true;
}
// Settings from before the app asked: what was filled in then stays as it was.
async function loadSettings() {
  const saved = await S.get('kv', 'settings'), before = !saved && (books.some(b => !b.sample) || !!S.vault.lock || Object.keys(S.vault.keys).length > 0);
  settings = {...structuredClone(P.NONE), ...saved || (before ? structuredClone(P.FIRST) : {})};
  if (!saved?.sound && (settings.maker || shelf.some(x => x.text))) {
    const type = [settings.voice, settings.writer].map(x => x.type).find(t => P.SOUNDS[t]) || 'spicy';
    settings.sound = P.soundBefore(settings.maker, type);
  }
  delete settings.maker;
  await S.put('kv', 'settings', settings);
}
// A new key usually means you want to use that service.
function offerService(base, done) {
  const name = serviceName(base), rows = Object.entries(KINDS).flatMap(([kind, k]) => {
    const type = Object.keys(k.services).find(t => P.hostOf(k.services[t][1]) === P.hostOf(base));
    return type && P.hostOf(settings[kind].base) !== P.hostOf(base) ? [[`Choose ${{writer: 'a writer', voice: 'voices', sound: 'a sound maker', picture: 'a picture maker'}[kind]}`, settings[kind].model ? `Now ${chosenName(kind)} on ${serviceName(settings[kind].base)}` : 'Not chosen yet', async () => { if (await chooseModel(kind, type)) { done(); offerService(base, done); } }]] : [];
  });
  if (rows.length) menu(`Use ${name} for`, [...rows, ['Done', 'You can change this any time in Settings', () => {}]]);
}
async function useService(kind, {type, base, model, name}) {
  // Every job goes by the voices in use. Other models can change at any time.
  if (kind === 'voice') {
    if (await elsewhere()) throw Error('The app is working in another tab. Switch once that is done.');
    if (jobs.size) throw Error(`You can change the voice model once “${nameOf(anyJob())}” is finished.`);
  }
  const cfg = {type, base, model, name}, key = type === 'custom' ? keyFor(base) : await needKey(base);
  if (kind === 'voice') {
    Object.assign(cfg, await lookup(() => P.describe(cfg, key)), {seen: Date.now(), listed: P.LISTED});
    await swapVoices(settings.voice, cfg);
    await adoptTakes(cfg);
  }
  settings[kind] = cfg;
  settings.last = {...settings.last, [kind]: {...settings.last?.[kind], [base]: model}};
  rates = {};
  await S.put('kv', 'settings', settings);
}
// Services add voices and change prices. What a model accepts stays as it was, because takes are kept under the exact request.
async function freshVoice() {
  const v = settings.voice, key = !S.vault.locked && keyFor(v.base);
  if (!key || !['spicy', 'nano', 'openrouter'].includes(v.type) || v.listed === P.LISTED && Date.now() - (v.seen || 0) < 864e5) return;
  try {
    const {voices, any, names, rate, flat, free, directs} = await P.describe(v, key);
    if (settings.voice !== v) return;
    Object.assign(v, {voices, any, names, rate, flat, ...(free != null && {free}), ...(directs != null && {directs}), seen: Date.now(), listed: P.LISTED});
    await S.put('kv', 'settings', settings);
  } catch { /* The saved details still work. */ }
}
// Files a recording and its receipt under another key as well.
async function refile(old, k) {
  const job = await S.get('jobs', old);
  await S.put('audio', k, await S.get('audio', old));
  have.add(k);
  if (job) await S.put('jobs', k, job);
}
const missingNote = (c, r, take) => c.notes = [...c.notes || [], {text: `Line ${C.speeches(c.rows).indexOf(r) + 1}: “${[...C.ownBrackets(r.source)][0].slice(1, -1)}” may be missing from the recording. Record it again to hear it`, line: r.id, take}];
// Recordings from before a change in what is sent stay with their lines. Where that left out words in the author's own brackets, the check list says which ones to hear again.
async function adoptOlder(v, again) {
  const done = await S.get('kv', 'adopted') || [], id = v.base + ' ' + v.model + ' older';
  if (done.includes(id) && !again) return;
  const jobs = new Set(await S.keysOf('jobs')), heard = new Set();
  // Auditions and earlier castings were paid for too, so every voice that was ever used with this model counts.
  for (const k of new Set([...have, ...jobs])) {
    if (!k.startsWith('["')) continue;
    const [base, req] = JSON.parse(k);
    if (base === v.base && req?.model === v.model) heard.add(req.voice ?? req.input?.voice_id);
  }
  // Files what `row` has under an older key, and says whether that leaves out words.
  const carry = async (b, row) => {
    const now = P.takeKey(v, b, row), older = have.has(now) ? [] : P.olderKeys(v, b, row), old = older.find(x => have.has(x.key));
    if (old) { await refile(old.key, now); return old.omitted && now; }
    // Bought but not here yet: it is still fetched, or asked about, and never bought again in silence.
    const open = !jobs.has(now) && older.find(x => jobs.has(x.key)), job = open && await S.get('jobs', open.key);
    if (!job?.taskId && !job?.link && !job?.sent && !job?.pending) return;
    // A submission that was never confirmed is only recognised when it is sent again exactly as it was.
    await S.put('jobs', now, {...job, ...job.pending && {req: JSON.parse(open.key)[1]}});
    jobs.add(now);
    return open.omitted && now;
  };
  for (const b of books) {
    const cast = (name, voice) => ({...b, roles: b.roles.map(x => x.name === name ? {...x, voice_id: voice} : x)});
    for (const c of b.chapters) {
      let changed = false;
      for (const r of C.speeches(c.rows)) {
        if (!r.role) continue;
        const forms = [r, ...(r.takes || []).map(t => putBack({...r}, t))].filter(x => P.olderKeys(v, b, x).length);
        if (!forms.length) continue;
        for (const voice of new Set([b.roles.find(x => x.name === r.role)?.voice_id, ...heard])) {
          const as = cast(r.role, voice), lost = forms.includes(r) && await carry(as, r);
          if (lost) { missingNote(c, r, lost); changed = true; }
          for (const t of r.takes || []) {
            const x = putBack({...r}, t), by = cast(x.role, voice), k = P.takeKey(v, by, x), was = t.key !== k && have.has(t.key) && P.olderKeys(v, by, x).find(o => o.key === t.key);
            if (!was) continue;
            // Shown once this earlier take is the one in use.
            if (!have.has(k)) { await refile(t.key, k); if (was.omitted) missingNote(c, r, k); }
            t.key = k; changed = true;
          }
        }
      }
      if (changed) await S.put('books', b.id, b);
    }
    // Someone with no lines yet auditions with a borrowed one.
    for (const role of b.roles) {
      const line = auditionLine(role, b);
      if (line && line.role !== role.name) for (const voice of heard) await carry(cast(role.name, voice), {...line, role: role.name, instructions: ''});
    }
  }
  await S.put('kv', 'adopted', [...new Set([...done, id])]);
}
// Only Seed voices used to get tags. Lines recorded with another model before that stay recorded, once per model.
async function adoptTakes(v, again) {
  await adoptOlder(v, again);
  const done = await S.get('kv', 'adopted') || [], id = v.base + ' ' + v.model + (/fish-audio\/s3/i.test(v.model) ? ' tags' : ''); // Fish S3 got its tags later than the rest.
  if (done.includes(id) && !again) return;
  for (const b of books) for (const c of b.chapters) for (const r of C.speeches(c.rows)) {
    const old = r.role && P.plainKey(v, b, r), k = old && P.takeKey(v, b, r);
    if (!old || !have.has(old) || have.has(k)) continue;
    await refile(old, k);
    if (C.ownBrackets(r.source).size) { missingNote(c, r, k); await S.put('books', b.id, b); }
  }
  await S.put('kv', 'adopted', [...new Set([...done, id])]);
}
// Each role remembers its voice per model, so switching back restores the old cast.
async function swapVoices(from, to, list = books) {
  if (!from.model) from = P.FIRST.voice;
  if (!to.model) return;
  const id = v => v.base + ' ' + v.model;
  if (id(from) === id(to)) return;
  // Services that share a voice under different IDs keep the cast as it is.
  const theirs = P.demosFor(from, demos), ours = P.demosFor(to, demos);
  const kept = v => settings.mine?.some(x => x.voice === v && P.voiceFits(x, from) && P.voiceFits(x, to)) && v;
  const twin = v => { const d = theirs.find(x => x.id === v); return d && ours.find(x => x.clip === d.clip)?.id; };
  const fixed = to.fields && !to.fields.voice_id ? 'Built-in voice' : null;
  for (const b of list) {
    for (const r of b.roles) {
      r.voices = {...r.voices, [id(from)]: r.voice_id};
      r.voice_id = fixed || r.voices[id(to)] || twin(r.voice_id) || kept(r.voice_id) || null;
    }
    await S.put('books', b.id, b);
  }
}
const ago = at => { const m = Math.floor((Date.now() - at) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : count(Math.floor(m / 1440), 'day') + ' ago'; };
const PRICED = {
  writer: {nano: 'Plan means your NanoGPT subscription covers it. Plan ×2 uses more of it. Prices are per million tokens: sent, then received.', openrouter: 'Prices are per million tokens: sent, then received.',
    spicy: 'SpicyAPI lists one price per million tokens. It lines up with what others charge for text received.'},
  voice: Object.fromEntries(['nano', 'spicy', 'openrouter'].map(t => [t, 'Prices are per 1,000 characters of text, unless they say otherwise.'])),
  sound: {},
  picture: {nano: 'Prices are for one picture.', spicy: 'Prices are for one picture at the lowest quality and size.', openrouter: 'Prices are for one picture. Models without one charge by what they use.'},
};
// Service, search, sorting and filters on one sheet. Tapping a model chooses it. The list is kept on the phone,
// so it opens at once, and is fetched again after a day or when you ask. Resolves to whether something was chosen.
const chooseModel = (kind, start) => new Promise(done => {
  const K1 = KINDS[kind], all = K1.services, using = settings[kind], label = x => x.name && x.name !== x.id ? x.name : modelName(x.id);
  // Without a choice of its own yet, you choose the service too. None is filled in for you.
  const first = start || using.type || '';
  let cfg = {type: '', base: ''}, saved = null, marks = null, order = 'name', open = ['name'], turn = 0, ok = false;
  const d = sheet(K1.title), on = new Map();
  d.done = () => done(ok);
  // Services you have a key for come first, then by name.
  const types = Object.keys(all).sort((a, b) => (a === 'custom') - (b === 'custom') || !!keyFor(all[b][1]) - !!keyFor(all[a][1]) || all[a][0].localeCompare(all[b][0]));
  const mine = x => x.id === using.model && cfg.base === using.base, last = x => settings.last?.[kind]?.[cfg.base] === x.id;
  const has = (x, group) => x.facets[group] || [], chosen = () => [...on.values()].reduce((n, s) => n + s.size, 0);
  // Choices within a group widen the list, choices in different groups narrow it.
  const fits = (x, skip) => [...on].every(([group, set]) => group === skip || !set.size || has(x, group).some(v => set.has(v)));
  const toggle = (group, v) => { const set = on.get(group) || new Set(); if (!set.delete(v)) set.add(v); on.set(group, set); };
  const find = h('input', {type: 'search', placeholder: 'Search models', ariaLabel: 'Search models', autocapitalize: 'none', oninput: () => show()});
  const list = h('div', {className: 'group long'}), info = h('p', {className: 'soft', role: 'status'}), chips = h('div', {className: 'chips'}), help = h('div'), about = h('p', {className: 'soft'}), body = h('div', {className: 'stack'});
  const known = new Map(), scored = x => { if (!known.has(x.id)) known.set(x.id, marks && P.scoreOf(x.id, marks.all)); return known.get(x.id); };
  // [label, order, whether a model has what it takes, the fact shown on each row]
  const month = t => new Date(t * 1000).toLocaleDateString('en', {month: 'short', year: 'numeric'}), size = n => n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`;
  const born = x => x.created || marks?.born && P.scoreOf(x.id, marks.born) || 0;
  const score = x => { const s = scored(x); return s ? `Score ${s[1] ? '' : 'about '}${s[0]}` : ''; };
  const ORDERS = {
    fresh: ['Newest', (a, b) => born(b) - born(a), born, x => born(x) ? month(born(x)) : ''],
    name: ['A to Z', () => 0, () => true, () => ''],
    cheap: ['Cheapest', (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9), x => x.price != null, () => ''],
    able: ['Benchmark score', (a, b) => (scored(b)?.[0] || 0) - (scored(a)?.[0] || 0) || born(b) - born(a), scored, score],
    value: ['Score for the price', (a, b) => worth(b) - worth(a), x => worth(x) > 0, score],
    reads: ['Reads most at once', (a, b) => b.reads - a.reads, x => x.reads, x => x.reads ? `Reads ${size(x.reads)} tokens` : ''],
    voices: ['Most voices', (a, b) => b.count - a.count, x => x.count, x => x.count ? count(x.count, 'voice') : ''],
  };
  // Points above a weak model for each step up in price. A plan costs nothing extra, so there the score decides.
  const worth = x => { const s = scored(x)?.[0]; return !s || x.price == null ? 0 : Math.max(.1, s - 15) / (.5 + Math.sqrt(x.price)); };
  // The name and what is worth knowing. A technical ID only tells two models with the same name apart.
  const twins = () => { const n = new Map(); for (const x of saved.list) n.set(label(x), (n.get(label(x)) || 0) + 1); return n; };
  const row = same => x => listRow(null, label(x), [mine(x) ? 'In use' : last(x) && 'Used last', ORDERS[order][3](x), has(x, 'Maker')[0], x.makes, same.get(label(x)) > 1 && x.id].filter(Boolean).join(' · '), () => take(x.id, x.name), x.cost ? h('span', {className: 'cost' + (x.plan ? ' plan' : '')}, x.cost) : null, mine(x) ? 'on' : '');
  const found = () => saved.list.filter(x => fits(x) && matches(`${x.id} ${label(x)} ${has(x, 'Maker')}`, find.value));
  async function take(model, name) {
    const from = cfg;
    info.textContent = 'Switching';
    help.replaceChildren();
    body.inert = true;
    try {
      await useService(kind, {...from, model, name});
      ok = true; d.shut(); draw();
    } catch (e) { trouble(e); }
    body.inert = false;
  }
  function trouble(e) {
    info.textContent = e.message;
    help.replaceChildren(btn(keyFor(cfg.base) ? e.status === 401 ? 'Change the key' : 'Try again' : `Add your ${serviceName(cfg.base)} key`, async () => { if ((e.status === 401 || !keyFor(cfg.base)) && !await askKey(cfg.base)) return; load(true); }, 'wide'));
    d.scrollTop = 0;
  }
  function show() {
    if (!saved) return list.replaceChildren();
    // The model in use stays on top, then the one you used last with this service.
    const hits = found().sort(ORDERS[order][1]).sort((a, b) => mine(b) - mine(a) || last(b) - last(a));
    list.replaceChildren(...hits.map(row(twins())));
    list.hidden = !hits.length;
    about.textContent = [PRICED[kind][cfg.type], ['able', 'value'].includes(order) && 'Scores run from 0 to 100 and come from Artificial Analysis, through OpenRouter. They measure general reasoning, not storytelling. “About” means estimated from Design Arena ratings.'].filter(Boolean).join(' ');
    const n = saved.list.length;
    info.textContent = `${hits.length === n ? count(n, 'model') : `${hits.length} of ${count(n, 'model')}`} · Updated ${ago(saved.at)}`;
  }
  // Only what this service tells us, and only where it would make a difference.
  const groups = () => [...new Set(saved.list.flatMap(x => Object.keys(x.facets)))].map(g => {
    const n = new Map();
    for (const x of saved.list) for (const v of has(x, g)) n.set(v, (n.get(v) || 0) + 1);
    return [g, [...n].sort((a, b) => P.BANDS.indexOf(a[0]) - P.BANDS.indexOf(b[0]) || b[1] - a[1]).map(([v]) => v), n];
  }).filter(([, values, n]) => values.length > 1 || values.length && n.get(values[0]) < saved.list.length);
  function filters() {
    const f = sheet('Filters'), parts = h('div', {className: 'stack'}), done = btn('', () => f.shut(), 'main'), wide = new Set();
    const paint = () => {
      parts.replaceChildren(...groups().map(([g, values]) => {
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
    f.fill('Filters', parts, h('div', {className: 'foot'}, done, clear));
    f.done = () => { bar(); show(); };
    paint();
  }
  const sorting = () => menu('Sort by', open.map(k => [ORDERS[k][0], '', async () => { order = k; bar(); show(); settings.sort = {...settings.sort, [kind]: k}; await S.put('kv', 'settings', settings); }, k === order ? 'on' : '']));
  function bar() {
    const quick = groups().flatMap(([g, values]) => ['Cost', 'Makes'].includes(g) ? values.filter(v => /^(Plan|Paid|Free|Music|Effects and backgrounds)$/.test(v)).map(v => [g, v]) : []), isQuick = v => quick.some(q => q[1] === v);
    const chip = (g, v) => { const b = btn(v, () => { toggle(g, v); bar(); show(); }, 'chip'); b.setAttribute('aria-pressed', !!on.get(g)?.has(v)); return b; };
    const by = btn(ORDERS[order][0], sorting, 'chip drop');
    by.ariaLabel = `Sort by: ${ORDERS[order][0]}`;
    chips.replaceChildren(...open.length > 1 ? [by] : [], ...groups().length ? [btn(chosen() ? `Filters · ${chosen()}` : 'Filters', filters, 'chip', 'gear')] : [], ...['Plan', 'Free', 'Paid', 'Effects and backgrounds', 'Music'].flatMap(v => quick.filter(q => q[1] === v)).map(([g, v]) => chip(g, v)),
      ...[...on].flatMap(([g, set]) => [...set].filter(v => !isQuick(v)).map(v => chip(g, v))));
    chips.hidden = !chips.children.length;
  }
  const again = iconBtn('refresh', 'Refresh the list', () => load(true));
  async function load(fresh) {
    const now = ++turn, {type, base} = cfg, slot = listSlot(kind, base);
    help.replaceChildren();
    again.disabled = true; again.classList.add('busy');
    info.textContent = 'Loading models';
    try {
      const kept = await S.get('kv', slot);
      let got = kept;
      if (fresh || !kept?.dated || Date.now() - kept.at > 864e5) try {
        const key = type === 'custom' ? keyFor(base) : await needKey(base), found = await lookup(() => K1.list({type, base}, key));
        got = {at: Date.now(), dated: true, list: found.sort((a, b) => label(a).localeCompare(label(b), 'en', {numeric: true, sensitivity: 'base'}))};
        await S.put('kv', slot, got);
      } catch (e) { if (!kept || fresh) throw e; }
      // Scores are the same for every service, so they are kept once. Without them, that way of sorting is simply missing.
      let rated = kind === 'writer' ? await S.get('kv', 'scores') : null;
      if (kind === 'writer' && (!rated?.born || Date.now() - rated.at > 864e5)) try { rated = {at: Date.now(), ...await P.scores()}; await S.put('kv', 'scores', rated); } catch { /* Kept as it was. */ }
      if (now !== turn) return;
      saved = got; marks = rated; known.clear();
      open = Object.keys(ORDERS).filter(k => k === 'name' || saved.list.some(ORDERS[k][2]));
      order = open.includes(settings.sort?.[kind]) ? settings.sort[kind] : open[0];
      bar(); show();
    } catch (e) { if (now === turn) { if (saved) show(); trouble(e); } }
    finally { if (now === turn) { again.disabled = false; again.classList.remove('busy'); } }
  }
  const pickType = async type => {
    let base = all[type][1];
    if (type === 'custom') {
      const was = using.type === 'custom' ? using.base : settings.own || '';
      base = (await askText('Address of the service', was, {type: 'url', placeholder: 'https://example.com/v1', autocapitalize: 'none'}, h('p', {className: 'soft'}, 'Any service that works like OpenAI’s. It ends in /v1 most of the time.')))?.replace(/\/+$/, '');
      if (!base) return;
      if (!base.startsWith('https://') || !P.hostOf(base)) return ask('Enter an address that starts with https://', 'OK');
      settings.own = base;
    }
    use({type, base});
  };
  function use(next) {
    cfg = next; saved = null; on.clear(); find.value = '';
    const row = h('div', {className: 'chips', role: 'group', ariaLabel: 'Service'}, types.map(t => h('button', {type: 'button', className: 'chip', ariaPressed: String(t === cfg.type), onclick: () => { if (t !== cfg.type || t === 'custom') pickType(t); }}, all[t][0])));
    body.replaceChildren(row, h('div', {className: 'seek'}, find, again), chips, info, help, list, about,
      btn('Type a model name', async () => { const m = await askText('Model name', cfg.base === using.base ? using.model : '', {autocapitalize: 'none'}); if (m) take(m); }, 'quiet wide'));
    chips.replaceChildren(); list.replaceChildren(); about.textContent = '';
    row.querySelector('[aria-pressed=true]')?.scrollIntoView({block: 'nearest', inline: 'center'});
    load();
  }
  d.fill(K1.title, h('p', {className: 'soft'}, K1.about), body);
  if (first && all[first]) use(first === 'custom' ? {type: first, base: using.base} : {type: first, base: all[first][1]});
  else body.replaceChildren(h('h2', {}, 'Which service do you use?'), h('div', {className: 'group'}, types.map(t => listRow(null, all[t][0], t === 'custom' ? 'Your own address, if it works like OpenAI' : `${offers(t)}${keyFor(all[t][1]) ? ' · key saved' : ''}`, () => pickType(t)))), h('p', {className: 'soft'}, 'You need an account and an API key with one of them. Prices and models are theirs, and you can mix services.'));
});

// ---------- shell ----------
function draw() {
  onTick = () => {};
  const v = {library: libraryView, book: bookView, new: newView, chapter: chapterView, read: readView, sounds: shelfView}[route.view](), dark = matchMedia('(prefers-color-scheme:dark)').matches;
  document.documentElement.style.setProperty('--h', book ? hueOf(book) : 275);
  document.body.dataset.view = v.view || route.view;
  document.querySelector('meta[name=theme-color]').content = v.view === 'welcome' ? '#2b2350' : dark ? '#15131c' : '#ffffff';
  $('title').textContent = v.title || '';
  if (!jobs.size) document.title = book ? `${book.title} · Audiobook Studio` : 'Audiobook Studio';
  $('more').replaceChildren(icon(v.more ? 'more' : 'gear'));
  $('more').ariaLabel = v.more ? 'More' : 'Settings';
  $('more').onclick = v.more || openSettings;
  $('tabs').hidden = !v.tabs;
  if (v.tabs && $('tabs').of !== v.tabs) {
    $('tabs').of = v.tabs;
    $('tabs').ariaLabel = v.tabs === HOME ? 'Home' : 'Chapter';
    $('tabs').replaceChildren(...v.tabs.map(([tab, name, ic]) => { const b = btn(name, () => { if (b.hasAttribute('aria-current')) return; if (v.tabs === HOME) nav({...route, view: tab}, true); else go(tab); }, '', ic || tab); b.dataset.tab = tab; return b; }));
  }
  const here = v.tabs === HOME ? route.view : route.tab;
  for (const b of $('tabs').children) if (b.dataset.tab === here) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  // A chapter that is being worked on leads to its progress.
  const job = route.view === 'chapter' && jobOn(chapter), y = scrollY, [label, fn, ic] = (job ? ['See progress', () => { if (jobs.has(job)) shrink(job, false); else draw(); }] : v.action) || [];
  $('action').hidden = !label;
  $('view').replaceChildren(...v.body.flat().filter(Boolean));
  $('action').replaceChildren(...(ic ? [icon(ic)] : []), label || '');
  $('action').onclick = fn;
  mini();
  scrollTo(0, y);
}
// Whatever sits at the bottom, the page and its messages keep clear of it.
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--dock', Math.ceil(e.borderBoxSize?.[0]?.blockSize ?? $('dock').offsetHeight) + 'px')).observe($('dock'));
$('back').append(icon('back'));
$('dismiss').append(icon('close'));
$('stop').onclick = () => { if (front) stopJob(front); };
$('dismiss').onclick = () => say('');
$('shrink').onclick = () => { if (front) shrink(front, true); };
$('job').onclick = () => { if (jobs.size > 1) jobsSheet(); else if (jobs.size) shrink(anyJob(), false); };
$('tell').onclick = async () => { await Notification.requestPermission(); $('tell').hidden = Notification.permission !== 'default'; };
addEventListener('beforeunload', e => { if (jobs.size) e.preventDefault(); });

try {
  [demos, tags] = await Promise.all([fetch('voices.json').then(r => r.json()), fetch('tags-seed.md').then(r => r.text()).then(C.parseTags).then(C.knowTags)]);
  for (const [k, md] of await Promise.all(P.GUIDES.map(async k => [k, await (await fetch(`tags-${k}.md`)).text()]))) guides[k] = C.readGuide(md);
  await S.vault.load();
  books = await S.all('books');
  have = new Set((await S.keysOf('audio')).filter(k => !k.startsWith('mix ')));
  places = await S.get('kv', 'places') || {};
  shelf = await S.get('kv', 'sounds') || [];
  Object.assign(loose, await S.get('kv', 'spent'));
  samples = new Set((await S.keysOf('kv')).filter(k => String(k).startsWith('demo ')));
  await loadSettings();
  await adoptTakes(settings.voice);
  await oldCosts();
  draft = await S.get('kv', 'draft') || {};
  if (typeof draft.text === 'string') draft = {[draft.book || '']: draft};
  await typedGuides();
  // A reload stays where you were. A fresh start opens your books.
  const to = history.state?.view ? history.state : {view: 'library', depth: 0};
  history.replaceState(to, '');
  await K.load();
  await open(to);
  K.start(keeper, () => { if (['library', 'book'].includes(route.view) && !document.querySelector('dialog') && (K.state.paused || K.state.gone || K.state.error || document.querySelector('.keep'))) draw(); });
  const at = await U.start({calm, flush: K.flush, changed: offer});
  if (at !== null) { scrollTo(0, at); say('Updated to the newest version.'); }
  // The phone closed the app in the middle of something.
  // Another tab may still be busy with it, so this only counts when nobody works on that book.
  const {held} = await navigator.locks.query(), cuts = [];
  for (const k of (await S.keysOf('kv')).filter(k => String(k).startsWith('unfinished'))) {
    const cut = await S.get('kv', k), b = books.find(x => x.id === cut?.book), c = b?.chapters.find(x => x.id === cut.chapter);
    if (!c) { await S.del('kv', k); continue; }
    if (held.some(x => x.name === 'work ' + b.id || x.name === 'studio-work' && x.mode === 'exclusive')) continue;
    // Earlier versions ran one job at a time and had a single note.
    if (k === 'unfinished') { await S.put('kv', noteAt(c.id), cut); await S.del('kv', k); }
    if (!cuts.some(x => x.c === c)) cuts.push({cut, b, c});
  }
  const which = cuts.length > 3 ? count(cuts.length, 'chapter') : cuts.map(x => `“${x.c.name}”`).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const again = cuts.length && ask('Pick up where you left off?', 'Continue', `${which} ${cuts.length > 1 ? 'were' : 'was'} interrupted. Everything finished so far is saved.`);
  holds--;
  if (!cuts.length && at === null) typedBefore();
  // The note stays until the job has run again, or you say no to it.
  if (cuts.length && !await again) for (const {cut} of cuts) await settleUp(cut);
  else for (const {cut, b, c} of cuts) {
    book = b;
    await openChapter(c, true);
    const rows = id => lines().filter(r => id.includes(r.id)), several = cuts.length > 1;
    if (['tags', 'line'].includes(cut.kind)) await go('script');
    // The next one starts as soon as this one is under way.
    const started = new Promise(begun => { picking = {cut, begun, ...several && {small: true}}; });
    const ran = ({cast: autoCast, words: autoWords, sounds: chooseSounds, scenes: findScenes, tags: () => tagPass(rows(cut.ids), cut.fresh), record: () => recordAndMix(cut.sample ? sampleOf() : lines()), line: () => record(rows([cut.id])),
      direct: () => autoDirect(cut.redo, cut.who), tell: () => tellNow({name: cut.name, chapters: cut.chapters, lines: cut.lines}), prepare: () => isCast(c) ? autoDirect() : prepare()})[cut.kind]();
    await (several ? Promise.race([ran, started]) : ran);
  }
} catch (e) {
  say('The app could not start: ' + e.message, true);
  // A version that will not open must still let the next one in.
  U.start({calm: () => !jobs.size, flush: () => {}, changed: () => {}});
}
