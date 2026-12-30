import os,json,io,wave,math,array
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,shutil,tempfile
sys.dont_write_bytecode=True
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
import studio
tmp=tempfile.TemporaryDirectory()
d=Path(tmp.name)
c=d/'Signal/01'
shutil.copytree(root/'examples/Signal',c.parent)
title,allrows,takes=studio.compile_book(c)
studio.pilot_web(c,title,takes)
page=(c/'pilot.html').as_uri()
def wave_audio(i):
 b=io.BytesIO()
 with wave.open(b,'wb') as out:
  out.setparams((1,2,24000,0,'NONE','NONE'))
  dur=len(takes[i-1]['request']['input']['text'].split())*0.4
  a=array.array("h",[0]*3000+[int(math.sin(2*math.pi*(200+i*20)*j/24000)*3000) for j in range(int(24000*dur))]+[0]*3000)
  out.writeframes(a.tobytes())
 return b.getvalue()
clips=[wave_audio(i) for i in range(1,len(takes)+1)]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 pg=b.new_page(viewport={'width':380,'height':850},is_mobile=True,has_touch=True)
 err=[]
 pg.on('pageerror',lambda e:err.append(str(e)))
 pg.set_default_timeout(6500)
 calls=[];created={};fetched=set()
 def intercept(route):
  req=route.request;url=req.url
  if url.startswith('file:'):return route.continue_()
  h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS'}
  if req.method=='OPTIONS':return route.fulfill(status=204,headers={**h,'Access-Control-Allow-Headers':'Authorization, Content-Type, Idempotency-Key'})
  if url.startswith('https://storage.example.com/'):
   assert 'authorization' not in req.headers
   i=int(url.split('/')[-1]);fetched.add(i)
   return route.fulfill(status=200,content_type='audio/wav',headers=h,body=clips[i-1])
  assert url.startswith('https://api.spicyapi.ai/api/v1/jobs/')
  assert req.headers.get('authorization')=='Bearer testvalue'
  path=url.split('/')[-1].split('?')[0];calls.append(path)
  if path=='quote':
   x=req.post_data_json
   i=[t['request'] for t in takes].index(x)+1
   data={'quoteId':'q'+str(i),'currency':'USD','estimatedCost':'0.002','maxCharge':'0.002','expiresAt':'2090-01-01T00:00:00Z'}
  if path=='createTask':
   x=req.post_data_json
   i=int(x.pop('quoteId')[1:]);assert x.pop('expectedCost')=='0.002' and x==takes[i-1]['request']
   assert req.headers['idempotency-key'] not in created.values() and i not in created
   created[i]=req.headers['idempotency-key'];data={'taskId':'job_'+str(i),'state':'queued'}
  if path=='recordInfo':
   i=int(url.split('_')[-1]);assert i in created
   data={'taskId':'job_'+str(i),'state':'succeeded','output':{'assets':[{'url':'https://storage.example.com/'+str(i)}]},'cost':'0.002','settled':True}
  return route.fulfill(status=202 if path=='createTask' else 200,headers=h,json={'code':200,'data':data})
 pg.route('**/*',intercept)
 pg.goto((root/'Casting.html').as_uri())
 assert pg.locator('.voice').count()==84
 assert pg.locator('#meter').inner_text()=='0 of 1 cast'
 assert pg.evaluate('document.documentElement.scrollWidth')<=380
 pg.locator('.voice button.play').first.click()
 pg.wait_for_function('player.currentTime > 0')
 pg.locator('.voice button.bookmark').first.click()
 pg.locator('.voice .primary').first.click()
 pg.click('#add');pg.fill('#name','Operator');pg.fill('#notes','Calm');pg.locator('#form button.primary').click()
 pg.locator('.voice .primary').first.click()
 pg.locator('#backup summary').click()
 with pg.expect_download() as raw: pg.click('#save')
 data=json.loads(raw.value.path().read_text())
 assert len(set(r['voice_id'] for r in data['roles']))==2 and len(data['roles'][0]['picks'])==1
 pg.on('dialog',lambda x:x.accept())
 pg.set_input_files('#load',str(c.parent/'cast.json'))
 pg.wait_for_function("document.getElementById('meter').textContent==='3 of 3 cast'")
 print('Casting playback, shortlist, assignment, backup and import passed.')
 pg.goto(page)
 print('initial',pg.locator('#info').inner_text(),err,flush=True)
 pg.screenshot(path=str(d/'start.png'))
 assert pg.locator('#takes details').count()==len(takes)
 assert pg.evaluate('document.documentElement.scrollWidth')==380
 pg.evaluate('window.setTimeout=(f,n)=>n===2400?f():globalThis.originalTimeout(f,n)'.replace('window.setTimeout=', 'globalThis.originalTimeout=window.setTimeout.bind(window);window.setTimeout='))
 pg.fill('#key','testvalue');pg.click('#quote');pg.wait_for_selector('#go:visible')
 assert calls==['quote']*len(takes)
 print(pg.locator('#info').inner_text())
 pg.click('#go')
 pg.wait_for_selector('#result:visible',timeout=18000)
 assert len(fetched)==len(created)==len(takes)
 assert 'testvalue' not in pg.evaluate('JSON.stringify(localStorage)')
 with pg.expect_download() as dl:pg.click('#final')
 dl.value.save_as(d/'test.wav')
 with wave.open(str(d/'test.wav')) as w:
  dur=w.getnframes()/w.getframerate()
  print(w.getparams(),dur)
  assert 2<dur<10 and w.getframerate()==24000
 with pg.expect_download() as log:pg.click('#export')
 assert 'testvalue' not in log.value.path().read_text()
 studio.import_jobs(c,takes,log.value.path())
 assert all(studio.state(c,t)['taskId']=='job_'+str(i) for i,t in enumerate(takes,1))
 pg.reload();pg.evaluate('window.setTimeout=(f,n)=>n===2400?f():globalThis.originalTimeout(f,n)'.replace('window.setTimeout=', 'globalThis.originalTimeout=window.setTimeout.bind(window);window.setTimeout='));pg.fill('#key','testvalue');pg.click('#quote')
 pg.wait_for_selector('#go:visible');pg.click('#go');pg.wait_for_selector('#result:visible')
 assert calls.count('createTask')==len(takes)
 assert not err,err
 print('Paid calls mocked. Auth isolation, assembly, downloads and reload passed.')
 b.close()
