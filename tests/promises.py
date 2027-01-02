"""What the app promises about words, money, copies and text size, in Chromium. Every provider is simulated. Run: python tests/promises.py [screenshot folder]"""
import functools, http.server, json, os, re, sys, tempfile, threading, zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from app import HEADERS, NANO_KEY, Fake, Quiet, build_app

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
TEXT = "The sign read [keep out] in red.\n\n“Stay back,” said Ann.\n\nBo laughed. “Why?”"
DB = """const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
    const get = (s, k) => new Promise(r => { const q = k === undefined ? d.transaction(s).objectStore(s).getAll() : d.transaction(s).objectStore(s).get(k); q.onsuccess = () => r(q.result); });
    const keys = s => new Promise(r => { const q = d.transaction(s).objectStore(s).getAllKeys(); q.onsuccess = () => r(q.result); });
    const put = (s, k, v) => new Promise(r => { const t = d.transaction(s, 'readwrite'); t.objectStore(s).put(v, k); t.oncomplete = r; });"""

# The words of the author are spoken whatever the voice, and recordings made before that was so can still be found.
WORDS = r"""Promise.all([import('./core.js'), import('./providers.js')]).then(([C, P]) => {
  const same = (a, b) => { a = JSON.stringify(a); b = JSON.stringify(b); if (a !== b) throw Error(a + ' should be ' + b); };
  C.knowTags(new Set(['[whispering]', '[sighs]', '[quiet]']));
  const row = (source, text) => ({id: 't0001', role: 'Ann', source, ...text && {text}, instructions: 'Calm.', version: 1}), models = [C.SEED, 'Elevenlabs-V3', 'gemini-3.8-flash-tts', 'gpt-4o-mini-tts', 'qwen3-tts-fast'];
  for (const model of models) for (const words of ['keep out', 'KEEP OUT', 'by order, 1912'])
    same(C.spokenText(row(`The sign read [${words}] in red.`), {}, P.tagWriter({model})), `The sign read ${words} in red.`);
  // A cue that stands in the manuscript is still a cue.
  same(C.spokenText(row('[sighs] No.'), {}, P.tagWriter({model: 'gpt-4o-mini-tts'})), 'No.');
  const r = row('It read [keep out] there.', 'It [quiet]read [keep out] there.'), tags = Object.assign(new Set(['[quiet]', '[sighs]']), {open: true, listed: new Set(['[quiet]', '[sighs]'])});
  same([C.tagCount(r), C.plainWords(r), C.cutTags(r.text, r.source)], [1, 'It read [keep out] there.', ['It ', '[quiet]', 'read [keep out] there.']]);
  C.noteFree(r, tags); same(r.free ?? null, null);
  C.applyTags([r], C.readLines('{"id":"t1","tags":[{"tag":"sighs","before":"keep out there"}]}'), tags, false);
  same(r.text, 'It [quiet]read [sighs][keep out] there.');
  same(C.hasWord(row('It read [keep out].'), 'keep'), true);
  same(C.tidyTags('Go. [Door Slams!] It read [Keep Out] in [1912].', 'It read [Keep Out] in [1912].'), 'Go. [door slams] It read [Keep Out] in [1912].');
  // Lines without such brackets ask for exactly what they always did, so what was paid for stays theirs.
  const b = {roles: [{name: 'Ann', voice_id: 'v'}], pronunciation: {}}, v = {type: 'nano', base: 'https://nano-gpt.com/api/v1', model: 'gpt-4o-mini-tts'};
  same(P.takeKey(v, b, row('Plain.', '[quiet]Plain.')), JSON.stringify([v.base, {model: v.model, voice: 'v', input: 'Plain.', instructions: 'Calm.'}, 1]));
  same([P.olderKeys(v, b, row('Plain.')), P.olderKeys(v, b, row('It read [keep out].')).map(x => [JSON.parse(x.key)[1].input, x.omitted])], [[], [['It read .', true]]]);
  // A submission that was never confirmed goes out again exactly as it was, so the service knows it.
  const real = window.fetch, sent = [];
  window.fetch = async (url, o) => { sent.push([o.headers['Idempotency-Key'], JSON.parse(o.body).input.text]); return new Response(JSON.stringify({code: 500, msg: 'later'})); };
  const resend = P.render({type: 'spicy', base: 'https://x.test', model: 'm'}, 'k', {model: 'm', input: {text: 'new'}}, {pending: true, at: Date.now(), max: 1, idem: 'first', req: {model: 'm', input: {text: 'old'}}}, async () => {}, 1).catch(() => {});
  // The short sample is short, and has the most voices it can.
  const long = (role, n) => ({role, source: 'word '.repeat(n).trim()}), rows = [long('Narrator', 170), long('Narrator', 170), long('Narrator', 20), long('Ann', 10), long('Bo', 10), long('Narrator', 170)];
  same(C.sampleRows(rows).map(x => rows.indexOf(x)), [2, 3, 4]);
  const many = [...'AABBCCDD', ...'ABCDEFGH'].map(x => long(x, 5));
  same(C.sampleRows(many).map(x => x.role).join(''), 'ABCDEFGH');
  same(C.sampleRows([long('Narrator', 170), long('Narrator', 170)]).length, 1);
  return resend.then(() => { window.fetch = real; same(sent, [['first', 'old']]); return 'ok'; });
})"""


class Nano(Fake):
    lose = 0
    link = False
    broken = 0
    busy = 0

    def nano(self, route, path):
        if path == "/audio/speech" and self.lose:
            self.lose -= 1
            self.nano_takes.append(route.request.post_data_json)
            return route.abort()
        if path == "/audio/speech" and self.link:
            self.nano_takes.append(route.request.post_data_json)
            return route.fulfill(headers=HEADERS, json={"audioUrl": "https://media.example/a"})
        return super().nano(route, path)

    def __call__(self, route):
        if route.request.url.startswith("https://media.example/") and self.broken:
            self.broken -= 1
            return route.abort()
        if route.request.url.startswith("https://media.example/") and self.busy:
            self.busy -= 1
            return route.fulfill(status=429, headers=HEADERS, json={})
        return super().__call__(route)


def answer(prompt):
    """What a chat app would paste back."""
    rows = [json.loads(x) for x in re.findall(r'^\{"id":"t\d+",.*"line".*$', prompt, re.M)]
    if "You are casting" in prompt:
        assert "Do not choose voices yet." in prompt
        return "cast", '{"roles":[{"name":"Narrator","notes":"Warm."},{"name":"Ann","notes":"Firm."},{"name":"Bo","notes":"Amused."}]}'
    if "Find the words" in prompt:
        return "words", "NONE"
    if "marking up" in prompt:
        return "who", "\n".join(json.dumps({"id": r["id"], "role": "Ann" if "Stay" in r["line"] else "Bo" if "Why" in r["line"] else "Narrator"}) for r in rows)
    if "You are choosing voices" in prompt:
        assert '"talks_with"' in prompt and "Stay back" in prompt, "Voices are chosen from what people say"
        return "voices", "\n".join(json.dumps({"name": n, "voices": [{"id": v, "why": "Fits"}]}) for n, v in [("Narrator", "dean_en"), ("Ann", "joanne_en"), ("Bo", "adrian_en")])
    return "direct", "\n".join(json.dumps({"id": r["id"], "instructions": "Read it plainly.", "gap_ms": 200, "tags": []}) for r in rows)


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        tmp = Path(tmp)
        site = tmp / "site"
        build_app.build(site)
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        home = f"http://localhost:{server.server_port}/"
        b = p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        ctx = b.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2 if SHOTS else 1, is_mobile=True, has_touch=True, accept_downloads=True, permissions=["clipboard-read", "clipboard-write"], color_scheme=os.getenv("SCHEME", "light"))
        # A phone whose browser cannot open folders.
        ctx.add_init_script("delete window.showDirectoryPicker")
        fake, errors, files, shot = Nano(), [], [], 0
        ctx.route(re.compile("^https://"), fake)
        pg = ctx.new_page()
        pg.set_default_timeout(6000)
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("download", files.append)
        tap = lambda name: pg.get_by_role("button", name=name, exact=True).last.click()
        row = lambda text: pg.get_by_role("button", name=re.compile(text)).last.click()
        message = lambda text: pg.locator("#message", has_text=text).wait_for()
        tab = lambda name: pg.locator(f'[data-tab="{name}"]').click()
        db = lambda code: pg.evaluate("async () => { " + DB + code + " }")
        chapter = lambda: db("return (await get('books'))[0].chapters[0];")
        seen = lambda text: pg.get_by_text(text).last.wait_for()

        def snap(name):
            nonlocal shot
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), name + " scrolls sideways"
            if SHOTS:
                shot += 1
                pg.wait_for_timeout(450)
                pg.screenshot(path=str(SHOTS / f"{shot:02}-{name}.png"))

        def until(ready, what):
            for _ in range(120):
                if ready():
                    return
                pg.wait_for_timeout(50)
            raise AssertionError(what + ". The app says: " + pg.locator("#message").text_content())

        pg.goto(home)
        pg.get_by_role("button", name="Start a book").wait_for()
        assert pg.evaluate(WORDS) == "ok"
        tap("Settings")
        row("^Voices")
        row("^NanoGPT")
        pg.get_by_label("Your NanoGPT key").fill(NANO_KEY)
        tap("Save")
        pg.locator("dialog").last.get_by_role("button", name=re.compile("seed-tts|Seed", re.I)).first.click()
        pg.get_by_role("button", name=re.compile("^Voices ?.*NanoGPT")).wait_for()
        tap("Close")
        db("""const c = {id: 'c', name: 'One', source: %s, rows: []}, C = await import('./core.js'); c.rows = C.split(c.source);
            await put('books', 'b', {id: 'b', title: 'Signs', author: '', roles: [{name: 'Narrator', notes: '', voice_id: null}], pronunciation: {}, chapters: [c], opened: 1});
            await put('kv', 'keep', {mode: 'downloads', takes: [], files: {}, sounds: {}});""" % json.dumps(TEXT))
        pg.reload()
        pg.locator(".shelf button").first.click()
        row("^One")

        # A chat app takes the same steps in the same order as a writer model.
        def chat(do=answer):
            steps = []
            while pg.locator("dialog[open]").count():
                before = pg.locator("dialog .soft").first.inner_text()
                tap("Copy the request")
                pg.get_by_role("button", name="Copied ✓").wait_for()
                kind, reply = do(pg.evaluate("navigator.clipboard.readText()"))
                steps.append(kind)
                if len(steps) == 2:
                    snap("chat-step")
                pg.get_by_placeholder("Paste the whole reply here").fill(reply)
                pg.get_by_role("button", name=re.compile("^Use reply")).click()
                # Read in one go, as the sheet closes after the last step.
                until(lambda: pg.locator("dialog .soft").all_inner_texts()[:1] != [before], "The reply was not taken: " + str(pg.locator("dialog .bad").all_text_contents()))
            return steps

        tap("Set it up another way")
        row("^Use a chat app")
        assert chat() == ["cast", "words", "who", "voices", "direct"]
        message("Script ready.")
        c, roles = chapter(), db("return (await get('books'))[0].roles;")
        assert {r["name"]: r["voice_id"] for r in roles} == {"Narrator": "dean_en", "Ann": "joanne_en", "Bo": "adrian_en"}
        assert c["voiceModel"]["name"] and "chat" not in c
        # A copy of work without any recording goes to Downloads too.
        until(lambda: len(files) == 1, "The script was not saved")
        with zipfile.ZipFile(files[0].path()) as z:
            assert "Read it plainly." in z.read("Audiobook Studio backup/books.json").decode()

        # Starting over in a chat app keeps the version before, also when you leave in the middle.
        def redo():
            tap("More")
            row("^Use a chat app")
            row("^Direct the script")
        redo()
        row("^Only the performance")
        louder = lambda prompt: ("direct", answer(prompt)[1].replace("plainly", "loudly"))
        assert chat(louder) == ["direct"]
        message("Script ready.")
        speech = lambda: [r["instructions"] for r in chapter()["rows"] if "id" in r]
        assert set(speech()) == {"Read it loudly."}
        tap("Undo")
        message("The other version of the script is back.")
        assert set(speech()) == {"Read it plainly."}
        half = lambda prompt: ("direct", louder(prompt)[1].split("\n", 1)[1])
        redo()
        row("^Only the performance")
        chat(half)
        message("1 line still to direct.")
        redo()
        snap("chat-carry-on")
        row("^Carry on")
        chat(louder)
        message("Script ready.")
        assert set(speech()) == {"Read it loudly."} and {r["instructions"] for r in chapter()["redone"]} == {"Read it plainly."}

        # The sign is read aloud.
        tab("script")
        assert pg.locator(".line", has_text="[keep out]").count() == 1 and not pg.locator(".cue").count()

        # An answer that never arrives may have been paid for, so nobody is charged again without being told.
        pg.locator(".line", has_text="keep out").click()
        fake.lose = 1
        bought = len(fake.nano_takes)
        tap("Record this line")
        message("0 recorded, 1 had a problem")
        assert len(fake.nano_takes) == bought + 1 and fake.nano_takes[-1]["input"] == "The sign read keep out in red."
        pg.reload()
        pg.locator(".line", has_text="keep out").click()
        tap("Record this line")
        seen("the answer never arrived")
        snap("sent-before")
        tap("Cancel")
        message("Nothing was bought.")
        assert len(fake.nano_takes) == bought + 1
        pg.locator(".line", has_text="keep out").click()
        tap("Record this line")
        tap("Record")
        until(lambda: len(db("return await keys('audio');")) == 1, "The line was not recorded")
        assert db("return await keys('jobs');") == []
        pg.get_by_role("button", name="Record again").wait_for()
        pg.keyboard.press("Escape")

        # Audio that was made and paid for is only downloaded again.
        fake.link, fake.broken = True, 1
        pg.locator(".line", has_text="Stay back").click()
        tap("Record this line")
        message("0 recorded, 1 had a problem")
        bought = len(fake.nano_takes)
        # A busy server does not mean that the audio is gone.
        fake.busy = 99
        pg.locator(".line", has_text="Stay back").click()
        tap("Record this line")
        for _ in range(4):
            if any("Rate limit" in (r.get("error") or "") for r in chapter()["rows"]):
                break
            pg.wait_for_timeout(5000)
        else:
            raise AssertionError("The busy server was not reported")
        pg.keyboard.press("Escape")
        assert any("link" in j for j in db("return await get('jobs');")), "The link to paid audio is kept"
        fake.busy = 0
        pg.locator(".line", has_text="Stay back").click()
        tap("Record this line")
        until(lambda: len(db("return await keys('audio');")) == 2, "The finished audio was not fetched")
        assert len(fake.nano_takes) == bought, "Nothing is bought twice"
        fake.link = False
        pg.get_by_role("button", name="Record again").wait_for()
        pg.keyboard.press("Escape")

        # A change by hand is not in Downloads yet, and the app does not say that it is.
        pg.locator(".line", has_text="Why?").click()
        pg.get_by_label("How to say it").fill("Dry.")
        tap("Close")
        tap("More")
        row("^Settings")
        row("^Automatic saving is on")
        seen("Your latest changes are not in Downloads yet.")
        snap("not-yet-saved")
        had = len(files)
        row("^Save now")
        message("Everything was sent to Downloads just now.")
        until(lambda: len(files) == had + 1, "The change was not saved")
        for _ in range(pg.locator("dialog[open]").count()):
            tap("Close")

        # A favorite is part of the copy too.
        db("const s = await get('kv', 'settings'); s.stars = ['some voice']; await put('kv', 'settings', s);")
        pg.reload()
        tap("More")
        row("^Settings")
        pg.get_by_role("button", name=re.compile("^Automatic saving is on ?Your latest changes are not in Downloads yet")).wait_for()
        tap("Close")

        # A recording from before brackets were read aloud stays with its line, and the app says which one to hear again.
        db("""const [b] = await get('books'), C = await import('./core.js'), P = await import('./providers.js'), s = await get('kv', 'settings'), r = b.chapters[0].rows[0];
            C.knowTags(C.parseTags(await (await fetch('tags-seed.md')).text()));
            const t = d.transaction(['audio', 'kv'], 'readwrite'), now = P.takeKey(s.voice, b, r), old = P.olderKeys(s.voice, b, r)[0].key, q = t.objectStore('audio').get(now);
            q.onsuccess = () => { t.objectStore('audio').put(q.result, old); t.objectStore('audio').delete(now); t.objectStore('kv').delete('adopted'); };
            await new Promise(ok => { t.oncomplete = ok; });""")
        pg.reload()
        tap("1 to check")
        seen("“keep out” may be missing from the recording")
        snap("bracket-note")
        tap("Close")
        assert pg.get_by_role("button", name="Play this line").count() == 2

        # The same goes for one from before its voice model got tags.
        keep = db("return [await get('books'), await get('kv', 'settings')];")
        db("""const [b] = await get('books'), C = await import('./core.js'), P = await import('./providers.js'), s = await get('kv', 'settings'), c = b.chapters[0];
            C.knowTags(C.parseTags(await (await fetch('tags-seed.md')).text()));
            s.voice.model = 'Elevenlabs-V3'; c.notes = []; c.rows[0].text = '[sighs]' + c.rows[0].source;
            const old = P.plainKey(s.voice, b, c.rows[0]), any = (await get('audio'))[0];
            if (!old) throw Error('This line has no older key');
            await put('audio', old, any); await put('books', 'b', b); await put('kv', 'settings', s); await put('kv', 'adopted', []);""")
        pg.reload()
        tap("1 to check")
        seen("“keep out” may be missing from the recording")
        tap("Close")
        # A voice model that got its own tags later keeps what was recorded and bought before.
        db("""const [b] = await get('books'), C = await import('./core.js'), P = await import('./providers.js'), s = await get('kv', 'settings'), rows = C.speeches(b.chapters[0].rows);
            C.knowTags(C.parseTags(await (await fetch('tags-seed.md')).text()));
            s.voice.model = 'heygen/heygen-voice'; b.chapters[0].notes = [];
            for (const r of rows) { r.text = '[whispering]' + C.unquote(r.source).replace(/[[\]]/g, ''); delete r.takes; }
            rows[0].source = rows[0].source.replace(/[[\]]/g, '');
            const old = r => { const k = P.olderKeys(s.voice, b, r).map(x => x.key); if (k.length !== 1 || !k[0].includes('[whispering]')) throw Error(k.join()); return k[0]; };
            const any = (await get('audio'))[0]; for (const k of await keys('audio')) await new Promise(ok => { const t = d.transaction('audio', 'readwrite'); t.objectStore('audio').delete(k); t.oncomplete = ok; });
            await put('audio', old(rows[0]), any); await put('jobs', old(rows[1]), {sent: 1});
            // An audition by a voice nobody has, and a submission by another that was cut off before its answer.
            const by = voice => ({...b, roles: b.roles.map(x => ({...x, voice_id: voice}))}), past = voice => P.olderKeys(s.voice, by(voice), rows[0])[0].key;
            await put('audio', past('tried'), any); await put('jobs', past('cut'), {pending: true, idem: 'first', at: 1});
            await put('books', 'b', b); await put('kv', 'settings', s);""")
        pg.reload()
        pg.get_by_role("button", name="Play this line").first.wait_for()
        assert pg.get_by_role("button", name="Play this line").count() == 1
        assert db("""const [b] = await get('books'), P = await import('./providers.js'), C = await import('./core.js'), s = await get('kv', 'settings'), r = C.speeches(b.chapters[0].rows)[0];
            C.knowTags(C.parseTags(await (await fetch('tags-seed.md')).text()));
            const key = voice => P.takeKey(s.voice, {...b, roles: b.roles.map(x => ({...x, voice_id: voice}))}, r), job = await get('jobs', key('cut'));
            return [(await keys('audio')).includes(key('tried')), job?.pending, job?.idem, /whispering/.test(job?.req?.input)];""") == [True, True, "first", True]
        pg.locator(".line", has_text="Stay back").click()
        tap("Record this line")
        seen("the answer never arrived")
        tap("Cancel")
        pg.keyboard.press("Escape")
        # Without a voice model, a chat app would cast and tag for nobody, so the app asks for one first.
        db("const s = await get('kv', 'settings'), P = await import('./providers.js'); s.voice = P.NONE.voice; await put('kv', 'settings', s);")
        pg.reload()
        tap("More")
        row("^Use a chat app")
        row("^Find characters")
        pg.locator("dialog").last.get_by_role("button", name=re.compile("NanoGPT")).first.wait_for()
        assert not pg.get_by_role("button", name="Copy the request").count()
        db("return Promise.all([put('books', 'b', %s), put('kv', 'settings', %s)]);" % (json.dumps(keep[0][0]), json.dumps(keep[1])))

        # Larger text from the phone's settings reaches every screen, and nothing falls off the side.
        ctx2 = b.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2 if SHOTS else 1, is_mobile=True, has_touch=True, service_workers="block", color_scheme=os.getenv("SCHEME", "light"))
        whole = db("return [await get('books'), await get('kv', 'settings')];")
        ctx2.route(re.compile("^https://"), fake)
        pg.close()
        pg = ctx2.new_page()
        pg.set_default_timeout(6000)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        big = lambda: ctx2.new_cdp_session(pg).send("Page.setFontSizes", {"fontSizes": {"standard": 26, "fixed": 22}})
        pg.goto(home)
        pg.get_by_role("button", name="Start a book").wait_for()
        big()
        assert pg.evaluate("parseFloat(getComputedStyle(document.body).fontSize)") == 26
        snap("large-welcome")
        pg.evaluate("async ([books, settings]) => { " + DB + " await put('books', 'b', books[0]); await put('kv', 'settings', settings); }", whole)
        pg.reload()
        snap("large-library")
        pg.locator(".shelf button").first.click()
        row("^One")
        for name in ["cast", "script", "sounds", "listen"]:
            tab(name)
            pg.wait_for_timeout(150)
            snap("large-" + name)
            # Every label on a button fits inside it.
            cut = pg.evaluate("[...document.querySelectorAll('button:not(.icon,.face)')].filter(e => e.offsetParent && !e.closest('#mini,#job') && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)).map(e => e.className + ': ' + e.textContent.slice(0, 60))")
            assert not cut, f"{name}: {cut}"
        tab("script")
        pg.locator(".line").first.click()
        snap("large-line")
        tap("Close")
        tap("More")
        row("^Settings")
        snap("large-settings")
        assert not errors, errors
        b.close()
        server.shutdown()
    print("PASS. Words, money, copies and text size hold. No paid calls.")


if __name__ == "__main__":
    main()
