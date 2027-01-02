"""Whole books, listening, sounds and safe keeping in Chromium. Every provider is simulated. Run: python tests/library.py [screenshot folder]"""
import functools, http.server, io, json, os, re, subprocess, sys, tempfile, threading, zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from app import KEY, Fake, Quiet, build_app

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None

PAGE = '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>{}</body></html>'


def epub(cover, locked=False):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>')
        if locked:
            z.writestr("META-INF/encryption.xml", '<encryption xmlns:e="http://www.w3.org/2001/04/xmlenc#"><e:EncryptedData><e:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></e:EncryptedData></encryption>')
        z.writestr("OPS/book.opf", """<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>The Lamp Room</dc:title><dc:creator>M. Quill</dc:creator></metadata>
<manifest><item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c" href="c.png" media-type="image/png" properties="cover-image"/>
<item id="r" href="t/rights.xhtml" media-type="application/xhtml+xml"/><item id="a" href="t/one%20two.xhtml" media-type="application/xhtml+xml"/><item id="b" href="t/three.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="r"/><itemref idref="a"/><itemref idref="b"/></spine></package>""")
        z.writestr("OPS/nav.xhtml", PAGE.format("""<nav epub:type="toc"><ol><li><a href="t/rights.xhtml">Copyright</a></li><li><a href="t/one%20two.xhtml">Part One</a><ol>
<li><a href="t/one%20two.xhtml#c1">The Stair</a></li><li><a href="t/one%20two.xhtml#c2">The Glass</a></li></ol></li><li><a href="t/three.xhtml">The Sea</a></li></ol></nav>"""))
        z.writestr("OPS/t/rights.xhtml", PAGE.format("<p>All rights reserved.</p>"))
        z.writestr("OPS/t/one two.xhtml", PAGE.format("""<h1>Part One</h1><section id="c1"><h2>The Stair</h2><p>She climbed the <i>old</i> stair&#160;slowly.<a epub:type="noteref" href="#n">1</a></p><p>It creaked.</p><hr/>
<p>Night came.</p></section><section id="c2"><h2>The Glass</h2><p>The glass was cold.<br/>It hummed.</p></section>"""))
        z.writestr("OPS/t/three.xhtml", PAGE.format("<h2>The Sea</h2><p>The sea was loud.</p><p>* * *</p><p>Then it was not.</p>"))
        z.writestr("OPS/c.png", cover)
    return b.getvalue()


def docx():
    para = lambda text, style="": f'<w:p>{f"""<w:pPr><w:pStyle w:val="{style}"/></w:pPr>""" if style else ""}<w:r><w:t>{text}</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>'
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/styles.xml", '<w:styles xmlns:w="urn:w"><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style></w:styles>')
        z.writestr("word/document.xml", '<w:document xmlns:w="urn:w"><w:body>' + para("First", "berschrift1") + para("One word.") + para("Second", "berschrift1") + para("Two words.") + "</w:body></w:document>")
    return b.getvalue()


CHECKS = r"""async ([epub, locked, docx]) => {
  const I = await import('./import.js'), Z = await import('./zip.js'), B = await import('./beds.js'), P = await import('./providers.js');
  const same = (a, b) => { a = JSON.stringify(a); b = JSON.stringify(b); if (a !== b) throw Error(a + ' should be ' + b); };
  const file = (x, name) => new File([typeof x === 'string' && !name.endsWith('txt') ? Uint8Array.from(atob(x), c => c.charCodeAt(0)) : x], name);
  const book = await I.readBook(file(epub, 'x.epub'));
  same([book.title, book.author, book.picture.type], ['The Lamp Room', 'M. Quill', 'image/png']);
  same(book.chapters.map(c => [c.name, c.text, c.extra]), [['Copyright', 'All rights reserved.', true],
    ['The Stair', 'Part One\n\nThe Stair\n\nShe climbed the old stair slowly.\n\nIt creaked.\n\n*\n\nNight came.', false], ['The Glass', 'The Glass\n\nThe glass was cold.\n\nIt hummed.', false], ['The Sea', 'The Sea\n\nThe sea was loud.\n\n*\n\nThen it was not.', false]]);
  let error = ''; try { await I.readBook(file(locked, 'x.epub')); } catch (e) { error = e.message; }
  same(error, 'This book is copy protected, so other apps cannot read it.');
  same((await I.readBook(file(docx, 'My_doc.docx'))).chapters.map(c => [c.name, c.text]), [['First', 'First\n\nOne word.'], ['Second', 'Second\n\nTwo words.']]);
  const text = 'My Book\n\nContents\n\nChapter 1\n\nChapter 2\n\nEpilogue\n\nChapter 1\nThe Start\n\nPart of him wanted to go.\n\nPart two of the plan failed.\n\nChapter 2: Later\n\nIt ended.\n\nEpilogue\n\nDone.';
  const parts = I.splitText(text);
  same(parts.map(c => [c.name, c.extra]), [['Opening pages', true], ['Contents', true], ['Chapter 1', false], ['Chapter 2: Later', false], ['Epilogue', false]]);
  same(parts.map(c => c.text).join(' ').split(/\s+/), text.split(/\s+/));
  same(I.splitText('# Title\n\n## One\n\nA.\n\n## Two\n\nB.').map(c => [c.name, c.text]), [['Opening pages', 'Title'], ['One', 'One\n\nA.'], ['Two', 'Two\n\nB.']]);
  same(I.splitText('Just a story.\n\nNothing else.').length, 1);
  const back = await Z.unzip(await Z.zip([{name: 'a/é.txt', load: async () => new Blob(['hello'])}, {name: 'b', load: async () => new Blob([])}]));
  same([[...back.keys()], await (await back.get('a/é.txt')()).text()], [['a/é.txt', 'b'], 'hello']);
  // Every sound is audible, never clips and repeats without a jump.
  for (const k of Object.keys(B.BEDS)) {
    const x = B.bed(k), rms = Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);
    let step = 0; for (let i = 1; i < 48000; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
    if (!(Math.abs(rms - .114) < .001) || x.some(v => !(Math.abs(v) < 3)) || Math.abs(x[0] - x.at(-1)) > step * 1.5 + .01) throw Error(`${k} ${rms} ${step} ${x[0] - x.at(-1)}`);
  }
  for (const k of Object.keys(B.EFFECTS)) { const x = B.effect(k); const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0); if (!(top > .5 && top < .71)) throw Error(k + top); }
  // The shared catalog answers in its own words. Only models that can make a sound from a description alone are offered.
  const real = globalThis.fetch, list = [
    {id: 'elevenlabs/sound-effects/v3', name: 'ElevenLabs Sound Effects V3', category: 'audio_sfx', capabilities: {text_to_audio: true}, pricing: {per_second: .002}, supported_parameters: {min_duration: .5, max_duration: 30, duration_seconds: {}, loop: {}, prompt_influence: {}}},
    {id: 'mirelo/sfx', name: 'Mirelo', category: 'audio_sfx', capabilities: {text_to_audio: true}, pricing: {per_second: .01}, supported_parameters: {min_duration: 1, max_duration: 60, num_samples: {}}},
    {id: 'bytedance/seed-audio-1.0', name: 'Seed Audio', category: 'audio_sfx', capabilities: {text_to_audio: true}, pricing: {per_generation: .3}, supported_parameters: {}},
    {id: 'x/music', name: 'Music', category: 'audio_music', capabilities: {text_to_music: true}, pricing: {per_billing_interval: .5, billing_interval_seconds: 60}, supported_parameters: {min_duration: 3, max_duration: 300}},
    {id: 'x/cover-song', category: 'audio_music', capabilities: {text_to_music: true}, pricing: {per_generation: 1}}, {id: 'x/needs', category: 'audio_music', capabilities: {text_to_music: true}, pricing: {}, supported_parameters: {required: ['prompt', 'lyrics']}}, {id: 'x/tts', capabilities: {text_to_speech: true}, pricing: {}}];
  globalThis.fetch = async () => new Response(JSON.stringify({data: list}), {headers: {'content-type': 'application/json'}});
  const nano = {type: 'nano', base: P.SOUNDS.nano[1]}, of = model => P.describeSound({...nano, model}, 'k');
  same((await P.soundModels(nano, 'k')).map(m => [m.name, m.cost, m.makes]), [['ElevenLabs Sound Effects V3', '$0.12 a minute', 'Effects and backgrounds'], ['Mirelo', '$0.60 a minute', 'Effects and backgrounds'], ['Seed Audio', '$0.30 each', 'Effects and backgrounds'], ['Music', '$0.50 a minute', 'Music']]);
  const eleven = await of('elevenlabs/sound-effects/v3'), seed = await of('bytedance/seed-audio-1.0'), music = await of('x/music');
  same(P.soundRequest(eleven, 'A latch. ', true, .5, .6), {model: 'elevenlabs/sound-effects/v3', input: 'A latch. Close and clear, no speech.', duration: .5, duration_seconds: .5, loop: false, prompt_influence: .6});
  same(P.soundRequest(await of('mirelo/sfx'), 'Rain', false, 30).num_samples, 1);
  same(P.soundRequest(seed, 'A bell. ', true, 3).input.startsWith('[0.0s:3.0s] A single sound effect that starts right away: A bell. Nobody'), true);
  same(P.soundRequest(music, 'Slow strings', false, 30), {model: 'x/music', input: 'Slow strings. Instrumental background music, even in volume, no vocals.', duration: 30});
  if (P.soundRequest({...eleven, chars: 450}, 'x'.repeat(400), false, 30).input.length > 450) throw Error('Longer than the model takes');
  same([P.soundLengths(eleven, false), P.usualLength(eleven, false), P.usualLength(seed, true), P.soundLengths({}, true)], [[10, 15, 20, 30], 30, 3, []]);
  same([P.soundCost(music, 30), P.soundCost(music, 61)], [.5, 1]);
  let left = ''; try { await of('gone/model'); } catch (e) { left = e.message; }
  same(left, 'NanoGPT no longer offers this sound model. Choose another one.');
  globalThis.fetch = real;
  same(P.soundCost({each: .3}, 45), .3);
  same(P.soundCost({second: .002}, .5), .002);
  same(P.scoreOf('TEE/gemma4-31b:thinking', {gemma431b: [30, 1]}), [30, 1]);
  same(P.scoreOf('mistral/5-flash/chat', {gemini35flash: [40, 1], mistral5flash: [37, 1]}), [37, 1]);
  same(P.scoreOf('gemma-4-31b-it-fabled', {gemma431b: [30, 1]}), null);
  same(P.chatCost({prompt_tokens: 1e6, completion_tokens: 1e5}, {sent: 1, received: 5}), 1.5);
  same(P.chatCost({prompt_tokens: 1e6, cost: .3}, {plan: true}), .3);
  same(P.chatCost({prompt_tokens: 1e6}, {plan: true}), 0);
  same(P.chatCost({prompt_tokens: 1e6, cost: .3, currency: 'XNO'}, {sent: 1, received: 5}), 1);
  same(P.chatCost(null, {sent: 1, received: 5}), null);
  same(P.chatCost({}, {sent: 1, received: 5}), null);
  same(P.chatCost({prompt_tokens: 1}, null), null);
  return 'ok';
}"""

DB = """const d = await new Promise(r => { const q = indexedDB.open('seed-audiobook'); q.onsuccess = () => r(q.result); });
  const all = s => new Promise(r => { const o = d.transaction(s).objectStore(s), k = o.getAllKeys(), v = o.getAll(); v.onsuccess = () => r(k.result.map((x, i) => [x, v.result[i]])); });"""
SNAPSHOT = "async () => { " + DB + """ return {books: Object.fromEntries(await all('books')), audio: (await all('audio')).map(x => x[0]), places: Object.fromEntries(await all('kv')).places, settings: Object.fromEntries(await all('kv')).settings}; }"""
# A file the app moves away while this looks is simply not there any more.
FILES = """async name => { const out = {}, walk = async (dir, at) => { for await (const f of dir.values()) if (f.kind === 'directory') await walk(f, at + f.name + '/'); else try { out[at + f.name] = (await f.getFile()).size; } catch (e) { if (e.name !== 'NotFoundError') throw e; } };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(name, {create: true}), ''); return out; }"""


def main():
    import base64
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        tmp = Path(tmp)
        site = tmp / "site"
        build_app.build(site)
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None, args=["--autoplay-policy=no-user-gesture-required"])
        ctx = b.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2 if SHOTS else 1, is_mobile=True, has_touch=True, accept_downloads=True, color_scheme=os.getenv("SCHEME", "light"))
        fake, errors = Fake(), []
        fake.fail = fake.lose = False
        ctx.route(re.compile("^https://"), fake)
        # The folder picker cannot be driven from a test, so it answers with a folder inside the browser.
        ctx.add_init_script("window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks', {create: true});")
        pg = ctx.new_page()
        pg.set_default_timeout(6000)
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Content Security" in m.text else None)
        shot = 0

        def snap(name):
            nonlocal shot
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), name + " scrolls sideways"
            small = pg.evaluate("""[...document.querySelectorAll('button,.button,select')].filter(e => e.offsetParent && !e.closest('[inert]'))
                .filter(e => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map(e => e.ariaLabel || e.textContent)""")
            assert not small, f"{name} has small tap targets: {small}"
            if SHOTS:
                shot += 1
                pg.wait_for_timeout(450)
                pg.screenshot(path=str(SHOTS / f"{shot:02}-{name}.png"))

        tap = lambda name: pg.get_by_role("button", name=name, exact=True).last.click()
        row = lambda text: pg.get_by_role("button", name=re.compile(text)).last.click()
        heading = lambda text: pg.get_by_role("heading", name=text, exact=True).wait_for()
        tab = lambda name: pg.locator(f'[data-tab="{name}"]').click()
        message = lambda text: pg.locator("#message", has_text=text).wait_for()
        state = lambda: pg.evaluate(SNAPSHOT)

        def until(ready, what=""):
            for _ in range(160):
                if ready():
                    return
                pg.wait_for_timeout(50)
            raise AssertionError(what or pg.locator("body").inner_text()[:600])

        pg.goto(f"http://localhost:{server.server_port}/")
        heading("Your story, performed by a full cast")
        art = base64.b64decode(pg.evaluate("""() => { const c = document.createElement('canvas'); c.width = 60; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#c03020'; g.fillRect(0, 0, 60, 90); return c.toDataURL().split(',')[1]; }"""))
        enc = lambda x: base64.b64encode(x).decode()
        assert pg.evaluate(CHECKS, [enc(epub(art)), enc(epub(art, True)), enc(docx())]) == "ok"

        # A whole EPUB becomes a book. Pages nobody reads aloud start unticked.
        tap("Start a book")
        pg.locator("input[type=file]").set_input_files({"name": "lamp.epub", "mimeType": "application/epub+zip", "buffer": epub(art)})
        heading("The Lamp Room")
        assert not pg.get_by_label("Copyright").is_checked() and pg.get_by_label("The Stair").is_checked()
        snap("import")
        tap("Add 3 chapters")
        message("3 chapters added. Open one to prepare it.")
        book = next(iter(state()["books"].values()))
        assert book["author"] == "M. Quill" and book["picture"].startswith("data:image/jpeg") and (book["hue"] < 50 or book["hue"] > 340), book["hue"]
        snap("book")

        # Directing is covered elsewhere, so the chapters are given a script here.
        pg.evaluate("async () => { " + DB + """ const [[id, b]] = await all('books'); b.roles = [{name: 'Narrator', notes: 'Calm.', voice_id: 'joanne'}, {name: 'Sea', notes: 'Vast.', voice_id: 'bruce'}];
            for (const c of b.chapters) { c.cast = c.words = true; for (const r of c.rows) if (!r.break) Object.assign(r, {role: /sea|glass/i.test(r.source) ? 'Sea' : 'Narrator', instructions: 'Softly.'}); }
            const P = await import('./providers.js'), s = Object.fromEntries(await all('kv')).settings;
            const t = d.transaction(['books', 'kv'], 'readwrite'); t.objectStore('books').put(b, id); t.objectStore('kv').put({...s, ...structuredClone(P.FIRST)}, 'settings'); await new Promise(r => { t.oncomplete = r; }); }""")
        pg.reload()
        for i, name in enumerate(["The Stair", "The Glass"]):
            pg.get_by_role("button", name=re.compile(f"^{name}")).click()
            tab("script")
            tap("Record the chapter")
            if not i:
                pg.get_by_label("Your SpicyAPI key").fill(KEY)
                tap("Save")
            pg.locator(".wave").wait_for()
            tap("Back")
            heading("The Lamp Room")
        assert state()["books"][book["id"]]["spent"]["takes"] == 8

        # The book page offers to play. Once it does, the small player takes that place, so the two never stack.
        # A finished recording starts by itself, so the player is already here.
        pg.get_by_role("button", name="Stop listening").click()
        assert pg.locator("#mini").is_hidden()
        snap("book-ready")
        pg.locator("#action", has_text="The ").click()
        pg.locator('.go[aria-label="Pause"]').wait_for()
        tap("Back")
        heading("The Lamp Room")
        pg.locator("#mini").wait_for()
        assert pg.locator("#action").is_hidden()
        snap("mini")
        # Next to a chapter's main button it becomes one round button.
        pg.get_by_role("button", name=re.compile("^The Glass")).click()
        pg.locator('.go[aria-label="Pause"]').wait_for()  # Coming back does not interrupt it.
        tab("cast")
        heading("Meet your cast")
        pg.locator("#mini.tiny .play").click()
        a, b2 = pg.locator("#mini").bounding_box(), pg.locator("#action").bounding_box()
        assert abs(a["y"] - b2["y"]) < 2 and a["x"] + a["width"] <= b2["x"], (a, b2)
        snap("mini-tiny")
        tap("Back")
        heading("The Lamp Room")
        pg.get_by_role("button", name="Stop listening").click()
        assert pg.locator("#mini").is_hidden() and pg.locator("#action").is_visible()
        pg.get_by_role("button", name=re.compile("^The Stair")).click()
        pg.locator(".wave").wait_for()
        pg.get_by_label("Position").fill("5")
        until(lambda: 4.9 < next(v for k, v in state()["places"].items() if "t" in v and v["t"])["t"] < 5.6)
        tap("Speed")
        row("^2×")
        until(lambda: state()["settings"].get("speed") == 2)
        pg.reload()
        pg.locator(".wave").wait_for()
        until(lambda: 4.9 < float(pg.get_by_label("Position").input_value()) < 5.6, "The place was not kept")
        assert pg.get_by_role("button", name="Speed").text_content() == "2×"
        snap("player")

        # Reading along marks the line being spoken, and a tap jumps to another.
        pg.locator(".now").click()
        pg.locator(".reading").wait_for()
        pg.locator(".line[aria-current]", has_text="It creaked.").wait_for()
        pg.locator(".line", has_text="She climbed").click()
        pg.locator(".line[aria-current]", has_text="She climbed").wait_for()
        pg.locator('#mini .play[aria-label="Pause"]').wait_for()
        snap("read")
        # At the end the next finished chapter starts by itself, and the page follows.
        pg.evaluate("document.querySelector('.reading .line:last-of-type')")
        pg.locator(".line", has_text="Night came.").click()
        pg.locator(".line[aria-current]", has_text="The Glass").wait_for(timeout=9000)
        assert pg.locator("#title").text_content() == "The Glass"
        tap("Back")
        pg.locator(".wave").wait_for()
        tap("Sleep timer")
        snap("sleep")
        row("^At the end of this chapter")
        pg.get_by_text("Stops after this chapter").wait_for()
        tap("Back")
        heading("The Lamp Room")
        pg.get_by_text("Finished").first.wait_for()

        # Sounds have their own tab. A background for the chapter, another for one scene, and an effect after one line.
        pg.get_by_role("button", name=re.compile("^The Stair")).click()
        pg.locator(".wave").wait_for()
        tab("sounds")
        heading("Sounds")
        snap("sounds-empty")
        row("^Whole chapter")
        row("^Rain")
        until(lambda: not pg.locator("dialog [role=status]").first.text_content())
        snap("sound")
        tap("Use Rain")
        row("^Scene 2")
        row("^Sea")
        tap("Use Sea")
        pg.get_by_role("button", name=re.compile("^Whole chapter ?Rain")).wait_for()
        pg.get_by_role("button", name=re.compile("^Scene 2 ?Sea")).wait_for()
        tap("Hear Sea")
        pg.locator(".take.playing").wait_for()
        tab("script")
        snap("script")
        pg.locator(".line", has_text="It creaked.").click()
        snap("line")
        row("^Sound after this line")
        row("^Knock on a door")
        tap("Use Knock on a door")
        pg.locator(".line", has_text="It creaked.").locator(".sound").wait_for()
        assert pg.locator(".cue.under").all_inner_texts() == ["Rain", "Sea"]
        snap("script-sounds")
        tab("sounds")
        row("^Knock on a door ?After")
        tap("Close")
        # The same effect can be added from here, starting with the line.
        row("^Add an effect")
        heading("After which line?")
        pg.locator("dialog .item", has_text="Night came.").click()
        heading("Sound after this line")
        tap("Close")
        snap("sounds")
        calls = len(fake.calls)
        tap("Listen")
        pg.locator(".wave").wait_for()
        assert len(fake.calls) == calls
        tap("Save or share")
        with pg.expect_download() as d:
            row("^Save MP3")
        d.value.save_as(tmp / "one.mp3")
        info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", tmp / "one.mp3"], capture_output=True, check=True).stdout)
        assert {k: info["format"]["tags"][k] for k in ("title", "album", "artist", "track")} == {"title": "The Stair", "album": "The Lamp Room", "artist": "M. Quill", "track": "1/3"}
        assert any(s["codec_type"] == "video" for s in info["streams"]), "The cover is missing"

        # Filters and quick playback in the script.
        tab("script")
        tap("Tools")
        pg.get_by_role("heading", name="Script tools").wait_for()
        tap("Close")
        pg.get_by_label("Play this line").first.click()
        pg.locator(".hear.playing").wait_for()

        # A sound made from a description. A lost reply never buys it twice, and closing the sheet keeps the words.
        tab("sounds")
        row("^Whole chapter")
        tap("Make a new one")
        # No sound model is chosen for you. The first one is picked right here, from the same list as everywhere.
        row("^Choose a sound model")
        pg.get_by_role("heading", name="Sounds").last.wait_for()
        row("^SpicyAPI")
        pg.get_by_role("button", name=re.compile("^ElevenLabs.*0.22 a minute")).wait_for() if pg.get_by_role("button", name=re.compile("^ElevenLabs.*0.22 a minute")).count() else pg.locator("dialog .cost").first.wait_for(state="attached")
        snap("sound-models")
        pg.locator("dialog").last.locator(".item", has_text=re.compile("Sound Effects|lab", re.I)).click()
        until(lambda: pg.get_by_role("button", name="Make it", exact=True).is_enabled(), "The model is not ready")
        assert pg.get_by_label("Length").input_value() == "30"
        snap("describe-eleven")
        pg.locator("dialog").last.get_by_role("button", name=re.compile("^ElevenLabs Sound Effects|^Sound Effects V?3|Makes new sounds")).last.click()
        pg.locator("dialog").last.locator(".item", has_text=re.compile("seed.audio.1.5", re.I)).click()
        until(lambda: pg.get_by_role("button", name="Make it", exact=True).is_enabled(), "The model is not ready")
        pg.get_by_label("Length").select_option("15")
        until(lambda: pg.get_by_role("button", name="Make it", exact=True).is_enabled(), "The model is not ready")
        # The wand suggests a sound that fits the scene, or sharpens yours.
        tap("Improve this description")
        pg.get_by_text("Improved.").wait_for()
        assert pg.get_by_label("What it sounds like").input_value().startswith("Wind moaning") and "<scene>" in fake.polish
        snap("sound-wand")
        pg.get_by_label("What it sounds like").fill("Wind in an old lighthouse")
        snap("describe")
        assert not pg.get_by_label("Follows your words").is_visible()
        pg.locator("dialog").last.get_by_label("Close", exact=True).click()
        row("^Whole chapter")
        tap("Make a new one")
        until(lambda: pg.get_by_label("What it sounds like").input_value() == "Wind in an old lighthouse")
        until(lambda: pg.get_by_label("Length").input_value() == "15")
        fake.lose, before = True, len(fake.tasks)
        tap("Make it")
        # The new sound is picked and plays at once.
        pg.get_by_role("button", name="Wind in an old lighthouse", pressed=True).wait_for()
        assert len(fake.tasks) == before + 1
        made = list(fake.tasks.values())[-1]
        assert made["model"] == "bytedance/seed-audio-1.5/text-to-audio" and made["input"]["prompt"].startswith("[0.0s:15.0s] ")
        until(lambda: not pg.locator("dialog .foot [role=status]").text_content())
        snap("made")
        tap("Use Wind in an old lighthouse")
        # Settings has the same choice. A model that makes only music says so when you want an effect.
        tap("More")
        row("^Settings")
        row("^Sounds")
        pg.locator("dialog").last.locator(".item", has_text="Some Music").click()
        pg.get_by_role("button", name=re.compile("^Sounds.*Some Music on SpicyAPI")).wait_for()
        tap("Close")
        row("^Add an effect")
        pg.locator("dialog .item", has_text="Night came.").click()
        tap("Make a new one")
        pg.get_by_text("Some Music makes music only. Choose another model to make effects.").wait_for()
        snap("music-only")
        pg.locator("dialog").last.get_by_role("button", name=re.compile("^Some Music")).click()
        pg.locator("dialog").last.locator(".item", has_text=re.compile("Sound Effects|lab", re.I)).click()
        until(lambda: pg.get_by_role("button", name="Make it", exact=True).is_enabled(), "The model is not ready")
        tap("Close")

        # AI suggests sounds for the whole chapter, and only the ticked ones are made.
        # What you already have comes first and costs nothing.
        fake.sounds = '{"scene":1,"name":"Windy tower","use":"my1"}\n{"scene":2,"name":"Nothing","use":"my9"}'
        tap("Suggest more with AI")
        tap("Start")
        heading("Suggested sounds")
        assert 'my1: "Wind in an old lighthouse"' in fake.prompts[-1] and "- Effects: " in fake.prompts[-1]
        assert pg.locator("dialog .item").all_inner_texts() == ["Wind in an old lighthouse\nScene 1 · One of your sounds"]
        pg.get_by_text("You already have these.").wait_for()
        snap("own-idea")
        before = len(fake.tasks)
        tap("Add 1 sound")
        message("1 sound added.")
        first = min(next(iter(state()["books"].values()))["chapters"][0]["scenes"].items())[1]
        assert first["name"] == "Wind in an old lighthouse" and first["file"].startswith("sound ") and len(fake.tasks) == before

        ids = {r["source"]: r["id"] for r in next(iter(state()["books"].values()))["chapters"][0]["rows"] if r.get("source")}
        fake.sounds = "\n".join(json.dumps(x) for x in [{"scene": 1, "name": "Rain", "use": "rain"}, {"scene": 2, "name": "Night shore", "make": "Waves on shingle at night."},
                                                        {"scene": 9, "name": "Nowhere", "make": "Lost"}, {"after": ids["She climbed the old stair slowly."], "name": "Slow steps", "make": "Slow steps on wood"},
                                                        {"after": ids["It creaked."], "name": "Stair creaks", "make": "One old wooden stair creaks", "seconds": 2}])
        tap("Suggest more with AI")
        # Guidance is optional. The wand sharpens it, Undo brings your own words back, and it is remembered.
        guide = pg.get_by_label("Guidance for the AI (optional)")
        assert guide.input_value() == ""
        guide.fill("windy, no music")
        tap("Improve this guidance")
        pg.get_by_text("Improved.").wait_for()
        assert "windy, no music" in fake.polish and "choose background sound" in fake.polish and "She climbed the old stair slowly." in fake.polish
        assert guide.input_value() == "Keep the lamp room windy and lonely. No music."
        snap("sound-guidance")
        tap("Undo")
        until(lambda: next(iter(state()["books"].values()))["chapters"][0]["guide"]["sounds"] == "windy, no music")
        tap("Improve this guidance")
        pg.get_by_text("Improved.").wait_for()
        tap("Start")
        heading("Suggested sounds")
        assert "sound designer" in fake.prompts[-1] and "Keep the lamp room windy and lonely." in fake.prompts[-1]
        tap("Ask again")
        assert guide.input_value() == "Keep the lamp room windy and lonely. No music."
        tap("Start")
        heading("Suggested sounds")
        assert pg.locator("dialog label.item").count() == 4
        pg.locator("dialog .item", has_text="Slow steps").click()
        pg.get_by_role("button", name="Add 3 sounds").wait_for()
        snap("ideas")
        before = len(fake.tasks)
        tap("Add 3 sounds")
        message("3 sounds added.")
        assert len(fake.tasks) == before + 2
        assert [(x["model"], x["input"]["duration_seconds"], x["input"]["loop"]) for x in list(fake.tasks.values())[-2:]] == [("elevenlabs/sound-effects-v3/text-to-audio", 30, True), ("elevenlabs/sound-effects-v3/text-to-audio", 2, False)]
        c = next(iter(state()["books"].values()))["chapters"][0]
        # Everything made is easy to find: in the Sounds tab, with effects, and in one list.
        pg.get_by_role("button", name=re.compile("^Stair creaks ?After")).wait_for()
        pg.get_by_role("button", name=re.compile("^Scene 2 ?Night shore")).wait_for()
        snap("chapter-sounds")
        tap("Back")
        tap("Back")
        tab("sounds")
        heading("Your sounds")
        listed = lambda names: until(lambda: pg.locator("#view .item b").all_inner_texts() == names, f"Your sounds should list {names}")
        listed(["Night shore", "Wind in an old lighthouse", "Stair creaks"])
        pg.locator("#view .item", has_text="Night shore").click()
        pg.locator("#view .face.playing").wait_for()
        snap("your-sounds")
        pg.get_by_label("Options for Stair creaks").click()
        row("^Rename")
        pg.get_by_label("Name of the sound").fill("Old stair")
        pg.get_by_label("Name of the sound").press("Enter")
        pg.locator("#view .item", has_text="Old stair").wait_for()
        pg.locator("dialog").wait_for(state="detached")
        assert "ideas" not in c and [r["fx"]["name"] for r in c["rows"] if r.get("fx")] == ["Stair creaks"]
        assert sorted(x.get("name") or x["kind"] for x in c["scenes"].values()) == ["Night shore", "rain"]
        tab("library")
        pg.locator(".shelf button").click()
        row("^The Stair")
        tab("script")

        # Recording a line again keeps the first take, so the two can be compared.
        pg.locator(".line", has_text="Night came.").click()
        tap("Record again")
        heading("Compare takes")
        assert pg.locator(".take").count() == 2
        pg.get_by_role("heading", name="Compare takes").scroll_into_view_if_needed()
        snap("takes")
        tap("Use")
        pg.get_by_text("In use", exact=True).wait_for()
        now = [r for r in state()["books"][book["id"]]["chapters"][0]["rows"] if r.get("source") == "Night came."][0]
        assert now["version"] == 1 and now["takes"][0]["version"] == 2
        audio = len(state()["audio"])
        tap("Keep only the one in use")
        tap("Delete")
        pg.get_by_role("heading", name="Compare takes").wait_for(state="detached")
        assert len(state()["audio"]) == audio - 1
        # Saying no to paying twice leaves the line as it was.
        pg.evaluate("""async () => { const S = await import('./store.js'), P = await import('./providers.js'), v = (await S.get('kv', 'settings')).voice;
            for (const b of await S.all('books')) for (const r of b.chapters.flatMap(c => c.rows)) if (r.source === 'Night came.') for (const version of [2, 3, 4]) { const k = P.takeKey(v, b, {...r, version}); if ((await S.get('jobs', k))?.state !== 'succeeded') await S.put('jobs', k, {sent: Date.now()}); } }""")
        tap("Record again")
        tap("Cancel")
        message("Nothing was bought.")
        assert "takes" not in [r for r in state()["books"][book["id"]]["chapters"][0]["rows"] if r.get("source") == "Night came."][0]

        # The whole book in one file, with a mark at every chapter.
        tap("Back")
        heading("The Lamp Room")
        tap("More")
        snap("menu")
        # The first chapter changed since it was joined, so it is joined again on the way.
        row("^Save the whole book")
        pg.get_by_text("1 chapter not finished yet").wait_for()
        snap("whole")
        with pg.expect_download() as d:
            tap("Save MP3")
        d.value.save_as(tmp / "book.mp3")
        info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_chapters", "-of", "json", tmp / "book.mp3"], capture_output=True, check=True).stdout)
        assert [c["tags"]["title"] for c in info["chapters"]] == ["The Stair", "The Glass"], info
        real = float(subprocess.run(["ffprobe", "-v", "error", "-count_packets", "-select_streams", "a", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", tmp / "book.mp3"], capture_output=True, check=True, text=True).stdout.strip().strip(",")) * .024
        assert abs(float(info["chapters"][-1]["end_time"]) - real) < .1, (info["chapters"], real)
        tap("More")
        row("^What it cost")
        pg.get_by_text("Recordings", exact=True).wait_for()
        snap("cost")
        tap("Close")

        # Whatever changes recorded lines says so first, and there is a way back that costs nothing.
        chapter = lambda: state()["books"][book["id"]]["chapters"][1]
        said = lambda: [(r["role"], r["instructions"], r.get("text"), r["version"]) for r in chapter()["rows"] if not r.get("break")]
        undo = lambda: pg.locator("#undo").click()
        calls = len(fake.tasks)
        pg.get_by_role("button", name=re.compile("^The Glass")).click()
        pg.locator(".wave").wait_for()
        script = said()
        tap("More")
        row("^Direct the script again")
        row("^Only the performance")
        pg.get_by_text("recorded lines would need recording again.").wait_for()
        snap("again")
        tap("Start")
        message("Script ready.")
        assert said() != script
        tab("listen")
        tap("Hear it as it was before")
        heading("Before your changes")
        tap("Play")
        pg.locator("dialog .playing").wait_for()
        snap("before")
        tap("Close")
        tap("More")
        row("^Direct the script again")
        row("^Switch to the version before")
        message("The other version of the script is back.")
        assert said() == script
        pg.locator(".wave").wait_for()
        undo()
        until(lambda: said() != script)
        until(lambda: pg.locator("#undo").is_visible())
        undo()
        until(lambda: said() == script)
        # A renamed character keeps their takes, a removed one can come back, and so can a voice.
        tab("cast")
        pg.get_by_label("Edit Sea").click()
        pg.get_by_label("Name").fill("Ocean")
        tap("Save")
        pg.get_by_role("heading", name="Ocean").wait_for()
        names = {t["role"] for r in chapter()["rows"] for t in r.get("takes", [])} | {x["role"] for x in chapter()["redone"]}
        assert "Ocean" in names and "Sea" not in names, names
        pg.get_by_label("Edit Ocean").click()
        tap("Remove character")
        tap("Remove")
        message("Ocean removed.")
        assert None in [x[0] for x in said()]
        undo()
        pg.get_by_role("heading", name="Ocean").wait_for()
        pg.get_by_label("Edit Ocean").click()
        pg.get_by_label("Name").fill("Sea")
        tap("Save")
        until(lambda: said() == script)
        pg.locator(".role", has_text="Narrator").locator(".voice").click()
        pg.locator("dialog .pair .item", has_text="Harriet").first.click()
        tap("Use Harriet")
        pg.get_by_text("recorded lines would need recording again").wait_for()
        snap("new-voice")
        tap("Change the voice")
        message("Narrator has a new voice.")
        assert state()["books"][book["id"]]["roles"][0]["voice_id"] != "joanne"
        undo()
        until(lambda: state()["books"][book["id"]]["roles"][0]["voice_id"] == "joanne")
        tab("listen")
        pg.locator(".wave").wait_for()
        assert len(fake.tasks) == calls, "Nothing here may buy anything"
        # A divider that an earlier version took for a line becomes a pause when the script is directed again.
        pg.evaluate("async () => { " + DB + """ const [[id, b]] = await all('books'), rows = b.chapters[1].rows;
            rows.splice(-1, 0, {id: 't0999', role: 'Narrator', source: '- - -', instructions: 'Softly.', gap_ms: 170, gain_db: 0, version: 1});
            const t = d.transaction('books', 'readwrite'); t.objectStore('books').put(b, id); await new Promise(r => { t.oncomplete = r; }); }""")
        pg.reload()
        tab("script")
        pg.locator(".line", has_text="- - -").wait_for()
        tap("More")
        row("^Direct the script again")
        row("^Only the performance")
        tap("Start")
        message("Script ready.")
        pg.locator(".break").wait_for()
        snap("divider")
        assert chapter()["rows"][-2] == {"break": "- - -", "gap_ms": 1100} and pg.locator(".line", has_text="- - -").count() == 0
        undo()
        until(lambda: said() == script)
        tab("listen")
        pg.locator(".wave").wait_for()
        assert len(fake.tasks) == calls, "Nothing here may buy anything"
        # Text you have not added yet is kept per book.
        tap("Back")
        row("^Add a chapter")
        pg.get_by_label("Text", exact=True).fill("Half a chapter.")
        tap("Back")
        tap("Back")
        tap("New book")
        pg.get_by_label("Text", exact=True).fill("Another beginning.")
        tap("Back")
        pg.locator(".shelf button").click()
        row("^Add a chapter")
        assert pg.get_by_label("Text", exact=True).input_value() == "Half a chapter."
        tap("Back")
        heading("The Lamp Room")

        # A folder that keeps itself up to date.
        tap("Back")
        pg.get_by_text("Keep your recordings safe").wait_for()
        snap("keep")
        tap("Choose a folder")
        message("Done. New work is saved to “Audiobooks” from now on.")
        files = pg.evaluate(FILES, "Audiobooks")
        takes = [k for k in state()["audio"] if not k.startswith("mix ")]
        assert sum("/Recordings/" in f for f in files) == len(takes)
        assert sum(f.startswith("Your sounds/") for f in files) == 3 and any(f.startswith("Your sounds/Old stair.") for f in files), files
        assert "The Lamp Room/01 The Stair.mp3" in files and "The Lamp Room/02 The Glass.mp3" in files and not any("The Lamp Room/03" in f for f in files), files
        # A new name reaches the folder by itself.
        tab("sounds")
        pg.get_by_label("Options for Old stair").click()
        row("^Rename")
        pg.get_by_label("Name of the sound").fill("Older stair")
        tap("Save")
        until(lambda: any(f.startswith("Your sounds/Older stair.") for f in pg.evaluate(FILES, "Audiobooks")), "The new name did not reach the folder")
        assert not any(f.startswith("Your sounds/Old stair.") for f in pg.evaluate(FILES, "Audiobooks"))
        tab("library")
        pg.locator(".shelf button").click()
        tap("More")
        row("^Arrange")
        grip = pg.get_by_label("Move The Glass")
        grip.focus()
        grip.press("ArrowUp")
        snap("arrange")
        pg.wait_for_timeout(350)
        box, top = grip.bounding_box(), pg.get_by_label("Move The Sea").bounding_box()
        pg.mouse.move(box["x"] + 20, box["y"] + 20)
        pg.mouse.down()
        pg.mouse.move(box["x"] + 20, top["y"] + 45, steps=6)
        pg.wait_for_timeout(120)
        pg.mouse.up()
        tap("Done")
        assert [c["name"] for c in state()["books"][book["id"]]["chapters"]] == ["The Stair", "The Sea", "The Glass"]
        until(lambda: "The Lamp Room/03 The Glass.mp3" in pg.evaluate(FILES, "Audiobooks"), "The folder did not follow the new order")
        assert "The Lamp Room/02 The Glass.mp3" not in pg.evaluate(FILES, "Audiobooks")

        # A save that was already running can hold the order from before. The next one, seconds later, puts that right.
        order = """async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Audiobooks'), dir = await root.getDirectoryHandle('Audiobook Studio backup');
            return JSON.parse(await (await (await dir.getFileHandle('books.json')).getFile()).text()).books[0].chapters.map(c => c.name); }"""
        until(lambda: pg.evaluate(order) == ["The Stair", "The Sea", "The Glass"], "The saved book did not follow the new order")

        # Everything comes back from the folder after the browser's data is gone.
        tap("Settings") if pg.get_by_role("button", name="Settings", exact=True).count() else None
        before = state()
        pg.evaluate("async () => { " + DB + """ const t = d.transaction(['books', 'audio', 'kv'], 'readwrite'); for (const s of ['books', 'audio']) t.objectStore(s).clear(); for (const k of ['keep', 'places', 'sounds']) t.objectStore('kv').delete(k); const s = t.objectStore('kv'), q = s.get('settings'); q.onsuccess = () => { q.result.voice = {...q.result.voice, model: 'other/text-to-speech'}; s.put(q.result, 'settings'); }; await new Promise(r => { t.oncomplete = r; }); }""")
        pg.goto(f"http://localhost:{server.server_port}/?again")
        heading("Your story, performed by a full cast")
        tap("Restore backup")
        row("^From a folder")
        message(f"Backup restored, with {len(takes)} recordings.")
        after = state()
        assert after["settings"]["voice"]["model"] == before["settings"]["voice"]["model"], "The voice model the recordings belong to comes back"
        def differs(a, b, at=""):
            if isinstance(a, dict) and isinstance(b, dict):
                return [x for k in a.keys() | b.keys() for x in differs(a.get(k), b.get(k), f"{at}.{k}")]
            if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
                return [x for i, (x1, y1) in enumerate(zip(a, b)) for x in differs(x1, y1, f"{at}[{i}]")]
            return [] if a == b else [f"{at}: {str(a)[:80]} / {str(b)[:80]}"]

        assert not (wrong := differs(before["books"], after["books"])), wrong
        assert sorted(after["audio"]) == sorted(takes)
        snap("library-sounds")
        tab("sounds")
        listed(["Night shore", "Wind in an old lighthouse", "Older stair"])
        # A deleted sound leaves the chapters that used it.
        pg.get_by_label("Options for Older stair").click()
        row("^Delete")
        tap("Delete sound")
        until(lambda: pg.locator("#view .item", has_text="Older stair").count() == 0)
        assert not [r for b in state()["books"].values() for c in b["chapters"] for r in c["rows"] if r.get("fx")]
        tab("library")
        before, gone = state(), [k for k in takes if k not in state()["audio"]]
        assert len(gone) == 1
        takes.remove(gone[0])
        pg.locator(".shelf button").click()
        row("^The Stair")
        pg.locator(".wave").wait_for()

        # The same as one file.
        tap("Back")
        tap("More")
        row("^Settings")
        snap("settings")
        with pg.expect_download() as d:
            row("^Save a full backup")
        d.value.save_as(tmp / "all.zip")
        with zipfile.ZipFile(tmp / "all.zip") as z:
            assert z.testzip() is None and len(z.namelist()) == len(takes) + 2 and KEY.encode() not in z.read("Audiobook Studio backup/books.json")
        message("Backup sent to Downloads.")
        tap("More")
        row("^Delete book")
        tap("Delete book")
        heading("Your story, performed by a full cast")
        assert all(k.startswith("sound ") for k in state()["audio"]), "Made sounds stay for other books, takes go"
        tap("Restore backup")
        with pg.expect_file_chooser() as c:
            row("^From a backup file")
        c.value.set_files(tmp / "all.zip")
        message("Backup restored")
        assert sorted(state()["audio"]) == sorted(takes)
        kept = lambda x: {k: {**v, "opened": 0} for k, v in x["books"].items()}
        assert kept(state()) == kept(before)
        pg.locator(".shelf button").click()
        tap("More")
        row("^Settings")
        row("^Storage")
        pg.get_by_text("There is nothing to clear.").wait_for()
        tap("Close")

        # A tagged line recorded before other models got tags is still recorded after the update.
        kept = pg.evaluate("async () => { " + DB + """ const P = await import('./providers.js'), v = {...P.FIRST.voice, model: 'elevenlabs/v4/text-to-speech', voices: [], fields: {voice_id: true}, seen: Date.now()};
            const [[id, b]] = await all('books'), r = b.chapters[0].rows.find(r => !r.break && !r.cut), [[, sound]] = await all('audio');
            b.chapters[0].voiceModel = {name: 'Seed Speech 3.0', can: 'seed'}; r.text = '[sighs]Up we go.'; const old = P.plainKey(v, b, r), key = P.takeKey(v, b, r), was = Object.fromEntries(await all('kv')).settings;
            const t = d.transaction(['books', 'audio', 'kv'], 'readwrite'); t.objectStore('books').put(b, id); t.objectStore('audio').put(sound, old);
            t.objectStore('kv').put({...was, voice: v}, 'settings'); await new Promise(r => { t.oncomplete = r; }); return [old, key]; }""")
        assert kept[0] != kept[1] and kept[1] not in state()["audio"]
        pg.reload()
        heading("The Lamp Room")
        assert set(kept) <= set(state()["audio"])
        # Eleven v4 makes a sound of the scene as it speaks, so an effect needs nothing made or bought.
        row("^The Stair")
        tab("script")
        # A script is directed for one voice model. After a switch the app says so and offers to fit it.
        tap("Directed for Seed Speech 3.0")
        heading("Direct for ElevenLabs V4")
        pg.get_by_text(re.compile("ElevenLabs V4 hears only words and tags, so directing it again will suit it better")).wait_for()
        snap("eleven-fit")
        tap("Close")
        pg.locator(".line", has_text="Night came.").click()
        pg.get_by_text(re.compile("like .barely a whisper. or .door slams.")).wait_for()
        pg.get_by_text(re.compile("hears only the words and tags")).wait_for()
        snap("eleven-line")
        row("^Sound after this line")
        snap("eleven-effect")
        calls = len(fake.calls)
        row("^Let the voice make it")
        pg.get_by_label("What should be heard?").fill("Door slams!")
        snap("eleven-sound")
        tap("Save")
        message("will make “door slams” when you record this line.")
        said = [r for r in next(iter(state()["books"].values()))["chapters"][0]["rows"] if r.get("source") == "Night came."][0]
        assert said["text"].endswith("Night came. [door slams]") and said["free"] == ["[door slams]"] and len(fake.calls) == calls, said
        pg.locator(".cue", has_text="door slams").wait_for()
        # It also reads exact sounds, kept beside the respelling that other voices use.
        tap("Tools")
        row("^Pronunciation")
        tap("Add a word")
        pg.get_by_label("Written as").fill("Night")
        pg.get_by_label("Said as").fill("nite")
        pg.get_by_label("Exact sounds, in IPA (optional)").fill("/naɪt/")
        snap("eleven-ipa")
        tap("Save")
        pg.get_by_role("button", name=re.compile("^Night → .naɪt.")).wait_for()
        assert next(iter(state()["books"].values()))["ipa"] == {"Night": "naɪt"}
        tap("Close")

        # An update never swaps a model. Whoever had chosen, or was using what the app used to fill in, keeps it. A new phone starts with no choice made.
        def begin(settings, book):
            pg.evaluate("async ([x, book]) => { " + DB + """ const t = d.transaction(['books', 'audio', 'kv'], 'readwrite'); for (const s of ['books', 'audio', 'kv']) t.objectStore(s).clear();
                if (x) t.objectStore('kv').put(x, 'settings'); if (book) t.objectStore('books').put({id: 'b', title: 'Old', author: '', roles: [], pronunciation: {}, chapters: [], sample: book === 'sample'}, 'b'); await new Promise(r => { t.oncomplete = r; }); }""", [settings, book])
            pg.goto(f"http://localhost:{server.server_port}/?start={book}{len(settings or '')}")
            pg.locator("#view h1").first.wait_for()
            return [state()["settings"][k]["model"] for k in ("writer", "voice", "sound")]

        assert begin(None, "") == ["", "", ""] == begin(None, "sample")
        assert begin(None, "mine") == ["google/gemini-3.8-flash/chat", "bytedance/seed-speech-3.0/text-to-speech", ""]
        own = {"type": "nano", "base": "https://nano-gpt.com/api/v1"}
        assert begin({"writer": {**own, "model": "w"}, "voice": {**own, "model": "v", "voices": []}, "maker": "eleven"}, "mine") == ["w", "v", "elevenlabs/sound-effects/v3"]

        # The sample plays with no key and no download from a provider.
        if (site / "sample.mp3").exists():
            pg.evaluate("async () => { " + DB + """ const t = d.transaction(['books', 'audio', 'kv'], 'readwrite'); for (const s of ['books', 'audio', 'kv']) t.objectStore(s).clear(); await new Promise(r => { t.oncomplete = r; }); }""")
            pg.goto(f"http://localhost:{server.server_port}/?sample")
            calls = len(fake.calls)
            tap("Hear a demo")
            pg.locator(".wave").wait_for()
            tap("Play")
            pg.locator('.go[aria-label="Pause"]').wait_for()
            snap("sample")
            pg.locator(".now").click()
            pg.locator(".line[aria-current]").wait_for()
            assert len(fake.calls) == calls
            # The player fits a phone with everything enlarged.
            tap("Back")
            for wide in (277, 320):
                pg.set_viewport_size({"width": wide, "height": 600})
                pg.wait_for_timeout(100)
                assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"The player is too wide at {wide}"
            pg.set_viewport_size({"width": 360, "height": 740})
            # A sound can be laid over the sample. Its own audio is kept, so taking the sound out gives it back.
            size = """async () => { """ + DB + """ const m = Object.fromEntries(await all('audio'))['mix sample-1']; return [m.mp3.size, m.dry?.size || 0, m.over || '']; }"""
            was = pg.evaluate(size)
            tab("sounds")
            row("^Whole chapter")
            row("^Rain")
            tap("Use Rain")
            tab("listen")
            pg.locator(".wave").wait_for()
            now = pg.evaluate(size)
            assert now[1] == was[0] and now[2], now
            snap("sample-sound")
            tab("sounds")
            row("^Whole chapter")
            row("^None")
            tap("No sound")
            tab("listen")
            pg.locator(".wave").wait_for()
            assert pg.evaluate(size)[0] == was[0]
            tap("Start your own book")
            pg.get_by_label("Text", exact=True).wait_for()

            # Sounds need no book. Costs are shown first, the wand helps, and the sound waits for any chapter.
            pg.evaluate("async () => { " + DB + """ const t = d.transaction(['books', 'audio', 'kv'], 'readwrite'); for (const s of ['books', 'audio']) t.objectStore(s).clear(); await new Promise(r => { t.oncomplete = r; }); }""")
            pg.goto(f"http://localhost:{server.server_port}/?bare")
            heading("Your story, performed by a full cast")
            tab("sounds")
            heading("Your sounds")
            snap("sounds-empty")
            row("^Rain on a tin roof")
            heading("Make a sound")
            assert pg.get_by_label("What it sounds like").input_value() == "Steady rain on a tin roof, heard from inside"
            row("^Choose a sound model")
            row("^SpicyAPI")
            pg.get_by_label("Your SpicyAPI key").fill(KEY)
            tap("Save")
            pg.locator("dialog").last.locator(".item", has_text=re.compile("Sound Effects|lab", re.I)).click()
            until(lambda: pg.get_by_role("button", name="Make it", exact=True).is_enabled(), "The model is not ready")
            tap("Improve this description")
            row("^SpicyAPI")
            pg.locator("dialog").last.locator(".item", has_text="Writer").click()
            pg.get_by_text("Improved.").wait_for()
            assert "Steady rain on a tin roof" in fake.polish and "<scene>" not in fake.polish
            snap("make-sound")
            before = len(fake.tasks)
            tap("Make it")
            message("is ready.")
            assert len(fake.tasks) == before + 1 and not state()["books"]
            assert pg.locator("#view .item").count() == 1
            snap("sounds-home")
            pg.reload()
            pg.locator("#view .item", has_text="Not used yet").wait_for()
            # Lines without a speaker or direction yet are not called ready to record.
            tab("library")
            tap("Start a book")
            pg.get_by_label("Text", exact=True).fill("The radio clicked. “Do you see the light?”")
            tap("Continue")
            tap("Set it up another way")
            row("^Do it by hand")
            pg.go_back()
            pg.locator(".shelf", has_text="1 chapter · Ready to direct").wait_for()
        assert not errors, errors
        b.close()
        server.shutdown()
    print("PASS. Whole books, listening, sounds and safe keeping. No paid calls.")


if __name__ == "__main__":
    main()
