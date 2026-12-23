import os,time
from playwright.sync_api import sync_playwright
B='http://localhost:8888/index.php'
EXE='/opt/pw-browsers/chromium' if os.path.isfile('/opt/pw-browsers/chromium') else None
def login(p,user,pw,w=1500,h=950):
    b=p.chromium.launch(args=['--no-sandbox']); c=b.new_context(viewport={'width':w,'height':h},accept_downloads=True); g=c.new_page(); g.errs=[]
    g.on('pageerror',lambda e:g.errs.append((str(e)+' '+str(getattr(e,'stack',''))[:500])))
    g.goto(B+'/login'); g.fill('#user',user); g.fill('#password',pw); g.click('button[type=submit]'); g.wait_for_url('**/apps/**',timeout=60000); return b,c,g
