"""Offline integration test. No credentials or network access. Run from anywhere."""
import array, io, math, shutil, sys, tempfile, wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import studio as s
def tone():
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
        w.setparams((1,2,24000,0,'NONE','NONE'))
        w.writeframes(array.array('h',[0]*5400+[int(3300*math.sin(k*.083)) for k in range(15840)]+[0]*4800).tobytes())
    return b.getvalue()
def fails(fn):
    try:fn()
    except (ValueError,RuntimeError):return
    raise AssertionError('Negative test unexpectedly succeeded')
class Fake:
    def __init__(self):
        self.calls=[];self.lost=True;self.seen={}
    def __call__(self,path,payload=None,idem=None):
        self.calls.append(path)
        if path=='quote':
            return dict(currency='USD',quoteId='q',estimatedCost='0.003',maxCharge='0.003',expiresAt='2099-02-20T00:00:00Z')
        if path=='createTask':
            assert payload['expectedCost']=='0.003' and payload['quoteId']=='q'
            if idem in self.seen:assert self.seen[idem]==payload
            self.seen[idem]=payload
            if self.lost:
                self.lost=False
                raise RuntimeError('simulated response loss')
            return {'taskId':'job_'+idem}
        assert path.startswith('recordInfo?taskId=')
        return dict(state='succeeded',settled=True,cost='0.003',output={'assets':[{'url':'https://example.invalid/audio'}]})
with tempfile.TemporaryDirectory() as tmp:
    b=Path(tmp)/'Signal'
    shutil.copytree(ROOT/'examples/Signal',b,ignore=shutil.ignore_patterns('jobs','exports','approved.json','report.json','requests.json','pilot.html'))
    c=b/'01'
    title,rows,pilot=s.compile_book(c)
    assert len(rows)==5 and len(pilot)==3 and rows[3]['gap']==1050
    assert rows[0]['request']['input']['text'].startswith('The V H F')
    s.pilot_web(c,title,pilot)
    assert '__PILOT_JSON__' not in (c/'pilot.html').read_text()
    original=(c/'plan.json').read_text()
    for a,bad in [('clicked','rolled'),('[quiet]','[impossible]'),('t05','t01'),('Almost,","instructions','Also,","instructions')]:
        (c/'plan.json').write_text(original.replace(a,bad))
        fails(lambda:s.compile_book(c))
    (c/'plan.json').write_text(original)
    api=Fake()
    args=SimpleNamespace(workers=1,cmd='render',max_usd='0.001')
    fails(lambda:s.network(c,pilot,args,api))
    assert 'createTask' not in api.calls
    args.max_usd='0.009'
    with patch.object(s.engine,'download',lambda url:tone()):
        fails(lambda:s.network(c,pilot,args,api))
        assert s.state(c,pilot[0])['pending']
        s.network(c,pilot,args,api)
        assert len(api.seen)==3
        s.mix(c,pilot,'pilot',2)
        s.approve(c,pilot)
        s.protect(c,rows,pilot)
        fails(lambda:s.protect(c,rows,pilot[:-1]))
        args.max_usd='0.006'
        s.network(c,rows,args,api)
        assert len(api.seen)==5
        s.network(c,rows,args,api)
        assert len(api.seen)==5
        s.wav(c,rows[-1]).unlink()
        args.cmd='fetch';s.network(c,rows,args,api)
        assert len(api.seen)==5 and s.cached(c,rows[-1])
        s.report(c,rows)
        s.mix(c,rows,'chapter',2)
        def pcm(f):
            with wave.open(str(f)) as w:return w.readframes(w.getnframes())
        assert pcm(c/'exports/01-pilot.wav')[24000:-24000] in pcm(c/'exports/01-chapter.wav')
        assert (c/'exports/01-chapter.mp3').stat().st_size>1000
        (c/'plan.json').write_text(original.replace('"id":"t05"','"version":2,"id":"t05"'))
        new=s.compile_book(c)[1]
        assert sum(s.cached(c,t) for t in new)==4
    b2=Path(tmp)/'second'/'02'
    s.init(b2,c/'source.txt');s.draft(b2)
    assert sum(t.get('role')=='UNCAST' for t in s.read(b2/'plan.json')['takes'])==2
    assert s.read(b2.parent/'cast.json')['roles'][0]['voice_id'] is None
    sheet=Path(tmp)/'sheet.json'
    s.write(sheet,{'takes':[dict(id=t['id'],request=t['request'],job={'taskId':'job_'+t['id']}) for t in pilot]})
    s.import_jobs(b2,pilot,sheet)
    assert all(s.state(b2,t)['taskId']=='job_'+t['id'] for t in pilot)
    print('PASS. Test tones only. No API calls.')
