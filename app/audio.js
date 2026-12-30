// Trims, levels and joins takes, then encodes the chapter.
import {Mp3Encoder} from './vendor/lamejs.js';
const RATE = 24000;

export async function decode(buffer) {
  const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(buffer);
  const x = a.getChannelData(0);
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (x.length < RATE * 0.09 || peak < 0.001) throw Error('The audio is silent or too short.');
  return x;
}

export function level(x, db = 0) {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const gate = Math.max(0.0006, peak * 0.006);
  let a = 0, b = x.length;
  while (a < b && Math.abs(x[a]) < gate) a++;
  while (b > a && Math.abs(x[b - 1]) < gate) b--;
  const part = x.slice(Math.max(0, a - 1080), Math.min(x.length, b + 1560)), rms = [];
  for (let i = 0; i + 480 <= part.length; i += 480) {
    let s = 0;
    for (let k = i; k < i + 480; k++) s += part[k] ** 2;
    const r = Math.sqrt(s / 480);
    if (r > peak * 0.045) rms.push(r);
  }
  rms.sort((p, q) => p - q);
  const typical = rms[Math.floor(rms.length * 0.55)] || 0.114;
  const gain = Math.min(0.89 / peak, Math.max(0.4, Math.min(4, 0.114 / typical)) * 10 ** (db / 20));
  const out = new Int16Array(part.length);
  for (let k = 0; k < part.length; k++)
    out[k] = Math.round(32767 * part[k] * gain * Math.min(1, k / 72, (part.length - k - 1) / 72));
  return out;
}

export function wav(chunks) {
  const bytes = chunks.reduce((n, c) => n + (c.byteLength ?? c.size), 0), d = new DataView(new ArrayBuffer(44));
  const str = (i, s) => [...s].forEach((c, k) => d.setUint8(i + k, c.charCodeAt(0)));
  str(0, 'RIFF'); d.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true);
  d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, RATE, true); d.setUint32(28, RATE * 2, true);
  d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, bytes, true);
  return new Blob([d, ...chunks], {type: 'audio/wav'});
}

// Loudness ten times a second, 0 to 255, for drawing the waveform.
function levels(x) {
  const out = [];
  for (let i = 0; i < x.length; i += RATE / 10) {
    let m = 0;
    for (const v of x.subarray(i, i + RATE / 10)) m = Math.max(m, Math.abs(v));
    out.push(m >> 7);
  }
  return out;
}

// takes: [{id, load: () => Promise<Blob>, gap, db}]. Cues say when each take starts and ends, in seconds.
export async function mix(takes, progress, wantWav = false) {
  const enc = new Mp3Encoder(1, RATE, 96), pcm = [], mp3 = [], cues = [];
  let samples = 0;
  const add = x => {
    samples += x.length;
    if (wantWav) pcm.push(new Blob([x]));
    for (let i = 0; i < x.length; i += 1152) {
      const b = enc.encodeBuffer(x.subarray(i, i + 1152));
      if (b.length) mp3.push(new Uint8Array(b));
    }
  };
  add(new Int16Array(RATE / 2));
  for (const [i, t] of takes.entries()) {
    const x = level(await decode(await (await t.load()).arrayBuffer()), t.db), start = samples / RATE;
    add(x);
    cues.push({id: t.id, start, end: samples / RATE, levels: levels(x)});
    add(new Int16Array(24 * t.gap));
    progress(i + 1);
    await new Promise(r => setTimeout(r));
  }
  add(new Int16Array(RATE / 2));
  mp3.push(new Uint8Array(enc.flush()));
  return {mp3: new Blob(mp3, {type: 'audio/mpeg'}), wav: wantWav ? wav(pcm) : null, seconds: samples / RATE, cues};
}
