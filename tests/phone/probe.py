import http.server, functools, sys, threading, time, traceback
from device import *
site=sys.argv[1]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8000),functools.partial(Q,directory=site)).serve_forever,daemon=True).start()
adb('reverse','tcp:8000','tcp:8000')
print(shell('dumpsys package com.android.chrome | grep versionName'))
print(shell('dumpsys package com.google.android.webview | grep versionName',check=False))
shell('mkdir -p /sdcard/Music/Audiobooks')
adb('shell',"echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line")
shell('am set-debug-app --persistent com.android.chrome',check=False)
shell("pm grant com.android.chrome android.permission.POST_NOTIFICATIONS",check=False)
def openit():
    shell("am start -a android.intent.action.VIEW -d http://localhost:8000/ com.android.chrome"); time.sleep(12)
    print('SCREEN',[t[0][:50] for t in screen()][:25])
    for w in ['Use without an account','No thanks','Got it','Accept']:
        if any(w.lower() in t[0].lower() for t in screen()): touch(w)
    return Page('chrome_devtools_remote',9222,'localhost:8000')
SEED="""(async()=>{const S=await import('./store.js'),id='b1';await S.put('books',id,{id,title:'Phone book',cover:0,opened:Date.now(),pronunciation:{},roles:[{name:'Narrator',notes:'',voice_id:null}],spent:{takes:1},chapters:[{id:'c1',name:'One',source:'Hello there.',rows:[{id:'t1',role:null,source:'Hello there.',gap_ms:300,gain_db:0,version:1}]}]});await S.put('audio','[\\"x\\",{\\"model\\":\\"m\\"}]',new Blob([new Uint8Array(50000)]));})()"""
STATE="""(async()=>{const {state:s}=await import('./keep.js');return JSON.stringify({mode:s.mode,paused:s.paused,gone:s.gone,error:s.error,busy:s.busy,at:s.at,takes:s.takes.length,perm:s.handle&&await s.handle.queryPermission({mode:'readwrite'}),name:s.handle?.name,card:document.querySelector('.keep')?.innerText,msg:document.querySelector('#message').textContent})})()"""
p=openit(); p.js(SEED); p.js("location.reload()"); time.sleep(4); p=Page('chrome_devtools_remote',9222,'localhost:8000')
print(p.text()[:300]); snap('1-before')
p.js("window.errs=[];const w=FileSystemDirectoryHandle.prototype;0")
p.tap('Choose a folder'); time.sleep(3)
for i in range(8):
    s=screen(); print(i,'SCREEN',[t[0][:70] for t in s][:40]); snap(f'2-pick{i}')
    if i==0 and any(t[0]=='Audiobooks' for t in s): touch('^Audiobooks$'); continue
    hit=[t for t in s if re.search(r'^(use this folder|allow|edit files|save changes|allow this time|allow on every visit|view and edit|allow editing)$',t[0],re.I)]
    if hit: print('TAP',hit[0]); shell(f'input tap {hit[0][1]} {hit[0][2]}'); time.sleep(3)
    elif i>4: break
    else: time.sleep(2)
time.sleep(8); print('STATE',p.js(STATE)); print(shell('find /sdcard/Music /sdcard/Documents /sdcard/Download -type f | head -40')); snap('3-after')
raw="""(async()=>{const out=[],{state:s}=await import('./keep.js');const step=async(n,f)=>{try{const x=await f();out.push(n+' ok '+(x?.size??''));return x}catch(e){out.push(n+' '+e.name+': '+e.message)}};if(!s.handle)return 'no handle';
const f=await step('create',()=>s.handle.getFileHandle('probe.json',{create:true}));if(f){const w=await step('writable',()=>f.createWritable());if(w){await step('write',()=>w.write(new Blob(['hello'])));await step('close',()=>w.close());}await step('read',()=>f.getFile());}
const d=await step('dir',()=>s.handle.getDirectoryHandle('Some folder',{create:true}));if(d){const g=await step('sub',()=>d.getFileHandle('a b.mp3',{create:true}));if(g){const w=await step('w',()=>g.createWritable());await step('ww',()=>w.write(new Blob(['hi'])));await step('wc',()=>w.close())}}
await step('list',async()=>{for await(const x of s.handle.values())out.push('- '+x.kind+' '+x.name)});return out.join('\\n')})()"""
print('RAW',p.js(raw))
print(shell('ls -laR /sdcard/Music')); 
shell('am force-stop com.android.chrome'); time.sleep(2); p=openit(); print('RESTART',p.js(STATE))
