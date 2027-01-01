"""Check a single Seed TTS plain-text take offline. Python 3, standard library."""
import argparse
from pathlib import Path
import re
import sys

TAG = re.compile(r"\[[a-z]+(?: [a-z]+)*\]")
BRACKETS = re.compile(r"[\[\]【】［］]")


def catalog(profile):
    doc = (Path(__file__).resolve().parents[1] / "references/tags.md").read_text(encoding="utf-8")
    groups = [set(TAG.findall(block)) for block in re.findall(r"```text\n(.*?)\n```", doc, re.S)]
    if list(map(len, groups)) != [19, 17, 35, 11] or len(set.union(*groups)) != 82:
        raise ValueError("Expected four distinct groups in the tag catalog")
    directions, events, more_d, more_e = groups
    if profile == "full":
        return directions | more_d, events | more_e
    if profile == "plain":
        return set(), set()
    return directions, events


def read(path):
    data = sys.stdin.buffer.read() if path == "-" else Path(path).read_bytes()
    return data.decode("utf-8")


def preserves(source, take):
    # Treat existing cues as atomic source tokens. Only new whole tags can be skipped.
    offset = 0
    for match in re.finditer(TAG.pattern + r"|.", take, re.S):
        token = match.group()
        if source.startswith(token, offset):
            offset += len(token)
        elif not TAG.fullmatch(token):
            return False
    return offset == len(source)


def check(take, profile, limit=None, source=None):
    directions, events = catalog(profile)
    errors = []
    if not take.strip():
        errors.append("Empty take")
    if limit is not None and len(take) > limit:
        errors.append(f"Over limit by {len(take) - limit} characters")
    if re.search(r"<\s*/?\s*[a-zA-Z][^>]*>|```", take):
        errors.append("Remove XML, HTML or Markdown fences from plain input")
    if BRACKETS.search(TAG.sub("", take)):
        errors.append("Malformed or literal brackets need review")
    if source is not None and not preserves(source, take):
        errors.append("Source changed beyond tag insertion")
    pending = None
    end = 0
    for match in TAG.finditer(take):
        tag = match.group()
        if any(c.isalnum() for c in take[end:match.start()]):
            pending = None
        if tag in directions:
            if pending:
                errors.append(f"Stacked directions {pending} and {tag}")
            pending = tag
        elif tag not in events:
            errors.append(f"Unsupported for {profile} at character {match.start() + 1}: {tag}")
        end = match.end()
    if pending and not any(c.isalnum() for c in take[end:]):
        errors.append(f"Direction without subsequent speech: {pending}")
    return errors


def check_instructions(note):
    errors = []
    if not note.strip():
        errors.append("Empty delivery instructions")
    if len(note) > 1000:
        errors.append(f"Instructions exceed 1,000 characters by {len(note) - 1000}")
    if BRACKETS.search(note) or re.search(r"<\s*/?\s*[a-zA-Z][^>]*>|```", note):
        errors.append("Use plain language in instructions, without tags or fences")
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("take", nargs="?", default="-", help="UTF-8 file or - for stdin")
    parser.add_argument("--source", help="Original UTF-8 file for strict tag-only edits")
    parser.add_argument("--profile", choices=["core", "full", "plain"], default=None)
    parser.add_argument("--limit", type=int, help="Maximum total characters, including tags")
    parser.add_argument("--spicyapi", action="store_true", help="Apply SpicyAPI text cap and default to full vocabulary")
    parser.add_argument("--instructions", help="SpicyAPI delivery note, UTF-8 file or - for stdin")
    args = parser.parse_args()
    if args.instructions and not args.spicyapi:
        parser.error("--instructions requires --spicyapi")
    if args.spicyapi:
        args.limit = min(4096, args.limit) if args.limit is not None else 4096
    args.profile = args.profile or ("full" if args.spicyapi else "core")
    if [args.source, args.take, args.instructions].count("-") > 1:
        parser.error("Only one file can use stdin")
    try:
        take = read(args.take)
        original = read(args.source) if args.source is not None else None
        issues = check(take, args.profile, args.limit, original)
        if args.instructions:
            note = read(args.instructions)
            issues.extend(check_instructions(note))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    for issue in issues:
        print(issue, file=sys.stderr)
    if issues:
        return 1
    if args.instructions:
        print(f"Instructions | {len(note)} characters")
    print(f"OK | {args.profile} | {len(take)} characters | {len(TAG.findall(take))} tags")
    return 0


if __name__ == "__main__":
    sys.exit(main())
