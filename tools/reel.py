#!/usr/bin/env python3
"""Make an offline MP3 sampler and a cue list for one role's shortlist."""
from pathlib import Path
import argparse, base64, json, re, subprocess
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('cast',type=Path)
parser.add_argument('role')
parser.add_argument('output',type=Path,help='Choose a new .mp3 filename')
a=parser.parse_args()
cast=json.loads(a.cast.read_text(encoding='utf-8-sig'))
r=next((v for v in cast['roles'] if v['name']==a.role),None)
if not r:parser.error('Role not found')
ids=list(dict.fromkeys(k for k in [r['voice_id']]+r['picks'] if k))
if not ids:parser.error('Star some voices first')
s=(root/'Casting.html').read_text(encoding='utf-8')
voices={v['id']:v for v in json.loads(re.search(r'const voices=(.*?);\n',s)[1])}
if any(v not in voices for v in ids):parser.error('Selected voice has no local demo')
cue=a.output.with_suffix('.txt')
if a.output.exists() or cue.exists() or a.output.suffix.lower()!='.mp3':parser.error('Choose a new MP3 and cue filename')
a.output.parent.mkdir(parents=True,exist_ok=True)
parts=bytearray(); lines=[cast['project']+' / '+a.role,'']
for vid in ids:
    v=voices[vid];ms=round(len(parts)/48)
    lines.append(f"{ms//60000:02d}:{ms//1000%60:02d}.{ms%1000:03d}  {v['name']}  /  {vid}")
    sample=base64.b64decode(v['clip'].split(',',1)[1],validate=True)
    data=subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-ar','24000','-ac','1','-f','s16le','pipe:1'],input=sample,capture_output=True,check=True)
    parts.extend(data.stdout);parts.extend(bytes(33600))
subprocess.run(['ffmpeg','-v','error','-n','-f','s16le','-ar','24000','-ac','1','-i','pipe:0','-c:a','libmp3lame','-b:a','96k',str(a.output)],input=parts,check=True)
cue.write_text('\n'.join(lines)+'\n',encoding='utf-8')
print('\n'.join(lines))
