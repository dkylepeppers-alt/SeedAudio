#!/usr/bin/env python3
"""Full-cast Seed TTS production. Run from any folder. See START-HERE.md."""
import argparse, concurrent.futures as cf, contextlib, datetime as dt, getpass, hashlib
import json, os, re, shutil, sys, time, uuid, wave
from decimal import Decimal
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / 'skills/seed-tts-script-writer/scripts'))
from check import check, check_instructions
from tools import engine
MODEL = 'bytedance/seed-speech-3.0/text-to-speech'
KEY_ENTRY = ('seed-audiobook-kit', 'spicyapi')
SAFE = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,63}')
def require(ok, why):
    if not ok:
        raise ValueError(why)

def read(p):
    return json.loads(p.read_text(encoding='utf-8-sig'))

def write(p, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + '.' + uuid.uuid4().hex + '.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    tmp.replace(p)

def digest(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def init(c, src):
    c.mkdir(parents=True,exist_ok=True)
    for name in ('cast.json','pronunciation.json'):
        dest=c.parent/name
        if not dest.exists():
            data=read(ROOT/'templates'/name)
            if name=='cast.json':data['project']=c.parent.name
            write(dest,data)
    target=c/'source.txt'
    if src:
        require(not target.exists(),'source.txt already exists. Choose a new chapter.')
        target.write_text(Path(src).read_text(encoding='utf-8-sig'),encoding='utf-8')
    else:target.touch(exist_ok=True)
    if not (c/'plan.json').exists():write(c/'plan.json',{'pilot':[],'takes':[]})
    print('Chapter prepared:',c,'\nBook cast:',c.parent/'cast.json')

def draft(c):
    """Mark quoted double-quoted dialogue for human or model review."""
    require(not read(c/'plan.json')['takes'],'Existing plan left untouched.')
    rows=[]
    for para in (c/'source.txt').read_text(encoding='utf-8-sig').splitlines():
        for part in re.split(r'("[^"]+"|“[^”]+”)',para):
            s=part.strip()
            if not s:continue
            if re.fullmatch(r'\*{1,3}',s):
                rows.append({'break':s,'gap_ms':1100})
                continue
            dialogue=s.startswith(('"','“'))
            rows.append(dict(id=f't{len(rows)+1:04}', role='UNCAST' if dialogue else 'Narrator',
                             source=s, instructions='',gap_ms=80 if s.rstrip('"”').endswith(',') else 170))
    require(rows,'Empty manuscript')
    write(c/'plan.json',{'pilot':[],'takes':rows})
    print('Drafted',len(rows),'rows. Review speakers, splits, breaks, instructions and pilot selection.')

def spoken(src, replacements):
    if len(src)>1 and (src[0],src[-1]) in [('"','"'),('“','”'),('‘','’'),("'","'")]:
        src=src[1:-1]
    if not replacements:return src
    pattern='|'.join(re.escape(k) for k in sorted(replacements,key=len,reverse=True))
    return re.sub(r'(?<!\w)(?:'+pattern+r')(?!\w)',lambda m:replacements[m[0]],src)

def compile_book(c):
    cast=read(c.parent/'cast.json')
    require(cast.get('model')==MODEL and cast['project'].strip(),'Check cast project and model')
    roles={}; used=set()
    for r in cast['roles']:
        name=r['name']
        require(name.strip()==name and name and name.casefold() not in {n.casefold() for n in roles},'Duplicate or blank role')
        v=r['voice_id']
        if v:
            require(re.fullmatch(r'[A-Za-z0-9_-]{1,128}',v) and v not in used,'Invalid or repeated voice ID for '+name)
            used.add(v)
        roles[name]=r
    repl=read(c.parent/'pronunciation.json')
    require(isinstance(repl,dict) and all(k.strip() and isinstance(v,str) and v.strip() for k,v in repl.items()),'Invalid pronunciation map')
    plan=read(c/'plan.json')
    source=(c/'source.txt').read_text(encoding='utf-8-sig')
    out=[];ids=set();pos=0
    for n,x in enumerate(plan['takes'],1):
        gap=x['gap_ms']
        require(type(gap)==int and 0<=gap<=30000,f'Row {n} needs gap_ms from 0 to 30000')
        segment=x.get('break',x.get('source',''))
        while pos<len(source) and source[pos].isspace():pos+=1
        require(segment.strip() and segment==segment.strip() and source.startswith(segment,pos),f'Source mismatch on row {n}, character {pos+1}. Check quotes and punctuation.')
        pos+=len(segment)
        if 'break' in x:
            require(out and set(x)=={'break','gap_ms'} and re.fullmatch(r'\*{1,3}',segment),'Break must follow speech and match one to three asterisks')
            out[-1]['gap']=gap
            continue
        i=x['id'];role=x['role']
        require(SAFE.fullmatch(i) and i.lower() not in ids,'Invalid or repeated ID '+i)
        ids.add(i.lower())
        require(role in roles and roles[role].get('voice_id') and role!='UNCAST',i+' needs a cast voice for '+role)
        require(x['instructions'].strip(),i+' needs delivery instructions')
        note=x['instructions'].strip()
        norm=spoken(segment,repl);text=x.get('text',norm)
        errors=check(text,'full',4096,norm)+check_instructions(note)
        require(not errors,i+' '+', '.join(errors))
        version=x.get('version',1)
        require(type(version)==int and version>0,i+' invalid version')
        gain=x.get('gain_db',0)
        require(type(gain) in (int,float) and -12<=gain<=6,i+' invalid gain_db')
        req={'model':MODEL,'input':dict(voice_id=roles[role]['voice_id'],instructions=note,text=text,speed=1,output_format='wav')}
        out.append(dict(id=i,speaker=role,source=segment,gap=gap,gain=gain,request=req,
                        key=i+'-'+digest([req,version])[:24]))
    require(out and not source[pos:].strip(),'Uncovered or empty manuscript. Check the last row.')
    pilot=plan.get('pilot',[])
    order=[t['id'] for t in out]
    if pilot:
        require(isinstance(pilot,list) and pilot[0] in order,'Unknown pilot selection')
        start=order.index(pilot[0])
        require(order[start:start+len(pilot)]==pilot,'Pilot IDs must follow a continuous passage in order')
    return cast['project'],out,[t for t in out if t['id'] in pilot]

def directory(c,t):
    return c/'jobs'/t['key']

def state(c,t):
    p=directory(c,t)/'state.json'
    return read(p) if p.exists() else {}

def save(c,t,s): write(directory(c,t)/'state.json',s)
def wav(c,t):return directory(c,t)/'original.wav'
def cached(c,t):
    p=wav(c,t)
    if not p.exists():return False
    s=state(c,t)
    if s.get('sha256') and engine.sha(p)==s['sha256']:return True
    raise ValueError('Damaged or untracked WAV for '+t['id']+'. Move aside the damaged file and fetch the saved task again.')

def price(x):
    d=Decimal(str(x))
    require(d.is_finite() and d>=0,'Invalid charge')
    return d

def quote(c,t,api,force=False):
    s=state(c,t)
    if s.get('taskId'):return Decimal(0)
    if s.get('pending'):
        require(0<=time.time()-s['at']<23*3600,'Uncertain submission outside safe window for '+t['id']+'. Reconcile in the console.')
        return price(s['maximum'])
    if not force and s.get('until',0)>time.time()+30:return price(s['maximum'])
    x=api('quote',t['request'])
    require(x['currency']=='USD' and x['quoteId'] and price(x['maxCharge'])==price(x['estimatedCost']),'Unexpected quote')
    until=dt.datetime.fromisoformat(x['expiresAt'].replace('Z','+00:00')).timestamp()
    require(until>time.time()+5,'Expired quote. Check device clock.')
    s=dict(quoteId=x['quoteId'],maximum=x['maxCharge'],price=x['estimatedCost'],until=until,idem=str(uuid.uuid4()))
    save(c,t,s)
    return price(s['maximum'])

def submit(c,t,api,limit):
    s=state(c,t)
    if s.get('taskId'):return
    if quote(c,t,api)>limit:raise ValueError('Price rose. Refresh your quote.')
    s=state(c,t)
    if not s.get('pending'):
        s.update(pending=True,at=time.time())
        save(c,t,s)
    payload=dict(t['request'],quoteId=s['quoteId'],expectedCost=s['price'])
    try:
        x=api('createTask',payload,s['idem'])
    except engine.APIError as e:
        if e.code==40901:
            s.update(pending=False,until=0)
            save(c,t,s)
        raise
    require(engine.task_id(x.get('taskId')),'Uncertain submission, retain job folder')
    s.update(taskId=x['taskId'],pending=False,state=x.get('state','queued'))
    save(c,t,s)

def fetch(c,t,api):
    s=state(c,t)
    if not s.get('taskId'):return
    have=cached(c,t)
    if have and s.get('settled'):return
    require(engine.task_id(s['taskId']),'Bad task ID')
    for j in range(120):
        x=api('recordInfo?taskId='+s['taskId'])
        require(x.get('taskId',s['taskId'])==s['taskId'],'Task mismatch')
        s.update({k:x[k] for k in ('state','cost','settled','errorCode') if k in x})
        save(c,t,s)
        if s['state'] in ('failed','expired','cancelled','canceled'):
            raise ValueError('Task '+s['taskId']+' '+s['state']+'. Review before increasing version.')
        if s['state']=='succeeded':
            if not have:
                data=engine.download(x['output']['assets'][0]['url'])
                engine.validate_audio(data)
                dest=wav(c,t)
                temp=dest.with_suffix('.part')
                temp.write_bytes(data)
                s['sha256']=hashlib.sha256(data).hexdigest()
                save(c,t,s)
                temp.replace(dest)
                have=True
            if s.get('settled') or j>=6:return
        time.sleep(min(2+j,6))
    raise ValueError('Polling paused. Resume with fetch.')

def parallel(rows,fn,workers):
    results={}
    error=None
    with cf.ThreadPoolExecutor(max_workers=workers) as pool:
        work={pool.submit(fn,t):t['id'] for t in rows}
        for f in cf.as_completed(work):
            if f.cancelled():continue
            if f.exception() is not None:
                if error is None:
                    error=RuntimeError(work[f]+': '+str(f.exception()))
                    for j in work:j.cancel()
            else:
                results[work[f]]=f.result()
                if len(results)%10==0:print(len(results),'of',len(rows),flush=True)
    if error:raise error
    return results

def network(c,rows,a,api):
    if a.cmd=='fetch':
        return parallel(rows,lambda t:fetch(c,t,api),a.workers)
    fresh=[t for t in rows if not state(c,t).get('taskId')]
    costs=parallel(fresh,lambda t:quote(c,t,api,a.cmd=='quote'),a.workers)
    maximum=sum(costs.values(),Decimal(0))
    print('Maximum USD for new or uncertain submissions:',maximum,'|',len(fresh),'takes',flush=True)
    if a.cmd=='quote':return
    if a.max_usd is None:
        require(sys.stdin.isatty(),'Use --max-usd with an approved ceiling in noninteractive mode.')
        require(input('Type RENDER to submit this batch: ').strip()=='RENDER','Stopped before submission')
    else:require(maximum<=price(a.max_usd),'Over --max-usd. No new submissions.')
    def run(t):
        if t['id'] in costs:submit(c,t,api,costs[t['id']])
        fetch(c,t,api)
    parallel(rows,run,a.workers)

def report(c,rows):
    accepted=ready=settled=0;total=Decimal(0);ledger=[]
    for t in rows:
        s=state(c,t)
        accepted+=int(bool(s.get('taskId')))
        have=cached(c,t)
        ready+=int(have)
        if s.get('settled') and s.get('cost') is not None:
            total+=price(s['cost']);settled+=1
        ledger.append(dict(id=t['id'],role=t['speaker'],ready=have,revision=t['key'],**{k:s[k] for k in ('taskId','state','cost','settled','pending','maximum') if k in s}))
    all_cost=sum((price(j['cost']) for j in (read(f) for f in (c/'jobs').glob('*/state.json')) if j.get('settled') and j.get('cost') is not None),Decimal(0))
    print(f'{ready}/{len(rows)} WAVs · {accepted} accepted · {settled} settled · USD {total} selected · USD {all_cost} incl. previous revisions in this chapter')
    write(c/'report.json',dict(selected=ledger,selected_settled_usd=str(total),all_settled_usd=str(all_cost)))

def signature(rows):
    return digest([(t['key'],t['gap'],t['gain'],t['speaker']) for t in rows])

def pilot_web(c,title,rows):
    require(all(not state(c,t).get('taskId') and not state(c,t).get('pending') for t in rows),'Pilot jobs already exist. Use fetch and mix instead.')
    voices={v['id']:v['name'] for v in read(ROOT/'tools/voices.json')}
    data=dict(uid=digest([title,c.name,signature(rows)]),title=title+' / '+c.name,
              source=' '.join(t['source'] for t in rows),takes=[])
    for i,t in enumerate(rows,1):
        v=t['request']['input']['voice_id']
        data['takes'].append(dict(i=i,id=t['id'],speaker=t['speaker'],voice=voices.get(v,v),gap=t['gap'],request=t['request']))
    page=(ROOT/'tools/pilot.html.in').read_text(encoding='utf-8')
    page=page.replace('__PILOT_JSON__',json.dumps(data).replace('<','\\u003c'))
    (c/'pilot.html').write_text(page,encoding='utf-8')
    print('Open',c/'pilot.html','in a browser. Export the take sheet after rendering.')

def import_jobs(c,rows,path):
    incoming=read(Path(path))['takes']
    expected={t['id']:t for t in rows}
    updates=[];seen=set()
    for x in incoming:
        j=x.get('job')
        if not j:continue
        i=x['id'];t=expected[i]
        require(i not in seen and x['request']==t['request'],i+' duplicate or changed. Align plan with the take sheet first.')
        seen.add(i)
        require(engine.task_id(j.get('taskId')),i+' has unresolved status. Reconcile at provider.')
        old=state(c,t)
        if old.get('taskId')==j['taskId']:continue
        require(not old.get('taskId') and not old.get('pending'),'Conflicting job '+i)
        updates.append((t,dict(taskId=j['taskId'],state='imported')))
    for t,s in updates:save(c,t,s)
    print(len(updates),'new job IDs imported. Run fetch with the original key.')

def freeze(c,t):
    return dict(key=t['key'],gap=t['gap'],gain=t['gain'],role=t['speaker'],sha256=state(c,t).get('sha256'))

def protect(c,rows,pilot):
    lock=c/'approved.json'
    if lock.exists():
        saved=read(lock)
        require(saved.get('engine')==engine.sha(ROOT/'tools/engine.py'),'Engine changed. Check the approved pilot in the original kit before moving versions.')
        require([freeze(c,t) for t in pilot]==saved['pilot'],'Approved pilot changed. Review changes and archive approved.json before replacing it.')

def mix(c,rows,mode,workers):
    require(all(cached(c,t) for t in rows),'Missing WAVs. Run status, then fetch or render.')
    out=c/'exports';out.mkdir(exist_ok=True)
    name=c.name+'-'+mode
    def prepare(t):
        j=directory(c,t)
        gain=t['gain']+(-2.2 if '[whispering]' in t['request']['input']['text'] else 0)
        key=digest([state(c,t)['sha256'],gain,engine.sha(ROOT/'tools/engine.py')])[:20]
        dest=j/('mix-'+key+'.wav')
        meta=dest.with_suffix('.json')
        if not (dest.exists() and meta.exists() and read(meta)['sha256']==engine.sha(dest)):
            metrics=engine.prepare(wav(c,t),dest,gain)
            write(meta,dict(**metrics,sha256=engine.sha(dest)))
        return dest,read(meta)
    prepared=parallel(rows,prepare,workers)
    main=out/(name+'.wav'); mp3=out/(name+'.mp3')
    tw=out/(name+'.partial.wav');tm=out/(name+'.partial.mp3')
    if (c/'approved.json').exists():
        for i,h in read(c/'approved.json')['audio'].items():
            require(prepared[i][1]['sha256']==h,'Approved pilot mix changed. Check saved files and FFmpeg build.')
    cues=[]
    with wave.open(str(tw),'wb') as w:
        w.setparams((1,2,24000,0,'NONE','NONE'))
        w.writeframes(b'\0\0'*12000)
        for t in rows:
            f,stats=prepared[t['id']]
            data=engine.validate_audio(f.read_bytes())
            begin=w.tell();w.writeframes(data)
            cues.append(dict(id=t['id'],role=t['speaker'],start=begin/24000,end=w.tell()/24000,gap_ms=t['gap'],
                             voice_id=t['request']['input']['voice_id'],**stats))
            w.writeframes(b'\0\0'*(24*t['gap']))
        w.writeframes(b'\0\0'*12000)
        length=w.tell()
    with wave.open(str(tw),'rb') as w:
        require(w.getnframes()==length,'Length mismatch')
        for t,q in zip(rows,cues):
            w.setpos(round(q['start']*24000))
            data=engine.validate_audio(prepared[t['id']][0].read_bytes())
            require(w.readframes(len(data)//2)==data,'PCM verification failed')
    engine.encode(tw,tm)
    tw.replace(main);tm.replace(mp3)
    write(out/(name+'.json'),dict(selection=signature(rows),seconds=length/24000,
                                  wav_sha256=engine.sha(main),mp3_sha256=engine.sha(mp3),timeline=cues))
    print(f'{length/24000:.2f} seconds. Verified:',main,mp3)

def approve(c,pilot):
    base=c/'exports'/(c.name+'-pilot')
    data=read(Path(str(base)+'.json'))
    require(signature(pilot)==data['selection'] and engine.sha(Path(str(base)+'.wav'))==data['wav_sha256'],'Mix and audition the current pilot first.')
    require(all(cached(c,t) for t in pilot),'Missing originals')
    for t,q in zip(pilot,data['timeline']):
        require(any(engine.sha(p)==q['sha256'] for p in directory(c,t).glob('mix-*.wav')),'Mixed take unavailable')
    write(c/'approved.json',{'pilot':[freeze(c,t) for t in pilot],'mix':data['wav_sha256'],'engine':engine.sha(ROOT/'tools/engine.py'),'audio':{q['id']:q['sha256'] for q in data['timeline']}})
    print('Approved pilot locked.')

def keychain():
    """The system credential store, or None without the optional keyring package."""
    try:import keyring
    except ImportError:return None
    return keyring

def ask_key():
    return getpass.getpass('SpicyAPI key (hidden): ').strip()

def login():
    ring=keychain()
    require(ring,'Install the keyring package first. See the API key section of README.md.')
    require(sys.stdin.isatty(),'Run login yourself in a terminal')
    k=ask_key()
    engine.client(k)
    try:ring.set_password(*KEY_ENTRY,k)
    except ring.errors.KeyringError as e:raise ValueError('No usable system keychain. The runner will ask for the key instead.') from e
    print('Key saved in',ring.get_keyring().name)

def logout():
    ring=keychain()
    require(ring,'The keyring package is not installed, so no saved key can be reached.')
    try:
        found=ring.get_password(*KEY_ENTRY)
        if found:ring.delete_password(*KEY_ENTRY)
    except ring.errors.KeyringError as e:raise ValueError('Could not reach the system keychain. Nothing removed.') from e
    print('Saved key removed.' if found else 'No saved key.')

def saved_key():
    ring=keychain()
    if not ring:return ''
    try:return ring.get_password(*KEY_ENTRY) or ''
    except ring.errors.KeyringError:return ''

def auth():
    k=os.getenv('SPICY_API_KEY','') or saved_key()
    if not k:
        require(sys.stdin.isatty(),'No API key. Run login once in a terminal, or set SPICY_API_KEY on a hosted runner.')
        k=ask_key()
    return engine.client(k)

@contextlib.contextmanager
def exclusive(c):
    flag=c/'.studio-lock'
    try:flag.mkdir()
    except FileExistsError:raise ValueError('Chapter locked. If no other run is active remove the empty .studio-lock directory.')
    try:yield
    finally:flag.rmdir()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('cmd',choices='doctor login logout init draft check web import-jobs quote render fetch status mix approve'.split())
    p.add_argument('chapter',nargs='?',type=Path)
    p.add_argument('--pilot',action='store_true',help='Use the exact continuous pilot selection')
    p.add_argument('--only',help='Comma-separated take IDs for targeted jobs')
    p.add_argument('--max-usd',help='Hard cap on new + uncertain paid requests for this run')
    p.add_argument('--source',type=Path,help='Copy UTF-8 manuscript on init')
    p.add_argument('--sheet',type=Path,help='Browser pilot take sheet for import-jobs')
    p.add_argument('--workers',type=int,choices=range(1,9),default=3)
    a=p.parse_args()
    if a.cmd=='doctor':
        require(sys.version_info>=(3,10),'Use Python 3.10 or later')
        for tool in ('curl','ffmpeg'):
            require(shutil.which(tool),'Install '+tool);print(tool,shutil.which(tool))
        for opt,names in [('-filters',['ebur128','alimiter','highpass']),('-encoders',['libmp3lame'])]:
            listing=__import__('subprocess').check_output(['ffmpeg','-hide_banner',opt])
            for item in names:require(item.encode() in listing,'Missing FFmpeg feature '+item)
        require(not check('[quiet]Test.','full',4096,'Test.'),'Check tag catalog')
        print('Offline checks passed.');return
    if a.cmd=='login':login();return
    if a.cmd=='logout':logout();return
    require(a.chapter,'Supply a chapter directory')
    c=a.chapter.resolve()
    require(not a.only or a.cmd in ('quote','render','fetch','status'),'--only is for selected jobs')
    require(not a.max_usd or a.cmd=='render','--max-usd applies to render')
    if a.cmd=='init':init(c,a.source);return
    with exclusive(c):
        if a.cmd=='draft':draft(c);return
        title,allrows,pilot=compile_book(c)
        protect(c,allrows,pilot)
        rows=pilot if a.pilot or a.cmd in ('web','approve','import-jobs') else allrows
        if a.only:
            ids=set(a.only.split(','))
            rows=[t for t in rows if t['id'] in ids]
            require(len(rows)==len(ids),'Unknown take ID')
        require(rows,'Empty selection. Set pilot IDs in plan.json.')
        print(title,c.name,len(rows),'takes,',sum(len(t['request']['input']['text']) for t in rows),'input characters')
        if a.cmd=='check':
            write(c/'requests.json',rows);print('Source, roles, directions and cues verified.');return
        if a.cmd=='web':pilot_web(c,title,rows);return
        if a.cmd=='approve':approve(c,rows);return
        if a.cmd=='import-jobs':
            require(a.sheet,'Provide --sheet FILE');import_jobs(c,rows,a.sheet);return
        if a.cmd=='mix':mix(c,rows,'pilot' if a.pilot else 'chapter',a.workers);return
        try:
            if a.cmd!='status':network(c,rows,a,auth())
        finally:report(c,rows)

if __name__=='__main__':
    os.umask(0o077)
    try:main()
    except KeyboardInterrupt:sys.exit('Interrupted. Keep the jobs directory and resume.')
    except Exception as e:sys.exit(type(e).__name__+': '+str(e))
