import os
import sys,json,re,glob; import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from common import *
import subprocess
from urllib.parse import quote
res=[]
def ok(n,c,x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n,x if not c else '')
def api(g,m,u,d=None): return g.evaluate("([m,u,d])=>fetch(OC.generateUrl(u),{method:m,headers:{requesttoken:OC.requestToken,'Content-Type':'application/json'},body:d?JSON.stringify(d):undefined}).then(async r=>({s:r.status,j:await r.json().catch(()=>null)}))",[m,u,d])
KIT=os.environ.get('STRATA_TEMPLATES') or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../..'))
with sync_playwright() as p:
    b,c,g=login(p,'boss',os.environ['STRATA_PASS']); tok=g.evaluate('OC.requestToken'); H={'requesttoken':tok}
    tpl=json.load(open(KIT+'/Processed templates/engineering-report.tpl.json')); was=json.dumps(tpl).encode(); tpl.setdefault('firm',{})['prefix']='ABC'; r=g.request.post(B+'/apps/strata/api/v1/admin/templates',headers=H,multipart={'file':{'name':'t.json','mimeType':'application/json','buffer':json.dumps(tpl).encode()}}); print('template',r.status)
    d=glob.glob(KIT+'/Word templates/*.docx')[0]; r=g.request.post(B+'/apps/strata/api/v1/admin/templates/engineering-report/source',headers=H,multipart={'file':{'name':'template.docx','mimeType':'application/zip','buffer':open(d,'rb').read()}}); print('source',r.status)
    g.goto(B+'/apps/deck/board/2'); g.wait_for_selector('#dkf-btn')
    api(g,'PUT','/apps/deckfolders/board/2',{'path':'/Team Files'})
    put=lambda path,data: g.request.put('http://localhost:8888/remote.php/dav/files/boss/'+quote(path),data=data,headers=H).status
    F='Team Files/December - 2026/21-12 ABC000001 - 1 Sample St- Testville QLD 4000/'
    print('put',put(F+'Purchase Order.pdf',b'%PDF-1.4 po'),put(F+'job email.eml',b'Subject: hi\n\nbody'))
    st=api(g,'GET','/apps/deck/stacks/2')['j']; api(g,'POST','/apps/deck/cards',{'title':'22-12 ABC000009 - 12/5 Other Rd Brisbane QLD 4000','stackId':st[1]['id'],'type':'plain','order':0})
    g.goto(B+'/apps/strata/'); g.wait_for_selector('#btn-new-job'); g.wait_for_timeout(1200); g.click('#btn-new-job'); g.wait_for_selector('.nj-item'); g.wait_for_timeout(400); g.screenshot(path='/tmp/s1.png')
    ok('cards are listed',g.locator('.nj-item').count()==2); g.fill('#nj-find','other'); ok('search narrows the list',g.locator('.nj-item').count()==1); g.fill('#nj-find','zzz'); ok('empty search explains itself','No cards match' in g.inner_text('#nj-lists')); g.fill('#nj-find','')
    g.click('.nj-item >> nth=0'); g.wait_for_selector('#nj-form'); g.wait_for_timeout(300); g.screenshot(path='/tmp/s2.png')
    ok('address filled',g.input_value('#njc-addr')=='1 Sample St: Testville QLD 4000',g.input_value('#njc-addr')); ok('job number filled',g.input_value('#njc-no')=='000001'); ok('files listed',g.locator('.nj-files li').count()==2)
    g.fill('#njc-addr','1 Sample St, Testville QLD 4000'); g.click('#njc-go'); g.wait_for_selector('#page .v'); g.wait_for_timeout(1500)
    jid=g.inner_text('#ws-copy-id'); ok('job opens',jid.startswith('ST-')); ok('files counted in the job',g.inner_text('#ws-docs-cnt')=='2')
    ok('address and number are in the report',g.evaluate("[...document.querySelectorAll('.v[data-f=project_no]')].every(x=>x.textContent==='000001') && [...document.querySelectorAll('.v[data-f=address]')].every(x=>x.textContent==='1 Sample St, Testville QLD 4000')"))
    g.click('#ws-docs-btn'); g.wait_for_timeout(300); g.screenshot(path='/tmp/s3.png')
    # upload in Strata -> goes to the card
    open('/tmp/extra.txt','w').write('x'); g.set_input_files('#ws-file-in','/tmp/extra.txt'); g.wait_for_timeout(3000)
    a=[i['data'] for i in api(g,'GET','/apps/deck/cards/6/attachments')['j']]; ok('upload in Strata lands on the card','extra.txt' in a,a)
    # file added on the card later -> job
    put(F+'late aerial.png',b'\x89PNG'); j=api(g,'GET',f'/apps/strata/api/v1/jobs/{jid}')['j']; n=[x['filename'] for x in j['docs']]; ok('file added to the card later shows in the job','late aerial.png' in n and len(n)==4,n)
    did=[x for x in j['docs'] if x['filename']=='Purchase Order.pdf'][0]['id']; r=g.request.get(B+f'/apps/strata/api/v1/jobs/{jid}/docs/{did}'); ok('file opens through the job',r.body()==b'%PDF-1.4 po')
    ok('another file cannot be opened through the job',g.request.get(B+f'/apps/strata/api/v1/jobs/{jid}/docs/card_1').status==404)
    ok('purge leaves card files',api(g,'POST',f'/apps/strata/api/v1/jobs/{jid}/purge',{})['j']['purged_count']==0 and len(api(g,'GET',f'/apps/strata/api/v1/jobs/{jid}')['j']['docs'])==4)
    r=api(g,'POST','/apps/strata/api/v1/deck/cards/6/job',{'address':'x'}); ok('no second job for the same card',r['j']['existing'] and r['j']['id']==jid,r)
    # AI token access
    t=api(g,'POST','/apps/strata/api/v1/tokens',{'label':'t'})['j']['token']; import urllib.request
    rq=lambda m,pr: json.loads(urllib.request.urlopen(urllib.request.Request(B+'/apps/strata/api/v1/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':m,'params':pr}).encode(),headers={'Authorization':'Bearer '+t,'Content-Type':'application/json'})).read())
    x=rq('tools/call',{'name':'strata_get_job','arguments':{'job_id':jid}}); ok('AI sees the card files','Purchase Order.pdf' in json.dumps(x)); x=rq('tools/call',{'name':'strata_get_document','arguments':{'job_id':jid,'doc_id':did,'include_base64':True}}); ok('AI can read a card file','JVBERi0xLjQgcG8' in json.dumps(x),str(x)[:200])
    # reopen from the picker + deck menu
    g.goto(B+'/apps/strata/'); g.wait_for_selector('.js-open'); g.wait_for_timeout(500); g.click('#btn-new-job'); g.wait_for_selector('.nj-item.has'); g.wait_for_timeout(300); g.screenshot(path='/tmp/s4.png'); g.click('.nj-item.has'); g.wait_for_selector('#page .v'); ok('card with a job opens that job',g.inner_text('#ws-copy-id')==jid)
    g.goto(B+'/apps/deck/board/2'); g.wait_for_selector('.card'); g.wait_for_timeout(1500); g.locator('.card .action-item button').first.click(); g.wait_for_timeout(600); g.screenshot(path='/tmp/s5.png')
    with c.expect_page() as np: g.click('text=Open in Strata')
    q=np.value; q.wait_for_selector('#page .v',timeout=30000); ok('Open in Strata from Deck',q.inner_text('#ws-copy-id')==jid)
    # blank job still works, deleting job keeps the card files
    g.goto(B+'/apps/strata/'); g.wait_for_selector('.js-open'); g.click('#btn-new-job'); g.click('#nj-tab-blank'); g.fill('#nj-addr','Blank Test'); g.click('#nj-create'); g.wait_for_selector('#page .v'); g.wait_for_timeout(800); bj=g.inner_text('#ws-copy-id'); ok('blank job still works',bj!=jid)
    g.set_input_files('#ws-file-in','/tmp/extra.txt'); g.wait_for_timeout(1500); ok('blank job upload still works',g.inner_text('#ws-docs-cnt')=='1')
    api(g,'DELETE',f'/apps/strata/api/v1/jobs/{jid}'); api(g,'DELETE',f'/apps/strata/api/v1/jobs/{bj}'); ok('deleting the job keeps the card files',len(api(g,'GET','/apps/deck/cards/6/attachments')['j'])==4)
    acc=api(g,'GET','/apps/strata/api/v1/admin/access')['j']; acc=acc.get('config',acc); api(g,'PUT','/apps/strata/api/v1/admin/access',{'allow_all':False,'allowed_users':[],'allowed_groups':[]})
    b2,c2,m=login(p,'mate',os.environ['STRATA_PASS2']); ok('someone without Strata access is refused',api(m,'GET','/apps/strata/api/v1/deck/boards')['s']==403); m.goto(B+'/apps/deck/board/2'); m.wait_for_selector('.card'); m.wait_for_timeout(1500); m.locator('.card .action-item button').first.click(); m.wait_for_timeout(500); ok('and does not see the menu item',m.locator('text=Open in Strata').count()==0)
    # leave the practice site as it was: who has access, and the template without the sample prefix
    api(g,'PUT','/apps/strata/api/v1/admin/access',{k:acc.get(k,d) for k,d in (('allow_all',False),('allowed_users',[]),('allowed_groups',[]))})
    g.request.post(B+'/apps/strata/api/v1/admin/templates',headers=H,multipart={'file':{'name':'t.json','mimeType':'application/json','buffer':was}})
    ok('no script errors',not g.errs,g.errs); b.close(); b2.close()
print(sum(res),'of',len(res),'passed')
