"""Walks through the app on the emulated Android phone from tools/phone.sh, with its own Chromium, keyboard and permission screens.

Usage: tools/phone.sh start, then uv run python tests/phone.py [screenshot folder]. No paid calls."""

import functools
import http.server
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]
import app as flow  # noqa: E402

from tools import build_app  # noqa: E402

PHONE = Path(os.environ.get("SEED_PHONE") or Path.home() / ".cache/seedaudio-phone")
CHROME, PORT = "org.chromium.chrome", 9333
BACKUP = "/sdcard/Audiobooks/Audiobook Studio backup/books.json"
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
START = time.time()
TEXT = "The VHF radio clicked twice.\n\n“Do you see the light?”\n\n* * *\n\nOut beyond the pier, the fog lifted.\n\n-----\n\nMorning came."
STATE = "(async () => { const {state: s} = await import('./keep.js'); return [s.mode, s.paused, s.error]; })()"


def adb(*args, wait=150):
    env = {**os.environ, "HOME": str(PHONE / "home"), "ADB_VENDOR_KEYS": str(PHONE / "home/.android/adbkey")}
    return subprocess.run([PHONE / "platform-tools/adb", *args], capture_output=True, timeout=wait, env=env).stdout


def shell(line):
    return adb("shell", line).decode(errors="ignore").strip()


def done(text, name=""):
    print(f"{time.time() - START:4.0f}s {text}", flush=True)
    if SHOTS and name:
        (SHOTS / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def until(check, text, seconds=120):
    end = time.time() + seconds
    while time.time() < end:
        if found := check():
            return found
        time.sleep(2)
    raise AssertionError(text)


def screen():
    """Everything Android shows: the words, and the box around them."""
    tree = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode(errors="ignore")
    out = []
    for node in re.findall(r"<node [^>]*>", tree):
        box = list(map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups()))
        out += [(words, box) for words in re.findall(r'(?:text|content-desc)="([^"]+)"', node)]
    return out


def press(*names):
    """Taps something of Android's own, such as a permission button."""

    def find():
        return next((box for words, box in screen() for n in names if words.lower() == n.lower()), None)

    x1, y1, x2, y2 = until(find, f"Android never showed {names}")
    shell(f"input tap {(x1 + x2) // 2} {(y1 + y2) // 2}")
    done(f"Pressed {names[0]}")


def touch(pg, target):
    """A finger on the glass, which is what opens the keyboard and counts as a tap."""
    target.scroll_into_view_if_needed()
    top = until(lambda: next((box[1] for words, box in screen() if words == "Web View"), None), "The page is not on the screen")
    box, (scale, slid) = target.bounding_box(), pg.evaluate("[devicePixelRatio, visualViewport.offsetTop]")
    shell(f"input tap {int((box['x'] + box['width'] / 2) * scale)} {int(top + (box['y'] - slid + min(box['height'] / 2, 60)) * scale)}")


def launch(p, url):
    def show():
        adb("shell", "am", "start", "-W", "-n", f"{CHROME}/com.google.android.apps.chrome.Main", "-a", "android.intent.action.VIEW", "-d", url, wait=290)

    show()
    adb("forward", f"tcp:{PORT}", "localabstract:chrome_devtools_remote")
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def answers():
        try:
            return "localhost" in direct.open(f"http://127.0.0.1:{PORT}/json/list", timeout=20).read().decode()
        except OSError:
            # A phone this slow can lose the browser while it starts.
            if not shell(f"pidof {CHROME}"):
                done("Chromium closed while starting. Opening it again")
                show()
            return False

    until(answers, "Chromium did not open the app", 300)
    b = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}", timeout=180000)
    pg = next(x for x in b.contexts[0].pages if "localhost" in x.url)
    pg.set_default_timeout(120000)
    return b, pg


def main():
    os.environ["NO_PROXY"] = os.environ["no_proxy"] = "127.0.0.1,localhost"
    if shell("getprop sys.boot_completed") != "1":
        sys.exit("The phone is not running. Start it with tools/phone.sh start")
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        site = Path(tmp) / "site"
        build_app.build(site)

        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        adb("reverse", "tcp:8123", f"tcp:{server.server_port}")
        url = "http://localhost:8123/"
        shell(f"am force-stop {CHROME}; pm clear {CHROME}; pm grant {CHROME} android.permission.POST_NOTIFICATIONS; rm -rf '{Path(BACKUP).parent}'")

        b, pg = launch(p, url)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.context.route(re.compile("^https://"), flow.Fake())
        tap = lambda name: pg.get_by_role("button", name=name, exact=True).last.click()  # noqa: E731
        row = lambda name: pg.get_by_role("button", name=re.compile(name)).last  # noqa: E731
        pg.get_by_role("heading", name="Your story, performed by a full cast").wait_for()
        done("The app opens", "1-home")

        # The field you type in stays above the keyboard.
        tap("Start a book")
        full = pg.evaluate("visualViewport.height")
        pg.get_by_label("Book title").fill("Signal")
        touch(pg, pg.get_by_label("Book title"))
        until(lambda: pg.evaluate("visualViewport.height") < full - 100, "The keyboard did not open")
        # Chromium slides the page under the keyboard, so what counts is the part that is still seen.
        inside = "(() => { const r = document.activeElement.getBoundingClientRect(), v = visualViewport; return r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1; })()"
        until(lambda: pg.evaluate(inside), "The keyboard covers the field", 30)
        done("The keyboard leaves the field in sight", "2-keyboard")

        pg.get_by_label("Text", exact=True).fill(TEXT)
        time.sleep(3)
        if "mInputShown=true" in shell("dumpsys input_method | grep mInputShown"):
            shell("input keyevent KEYCODE_BACK")
        until(lambda: pg.evaluate("visualViewport.height") >= full - 1, "The keyboard did not close")
        tap("Continue")
        pg.get_by_role("heading", name="Chapter 1", exact=True).wait_for()
        row("^Set it up another way").click()
        row("^Do it by hand").click()
        pg.locator('[data-tab="script"]').click()
        pg.locator(".break").first.wait_for()
        assert pg.locator(".break").count() == 2 and "* * *" not in pg.locator("body").inner_text()
        done("Divider lines are pauses", "3-script")
        shell("input keyevent KEYCODE_BACK")
        pg.get_by_role("heading", name="Your books").wait_for()
        pg.locator(".shelf", has_text="Ready to direct").wait_for()
        done("Android's back button goes home")

        # The real folder screen, and both permissions.
        tap("Settings")
        touch(pg, row("Save to a folder a|Automatic saving"))
        press("Audiobooks")
        press("Use this folder")
        press("Allow")
        until(lambda: any("edit files" in words for words, _ in screen()), "Chromium did not ask to edit files")
        press("Allow")
        until(lambda: "Signal" in shell(f"cat '{BACKUP}'"), "The book did not reach the folder")
        until(lambda: pg.evaluate(STATE) == ["folder", False, ""], "Saving is not on")
        done("Books are saved in the phone's own folder", "4-saved")
        assert not errors, errors
        b.close()

        # Closed completely and opened again: still on, and one tap lets it carry on.
        shell(f"am force-stop {CHROME}")
        b, pg = launch(p, url)
        pg.locator(".shelf button").first.wait_for()
        until(lambda: pg.evaluate(STATE)[0] == "folder", "Automatic saving was forgotten")
        if pg.evaluate(STATE)[1]:
            touch(pg, pg.locator("h1").first)
            press("Allow on every visit", "Allow")
        until(lambda: pg.evaluate(STATE) == ["folder", False, ""], "Saving did not carry on")
        pg.locator(".shelf button").first.click()
        tap("More")
        row("^Title and author").click()
        pg.locator("dialog").last.locator("input").first.fill("Signal Point")
        tap("Save")
        until(lambda: "Signal Point" in shell(f"cat '{BACKUP}'"), "A change after reopening was not saved")
        done("Saving carries on after a restart", "5-reopened")
        b.close()
        server.shutdown()
    print("PASS. The app on real Android: keyboard, back button, folder saving and restart. No paid calls.")


if __name__ == "__main__":
    main()
