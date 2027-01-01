// Finished audio files: title, author, cover and chapter marks inside the MP3.
// The encoder in audio.js writes 24 kHz at 96 kbps, so every frame is 288 bytes and lasts 24 ms.
export const lengthOf = mp3 => Math.round(mp3.size / 288 * 24);

const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
const long = n => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const frame = (id, ...body) => { const b = join(...body); return join(ascii(id), long(b.length), new Uint8Array(2), b); };
function words(id, text) {
  if (!text) return new Uint8Array();
  const b = new Uint8Array(3 + text.length * 2);
  b.set([1, 0xff, 0xfe]);
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); b[3 + i * 2] = c; b[4 + i * 2] = c >> 8; }
  return frame(id, b);
}
// A table of contents holds at most 255 entries, so a longer book gets parts, each with a table of its own.
function contents(ids, name = 'toc', top = true) {
  const list = (name, flags, ids) => frame('CTOC', ascii(name + '\0'), new Uint8Array([flags, ids.length]), ...ids.map(id => ascii(id + '\0')));
  if (!ids.length) return [];
  if (ids.length < 256) return [list(name, top ? 3 : 1, ids)];
  const size = Math.max(255, Math.ceil(ids.length / 255)), parts = Array.from({length: Math.ceil(ids.length / size)}, (_, i) => ids.slice(i * size, (i + 1) * size));
  return [list(name, 3, parts.map((_, i) => name + i)), ...parts.flatMap((p, i) => contents(p, name + i, false))];
}
// chapters: [{name, ms}] in order. picture: JPEG bytes.
function id3({title, album, author, track, picture, chapters = []}) {
  let at = 0;
  const marks = chapters.map((c, i) => frame('CHAP', ascii(`ch${i}\0`), long(at), long(at += c.ms), long(-1), long(-1), words('TIT2', c.name)));
  const body = join(words('TIT2', title), words('TALB', album), words('TPE1', author), words('TPE2', author), words('TRCK', track), words('TCON', 'Audiobook'),
    picture ? frame('APIC', ascii('\0image/jpeg\0\x03\0'), picture) : new Uint8Array(),
    ...contents(marks.map((_, i) => `ch${i}`)), ...marks);
  const n = body.length;
  return join(ascii('ID3'), new Uint8Array([3, 0, 0, n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127]), body);
}
const file = (info, ...mp3) => new Blob([id3(info), ...mp3], {type: 'audio/mpeg'});
export const chapterFile = (mp3, info) => file(info, mp3);
// One file for the whole book. parts: [{name, mp3}].
export const bookFile = (parts, info) => file({...info, chapters: parts.map(p => ({name: p.name, ms: lengthOf(p.mp3)}))}, ...parts.map(p => p.mp3));
