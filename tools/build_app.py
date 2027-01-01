#!/usr/bin/env python3
"""Build the phone app into a folder that any static host can serve."""
import argparse, hashlib, json, shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build(out):
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "app", out)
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
