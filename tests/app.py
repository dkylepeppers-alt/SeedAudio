"""Phone app end to end in Chromium. Every provider is simulated. Run: python tests/app.py [screenshot folder]"""
import array, functools, http.server, io, json, math, os, re, sys, tempfile, threading, wave
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import build_app

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
KEY = "test-key-123456"
TEXT = (ROOT / "examples/Signal/01/source.txt").read_text(encoding="utf-8")
HEADERS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, idempotency-key"}

CORE_CHECKS = """import('./core.js').then(C => {
  const lines = t => C.speeches(C.split(t)).map(r => (r.role ? 'N:' : '?:') + r.source).join('|');
  const same = (a, b) => { if (a !== b) throw Error(a + ' should be ' + b); };
  same(lines("‘Don’t go,’ said Ann. ‘It’s late.’"), "?:‘Don’t go,’|N:said Ann.|?:‘It’s late.’");
  same(lines("'Don't go,' said Ann. 'It's late.'"), "?:'Don't go,'|N:said Ann.|?:'It's late.'");
  same(lines("'Yes!' the boys' father cried."), "?:'Yes!'|N:the boys' father cried.");
  same(lines("The ’90s were James’ best. 'Tis true."), "N:The ’90s were James’ best. 'Tis true.");
  same(lines("“He said, ‘go,’ and I went,” said Bo."), "?:“He said, ‘go,’ and I went,”|N:said Bo.");
  same(lines("« Bonjour, » dit-il."), "?:« Bonjour, »|N:dit-il.");
  const old = "It rained. ‘Go,’ said Ann.";
  const c = {source: old, rows: [{id: 't0001', role: 'Narrator', source: old, instructions: 'Flat.', gap_ms: 1}]};
  C.reopen(c);
  same(C.speeches(c.rows).map(r => r.role).join(), 'Narrator,,Narrator');
  const book = {roles: [{name: 'Narrator', notes: '', voice_id: 'a'}], pronunciation: {}};
  C.applyDirection(book, [c.rows[1]], {takes: [{id: 't0002', role: 'Ann', instructions: 'Firm.'}]}, new Set());
  same(book.roles.map(r => r.name).join(), 'Narrator,Ann');
  same(c.rows[1].role, 'Ann');
  return 'ok';
})"""


def tone(seconds=0.8):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setparams((1, 2, 24000, 0, "NONE", "NONE"))
        w.writeframes(array.array("h", [int(6000 * math.sin(k * 0.06)) for k in range(int(24000 * seconds))]).tobytes())
    return b.getvalue()


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Fake:
    """SpicyAPI chat, catalog and jobs. Loses the first createTask reply to prove a retry reuses the same purchase."""

    def __init__(self):
        self.calls, self.tasks, self.lose = [], {}, True

    def __call__(self, route):
        req = route.request
        url = req.url
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers=HEADERS)
        if url.startswith("https://media.example/"):
            assert "authorization" not in req.headers
            return route.fulfill(status=200, headers=HEADERS, body=tone(), content_type="audio/wav")
        assert url.startswith("https://api.spicyapi.ai/"), url
        path = url.split(".ai", 1)[1]
        self.calls.append(path)
        if req.headers.get("authorization") != "Bearer " + KEY:
            return route.fulfill(status=401, headers=HEADERS, json={"code": 401, "msg": "Missing credentials"})
        if path.endswith("/models"):
            return route.fulfill(headers=HEADERS, json={"data": [{"id": "x/writer/chat", "task": "chat"}, {"id": "x/video", "task": "video"}]})
        if "/api/v1/models?" in path:
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"items": [{"model": "x/plain/text-to-speech"}]}})
        if "/api/v1/models/" in path:
            props = {"text": {}, "voice_id": {"enum": ["ann", "bob", "cid"]}}
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"inputSchema": {"properties": props}}})
        if path.endswith("/chat/completions"):
            prompt = req.post_data_json["messages"][0]["content"]
            if "You are casting" in prompt:
                assert TEXT.strip() in prompt
                out = {"roles": [{"name": "Narrator", "notes": "Unhurried and observant.", "voice_id": "audiobookjeremy"},
                                 {"name": "Keeper", "notes": "Calm over a marine radio.", "voice_id": "joanne"},
                                 {"name": "Pilot", "notes": "Tired, relieved.", "voice_id": "bruce"}], "pronunciation": {"VHF": "V H F"}}
            else:
                lines = [json.loads(x) for x in re.findall(r'^\{"id":"t\d+","line".*$', prompt, re.M)]
                who = {"“Do you see the light?”": "Keeper", "“Almost,”": "Pilot"}
                out = {"takes": [{"id": x["id"], "role": who.get(x["line"], "Narrator"), "instructions": "Read this calmly.", "gap_ms": 200} for x in lines]}
                out["takes"][2]["text"] = "[quiet]Almost,"
                out["takes"][0]["text"] = "[quiet]Somebody rewrote this."
            return route.fulfill(headers=HEADERS, json={"choices": [{"message": {"content": "Here:\n```json\n" + json.dumps(out) + "\n```"}}]})
        if path.endswith("/quote"):
            data = {"quoteId": "q", "currency": "USD", "estimatedCost": "0.002", "maxCharge": "0.002", "expiresAt": "2099-01-01T00:00:00Z"}
        elif path.endswith("/createTask"):
            idem, body = req.headers["idempotency-key"], req.post_data_json
            assert body["expectedCost"] == "0.002" and body["quoteId"] == "q"
            assert self.tasks.setdefault(idem, body) == body
            if self.lose:
                self.lose = False
                return route.abort()
            data = {"taskId": "job_" + idem}
        else:
            assert path.split("job_")[1] in self.tasks
            data = {"state": "succeeded", "settled": True, "cost": "0.002", "output": {"assets": [{"url": "https://media.example/a"}]}}
        route.fulfill(headers=HEADERS, json={"code": 200, "data": data})


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        site = Path(tmp) / "site"
        build_app.build(site)
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        home = f"http://localhost:{server.server_port}/"
        b = p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        ctx = b.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2, is_mobile=True, has_touch=True,
                            accept_downloads=True, color_scheme=os.getenv("SCHEME", "light"))
        fake, errors = Fake(), []
        ctx.route(re.compile("^https://"), fake)
        pg = ctx.new_page()
        pg.set_default_timeout(6000)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Content Security" in m.text else None)
        shot = 0

        def snap(name):
            nonlocal shot
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), name + " scrolls sideways"
            small = pg.evaluate("""[...document.querySelectorAll('button,.button,select')].filter(e => e.offsetParent && !e.closest('[inert]'))
                .filter(e => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map(e => e.textContent)""")
            assert not small, f"{name} has small tap targets: {small}"
            if SHOTS:
                shot += 1
                pg.wait_for_timeout(250)
                pg.screenshot(path=str(SHOTS / f"{shot:02}-{name}.png"))

        def tap(name):
            pg.get_by_role("button", name=name, exact=True).last.click()

        def message(text):
            pg.locator("#message", has_text=text).wait_for()

        pg.goto(home)
        snap("start")
        # Browsing models before any key is saved asks for the key first.
        tap("Settings")
        pg.get_by_role("button", name=re.compile("^Writer")).click()
        tap("google/gemini-3.8-flash/chat")
        snap("key")
        pg.get_by_label("Your SpicyAPI key").fill(KEY)
        tap("Save")
        tap("x/writer/chat")
        tap("Save")
        pg.get_by_role("button", name=re.compile("^Writer.*x.writer.chat")).wait_for()
        tap("Close")
        pg.get_by_label("Book title").fill("Signal")
        pg.get_by_label("Text", exact=True).fill(TEXT)
        tap("Continue")
        snap("cast-empty")
        # Choosing the narrator by hand must not skip the search for characters.
        tap("Choose a voice")
        pg.get_by_placeholder("Search").fill("spencer")
        pg.get_by_role("button", name=re.compile("^Spencer")).click()
        tap("Find characters with AI")
        message("Found Keeper, Pilot.")
        assert pg.get_by_role("button", name="Spencer", exact=True).count() == 1
        snap("cast")
        tap("Hear Joanne")
        tap("Joanne")
        pg.get_by_placeholder("Search").fill("british female")
        assert pg.locator(".item").count() == 3
        snap("voices")
        tap("Close")
        tap("Next: direct the script")
        tap("Direct with AI")
        message("tags dropped")
        snap("script")
        pg.locator(".line", has_text="Do you see the light?").click()
        snap("line")
        tap("Close")
        tap("Next: record and listen")
        snap("listen")
        tap("Record the chapter")
        pg.get_by_role("heading", name="Record 5 lines for up to $0.01?").wait_for()
        snap("price")
        assert not any("createTask" in c for c in fake.calls)
        tap("Cancel")
        message("Nothing was bought")
        assert not any("createTask" in c for c in fake.calls)
        tap("Record the chapter")
        tap("Record")
        message("1 had a problem")
        snap("problem")
        tap("Record the rest")
        tap("Record")
        message("Recorded.")
        assert len(fake.tasks) == 5, "A retry must not buy a take twice"
        sent = [t["input"]["text"] for t in fake.tasks.values()]
        assert "The V H F radio clicked twice." in sent and "[quiet]Almost," in sent
        tap("Build the chapter")
        pg.locator("audio").wait_for()
        snap("done")
        with pg.expect_download() as d:
            tap("Save MP3")
        assert d.value.suggested_filename == "Signal - Chapter 1.mp3" and d.value.path().stat().st_size > 20000
        with pg.expect_download() as d:
            tap("Save WAV")
        with wave.open(str(d.value.path())) as w:
            seconds = w.getnframes() / w.getframerate()
        assert 6 < seconds < 8, seconds

        # Keys: encrypted at rest, never in a backup, still there after a restart, lockable with a passkey.
        stored = """async () => { const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
            const v = await new Promise(r => { const q = d.transaction('kv').objectStore('kv').getAll(); q.onsuccess = () => r(q.result); });
            return v.map(x => x?.data ? new TextDecoder().decode(x.data) : JSON.stringify(x)).join(); }"""
        assert KEY not in pg.evaluate(stored) and KEY not in pg.evaluate("JSON.stringify({...localStorage})")
        pg.locator("#title").click()
        snap("books")
        with pg.expect_download() as d:
            tap("Save backup")
        assert KEY not in d.value.path().read_text(encoding="utf-8")
        tap("Close")
        cdp = ctx.new_cdp_session(pg)
        cdp.send("WebAuthn.enable")
        cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {"protocol": "ctap2", "ctap2Version": "ctap2_1", "transport": "internal",
                 "hasResidentKey": True, "hasUserVerification": True, "isUserVerified": True, "hasPrf": True}})
        tap("Settings")
        snap("settings")
        pg.get_by_label("Ask for my fingerprint").check()
        pg.wait_for_function(f"({stored})().then(x => x.includes('salt'))")
        pg.reload()
        assert pg.evaluate("import('./store.js').then(async s => { await s.vault.load(); return s.vault.locked; })")
        tap("Settings")
        pg.get_by_text("Saved ✓").wait_for()

        # Another voice model brings its own voices and drops Seed-only fields.
        pg.get_by_role("button", name=re.compile("^Voices")).click()
        tap("bytedance/seed-speech-3.0/text-to-speech")
        tap("x/plain/text-to-speech")
        snap("model")
        tap("Save")
        tap("Close")
        pg.locator('[data-tab="cast"]').click()
        assert pg.get_by_role("button", name="Choose a voice").count() == 3
        pg.locator(".role button.left").nth(1).click()
        pg.get_by_role("button", name=re.compile("^ann")).click()
        pg.locator('[data-tab="script"]').click()
        pg.locator(".line", has_text="Do you see the light?").click()
        tap("Record this line")
        tap("Record")
        message("Recorded.")
        assert list(fake.tasks.values())[-1]["input"] == {"text": "Do you see the light?", "voice_id": "ann"}

        # Switching back restores the first cast.
        tap("Settings")
        pg.get_by_role("button", name=re.compile("^Voices")).click()
        tap("Type a model name")
        pg.get_by_label("Model name").fill("bytedance/seed-speech-3.0/text-to-speech")
        tap("Save")
        tap("Save")
        pg.get_by_role("button", name=re.compile("^Voices.*seed-speech-3")).wait_for()
        tap("Close")
        pg.locator('[data-tab="cast"]').click()
        pg.get_by_role("button", name="Joanne", exact=True).wait_for()

        # Dialogue styles, apostrophes, and a chapter that was directed without casting.
        assert pg.evaluate(CORE_CHECKS) == "ok"

        # The installed app still opens with no connection.
        pg.evaluate("navigator.serviceWorker.ready.then(() => 1)")
        pg.reload()
        ctx.set_offline(True)
        pg.reload()
        pg.locator("#title", has_text="Signal").wait_for()
        assert not errors, errors
        b.close()
        server.shutdown()
    print("PASS. Phone app flow with simulated providers. No paid calls.")


if __name__ == "__main__":
    main()
