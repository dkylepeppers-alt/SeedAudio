"""What protects your work, time and money, one check for each thing that once went wrong, in Chromium. Every provider is simulated.
Run: python tests/guards.py [name of a check ...]. Set SHOTS to a folder for screenshots, and SCHEME=dark for dark mode."""
import base64, functools, http.server, json, os, re, subprocess, sys, tempfile, threading, time, traceback, urllib.parse, zipfile
from email.utils import formatdate
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from app import HEADERS, KEY, NANO_KEY, Fake, Quiet, build_app, painting, tone
from promises import DB

SHOTS = Path(os.environ["SHOTS"]) if os.getenv("SHOTS") else None
NANO = {"type": "nano", "base": "https://nano-gpt.com/api/v1", "model": "bytedance/seed-tts-3.0", "voices": ["joanne_en", "adrian_en", "dean_en"], "rate": .02, "seen": 4e12}
SPICY = {"type": "spicy", "base": "https://api.spicyapi.ai/api/v1", "model": "bytedance/seed-speech-3.0/text-to-speech", "voices": [], "fields": {"voice_id": True, "instructions": True, "wav": True}, "seen": 4e12}
WRITER = {"type": "spicy", "base": "https://api.spicyapi.ai/v1", "model": "x/writer/chat"}
NONE = {"type": "", "base": "", "model": ""}
FOLDER = """window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks', {create: true});
  FileSystemHandle.prototype.queryPermission = async () => 'granted'; FileSystemHandle.prototype.requestPermission = async () => 'granted';"""
# A file the app takes away while the folder is being listed is simply gone.
TREE = """async () => { const o = [], walk = async (d, p) => { for await (const f of d.values()) if (f.kind === 'file') { const x = await f.getFile().catch(e => { if (e.name !== 'NotFoundError') throw e; }); if (x) o.push(p + f.name + ' ' + x.size); } else await walk(f, p + f.name + '/'); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks', {create: true}), ''); return o.sort(); }"""


def row(i, source, **more):
    return {"id": f"t{i:04}", "role": "Narrator", "source": source, "instructions": "Calm.", "gap_ms": 320, "gain_db": 0, "version": 1, **more}


def chap(id, name, rows, **more):
    return {"id": id, "name": name, "source": " ".join(r.get("source", r.get("break", "")) for r in rows), "rows": rows, "cast": True, "words": True, **more}


def book(id, title, chapters, voice="dean_en", **more):
    return {"id": id, "title": title, "cover": 1, "opened": 1, "pronunciation": {}, "roles": [{"name": "Narrator", "notes": "", "voice_id": voice}], "chapters": chapters, **more}


def simple(**more):
    return book("b", "Signal", [chap("c", "One", [row(1, "Hello there.")])], **more)


class App:
    """The app on a phone with some books on it."""
    site = browser = None

    def __init__(self, books=(), voice=NANO, size=(360, 740), init="", big=False, sound=NONE, writer=WRITER, retag=False, fake=Fake):
        self.ctx = self.browser.new_context(viewport={"width": size[0], "height": size[1]}, device_scale_factor=2 if SHOTS else 1, is_mobile=True, has_touch=True,
                                            accept_downloads=True, service_workers="block", color_scheme=os.getenv("SCHEME", "light"))
        self.fake, self.big = fake(), big
        self.fake.lose = self.fake.fail = False
        self.ctx.route(re.compile("^https://"), self.fake)
        if init:
            self.ctx.add_init_script(init)
        self.p = self.tab()
        settings = {"voice": voice, "writer": writer, "sound": sound, "retag": retag}
        self.db(f"""const S = await import('./store.js'); await S.vault.load(); await S.vault.save({json.dumps({"nano-gpt.com": NANO_KEY, "api.spicyapi.ai": KEY})});
            await put('kv', 'settings', {json.dumps(settings)}); for (const b of {json.dumps(list(books))}) await put('books', b.id, b);""")
        self.reload()

    def tab(self):
        p = self.ctx.new_page()
        p.set_default_timeout(6000)
        p.errors = []
        p.on("pageerror", lambda e: p.errors.append(str(e)))
        if self.big:
            self.ctx.new_cdp_session(p).send("Page.setFontSizes", {"fontSizes": {"standard": 26, "fixed": 22}})
        p.goto(self.site)
        p.locator("#view > *").first.wait_for()
        return p

    def reload(self):
        self.p.reload()
        self.p.locator("#view > *").first.wait_for()

    def db(self, code, p=None):
        return (p or self.p).evaluate("async () => {" + DB + code + "}")

    def books(self):
        return self.db("return await get('books')")

    def record(self, seconds=1):
        """Puts a recording under every line, as if it was paid for."""
        self.db(f"""const P = await import('./providers.js'), s = await get('kv', 'settings'), wav = Uint8Array.from(atob('{base64.b64encode(tone(seconds)).decode()}'), c => c.charCodeAt(0));
            for (const b of await get('books')) for (const c of b.chapters) for (const r of c.rows) if (r.source) await put('audio', P.takeKey(s.voice, b, r), new Blob([wav]));""")
        self.reload()


def tap(p, name):
    p.get_by_role("button", name=name, exact=True).last.click()


def press(p, pattern):
    p.get_by_role("button", name=re.compile(pattern)).last.click()


def message(p, text):
    p.locator("#message", has_text=text).wait_for()


def until(p, ready, why="It did not happen", seconds=6):
    for _ in range(seconds * 10):
        if ready():
            return
        p.wait_for_timeout(100)
    raise AssertionError(why)


def enter(p, chapter="One", tab=None):
    p.locator(".shelf button").first.click()
    press(p, "^" + chapter)
    if tab:
        p.locator(f'[data-tab="{tab}"]').click()


def snap(p, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        p.wait_for_timeout(450)
        p.screenshot(path=str(SHOTS / f"{name}.png"))


CHECKS = []


def check(f):
    CHECKS.append(f)
    return f


@check
def two_tabs_keep_both_changes():
    a = App([simple()])
    p, q = a.p, a.tab()
    p.bring_to_front()
    enter(p)
    tap(p, "More")
    press(p, "^Rename")
    p.locator("dialog input").fill("Renamed here")
    p.keyboard.press("Enter")
    until(p, lambda: a.books()[0]["chapters"][0]["name"] == "Renamed here")
    # The other tab opens the book, which saves it. It must not bring back the old name.
    q.bring_to_front()
    q.locator(".shelf button").first.click()
    q.get_by_text("Renamed here").first.wait_for()
    assert a.books()[0]["chapters"][0]["name"] == "Renamed here"
    # Each tab changed something else in the same book: both stay, and money adds up.
    got = q.evaluate("""async () => { const S = await import('./store.js'), was = {id: 'b', a: 1, b: 1, spent: {voice: 1}, rows: [{id: 1, x: 1}, {id: 2, x: 1}, {id: 3, x: 1}]};
        const mine = structuredClone(was), now = structuredClone(was); mine.a = 2; mine.rows[0].x = 2; mine.rows.splice(1, 1); mine.spent.voice = 3; now.b = 2; now.rows[2].x = 5; now.rows.push({id: 4, x: 1}); now.spent.voice = 1.5;
        return S.merge(was, mine, now); }""")
    assert got == {"id": "b", "a": 2, "b": 2, "spent": {"voice": 3.5}, "rows": [{"id": 1, "x": 2}, {"id": 3, "x": 5}, {"id": 4, "x": 1}]}, got
    got = q.evaluate("""async () => { const S = await import('./store.js'), m = x => ({type: x, base: x, model: x}), was = {voice: m('a'), writer: m('a')}, mine = structuredClone(was);
        mine.voice = {...m('a'), model: 'c'}; return S.merge(was, mine, {voice: m('b'), writer: m('b')}); }""")
    assert got == {"voice": {"type": "a", "base": "a", "model": "c"}, "writer": {"type": "b", "base": "b", "model": "b"}}, got
    # Both tabs save their first sound, and both stay.
    p.evaluate("""async () => { const [x, y] = await Promise.all(['x', 'y'].map(n => import('./store.js?' + n))), one = await x.get('kv', 'sounds') || [], two = await y.get('kv', 'sounds') || [];
        one.push({key: 'one'}); two.push({key: 'two'}); await x.put('kv', 'sounds', one); await y.put('kv', 'sounds', two); }""")
    assert sorted(x["key"] for x in a.db("return await get('kv', 'sounds')")) == ["one", "two"]
    # A book deleted in one tab does not come back from the other, not even by a save that comes late.
    q.evaluate("async () => { window.late = (await (await import('./store.js')).all('books'))[0]; }")
    p.bring_to_front()
    p.evaluate("async () => (await import('./store.js')).del('books', 'b')")
    until(q, lambda: q.locator(".shelf button").count() == 0, "The other tab still shows the book")
    assert "deleted in another tab" in q.evaluate("async () => { try { await (await import('./store.js')).put('books', 'b', window.late); return ''; } catch (e) { return e.message; } }")
    assert a.books() == []


@check
def two_tabs_buy_a_line_once():
    a = App([simple()])
    p, q = a.p, a.tab()
    for x in (p, q):
        x.bring_to_front()
        enter(x, tab="script")
        x.locator(".line").first.click()
    p.bring_to_front()
    tap(p, "Record this line")
    until(p, lambda: len(a.fake.nano_takes) == 1 and p.locator("#stage").is_hidden())
    q.bring_to_front()
    press(q, "^Record (this line|again)$")
    message(q, "already recorded in another tab")
    assert len(a.fake.nano_takes) == 1


@check
def your_wording_survives_the_ai():
    a = App([book("b", "Signal", [chap("c", "One", [row(1, "I paid fifteen dollars.", text="I paid fifty dollars.")])])])
    p = a.p
    got = p.evaluate("""async () => { const C = await import('./core.js'), T = new Set(['[angry]']), line = more => ({id: 't0001', role: 'Ann', source: '“I paid fifteen.”', instructions: 'x', version: 1, ...more}); C.knowTags(T);
        const a = line({text: 'I [angry]paid fifty.'}), b = line({text: 'I paid fifty.'}), c = line({text: 'I [angry]paid fifty.'}), d = line({text: '[angry]I paid fifteen.'});
        C.applyDirection([a], C.readLines('{"id":"t1","instructions":"Warm.","tags":[]}'), T);
        C.applyDirection([b], C.readLines('{"id":"t1","instructions":"Warm.","tags":[{"tag":"angry","before":"fifty"}]}'), T);
        C.applySpeakers({roles: [{name: 'Ann'}, {name: 'Bo'}]}, [c], C.readLines('{"id":"t1","role":"Bo"}'));
        C.applyDirection([d], C.readLines('{"id":"t1","instructions":"Warm.","tags":[]}'), T);
        return [a.text, b.text, c.text, d.text ?? null, C.directPrompt({roles: [], pronunciation: {}}, [b], [b], T).includes('fifty')]; }""")
    assert got == ["I paid fifty.", "I paid [angry]fifty.", "I paid fifty.", None, True], got
    enter(p)
    tap(p, "More")
    press(p, "^Direct the script again")
    press(p, "^Speakers and performance")
    p.get_by_text("Your wording stays.").last.wait_for()
    tap(p, "Start")
    until(p, lambda: a.books()[0]["chapters"][0]["rows"][0]["instructions"] == "Read this calmly.")
    assert a.books()[0]["chapters"][0]["rows"][0]["text"] == "I paid fifty dollars."


@check
def casting_cannot_change_recorded_words():
    a = App()
    got = a.p.evaluate("""async () => { const C = await import('./core.js'), b = {roles: [{name: 'Narrator', voice_id: 'v'}], pronunciation: {}}, r = C.readCast('{"roles":[{"name":"Narrator"}],"pronunciation":{"fifty":"fifteen","quay":"KEY"}}');
        const notes = C.applyCast(b, r, null, undefined, '', w => w === 'fifty'); return [b.pronunciation, notes.some(n => n.text.includes('fifty'))]; }""")
    assert got == [{"quay": "key"}, True], got
    assert a.p.evaluate("async () => { const C = await import('./core.js'), r = {id: 't0001', source: 'I paid fifteen.', text: 'I paid fifty.'}; return [C.hasWord(r, 'fifty'), C.hasWord(r, 'fifteen')]; }") == [True, False]


@check
def typed_text_survives_an_import_and_a_full_phone():
    a = App()
    p = a.p
    tap(p, "Start a book")
    area = p.locator("textarea.words")
    area.fill("My precious draft.")
    file = {"name": "x.txt", "mimeType": "text/plain", "buffer": b"Imported words here."}
    p.locator("input[type=file]").first.set_input_files(file)
    p.get_by_role("heading", name="You already have text here").wait_for()
    snap(p, "text-or-file")
    tap(p, "Cancel")
    assert area.input_value() == "My precious draft."
    p.locator("input[type=file]").first.set_input_files(file)
    press(p, "^Add it after my text")
    until(p, lambda: area.input_value() == "My precious draft.\n\nImported words here.")
    p.evaluate("""() => { const o = IDBObjectStore.prototype.put; window.fix = () => { IDBObjectStore.prototype.put = o; };
        IDBObjectStore.prototype.put = function (v, k) { if (this.name === 'books') throw new DOMException('full', 'QuotaExceededError'); return o.call(this, v, k); }; }""")
    tap(p, "Continue")
    message(p, "Not added. Your phone is out of space. Your text is still here.")
    snap(p, "not-added")
    assert area.input_value().startswith("My precious draft.") and a.books() == []
    assert a.db("return Object.values(await get('kv', 'draft')).map(x => x.text)") == ["My precious draft.\n\nImported words here."]
    p.evaluate("fix()")
    tap(p, "Continue")
    p.get_by_role("heading", name="Chapter 1").wait_for()
    assert len(a.books()[0]["chapters"]) == 1 and a.db("return Object.keys(await get('kv', 'draft'))") == []


@check
def downloads_are_sent_and_can_be_sent_again():
    a = App([simple()], init="delete window.showDirectoryPicker; window.clicks = []; HTMLAnchorElement.prototype.click = function () { clicks.push(this.download); };")
    p = a.p
    a.record()
    p.evaluate("async () => { const K = await import('./keep.js'); await K.downloads(); await K.save(); }")
    first = p.evaluate("clicks.length")
    assert first
    tap(p, "Settings")
    p.get_by_text("Everything was sent to Downloads just now.").wait_for()
    press(p, "^Automatic saving is on")
    snap(p, "sent-to-downloads")
    press(p, "^Download the last files again")
    until(p, lambda: p.evaluate("clicks.length") == 2 * first, "The same files did not go out again")
    if not p.get_by_role("button", name=re.compile("^Download everything again")).count():
        tap(p, "Settings")
        press(p, "^Automatic saving is on")
    press(p, "^Download everything again")
    message(p, "Backup sent to Downloads.")
    until(p, lambda: p.evaluate("clicks.at(-1)") == "Audiobook backup.zip")
    tap(p, "Download again")
    until(p, lambda: p.evaluate("clicks.slice(-2).every(x => x === 'Audiobook backup.zip')"))


@check
def folder_copies_that_vanish_are_saved_again():
    a = App([simple()], init=FOLDER)
    p = a.p
    a.record()
    p.evaluate("async () => { const K = await import('./keep.js'); await K.use(await showDirectoryPicker(), null); }")
    full = [x for x in p.evaluate(TREE) if "Recordings/" in x]
    assert full
    p.evaluate("async () => (await (await showDirectoryPicker()).getDirectoryHandle('Audiobook Studio backup')).removeEntry('Recordings', {recursive: true})")
    a.reload()
    p.evaluate("async () => (await import('./keep.js')).save()")
    until(p, lambda: [x for x in p.evaluate(TREE) if "Recordings/" in x] == full, "The recordings are not back in the folder")


@check
def restoring_part_of_a_backup_says_what_is_missing():
    a = App()
    p = a.p
    with tempfile.TemporaryDirectory() as tmp:
        one, two = Path(tmp) / "part 1.zip", Path(tmp) / "part 2.zip"
        with zipfile.ZipFile(one, "w") as z:
            z.writestr("Audiobook Studio backup/books.json", json.dumps({"app": "audiobook-studio", "books": [simple()]}))
            z.writestr("Audiobook Studio backup/recordings.json", json.dumps({"a": "key a", "b": "key b"}))
            z.writestr("Audiobook Studio backup/Recordings/a.wav", tone())
        with zipfile.ZipFile(two, "w") as z:
            z.writestr("Audiobook Studio backup/recordings.json", json.dumps({"b": "key b"}))
            z.writestr("Audiobook Studio backup/Recordings/b.wav", tone())

        def restore(*files):
            with p.expect_file_chooser() as picked:
                tap(p, "Restore backup")
                if p.locator("dialog").count():
                    press(p, "^From a backup file")
            picked.value.set_files([str(f) for f in files])

        restore(one)
        p.get_by_role("heading", name="Some recordings are missing").wait_for()
        snap(p, "parts-missing")
        # Nothing was touched before you answered.
        assert a.books() == []
        tap(p, "Cancel")
        assert a.books() == [] and a.db("return await keys('audio')") == []
        restore(one)
        p.locator("dialog input[type=file]").last.set_input_files(str(two))
        message(p, "Backup restored, with 2 recordings.")
        assert sorted(a.db("return await keys('audio')")) == ["key a", "key b"]
        # A folder keeps counting however many files are added to it.
        assert p.evaluate("""async () => { const K = await import('./keep.js'), part = (...n) => ({read: async f => f === 'recordings.json' ? new Blob([JSON.stringify(Object.fromEntries(n.map(x => [x, 'k' + x])))]) : null, take: async x => n.includes(x) ? new Blob(['x']) : null});
            const two = K.both(part('1'), {...part('2'), files: [1]}); return [!two.files, await K.survey(K.both(two, {...part('3'), files: [1]}), new Set())]; }""") == [True, {"all": 3, "missing": 0}]
        # Without the other part you are told what stays away, and adding it later completes the book.
        b = App()
        p = b.p
        restore(one)
        tap(p, "Restore without them")
        message(p, "1 recording is still missing.")
        assert b.db("return await keys('audio')") == ["key a"]


@check
def unknown_prices_are_not_free():
    a = App()
    got = a.p.evaluate("""async () => { const P = await import('./providers.js'), real = fetch, js = j => { window.fetch = async () => new Response(JSON.stringify(j)); };
        js({data: [{id: 'x/a', name: 'X: A'}, {id: 'x/b', name: 'X: B', pricing: {prompt: '0', completion: '0'}}]});
        const list = (await P.voiceModels({type: 'openrouter', base: 'https://x.test'}, 'k')).map(m => [m.id, m.cost === 'Free']); window.fetch = real; return list.sort(); }""")
    assert got == [["x/a", False], ["x/b", True]], got


@check
def stop_is_always_within_reach():
    bk = book("b", "Signal", [{"id": "c", "name": "One", "source": "“Hi,” said Ann.", "rows": [row(1, "“Hi,”", role=None, instructions=""), row(2, "said Ann.", role=None, instructions="")]}])
    for size, big in (((360, 740), True), ((320, 640), True), ((740, 360), True), ((740, 360), False), ((360, 740), False)):
        a = App([bk], size=size, big=big, retag=True, init="try { Object.defineProperty(Notification, 'permission', {get: () => 'default'}); } catch {}")
        p = a.p
        a.fake.hold = True
        enter(p)
        tap(p, "Prepare with AI")
        p.locator("#stage #steps li").first.wait_for()
        until(p, lambda: a.fake.held)
        snap(p, f"working-{size[0]}x{size[1]}{'-large' if big else ''}")
        for id in ("stop", "shrink"):
            box = p.locator("#" + id).bounding_box()
            assert box and box["y"] >= 0 and box["y"] + box["height"] <= size[1] and box["x"] >= 0 and box["x"] + box["width"] <= size[0], (size, big, id, box)
        assert p.evaluate("(() => { const r = document.getElementById('stop').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id; })()") == "stop"
        a.ctx.close()


class Dear(Fake):
    """A service that sets aside more than its listed price, and returns what it does not use."""
    def __call__(self, route):
        if route.request.url.endswith("/quote") and route.request.method == "POST":
            self.quotes = getattr(self, "quotes", 0) + 1
            return route.fulfill(headers=HEADERS, json={"code": 200, "data": {"quoteId": "q", "currency": "USD", "estimatedCost": "0.002", "maxCharge": "0.5", "expiresAt": "2099-01-01T00:00:00Z"}})
        return super().__call__(route)


@check
def a_sound_is_made_without_asking_about_the_price():
    a = App(sound={"type": "spicy", "base": "https://api.spicyapi.ai/api/v1", "model": "bytedance/seed-audio-1.5/text-to-audio"}, fake=Dear)
    p = a.p
    tap(p, "Sounds")
    press(p, "^Make a")
    p.get_by_label("What it sounds like").fill("Rain")
    until(p, lambda: p.get_by_role("button", name="Make it", exact=True).is_enabled())
    assert "$" not in p.locator("dialog").last.inner_text()
    snap(p, "sound-make")
    tap(p, "Make it")
    message(p, "is ready.")
    assert len(a.fake.tasks) == 1
    # What is shown afterwards is the receipt, not the most it could have been.
    got = a.db("return (await get('kv', 'spent')).spent")
    assert got.get("sound") == .002 and not got.get("loose"), got


@check
def an_audition_starts_without_a_question():
    line = ", this is quite a long line for reading aloud."
    a = App([book("b1", "Alpha", [chap("c1", "One", [row(1, "Hello one" + line)])]), book("b2", "Beta", [chap("c2", "One", [row(1, "Hello two" + line)])])])
    p = a.p
    for i, title in ((1, "Alpha"), (2, "Beta")):
        p.locator(".shelf button", has_text=title).click()
        press(p, "^One")
        p.locator('[data-tab="cast"]').click()
        p.locator("main").get_by_role("button", name=re.compile("Dean")).last.click()
        p.locator("dialog").last.locator(".pair .item").nth(1).click()
        p.get_by_text("The preview is free. The line: ").wait_for()
        press(p, "read the line$")
        until(p, lambda: len(a.fake.nano_takes) == i)
        tap(p, "Close")
        tap(p, "Back")
        tap(p, "Back")


@check
def a_lost_line_is_asked_about_after_a_day():
    a = App([simple(voice="joanne")], voice=SPICY)
    p = a.p
    a.db("const P = await import('./providers.js'), b = (await get('books'))[0], s = await get('kv', 'settings'); await put('jobs', P.takeKey(s.voice, b, b.chapters[0].rows[0]), {pending: true, at: Date.now() - 25 * 3600e3, max: 1});")
    a.reload()
    enter(p, tab="script")
    press(p, "^Record")
    p.get_by_text("SpicyAPI may have charged").wait_for()
    snap(p, "lost-line")
    tap(p, "Cancel")
    message(p, "Nothing was bought.")
    assert not a.fake.tasks
    press(p, "^Record")
    tap(p, "Record")
    until(p, lambda: len(a.fake.tasks) == 1 and a.db("return (await keys('audio')).length") > 0)


@check
def every_ai_request_is_counted():
    a = App()
    got = a.p.evaluate("""async () => { const P = await import('./providers.js'), real = fetch, seen = [], js = j => { window.fetch = async () => new Response(JSON.stringify(j)); }, w = {base: 'https://x.test', model: 'm'};
        let done = false; js({choices: [{message: {content: 'hi'}}]});
        await P.chat(w, 'k', 'p', async u => { await new Promise(r => setTimeout(r, 50)); seen.push(u); done = true; });
        const waited = done; js({choices: [{message: {content: 'hi'}}], usage: {cost: .2}}); await P.chat(w, 'k', 'p', u => { seen.push(u); });
        window.fetch = real; return [waited, seen, P.chatCost({}, {sent: 1, received: 10}), P.chatCost({cost: .5}, {plan: true})]; }""")
    assert got == [True, [None, {"cost": .2}], None, .5], got


@check
def a_failed_purchase_can_be_tried_again():
    a = App([simple(voice="joanne")], voice=SPICY)
    p = a.p
    got = p.evaluate("""async () => { const P = await import('./providers.js'), real = fetch, calls = [], v = {type: 'spicy', base: 'https://x.test'}, job = {taskId: 'z', state: 'failed'};
        window.fetch = async u => { calls.push(u.split('/').pop().split('?')[0]); return new Response(JSON.stringify({code: 200, data: {quoteId: 'q', currency: 'USD', estimatedCost: '0.1', maxCharge: '0.1', expiresAt: '2099-01-01T00:00:00Z'}})); };
        const price = await P.quote(v, 'k', {}, job, async () => {}), old = {pending: true, at: Date.now() - 24 * 3600e3, max: .1}, late = await P.quote(v, 'k', {}, old, async () => {}); window.fetch = real; return [price, calls, job.taskId ?? null, late, !!old.lost]; }""")
    assert got == [.1, ["quote", "quote"], None, .1, True], got
    # Being refused for a moment does not forget what was paid for.
    assert p.evaluate("""async () => { const P = await import('./providers.js'), real = fetch, job = {taskId: 'z', max: .1}; window.fetch = async () => new Response('{}', {status: 403});
        try { await P.render({type: 'spicy', base: 'https://x.test'}, 'k', {}, job, async () => {}); } catch {} window.fetch = real; return job.taskId; }""") == "z"
    # Every route to a paid take gets past a request that failed, and no message names a button that is not there.
    a.db("const P = await import('./providers.js'), b = (await get('books'))[0], s = await get('kv', 'settings'); await put('jobs', P.takeKey(s.voice, b, b.chapters[0].rows[0]), {taskId: 'gone', state: 'failed', max: .002});")
    a.reload()
    enter(p, tab="script")
    press(p, "^Record")
    until(p, lambda: len(a.fake.tasks) == 1 and a.db("return (await keys('audio')).length") > 0)
    assert "Record again" not in (Path(__file__).resolve().parents[1] / "app/providers.js").read_text()


@check
def a_second_tab_leaves_unfinished_work_alone():
    a = App([book("b", "Signal", [{"id": "c", "name": "One", "source": "“Hi,” said Ann.", "rows": [row(1, "said Ann.", instructions="", role=None)]}])])
    p, q = a.p, a.tab()
    a.fake.hold = True
    p.bring_to_front()
    enter(p)
    tap(p, "Prepare with AI")
    until(p, lambda: a.fake.held)
    q.bring_to_front()
    enter(q)
    tap(q, "Prepare with AI")
    message(q, "“Signal” is being worked on in another tab.")
    assert a.db("return !!(await get('kv', 'unfinished c'))"), "The note about the first tab's work is gone"
    got = q.evaluate("async () => { const S = await import('./store.js'), now = (await S.get('kv', 'unfinished c')).owner; await S.delIf('kv', 'unfinished c', x => x.owner === 'someone else'); return [!!now, !!await S.get('kv', 'unfinished c')]; }")
    assert got == [True, True], got
    # Opening the app asks first. Closing it again without an answer asks again next time.
    a.ctx.close()
    b = App([simple()])
    b.db("await put('kv', 'unfinished', {id: 'x', kind: 'direct', book: 'b', chapter: 'c', done: {}})")
    for _ in range(2):
        b.reload()
        b.p.get_by_role("heading", name="Pick up where you left off?").wait_for()
    b.p.locator("dialog").last.get_by_role("button").last.click() if b.p.get_by_role("button", name="Not now").count() == 0 else tap(b.p, "Not now")


def trio(**more):
    b = posed("Mara", "Tom")
    say = lambda i, who, text: row(i, text, role=who)
    b["chapters"] = [chap("c1", "One", [say(1, "Mara", "Siobhan waits."), say(2, "Mara", "Yes.")]), chap("c2", "Two", [say(1, "Mara", "Yes."), say(2, "Mara", "No.")]),
                     chap("c3", "Three", [say(1, "Tom", "Siobhan left."), say(2, "Tom", "Good.")], **more)]
    return b


def record_chapter(p, name):
    press(p, "^" + name)
    p.locator('[data-tab="script"]').click()
    press(p, "^Record the chapter$")


@check
def jobs_run_side_by_side():
    a = App([trio(words=False)])
    p = a.p
    a.fake.stuck = []
    p.locator(".shelf button").first.click()
    record_chapter(p, "One")
    until(p, lambda: len(a.fake.stuck) == 2)
    tap(p, "Keep using the app")
    p.get_by_role("button", name="See progress").wait_for()
    tap(p, "Back")
    record_chapter(p, "Two")
    # Both are under way. The line they share is asked for once.
    until(p, lambda: len(a.fake.stuck) == 3)
    p.wait_for_timeout(300)
    asked = sorted(r.request.post_data_json["input"] for r in a.fake.stuck)
    assert asked == ["No.", "Siobhan waits.", "Yes."], asked
    assert p.locator("#stage").is_hidden()
    p.locator("#job", has_text="2 jobs running").wait_for()
    snap(p, "two-jobs")
    p.locator("#job").click()
    p.get_by_role("heading", name="Running now").wait_for()
    assert p.locator("dialog .pair b").all_text_contents() == ["One", "Two"]
    snap(p, "jobs-list")
    tap(p, "Close")
    # What the jobs work with stays as it is.
    p.locator(".line").first.click()
    message(p, "You can change this once “Two” is finished.")
    # Everything else can be changed, also who plays someone they do not read.
    tap(p, "Back")
    press(p, "^Three")
    p.locator('[data-tab="cast"]').click()
    tap(p, "Edit Mara")
    message(p, "You can change this once “One” is finished.")
    tap(p, "Edit Tom")
    p.get_by_role("heading", name="Edit character").wait_for()
    tap(p, "Close")
    p.locator('[data-tab="script"]').click()
    p.locator(".line").last.click()
    p.get_by_label("How to say it").fill("Brightly.")
    tap(p, "Close")
    until(p, lambda: a.books()[0]["chapters"][2]["rows"][1]["instructions"] == "Brightly.")
    # One can be stopped without the other.
    p.locator("#job").click()
    tap(p, "Stop Two")
    tap(p, "Close")
    held, a.fake.stuck = a.fake.stuck, None
    for r in held:
        a.fake(r)
    until(p, lambda: p.locator("#job").is_hidden())
    until(p, lambda: a.db("return (await keys('audio')).filter(k => !k.startsWith('mix ')).length") == 3, "A recording is missing")
    # What each has to say is heard, one after the other.
    heard = []
    for _ in range(2):
        p.locator("#message", has_text=re.compile("One:|Stopped")).wait_for()
        heard.append(p.locator("#message").text_content())
        tap(p, "Dismiss")
    assert len(set(heard)) == 2 and any("One: Ready to listen." in x for x in heard), heard
    assert sum(t["input"] == "Yes." for t in a.fake.nano_takes) == 1, a.fake.nano_takes
    assert a.books()[0]["spent"]["takes"] == 3, a.books()[0]["spent"]
    assert a.db("return (await keys('kv')).filter(k => k.startsWith('unfinished'))") == []


@check
def ai_leaves_words_alone_that_are_being_read():
    class Words(Fake):
        def __call__(self, route):
            body = route.request.post_data or ""
            if "Siobhan left" in body and "chat/completions" in route.request.url:
                return route.fulfill(headers=HEADERS, json={"choices": [{"message": {"content": '{"word":"Siobhan","say":"shivawn","why":"Name"}'}}]})
            return super().__call__(route)
    # Nothing else is going on, so the word gets its respelling.
    a = App([trio(words=False)], fake=Words)
    p = a.p
    p.locator(".shelf button").first.click()
    press(p, "^Three")
    tap(p, "More")
    press(p, "^Pronunciation")
    press(p, "^Find tricky words")
    tap(p, "Start")
    until(p, lambda: a.books()[0]["pronunciation"].get("Siobhan") == "shivawn", "The word was not respelled")
    a.ctx.close()
    # The same step as part of directing a chapter, while another one is recorded.
    b = trio(words=False)
    for r in b["chapters"][2]["rows"]:
        r["instructions"] = ""
    a = App([b], fake=Words)
    p = a.p
    a.fake.stuck = []
    p.locator(".shelf button").first.click()
    record_chapter(p, "One")
    until(p, lambda: len(a.fake.stuck) == 2)
    tap(p, "Keep using the app")
    tap(p, "Back")
    press(p, "^Three")
    p.locator('[data-tab="script"]').click()
    tap(p, "Direct with AI")
    tap(p, "Start")
    until(p, lambda: a.books()[0]["chapters"][2].get("words"), "The words were not checked")
    tap(p, "Back")
    tap(p, "More")
    press(p, "^Pronunciation")
    message(p, "You can change this once “One” is finished.")
    assert "Siobhan" not in a.books()[0]["pronunciation"], "What is being read would no longer fit its line"
    held, a.fake.stuck = a.fake.stuck, None
    for r in held:
        a.fake(r)
    until(p, lambda: p.locator("#job").is_hidden())
    p.get_by_role("button", name=re.compile("^One.*Ready to listen")).wait_for()


@check
def chapters_of_a_book_are_cast_in_turn_and_picked_up_together():
    text = ["“Ann speaks line number 1, clearly.”", "“Then comes line number 1.”", "They waited."]
    raw = lambda id, name: {"id": id, "name": name, "source": "\n\n".join(text), "rows": [row(i + 1, x, instructions="", role=None) for i, x in enumerate(text)]}
    a = App([book("b", "Signal", [raw("c1", "One"), raw("c2", "Two")])])
    p = a.p
    a.fake.hold = a.fake.chapter = True
    p.locator(".shelf button").first.click()
    press(p, "^One")
    tap(p, "Prepare with AI")
    until(p, lambda: len(a.fake.held) == 1)
    tap(p, "Keep using the app")
    tap(p, "Back")
    press(p, "^Two")
    tap(p, "Prepare with AI")
    p.locator("#job", has_text="2 jobs running").wait_for()
    tap(p, "See progress")
    p.locator("#stage-note", has_text="Waiting until One has its characters").wait_for()
    snap(p, "waiting-its-turn")
    p.wait_for_timeout(300)
    assert len(a.fake.held) == 1, "Both look for the same characters at once"
    # Waiting can be stopped at once.
    tap(p, "Stop")
    until(p, lambda: p.locator("#stage").is_hidden())
    message(p, "Stopped")
    until(p, lambda: a.db("return (await keys('kv')).filter(k => k.startsWith('unfinished'))") == ["unfinished c1"])
    tap(p, "Prepare with AI")
    until(p, lambda: len(a.db("return (await keys('kv')).filter(k => k.startsWith('unfinished'))")) == 2)
    # The phone closes the app. Both are picked up with one tap.
    a.fake.held.clear()
    a.reload()
    p.get_by_role("heading", name="Pick up where you left off?").wait_for()
    p.get_by_text("“One” and “Two” were interrupted.").wait_for()
    snap(p, "pick-up-both")
    a.fake.hold = False
    tap(p, "Continue")
    until(p, lambda: all(c.get("cast") and all(r["instructions"] for r in c["rows"]) for c in a.books()[0]["chapters"]), "Not both were finished")
    until(p, lambda: p.locator("#job").is_hidden())
    names = [r["name"] for r in a.books()[0]["roles"]]
    assert len(names) == len(set(names)), names
    assert a.db("return (await keys('kv')).filter(k => k.startsWith('unfinished'))") == []


@check
def a_service_that_is_full_is_asked_again():
    class Full(Fake):
        refused = 0

        def nano(self, route, path):
            if path == "/audio/speech" and self.refused < 2:
                self.refused += 1
                return route.fulfill(status=429, headers={**HEADERS, "retry-after": "1", "access-control-expose-headers": "retry-after"}, json={"error": {"message": "Too many"}})
            return super().nano(route, path)
    a = App([simple()], fake=Full)
    p = a.p
    enter(p, tab="script")
    press(p, "^Record")
    until(p, lambda: a.db("return (await keys('audio')).length") > 0, "It gave up")
    assert a.fake.refused == 2 and len(a.fake.nano_takes) == 1


@check
def a_full_service_gets_the_time_it_asked_for_and_stop_is_final():
    class Full(Fake):
        sent, wait = 0, lambda self: "3"

        def nano(self, route, path):
            if path == "/audio/speech":
                self.sent += 1
                if self.sent == 1:
                    return route.fulfill(status=429, headers={**HEADERS, "retry-after": self.wait(), "access-control-expose-headers": "retry-after"}, json={"error": {"message": "Too many"}})
            return super().nano(route, path)

    def start(wait):
        a = App([simple()], fake=Full)
        a.fake.wait = wait
        enter(a.p, tab="script")
        press(a.p, "^Record")
        until(a.p, lambda: a.fake.sent == 1)
        a.p.locator("#stage").get_by_text("The service is busy. Trying again.").first.wait_for()
        return a
    # Switching to another app and back does not cut the wait short. It may be given as a date.
    for wait, quiet in ((lambda: "3", 1500), (lambda: formatdate(time.time() + 9, usegmt=True), 5500)):
        a = start(wait)
        a.p.evaluate("document.dispatchEvent(new Event('visibilitychange')); dispatchEvent(new Event('online'))")
        a.p.wait_for_timeout(quiet)
        assert a.fake.sent == 1, "It asked again too early"
        until(a.p, lambda: a.db("return (await keys('audio')).length") > 0, "It gave up")
        a.ctx.close()
    # After Stop nothing more is sent, and the line has no problem.
    a = start(lambda: "3")
    tap(a.p, "Stop")
    message(a.p, "Stopped with 0 recorded")
    a.p.wait_for_timeout(3300)
    assert a.fake.sent == 1, "It bought a line after Stop"
    assert "error" not in a.books()[0]["chapters"][0]["rows"][0]


@check
def a_line_waiting_for_another_chapter_can_be_stopped_or_downloaded():
    b = trio(words=False)
    b["chapters"][0]["rows"] = b["chapters"][0]["rows"][1:]
    b["chapters"][1]["rows"] = b["chapters"][1]["rows"][:1]

    def both():
        a = App([b])
        p = a.p
        a.fake.stuck = []
        p.locator(".shelf button").first.click()
        record_chapter(p, "One")
        until(p, lambda: len(a.fake.stuck) == 1)
        tap(p, "Keep using the app")
        tap(p, "Back")
        record_chapter(p, "Two")
        p.locator("#job", has_text="2 jobs running").wait_for()
        return a, p
    # Two only waits for the line One is recording, so Stop ends it at once.
    a, p = both()
    p.locator("#job").click()
    tap(p, "Stop Two")
    until(p, lambda: p.locator("#job", has_text="2 jobs").is_hidden(), "Stop waits for the other chapter")
    assert len(a.fake.stuck) == 1
    a.ctx.close()
    # One has paid and could not download. Two fetches what was paid for.
    a, p = both()
    tries = []

    def paid(route):
        tries.append(1)
        if len(tries) == 1:
            return route.fulfill(status=500, headers=HEADERS, json={})
        route.fulfill(headers=HEADERS, body=tone(), content_type="audio/wav")
    a.ctx.route("https://files.test/**", paid)
    held, a.fake.stuck = a.fake.stuck, None
    held[0].fulfill(headers=HEADERS, json={"audioUrl": "https://files.test/paid.wav"})
    until(p, lambda: p.locator("#job").is_hidden())
    rows = a.books()[0]["chapters"][1]["rows"]
    assert "error" not in rows[0], rows
    assert a.db("return (await keys('audio')).filter(k => !k.startsWith('mix ')).length") == 1
    assert len(tries) == 2 and not a.fake.nano_takes, "It was bought again"


@check
def another_tab_leaves_a_book_alone_during_an_audition():
    line = "Hello there, this is quite a long line for reading aloud."
    a = App([book("b", "Signal", [chap("c", "One", [row(1, line)])])])
    p = a.p
    q = a.ctx.new_page()
    q.errors = []
    q.set_default_timeout(6000)
    q.goto(a.site)
    enter(q, tab="script")
    p.bring_to_front()
    enter(p, tab="cast")
    a.fake.stuck = []
    p.locator("main").get_by_role("button", name=re.compile("Dean")).last.click()
    p.locator("dialog").last.locator(".pair .item").nth(1).click()
    press(p, "read the line$")
    until(p, lambda: len(a.fake.stuck) == 1)
    q.bring_to_front()
    press(q, "^Record")
    message(q, "“Signal” is being worked on in another tab.")
    held, a.fake.stuck = a.fake.stuck, None
    a.fake(held[0])
    until(p, lambda: a.db("return (await keys('audio')).length") == 1)


@check
def two_tabs_paint_a_moment_once():
    a = App([harbor()])
    p = a.p
    q = a.ctx.new_page()
    q.errors = []
    # This tab does not hear what the other one saves.
    q.add_init_script("delete window.BroadcastChannel")
    q.set_default_timeout(6000)
    q.goto(a.site)
    for t in (p, q):
        t.bring_to_front()
        enter(t, tab="script")
        t.locator(".line").nth(1).click()
    for t in (p, q):
        t.bring_to_front()
        press(t, "^Picture of this moment")
        t.get_by_role("heading", name="Paint a scene").wait_for()
    assert len(a.books()[0]["chapters"][0]["views"]) == 1, "Each tab would paint the moment for itself"
    # Closing one without doing anything leaves nothing behind.
    tap(p, "Close")
    until(p, lambda: "views" not in a.books()[0]["chapters"][0], "An empty scene stays behind")


@check
def chapters_with_one_name_get_a_file_each():
    a = App(init=FOLDER)
    got = a.p.evaluate("""async () => { const K = await import('./keep.js'), make = (id, name, t) => ({id, book: 'My book', name, sig: id, make: async () => new Blob([t])}), tree = """ + TREE + """;
        let list = [make('a', 'Chapter', 'AAA'), make('b', 'Chapter', 'BBBBB'), make('c', 'chapter', 'CCCCCCC')]; const out = [], mine = async () => (await tree()).filter(x => x.startsWith('My book/'));
        K.start({sounds: () => [], books: () => ({text: 'x', count: 2, mark: 'm'}), finished: async () => list}, () => {}); await K.use(await showDirectoryPicker(), null); out.push(await mine());
        list = [list[2], list[1], list[0]]; await K.save(); out.push(await mine()); return out; }""")
    assert len({x.rsplit(" ", 1)[0].lower() for x in got[0]}) == 3 and {x[-1] for x in got[0]} == {"3", "5", "7"} and got[1] == got[0], got


PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


@check
def a_book_with_its_own_cover_has_a_name():
    a = App([book("b", "North Point", [chap("c", "One", [row(1, "Hi.")])], author="M. Quill", picture=PIXEL), book("d", "South", [chap("e", "One", [row(1, "Hi.")])])])
    a.p.locator(".shelf").get_by_role("button", name=re.compile("^North Point, by M. Quill, 1 chapter")).wait_for()
    a.p.locator(".shelf").get_by_text("North Point", exact=True).wait_for()
    snap(a.p, "own-cover")


@check
def a_chapter_needs_words():
    a = App([book("b", "Signal", [chap("c", "One", [{"break": "* * *", "gap_ms": 1100}])])])
    p = a.p
    enter(p)
    p.get_by_text("There is nothing to read aloud here yet.").wait_for()
    snap(p, "nothing-to-read")
    tap(p, "Add the text")
    p.get_by_label("Text", exact=True).fill("* * *")
    tap(p, "Save")
    p.get_by_text("There is nothing to read aloud in this text yet.").wait_for()
    p.get_by_label("Text", exact=True).fill("The rain came.")
    tap(p, "Save")
    until(p, lambda: [r.get("source") for r in a.books()[0]["chapters"][0]["rows"]] == ["The rain came."])
    # New text in place of deleted lines leaves those within reach, and typing it survives the app closing.
    a.db("const b = (await get('books'))[0]; b.chapters[0].rows[0].cut = true; await put('books', 'b', b);")
    a.reload()
    tap(p, "Write new text")
    p.get_by_label("Text", exact=True).fill("The sun came.")
    a.reload()
    tap(p, "Write new text")
    tap(p, "Bring it back")
    tap(p, "Save")
    until(p, lambda: [(r["id"], r["source"], bool(r.get("cut"))) for r in a.books()[0]["chapters"][0]["rows"]] == [("t0001", "The rain came.", True), ("t0002", "The sun came.", False)], "The deleted line is gone")
    tap(p, "Back")
    tap(p, "Back")
    tap(p, "New book")
    p.locator("textarea.words").fill("* * *")
    tap(p, "Continue")
    message(p, "There is nothing to read aloud in this text yet.")
    assert len(a.books()) == 1


@check
def the_pause_before_a_scene_can_be_set():
    a = App([book("b", "Signal", [chap("c", "One", [row(1, "One."), {"break": "* * *", "gap_ms": 1100}, row(2, "Two."), row(3, "Three.", gap_ms=9000)])])])
    p = a.p
    a.record()
    enter(p, tab="listen")
    gaps = lambda: a.db("const m = await get('audio', 'mix c'); return m ? m.cues.slice(1).map((c, i) => Math.round((c.start - m.cues[i].end) * 1000)) : []")
    until(p, lambda: gaps()[:1] == [1100], "The chapter was not joined")
    p.locator('[data-tab="script"]').click()
    p.locator(".line").first.click()
    p.get_by_text("Pause and volume").click()
    p.get_by_label("Pause before the next scene").fill("2500")
    snap(p, "scene-pause")
    tap(p, "Close")
    until(p, lambda: a.books()[0]["chapters"][0]["rows"][1]["gap_ms"] == 2500)
    assert a.books()[0]["chapters"][0]["rows"][0]["gap_ms"] == 320
    p.locator('[data-tab="listen"]').click()
    until(p, lambda: gaps()[:1] == [2500], "The new pause is not heard")
    # Opening a line with a longer pause than the slider usually reaches does not shorten it.
    p.locator('[data-tab="script"]').click()
    p.locator(".line").last.click()
    p.get_by_label("How to say it").fill("Dry.")
    tap(p, "Close")
    until(p, lambda: a.books()[0]["chapters"][0]["rows"][3]["instructions"] == "Dry.")
    assert a.books()[0]["chapters"][0]["rows"][3]["gap_ms"] == 9000


@check
def typing_survives_closing_the_app():
    a = App([book("b", "Signal", [{"id": "c", "name": "One", "source": "Hi.", "rows": [row(1, "Hi.", role=None, instructions="")]}, chap("d", "Two", [row(1, "Hello there.")])])])
    p = a.p
    enter(p)
    note = p.get_by_label("Guidance for the AI (optional)")
    note.click()
    p.keyboard.type("Mara is Scottish")
    p.wait_for_timeout(50)
    a.reload()
    assert "Mara is Scottish" in a.books()[0]["chapters"][0]["guide"].values()
    tap(p, "Back")
    press(p, "^Two")
    p.locator('[data-tab="script"]').click()
    p.locator(".line").first.click()
    p.get_by_label("How to say it").fill("Very quietly.")
    a.reload()
    message(p, "Line 1 has changes that were not saved.")
    tap(p, "See")
    p.get_by_text("You changed this before, but it was not saved.").wait_for()
    snap(p, "bring-it-back")
    tap(p, "Bring it back")
    tap(p, "Close")
    until(p, lambda: a.books()[0]["chapters"][1]["rows"][0]["instructions"] == "Very quietly.")
    # A save that fails is tried again, and nothing is forgotten until it worked.
    p.locator(".line").first.click()
    p.get_by_label("How to say it").fill("Loudly.")
    p.evaluate("""() => { const o = IDBObjectStore.prototype.put; window.fix = () => { IDBObjectStore.prototype.put = o; };
        IDBObjectStore.prototype.put = function (v, k) { if (this.name === 'books') throw new DOMException('full', 'QuotaExceededError'); return o.call(this, v, k); }; }""")
    tap(p, "Record this line")
    p.wait_for_timeout(300)
    assert not a.fake.nano_takes and a.books()[0]["chapters"][1]["rows"][0]["instructions"] == "Very quietly."
    p.evaluate("fix()")
    tap(p, "Close")
    until(p, lambda: a.books()[0]["chapters"][1]["rows"][0]["instructions"] == "Loudly.")
    a.reload()
    p.wait_for_timeout(300)
    assert not p.locator("#message", has_text="not saved").is_visible()


@check
def headings_and_buttons_do_not_overlap():
    for size in ((320, 640), (360, 740)):
        a = App([simple()], size=size, big=True)
        got = a.p.evaluate("""() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('main h1')); const a = r.getBoundingClientRect(), b = document.querySelector('.between .chip').getBoundingClientRect();
            return {apart: a.right <= b.left || a.bottom <= b.top, inside: b.right <= innerWidth}; }""")
        snap(a.p, f"library-{size[0]}-large")
        assert got == {"apart": True, "inside": True}, (size, got)


@check
def the_chat_app_route_has_the_same_tag_choices():
    a = App([book("b", "Signal", [chap("c", "One", [row(1, "Hello there."), row(2, "Who is it?")])])])
    p = a.p
    a.record()
    enter(p, tab="script")
    tap(p, "More")
    press(p, "chat app")
    press(p, "^Second pass on the tags")
    for name in ("Include recorded lines", "Always do a second pass"):
        p.locator("dialog").last.get_by_text(re.compile("recorded" if "recorded" in name else "Always|always")).first.wait_for()
    snap(p, "chat-tags")
    # With the automatic second pass on, the chat app gets that step too, right after the directions.
    b = App([book("b", "Signal", [chap("c", "One", [row(1, "Hello there.", instructions="", who=True)])])], retag=True, init="Object.defineProperty(navigator, 'clipboard', {value: {writeText: async () => {}}});")
    p = b.p
    enter(p, tab="script")
    tap(p, "More")
    press(p, "chat app")
    press(p, "^Direct the script")
    for step, reply in (("direct the performance", '{"id":"t1","instructions":"Warm.","gap_ms":200,"tags":[]}'), ("add tags", '{"id":"t1","tags":[{"tag":"sighs","before":"there"}]}')):
        p.locator("dialog .soft", has_text=step).wait_for()
        p.get_by_placeholder("Paste the whole reply here").fill(reply)
        press(p, "^Use reply")
    message(p, "Script ready.")
    assert b.books()[0]["chapters"][0]["rows"][0]["text"] == "Hello [sighs]there."


@check
def the_next_chapter_is_the_one_that_follows_now():
    a = App([book("b", "Signal", [chap(f"c{i}", f"Ch{i}", [row(1, f"Line {i}.")]) for i in (1, 2, 3)])], init="const pl = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.last = this; return pl.call(this); };")
    p = a.p
    a.record(9)
    enter(p, "Ch1", "listen")
    # Only this chapter was joined. The others are recorded, so the story goes on without a tap.
    p.locator("main").get_by_role("button", name="Play", exact=True).first.click()
    until(p, lambda: p.evaluate("window.last?.currentTime > .3"))
    until(p, lambda: a.db("return !!(await get('audio', 'mix c2'))"), "The next chapter was not made ready")
    tap(p, "Back")
    tap(p, "More")
    press(p, "^Arrange")
    p.get_by_label("Move Ch2").press("ArrowDown")
    tap(p, "Done")
    until(p, lambda: [c["name"] for c in a.books()[0]["chapters"]] == ["Ch1", "Ch3", "Ch2"])
    p.evaluate("last.currentTime = last.duration - 1.5")
    until(p, lambda: "Ch3" in p.locator("#mini").inner_text(), "The wrong chapter follows")


@check
def no_service_is_filled_in():
    a = App([simple()], voice={**NONE, "voices": []})
    p = a.p
    tap(p, "Settings")
    press(p, "^Voices")
    p.locator("dialog").last.get_by_role("button", name=re.compile("^OpenRouter")).wait_for()
    assert p.locator('dialog [aria-label="Service"] [aria-pressed="true"]').count() == 0
    snap(p, "choose-service")


@check
def long_books_keep_every_chapter():
    a = App()
    with tempfile.TemporaryDirectory() as tmp:
        for n in (254, 255, 256, 300):
            data = a.p.evaluate("""async n => { const X = await import('./export.js'), mp3 = new Blob([new Uint8Array(2880)]);
                return [...new Uint8Array(await X.bookFile(Array.from({length: n}, (_, i) => ({name: 'C' + (i + 1), mp3})), {title: 'T', album: 'T'}).arrayBuffer())]; }""", n)
            f = Path(tmp) / f"{n}.mp3"
            f.write_bytes(bytes(data))
            found = json.loads(subprocess.run(["ffprobe", "-v", "quiet", "-show_chapters", "-of", "json", f], capture_output=True, check=True).stdout)["chapters"]
            assert len(found) == n and found[-1]["tags"]["title"] == f"C{n}", (n, len(found))
            # Every chapter stands in exactly one table, and no table is larger than a reader can take.
            tables = bytes(data).split(b"CTOC")[1:]
            assert all(t[6:].split(b"\0", 1)[1][1] <= 255 for t in tables) and (len(tables) > 1) == (n > 255), n
            assert all(sum(t.split(b"CHAP")[0].count(f"\0ch{i}\0".encode()) for t in tables) <= 1 for i in range(0, n, 50))


@check
def saved_voices_stay_and_are_suggested():
    eleven = {**NANO, "model": "elevenlabs/eleven-v4", "voices": ["Brian", "Sarah", "Will", "Lily"], "any": True, "listed": 3, "seen": 4e12}
    a = App([simple(voice="Brian")], voice=eleven, big=bool(os.getenv("BIG")))
    p = a.p
    mine = lambda: a.db("return (await get('kv', 'settings')).mine")  # noqa: E731
    enter(p, tab="cast")
    p.locator(".role .voice").first.click()
    tap(p, "Add a voice by its ID")
    snap(p, "voice-add")
    tap(p, "Save voice")
    p.get_by_text("Paste the voice ID first.").wait_for()
    p.get_by_label("Voice ID").fill(" Brian ")
    p.get_by_label("Name", exact=True).fill("Old Tom")
    tap(p, "Save voice")
    p.get_by_text("already in the list, as Brian").wait_for()
    p.get_by_label("Voice ID").fill("AbC123xYz789")
    assert p.get_by_text("already in the list").count() == 0
    tap(p, "Male")
    p.get_by_label("How it sounds").fill("Older Irishman,\ndeep and gravelly")
    snap(p, "voice-filled")
    tap(p, "Save voice")
    p.get_by_text("Old Tom is saved").wait_for()
    snap(p, "voice-saved")
    # Saving alone changes no one's voice. AI gets the name and the description, and the star.
    assert a.books()[0]["roles"][0]["voice_id"] == "Brian"
    tap(p, "Star Old Tom")
    tap(p, "Suggest voices")
    p.get_by_text("Suits Narrator, reason 1").wait_for()
    assert "AbC123xYz789 | Old Tom | Male | Older Irishman, deep and gravelly | FAVORITE" in a.fake.voices_prompt, a.fake.voices_prompt
    # A suggestion of it is taken like any other.
    a.fake.voices_prompt = ""
    got = p.evaluate("""async () => { const C = await import('./core.js'), r = {name: 'Ann', notes: ''}; C.applyVoices({roles: [r]}, [], C.readCast('{"name":"Ann","voices":[{"id":"abc123xyz789","why":"Salty"}]}'), ['Ann'], new Set(['AbC123xYz789'])); return r.voice_id; }""")
    assert got == "AbC123xYz789"
    p.get_by_role("button", name=re.compile("^O? ?Old Tom")).last.click()
    tap(p, "Use Old Tom")
    p.get_by_role("button", name="Old Tom", exact=True).wait_for()
    a.reload()
    p.get_by_role("button", name="Old Tom", exact=True).click()
    tap(p, "Edit Old Tom")
    p.get_by_label("Name", exact=True).fill("Captain Tom")
    snap(p, "voice-edit")
    tap(p, "Save voice")
    p.get_by_role("button", name="Edit Captain Tom").wait_for()
    tap(p, "Close")
    p.get_by_role("button", name="Captain Tom", exact=True).wait_for()
    assert a.books()[0]["roles"][0]["voice_id"] == "AbC123xYz789" and len(mine()) == 1
    # It speaks in the other models that take any ID, and nowhere else.
    fits = p.evaluate("""async x => { const P = await import('./providers.js'), v = (model, any, type = 'nano', base = 'https://nano-gpt.com/api/v1') => P.voiceFits(x, {type, base, model, any});
        return [v('elevenlabs/eleven-v4', undefined), v('elevenlabs/eleven-v4-turbo', true), v('Elevenlabs-V3', false), v('elevenlabs/v4/text-to-speech', undefined, 'spicy', 'https://api.spicyapi.ai/api/v1')]; }""", mine()[0])
    assert fits == [True, True, False, False], fits
    p.get_by_role("button", name="Captain Tom", exact=True).click()
    tap(p, "Edit Captain Tom")
    tap(p, "Remove voice")
    tap(p, "Remove")
    p.get_by_text("Captain Tom is no longer in the list.").wait_for()
    assert mine() == [] and not a.db("return (await get('kv', 'settings')).stars").count("AbC123xYz789")
    assert a.books()[0]["roles"][0]["voice_id"] == "AbC123xYz789"


@check
def saved_voices_come_back_from_a_backup():
    # This phone uses another of the models the voice speaks in, so the character keeps it.
    v4 = {**NANO, "model": "elevenlabs/eleven-v4", "voices": ["Brian"], "any": True, "listed": 3}
    a = App([book("x", "Other", [chap("y", "One", [row(1, "Hi there.")])])], voice={**v4, "model": "elevenlabs/eleven-v4-turbo"})
    p = a.p
    one = {"key": "k1", "voice": "AbC", "home": NANO["base"] + " elevenlabs", "made": "", "name": "Tom", "sex": "Male", "note": "Gruff"}
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "b.zip"
        with zipfile.ZipFile(f, "w") as z:
            z.writestr("Audiobook Studio backup/books.json", json.dumps({"app": "audiobook-studio", "voice": v4, "books": [simple(voice="AbC")], "mine": [one, {"key": 4}, None]}))
        tap(p, "Settings")
        press(p, "^Restore a backup")
        with p.expect_file_chooser() as picked:
            press(p, "^From a backup file")
        picked.value.set_files(str(f))
        message(p, "Backup restored")
    assert a.db("return (await get('kv', 'settings')).mine") == [one]
    assert next(b for b in a.books() if b["id"] == "b")["roles"][0]["voice_id"] == "AbC"


class Library(Fake):
    """ElevenLabs, as far as its Voice Library goes."""
    def __init__(self):
        super().__init__()
        self.searches, self.clips, self.broken, self.held = [], 0, False, None

    def __call__(self, route):
        req, url = route.request, urllib.parse.urlsplit(route.request.url)
        if req.method == "OPTIONS" or url.netloc not in ("api.elevenlabs.io", "clips.example"):
            return super().__call__(route)
        if url.netloc == "clips.example":
            assert "xi-api-key" not in req.headers and "authorization" not in req.headers
            self.clips += 1
            if self.held is not None:
                return self.held.append(route)
            return route.fulfill(headers=HEADERS, body=tone(), content_type="audio/wav")
        assert url.path == "/v1/shared-voices", url.path
        if req.headers.get("xi-api-key") != "el-key":
            return route.fulfill(status=401, headers=HEADERS, json={"detail": {"message": "Invalid API key"}})
        if self.broken:
            return route.fulfill(status=500, headers=HEADERS, json={"detail": {"message": "Out for lunch."}})
        q = dict(urllib.parse.parse_qsl(url.query))
        self.searches.append(q)
        voice = lambda i, name, sex: {"voice_id": f"Lib{i}", "name": name, "gender": sex, "age": "old", "accent": "irish", "use_case": "narrative_story", "descriptive": "husky",  # noqa: E731
                                      "description": "A weathered  storyteller. " + "Slow and grave. " * 20, "preview_url": f"https://clips.example/{i}.mp3"}
        found = [] if q.get("search") == "nobody" else [voice(3, "Third", "male")] if q["page"] == "1" else [voice(1, "Harcourt - Distinguished Sailor", "male"), voice(2, "Maeve", "female")]
        route.fulfill(headers=HEADERS, json={"voices": found, "has_more": q["page"] == "0" and bool(found), "total_count": 1234 if found else 0})


@check
def voices_are_found_in_the_library():
    a = App([simple(voice="Brian")], voice={**NANO, "model": "elevenlabs/eleven-v4", "voices": ["Brian", "Sarah", "Will", "Lily"], "any": True, "listed": 3}, fake=Library, big=bool(os.getenv("BIG")))
    p, asked = a.p, a.fake.searches
    enter(p, tab="cast")
    p.locator(".role .voice").first.click()
    snap(p, "library-door")
    # Without a key nothing opens, and with one it goes to ElevenLabs alone.
    tap(p, "Search ElevenLabs voices")
    tap(p, "Close")
    p.get_by_text("An ElevenLabs key is needed").wait_for()
    tap(p, "Search ElevenLabs voices")
    p.get_by_label("Your ElevenLabs key").fill("el-key")
    tap(p, "Save")
    p.get_by_text("1,234 voices").wait_for()
    row = lambda name: p.locator("dialog").last.locator(".item", has_text=name)  # noqa: E731
    assert "Male · Irish · Older" in row("Harcourt").text_content() and "Distinguished Sailor. Husky. A weathered storyteller." in row("Harcourt").text_content()
    snap(p, "library")
    tap(p, "Show more")
    row("Third").wait_for()
    assert asked[-1]["page"] == "1" and p.locator("dialog").last.locator(".item").count() == 3
    tap(p, "Male")
    until(p, lambda: asked[-1].get("gender") == "male" and asked[-1]["page"] == "0")
    press(p, "^Filters")
    tap(p, "Older")
    tap(p, "Irish")
    snap(p, "library-filters")
    tap(p, "Show voices")
    until(p, lambda: (asked[-1].get("age"), asked[-1].get("accent")) == ("old", "irish"))
    p.get_by_label("Search the Voice Library").fill("nobody")
    p.get_by_text("No voice matches").wait_for()
    # Trouble says so, and the search can be repeated.
    a.fake.broken = True
    p.get_by_label("Search the Voice Library").fill("sailor")
    p.get_by_text("Out for lunch").wait_for()
    a.fake.broken = False
    tap(p, "Try again")
    # Tapping again while a preview loads fetches it once, and its failure says nothing about the voice tapped since.
    a.fake.held = []
    row("Maeve").click()
    row("Maeve").click()
    until(p, lambda: a.fake.held)
    p.wait_for_timeout(200)
    assert a.fake.clips == 1, a.fake.clips
    late, a.fake.held = a.fake.held, None
    row("Harcourt").click()
    p.locator("dialog .playing").wait_for()
    late[0].abort()
    p.wait_for_timeout(300)
    assert p.get_by_text("The preview could not be loaded").count() == 0
    assert a.fake.clips == 2 and not a.fake.nano_takes
    snap(p, "library-picked")
    tap(p, "Save Harcourt")
    p.get_by_text("Harcourt is saved, and AI can suggest it").wait_for()
    snap(p, "library-saved")
    mine = a.db("return (await get('kv', 'settings')).mine")
    assert len(mine) == 1 and mine[0]["voice"] == "Lib1" and len(mine[0]["note"]) <= 200 and a.books()[0]["roles"][0]["voice_id"] == "Brian"
    tap(p, "Suggest voices")
    p.get_by_text("Suits Narrator, reason 1").wait_for()
    assert "Lib1 | Harcourt | Male | Older | Irish | Distinguished Sailor. Husky." in a.fake.voices_prompt, a.fake.voices_prompt
    # The filters are still there next time, and a saved voice is not saved twice.
    tap(p, "Search ElevenLabs voices")
    row("In your list").click()
    assert asked[-1]["accent"] == "irish"
    tap(p, "Use Harcourt from your list")
    tap(p, "Use Harcourt")
    until(p, lambda: a.books()[0]["roles"][0]["voice_id"] == "Lib1")
    assert len(a.db("return (await get('kv', 'settings')).mine")) == 1


@check
def the_library_is_offered_only_where_its_voices_speak():
    a = App([simple()], voice=NANO)
    enter(a.p, tab="cast")
    a.p.locator(".role .voice").first.click()
    a.p.get_by_role("button", name="Add a voice by its ID").wait_for()
    assert a.p.get_by_role("button", name="Search ElevenLabs voices").count() == 0


BRUSH = {"type": "nano", "base": "https://nano-gpt.com/api/v1", "model": "x/brush", "name": "Brush"}
PAINT = {"type": "spicy", "base": "https://api.spicyapi.ai/api/v1", "model": "x/paint/text-to-image", "name": "Paint"}


def studio(a, picture):
    """Opens the cover maker of the only book."""
    a.db(f"const s = await get('kv', 'settings'); s.picture = {json.dumps(picture)}; await put('kv', 'settings', s);")
    a.db("for (const b of await get('books')) { b.style ??= {key: 'free'}; await put('books', b.id, b); }")
    a.reload()
    if a.p.locator(".shelf button").count():
        a.p.locator(".shelf button").first.click()
    tap(a.p, "More")
    press(a.p, "^Change the cover")
    press(a.p, "^Make (one|another) with AI")


@check
def covers_are_described_painted_and_kept():
    a = App([simple()])
    p = a.p
    studio(a, BRUSH)
    p.get_by_label("Guidance for the AI (optional)").fill("An oil painting, no people")
    snap(p, "cover-start")
    # Like AI writing, a cover starts without a price or a question.
    assert "$" not in p.locator("dialog[open]").last.inner_text()
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    assert "Hello there." in a.fake.covers[0] and "An oil painting, no people" in a.fake.covers[0]
    assert a.fake.painted[0] == {"model": "x/brush", "prompt": "A lone lighthouse at dusk, idea 1. No text.", "n": 1, "size": "1024x1024", "response_format": "b64_json"}
    snap(p, "cover-made")
    # Another roll paints the same description again, and both pictures stay.
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    assert len(a.fake.covers) == 1 and a.fake.painted[1] == a.fake.painted[0]
    # New guidance or a new idea gets a new description.
    p.get_by_label("Guidance for the AI (optional)").fill("A woodcut")
    tap(p, "Re-roll")
    p.locator(".strip button").nth(2).wait_for()
    assert "A woodcut" in a.fake.covers[1] and "idea 1" in a.fake.covers[1] and "idea 2" in a.fake.painted[2]["prompt"]
    tap(p, "New idea")
    p.locator(".strip button").nth(3).wait_for()
    assert "idea 3" in a.fake.painted[3]["prompt"]
    # Your own words are painted as they are.
    p.get_by_label("Description", exact=True).fill("A red door.")
    p.get_by_label("Guidance for the AI (optional)").fill("Something else")
    tap(p, "Re-roll")
    p.locator(".strip button").nth(4).wait_for()
    assert a.fake.painted[4]["prompt"] == "A red door." and len(a.fake.covers) == 3
    p.get_by_role("button", name="Made cover 2").click()
    snap(p, "cover-many")
    tap(p, "Use this cover")
    until(p, lambda: a.books()[0].get("picture"))
    b = a.books()[0]
    assert len(b["covers"]) == 5 and b["made"] == b["covers"][1]["file"] and b["titled"] and b["picture"].startswith("data:image/jpeg")
    assert abs(b["spent"]["picture"] - .15) < 1e-9 and b["spent"]["pictures"] == 5
    p.locator(".book .cover.titled .cover-title", has_text="Signal").wait_for()
    snap(p, "cover-in-use")
    tap(p, "More")
    press(p, "^What it cost")
    p.get_by_text("5 pictures").wait_for()
    tap(p, "Close")
    # Clearing storage leaves the one in use. Deleting the book takes it along.
    tap(p, "Back")
    tap(p, "Settings")
    press(p, "^Storage")
    press(p, "^Clear unused pictures")
    tap(p, "Delete")
    until(p, lambda: len(a.books()[0]["covers"]) == 1)
    keys = lambda: p.evaluate("async () => { const S = await import('./store.js'); return (await S.keysOf('audio')).filter(k => k.startsWith('cover ')); }")
    assert keys() == [b["made"]]
    p.locator(".shelf button").first.click()
    tap(p, "More")
    press(p, "^Delete book")
    tap(p, "Delete book")
    until(p, lambda: not keys())


def posed(*names):
    """A book whose characters have pictures in use."""
    b = cast_of(*names)
    for r in b["roles"][1:]:
        r["look"] = {"id": "look " + r["name"], "file": "person " + r["name"], "made": [{"file": "person " + r["name"], "text": f"{r['name']} in a yellow raincoat."}]}
    return b


def portraits(a):
    a.db(f"""const src = Uint8Array.from(atob('{base64.b64encode(painting(3)).decode()}'), c => c.charCodeAt(0)), {{facePicture}} = await import('./ui.js');
        for (const b of await get('books')) {{ for (const r of b.roles) if (r.look?.file) {{ await put('audio', r.look.file, new Blob([src], {{type: 'image/png'}})); r.look.picture = await facePicture(new Blob([src]), 'chest'); }} await put('books', b.id, b); }}""")


CRAYON = {"type": "nano", "base": "https://nano-gpt.com/api/v1", "model": "x/crayon", "name": "Crayon"}
NOTE2 = " The numbered images are references for the characters: keep the same face, hair and build, and paint a new picture without their background, pose or framing."
NOTE1 = " Image 1 is a reference for the character: keep the same face, hair and build, and paint a new picture without its background, pose or framing."


@check
def covers_show_characters_from_their_pictures():
    a = App([posed("Mara", "Tom", "Ann")])
    p = a.p
    portraits(a)
    studio(a, BRUSH)
    chip = lambda name: p.locator("dialog[open]").last.get_by_role("button", name=re.compile(f"^{name}"))
    p.get_by_text("Tap who should be in it").wait_for()
    assert p.locator(".party [aria-pressed=true]").count() == 0
    # They are numbered in the order they are tapped.
    chip("Tom").click()
    chip("Mara").click()
    p.get_by_role("button", name="Mara, Image 2").wait_for()
    snap(p, "refs-start")
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    snap(p, "refs-made")
    ask = a.fake.covers[0]
    assert '- Image 1: Tom, "Tom in a yellow raincoat."' in ask and "- Image 2: Mara" in ask and "its role" in ask
    sent = a.fake.painted[0]
    assert sent["model"] == "x/brush/edit" and sent["prompt"] == "The figure from Image 1 waits. The figure from Image 2 waits. A lone lighthouse at dusk, idea 1. No text." + NOTE2
    assert len(sent["imageDataUrls"]) == 2 and all(x.startswith("data:image/jpeg;base64,") for x in sent["imageDataUrls"]) and "imageDataUrl" not in sent
    assert abs(a.books()[0]["spent"]["picture"] - .05) < 1e-9
    # Your own words that leave one out are sent as they are, and the app says who the picture is.
    p.get_by_label("Description", exact=True).fill("The man from Image 1 on a cliff.")
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    assert len(a.fake.covers) == 1 and a.fake.painted[1]["prompt"] == "The man from Image 1 on a cliff. The character from Image 2 is in the picture too." + NOTE2
    # Someone leaving gets everyone a new part, and what you wrote is kept in mind.
    chip("Tom").click()
    p.get_by_role("button", name="Mara, Image 1").wait_for()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(2).wait_for()
    assert "The man from Image 1 on a cliff." in a.fake.covers[1] and "- Image 1: Mara" in a.fake.covers[1] and "- Image 2" not in a.fake.covers[1]
    assert a.fake.painted[2]["imageDataUrl"].startswith("data:image/jpeg") and a.fake.painted[2]["prompt"].endswith(NOTE1)
    # More than the model takes is said before anything is bought.
    chip("Tom").click()
    chip("Ann").click()
    p.get_by_text("takes up to 2 characters. Leave out 1").wait_for()
    snap(p, "refs-many")
    tap(p, "Re-roll")
    p.locator(".foot [role=status]", has_text="takes up to 2 characters").wait_for()
    assert len(a.fake.painted) == 3 and len(a.fake.covers) == 2
    # The choice is there again after the app was closed. Nobody at all is a picture from words alone.
    chip("Ann").click()
    studio(a, CRAYON)
    p.get_by_text("Crayon paints from words only").wait_for()
    snap(p, "refs-words")
    chip("Tom").click()
    chip("Mara").click()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(3).wait_for()
    assert "There are no reference images any more" in a.fake.covers[2]
    assert set(a.fake.painted[3]) == {"model", "prompt", "n", "size", "response_format"} and a.fake.painted[3]["model"] == "x/crayon"


@check
def every_picture_of_a_book_shares_its_style():
    a = App([posed("Mara", "Tom")])
    p = a.p
    portraits(a)
    a.db(f"const s = await get('kv', 'settings'); s.picture = {json.dumps(BRUSH)}; await put('kv', 'settings', s);")
    a.reload()
    enter(p)
    p.evaluate("history.back()")
    tap(p, "More")
    press(p, "^Change the cover")
    press(p, "^Make (one|another) with AI")
    # Nothing is painted before a style is chosen, and none is chosen for you.
    tap(p, "Make a cover")
    tiles = p.locator(".styles button")
    tiles.first.wait_for()
    snap(p, "style-start")
    assert tiles.count() >= 10 and p.locator("dialog[open] [aria-pressed=true]", has=p.locator("b")).count() == 0 and not a.fake.covers
    tap(p, "Use this style")
    p.get_by_text("Choose a style, or describe your own.").wait_for()
    p.get_by_role("button", name="Pixar-inspired 3D").click()
    p.get_by_label("In your own words").fill("Teal and amber")
    snap(p, "style-chosen")
    # Once it is chosen, the cover goes on by itself.
    tap(p, "Use this style")
    p.get_by_role("button", name="Use this cover").wait_for()
    assert a.books()[0]["style"] == {"key": "pixar", "text": "Teal and amber"}
    sent, asked = a.fake.painted[0]["prompt"], a.fake.covers[0]
    assert sent.startswith("Pixar-inspired 3D. A lone lighthouse at dusk, idea 1.") and "Rendering style: Pixar-inspired 3D animated film render." in sent and "Teal and amber. Full-bleed picture cropped to the artwork itself, which runs off all four edges." in sent
    assert "settled for every picture" in asked and "Teal and amber." in asked and "Name the art style" not in asked
    snap(p, "style-cover")
    # Another style gives AI's description new words for the same picture. Yours are only rendered differently.
    press(p, "^Pixar-inspired 3D")
    p.get_by_role("button", name="Black-and-white film noir").click()
    p.get_by_label("In your own words").fill("")
    tap(p, "Use this style")
    p.get_by_role("button", name=re.compile("^Black-and-white film noir")).wait_for()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    assert "The user's description" in a.fake.covers[1] and "idea 1" in a.fake.covers[1] and "idea 2" in a.fake.painted[1]["prompt"] and "Pixar" not in a.fake.painted[1]["prompt"]
    p.get_by_label("Description", exact=True).fill("A red door.")
    press(p, "^Black-and-white film noir")
    p.get_by_role("button", name="Black-and-white film noir").last.click()
    p.get_by_label("In your own words").fill("Cut-paper collage")
    tap(p, "Use this style")
    p.get_by_role("button", name=re.compile("^Your own style")).wait_for()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(2).wait_for()
    assert len(a.fake.covers) == 2 and a.fake.painted[2]["prompt"] == "A red door. Rendering style: Cut-paper collage. Full-bleed picture cropped to the artwork itself, which runs off all four edges."
    # Characters that go along are rendered in it too, and so is a character's own picture.
    p.locator("dialog[open]").last.get_by_role("button", name=re.compile("^Tom")).click()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(3).wait_for()
    assert a.fake.painted[3]["prompt"].endswith("Rendering style: Cut-paper collage. Full-bleed picture cropped to the artwork itself, which runs off all four edges. Render the characters in this style too, whatever style their reference images have.")
    tap(p, "Close")
    a.reload()
    assert a.books()[0]["style"] == {"text": "Cut-paper collage"}
    tap(p, "More")
    press(p, "^Rendering style")
    assert p.get_by_label("In your own words").input_value() == "Cut-paper collage"
    tap(p, "Let AI choose for each picture")
    tap(p, "Use this style")
    p.get_by_text("will use this style").wait_for()
    assert a.books()[0]["style"]["key"] == "free"


@check
def a_style_reaches_everything_ai_wrote():
    a = App([simple()])
    p = a.p
    a.db(f"const s = await get('kv', 'settings'); s.picture = {json.dumps(BRUSH)}; await put('kv', 'settings', s); for (const b of await get('books')) {{ b.style = {{key: 'comic'}}; await put('books', b.id, b); }}")
    a.reload()
    p.locator(".shelf button").first.click()
    tap(p, "More")
    press(p, "^Change the cover")
    press(p, "^Make one with AI")
    box = p.get_by_label("Description", exact=True)

    def restyle(old, new):
        press(p, f"^{old}")
        p.locator(".styles").get_by_role("button", name=new).click()
        tap(p, "Use this style")
        p.locator(".styles").wait_for(state="detached")

    # What the wand wrote follows a new style, like everything else AI wrote.
    box.fill("A boat.")
    p.get_by_role("button", name="Improve this description").click()
    p.get_by_text("Improved.").wait_for()
    assert "idea 1" in box.input_value()
    restyle("Graphic novel", "Vintage engraving")
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    assert len(a.fake.covers) == 2 and "Vintage book engraving" in a.fake.covers[1] and "idea 1" in a.fake.covers[1] and "idea 2" in a.fake.painted[0]["prompt"]
    # A style that could not be saved is not used.
    p.evaluate("async () => { const put = IDBObjectStore.prototype.put; window.mend = () => { IDBObjectStore.prototype.put = put; }; IDBObjectStore.prototype.put = function () { throw new DOMException('Full', 'QuotaExceededError'); }; }")
    press(p, "^Vintage engraving")
    p.locator(".styles").get_by_role("button", name="Graphic novel").click()
    tap(p, "Use this style")
    p.locator("dialog[open]", has=p.locator(".styles")).locator(".foot [role=status]", has_text=re.compile(".")).wait_for()
    p.evaluate("mend()")
    tap(p, "Close")
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    assert len(a.fake.covers) == 2 and a.fake.painted[1]["prompt"].startswith("Vintage engraving.") and a.books()[0]["style"] == {"key": "engraving"}
    # A description from before fits a model that takes less, and still says what to leave out.
    a.fake.room = len(a.fake.painted[1]["prompt"]) - 6
    studio(a, BRUSH)
    tap(p, "Re-roll")
    p.locator(".strip button").nth(2).wait_for()
    sent = a.fake.painted[2]["prompt"]
    assert len(a.fake.covers) == 2 and len(sent) <= a.fake.room and "No text." in sent and "idea 2" not in sent and sent.count("lighthouse") == 1
    # A style changed while AI writes counts from the next picture on, so words and style always belong together.
    a.fake.room, a.fake.hold = 0, True
    studio(a, BRUSH)
    tap(p, "New idea")
    until(p, lambda: a.fake.held)
    tap(p, "Close")
    tap(p, "More")
    press(p, "^Rendering style")
    p.locator(".styles").get_by_role("button", name="Graphic novel").click()
    tap(p, "Use this style")
    p.get_by_text("will use this style").wait_for()
    a.fake.hold = False
    a.fake(a.fake.held.pop())
    until(p, lambda: len(a.fake.painted) == 4)
    assert "Vintage book engraving" in a.fake.covers[2] and a.fake.painted[3]["prompt"].startswith("Vintage engraving.")


@check
def what_ai_writes_fits_beside_the_style():
    """The live models write more than they are asked for, and a service refuses what is one character too long."""
    a = App([simple()])
    p = a.p
    got = p.evaluate("""async () => {
        const C = await import('./core.js'), book = key => ({title: 'x', roles: [], chapters: [], style: {key}}), text = 'One is 3.5 m tall. Two “runs!” Three waits. No text or borders.';
        const to = n => C.fitted(text, t => t.length <= n);
        return {cut: to(54), same: to(500), tight: to(30), never: to(5), most: Math.max(...Object.keys(C.STYLES).map(k => C.rendered(book(k), '', 2).length)),
            plain: C.rendered(book('free'), 'A door.'), none: C.rendered({}, 'A door.'), asks: [C.coverPrompt(book('free')), C.coverPrompt(book('noir'))].map(x => x.includes('Name the art style'))};
    }""")
    assert got["cut"] == "One is 3.5 m tall. Two “runs!” No text or borders." and got["same"].endswith("Three waits. No text or borders.")
    # What to leave out stays, however little room there is.
    assert got["tight"] == "One is. No text or borders." and got["never"] == ""
    # The smallest models take 800 characters, and the description needs room too.
    assert got["most"] < 560 and got["plain"] == got["none"] == "A door." and got["asks"] == [True, False]
    # Every style has its picture.
    assert p.evaluate("async () => { const C = await import('./core.js'); return (await Promise.all(Object.keys(C.STYLES).map(k => fetch(`styles/${k}.jpg`)))).every(r => r.ok); }")


@check
def a_character_gets_a_picture_on_the_way_to_the_cover():
    a = App([cast_of("Mara")])
    p = a.p
    studio(a, BRUSH)
    tap(p, "Make a picture of Mara first")
    tap(p, "Make a picture")
    tap(p, "Use this picture")
    p.get_by_role("button", name="Mara, Image 1").wait_for()
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    assert a.fake.painted[-1]["model"] == "x/brush/edit" and a.fake.painted[-1]["imageDataUrl"]


@check
def references_reach_every_service():
    a = App([posed("Mara", "Tom")])
    p = a.p
    portraits(a)
    studio(a, PAINT)
    p.get_by_role("button", name=re.compile("^Mara")).last.click()
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for(timeout=20000)
    sent = next(iter(a.fake.tasks.values()))
    assert sent["model"] == "x/paint/edit" and sent["input"]["prompt"].startswith("The figure from @image_1 waits.") and "Image 1" not in sent["input"]["prompt"]
    assert len(sent["input"]["image_urls"]) == 1 and sent["input"]["aspect_ratio"] == "1:1"
    got = p.evaluate("""async () => {
      const P = await import('./providers.js'), real = window.fetch, pics = ['data:image/jpeg;base64,QQ==', 'data:image/jpeg;base64,Qg=='], out = {}, sent = [];
      const one = async (v, name = v.type) => { const s = P.withRefs(await P.describePicture(v, 'k')); out[name] = {most: s.refs.most, maybe: !!s.refs.maybe, url: (s.root || s.base) + s.path, auth: s.auth || '', req: P.pictureRequest(s, 'Image 1 greets Image 2, not Image 7.', pics)}; return s; };
      window.fetch = async (url, o) => { sent.push([url, o?.headers]); return new Response(JSON.stringify(
        url.endsWith('/images/models') ? {data: [{id: 'm/x', architecture: {input_modalities: ['text', 'image']}, supported_parameters: {input_references: {max: 3}}}]}
        : url.includes('/endpoints') ? {endpoints: []} : {candidates: [{content: {parts: [{text: 'Here.'}, {inlineData: {mimeType: 'image/png', data: 'QUI='}}]}}]}), {headers: {'content-type': 'application/json'}}); };
      try {
        await one({type: 'openrouter', base: 'https://r.test/v1', model: 'm/x'});
        await one({type: 'openai', base: 'https://o.test/v1', model: 'gpt-image-2'});
        await one({type: 'custom', base: 'https://c.test/v1', model: 'any'});
        const s = await one({type: 'gemini', base: 'https://g.test/v1beta/openai', model: 'gemini-3-image'});
        sent.length = 0;
        out.bytes = new Uint8Array(await P.render(s, 'secret', out.gemini.req, {}, async () => {})).length;
        out.sent = sent;
        out.none = (await P.describePicture({type: 'gemini', base: 'https://g.test', model: 'imagen-4'}, 'k')).refs;
      } finally { window.fetch = real; }
      return out; }""")
    urls = ["data:image/jpeg;base64,QQ==", "data:image/jpeg;base64,Qg=="]
    words = "Image 1 greets Image 2, not Image 7."
    assert got["openrouter"]["most"] == 3 and got["openrouter"]["req"]["input_references"] == [{"type": "image_url", "image_url": {"url": u}} for u in urls]
    for k in ("openai", "custom"):
        assert got[k]["url"].endswith("/v1/images/edits") and got[k]["req"]["images"] == [{"image_url": u} for u in urls] and got[k]["req"]["prompt"] == words
    assert got["custom"]["maybe"] and not got["openai"]["maybe"]
    g = got["gemini"]
    assert g["url"] == "https://g.test/v1beta/models/gemini-3-image:generateContent" and g["req"]["contents"][0]["parts"][1]["inlineData"] == {"mimeType": "image/jpeg", "data": "QQ=="}
    assert g["req"]["contents"][0]["parts"][-1] == {"text": words} and got["bytes"] == 2 and got["sent"][0][1]["x-goog-api-key"] == "secret" and got["none"] is None


def harbor():
    """Two scenes, so a picture of the first must not run on into the second."""
    b = posed("Mara", "Tom")
    say = lambda i, who, text: row(i, text, role=who)
    b["chapters"] = [chap("c", "One", [say(1, "Narrator", "The harbor lay quiet."), say(2, "Mara", "The boat is here."), say(3, "Narrator", "Rain fell."), {"break": "***", "gap_ms": 1100}, say(4, "Narrator", "Later, a knock."), say(5, "Tom", "Let me in.")])]
    return b


@check
def scenes_are_found_painted_and_seen():
    a = App([harbor()])
    p = a.p
    portraits(a)
    brushed(a)
    a.record(3)
    enter(p, tab="script")
    tap(p, "More")
    press(p, "^Scene pictures")
    snap(p, "scenes-empty")
    press(p, "^Find scenes with AI")
    snap(p, "scenes-brief")
    p.get_by_label("Guidance for the AI (optional)").fill("Mostly weather")
    tap(p, "Start")
    p.get_by_role("button", name=re.compile("^The boat comes in")).wait_for()
    snap(p, "scenes-found")
    assert "Mostly weather" in a.fake.moments[0]
    views = a.books()[0]["chapters"][0]["views"]
    assert [(v["line"], v["who"]) for v in views] == [("t0002", ["Mara"]), ("t0005", ["Tom"])]
    # Whoever the moment shows is chosen already.
    press(p, "^The boat comes in")
    p.get_by_role("button", name="Mara, Image 1").wait_for()
    snap(p, "scene-start")
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    ask = a.fake.scenes[0]
    assert ">>> The boat is here. <<<" in ask and "- Image 1: Mara" in ask and "The boat comes in" in ask
    assert a.fake.painted[0]["model"] == "x/brush/edit" and "view 1" in a.fake.painted[0]["prompt"] and a.fake.painted[0]["imageDataUrl"]
    snap(p, "scene-made")
    tap(p, "Use this picture")
    p.locator("dialog .thumb img").wait_for()
    snap(p, "scenes-list")
    tap(p, "Close")
    p.locator(".shot img").wait_for()
    p.locator(".shot").scroll_into_view_if_needed()
    snap(p, "scene-in-script")
    b = a.books()[0]
    c = b["chapters"][0]
    assert c["views"][0]["file"] == c["views"][0]["made"][0]["file"] and b["spent"]["pictures"] == 1 and c["spent"]["pictures"] == 1
    # A second search brings others and never the same line.
    tap(p, "More")
    press(p, "^Scene pictures")
    press(p, "^Find more with AI")
    tap(p, "Start")
    message(p, "no other moments")
    assert "The boat comes in" in a.fake.moments[1]
    # While you listen it takes the place of the cover, until the scene ends.
    p.locator('[data-tab="listen"]').click()
    if not p.locator(".player").count():
        press(p, "^(Put it together|Join|Listen|Make the chapter)")
    p.locator(".player").wait_for()
    place = lambda t: p.evaluate("t => { const e = document.querySelector('.scrub input'); e.value = t; e.dispatchEvent(new Event('input')); }", t)
    assert p.locator(".front .scene").count() == 0
    place(4.5)
    p.locator(".front .scene img").wait_for()
    snap(p, "scene-in-player")
    place(7.5)
    p.locator(".front .scene img").wait_for()
    place(11.5)
    until(p, lambda: p.locator(".front .scene").count() == 0)
    place(4.5)
    tap(p, "Read along")
    p.locator(".reading .shot img").wait_for()
    snap(p, "scene-in-reading")


@check
def a_scene_is_painted_from_a_line_and_follows_it():
    a = App([harbor()])
    p = a.p
    portraits(a)
    brushed(a)
    enter(p, tab="script")
    views = lambda: a.books()[0]["chapters"][0].get("views", [])
    line = lambda text: p.locator(".said", has_text=text).locator("button.line, button").first
    # Closing it without a word leaves nothing behind.
    line("Rain fell.").click()
    press(p, "^Picture of this moment")
    p.get_by_role("button", name="Make a picture", exact=True).wait_for()
    snap(p, "scene-from-line")
    assert p.get_by_role("button", name="Remove this scene").is_hidden() and len(views()) == 1
    tap(p, "Close")
    until(p, lambda: not views())
    line("Rain fell.").click()
    press(p, "^Picture of this moment")
    p.get_by_label("Description", exact=True).fill("Rain on black water.")
    for name in ("Mara", "Tom"):
        b = p.get_by_role("button", name=re.compile(f"^{name}, Image"))
        if b.count():
            b.click()
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    assert a.fake.painted[0]["prompt"] == "Rain on black water." and not a.fake.scenes
    tap(p, "Use this picture")
    p.locator(".shot img").wait_for()
    # It can begin somewhere else.
    p.locator(".shot").click()
    p.get_by_text("Shows from this line on").wait_for()
    snap(p, "scene-again")
    press(p, "Rain fell")
    p.locator("dialog[open]").last.get_by_role("button", name=re.compile("Later, a knock")).click()
    until(p, lambda: views()[0]["line"] == "t0004")
    tap(p, "Close")
    # Its line is deleted: the next one shows it.
    assert p.locator(".shot").count() == 1
    a.db("""const b = (await get('books'))[0]; b.chapters[0].rows.find(r => r.id === 't0004').cut = true; await put('books', b.id, b);""")
    a.reload()
    p.locator(".shot + .said, .shot ~ .said", has_text="Let me in.").first.wait_for()
    keys = lambda: p.evaluate("async () => { const S = await import('./store.js'); return [...(await S.keysOf('audio')), ...(await S.keysOf('kv'))].filter(k => /^scene /.test(k)); }")
    assert len(keys()) == 2
    p.locator(".shot").click()
    tap(p, "Remove this scene")
    tap(p, "Remove")
    until(p, lambda: not keys() and not views())
    assert p.locator(".shot").count() == 0


@check
def a_painted_scene_moves_with_whoever_is_there():
    b = harbor()
    b["chapters"][0]["rows"][1]["source"] = b["chapters"][0]["rows"][5]["source"] = "Yes."
    b["chapters"][0]["views"] = [{"id": "v", "line": "t0002", "text": "Yes.", "name": "The boat", "who": ["Mara"]}]
    a = App([b])
    p = a.p
    portraits(a)
    brushed(a)
    # A new name keeps them chosen for the scene.
    enter(p, tab="cast")
    tap(p, "Edit Mara")
    p.get_by_label("Name").fill("Mara Venn")
    tap(p, "Save")
    until(p, lambda: a.books()[0]["chapters"][0]["views"][0]["who"] == ["Mara Venn"])
    p.locator('[data-tab="script"]').click()
    tap(p, "More")
    press(p, "^Scene pictures")
    press(p, "^The boat")
    p.get_by_role("button", name="Mara Venn, Image 1").wait_for()
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    c = a.books()[0]["chapters"][0]
    # The chapter's cost has the writing of the description in it too. Its service gave no price here.
    assert c["spent"]["pictures"] == 1 and c["spent"]["loose"] == 1
    # Moved to Tom's line, it is a picture of Tom.
    p.locator("dialog[open] .card").first.click()
    p.locator("dialog[open]").last.get_by_role("button", name=re.compile("Yes")).last.click()
    p.get_by_role("button", name="Tom, Image 1").wait_for()
    assert p.get_by_role("button", name=re.compile("^Mara Venn, Image")).count() == 0
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    assert "- Image 1: Tom" in a.fake.scenes[1] and ">>> Yes. <<<" in a.fake.scenes[1]
    tap(p, "Use this picture")
    tap(p, "Close")
    # With its line deleted it goes to its neighbor, never to the same words earlier on.
    a.db("""const b = (await get('books'))[0]; b.chapters[0].rows.find(r => r.id === 't0005').cut = true; await put('books', b.id, b);""")
    a.reload()
    p.locator(".shot + .said", has_text="Later, a knock.").wait_for()


@check
def scenes_know_their_place_in_new_text():
    b = posed("Mara", "Tom")
    texts = ["Yes.", "Rain fell.", "Yes.", "Gone for good.", "Twice."]
    b["chapters"] = [chap("c", "One", [row(i + 1, t) for i, t in enumerate(texts)], views=[{"id": f"v{i}", "line": f"t{i + 1:04}", "text": t, "name": f"Scene {i}", "who": []} for i, t in enumerate(texts)])]
    b["chapters"][0]["source"] = "\n\n".join(texts)
    a = App([b])
    p = a.p
    places = lambda: [v["line"] for v in a.books()[0]["chapters"][0]["views"]]
    empty = """const b = (await get('books'))[0]; for (const r of b.chapters[0].rows) if (r.id) r.cut = true; await put('books', b.id, b);"""
    def renew(text):
        a.db(empty)
        a.reload()
        press(p, "^Write new text")
        p.locator("dialog textarea").fill(text)
        tap(p, "Save")
        p.locator("dialog").wait_for(state="detached")
    a.db(empty)
    a.reload()
    enter(p)
    # Without a line there is nothing to look for, and nothing that could fail.
    tap(p, "More")
    press(p, "^Scene pictures")
    p.get_by_text("This chapter has no lines right now").wait_for()
    assert p.get_by_role("button", name=re.compile("^Find more with AI|^Choose a moment")).count() == 0
    tap(p, "Close")
    # Each of two equal lines keeps its own picture. Words that are gone, or there more often than before, wait for you.
    renew("Yes.\n\nYes.\n\nRain fell.\n\nTwice.\n\nTwice.")
    assert places() == ["t0006", "t0008", "t0007", "", ""], places()
    # The next new text counts only the lines of the last one.
    renew("Rain fell.\n\nYes.\n\nMore.\n\nYes.\n\n***\n\nTwice.\n\nTwice.")
    assert places() == ["t0012", "t0011", "t0014", "", ""], places()
    got = p.evaluate("""async () => { const C = await import('./core.js'), c = {name: 'One', source: 'Mara waits.', rows: [{id: 't0001', role: 'Mara', source: 'Mara waits.'}, {break: '***'}, {id: 't0002', role: 'Tom', source: 'Tom too.'}]};
      return [C.sceneText(c, undefined), C.present({roles: [{name: 'Mara'}, {name: 'Tom'}]}, c, undefined)]; }""")
    assert ">>>" not in got[0] and "Mara waits." in got[0] and got[1] == []


@check
def one_lookup_tells_what_a_spicy_model_takes():
    a = App([posed("Mara")])
    p = a.p
    portraits(a)
    # A busy moment is waited out, and the model and its version for pictures are known together.
    a.fake.noimages = 1
    studio(a, PAINT)
    p.get_by_role("button", name="Mara", exact=True).click()
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for(timeout=30000)
    assert next(iter(a.fake.tasks.values()))["model"] == "x/paint/edit"
    asked = [c for c in a.fake.calls if "/api/v1/models" in c and "task=chat" not in c]
    assert asked and all(c.endswith("modality=image&includeSchema=1&search=x%2Fpaint") for c in asked), asked
    # What a model says about its pictures decides, and the filter in the list agrees with it.
    got = p.evaluate("""async key => { const P = await import('./providers.js'), v = {type: 'spicy', base: 'https://api.spicyapi.ai/api/v1'}, out = {};
      for (const m of await P.pictureModels(v, key)) { const s = await P.describePicture({...v, model: m.id}, key); out[m.id.split('/')[1]] = [m.facets['Good at'].length, s.refs && [s.refs.as.model, s.refs.field, s.refs.most]]; }
      return out; }""", KEY)
    assert got == {"paint": [1, ["x/paint/edit", "image_urls", 2]], "own": [1, ["x/own/text-to-image", "reference_image_urls", 9]], "style": [0, None], "repaint": [0, None],
                   "one": [1, ["x/one/edit", "image_url", 1]], "off": [0, None]}, got


@check
def scene_pictures_go_with_their_chapter_and_come_back_from_a_backup():
    b = harbor()
    b["chapters"][0]["views"] = [{"id": "v", "line": "t0002", "text": "The boat is here.", "name": "The boat", "who": ["Mara"], "file": "scene one", "made": [{"file": "scene one", "text": "A boat."}, {"file": "scene two", "text": "A boat."}]}]
    a = App([b], init=FOLDER)
    p = a.p
    portraits(a)
    a.db(f"""const src = new Blob([Uint8Array.from(atob('{base64.b64encode(painting(5)).decode()}'), c => c.charCodeAt(0))], {{type: 'image/png'}}); await put('audio', 'scene one', src); await put('audio', 'scene two', src);""")
    a.reload()
    keys = lambda: p.evaluate("async () => { const S = await import('./store.js'); return (await S.keysOf('audio')).filter(k => /^scene /.test(k)); }")
    # Clearing unused pictures keeps the one that shows.
    tap(p, "Settings")
    press(p, "^Storage")
    press(p, "^Clear unused pictures")
    tap(p, "Delete")
    until(p, lambda: keys() == ["scene one"] and len(a.books()[0]["chapters"][0]["views"][0]["made"]) == 1)
    message(p, "Space cleared")
    # New text: the picture stays with its words, or waits until you place it.
    enter(p, tab="script")
    p.locator(".shot img").wait_for()
    a.db("""const b = (await get('books'))[0]; for (const r of b.chapters[0].rows) if (r.id) r.cut = true; await put('books', b.id, b);""")
    a.reload()
    press(p, "^Write new text")
    p.locator("dialog textarea").fill("A new start.\n\nThe boat is here.")
    tap(p, "Save")
    until(p, lambda: a.books()[0]["chapters"][0]["views"][0]["line"] == "t0007")
    tap(p, "More")
    press(p, "^Delete chapter")
    tap(p, "Delete chapter")
    until(p, lambda: not keys())


@check
def a_cover_is_never_bought_twice():
    a = App([simple()])
    p = a.p
    studio(a, BRUSH)
    p.get_by_label("Description", exact=True).fill("A red door.")
    a.fake.cut = True
    tap(p, "Make a cover")
    p.locator("dialog [role=status]", has_text="Could not reach").wait_for()
    tap(p, "Make a cover")
    p.get_by_text("may have charged").wait_for()
    assert len(a.fake.painted) == 1
    tap(p, "Cancel")
    p.get_by_text("Nothing was bought.").wait_for()
    # Saying no keeps the warning for next time.
    tap(p, "Make a cover")
    tap(p, "Make it again")
    p.get_by_role("button", name="Use this cover").wait_for()
    assert len(a.fake.painted) == 2


@check
def an_interrupted_cover_is_picked_up():
    a = App([simple()])
    p = a.p
    studio(a, PAINT)
    p.get_by_label("Description", exact=True).fill("A red door.")
    p.get_by_role("button", name="Make a cover").wait_for()
    a.fake.lose = True
    # The first reply is lost and sent again as the same purchase.
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for(timeout=20000)
    assert len(a.fake.tasks) == 1
    sent = next(iter(a.fake.tasks.values()))
    assert sent["input"] == {"prompt": "A red door.", "aspect_ratio": "1:1", "resolution": "1k"}
    # Closed in the middle: the order is on the phone, and opening the maker again fetches it without asking or paying.
    idem = next(iter(a.fake.tasks))
    a.db(f"""const P = await import('./providers.js'), s = await P.describePicture({json.dumps(PAINT)}, '{KEY}');
        await put('jobs', 'cover b', {{order: {{s, text: 'A red door.', req: P.pictureRequest(s, 'A red door.'), file: 'cover two'}}, job: {{taskId: 'job_{idem}', max: 1}}}});""")
    studio(a, PAINT)
    p.locator(".strip button").nth(1).wait_for()
    assert len(a.fake.tasks) == 1 and len(a.books()[0]["covers"]) == 2
    # Closed after the picture was stored and before its receipt was cleared: it is neither stored nor counted again.
    spent = a.books()[0]["spent"]
    assert spent["pictures"] == 2
    until(p, lambda: not a.db("return await get('jobs', 'cover b')"))
    a.db(f"await put('jobs', 'cover b', {{order: {{s: {json.dumps(PAINT)}, text: 'A red door.', req: {{}}, file: 'cover two'}}, job: {{taskId: 'job_{idem}', max: 1}}}});")
    studio(a, PAINT)
    until(p, lambda: not a.db("return await get('jobs', 'cover b')"))
    assert len(a.books()[0]["covers"]) == 2 and a.books()[0]["spent"] == spent


@check
def a_lost_cover_is_asked_about_after_a_day():
    a = App([simple()])
    p = a.p
    a.db(f"await put('jobs', 'cover b', {{order: {{s: {json.dumps(PAINT)}, text: 'A red door.', req: {{}}, file: 'cover one'}}, job: {{pending: true, at: Date.now() - 25 * 3600e3, max: 1}}}});")
    studio(a, BRUSH)
    p.get_by_label("Description", exact=True).fill("A red door.")
    for _ in range(2):
        tap(p, "Make a cover")
        # It names the service it was sent to, not the one chosen now, and saying no keeps the warning.
        p.get_by_text("SpicyAPI may have charged").wait_for()
        tap(p, "Cancel")
        p.get_by_text("Nothing was bought.").wait_for()
    assert not a.fake.painted and not a.fake.tasks


@check
def covers_in_another_tab_are_safe():
    a = App([simple()])
    p = a.p
    studio(a, BRUSH)
    p.get_by_label("Description", exact=True).fill("A red door.")
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    tap(p, "Close")
    # A book is not deleted while a cover for it is being paid for.
    q = a.tab()
    q.evaluate("() => new Promise(ok => { navigator.locks.request('cover b', () => { ok(); return new Promise(free => { window.free = free; }); }); })")
    p.bring_to_front()
    tap(p, "More")
    press(p, "^Delete book")
    message(p, "is being made")
    assert a.books()
    q.evaluate("() => window.free()")
    # A cover put on the book after Storage made its list stays.
    tap(p, "Back")
    tap(p, "Settings")
    press(p, "^Storage")
    p.get_by_text("2 made pictures").wait_for()
    first = a.books()[0]["covers"][0]["file"]
    q.evaluate("async file => { const S = await import('./store.js'), b = (await S.all('books'))[0]; b.made = file; await S.put('books', 'b', b); }", first)
    press(p, "^Clear unused pictures")
    tap(p, "Delete")
    message(p, "Space cleared")
    assert p.evaluate("async () => (await (await import('./store.js')).keysOf('audio')).filter(k => k.startsWith('cover '))") == [first]
    assert [x["file"] for x in a.books()[0]["covers"]] == [first]


@check
def the_lock_screen_shows_the_new_cover():
    a = App([simple()])
    p = a.p
    a.record(3)
    enter(p)
    press(p, "^(Finish|Put|Make|Play)")
    until(p, lambda: p.evaluate("(navigator.mediaSession.metadata?.artwork[0].src || '').startsWith('blob:')"), "Nothing plays")
    was = p.evaluate("navigator.mediaSession.metadata.artwork[0].src")
    tap(p, "Back")
    tap(p, "More")
    press(p, "^Change the cover")
    tap(p, "Cover 3")
    until(p, lambda: p.evaluate("navigator.mediaSession.metadata.artwork[0].src") != was, "The old cover stays")


def cast_of(*names, **more):
    """A book with some characters, each with a line."""
    rows = [row(1, "The lamp went out.")] + [{**row(i + 2, f"“I am {n},” said {n}."), "role": n} for i, n in enumerate(names)]
    b = book("b", "Signal", [chap("c", "One", rows)], **more)
    b["roles"] += [{"name": n, "notes": "Dry and stubborn.", "voice_id": "joanne_en"} for n in names]
    return b


CHEST = "Shown from the chest up, facing the viewer. The head is in the middle of the upper half, with a little space above it."


def brushed(a, picture=BRUSH):
    a.db(f"const s = await get('kv', 'settings'); s.picture = {json.dumps(picture)}; await put('kv', 'settings', s);")
    a.db("for (const b of await get('books')) { b.style ??= {key: 'free'}; await put('books', b.id, b); }")
    a.reload()


@check
def characters_get_pictures():
    a = App([cast_of("Mara", "Tom")])
    p = a.p
    brushed(a)
    enter(p)
    snap(p, "person-cast-before")
    tap(p, "Make a picture of Mara")
    p.get_by_label("Guidance for the AI (optional)").wait_for()
    snap(p, "person-start")
    assert "$" not in p.locator("dialog[open]").last.inner_text()
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    assert '"Mara"' in a.fake.people[0] and "I am Mara" in a.fake.people[0] and "Dry and stubborn." in a.fake.people[0]
    assert a.fake.painted[0]["prompt"] == "A weathered woman in a yellow raincoat, look 1. Watercolor. " + CHEST
    assert "from the chest up" not in a.fake.people[0]
    snap(p, "person-made")
    tap(p, "New idea")
    p.locator(".strip button").nth(1).wait_for()
    assert "look 1" in a.fake.people[1]
    tap(p, "Use this picture")
    p.locator(".role .face img").wait_for()
    snap(p, "person-cast")
    b = a.books()[0]
    look = b["roles"][1]["look"]
    assert look["file"] == look["made"][1]["file"] and look["picture"].startswith("data:image/jpeg") and len(look["picture"]) < 40000
    assert b["spent"]["pictures"] == 2 and abs(b["spent"]["picture"] - .06) < 1e-9 and "covers" not in b
    # The next character is painted in the same style, and a cover shows Mara as she was pictured.
    tap(p, "Make a picture of Tom")
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    assert "same art style" in a.fake.people[2] and "look 2" in a.fake.people[2] and "look 1" not in a.fake.people[2]
    tap(p, "Close")
    # A new name keeps the picture, and the picture can be changed from the character too.
    tap(p, "Edit Mara")
    p.get_by_label("Name").fill("Mara Venn")
    tap(p, "Save")
    tap(p, "Edit Mara Venn")
    snap(p, "person-edit")
    press(p, "^Change the picture")
    p.get_by_role("button", name="In use").wait_for()
    tap(p, "Show initials instead")
    until(p, lambda: "picture" not in a.books()[0]["roles"][1]["look"] and len(a.books()[0]["roles"][1]["look"]["made"]) == 2)
    p.locator("dialog[open] .group .face", has_text="MV").wait_for()
    press(p, "^Make a picture")
    tap(p, "Use this picture")
    tap(p, "Close")
    tap(p, "Back")
    studio(a, BRUSH)
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    assert "- Mara Venn: " in a.fake.covers[0] and "look 2" in a.fake.covers[0] and "Tom: \"" not in a.fake.covers[0]
    tap(p, "Close")
    # Clearing storage keeps what is in use. Deleting the book takes the rest along.
    kept = lambda: p.evaluate("async () => { const S = await import('./store.js'); return (await S.keysOf('audio')).filter(k => /^(person|cover) /.test(k)); }")
    tap(p, "Back")
    tap(p, "Settings")
    press(p, "^Storage")
    press(p, "^Clear unused pictures")
    tap(p, "Delete")
    until(p, lambda: kept() == [a.books()[0]["roles"][1]["look"]["file"]])
    message(p, "Space cleared")
    assert [len(r.get("look", {}).get("made", [])) for r in a.books()[0]["roles"]] == [0, 1, 0]
    p.locator(".shelf button").first.click()
    tap(p, "More")
    press(p, "^Delete book")
    tap(p, "Delete book")
    until(p, lambda: not kept())


@check
def a_character_is_shown_from_the_knees_up():
    a = App([cast_of("Mara", "Tom")])
    p = a.p
    brushed(a)
    enter(p)
    tap(p, "Make a picture of Mara")
    on = lambda: p.locator("dialog[open] .chip[aria-pressed=true]").inner_text()
    p.get_by_role("button", name="Chest up").wait_for()
    assert on() == "Chest up"
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    # The same description is painted again with the other framing, so she looks the same.
    tap(p, "Knees up")
    snap(p, "person-knees")
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    first, second = (x["prompt"] for x in a.fake.painted)
    assert first.endswith(CHEST) and second.startswith(first.removesuffix(CHEST)) and "from the knees up" in second and len(a.fake.people) == 1
    tap(p, "Use this picture")
    p.locator(".role .face img").wait_for()
    made = a.books()[0]["roles"][1]["look"]["made"]
    assert [x["view"] for x in made] == ["chest", "knees"] and made[0]["text"] == made[1]["text"]
    # The next character starts with the same choice, also after the app was closed, and a cover has none.
    a.reload()
    tap(p, "Make a picture of Tom")
    p.get_by_role("button", name="Knees up").wait_for()
    assert on() == "Knees up"
    p.get_by_label("Description", exact=True).fill("A boy with a lamp.")
    tap(p, "Make a picture")
    p.get_by_role("button", name="Use this picture").wait_for()
    assert a.fake.painted[2]["prompt"].startswith("A boy with a lamp. Shown from the knees up")
    tap(p, "Close")
    tap(p, "Back")
    studio(a, BRUSH)
    p.get_by_label("Description", exact=True).wait_for()
    assert not p.get_by_role("button", name="Knees up").count()


@check
def your_own_picture_of_a_character():
    a = App([cast_of("Mara")])
    p = a.p
    enter(p)
    tap(p, "Make a picture of Mara")
    p.locator("dialog[open] input[type=file]").set_input_files({"name": "m.png", "mimeType": "image/png", "buffer": painting(2)})
    p.locator(".role .face img").wait_for()
    look = a.books()[0]["roles"][1]["look"]
    assert look["file"] == look["made"][0]["file"] and not a.books()[0].get("spent")


@check
def a_picture_of_a_character_is_never_bought_twice():
    a = App([cast_of("Mara")])
    p = a.p
    brushed(a)
    enter(p)
    tap(p, "Make a picture of Mara")
    p.get_by_label("Description", exact=True).fill("An old sailor.")
    a.fake.cut = True
    tap(p, "Make a picture")
    p.locator("dialog [role=status]", has_text="Could not reach").wait_for()
    a.reload()
    enter(p) if p.locator(".shelf button").count() else None
    tap(p, "Make a picture of Mara")
    p.wait_for_function("() => document.querySelectorAll('dialog textarea')[1]?.value === 'An old sailor.'")
    tap(p, "Make a picture")
    p.get_by_text("may have charged").wait_for()
    assert len(a.fake.painted) == 1
    tap(p, "Make it again")
    p.get_by_role("button", name="Use this picture").wait_for()
    assert len(a.fake.painted) == 2 and not a.fake.people


@check
def a_character_being_painted_stays():
    a = App([cast_of("Mara")])
    p, q = a.p, a.tab()
    brushed(a)
    enter(p)
    tap(p, "Make a picture of Mara")
    tap(p, "Close")
    role = a.books()[0]["roles"][1]["look"]["id"]
    # Another tab is paying for the picture.
    q.evaluate("name => { navigator.locks.request(name, () => new Promise(ok => { window.free = ok; })); }", f"person b {role}")
    tap(p, "Edit Mara")
    tap(p, "Remove character")
    tap(p, "Remove")
    p.get_by_text("is being made. Remove them").wait_for()
    tap(p, "Close")
    tap(p, "Back")
    tap(p, "More")
    press(p, "^Delete book")
    message(p, "is being made")
    assert len(a.books()[0]["roles"]) == 2


@check
def two_tabs_share_the_pictures_of_a_character():
    a = App([cast_of("Mara")])
    brushed(a)
    p, q = a.p, a.tab()
    enter(p)
    enter(q)
    id = lambda: a.books()[0]["roles"][1].get("look", {}).get("id")
    q.evaluate("() => { navigator.locks.request('looks b', () => new Promise(ok => { window.free = ok; })); }")
    # Both ask for the first time at once. The one that comes second uses what the first one saved.
    tap(p, "Make a picture of Mara")
    tap(q, "Make a picture of Mara")
    p.wait_for_timeout(300)
    assert not id()
    q.evaluate("() => window.free()")
    for t in (p, q):
        t.get_by_label("Description", exact=True).wait_for()
    first = id()
    assert first
    for t in (p, q):
        t.bring_to_front()
        t.get_by_label("Description", exact=True).fill("An old sailor.")
    ideas = "const S = await import('./store.js'); return (await S.keysOf('kv')).filter(k => String(k).startsWith('person idea '));"
    until(p, lambda: a.db(ideas) == ["person idea " + first])
    # Removed in one tab, no picture is started in the other.
    tap(p, "Close")
    tap(p, "Edit Mara")
    tap(p, "Remove character")
    tap(p, "Remove")
    message(p, "Mara removed")
    q.bring_to_front()
    tap(q, "Make a picture")
    q.get_by_text("Mara is no longer in the cast.").wait_for()
    assert len(a.books()[0]["roles"]) == 1 and not a.fake.painted


@check
def a_long_book_is_searched_for_the_character():
    a = App([simple()])
    text = a.p.evaluate("""async () => { const C = await import('./core.js'), dull = Array.from({length: 2000}, () => 'The sea was grey and nothing moved.').join('\\n\\n');
      const b = {title: 'Signal', roles: [], chapters: [{name: 'One', source: dull + '\\n\\nMrs Venn wore a yellow raincoat.\\n\\n' + dull}]};
      const c = {title: 'Signal', roles: [], chapters: [{name: 'One', source: Array.from({length: 2000}, () => 'The sea was grey and nothing moved.').join('\\n') + '\\nJo had red hair.\\n' + dull}]};
      const d = {title: 'Signal', roles: [], chapters: [{name: 'One', source: 'Jo ran.\\nOn.\\nOn.\\nOn.\\n'.repeat(9000)}]};
      return [C.passages(b, 'Mrs Venn'), C.passages(b, 'Nobody').length, C.passages(c, 'Jo'), C.passages(d, 'Jo').length]; }""")
    assert "yellow raincoat" in text[0] and len(text[0]) < 400 and 40000 < text[1] <= 50000
    # A short name, in a chapter with single line breaks, and a limit that counts everything.
    assert "Jo had red hair." in text[2] and len(text[2]) < 400 and 40000 < text[3] <= 48000


@check
def made_covers_come_back_from_a_backup():
    a = App([simple()], init=FOLDER)
    p = a.p
    studio(a, BRUSH)
    tap(p, "Make a cover")
    p.get_by_role("button", name="Use this cover").wait_for()
    tap(p, "Re-roll")
    p.locator(".strip button").nth(1).wait_for()
    tap(p, "Use this cover")
    until(p, lambda: a.books()[0].get("made"))
    tap(p, "Back")
    tap(p, "Settings")
    press(p, "^Save to a folder")
    pictures = lambda: sum(x.split(" ")[-2].endswith(".jpg") for x in p.evaluate(TREE))
    until(p, lambda: pictures() == 2, "The covers are not in the folder")
    # A cleared cover leaves the folder too.
    a.reload()
    tap(p, "Settings")
    press(p, "^Storage")
    press(p, "^Clear unused pictures")
    tap(p, "Delete")
    # A change made during a save is saved by the next one, which starts four seconds later.
    until(p, lambda: pictures() == 1, "The cleared cover is still in the folder", 15)
    until(p, lambda: not p.evaluate("async () => (await import('./keep.js')).state.busy"), "Saving did not end")
    a.reload()
    made = a.books()[0]["made"]
    p.evaluate("""async file => { const S = await import('./store.js'); await S.del('audio', file); await S.del('books', 'b'); }""", made)
    a.reload()
    tap(p, "Settings")
    press(p, "^Restore a backup")
    press(p, "^From a folder")
    message(p, "Backup restored")
    assert p.evaluate("async file => { const S = await import('./store.js'); return (await S.get('audio', file)).size > 500; }", made)
    assert a.books()[0]["titled"]


CLIP = "let held = ''; Object.defineProperty(navigator, 'clipboard', {value: {writeText: async x => { held = x; }, readText: async () => held}});"


def duet(**more):
    """Ann and Bo talk all over a chapter, with narration in between."""
    who = ["Narrator", "Ann", "Bo", "Narrator", "Narrator", "Narrator", "Narrator", "Narrator", "Narrator", "Narrator", "Ann", "Narrator"]
    rows = [row(i + 1, f"“Word {i + 1} here.”" if x != "Narrator" else f"Night number {i + 1} came.", role=x, who=True) for i, x in enumerate(who)]
    b = book("b", "Signal", [chap("c", "One", rows, voiceModel={"name": "Another Voice", "can": "[]"}, guide={"direct": "A cold, windy night."}, **more)])
    b["roles"] += [{"name": "Ann", "notes": "Dry.", "voice_id": "joanne_en"}, {"name": "Bo", "notes": "Loud.", "voice_id": "adrian_en"}]
    return b


@check
def one_character_is_directed_alone():
    a = App([duet()])
    p = a.p
    a.record()
    one = lambda: a.books()[0]["chapters"][0]
    how = lambda: {r["id"]: r["instructions"] for r in one()["rows"]}
    was = how()
    enter(p, tab="script")
    tap(p, "More")
    press(p, "^Direct the script again")
    snap(p, "direct-menu")
    press(p, "^Only one character")
    p.get_by_role("button", name=re.compile("Narrator ?9 lines")).wait_for()
    snap(p, "direct-who")
    press(p, "Ann ?2 lines")
    p.get_by_role("heading", name="Direct Ann again").wait_for()
    p.get_by_text("2 recorded lines would need recording again").wait_for()
    p.get_by_text("still counts: “A cold, windy night.”").wait_for()
    box = p.get_by_label("Guidance for the AI (optional)")
    assert box.input_value() == ""
    box.fill("Far more tired.")
    snap(p, "direct-one")
    a.fake.prompts.clear()
    tap(p, "Start")
    message(p, "New directions for Ann.")
    snap(p, "direct-done")
    assert how() == {**was, "t0002": "Read this calmly.", "t0011": "Read this calmly."}, how()
    # The AI hears both wishes, and sees the lines in their scene but is asked for Ann's alone.
    (asked,) = a.fake.prompts
    assert "A cold, windy night." in asked and "For Ann, which comes first where the two differ: Far more tired." in asked
    assert re.findall(r'^\{"id":"(t\d+)",.*"line"', asked, re.M) == ["t0002", "t0011"]
    assert "(t0011) Ann: “Word 11 here.”" in asked and "Bo: “Word 3 here.”" in asked and "Night number 10 came." in asked and "Night number 6 came." not in asked
    c = one()
    # The rest of the script is still written for the other voice model, and what was asked of Ann stays hers.
    assert c["voiceModel"]["name"] == "Another Voice" and c["guide"]["direct"] == "A cold, windy night." and [x["id"] for x in c["redone"]] == ["t0002", "t0011"]
    # Going back leaves alone what was changed for someone else since then.
    a.db("const [b] = await get('books'); b.chapters[0].rows[2].instructions = 'By hand.'; await put('books', 'b', b);")
    a.reload()
    tap(p, "More")
    press(p, "^Direct the script again")
    press(p, "^Switch to the version before ?For the 2 lines directed last")
    message(p, "The other version of the script is back.")
    assert how() == {**was, "t0003": "By hand."}
    # The same from the script, while it shows one character.
    press(p, "^All lines")
    press(p, "^Bo ?1 line")
    snap(p, "direct-chip")
    tap(p, "Direct again")
    p.get_by_role("heading", name="Direct Bo again").wait_for()
    assert p.get_by_label("Guidance for the AI (optional)").input_value() == ""
    tap(p, "Close")
    # And from the character, which saves what was typed there and keeps the guidance under a new name.
    p.locator('[data-tab="cast"]').click()
    p.get_by_label("Edit Ann", exact=True).click()
    p.get_by_label("Name").fill("Anna Lee")
    p.get_by_label("How they sound").fill("Worn out.")
    snap(p, "direct-editor")
    press(p, "^Direct their lines again")
    p.get_by_role("heading", name="Direct Anna Lee again").wait_for()
    assert p.get_by_label("Guidance for the AI (optional)").input_value() == "Far more tired."
    a.fake.prompts.clear()
    # Closing the app in the middle does not turn it into the whole chapter.
    a.fake.hold = True
    tap(p, "Start")
    until(p, lambda: a.fake.held)
    a.fake.hold = False
    a.reload()
    tap(p, "Continue")
    message(p, "New directions for Anna Lee.")
    assert "- Anna Lee: Worn out." in a.fake.prompts[-1] and "Far more tired." in a.fake.prompts[-1]
    assert how() == {**was, "t0002": "Read this calmly.", "t0003": "By hand.", "t0011": "Read this calmly."}


@check
def one_character_is_directed_in_a_chat_app():
    a = App([duet()], init=CLIP)
    p = a.p
    how = lambda: [r["instructions"] for r in a.books()[0]["chapters"][0]["rows"]]
    enter(p, tab="script")

    def again(choice):
        tap(p, "More")
        press(p, "^Use a chat app")
        press(p, "^Direct the script")
        press(p, choice)

    def reply(*ids):
        tap(p, "Copy the request")
        p.get_by_role("button", name="Copied ✓").wait_for()
        text = p.evaluate("navigator.clipboard.readText()")
        p.get_by_placeholder("Paste the whole reply here").fill("\n".join(json.dumps({"id": i, "instructions": "Hoarse.", "gap_ms": 200, "tags": []}) for i in ids))
        press(p, "^Use reply")
        return re.findall(r'^\{"id":"(t\d+)",.*"line"', text, re.M)

    again("^Only one character")
    press(p, "Ann ?2 lines")
    assert reply("t0002") == ["t0002", "t0011"]
    message(p, "1 line still to direct.")
    again("^Carry on ?1 line left from last time for Ann")
    assert reply("t0011") == ["t0011"]
    message(p, "New directions for Ann.")
    c = a.books()[0]["chapters"][0]
    assert [i for i, x in enumerate(how()) if x == "Hoarse."] == [1, 10] and "chat" not in c and c["voiceModel"]["name"] == "Another Voice"
    tap(p, "Undo")
    message(p, "The other version of the script is back.")
    assert set(how()) == {"Calm."}
    # Turning to the whole chapter with a character half done can be undone for the whole chapter.
    again("^Only one character")
    press(p, "Ann ?2 lines")
    reply("t0002")
    message(p, "1 line still to direct.")
    half = how()
    again("^Only the performance")
    reply(*[f"t{i:04}" for i in range(1, 13)])
    message(p, "Script ready.")
    assert set(how()) == {"Hoarse."}
    tap(p, "Undo")
    message(p, "The other version of the script is back.")
    assert how() == half
    # In an older chapter with a line still open, one character can be chosen too, and only looking changes nothing for the others.
    a.db("""const [b] = await get('books'), c = b.chapters[0]; delete c.figures; c.rows[2].instructions = ''; c.rows[3].source = 'It cost $1,000.';
        c.rows.splice(5, 0, {...c.rows[5], id: 't0099', source: '- - -'}); await put('books', 'b', b);""")
    a.reload()
    was = a.books()[0]["chapters"][0]["rows"]
    again("^Only one character")
    snap(p, "direct-chat-who")
    press(p, "Ann ?2 lines")
    p.get_by_role("button", name="Copy the request").wait_for()
    tap(p, "Close")
    assert a.books()[0]["chapters"][0]["rows"] == was
    again("^Finish the script ?1 line still to direct")
    assert reply("t0003") == ["t0003"]
    message(p, "Script ready.")


class Memoir(Fake):
    """A chapter Ann tells herself. The model still gives half of her narration to a Narrator, as models do."""
    told = '["Ann"]'

    def long(self, ids, prompt, say):
        if "You are casting" in prompt:
            self.cast_prompt = prompt
            return say('{"told_by":%s,"roles":[{"name":"Narrator","notes":""},{"name":"Ann","notes":"Dry."},{"name":"Bo","notes":"Loud."}]}' % self.told)
        if "Find the words" in prompt:
            return say("NONE")
        if "marking up" in prompt:
            self.who_prompt = prompt
            return say("\n".join(json.dumps({"id": x["id"], "role": "Bo" if "Stay" in x["line"] else "Ann" if "“" in x["line"] or i % 2 else "Narrator"}) for i, x in enumerate(ids)))
        self.how_prompt = prompt
        return say("\n".join(json.dumps({"id": x["id"], "instructions": "Close and quiet.", "gap_ms": 200, "tags": []}) for x in ids))


@check
def a_character_who_tells_the_story_needs_no_narrator():
    text = "I came home late.\n\n“Stay,” said Bo. I shook my head.\n\n“No,” I said. The door was open. I left."
    b = book("b", "Signal", [{"id": "c", "name": "One", "source": text, "rows": []}], voice=None)
    a = App([b], fake=Memoir)
    a.db("const C = await import('./core.js'), [b] = await get('books'); b.chapters[0].rows = C.split(b.chapters[0].source); await put('books', 'b', b);")
    a.reload()
    a.fake.chapter = True
    p = a.p
    enter(p)
    tap(p, "Prepare with AI")
    message(p, "Found Ann, Bo.")
    assert "need" not in p.locator("#message").inner_text()
    rows = [r for r in a.books()[0]["chapters"][0]["rows"] if r.get("source")]
    assert {r["role"] for r in rows if "Stay" not in r["source"]} == {"Ann"}, rows
    assert a.books()[0]["chapters"][0]["told"] == ["Ann"]
    assert "There is no separate Narrator." in a.fake.who_prompt and "Narration by Ann is that character" in a.fake.how_prompt
    # Nobody looks for a voice for a Narrator who reads nothing, and the cast does not show one.
    assert 'Choose for: "Ann", "Bo".' in a.fake.voices_prompt
    p.locator('[data-tab="cast"]').click()
    p.get_by_text("Told by Ann").wait_for()
    assert p.locator(".role h2").all_inner_texts() == ["Ann", "Bo"]
    assert not p.get_by_text("still needs a voice").count()
    snap(p, "told-cast")


def split_up():
    """Two scenes Ann tells, with the narration split between her and a Narrator."""
    say = [("Narrator", "I came home."), ("Bo", "“Stay,”"), ("Ann", "he said, and I laughed."), ("Ann", "“No.”"), None, ("Narrator", "Morning came."), ("Narrator", "I left.")]
    rows = [row(i + 1, x[1], role=x[0], who=True) if x else {"break": "***", "gap_ms": 1100} for i, x in enumerate(say)]
    b = book("b", "Signal", [chap("c", "One", rows), chap("d", "Two", [row(1, "I came back."), row(2, "“Hello.”", role="Ann", who=True)])])
    b["roles"] += [{"name": "Ann", "notes": "Dry.", "voice_id": "joanne_en"}, {"name": "Bo", "notes": "Loud.", "voice_id": "adrian_en"}]
    return b


@check
def the_narration_changes_hands_at_once():
    a = App([split_up()])
    p = a.p
    a.record()
    who = lambda n=0: [r["role"][0] for r in a.books()[0]["chapters"][n]["rows"] if r.get("source")]
    how = lambda: [r["instructions"] for r in a.books()[0]["chapters"][0]["rows"] if r.get("source")]
    takes = lambda: [k for k in a.db("return await keys('audio')") if not k.startswith("mix ")]
    paid = takes()
    person = lambda name: p.locator("dialog .item").filter(has=p.locator("b", has_text=re.compile(f"^{name}$"))).click()
    enter(p, tab="cast")
    p.get_by_text("1 line of narration read by Ann. Tap to change it.").wait_for()
    press(p, "Told by Narrator")
    person("Ann")
    p.get_by_text("3 lines will go to Ann.").wait_for()
    p.get_by_text("3 recorded lines would need recording again.").wait_for()
    snap(p, "told-sheet")
    tap(p, "Change and keep the directions")
    message(p, "Ann now reads 3 more lines.")
    assert who() == ["A", "B", "A", "A", "A", "A"] and set(how()) == {"Calm."} and who(1) == ["N", "A"]
    tap(p, "Undo")
    message(p, "The other version of the script is back.")
    assert who() == ["N", "B", "A", "A", "N", "N"] and not a.books()[0]["chapters"][0].get("told")
    # Every recording is still there and still fits.
    p.locator('[data-tab="script"]').click()
    until(p, lambda: p.get_by_role("button", name="Play this line").count() == 6, "A recording no longer fits its line")
    # From a line, it starts with the scene that line is in.
    p.locator(".line", has_text="Morning came.").click()
    press(p, "^Who tells the story")
    assert p.get_by_label("Where").locator("option:checked").inner_text().startswith("Scene 2")
    snap(p, "told-scene")
    person("Bo")
    tap(p, "Change and keep the directions")
    message(p, "Bo now reads 2 more lines.")
    assert who() == ["N", "B", "A", "A", "B", "B"] and set(a.books()[0]["chapters"][0]["told"]) == {"Narrator", "Ann", "Bo"}, (who(), a.books()[0]["chapters"][0].get("told"))
    # The whole book, and back to someone outside the story. What Ann says aloud stays hers.
    for name, one, two in (("Ann", "ABAAAA", "AA"), ("Narrator", "NBNANN", "NA")):
        tap(p, "More")
        press(p, "^Who tells the story")
        p.get_by_label("Where").select_option("book")
        person(name)
        tap(p, "Change and keep the directions")
        message(p, f"{name} now reads")
        assert ("".join(who()), "".join(who(1))) == (one, two), (who(), who(1))
    # Undo and its own Undo take every chapter along.
    for one, two in (("ABAAAA", "AA"), ("NBNANN", "NA")):
        tap(p, "Undo")
        until(p, lambda: ("".join(who()), "".join(who(1))) == (one, two), "Only part of the book went back")
    # With AI, only the lines that changed hands are directed again.
    tap(p, "More")
    press(p, "^Who tells the story")
    person("Ann")
    tap(p, "Change and direct")
    message(p, "Ann now tells the story.")
    assert "".join(who()) == "ABAAAA" and how() == ["Read this calmly.", "Calm.", "Read this calmly.", "Calm.", "Read this calmly.", "Read this calmly."], how()
    assert takes() == paid, takes()
    # That can be undone as well, and the other way around.
    tap(p, "Undo")
    until(p, lambda: "".join(who()) == "NBNANN" and set(how()) == {"Calm."}, "The script did not come back")
    tap(p, "Undo")
    until(p, lambda: "".join(who()) == "ABAAAA", "The change did not come back")
    # A new name goes along.
    p.locator('[data-tab="cast"]').click()
    tap(p, "Edit Ann")
    p.get_by_label("Name", exact=True).fill("Anna")
    tap(p, "Save")
    until(p, lambda: a.books()[0]["chapters"][0]["told"] == ["Anna"], "The teller kept the old name")


class Plain(Fake):
    """Tells narration from speech in a book without quotation marks, then directs."""
    def long(self, ids, prompt, say):
        if "tell narration from speech" in prompt:
            self.sorted = getattr(self, "sorted", 0) + 1
            return say("\n".join(json.dumps({"id": x["id"], "kind": "speech" if "Stay" in x["line"] or "Please" in x["line"] else "narration"}) for x in ids))
        return say("\n".join(json.dumps({"id": x["id"], "instructions": "Close and quiet.", "gap_ms": 200, "tags": []}) for x in ids))


def unmarked():
    """Ann tells it, but the lines went to three people and nothing marks speech."""
    some = lambda: [row(1, "I came home.", who=True), row(2, "Stay, he said.", role="Bo", who=True), row(3, "I laughed.", role="Bo", who=True), row(4, "Please.", role="Ann", who=True), row(5, "Night fell.", role="Cy", who=True)]
    b = book("b", "Signal", [chap("c", "One", some()), chap("d", "Two", some())])
    b["roles"] += [{"name": n, "notes": "Dry.", "voice_id": v} for n, v in (("Ann", "joanne_en"), ("Bo", "adrian_en"), ("Cy", "dean_en"))]
    return b


@check
def a_book_without_quotation_marks_changes_teller_at_once():
    a = App([unmarked()], fake=Plain)
    a.fake.chapter = True
    p = a.p
    who = lambda n=0: "".join(r["role"][0] for r in a.books()[0]["chapters"][n]["rows"])
    person = lambda name: p.locator("dialog .item").filter(has=p.locator("b", has_text=re.compile(f"^{name}$"))).click()
    enter(p, tab="cast")
    press(p, "^Told by|^.?Who tells the story")
    p.get_by_label("Where").select_option("book")
    person("Ann")
    p.get_by_text("AI reads it, tells narration from speech, and gives the narration to Ann.").wait_for()
    snap(p, "told-unmarked")
    tap(p, "Change with AI")
    message(p, "Ann now tells the story.")
    # Bo keeps what he says, in both chapters, and only the lines that moved have new directions.
    assert (who(), who(1)) == ("ABAAA", "ABAAA") and a.fake.sorted == 2
    for c in a.books()[0]["chapters"]:
        assert [r["instructions"] for r in c["rows"]] == ["Close and quiet.", "Calm.", "Close and quiet.", "Calm.", "Close and quiet."]
    tap(p, "Undo")
    until(p, lambda: (who(), who(1)) == ("NBBAC", "NBBAC"), "The book did not go back")
    # What AI found out is kept, so the next change needs no AI.
    press(p, "^Told by|^.?Who tells the story")
    person("Ann")
    tap(p, "Change and keep the directions")
    message(p, "Ann now reads 3 more lines.")
    assert who() == "ABAAA" and a.fake.sorted == 2
    a.ctx.close()
    # The same by way of a chat app, without a writer key.
    a = App([unmarked()], init=CLIP)
    p = a.p
    enter(p, tab="cast")
    press(p, "^Told by|^.?Who tells the story")
    person("Ann")
    tap(p, "Sort the lines in a chat app")
    tap(p, "Copy the request")
    asked = p.evaluate("navigator.clipboard.readText()")
    ids = re.findall(r'^\{"id":"(t\d+)","line"', asked, re.M)
    assert ids == ["t0002", "t0003", "t0005"], ids
    p.get_by_placeholder("Paste the whole reply here").fill("\n".join('{"id":"%s","kind":"%s"}' % (i, "speech" if i == "t0002" else "narration") for i in ids))
    tap(p, "Use reply")
    p.get_by_text("3 lines will go to Ann.").wait_for()
    tap(p, "Change and keep the directions")
    message(p, "Ann now reads 3 more lines.")
    assert who() == "ABAAA" and who(1) == "NBBAC"


@check
def a_change_of_teller_is_picked_up_again():
    a = App([unmarked()], fake=Plain)
    a.fake.chapter = a.fake.hold = True
    p = a.p
    enter(p, tab="cast")
    press(p, "^Told by|^.?Who tells the story")
    p.locator("dialog .item").filter(has_text=re.compile("^AAnn")).click()
    tap(p, "Change with AI")
    until(p, lambda: a.fake.held, "Nothing was asked")
    a.fake.hold = False
    a.reload()
    tap(p, "Continue")
    message(p, "Ann now tells the story.")
    assert "".join(r["role"][0] for r in a.books()[0]["chapters"][0]["rows"]) == "ABAAA"


def main(names):
    wanted = [c for c in CHECKS if not names or c.__name__ in names]
    assert not set(names) - {c.__name__ for c in CHECKS}, "No check has that name"
    bad = []
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        build_app.build(Path(tmp) / "site")
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(Path(tmp) / "site")))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        App.site, App.browser = f"http://localhost:{server.server_port}/", p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        for c in wanted:
            try:
                c()
                wrong = [e for x in App.browser.contexts for page in x.pages for e in page.errors]
                assert not wrong, wrong
            except Exception as e:
                bad.append(c.__name__)
                print("FAIL", c.__name__, *[f"line {x.lineno}:" for x in traceback.extract_tb(e.__traceback__) if x.name == c.__name__][:1], str(e)[:600], flush=True)
            for x in App.browser.contexts:
                x.close()
        App.browser.close()
        server.shutdown()
    if bad:
        sys.exit(f"{len(bad)} of {len(wanted)} failed")
    print(f"PASS. {len(wanted)} guards for work, time and money hold. No paid calls.")


if __name__ == "__main__":
    main(sys.argv[1:])
