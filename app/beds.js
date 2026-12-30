// Background sound under a chapter. Every bed is made on the phone, so there is nothing to download or license.
const RATE = 24000, LOOP = RATE * 32, SEAM = RATE * 3;
export const BEDS = {
  room: ['Quiet room', 'A soft hush, so pauses never go dead silent'], rain: ['Rain', 'Steady, with drops close by'], sea: ['Sea', 'Slow waves on a beach'], wind: ['Wind', 'Gusts outside'],
  fire: ['Fireplace', 'Low rumble and crackle'], night: ['Summer night', 'Crickets in the grass'], calm: ['Calm music', 'Slow, warm chords'], tense: ['Tense music', 'A dark, uneasy drone'],
};
// The same bed sounds the same every time.
function dice(seed) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const low = hz => { const a = 1 - Math.exp(-2 * Math.PI * hz / RATE); let y = 0; return x => y += a * (x - y); };
const high = hz => { const f = low(hz); return x => x - f(x); };
// Wanders smoothly between 0 and 1, reaching a new value every `seconds` or so.
function drift(rnd, seconds) {
  let from = rnd(), to = rnd(), at = 0, n = seconds * RATE;
  return () => {
    if (at >= n) { from = to; to = rnd(); at = 0; n = seconds * RATE * (.6 + rnd() * .8); }
    const p = at++ / n;
    return from + (to - from) * (1 - Math.cos(Math.PI * p)) / 2;
  };
}
function chords(out, list, seconds, attack, shimmer) {
  const step = seconds * RATE;
  for (let start = 0, k = 0; start < out.length; start += step, k++) for (const [j, midi] of list[k % list.length].entries()) for (const cents of [-4, 3]) {
    const w = 2 * Math.PI * 440 * 2 ** ((midi - 69 + cents / 100) / 12) / RATE, len = step + attack * RATE;
    for (let i = 0; i < len; i++) {
      const at = start + i;
      if (at >= out.length) break;
      const env = Math.min(1, i / (attack * RATE), (len - i) / (attack * RATE)), soft = env * env * (3 - 2 * env), trem = 1 + shimmer * Math.sin(2 * Math.PI * i / RATE * (.11 + j * .037) + j);
      out[at] += soft * trem * (Math.sin(w * i) + .28 * Math.sin(2 * w * i) + .1 * Math.sin(3 * w * i)) / (1 + j * .35);
    }
  }
}
const MAKE = {
  room(out, rnd) { const a = low(180), b = low(500); for (let i = 0; i < out.length; i++) { const n = rnd() * 2 - 1; out[i] = a(n) * 3 + b(n) * .4; } },
  rain(out, rnd) {
    const a = high(500), b = low(7000), c = low(300), sway = drift(rnd, 5);
    for (let i = 0; i < out.length; i++) { const n = rnd() * 2 - 1; out[i] = b(a(n)) * (.8 + .35 * sway()) + c(n) * .9; }
    for (let k = 0; k < out.length / RATE * 45; k++) {
      const at = Math.floor(rnd() * out.length), hz = 900 + rnd() * 2600, loud = .5 + rnd() ** 3 * 2.2, len = RATE * (.006 + rnd() * .014);
      for (let i = 0; i < len && at + i < out.length; i++) out[at + i] += loud * Math.sin(2 * Math.PI * hz * i / RATE) * (1 - i / len) ** 2 * .5;
    }
  },
  sea(out, rnd) {
    const a = low(420), b = low(2600), c = high(700), under = drift(rnd, 4);
    let wave = 0, size = .8, len = 8 * RATE;
    for (let i = 0; i < out.length; i++) {
      if (wave >= len) { wave = 0; size = .55 + rnd() * .45; len = (7 + rnd() * 3) * RATE; }
      const p = wave++ / len, swell = p < .38 ? (p / .38) ** 2 : (1 - (p - .38) / .62) ** 1.7, n = rnd() * 2 - 1;
      out[i] = a(n) * (1.1 + .5 * under() + 1.6 * swell * size) + c(b(n)) * swell * size * 1.1;
    }
  },
  wind(out, rnd) {
    const gust = drift(rnd, 3.5), tone = drift(rnd, 5), base = low(260);
    let p = 0, q = 0;
    for (let i = 0; i < out.length; i++) {
      const g = gust(), n = rnd() * 2 - 1, f = 2 * Math.sin(Math.PI * (240 + 520 * tone() + 260 * g) / RATE);
      // A resonant filter that follows the gust gives the wind its hollow note.
      q += f * (n - p - .32 * q); p += f * q;
      out[i] = p * (.12 + .75 * g * g) + base(n) * (.8 + g);
    }
  },
  fire(out, rnd) {
    const a = low(130), b = low(900), breath = drift(rnd, 1.2);
    for (let i = 0; i < out.length; i++) { const n = rnd() * 2 - 1; out[i] = a(n) * 3.4 * (.7 + .5 * breath()) + b(n) * .35 * breath(); }
    for (let at = 0; at < out.length; at += RATE * (.02 + rnd() ** 2 * .55)) {
      const from = Math.floor(at), loud = .4 + rnd() ** 4 * 3.6, len = RATE * (.002 + rnd() * .012), f = high(1200 + rnd() * 1800);
      for (let i = 0; i < len && from + i < out.length; i++) out[from + i] += f(rnd() * 2 - 1) * loud * (1 - i / len) ** 3;
    }
  },
  night(out, rnd) {
    const a = low(350);
    for (let i = 0; i < out.length; i++) out[i] = a(rnd() * 2 - 1) * 1.1;
    for (const [hz, loud, every] of [[4150, .34, .92], [4480, .2, 1.13], [3820, .12, 1.51], [4720, .1, .77]]) for (let at = rnd() * every; at < out.length / RATE; at += every * (.94 + rnd() * .12)) for (let k = 0; k < 3; k++) {
      const from = Math.floor((at + k * .045) * RATE), len = RATE * .032;
      for (let i = 0; i < len && from + i < out.length; i++) out[from + i] += loud * Math.sin(2 * Math.PI * hz * i / RATE) * Math.sin(Math.PI * i / len) ** 2;
    }
  },
  calm(out) { chords(out, [[45, 52, 57, 60, 64], [41, 48, 57, 60, 65], [48, 52, 55, 60, 64], [43, 50, 55, 59, 62]], 8, 3, .12); },
  tense(out, rnd) {
    chords(out, [[33, 40, 45, 52], [33, 40, 46, 51], [32, 39, 45, 51], [33, 40, 45, 53]], 8, 3.6, .3);
    const a = low(240), sway = drift(rnd, 4);
    for (let i = 0; i < out.length; i++) out[i] += a(rnd() * 2 - 1) * 2.4 * sway();
  },
};
// Brings a sound to the same loudness as speech, then blends its end into its start so it can repeat.
export function loop(x, seam = SEAM) {
  seam = Math.min(seam, Math.floor(x.length / 3));
  const n = x.length - seam, out = x.slice(0, n);
  for (let i = 0; i < seam; i++) { const p = i / seam * Math.PI / 2; out[i] = x[i] * Math.sin(p) + x[n + i] * Math.cos(p); }
  let sum = 0;
  for (const v of out) sum += v * v;
  const gain = .114 / (Math.sqrt(sum / n) || 1);
  for (let i = 0; i < n; i++) out[i] *= gain;
  return out;
}
const made = new Map();
export function bed(kind) {
  if (!made.has(kind)) {
    const x = new Float32Array(LOOP + SEAM);
    MAKE[kind](x, dice([...kind].reduce((n, c) => n * 31 + c.charCodeAt(0) | 0, 7)));
    if (made.size > 5) made.clear();
    made.set(kind, loop(x));
  }
  return made.get(kind);
}

// ---------- one-off effects, placed after a line ----------
export const EFFECTS = {thunder: 'Thunder', knock: 'Knock on a door', steps: 'Footsteps', bell: 'Church bell', phone: 'Old telephone', radio: 'Radio static', heart: 'Heartbeat', clock: 'Ticking clock'};
const hit = (out, at, seconds, fn) => { const from = Math.floor(at * RATE), n = Math.min(out.length - from, Math.floor(seconds * RATE)); for (let i = 0; i < n; i++) out[from + i] += fn(i / RATE, i); };
const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t);
const SOUNDS = {
  thunder: [6, (out, rnd) => {
    const a = low(110), b = low(1400), roll = drift(rnd, .35);
    hit(out, 0, 6, t => { const n = rnd() * 2 - 1; return a(n) * 6 * roll() * Math.min(1, t * 6) * Math.exp(-t * .75) + b(n) * Math.exp(-t * 5) * 1.3; });
  }],
  knock: [1.3, (out, rnd) => { for (const at of [.02, .3, .58]) { const f = low(900), hz = 165 + rnd() * 15; hit(out, at, .3, t => sine(hz, t) * Math.exp(-t * 32) + sine(hz * 2.3, t) * .45 * Math.exp(-t * 48) + f(rnd() * 2 - 1) * 2 * Math.exp(-t * 90)); } }],
  steps: [3.4, (out, rnd) => { for (let k = 0; k < 6; k++) { const f = low(700 + rnd() * 500), g = low(140), loud = .75 + rnd() * .25; for (const [d, s] of [[0, 1], [.09, .5]]) hit(out, .05 + k * .55 + d, .14, t => { const n = rnd() * 2 - 1; return (f(n) * 1.5 + g(n) * 5) * loud * s * Math.min(1, t * 400) * Math.exp(-t * 42); }); } }],
  bell: [5.5, out => hit(out, 0, 5.5, t => [[.5, .5, .5], [1, 1, .7], [1.19, .7, 1], [1.5, .45, 1.3], [2, .6, 1.5], [2.74, .3, 2.4], [3.76, .18, 3.6]].reduce((n, [m, a, d]) => n + a * sine(330 * m, t) * Math.exp(-t * d), 0) * Math.min(1, t * 700))],
  phone: [3.2, out => { for (const at of [0, 1.7]) hit(out, at, 1.35, t => { const p = t * 21 % 1 / 21; return (sine(1180, t) + .7 * sine(1490, t) + .3 * sine(2950, t)) * Math.exp(-p * 34) * Math.min(1, t * 90, (1.35 - t) * 9); }); }],
  radio: [1.8, (out, rnd) => { const a = high(700), b = low(3300), s = drift(rnd, .12); hit(out, 0, 1.8, t => { const n = rnd() * 2 - 1; return b(a(n)) * (.35 + s()) * (t < .03 || t > 1.72 ? 1.8 : 1) * Math.min(1, t * 300, (1.8 - t) * 300) + sine(1000 + 700 * s(), t) * .05; }); }],
  heart: [4, out => { for (let k = 0; k < 4; k++) for (const [d, a] of [[0, 1], [.27, .7]]) hit(out, .05 + k * .98 + d, .25, t => (sine(62, t) + .5 * sine(118, t)) * a * Math.min(1, t * 80) * Math.exp(-t * 19)); }],
  clock: [4, (out, rnd) => { for (let k = 0; k < 8; k++) { const hz = k % 2 ? 1900 : 2500, f = high(1800); hit(out, .05 + k * .5, .06, t => sine(hz, t) * Math.exp(-t * 130) + f(rnd() * 2 - 1) * .6 * Math.exp(-t * 260)); } }],
};
// Sets the loudest moment of a sound, so every effect starts out at a similar level.
export function peak(x) {
  let most = 0;
  for (const v of x) most = Math.max(most, Math.abs(v));
  const n = x.length, out = Float32Array.from(x, (v, i) => v * .7 / (most || 1) * Math.min(1, (n - i) / (RATE * .02)));
  return out;
}
export function effect(kind) {
  const [seconds, make] = SOUNDS[kind], x = new Float32Array(Math.ceil(seconds * RATE));
  make(x, dice(kind.length * 7919 + 3));
  return peak(x);
}
