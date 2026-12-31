// Brings in new versions while the app stays open. A version downloads in full first, then takes over at a moment when nothing can be lost.
const sw = navigator.serviceWorker, EVERY = 30 * 60e3;
// ready: a whole new version is on the phone, waiting for its moment.
export const state = {ready: false};
export const supported = !!sw;
let rules, reg, known = false, stale = false, moving = false, touched = false, checked = 0, away = 0;
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = true; }, {capture: true, passive: true});

function reload() {
  sessionStorage.setItem('updated', Math.round(scrollY));
  location.reload();
}
async function found() {
  if (state.ready) return;
  state.ready = true;
  // The app may still be opening, so one try is not enough.
  for (let i = 0; i < 5; i++) {
    if (await settle()) return;
    await new Promise(ok => setTimeout(ok, 500));
  }
  rules.changed();
}
function watch(worker) {
  worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && sw.controller) found(); });
}
// Alone, it only acts right after opening, before the first touch, or while the app is out of sight. A tap on Update always may.
async function settle(asked = false) {
  const now = () => asked || rules.calm() && (document.hidden || !touched);
  if (!state.ready || moving || !now()) return false;
  moving = true;
  try {
    await rules.flush();
    // Another tab may be recording, and a new version would take away the files it still needs.
    if (!now() || !await navigator.locks.request('studio-work', {ifAvailable: true}, x => !!x)) return moving = false;
  } catch { return moving = false; }
  if (stale || !reg?.waiting) reload();
  else { reg.waiting.postMessage('use'); setTimeout(() => { moving = false; }, 10000); }
  return true;
}
export const apply = () => settle(true);
// Asks the server now. Answers whether there is something new, and throws without a connection.
export async function check() {
  checked = Date.now();
  await reg.update();
  const coming = reg.installing;
  if (coming) await new Promise((ok, no) => {
    const look = () => { if (coming.state === 'redundant') no(Error('The download did not finish.')); else if (coming.state !== 'installing') ok(); };
    coming.addEventListener('statechange', look); look();
  });
  if (reg.waiting && sw.controller) found();
  return state.ready;
}
const quietly = () => { if (reg && navigator.onLine && Date.now() - checked > 5 * 60e3) check().catch(() => {}); };

// rules: calm() is true when nothing is open, playing or running. flush() finishes saving. changed() hears that a version waits.
// Returns how far down the page was if an update just happened, or null.
export async function start(how) {
  if (rules) return null;
  rules = how;
  const was = sessionStorage.getItem('updated');
  sessionStorage.removeItem('updated');
  if (sw) {
    known = !!sw.controller;
    sw.addEventListener('controllerchange', () => {
      // The very first version taking charge is no update.
      if (!known) { known = true; return; }
      stale = true;
      if (moving) reload(); else found();
    });
    document.addEventListener('visibilitychange', () => {
      clearInterval(away);
      // A quick look at another app is not a pause.
      if (document.hidden) away = setInterval(settle, 10000); else quietly();
    });
    addEventListener('online', quietly);
    setInterval(quietly, EVERY);
    sw.register('sw.js').then(r => {
      reg = r;
      watch(r.installing);
      r.addEventListener('updatefound', () => watch(r.installing));
      if (r.waiting && sw.controller) found();
      quietly();
    }).catch(() => {});
  }
  return was === null ? null : +was;
}
