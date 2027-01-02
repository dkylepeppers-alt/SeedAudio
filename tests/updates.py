"""Automatic saving after a restart, and new versions arriving in the open app. Run: python tests/updates.py [screenshot folder]"""
import functools, http.server, os, re, shutil, sys, tempfile, threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import build_app  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
# A folder inside the browser, with a permission that ends with the page, as on Android.
PHONE = """window.asks = 0; window.answer = 'granted'; let now = 'prompt';
  window.showDirectoryPicker = async () => { now = 'granted'; return (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks', {create: true}); };
  FileSystemHandle.prototype.queryPermission = async () => now;
  FileSystemHandle.prototype.requestPermission = async () => { window.asks++; if (!navigator.userActivation.isActive) throw new DOMException('No tap', 'SecurityError'); return now = window.answer; };
  new MutationObserver(() => { window.flashed ||= !!document.querySelector('.keep'); }).observe(document, {childList: true, subtree: true});
  let away = false; Object.defineProperty(document, 'hidden', {get: () => away});
  window.leave = x => { away = x; document.dispatchEvent(new Event('visibilitychange')); };"""
SAVED = """async () => { try { const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks')).getDirectoryHandle('Audiobook Studio backup');
  return JSON.parse(await (await (await dir.getFileHandle('books.json')).getFile()).text()).books.map(b => b.title); } catch { return []; } }"""  # Half-written counts as not there yet.


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        site = Path(tmp) / "site"
        build_app.build(site)
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        ctx = b.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2 if SHOTS else 1, is_mobile=True, has_touch=True, color_scheme=os.getenv("SCHEME", "light"))
        ctx.route(re.compile("^https://"), lambda r: r.abort())
        ctx.add_init_script(PHONE)
        pg, errors = ctx.new_page(), []
        pg.set_default_timeout(8000)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        tap = lambda name: pg.get_by_role("button", name=name, exact=True).last.click()
        row = lambda text: pg.get_by_role("button", name=re.compile(text)).last.click()
        message = lambda text: pg.locator("#message", has_text=text).wait_for()
        version = lambda: pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--test').trim()")

        def became(n):
            pg.wait_for_function("n => getComputedStyle(document.documentElement).getPropertyValue('--test').trim() === n", arg=n, timeout=20000)
            message("Updated to the newest version.")

        def snap(name):
            if SHOTS:
                pg.wait_for_timeout(450)
                pg.screenshot(path=str(SHOTS / f"{name}.png"))

        def until(ready, what):
            for _ in range(160):
                if ready():
                    return
                pg.wait_for_timeout(50)
            raise AssertionError(what)

        def release(n, site=site):
            css = site / "style.css"
            css.write_text(re.sub(r"\n:root\{--test:.*", "", css.read_text(encoding="utf-8")) + f"\n:root{{--test:{n}}}", encoding="utf-8")
            build_app.stamp(site)

        def add(title):
            pg.evaluate("""async title => { const S = await import('./store.js'), id = crypto.randomUUID();
                await S.put('books', id, {id, title, cover: 0, opened: Date.now(), pronunciation: {}, roles: [{name: 'Narrator', notes: '', voice_id: null}], spent: {takes: 1}, chapters: [{id: id + 'c', name: 'One', source: 'Hello there.', rows: [{id: 't1', role: null, source: 'Hello there.', gap_ms: 300, gain_db: 0, version: 1}]}]}); }""", title)
            pg.reload()
            pg.locator(".shelf").wait_for()

        pg.goto(f"http://localhost:{server.server_port}/")
        pg.get_by_role("heading", name="Your story, performed by a full cast").wait_for()
        pg.evaluate("navigator.serviceWorker.ready.then(() => 1)")
        until(lambda: pg.evaluate("!!navigator.serviceWorker.controller"), "The app is not in charge")
        assert pg.locator("#status").is_hidden(), "A first visit is no update"

        # Saving picks itself up after a refresh: the first tap, wherever it lands, is enough.
        add("First")
        tap("Choose a folder")
        message("Done. New work is saved to “Audiobooks” from now on.")
        add("Second")
        assert pg.locator(".keep").count() == 0 and pg.evaluate("asks") == 0
        assert not pg.evaluate("window.flashed"), "The app asked for a folder before it knew that there is one"
        pg.locator(".shelf button").first.click()
        until(lambda: "Second" in pg.evaluate(SAVED), "Saving did not carry on after the refresh")
        assert pg.evaluate("asks") == 1
        tap("Back")
        pg.locator(".shelf").wait_for()
        assert pg.evaluate("asks") == 1, "Asked twice"
        # A no is respected, and the way back is in plain sight.
        pg.reload()
        pg.locator(".shelf").wait_for()
        pg.evaluate("answer = 'denied'")
        tap("Sounds")
        tap("Books")
        pg.get_by_text("Automatic saving is paused").wait_for()
        snap("paused")
        assert pg.evaluate("asks") == 1
        pg.evaluate("answer = 'granted'")
        tap("Turn back on")
        until(lambda: pg.locator(".keep").count() == 0, "The card stayed")

        # Whatever is missing from the folder is saved again, even if the app believed it was there.
        pg.evaluate("async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks')).removeEntry('Audiobook Studio backup', {recursive: true})")
        pg.reload()
        pg.locator(".shelf button").first.click()
        until(lambda: "Second" in pg.evaluate(SAVED), "An emptied folder stayed empty")
        tap("Back")
        # A folder that refuses files says so. It is not a pause, and it never claims to have saved.
        pg.evaluate("() => { window.real = FileSystemFileHandle.prototype.createWritable; FileSystemFileHandle.prototype.createWritable = async () => { throw new DOMException('no', 'NotAllowedError'); }; }")
        tap("Settings")
        row("^Automatic saving is on")
        row("^Change the folder")
        message("Could not save: Your phone does not let the app write there.")
        pg.get_by_text("Automatic saving stopped").wait_for()
        tap("Dismiss")
        snap("refused")
        pg.evaluate("() => { FileSystemFileHandle.prototype.createWritable = window.real; }")
        tap("Try again")
        until(lambda: pg.locator(".keep").count() == 0, "Trying again did not help")

        tap("Settings")
        row("^Automatic saving is on")
        row("^Save now")
        message("Everything is in “Audiobooks”.")

        # An app that was just opened takes the new version before you start.
        release(1)
        pg.reload()
        became("1")

        # In the middle of something it asks, and stays on the same screen.
        pg.locator(".shelf button").first.click()
        pg.get_by_role("button", name=re.compile("^One")).wait_for()
        release(2)
        pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => 1)")
        message("A new version is ready.")
        assert version() == "1"
        snap("ready")
        tap("Update")
        became("2")
        pg.get_by_role("button", name=re.compile("^One")).wait_for()

        # From Settings.
        tap("More")
        row("^Settings")
        row("^Check for updates")
        pg.get_by_text("You have the newest version").wait_for()
        snap("settings")
        release(3)
        row("^Check for updates")
        became("3")

        # Out of sight it installs itself, but never while a sheet with your work in it is open.
        tap("More")
        release(4)
        pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => 1)")
        until(lambda: pg.evaluate("navigator.serviceWorker.getRegistration().then(r => !!r.waiting)"), "Nothing arrived")
        pg.evaluate("leave(true)")
        pg.wait_for_timeout(11000)
        assert version() == "3"
        pg.evaluate("leave(false)")
        pg.keyboard.press("Escape")
        pg.evaluate("leave(true)")
        became("4")

        # Half a version, as in the middle of publishing, is never installed. The next check gets it whole.
        # It is made elsewhere and arrives without its app.js, as the app may look for updates by itself at any moment.
        whole = (site / "app.js").read_bytes()
        draft = Path(shutil.copytree(site, Path(tmp) / "draft"))
        (draft / "app.js").write_bytes(whole + b"\n// new")
        release(5, draft)
        for f in draft.rglob("*"):
            if f.is_file() and f.name not in ("app.js", "sw.js"):
                shutil.copy(f, site / f.relative_to(draft))
        shutil.copy(draft / "sw.js", site / "sw.js")
        pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => 1)")
        pg.wait_for_timeout(1500)
        # A busy computer may still be downloading it.
        pg.wait_for_function("navigator.serviceWorker.getRegistration().then(r => !r.installing)")
        assert not pg.evaluate("navigator.serviceWorker.getRegistration().then(r => !!r.waiting)")
        (site / "app.js").write_bytes(whole + b"\n// new")
        pg.reload()
        became("5")
        # Downloads needs no folder, so nothing is asked after a restart.
        tap("More")
        row("^Settings")
        row("^Automatic saving is on")
        row("^Save to Downloads instead")
        message("From now on, new work goes to Downloads")
        pg.reload()
        pg.get_by_role("button", name=re.compile("^One")).click()
        pg.wait_for_timeout(300)
        assert pg.evaluate("asks") == 0
        tap("Back")
        # Still opens with no connection.
        ctx.set_offline(True)
        pg.reload()
        pg.get_by_role("button", name=re.compile("^One")).wait_for()
        assert version() == "5"
        assert not errors, errors
        b.close()
        server.shutdown()
    print("PASS. Saving resumes by itself and updates install in the open app.")


if __name__ == "__main__":
    main()
