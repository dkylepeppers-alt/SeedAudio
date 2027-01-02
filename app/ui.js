// Elements, icons, cover art, bottom sheets. Nothing here knows about books or providers.
export const $ = id => document.getElementById(id);
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue;
    if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat(3).filter(k => k != null && k !== false && k !== ''));
  return e;
}
function s(tag, props, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props || {})) e.setAttribute(k, v);
  e.append(...kids.flat());
  return e;
}

const ICONS = {
  refresh: 'M19.500 12a7.5 7.5 0 1 1-2.200-5.300L20 9.500M20 4.500v5h-5',
  bin: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500',
  wand: 'M4 20L14.500 9.500M12.500 7.500l4 4M17 3v4M15 5h4M19.500 12.500v3M18 14h3M8 4v3M6.500 5.500h3',
  star: 'M12 4l2.400 5 5.500.700-4 3.800 1 5.500L12 16.300 7.100 19l1-5.500-4-3.800 5.500-.700z',
  play: '!M8 5.500v13a.8.8 0 0 0 1.2.7l10.5-6.500a.8.8 0 0 0 0-1.400L9.2 4.800A.8.8 0 0 0 8 5.500z',
  pause: '!M7.5 5h2.500a.8.8 0 0 1 .8.8v12.400a.8.8 0 0 1-.8.8H7.500a.8.8 0 0 1-.8-.8V5.800a.8.8 0 0 1 .8-.8zM14 5h2.500a.8.8 0 0 1 .8.8v12.400a.8.8 0 0 1-.8.8H14a.8.8 0 0 1-.8-.8V5.800A.8.8 0 0 1 14 5z',
  more: '!M12 7.500a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.400zm0 6.200a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.400zm0 6.200a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.400z',
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', check: 'M5 12.500l4.5 4.500L19 7.5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800v4.400M9 14.800v4.4',
  books: 'M4 5h5v15H4zM9 5h5v15H9zM14.500 5.700l4.300-1.200 3 14.300-4.500 1.200z',
  cast: 'M9 11.500a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.8 19.500c.4-3.2 2.9-5 6.2-5s5.8 1.8 6.2 5M15.5 4.900a3.5 3.5 0 0 1 0 6.200M17.8 14.900c2 .7 3.2 2.3 3.5 4.6',
  sounds: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10.500v3',
  script: 'M6 3.500h12v17H6zM9 8h6M9 12h6M9 16h3.5',
  listen: 'M4 16v-3.500a8 8 0 0 1 16 0V16M4 15h3v5H5.500A1.5 1.5 0 0 1 4 18.500zM20 15h-3v5h1.500a1.5 1.5 0 0 0 1.5-1.500z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.500L20 20',
  spark: 'M12 3.500l1.9 5.6 5.6 1.9-5.6 1.900L12 18.500l-1.9-5.600L4.5 11l5.6-1.900zM19 16.500v4M17 18.500h4',
  paste: 'M9 5H6v15.500h12V5h-3M9 3.500h6v3.500H9z', file: 'M7 3.500h7l4 4v13H7zM13.5 3.500v4.500H18',
  share: 'M12 15V4M8 7.500L12 3.500l4 4M5 12.500v7.500h14v-7.5', save: 'M12 4v11M8 11.500l4 4 4-4M5 19.500h14',
  image: 'M4 5h16v14H4zM4.500 17l5-5.500 4 4 2.500-2.500 3.500 3.500M15.500 10a1.2 1.2 0 1 0 0-2.400 1.2 1.2 0 0 0 0 2.400z', moon: 'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z', lines: 'M5 6.500h14M5 11h14M5 15.500h9M5 20h5', folder: 'M3.500 6.500h6l2 2.500h9v10.500h-17z', grip: 'M5 9h14M5 15h14', note: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', alert: 'M12 4L2.500 20h19zM12 10v5M12 17.500v.1',
  back15: 'M4.5 12a7.5 7.5 0 1 0 2.7-5.800M7.5 2.500v4h4', fwd15: 'M19.5 12a7.5 7.5 0 1 1-2.7-5.800M16.5 2.500v4h-4',
};
export function icon(name) {
  const d = ICONS[name], solid = d[0] === '!';
  return s('svg', {viewBox: '0 0 24 24', 'aria-hidden': 'true', class: solid ? 'solid' : ''}, s('path', {d: solid ? d.slice(1) : d}));
}
export const btn = (label, onclick, className = '', ic) => h('button', {type: 'button', onclick, className}, ic && icon(ic), label);
export const iconBtn = (name, label, onclick, className = 'icon') => h('button', {type: 'button', className, ariaLabel: label, onclick}, icon(name));
export const field = (label, input) => h('label', {}, label, input);
export const filePick = (label, accept, use, className = 'button', ic, multiple = false) =>
  h('label', {className}, ic && icon(ic), label, h('input', {type: 'file', className: 'file', accept, multiple, onchange: e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) use(multiple ? f : f[0]); }}));

// ---------- cover art: a scene drawn from sound waves, different for every book ----------
// hue, sky top, sky bottom, disc, far ridge, near ridge, bars
const SCENES = [
  [330, '#2b2350', '#e0795f', '#ffd9a0', '#8d4a6b', '#573063', '#2a1a3f'],
  [225, '#0d3b5c', '#6fb7c4', '#fdf0cf', '#2f7d92', '#175a74', '#0a2f45'],
  [165, '#14443c', '#c5cf8a', '#fff3c4', '#5b8f6b', '#2c6552', '#123a33'],
  [20, '#5a1730', '#f0964d', '#ffe2a6', '#c2503f', '#8a2a3c', '#43122a'],
  [275, '#10162f', '#5e6fb5', '#f3f0ff', '#47549a', '#2b3568', '#131a38'],
  [355, '#6d2c50', '#f3b7a6', '#fff1dc', '#c7728a', '#93486c', '#51244a'],
  [55, '#1b626b', '#f6d08f', '#fff8e6', '#e19a5c', '#b5623f', '#6a3030'],
  [240, '#26343f', '#a9bcc0', '#f7d774', '#6b8790', '#41596a', '#1e2c38'],
];
export const SCENE_COUNT = SCENES.length;
const hash = t => [...t].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
// A picture cut square, as a canvas.
async function squared(file, size) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url), side = Math.min(img.naturalWidth, img.naturalHeight), c = Object.assign(document.createElement('canvas'), {width: size, height: size}), g = c.getContext('2d');
    if (!side) throw Error();
    // Book covers are tall, and their titles sit near the top.
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 4, side, side, 0, 0, size, size);
    return c;
  } catch { throw Error('That picture could not be opened.'); } finally { URL.revokeObjectURL(url); }
}
// A made cover as it is kept: square, and large enough to save or share.
export const keptPicture = async file => { const c = await squared(file, 1024); return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('That picture could not be saved.')), 'image/jpeg', .9)); };
// A picture that goes to the painter as a reference, as a data URL that takes no more than `room`.
export async function refPicture(file, room) {
  for (const size of [1024, 768, 640, 512, 384]) { const url = (await squared(file, size)).toDataURL('image/jpeg', .85); if (url.length <= room || size === 384) return url; }
}
// The head of a made character, small enough to stay with the book. It sits in the upper middle of the picture.
export async function facePicture(file, view) {
  // From the knees up the head is smaller and higher.
  const [x, y, size] = view === 'knees' ? [312, 10, 400] : [152, 40, 720];
  const c = await squared(file, 1024), f = Object.assign(document.createElement('canvas'), {width: 192, height: 192});
  f.getContext('2d').drawImage(c, x, y, size, size, 0, 0, 192, 192);
  return f.toDataURL('image/jpeg', .85);
}
// A picture of your own: cropped square, small enough to travel inside a backup. Its main color tints the app.
export async function ownPicture(file) {
  const size = 640, c = await squared(file, size), g = c.getContext('2d');
  const picture = c.toDataURL('image/jpeg', .85);
  g.drawImage(c, 0, 0, size, size, 0, 0, 24, 24);
  const px = g.getImageData(0, 0, 24, 24).data;
  let a = 0, b = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [r, gr, bl] = [0, 1, 2].map(k => (px[i + k] / 255) ** 2.2);
    const l = Math.cbrt(.4122 * r + .5363 * gr + .0515 * bl), m = Math.cbrt(.2119 * r + .6807 * gr + .1074 * bl), n = Math.cbrt(.0883 * r + .2817 * gr + .63 * bl);
    a += 1.978 * l - 2.4286 * m + .4506 * n; b += .026 * l + .7828 * m - .8087 * n;
  }
  return {picture, hue: Math.round((Math.atan2(b, a) * 180 / Math.PI + 360) % 360)};
}
const loadImage = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(Error('Picture')); i.src = src; });
// The cover as a JPEG, for the lock screen and for finished files.
export async function coverFile(b, size = 600) {
  const c = Object.assign(document.createElement('canvas'), {width: size, height: size}), g = c.getContext('2d');
  if (b.picture) g.drawImage(await loadImage(b.picture), 0, 0, size, size);
  else {
    const e = art(b);
    e.setAttribute('width', size); e.setAttribute('height', size);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(e)], {type: 'image/svg+xml'}));
    try { g.drawImage(await loadImage(url), 0, 0, size, size); } finally { URL.revokeObjectURL(url); }
  }
  if (!b.picture || b.titled) {
    const shade = g.createLinearGradient(0, 0, 0, size * .62);
    shade.addColorStop(0, b.picture ? '#000b' : '#0006'); shade.addColorStop(1, '#0000');
    g.fillStyle = shade; g.fillRect(0, 0, size, size);
    await document.fonts.load('600 60px Newsreader').catch(() => {});
    const rows = [];
    let px = size * .125;
    for (; px > size * .05; px *= .88) {
      g.font = `600 ${px}px Newsreader, Georgia, serif`;
      rows.length = 0;
      for (const w of b.title.split(/\s+/)) { const one = rows.length && rows.at(-1) + ' ' + w; if (one && g.measureText(one).width <= size * .84) rows[rows.length - 1] = one; else rows.push(w); }
      if (rows.length < 5 && rows.every(r => g.measureText(r).width <= size * .84)) break;
    }
    g.fillStyle = '#fff'; g.textBaseline = 'top';
    rows.slice(0, 6).forEach((r, i) => g.fillText(r, size * .08, size * .08 + i * px * 1.06));
  }
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .88));
}
const sceneOf = b => b.cover ?? hash(b.id) % SCENES.length;
export const hueOf = b => b.picture ? b.hue ?? 275 : SCENES[sceneOf(b)][0];
let artId = 0;
export function art(b) {
  if (b.picture) return h('img', {src: b.picture, alt: '', className: 'art'});
  const [, top, low, disc, far, near, bars] = SCENES[sceneOf(b)], id = 'sky' + ++artId;
  let seed = hash(b.id) || 1;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const ridge = (y, high, fill) => {
    const a = rnd() * 6, c = rnd() * 6, f = 1.5 + rnd() * 1.5;
    let d = `M0 300V${y}`;
    for (let x = 0; x <= 300; x += 6) d += `L${x} ${(y - high * (Math.sin(x / 300 * f * 6.28 + a) * .6 + Math.sin(x / 300 * f * 2.3 * 6.28 + c) * .4)).toFixed(1)}`;
    return s('path', {d: d + 'V300z', fill});
  };
  const cx = 80 + rnd() * 150, r = 34 + rnd() * 18, p = rnd() * 6;
  return s('svg', {viewBox: '0 0 300 300', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': 'true', class: 'art'},
    s('defs', {}, s('linearGradient', {id, x1: 0, y1: 0, x2: 0, y2: 1}, s('stop', {offset: '.1', 'stop-color': top}), s('stop', {offset: '.78', 'stop-color': low}))),
    s('rect', {width: 300, height: 300, fill: `url(#${id})`}),
    s('circle', {cx, cy: 158, r: r + 16, fill: disc, opacity: .16}), s('circle', {cx, cy: 158, r, fill: disc}),
    ridge(196, 20, far), ridge(224, 16, near),
    Array.from({length: 22}, (_, i) => {
      const tall = 16 + 62 * Math.abs(Math.sin(i * .55 + p) * Math.sin(i * .21 + p * 2)) + rnd() * 10;
      return s('rect', {x: 5 + i * 13.4, y: 300 - tall, width: 7.5, height: tall + 10, rx: 3.750, fill: bars});
    }));
}
// `titled` covers are pictures that get their title from the app, like the scenes.
export function cover(b, className = '') {
  return h('span', {className: `cover ${className}${b.title.length > 22 ? ' long' : ''}${b.picture ? b.titled ? ' titled' : ' own' : ''}`}, art(b), (!b.picture || b.titled) && h('span', {className: 'cover-title'}, b.title));
}

// ---------- bottom sheets. They stack, and the phone's back button closes the top one ----------
export function sheet(title, ...kids) {
  const d = h('dialog'), body = h('div', {className: 'sheet'});
  d.shut = () => d.close();
  d.fill = (t, ...k) => {
    body.replaceChildren(h('div', {className: 'top'}, h('h1', {}, t), iconBtn('close', 'Close', d.shut)), h('div', {className: 'stack'}, ...k));
    d.scrollTop = 0;
  };
  d.append(body);
  d.fill(title, ...kids);
  d.onclick = e => { if (e.target === d) d.close(); };
  d.onclose = () => { d.remove(); d.done?.(); };
  document.body.append(d);
  d.showModal();
  return d;
}
export function ask(question, yes = 'Yes', detail = '', extra = null, className = 'main') {
  return new Promise(ok => {
    let answer = false;
    const d = sheet(question, detail && h('p', {className: 'soft'}, detail), extra,
      btn(yes, () => { answer = true; d.shut(); }, className), btn('Cancel', () => d.shut(), 'quiet wide'));
    d.done = () => ok(answer);
  });
}
export function askText(title, value = '', props = {}, ...more) {
  return new Promise(ok => {
    let answer = null;
    const input = h('input', {value, autocomplete: 'off', ariaLabel: title, enterKeyHint: 'done', ...props});
    const save = () => { if (input.value.trim()) { answer = input.value.trim(); d.shut(); } };
    // Without this the same key press would also tap whatever gets the focus back.
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
    const d = sheet(title, more, input, btn('Save', save, 'main'));
    d.done = () => ok(answer);
    input.focus();
  });
}
// A tappable row: leading picture, title, small print, trailing mark.
export const listRow = (lead, title, small, onclick, tail = 'next', className = '') =>
  h('button', {type: 'button', className: 'item ' + className, onclick}, lead, h('span', {className: 'grow'}, h('b', {}, title), small && h('small', {}, small)), tail && (typeof tail === 'string' ? icon(tail) : tail));
export function menu(title, items) {
  const d = sheet(title);
  d.fill(title, h('div', {className: 'group'}, items.filter(Boolean).map(([label, small, fn, className]) => listRow(null, label, small, () => { d.shut(); fn(); }, null, className))));
}
// Every word has to start a word in the text, or appear anywhere in it when it is long.
export function matches(text, query) {
  const m = text.toLowerCase(), all = m.split(/[\s,;./:_-]+/);
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(w => all.some(x => x.startsWith(w)) || w.length > 5 && m.includes(w));
}
// Search box over a long list of voices. A filter is a word to look for.
export function searchList(items, match, view, hint, filters = []) {
  let only = null;
  const list = h('div', {className: 'group long'}), rest = h('p', {className: 'soft'}, 'Nothing matches.'), find = h('input', {type: 'search', placeholder: hint, ariaLabel: hint, autocapitalize: 'none', oninput: show});
  const chips = h('div', {className: 'chips'}, filters.map(f => btn(f, () => {
    only = only === f ? null : f;
    for (const c of chips.children) c.setAttribute('aria-pressed', c.textContent === only);
    show();
  }, 'chip')));
  function show() {
    const hits = items.filter(v => matches(match(v), `${find.value} ${only || ''}`));
    list.replaceChildren(...hits.map(view));
    list.hidden = !hits.length;
    rest.hidden = !!hits.length;
  }
  show();
  return [items.length > 8 && find, filters.length > 0 && items.length > 8 && chips, list, rest];
}
