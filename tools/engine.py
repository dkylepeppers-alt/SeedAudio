"""Fixed-host billing calls and local PCM preparation. Python standard library only."""
import array, hashlib, io, json, math, os, re, subprocess, sys, time, wave
from urllib.parse import urlsplit

BASE='https://api.spicyapi.ai/api/v1/jobs/'
RATE=24000

class APIError(RuntimeError):
    def __init__(self,status,code):
        self.code=code
        hint={401:'Check credentials',403:'Check scope or model access',402:'Check spend cap or balance',
              429:'Rate limited. Resume later',409:'Reconcile the stored request before proceeding'}.get(status,'See the provider task log')
        if code==40901:hint='Quote expired or changed. Quote again before resuming'
        super().__init__(f'HTTP {status} / {code}. {hint}.')

def task_id(x):
    return isinstance(x,str) and bool(re.fullmatch(r'[A-Za-z0-9_-]{1,160}',x))

def transfer(url,headers=(),body=None,asset=False):
    # Secrets, signed URLs and manuscript do not appear in process arguments.
    cfg=['url = '+json.dumps(url)]
    cfg+=['header = '+json.dumps(v) for v in headers]
    if body is not None:
        cfg+=['header = "Content-Type: application/json"','data = '+json.dumps(json.dumps(body))]
    args=['curl','-q','-s','--proto','=https','--max-time','100','--max-filesize','134217728','-K','-','-w','%{http_code}']
    if asset:args+=['--location','--max-redirs','4','--proto-redir','=https']
    env={k:v for k,v in os.environ.items() if k not in ('SPICY_API_KEY','SPICY_KEY_FILE')}
    r=subprocess.run(args,input=('\n'.join(cfg)+'\n').encode(),capture_output=True,env=env)
    if r.returncode:raise RuntimeError('curl transport error '+str(r.returncode)+'. Resume with saved state.')
    return int(r.stdout[-3:]),r.stdout[:-3]

def client(secret):
    if not re.fullmatch('[A-Za-z0-9_-]{10,256}',secret):raise ValueError('Invalid API key format')
    def call(path,body=None,idem=None):
        if path not in ('quote','createTask') and not re.fullmatch(r'recordInfo\?taskId=[A-Za-z0-9_-]+',path):
            raise ValueError('Unknown operation')
        headers=['Authorization: Bearer '+secret]
        if idem:headers+=['Idempotency-Key: '+str(__import__('uuid').UUID(idem))]
        for j in range(4):
            status,raw=transfer(BASE+path,headers,body)
            if status not in (429,500,502,503,504) or j==3:break
            time.sleep(3*2**j)
        try:x=json.loads(raw)
        except ValueError:raise APIError(status,0) from None
        if status not in (200,202) or x.get('code')!=200:raise APIError(status,x.get('code',0))
        return x['data']
    return call

def download(url):
    if not isinstance(url,str) or not url.startswith('https://') or urlsplit(url).username is not None or any(ord(v)<32 for v in url):
        raise ValueError('Invalid result link')
    status,b=transfer(url,asset=True)
    if status!=200:raise RuntimeError(f'Download HTTP {status}. Retry fetch for a fresh URL.')
    return b

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def validate_audio(data):
    with wave.open(io.BytesIO(data),'rb') as w:
        if (w.getnchannels(),w.getsampwidth(),w.getframerate(),w.getcomptype())!=(1,2,RATE,'NONE'):
            raise ValueError('Expected a mono PCM16 WAV at 24000 Hz')
        # Streaming WAVs can carry an unknown length in the header.
        frames=w.readframes(w.getnframes())
        if len(frames)<4800 or len(frames)%2:raise ValueError('Short or invalid WAV')
        if w.getnframes()<2**30 and len(frames)!=2*w.getnframes():raise ValueError('Truncated WAV')
    return frames

def audio_command(args, data):
    cmd=['ffmpeg','-hide_banner','-nostdin','-xerror','-f','s16le','-ar',str(RATE),'-ac','1','-i','pipe:0']+args
    p=subprocess.run(cmd,input=data,capture_output=True)
    if p.returncode:raise RuntimeError('FFmpeg failed. Check filters and input format.')
    return p

def bounds(data):
    a=array.array('h');a.frombytes(data)
    if sys.byteorder=='big':a.byteswap()
    peak=max(abs(max(a)),abs(min(a)))
    if peak<32:raise ValueError('Silent take')
    gate=max(12,peak*.004)
    start=next(i for i,v in enumerate(a) if abs(v)>=gate)
    end=next(i for i,v in enumerate(reversed(a)) if abs(v)>=gate)
    return max(0,start-1080),len(a)-max(0,end-1560),peak

def prepare(src,dest,trim_db):
    frames=validate_audio(src.read_bytes())
    a,b,peak=bounds(frames)
    x=frames[2*a:2*b]
    summary=audio_command(['-af','ebur128=peak=true','-f','null','-'],x.ljust(24000,b'\0')).stderr.decode().split('Summary:')[-1]
    lu=float(re.search(r'I:\s+([\d.\-]+) LUFS',summary)[1])
    if lu < -60 or b-a<1800:raise ValueError('Check quiet or very short audio')
    gain=min(-19.5+trim_db-lu,15,2-20*math.log10(peak/32768))
    chain=(f'highpass=f=50,volume={gain:.4f}dB,afade=t=in:d=0.005,'
           f'afade=t=out:st={max(0,(b-a)/RATE-.010):.6f}:d=0.010,'
           'alimiter=limit=0.65:attack=5:release=60:level=false:latency=true')
    out=audio_command(['-af',chain,'-f','s16le','-'],x).stdout
    if abs(len(out)-len(x))>480:raise ValueError('Unexpected limiter delay')
    bounds(out)
    tmp=dest.with_suffix('.tmp')
    with wave.open(str(tmp),'wb') as w:
        w.setparams((1,2,RATE,0,'NONE','NONE'));w.writeframes(out)
    tmp.replace(dest)
    return {'seconds':len(out)/(RATE*2),'original_lufs':lu,'applied_db':round(gain,3),
            'head_trim_ms':round(a/24),'tail_trim_ms':round((len(frames)//2-b)/24)}

def encode(src,dest):
    args=['ffmpeg','-v','error','-nostdin','-xerror','-y','-i',str(src),'-map_metadata','-1','-ac','1','-ar','48000',
          '-codec:a','libmp3lame','-b:a','192k','-f','mp3',str(dest)]
    subprocess.run(args,check=True)
    for p in [src,dest]:
        subprocess.run(['ffmpeg','-v','error','-nostdin','-xerror','-i',str(p),'-f','null','-'],check=True)
