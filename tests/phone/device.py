"""Drives an emulated Android phone: touches the real screen, and talks to the web page behind it."""
import json, re, subprocess, time, urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import websocket

SHOTS = Path("shots")


def adb(*args, check=True, binary=False):
    r = subprocess.run(["adb", *args], capture_output=True, timeout=120)
    if check and r.returncode:
        raise RuntimeError(f"adb {args}: {r.stderr.decode()[-500:]} {r.stdout.decode()[-500:]}")
    return r.stdout if binary else r.stdout.decode(errors="replace").strip()


def shell(cmd, check=True):
    return adb("shell", cmd, check=check)


def snap(name):
    SHOTS.mkdir(exist_ok=True)
    (SHOTS / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))


def screen():
    """Everything with words on it: (text, x, y, package)."""
    for _ in range(5):
        shell("uiautomator dump /data/local/tmp/ui.xml", check=False)
        out = shell("cat /data/local/tmp/ui.xml", check=False)
        try:
            root = ET.fromstring(out)
            break
        except ET.ParseError:
            time.sleep(1)
    else:
        return []
    found = []
    for n in root.iter("node"):
        text = n.get("text") or n.get("content-desc")
        if text:
            a, b, c, d = map(int, re.findall(r"-?\d+", n.get("bounds")))
            found.append((text, (a + c) // 2, (b + d) // 2, n.get("package")))
    return found


def touch(pattern, timeout=20, package=None):
    end = time.time() + timeout
    while time.time() < end:
        seen = screen()
        for text, x, y, pkg in seen:
            if re.search(pattern, text, re.I) and (not package or package in pkg):
                shell(f"input tap {x} {y}")
                time.sleep(1.2)
                return text
        time.sleep(.7)
    snap("missing")
    raise AssertionError(f"Nothing on the screen says {pattern!r}. It shows {[t[0][:60] for t in seen]}")


def until(ready, what, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        try:
            got = ready()
        except (OSError, websocket.WebSocketException, RuntimeError):
            got = None
        if got:
            return got
        time.sleep(.5)
    snap("stuck")
    raise AssertionError(what)


class Page:
    """The page in Chrome or in the app."""
    def __init__(self, socket, port, match):
        adb("forward", f"tcp:{port}", f"localabstract:{socket}")

        def find():
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=5) as r:
                return next((p for p in json.load(r) if p.get("type") == "page" and match in p["url"]), None)
        self.ws = websocket.create_connection(until(find, f"No page at {socket}", 60)["webSocketDebuggerUrl"], suppress_origin=True, timeout=90)
        self.n = 0

    def js(self, code, gesture=True):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": "Runtime.evaluate", "params": {"expression": code, "awaitPromise": True, "returnByValue": True, "userGesture": gesture}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == self.n:
                break
        if "error" in m or "exceptionDetails" in m["result"]:
            raise RuntimeError(json.dumps(m)[:900])
        return m["result"]["result"].get("value")

    def tap(self, name):
        """A button by the start of its words."""
        self.js("""(() => { const all = [...document.querySelectorAll('button,.button')].filter(b => b.offsetParent && !b.closest('[inert]')), b = all.filter(b => (b.ariaLabel || b.textContent).trim().startsWith(%s)).at(-1);
            if (!b) throw Error('No button. There are: ' + all.map(b => b.ariaLabel || b.textContent).join(' | ')); b.click(); })()""" % json.dumps(name))

    def text(self):
        return self.js("document.body.innerText")
