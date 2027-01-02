// Keeps copies outside the browser: a folder that is always up to date, or files in Downloads where a browser has no folders.
import * as S from './store.js';
import {zip, unzip} from './zip.js';

const DIR = 'Audiobook Studio backup';
export const canFolder = () => typeof window.showDirectoryPicker === 'function';
// was: what the last copy to Downloads started from, so that copy can be made again.
// mode: '', 'folder' or 'downloads'. takes: recordings already saved. files: finished chapters already saved, by chapter.
const FRESH = {mode: '', handle: null, takes: [], files: {}, sounds: {}, books: '', mark: '', index: 0, at: 0, part: 0, later: 0, was: null};
export const state = {...FRESH, paused: false, gone: false, busy: false, error: '', asked: false};
let source, notice = () => {}, timer = 0, dirty = false, running = null, asking = null;

const remember = () => S.put('kv', 'keep', Object.fromEntries(Object.keys(FRESH).map(k => [k, state[k]])));
const names = new Map();
// Recordings are filed under a fingerprint of everything that went into them.
async function nameOf(key) {
  if (!names.has(key)) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
    names.set(key, [...d.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join(''));
  }
  return names.get(key);
}
const TYPES = {'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/ogg': '.ogg', 'audio/flac': '.flac', 'audio/webm': '.webm'};
export const kindOf = async blob => { const b = new Uint8Array(await blob.slice(0, 4).arrayBuffer()); return b[0] === 0x52 && b[1] === 0x49 ? '.wav' : b[0] === 0xff && b[1] === 0xd8 ? '.jpg' : b[0] === 0xff || b[0] === 0x49 ? '.mp3' : TYPES[blob.type] || '.audio'; };
const safe = s => s.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 90).trim() || 'Untitled';
const json = x => new Blob([JSON.stringify(x)], {type: 'application/json'});
const inspect = async () => {
  const keys = (await S.keysOf('audio')).filter(k => !String(k).startsWith('mix '));
  return {keys, map: Object.fromEntries(await Promise.all(keys.map(async k => [await nameOf(k), k])))};
};

const dirOf = (root, path) => path.reduce(async (d, name) => (await d).getDirectoryHandle(name, {create: true}), Promise.resolve(root));
async function put(root, path, blob) {
  const dir = await dirOf(root, path.slice(0, -1)), file = await dir.getFileHandle(path.at(-1), {create: true}), w = await file.createWritable();
  try { await w.write(blob); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; }
  // Saved means it is really there.
  if ((await file.getFile()).size !== blob.size) throw Error(`“${path.at(-1)}” did not arrive in the folder.`);
}
// A file that never finishes must not hold up everything after it.
const within = (ms, work, text) => { let t; return Promise.race([work, new Promise((ok, no) => { t = setTimeout(() => no(Error(text)), ms); })]).finally(() => clearTimeout(t)); };
const write = (root, path, blob) => within(12e4, put(root, path, blob), `Your phone did not finish writing “${path.at(-1)}”.`);
// What the folder really holds, looked at once per visit. Anything missing is saved again.
let looked = false;
async function look(root) {
  const there = await listing(root), has = async path => { try { let d = root; for (const p of path.slice(0, -1)) d = await d.getDirectoryHandle(p); await d.getFileHandle(path.at(-1)); return true; } catch (e) { if (e.name !== 'NotFoundError') throw e; return false; } };
  state.takes = state.takes.filter(n => there.has(n));
  if (!await has([DIR, 'books.json'])) state.books = '';
  if (!await has([DIR, 'recordings.json'])) state.index = -1;
  for (const [id, f] of Object.entries(state.files)) if (!await has(f.path)) delete state.files[id];
  for (const [file, as] of Object.entries(state.sounds)) if (!await has(['Your sounds', as])) delete state.sounds[file];
  looked = true;
}
async function erase(root, path) {
  try {
    let dir = root;
    for (const p of path.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
    await dir.removeEntry(path.at(-1));
  } catch (e) { if (e.name !== 'NotFoundError') throw e; }
}
const listing = async root => {
  const out = new Map();
  try { for await (const f of (await (await root.getDirectoryHandle(DIR)).getDirectoryHandle('Recordings')).values()) if (f.kind === 'file') out.set(f.name.split('.')[0], f); }
  catch (e) { if (e.name !== 'NotFoundError') throw e; }
  return out;
};

// Your sounds as files you can find by name. A renamed or deleted one takes its old file with it.
async function soundFiles(root) {
  const want = {}, taken = new Set();
  for (const {file, name} of source.sounds()) {
    const blob = await S.get('audio', file);
    if (!blob) continue;
    const base = safe(name), end = await kindOf(blob);
    let as = base + end;
    for (let n = 2; taken.has(as.toLowerCase()); n++) as = `${base} ${n}${end}`;
    taken.add(as.toLowerCase());
    want[file] = as;
  }
  const was = state.sounds, keep = new Set(Object.values(want));
  for (const [file, as] of Object.entries(want)) if (was[file] !== as) await write(root, ['Your sounds', as], await S.get('audio', file));
  for (const as of Object.values(was)) if (!keep.has(as)) await erase(root, ['Your sounds', as]);
  state.sounds = want;
}
// Folders do not tell large and small letters apart.
const spot = path => path.join('/').toLowerCase();
// Every finished chapter gets a file of its own, also when two share a name. One that has a name keeps it.
function allocate(list) {
  const here = new Set(list.map(f => f.id)), still = source.chapters?.(), taken = new Set(), out = new Map(), count = new Map();
  for (const f of Object.values(state.files)) count.set(spot(f.path), (count.get(spot(f.path)) || 0) + 1);
  for (const [id, f] of Object.entries(state.files)) {
    // Two chapters in one file, from before names were checked: nobody knows whose it is, so both are saved again.
    if (count.get(spot(f.path)) > 1) f.sig = ''; else if (!here.has(id) && (!still || still.has(id))) taken.add(spot(f.path));
  }
  const nth = (f, n) => [safe(f.book), safe(f.name) + (n > 1 ? ` (${n})` : '') + '.mp3'];
  const give = (f, path) => { taken.add(spot(path)); out.set(f.id, path); };
  for (const f of list) {
    const was = state.files[f.id], base = spot(nth(f, 1)).slice(0, -4);
    if (was && !taken.has(spot(was.path)) && spot(was.path).startsWith(base) && /^( \(\d+\))?\.mp3$/.test(spot(was.path).slice(base.length)) && was.path[0] === safe(f.book)) give(f, was.path);
  }
  for (const f of list) if (!out.has(f.id)) { let n = 1; while (taken.has(spot(nth(f, n)))) n++; give(f, nth(f, n)); }
  return out;
}
async function toFolder() {
  const root = state.handle, {keys, map} = await inspect(), now = new Set(Object.keys(map));
  const data = source.books();
  // An empty app never overwrites or clears a backup.
  if (!data.count) return;
  if (!looked) await look(root);
  // Only after looking: what is gone from the folder is saved again.
  const had = new Set(state.takes);
  if (data.text !== state.books) { await write(root, [DIR, 'books.json'], new Blob([data.text], {type: 'application/json'})); state.books = data.text; }
  let fresh = 0;
  for (const key of keys) {
    const name = await nameOf(key);
    if (had.has(name)) continue;
    const blob = await S.get('audio', key);
    if (!blob) continue;
    await write(root, [DIR, 'Recordings', name + await kindOf(blob)], blob);
    had.add(name);
    state.takes = [...had];
    if (!(++fresh % 10)) { await write(root, [DIR, 'recordings.json'], json(map)); await remember(); }
  }
  const old = [...had].filter(n => !now.has(n));
  if (old.length) for (const n of old) { for (const end of ['.wav', '.mp3', '.audio', '.jpg', ...new Set(Object.values(TYPES))]) await erase(root, [DIR, 'Recordings', n + end]); had.delete(n); }
  state.takes = [...had];
  if (fresh || old.length || state.index !== keys.length) { await write(root, [DIR, 'recordings.json'], json(map)); state.index = keys.length; }
  await soundFiles(root);
  const done = await source.finished(), paths = allocate(done);
  for (const f of done) {
    const path = paths.get(f.id), was = state.files[f.id];
    if (was?.sig === f.sig && spot(was.path) === spot(path)) continue;
    await write(root, path, await f.make());
    state.files[f.id] = {sig: f.sig, path};
    // A renamed chapter replaces its old file, unless another chapter has that name now.
    if (was && spot(was.path) !== spot(path) && ![...paths.values()].some(x => spot(x) === spot(was.path)) && !Object.entries(state.files).some(([id, x]) => id !== f.id && spot(x.path) === spot(was.path))) await erase(root, was.path);
  }
  state.at = Date.now();
  await remember();
}
// Everything the app needs to start over, as one file. `skip` leaves out recordings that are already saved.
export async function pack(skip = new Set(), progress) {
  const {keys, map} = await inspect(), files = [{name: `${DIR}/books.json`, load: async () => new Blob([source.books().text])}, {name: `${DIR}/recordings.json`, load: async () => json(map)}];
  for (const key of keys) {
    const name = await nameOf(key);
    if (skip.has(name)) continue;
    const blob = await S.get('audio', key);
    if (blob) files.push({name: `${DIR}/Recordings/${name}${await kindOf(blob)}`, load: async () => blob});
  }
  return {blob: await zip(files, n => progress?.(n, files.length)), takes: Object.keys(map), fresh: files.length - 2};
}
const stamp = () => new Date().toLocaleDateString('en-CA');
async function toDownloads() {
  const {count, mark} = source.books();
  if (!count) return;
  const got = await pack(new Set(state.takes)), was = {takes: state.takes, mark: state.mark, files: {...state.files}};
  let sent = false;
  // A script that changed is worth keeping too, also when nothing was recorded.
  if (got.fresh || mark !== state.mark) { source.download(got.blob, `Audiobook backup ${stamp()} part ${++state.part}.zip`); state.takes = got.takes; state.mark = mark; sent = true; }
  for (const f of await source.finished()) {
    if (state.files[f.id]?.sig === f.sig) continue;
    await new Promise(r => setTimeout(r, 1200));
    source.download(await f.make(), `${safe(f.book)} - ${safe(f.name)}.mp3`);
    state.files[f.id] = {sig: f.sig, path: []};
    sent = true;
  }
  if (sent) state.was = was;
  state.at = Date.now();
  await remember();
}

// Saves whatever is new. Only one save runs at a time, here and in other tabs.
export function save() {
  clearTimeout(timer); timer = 0;
  if (!state.mode || state.paused) return Promise.resolve();
  if (running) { dirty = true; return running; }
  state.busy = true; notice();
  return running = (async () => {
    try {
      await navigator.locks.request('studio-keep', async () => { do { dirty = false; await (state.mode === 'folder' ? toFolder() : toDownloads()); } while (dirty && state.mode === 'folder'); });
      state.error = ''; state.gone = false;
    } catch (e) {
      const refused = e.name === 'NotAllowedError' || e.name === 'SecurityError';
      if (refused && !await allowed()) { state.paused = true; state.asked = false; }
      else if (refused) state.error = 'Your phone does not let the app write there. Another folder may work.';
      else if (e.name === 'NotFoundError') { state.gone = true; looked = false; }
      else state.error = e.name === 'QuotaExceededError' ? 'Your phone is out of space.' : e.message;
    }
    state.busy = false; running = null; notice();
  })();
}
// A browser does not say whether a download arrived, so the last copy can be made again.
export async function again() {
  await running;
  if (!state.was) return;
  Object.assign(state, state.was, {was: null});
  await save();
}
// Downloads go out once a job has finished, never while you type.
export const finished = () => state.mode === 'downloads' && save();
const soon = () => { if (state.mode === 'folder' && !timer) timer = setTimeout(save, 4000); };
S.changes.addEventListener('change', soon);
// Files may have been moved or deleted while you were away.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { looked = false; check(); } else if (timer) save(); });
// Finishes whatever is still on its way to the folder.
export const flush = () => within(1e4, Promise.resolve(timer ? save() : running), '').catch(() => {});

// A phone may take the folder back when the app was closed or away for long, and only a tap may ask for it again.
const allowed = async () => await state.handle.queryPermission?.({mode: 'readwrite'}) === 'granted';
async function check() {
  if (state.mode !== 'folder' || state.paused || await allowed()) return;
  Object.assign(state, {paused: true, asked: false});
}
// So the first tap does, wherever it lands. If the answer is no, the app says so and leaves it at that.
document.addEventListener('click', e => {
  if (state.mode === 'folder' && state.paused && !state.asked && !e.target.closest('input,label,.keep')) resume().catch(() => {});
}, true);

// Before the first screen, so it never asks for what you already chose.
export async function load() {
  Object.assign(state, await S.get('kv', 'keep'));
  // Books open whatever the folder answers.
  await check().catch(() => Object.assign(state, {paused: true, asked: false}));
}
export function start(from, changed) {
  source = from; notice = changed;
  if (state.mode !== 'folder') return;
  if (!state.paused) soon();
  notice();
}
// This has to come from a tap.
export function resume() {
  return asking ??= (async () => {
    try { state.paused = await state.handle.requestPermission({mode: 'readwrite'}) !== 'granted'; }
    finally { state.asked = true; asking = null; looked = false; notice(); }
    await save();
  })();
}
export async function later() { state.later = Date.now(); await remember(); }
export async function off() { await running; looked = false; Object.assign(state, structuredClone(FRESH), {paused: false, gone: false, error: ''}); await remember(); notice(); }
export async function downloads() { await off(); state.mode = 'downloads'; await remember(); notice(); }

// Returns the backup already in the folder, if it holds books.
export async function choose() {
  const handle = await window.showDirectoryPicker({id: 'audiobooks', mode: 'readwrite', startIn: 'music'}), old = await fromFolder(handle);
  return {handle, old};
}
export async function use(handle, old) {
  await off();
  if (old) {
    // A backup you did not bring back is set aside, never overwritten.
    const tag = ` ${stamp()} ${Date.now().toString(36)}.json`;
    for (const n of ['books', 'recordings']) { const f = await old.read(n + '.json'); if (f) await write(handle, [DIR, n + tag], f); }
  }
  const there = await listing(handle), {map} = await inspect();
  Object.assign(state, {mode: 'folder', handle, takes: Object.keys(map).filter(n => there.has(n))});
  await remember();
  await save();
}

// ---------- bringing a backup back ----------
// Each source answers read(name) for the two lists and take(fingerprint) for a recording.
async function fromFolder(handle) {
  let dir;
  try { dir = await handle.getDirectoryHandle(DIR); } catch (e) {
    if (e.name !== 'NotFoundError') throw e;
    // The backup folder itself was chosen.
    try { await handle.getFileHandle('books.json'); dir = handle; } catch { return null; }
  }
  const read = async name => { try { return await (await dir.getFileHandle(name)).getFile(); } catch { return null; } };
  if (!await read('books.json')) return null;
  const files = new Map();
  try { for await (const f of (await dir.getDirectoryHandle('Recordings')).values()) files.set(f.name.split('.')[0], f); } catch { /* No recordings yet. */ }
  return {read, take: async n => (await files.get(n)?.getFile()) || null};
}
export const openFolder = async () => fromFolder(await window.showDirectoryPicker({id: 'audiobooks', mode: 'read'}));
// Several parts count as one backup. The newest list of books wins.
export async function openFiles(files) {
  const lists = [], takes = new Map(), maps = [];
  for (const f of [...files].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'en', {numeric: true}))) {
    if (new Uint8Array(await f.slice(0, 2).arrayBuffer())[0] !== 0x50) { lists.push(f); continue; }
    for (const [name, load] of await unzip(f)) {
      if (name.endsWith('/books.json')) lists.push(await load());
      else if (name.endsWith('/recordings.json')) maps.push(JSON.parse(await (await load()).text()));
      else if (name.includes('/Recordings/')) takes.set(name.split('/').pop().split('.')[0], load);
    }
  }
  return {files: [...files], read: async n => n === 'books.json' ? lists.at(-1) || null : json(Object.assign({}, ...maps)), take: async n => (await takes.get(n)?.()) || null};
}
// A backup together with files chosen later, for recordings the first one lacks.
export const both = (a, b) => ({read: async n => {
  const [x, y] = [await a.read(n), await b.read(n)];
  return n === 'recordings.json' && x && y ? json({...JSON.parse(await y.text()), ...JSON.parse(await x.text())}) : x || y;
}, take: async n => await a.take(n).catch(() => null) || b.take(n)});
const listed = async from => { const f = await from.read('recordings.json'); return Object.entries(f ? JSON.parse(await f.text()) : {}).filter(([, key]) => typeof key === 'string'); };
// What a backup should hold and what it does, before anything is changed: {all, missing}.
export async function survey(from, have, progress = () => {}) {
  const list = await listed(from);
  let missing = 0;
  for (const [i, [name, key]] of list.entries()) {
    if (!(i % 20)) progress(i, list.length);
    if (!have.has(key) && !(await from.take(name).catch(() => null))?.size) missing++;
  }
  return {all: list.length, missing};
}
// Copies recordings that are missing here. Returns how many came back, and how many did not.
export async function recordings(from, have, progress) {
  const map = (await listed(from)).filter(([, key]) => !have.has(key));
  let n = 0;
  for (const [i, [name, key]] of map.entries()) {
    // One damaged recording does not hold back the rest.
    const data = await from.take(name).then(b => b?.size ? b.arrayBuffer() : null).catch(() => null);
    progress(i + 1, map.length);
    if (!data) continue;
    // A copy, because the file it came from may move.
    await S.put('audio', key, new Blob([data]));
    have.add(key); n++;
  }
  return {takes: n, missing: map.length - n};
}
