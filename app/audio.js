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

// Background sounds and effects lie under the takes as layers: {data, db, from, to, repeat}, in samples.
const FADE = RATE * 2;
function under(x, layers, at) {
  const sum = Float32Array.from(x);
  for (const l of layers) {
    const gain = 32767 * 10 ** (l.db / 20), n = l.data.length, end = Math.min(x.length, l.to - at);
    for (let k = Math.max(0, l.from - at); k < end; k++) {
      const t = at + k - l.from;
      sum[k] += l.data[t % n] * gain * (l.repeat ? Math.min(1, t / FADE, (l.to - at - k) / FADE) : 1);
    }
  }
  return Int16Array.from(sum, v => Math.max(-32768, Math.min(32767, Math.round(v))));
}
// Any sound file as samples, for a background of your own.
export async function samples(blob) {
  const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const out = new Float32Array(a.length);
  for (let c = 0; c < a.numberOfChannels; c++) { const x = a.getChannelData(c); for (let i = 0; i < x.length; i++) out[i] += x[i] / a.numberOfChannels; }
  return out;
}

// takes: [{id, load: () => Promise<Blob>, gap, db}]. Cues say when each take starts and ends, in seconds.
// A take may bring `bed` {id, data, db}, which plays until a take brings another, and `fx` {data, db, wait}, heard right after it.
export async function mix(takes, progress, wantWav = false) {
  const enc = new Mp3Encoder(1, RATE, 96), pcm = [], mp3 = [], cues = [];
  let samples = 0;
  let layers = [], bed = null;
  const lay = next => {
    if (next?.id === bed?.id) return;
    // Scenes cross-fade. The end of the last one is set by the closing silence.
    for (const l of layers) if (l.repeat) l.to = Math.min(l.to, samples + FADE);
    if (next) layers.push({...next, from: samples, to: Infinity, repeat: true});
    bed = next;
  };
  const add = x => {
    if (layers.length) { x = under(x, layers, samples); layers = layers.filter(l => l.to > samples + x.length); }
    samples += x.length;
    if (wantWav) pcm.push(new Blob([x]));
    for (let i = 0; i < x.length; i += 1152) {
      const b = enc.encodeBuffer(x.subarray(i, i + 1152));
      if (b.length) mp3.push(new Uint8Array(b));
    }
  };
  lay(takes[0]?.bed);
  add(new Int16Array(bed ? FADE : RATE / 2));
  for (const [i, t] of takes.entries()) {
    const x = level(await decode(await (await t.load()).arrayBuffer()), t.db), start = samples / RATE;
    add(x);
    cues.push({id: t.id, start, end: samples / RATE, levels: levels(x)});
    if (t.fx) layers.push({...t.fx, from: samples, to: samples + t.fx.data.length});
    if (i + 1 < takes.length) lay(takes[i + 1].bed);
    add(new Int16Array(Math.max(24 * t.gap, t.fx?.wait ? t.fx.data.length : 0)));
    progress(i + 1);
    await new Promise(r => setTimeout(r));
  }
  const tail = Math.max(bed ? FADE * 1.5 : RATE / 2, ...layers.filter(l => !l.repeat).map(l => l.to - samples));
  for (const l of layers) l.to = Math.min(l.to, samples + tail);
  add(new Int16Array(tail));
  mp3.push(new Uint8Array(enc.flush()));
  return {mp3: new Blob(mp3, {type: 'audio/mpeg'}), wav: wantWav ? wav(pcm) : null, seconds: samples / RATE, cues};
}

// More sounds over audio that is already finished. beds: [{data, db, from, to}] in seconds, fx: [{data, db, at}].
export async function over(blob, beds, fx) {
  const x = await decode(await blob.arrayBuffer()), dry = new Int16Array(x.length), enc = new Mp3Encoder(1, RATE, 96), mp3 = [];
  for (let i = 0; i < x.length; i++) dry[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  const at = s => Math.round(s * RATE), all = under(dry, [...beds.map(b => ({...b, from: at(b.from), to: Math.min(x.length, at(b.to)), repeat: true})), ...fx.map(f => ({...f, from: at(f.at), to: Math.min(x.length, at(f.at) + f.data.length)}))], 0);
  for (let i = 0; i < all.length; i += 1152) {
    const b = enc.encodeBuffer(all.subarray(i, i + 1152));
    if (b.length) mp3.push(new Uint8Array(b));
    if (!(i % 115200)) await new Promise(r => setTimeout(r));
  }
  mp3.push(new Uint8Array(enc.flush()));
  return new Blob(mp3, {type: 'audio/mpeg'});
}
