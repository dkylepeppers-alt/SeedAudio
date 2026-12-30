// Reads and writes zip files. Backups are stored as they are, since audio does not get smaller. EPUB and Word files are zips too.
const TABLE = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
function crc32(bytes) {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ c >>> 8;
  return (c ^ -1) >>> 0;
}
const words = (...list) => {
  const d = new DataView(new ArrayBuffer(list.reduce((n, [size]) => n + size, 0)));
  let at = 0;
  for (const [size, v] of list) { if (size === 2) d.setUint16(at, v, true); else d.setUint32(at, v, true); at += size; }
  return d.buffer;
};

// files: [{name, load: () => Promise<Blob>}]. One is read at a time, so a large backup never sits in memory.
export async function zip(files, progress = () => {}) {
  const parts = [], index = [], now = new Date();
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
  let at = 0, size = 0;
  for (const [i, f] of files.entries()) {
    const blob = await f.load(), name = new TextEncoder().encode(f.name), crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const common = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc], [4, blob.size], [4, blob.size], [2, name.length], [2, 0]];
    parts.push(words([4, 0x04034b50], ...common), name, blob);
    index.push(words([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    size += 46 + name.length;
    at += 30 + name.length + blob.size;
    if (at + size > 0xfff00000) throw Error('That is more than one file can hold. Choose a folder in Settings instead.');
    progress(i + 1);
  }
  return new Blob([...parts, ...index, words([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], {type: 'application/zip'});
}

// Returns a map of name to a function that loads that entry as a Blob.
export async function unzip(file) {
  const bad = () => Error('This file is damaged or is not the type its name says.');
  const from = Math.max(0, file.size - 65557), tail = new DataView(await file.slice(from).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad();
  const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  const buf = await file.slice(start, start + size).arrayBuffer(), d = new DataView(buf), out = new Map();
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > buf.byteLength || d.getUint32(at, true) !== 0x02014b50) throw bad();
    const method = d.getUint16(at + 10, true), packed = d.getUint32(at + 20, true), n = d.getUint16(at + 28, true), head = d.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, n));
    if (!name.endsWith('/')) out.set(name, async () => {
      const local = new DataView(await file.slice(head, head + 30).arrayBuffer()), from = head + 30 + local.getUint16(26, true) + local.getUint16(28, true), raw = file.slice(from, from + packed);
      if (!method) return raw;
      if (method !== 8) throw bad();
      return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    });
    at += 46 + n + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
  }
  return out;
}
