#!/usr/bin/env python3
"""Works in Strata the way an engineer does (mouse, keyboard, clipboard) and checks both layers and the downloaded Word file.

   STRATA_URL=http://localhost:8888/index.php STRATA_USER=.. STRATA_PASS=.. [STRATA_USER2=.. STRATA_PASS2=..] python3 by_hand.py

   Needs: pip install playwright lxml pillow; a Strata with ONLYOFFICE and the engineering report template. Every address, name
   and picture here is made up. The jobs it makes are removed at the end."""
import io, os, re, sys, tempfile, time, zipfile
from lxml import etree
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
B = os.environ.get('STRATA_URL', 'http://localhost:8888/index.php').rstrip('/'); W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
WP = '{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'; res = []; made = []; T = tempfile.mkdtemp()
def ok(n, c, x=''): res.append(bool(c)); print('ok  ' if c else 'FAIL', n, '' if c else str(x)[:400], flush=True)
def until(g, js, t=60, step=200):
    e = time.time() + t
    while time.time() < e:
        try:
            if g.evaluate(js): return True
        except Exception: pass
        g.wait_for_timeout(step)
    raise Exception('never: ' + js[:140])

class Person:
    one = False
    def __init__(s, p, u='STRATA_USER', w='STRATA_PASS'):
        s.b = p.chromium.launch(args=['--no-sandbox']); s.c = s.b.new_context(viewport={'width': 1600, 'height': 950}, accept_downloads=True)
        s.c.grant_permissions(['clipboard-read', 'clipboard-write'], origin=re.match(r'https?://[^/]+', B)[0]); g = s.g = s.c.new_page(); s.errs = []
        g.goto(B + '/login'); g.fill('#user', os.environ[u]); g.fill('#password', os.environ[w]); g.click('button[type=submit]'); g.wait_for_url('**/apps/**', timeout=60000)
        g.on('pageerror', lambda e: s.errs.append(str(e)[:200]) if 'strata' in str(getattr(e, 'stack', '')).lower() else None); g.on('dialog', lambda d: d.accept())
    def api(s, m, path, d=None): return s.g.evaluate("([m,u,d])=>fetch(OC.generateUrl(u),{method:m,headers:{requesttoken:OC.requestToken,'Content-Type':'application/json'},body:d?JSON.stringify(d):undefined}).then(async r=>({s:r.status,j:await r.json().catch(()=>null)}))", [m, '/apps/strata/api/v1' + path, d])
    def new(s, addr):
        g = s.g; g.goto(B + '/apps/strata/'); g.wait_for_timeout(1200); g.click('#btn-new-job'); g.wait_for_timeout(500)
        s.api('PUT', '/admin/access', {'one_person': s.one})  # several people in one job, unless a test says otherwise
        if g.is_visible('#nj-tab-blank'): g.click('#nj-tab-blank')
        g.click('#nj-addr'); g.keyboard.type(addr); g.click('#nj-create'); until(g, "document.querySelectorAll('#page section.sec').length>3"); g.wait_for_timeout(300); s.j = g.inner_text('#ws-copy-id'); made.append(s.j); return s.j
    def open(s, j, second=False): s.j = j; s.g.goto(B + '/apps/strata/job/' + j); until(s.g, "document.querySelectorAll('#page section.sec').length>3"); second or until(s.g, '!!StrataDebug().doc', 90); s.idle()
    def idle(s, t=90):
        s.g.wait_for_timeout(700); until(s.g, "(()=>{const d=StrataDebug();if(d.lead===false)return !d.unsaved&&!d.saving&&d.version>0;return d.doc&&!d.syncing&&!d.stale&&!d.behind&&document.querySelector('#ww-cover').hidden&&document.querySelector('#ws-status').textContent!=='Saving…'})()", t); s.g.wait_for_timeout(500)
    def box(s, t, sec='', n=0):
        r = s.g.evaluate("""([t,sec,n])=>{const root=document.querySelector(sec?`#page [data-id="${sec}"],#page .${sec}`:'#page'),w=document.createTreeWalker(root,4);let x,l=[];while(x=w.nextNode()){if(!x.nodeValue.includes(t)||x.parentElement.closest('[data-gen],.sec.off,.blk.off,button'))continue;const i=x.nodeValue.indexOf(t),r=document.createRange();r.setStart(x,i);r.setEnd(x,i+t.length);if(r.getClientRects().length)l.push(r)}const r=l[n];if(!r)return null;r.startContainer.parentElement.scrollIntoView({block:'center'});const b=r.getClientRects()[0],e=[...r.getClientRects()].pop();return [b.left,b.top+b.height/2,e.right,e.top+e.height/2]}""", [t, sec, n])
        if not r: raise Exception('not on the page: ' + t)
        s.g.wait_for_timeout(60); return r
    # not by dragging: while a button is down Playwright runs scripts in every frame, and that alone lets the editor take the keyboard
    def sel(s, t, sec='', n=0):
        a = s.box(t, sec, n); s.g.mouse.click(a[0] + 1, a[1])
        s.g.evaluate("([x,y,X,Y])=>{const r=document.createRange(),a=document.caretPositionFromPoint(x+1,y),b=document.caretPositionFromPoint(X-1,Y);r.setStart(a.offsetNode,a.offset);r.setEnd(b.offsetNode,b.offset);const q=getSelection();q.removeAllRanges();q.addRange(r)}", a); s.g.wait_for_timeout(60)
    def type(s, t): s.g.keyboard.type(t, delay=12)
    def paste(s, t): s.g.evaluate("t=>navigator.clipboard.writeText(t)", t); s.g.keyboard.press('Control+v'); s.g.wait_for_timeout(150)
    def fill(s, a, b, sec='', n=0): s.sel(a, sec, n); s.type(b)
    def line(s, t, sec='', n=0): a = s.box(t, sec, n); s.g.mouse.click(a[0] + 3, a[1], click_count=3); s.g.wait_for_timeout(80)
    def pick(s, t, c, sec=''): a = s.box(t, sec); s.g.mouse.click(a[0] + 4, a[1], button='right'); s.g.wait_for_timeout(200); s.g.locator('#st-menu button', has_text=re.compile('^' + re.escape(c) + '$')).first.click(); s.g.wait_for_timeout(120)
    def part(s, name): r = s.g.locator('.rail-row', has_text=name).first; r.hover(); r.locator('.pt-bin').click(); s.g.wait_for_timeout(200)
    def lines(s, k): return s.g.evaluate("k=>[...document.querySelectorAll(`.ed[data-k=\"${k}\"] p`)].filter(p=>p.offsetParent).map(p=>p.className.split(' ')[0]+'|'+p.textContent.trim())", k)
    def word(s): return s.g.evaluate("(()=>{const d=StrataDebug().doc;return d.o.map(i=>d.l[i].split(' ')[0]+'|'+d.t[i].trim())})()")
    def files(s, click, fs):
        click(); s.g.wait_for_timeout(300)
        with s.g.expect_file_chooser() as f: s.g.click('.pk-pc')
        f.value.set_files(fs)
    def window(s, fs, more=''):
        g = s.g; g.click('.ph-open'); g.wait_for_timeout(500)
        if more: g.click(more); g.wait_for_timeout(200)
        g.set_input_files('.os-drop input', fs); g.click('.os-ok'); g.wait_for_timeout(600); until(g, "!document.querySelector('#st-obs.busy')"); g.wait_for_timeout(200)
    def plus(s, i): t = s.g.locator('.og-it').nth(i); t.scroll_into_view_if_needed(); t.hover(); t.locator('.og-add').click(); s.g.wait_for_timeout(80)
    def done(s): s.g.click('.ob-done'); until(s.g, "!document.querySelector('#st-obs')"); s.g.wait_for_timeout(300)
    def download(s):
        s.g.click('#ws-export-btn'); s.g.wait_for_timeout(200)
        with s.g.expect_download(timeout=150000) as d: s.g.click('#m-exp-word')
        f = os.path.join(T, 'out.docx'); d.value.save_as(f)
        # what the download says afterwards (pictures still missing, lines that differ) is kept in note, and closed
        until(s.g, "document.querySelector('#ws-status').textContent==='Word file downloaded'"); s.g.wait_for_timeout(250); s.note = s.g.evaluate("document.querySelector('#st-modal').hidden?'':document.querySelector('#st-modal').innerText")
        if s.note: s.g.keyboard.press('Escape'); s.g.wait_for_timeout(200)
        return Docx(f)

class Docx:
    def __init__(s, f):
        s.z = zipfile.ZipFile(f); s.b = etree.fromstring(s.z.read('word/document.xml')).find(W + 'body'); s.size = os.path.getsize(f)
    def txt(s, e): return ''.join(x.text or '' for x in e.iter(W + 't'))
    def paras(s): return [s.txt(p) for p in s.b.iter(W + 'p')]
    def bound(s, name): return [s.txt(e.find(W + 'sdtContent')) for e in s.b.iter(W + 'sdt') if (lambda d: d is not None and name in d.get(W + 'xpath'))(e.find(W + 'sdtPr/' + W + 'dataBinding'))]
    def photos(s): return [t for t in s.b.iter(W + 'tbl') if 'SEQ Photo' in ''.join(i.text or '' for i in t.iter(W + 'instrText'))][0]

def picture(n, w, h, c):
    i = Image.new('RGB', (w, h), c); ImageDraw.Draw(i).text((20, 20), n, fill='white'); f = os.path.join(T, n); i.save(f); return f

with sync_playwright() as p:
    a = Person(p); g = a.g
    try:
        print('--- typing straight away, while the Word file is still being made'); a.new('12 Example Street, Testville QLD 4000')
        a.fill('XClientNameX', 'Example Client', 's-intro'); x = a.box('The purpose of this', 's-intro'); g.mouse.click(x[0] + 1, x[1])
        for _ in range(60): g.keyboard.type('k'); g.wait_for_timeout(100)
        a.idle(); t = a.lines('intro'); n = max(len(re.match(r'\w+\|(T?)(k*)', q).group(2)) for q in t); ok('the keyboard stays with the page', n >= 56, n); ok('client reaches Word', any('requested by Example Client' in q for q in a.word())); ok('early typing reaches Word', any('k' * 50 in q for q in a.word())); g.keyboard.press('Control+z')
        print('--- values and the cover'); a.fill('XInsertPRJX', '123456', 'cover'); a.idle(); d = a.download(); ok('job number in every control', set(d.bound('Company[')) == {'123456'} and b'<Company>123456</Company>' in d.z.read('docProps/app.xml'), d.bound('Company['))
        ok('header has it once', ''.join(etree.fromstring(d.z.read('word/header1.xml')).itertext()).count('123456') == 1)
        print('--- pasting'); a.sel('XInsertInstructionsX', 's-intro'); a.paste('Attend site.\r\n\r\nAnswer these:\r\n· What failed?\r\n· Why?'); g.wait_for_timeout(300); ok('a pasted value keeps its lines and stays a value', g.evaluate("(()=>{const v=document.querySelector('.v[data-f=instructions]');return v&&v.querySelectorAll('br').length===4&&v.textContent.includes('What failed?')})()"))
        a.line('XXX.', 's-inv'); a.type('Crack to the wall. [1-3]'); a.line('XXX.', 's-inv'); a.paste('(2)\tStain on the ceiling. [4]\r\n(3)\tGap at the door. [5, 6]'); g.wait_for_timeout(300); o = a.lines('obs')
        ok('pasted lines become lines, without their old numbers', 'n2|Stain on the ceiling. [4]' in o and 'n2|Gap at the door. [5, 6]' in o, o); ok('the next heading is untouched', 'n|Internal' in o, o); ok('no foreign formatting', not g.evaluate("document.querySelectorAll('.ed[data-k=obs] font,.ed[data-k=obs] span[style]').length"))
        a.line('XXX.', 's-inv'); g.keyboard.press('Backspace'); g.keyboard.press('Backspace'); ok('triple click and delete takes one line only', 'n|Internal' in a.lines('obs') and any(q.startswith('n|Roof') for q in a.lines('obs')), a.lines('obs'))
        a.idle(); w = a.word(); ok('all of it in Word, same kinds', all(q in w for q in a.lines('obs') if q.split('|')[1]), [q for q in a.lines('obs') if q not in w])
        print('--- closing right after typing'); a.line('X[DiscussionHere]X', 's-disc'); a.paste('First paragraph.\r\nSecond paragraph.\r\nThird paragraph.'); a.idle(); j = a.j; a.b.close(); a = Person(p); g = a.g; a.open(j); w = a.word(); ok('nothing is lost', all('n|' + q in w and 'n|' + q in a.lines('disc') for q in ('First paragraph.', 'Second paragraph.', 'Third paragraph.')), a.lines('disc'))
        for _ in range(3): g.wait_for_timeout(1000)
        print('--- pictures'); g.locator('figure[data-fig=fig1] img.base').scroll_into_view_if_needed(); a.files(lambda: g.locator('figure[data-fig=fig1] img.base').click(), [picture('front.png', 900, 600, 'navy')]); g.wait_for_timeout(1500)
        f2 = g.locator('figure[data-fig=fig2]'); a.files(lambda: f2.get_by_role('button', name='Choose a picture').click(), [picture('aerial.png', 1200, 700, 'darkgreen')]); g.wait_for_timeout(1500); f2.get_by_role('button', name='Add label').click(); f2.get_by_role('button', name='North mark').click()
        g.locator('.rail-go', has_text='Appendix A').click(); g.wait_for_timeout(700); P = [picture(f'p{i}.png', *((1600, 1200) if i % 2 else (1200, 1600)), '#%02x4060' % (i * 30)) for i in range(1, 7)]
        a.window(P); ok('what was typed under Observations is in the window', g.evaluate("[...document.querySelectorAll('.oc-cap')].map(x=>x.value)")[:3] == ['Crack to the wall.', 'Stain on the ceiling.', 'Gap at the door.'], g.evaluate("[...document.querySelectorAll('.oc-cap')].map(x=>x.value)"))
        for q, ns in enumerate(((0, 1, 2), (3,), (4, 5))):
            g.locator('.oc-cap').nth(q).click(); [a.plus(k) for k in ns]
        a.done(); ok('numbers follow the photographs', [q for q in a.lines('obs') if '[' in q and q[:2] == 'n2'] == ['n2|Crack to the wall. [1-3]', 'n2|Stain on the ceiling. [4]', 'n2|Gap at the door. [5-6]'], a.lines('obs'))
        ok('captions follow the observations', [re.sub(r'\s+', ' ', q).split('|')[1] for q in a.lines('app-a') if 'Photograph' in q] == ['Photograph 1: Crack to the wall.', 'Photograph 2: Crack to the wall.', 'Photograph 3: Crack to the wall.', 'Photograph 4: Stain on the ceiling.', 'Photograph 5: Gap at the door.', 'Photograph 6: Gap at the door.'], a.lines('app-a'))
        k = "document.querySelectorAll('.phtb .wimg')[%d].style.backgroundImage"; one, two = g.evaluate(k % 0), g.evaluate(k % 1); g.locator('.phtb .wimg').nth(0).click(); g.wait_for_timeout(500); g.locator('.oc-t').nth(1).drag_to(g.locator('.oc-t').nth(0)); a.done(); ok('dragging changes the order', g.evaluate(k % 0) == two and g.evaluate(k % 1) == one)
        r = "document.querySelectorAll('.phtb .wimg')[2].style.aspectRatio"; w0 = g.evaluate(r); g.locator('.phtb .wimg').nth(2).click(); g.wait_for_timeout(500); g.click('.ov-turn'); g.wait_for_timeout(1500); a.done(); w1 = g.evaluate(r); ok('a photograph can be turned', w0.split(' / ') == w1.split(' / ')[::-1], (w0, w1))
        g.locator('p.drawhere').scroll_into_view_if_needed(); a.files(lambda: g.locator('p.drawhere').click(), [picture('plan.png', 1000, 1400, 'gray')]); g.wait_for_timeout(1500); a.part('Appendix C'); a.part('Document Review'); a.idle(); d = a.download(); ph = d.photos(); rows = ph.findall(W + 'tr')
        ok('six photographs and captions in Word', len(rows) == 12 and all(r.find('.//' + W + 'drawing') is not None for r in rows[::2]), len(rows)); ok('numbered through', [re.search(r'Photograph (\d+)', d.txt(r))[1] for r in rows[1::2]] == list('123456'), [d.txt(r) for r in rows[1::2]])
        hs = [int(e.get('cy')) for r in rows[::2] for e in r.iter(WP + 'extent')]; ok('photographs fit their rows', all(h <= 5670 * 635 for h in hs), hs); ids = [e.get('id') for e in d.b.iter(WP + 'docPr')]; ph_ids = [e.get('id') for e in ph.iter(WP + 'docPr')]; ok('every photograph has an id of its own', len(set(ph_ids)) == len(ph_ids), ph_ids)
        ok('starts on a page of its own', rows[0].find('.//' + W + 'pageBreakBefore') is not None); last = [e for e in d.b if e.tag == W + 'p'][-1]; ok('no empty pages at the end', last.find('.//' + W + 'drawing') is not None)
        toc = [q for q in d.paras() if re.match(r'(\d+\.|APPENDIX [A-C]).*\D\d+$', q)]; ok('contents list', any(q.startswith('APPENDIX B') for q in toc) and not any('APPENDIX C' in q or 'Document Review' in q for q in toc), toc); ok('the drawing is in, its placeholder gone', not any('XPutDrawing' in q for q in d.paras()))
        g.locator('.phtb .wimg').nth(5).click(); g.wait_for_timeout(500); g.locator('.oc-t').nth(5).hover(); g.locator('.oc-x').nth(5).click(); a.done(); a.idle(); d = a.download(); ok('taking one out again', len(d.photos().findall(W + 'tr')) == 10); a.idle()
        ok('the two layers say the same', not g.evaluate("StrataDebug().behind"))
        if os.environ.get('STRATA_USER2'):
            print('--- two people'); m = Person(p, 'STRATA_USER2', 'STRATA_PASS2'); m.open(a.j, True); a.line('First paragraph.', 's-disc'); a.type('Changed by one.'); m.line('Third paragraph.', 's-disc'); m.type('Changed by two.'); a.idle(); m.idle(); g.wait_for_timeout(4000); a.idle(); m.idle(); ok('one window looks after the Word file', g.evaluate('StrataDebug().lead') and not m.g.evaluate('StrataDebug().lead'))
            for q, who in ((a, 'one'), (m, 'two')): ok(f'both changes with {who}', all('n|Changed by %s.' % z in q.lines('disc') for z in ('one', 'two')), q.lines('disc'))
            m.window([picture('new.png', 800, 600, 'purple')], '.ob-more'); m.g.locator('.oc-cap').nth(0).click(); m.plus(5 if m.g.locator('.og-it').count() == 6 else 6); m.done(); m.idle(); g.wait_for_timeout(9000); a.idle(); ok('a colleague sees the new photograph', g.evaluate("document.querySelectorAll('.phtb .wimg.has').length") == 6, [q.g.evaluate("[document.querySelectorAll('.phtb .wimg.has').length,StrataObsDebug()&&StrataObsDebug().ph.length,document.querySelector('#ws-status').textContent]") for q in (a, m)]); ok('no script errors (two)', not m.errs, m.errs); m.b.close()
        ok('no script errors', not a.errs, a.errs)
    finally:
        for j in set(made): a.api('DELETE', '/jobs/' + j)
print(sum(res), 'of', len(res)); sys.exit(0 if all(res) else 1)
