import os
import sys; import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from common import *
import subprocess,zipfile,io
res=[]
def ok(n,c,x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n,x if not c else '')
R=os.path.join(os.environ.get('NC_DIR','/srv/nextcloud'),'data/__groupfolders/1/files')
def tree(): return sorted(x[2:] for x in subprocess.run("find . ",shell=True,cwd=R,capture_output=True,text=True).stdout.split('\n') if len(x)>2)
open('/tmp/Purchase Order.pdf','wb').write(b'%PDF-1.4 test'); open('/tmp/photo.png','wb').write(b'\x89PNG'+b'1'*50); open('/tmp/mate.txt','w').write('from mate')
def api(g,m,u,d=None): return g.evaluate("([m,u,d])=>fetch(OC.generateUrl(u),{method:m,headers:{requesttoken:OC.requestToken,'Content-Type':'application/json'},body:d?JSON.stringify(d):undefined}).then(async r=>({s:r.status,j:await r.json().catch(()=>null)}))",[m,u,d])
CARD=6; BD='December - 2026'; N='21-12 ABC000001 - 1 Sample St- Testville QLD 4000'
with sync_playwright() as p:
    b,c,g=login(p,'boss',os.environ['STRATA_PASS'])
    g.goto(B+'/apps/deck/board/2'); g.wait_for_selector('#dkf-btn'); g.wait_for_timeout(1500)
    if not api(g,'GET','/apps/deckfolders/board/2')['j']['folder']:
        g.click('#dkf-btn'); g.click('#dkf-dialog button.primary'); g.wait_for_timeout(2500); g.locator('.dialog').locator('text=Team Files').first.click(); g.wait_for_timeout(1500); g.locator('.dialog__actions button').last.click(); g.wait_for_selector('.dkf-toast',timeout=20000); print(g.locator('.dkf-toast').first.inner_text()); g.wait_for_timeout(500); g.screenshot(path='/tmp/c1.png'); g.click('#dkf-dialog >> text=Close')
    t=tree(); ok('board and card folders made',f'{BD}/{N}' in t,t); ok('description saved',open(f'{R}/{BD}/{N}/Card description.md').read()=='Hello **card**')
    def upload(g,files):
        g.goto(B+f'/apps/deck/board/2/card/{CARD}'); g.wait_for_selector('text=Attachments',timeout=30000); g.click('[role=tab]:has-text("Attachments")'); g.wait_for_timeout(1200); g.locator('input[type=file][multiple]').first.set_input_files(files); g.wait_for_timeout(5000)
    upload(g,['/tmp/Purchase Order.pdf','/tmp/photo.png']); g.screenshot(path='/tmp/c2.png'); t=tree()
    ok('attachments land in the card folder',f'{BD}/{N}/Purchase Order.pdf' in t and f'{BD}/{N}/photo.png' in t,t)
    ok('upload area left empty',not [x for x in t if x.startswith('.deck-uploads/')],t)
    a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']; ok('Deck lists 2 attachments',len(a)==2,a)
    r=g.request.get(B+f'/apps/deck/cards/{CARD}/attachment/file:{a[0]["id"]}'); ok('attachment opens in Deck',r.status==200 and len(r.body())>5,r.status)
    # drop a file straight into the folder (Files / desktop client)
    tok=g.evaluate('OC.requestToken'); from urllib.parse import quote
    put=lambda path,data: g.request.put('http://localhost:8888/remote.php/dav/files/boss/'+quote(path),data=data,headers={'requesttoken':tok}).status
    put(f'Team Files/{BD}/{N}/dropped report.docx','abc'); a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']; ok('file dropped in the folder shows on the card','dropped report.docx' in [x['data'] for x in a],a)
    put(f'Team Files/{BD}/{N}/dropped report.docx','abcdef'); a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']; ok('saving it again makes no duplicate',len(a)==3,a)
    # download all
    r=g.request.get(B+f'/apps/deckfolders/card/{CARD}/zip'); z=zipfile.ZipFile(io.BytesIO(r.body())); ok('zip holds all attachments',sorted(z.namelist())==['Purchase Order.pdf','dropped report.docx','photo.png'],z.namelist()); ok('zip contents correct',z.read('dropped report.docx')==b'abcdef')
    # card menu in the real UI
    g.goto(B+'/apps/deck/board/2'); g.wait_for_selector('.card'); g.wait_for_timeout(1500); g.locator('.card button[aria-haspopup=menu], .card .action-item button').first.click(); g.wait_for_timeout(700); g.screenshot(path='/tmp/c3.png')
    with g.expect_download(timeout=20000) as d: g.click('text=Download all attachments')
    ok('Download all from the card menu',d.value.suggested_filename.endswith('.zip'),d.value.suggested_filename); print('   file:',d.value.suggested_filename)
    # rename card, edit description
    cj=api(g,'GET',f'/apps/deck/cards/{CARD}')['j']
    rr=api(g,'PUT',f'/apps/deck/cards/{CARD}',{'id':CARD,'title':'21-12 ABC000002 - 2 New Rd','stackId':cj['stackId'],'type':'plain','order':0,'owner':'boss','description':'changed','duedate':None,'deletedAt':0,'archived':False}); t=tree()
    ok('renaming the card renames its folder',f'{BD}/21-12 ABC000002 - 2 New Rd/photo.png' in t and not [x for x in t if N in x],t); N='21-12 ABC000002 - 2 New Rd'
    print('  rename status',rr['s'],str(rr['j'])[:200])
    ok('description updated',open(f'{R}/{BD}/{N}/Card description.md').read()=='changed'); a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']; ok('attachments survive the rename',len(a)==3)
    # remove an attachment
    x=[i for i in a if i['data']=='photo.png'][0]; r=api(g,'DELETE',f'/apps/deck/cards/{CARD}/attachment/file:{x["id"]}'); t=tree(); ok('removed attachment is set aside, not lost',f'{BD}/{N}/_Removed from card/photo.png' in t and f'{BD}/{N}/photo.png' not in t,(r,t))
    # teammate, 0 limit
    b2,c2,m=login(p,'mate',os.environ['STRATA_PASS2']); m.goto(B+'/apps/deck/board/2'); m.wait_for_selector('#dkf-btn'); m.wait_for_timeout(1500); m.click('#dkf-btn'); m.wait_for_selector('#dkf-dialog'); ok('teammate cannot move the board folder',m.locator('#dkf-dialog button.primary').count()==0)
    m.keyboard.press('Escape'); upload(m,['/tmp/mate.txt']); m.screenshot(path='/tmp/c4.png'); t=tree(); ok('teammate with 0 limit can attach',f'{BD}/{N}/mate.txt' in t,t)
    a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']; ok('boss sees it','mate.txt' in [i['data'] for i in a])
    mt=m.evaluate('OC.requestToken'); s=m.request.put('http://localhost:8888/remote.php/dav/files/mate/private.txt',data='x',headers={'requesttoken':mt}).status; ok('teammate still cannot keep private files',s==507,s)
    s=m.request.put('http://localhost:8888/remote.php/dav/files/mate/'+quote(f'Team Files/{BD}/{N}/mate drop.txt'),data='x',headers={'requesttoken':mt}).status; a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']; ok('teammate dropping a file attaches it','mate drop.txt' in [i['data'] for i in a],(s,a))
    # share from files = copy
    put('Documents/mine.txt','original'); sh=g.evaluate("([u,i])=>fetch(OC.linkToOCS('apps/files_sharing/api/v1',2)+'shares?format=json',{method:'POST',headers:{requesttoken:OC.requestToken,'Content-Type':'application/json'},body:JSON.stringify({path:'/Documents/mine.txt',shareType:12,shareWith:''+i})}).then(r=>r.status)",['',CARD]); t=tree(); a=api(g,'GET',f'/apps/deck/cards/{CARD}/attachments')['j']
    ok('"Share from Files" puts a copy in the folder',f'{BD}/{N}/mine.txt' in t and [i['data'] for i in a].count('mine.txt')==1,(sh,a)); ok('the original stays put',g.request.get('http://localhost:8888/remote.php/dav/files/boss/Documents/mine.txt').text()=='original')
    # same-name card, odd names
    st=cj['stackId']; r=api(g,'POST','/apps/deck/cards',{'title':N,'stackId':st,'type':'plain','order':1}); i2=r['j']['id']; t=tree(); ok('two cards with the same name get separate folders',f'{BD}/{N} (2)' in t,t)
    r=api(g,'POST','/apps/deck/cards',{'title':'../..\\CON: <é> "'+'ü'*200,'stackId':st,'type':'plain','order':2}); t=tree(); w=[x for x in t if 'ü' in x]; ok('awkward long name is made safe',len(w)==1 and len(w[0].split('/')[-1].encode())<=120 and w[0].count('/')==1,w); api(g,'DELETE',f'/apps/deck/cards/{r["j"]["id"]}')
    api(g,'DELETE',f'/apps/deck/cards/{i2}'); t=tree(); ok('deleted card folder is kept aside',f'{BD}/_Deleted cards/{N} (2)' in t or f'{BD}/_Deleted cards/{N}' in t,t)
    # board rename
    rr=api(g,'PUT','/apps/deck/boards/2',{'id':2,'title':'Dec / 2026','color':'2d7b43','archived':False}); t=tree(); ok('renaming the board renames its folder',f'Dec - 2026/{N}/mate.txt' in t,(rr['s'],t)); api(g,'PUT','/apps/deck/boards/2',{'id':2,'title':BD,'color':'2d7b43','archived':False})
    # new boards default
    r=api(g,'PUT','/apps/deckfolders/board/2',{'forNewBoards':True}); nb=api(g,'POST','/apps/deck/boards',{'title':'January - 2027','color':'2d7b43'})['j']['id']; ns=api(g,'POST','/apps/deck/stacks',{'title':'A','boardId':nb,'order':0})['j']['id']; api(g,'POST','/apps/deck/cards',{'title':'New job','stackId':ns,'type':'plain','order':0}); t=tree(); ok('new boards are saved automatically','January - 2027/New job' in t,t)
    # move card to another board
    cj=api(g,'GET',f'/apps/deck/cards/{CARD}')['j']; api(g,'PUT',f'/apps/deck/cards/{CARD}',{'id':CARD,'title':N,'stackId':ns,'type':'plain','order':1,'owner':'boss','description':'changed','duedate':None,'deletedAt':0,'archived':False}); t=tree(); ok('moving a card to another board moves its folder',f'January - 2027/{N}/mate.txt' in t,t)
    # a stranger
    ok('no access without permission',m.request.get(B+f'/apps/deckfolders/card/{CARD}/zip').status in(403,404),'')
    ok('disconnect keeps files',api(g,'DELETE',f'/apps/deckfolders/board/{nb}')['s']==200 and f'January - 2027/{N}/mate.txt' in tree())
    ok('no script errors',not [e for e in g.errs+m.errs],g.errs+m.errs); b.close(); b2.close()
print(sum(res),'of',len(res),'passed')
