#!/usr/bin/env python3
"""Build the phone app into a folder that any static host can serve."""
import argparse, base64, hashlib, json, re, shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build(out):
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "app", out)
    shutil.copy(ROOT / "tools/voices.json", out)
    shutil.copy(ROOT / "skills/seed-tts-script-writer/references/tags.md", out)
    page = (ROOT / "Casting.html").read_text(encoding="utf-8")
    (out / "voices").mkdir()
    for v in json.loads(re.search(r"const voices=(.*?);\n", page)[1]):
        (out / "voices" / f"{v['id']}.mp3").write_bytes(base64.b64decode(v["clip"].split(",", 1)[1], validate=True))
    stamp(out)


def stamp(out):
    """List every file with its fingerprint in the worker, which is how phones notice a new version."""
    shell = sorted(p for p in out.rglob("*") if p.is_file() and p.suffix != ".mp3" and p.name != "sw.js")
    version = hashlib.sha256(b"".join(p.read_bytes() for p in shell)).hexdigest()[:12]
    worker = out / "sw.js"
    files = {p.relative_to(out).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in shell}
    files["./"] = files["index.html"]
    worker.write_text((ROOT / "app/sw.js").read_text(encoding="utf-8")
                      .replace("__VERSION__", version).replace("__FILES__", json.dumps(files)), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", nargs="?", type=Path, default=ROOT / "_site")
    a = parser.parse_args()
    if a.out.exists() and not (a.out / "sw.js").exists():
        parser.error("That folder holds something else. Choose a new one.")
    build(a.out)
    print("Built", a.out)
