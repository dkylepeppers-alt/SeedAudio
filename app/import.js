// Turns an EPUB, Word or text file into chapters. The words are never changed, only divided.
import {unzip} from './zip.js';
import {isDivider} from './core.js';

const count = s => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
const tidy = s => s.replace(/[\u00ad\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
// A line of nothing but ornaments is a scene break.
const line = s => isDivider(s) ? '*' : s;
const join = list => list.join('\n\n');
// Parts of a book that are not usually read aloud. They are offered, but not ticked.
const EXTRA = /^(cover|title( page)?|half ?title|copyright.*|colophon|(table of )?contents|toc|index|also by.*|(other )?books by.*|about the (author|publisher).*|acknowledge?ments?|dedication|newsletter.*|(foot|end)?notes|bibliography|landmarks|imprint|praise for.*|advertisement|list of (illustrations|figures|tables)|opening pages)\b[\s.:]*$/i;

function parse(text, type) {
  let d = new DOMParser().parseFromString(text, type);
  if (type !== 'text/html' && d.querySelector('parsererror')) {
    if (type === 'application/xml') throw Error('This file is damaged and could not be read.');
    d = new DOMParser().parseFromString(text, 'text/html');
  }
  return d;
}
const named = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const resolve = (base, href) => {
  const [path, id = ''] = href.split('#'), parts = path ? base.split('/').slice(0, -1) : base.split('/');
  let clean = path;
  try { clean = decodeURIComponent(path); } catch { /* Not encoded. */ }
  for (const p of clean.split('/')) if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
  return [parts.join('/'), id];
};

const BLOCK = new Set('address article aside blockquote body caption center dd div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main ol p pre section table tr ul'.split(' '));
const SKIP = new Set('head script style template svg math audio video img object iframe rt rp'.split(' '));
// Adds a page's paragraphs to `out` and notes where each anchor lands.
function paragraphs(root, out, anchor) {
  let run = '';
  const flush = () => { const s = tidy(run); run = ''; if (s) out.push(line(s)); };
  const walk = node => {
    if (node.nodeType === 3 || node.nodeType === 4) { run += node.data; return; }
    if (node.nodeType !== 1) return;
    const tag = node.localName.toLowerCase(), kind = node.getAttribute('epub:type') || node.getAttribute('role') || '';
    // Markers such as a small raised 1 belong to footnotes, not to the sentence.
    if (SKIP.has(tag) || node.hasAttribute('hidden') || /noteref|pagebreak/.test(kind)) return;
    const block = BLOCK.has(tag);
    if (block) flush();
    if (node.id) anchor(node.id);
    if (tag === 'a' && node.getAttribute('name')) anchor(node.getAttribute('name'));
    if (tag === 'hr') { if (out.length && out.at(-1) !== '*') out.push('*'); return; }
    if (tag === 'br') return flush();
    node.childNodes.forEach(walk);
    if (block) flush(); else if (tag === 'td' || tag === 'th') run += ' ';
  };
  walk(root);
  flush();
}

// marks: [{name, at, kids}] in reading order. Cuts the paragraphs at each one.
function divide(paras, marks) {
  const flat = [];
  const pick = list => list.forEach((m, i) => {
    const kids = (m.kids || []).filter(k => k.at != null && k.at >= m.at);
    // Headings inside a chapter that already has text of its own are sections, not chapters.
    const own = kids.length ? count(join(paras.slice(m.at, kids[0].at))) : 0;
    flat.push({name: m.name, at: m.at, group: kids.length > 0 && own <= 300});
    if (kids.length && own <= 300) pick(kids);
  });
  pick(marks.filter(m => m.at != null));
  flat.sort((a, b) => a.at - b.at);
  const out = [];
  let carry = [];
  if (flat[0]?.at > 0) out.push({name: 'Opening pages', paras: paras.slice(0, flat[0].at)});
  for (const [i, m] of flat.entries()) {
    const mine = paras.slice(m.at, flat[i + 1]?.at ?? paras.length);
    // "Part One" with nothing under it but its title goes with the chapter that follows.
    if (m.group && count(join(mine)) <= count(m.name) + 12) { carry.push(...mine); continue; }
    if (!mine.length) continue;
    out.push({name: m.name, paras: [...carry, ...mine]});
    carry = [];
  }
  if (carry.length) out.push({name: 'Closing pages', paras: carry});
  return out.map(({name, paras}) => {
    while (paras.at(-1) === '*') paras = paras.slice(0, -1);
    return {name: tidy(name).slice(0, 120) || 'Chapter', text: join(paras), words: count(join(paras)), extra: EXTRA.test(tidy(name))};
  }).filter(c => c.words);
}

async function epub(files) {
  const text = async path => { const f = files.get(path); if (!f) throw Error('Part of this book is missing from the file.'); return (await f()).text(); };
  if (files.has('META-INF/encryption.xml')) {
    // Scrambled fonts are harmless. Anything else is a shop's copy protection.
    const locked = named(parse(await text('META-INF/encryption.xml'), 'application/xml'), 'EncryptedData').some(e => {
      const how = named(e, 'EncryptionMethod')[0]?.getAttribute('Algorithm') || '';
      return !/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(how);
    });
    if (locked) throw Error('This book is copy protected, so other apps cannot read it.');
  }
  const opfPath = named(parse(await text('META-INF/container.xml'), 'application/xml'), 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw Error('This is not a readable EPUB.');
  const opf = parse(await text(opfPath), 'application/xml'), items = new Map(named(opf, 'item').map(i => [i.getAttribute('id'), {path: resolve(opfPath, i.getAttribute('href') || '')[0], type: i.getAttribute('media-type'), props: i.getAttribute('properties') || ''}]));
  const paras = [], starts = new Map(), anchors = new Map(), pages = [];
  for (const ref of named(opf, 'itemref')) {
    const it = items.get(ref.getAttribute('idref'));
    if (!it || !files.has(it.path) || !/html/.test(it.type) || /\bnav\b/.test(it.props) && ref.getAttribute('linear') === 'no') continue;
    const page = parse(await text(it.path), 'application/xhtml+xml'), at = paras.length;
    starts.set(it.path, at);
    paragraphs(page.body || page.documentElement, paras, id => { const k = it.path + '#' + id; if (!anchors.has(k)) anchors.set(k, paras.length); });
    const head = ['h1', 'h2', 'h3'].map(h => named(page, h)[0]).find(Boolean);
    if (paras.length > at) pages.push({name: tidy(head?.textContent || '') || (/\bnav\b/.test(it.props) ? 'Contents' : ''), at});
  }
  const where = (base, href) => { const [path, id] = resolve(base, href || ''); return anchors.get(path + '#' + id) ?? starts.get(path) ?? null; };
  let marks = [];
  const nav = [...items.values()].find(i => /\bnav\b/.test(i.props)), ncx = items.get(named(opf, 'spine')[0]?.getAttribute('toc')) || [...items.values()].find(i => i.type === 'application/x-dtbncx+xml');
  if (nav && files.has(nav.path)) {
    const page = parse(await text(nav.path), 'application/xhtml+xml'), all = named(page, 'nav'), toc = all.find(n => n.getAttribute('epub:type') === 'toc') || all[0];
    const read = ol => ol ? [...ol.children].filter(li => li.localName === 'li').map(li => {
      const label = [...li.children].find(e => e.localName !== 'ol'), kids = read([...li.children].find(e => e.localName === 'ol')), a = label?.localName === 'a' ? label : label && named(label, 'a')[0];
      return {name: tidy(label?.textContent || ''), at: a ? where(nav.path, a.getAttribute('href')) : kids.find(k => k.at != null)?.at ?? null, kids};
    }) : [];
    marks = read(toc && named(toc, 'ol')[0]);
  }
  if (!marks.some(m => m.at != null) && ncx && files.has(ncx.path)) {
    const read = node => [...node.children].filter(e => e.localName === 'navPoint').map(p => {
      const child = n => [...p.children].find(e => e.localName === n);
      return {name: tidy(child('navLabel')?.textContent || ''), at: where(ncx.path, child('content')?.getAttribute('src')), kids: read(p)};
    });
    const map = named(parse(await text(ncx.path), 'application/xml'), 'navMap')[0];
    if (map) marks = read(map);
  }
  const places = new Set(marks.flatMap(function deep(m) { return [m.at, ...(m.kids || []).flatMap(deep)]; }).filter(x => x != null));
  // A list with a single entry says nothing, so every page starts a chapter instead.
  if (places.size < 2) marks = pages.map((p, i) => ({name: p.name || `Section ${i + 1}`, at: p.at}));
  const meta = n => tidy(named(opf, n)[0]?.textContent || ''), coverId = named(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const art = [...items.values()].find(i => /cover-image/.test(i.props)) || items.get(coverId), pic = art && /^image\//.test(art.type) && files.get(art.path);
  return {title: meta('title'), author: named(opf, 'creator').map(c => tidy(c.textContent)).filter(Boolean).join(', '), picture: pic ? new Blob([await pic()], {type: art.type}) : null, chapters: divide(paras, marks)};
}

async function docx(files) {
  const read = async path => files.has(path) ? parse(await (await files.get(path)()).text(), 'application/xml') : null;
  const body = await read('word/document.xml'), styles = await read('word/styles.xml'), core = await read('docProps/core.xml');
  if (!body) throw Error('This is not a readable Word document.');
  const attr = (e, n) => e?.getAttribute('w:' + n) ?? e?.getAttributeNS(e.namespaceURI, n) ?? '';
  const levels = new Map(styles ? named(styles, 'style').map(s => [attr(s, 'styleId'), Number(attr(named(s, 'name')[0], 'val').match(/^heading (\d)$/i)?.[1]) || 0]) : []);
  const paras = [], heads = [];
  for (const p of named(body, 'p')) {
    if (p.closest?.('Fallback') || named(p, 'p').length) continue;
    let run = '';
    const flush = () => { const s = tidy(run); run = ''; if (s) paras.push(line(s)); };
    const walk = e => {
      const n = e.localName;
      if (['del', 'pPr', 'rPr', 'instrText', 'footnoteReference', 'endnoteReference', 'Fallback'].includes(n)) return;
      if (n === 't') run += e.textContent; else if (n === 'tab') run += ' '; else if (n === 'noBreakHyphen') run += '-'; else if (n === 'br' || n === 'cr') flush(); else [...e.children].forEach(walk);
    };
    const at = paras.length, id = attr(named(p, 'pStyle')[0], 'val'), level = levels.get(id) || Number(id.match(/^heading(\d)$/i)?.[1]) || 0;
    walk(p);
    flush();
    if (level && paras.length > at) heads.push({level, at, name: paras.slice(at).join(' ')});
  }
  const meta = n => tidy(core && named(core, n)[0]?.textContent || ''), level = [1, 2, 3].find(l => heads.filter(h => h.level === l).length > 1);
  return {title: meta('title'), author: meta('creator'), picture: null, chapters: level ? divide(paras, heads.filter(h => h.level === level)) : splitText(join(paras))};
}

const NUMBER = '(?:\\d{1,3}|[ivxlc]{1,7}|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|first|last)';
const HEADING = new RegExp(`^(?:(?:chapter|part|book)\\s+(?:the\\s+)?${NUMBER}\\b.{0,70}|(?:prologue|epilogue|interlude|foreword|preface|introduction|afterword)(?:\\s*[:.–—-].{0,60})?)$`, 'i');
const isHeading = s => HEADING.test(s) && (count(s) <= 3 || !/[.,;!?…”"]$/.test(s));
// Finds chapters in plain text by their headings. Returns one chapter when there is nothing to divide.
export function splitText(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), level = [1, 2, 3].find(n => lines.filter(l => l.startsWith('#'.repeat(n) + ' ')).length > 1), mark = level && '#'.repeat(level) + ' ';
  const heads = lines.flatMap((l, i) => mark ? l.startsWith(mark) ? [i] : [] : !lines[i - 1]?.trim() && isHeading(l.trim()) ? [i] : []);
  const plain = list => list.map(l => l.replace(/^#{1,6}\s+/, '')).join('\n').replace(/^\s*\n|\s+$/g, '');
  if (heads.length < 2) return [{name: '', text: plain(lines), words: count(text), extra: false}];
  const out = [], bare = [];
  const add = (name, list) => { const t = plain(list), words = count(t); if (words) out.push({name, text: t, words, extra: EXTRA.test(name)}); };
  add('Opening pages', lines.slice(0, heads[0]));
  const flush = () => {
    // Several headings in a row with nothing under them are a table of contents.
    if (bare.length > 2) add('Contents', bare.flatMap(b => b.list));
    else if (bare.length) return bare.splice(0).flatMap(b => b.list);
    bare.length = 0;
    return [];
  };
  for (const [i, at] of heads.entries()) {
    const list = lines.slice(at, heads[i + 1] ?? lines.length), name = lines[at].replace(/^#+\s+/, '').trim();
    if (!list.slice(1).some(l => l.trim())) { bare.push({name, list}); continue; }
    add(name, [...flush(), ...list]);
  }
  const rest = flush();
  if (rest.length) add('Closing pages', rest);
  return out;
}

export const TYPES = '.epub,.docx,.txt,.md,text/plain,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Returns {title, author, picture, chapters: [{name, text, words, extra}]}.
export async function readBook(file) {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer()), title = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  let got;
  if (start[0] === 0x50 && start[1] === 0x4b) {
    const files = await unzip(file);
    if (files.has('META-INF/container.xml')) got = await epub(files);
    else if (files.has('word/document.xml')) got = await docx(files);
    else throw Error('This file type is not supported. Use EPUB, Word, or plain text.');
  } else if (start[0] === 0x25 && start[1] === 0x50 || start[0] === 0xd0 && start[1] === 0xcf || /\.(pdf|mobi|azw3?|doc)$/i.test(file.name)) {
    throw Error('This file type is not supported. Use EPUB, Word (.docx) or plain text.');
  } else {
    const bytes = await file.arrayBuffer(), code = start[0] === 0xff && start[1] === 0xfe ? 'utf-16le' : start[0] === 0xfe && start[1] === 0xff ? 'utf-16be' : 'utf-8';
    let text;
    // Older files from Windows are not in UTF-8.
    try { text = new TextDecoder(code, {fatal: true}).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
    got = {title: '', author: '', picture: null, chapters: splitText(text)};
  }
  if (!got.chapters.some(c => c.words)) throw Error('No text was found in this file.');
  return {...got, title: got.title || title};
}
