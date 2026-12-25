#!/usr/bin/env python3
"""The appendices, up to the downloaded Word file: photo slots that were never used, one drawing and several, and the appendix that
   belongs to Document Review.

   STRATA_URL=http://localhost:8888/index.php STRATA_USER=.. STRATA_PASS=.. python3 appendices.py

   Needs the same as by_hand.py. Every address and picture here is made up. The jobs it makes are removed at the end."""
import hashlib, os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'by_hand.py'), encoding='utf-8').read()
exec(compile(src[:src.index('\nwith sync_playwright()')], 'by_hand.py', 'exec'))
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'; A_ = '{http://schemas.openxmlformats.org/drawingml/2006/main}'

def plans(name, sizes):
    ims = []
    for i, (w, h) in enumerate(sizes):
        im = Image.new('RGB', (w, h), 'white'); d = ImageDraw.Draw(im); d.rectangle((40, 40, w - 40, h - 40), outline='black', width=6); d.line((40, 40, w - 40, h - 40), fill=(200, 30 * i, 0), width=8); d.text((80, 80), f'Plan {i + 1}', fill='black'); ims.append(im)
    f = os.path.join(T, name); ims[0].save(f, save_all=True, append_images=ims[1:], resolution=120); return f
def draw(s): return s.g.evaluate("(()=>{const f=StrataDebug().base.fig;return [...document.querySelectorAll('#page [data-k=app-b] p')].filter(p=>p.querySelector('.wimg')).map(p=>f[p.dataset.wp!=null?'w'+p.dataset.wp:p.dataset.pid]).map(x=>x&&x.name)})()")
def bar(s): return s.g.evaluate("[...document.querySelectorAll('[data-id=s-app-b] .drbar')].map(b=>b.innerText.replace(/\\s+/g,' ').trim())")
def off(s): return s.g.evaluate("StrataDebug().base.off")
def media(d, e):
    rel = {r.get('Id'): r.get('Target') for r in etree.fromstring(d.z.read('word/_rels/document.xml.rels'))}
    return [hashlib.sha1(d.z.read('word/' + rel[b.get(REL + 'embed')])).hexdigest() for b in e.iter(A_ + 'blip') if b.get(REL + 'embed')]
def big(d): # drawings of an appendix page: position in the file, page break before, size in cm
    o = []
    for p in d.b.iter(W + 'p'):
        x = p.find('.//' + WP + 'inline/' + WP + 'extent')
        if x is not None and not any(q.tag == W + 'tbl' for q in p.iterancestors()) and int(x.get('cy')) > 6500000: o.append((p.find(W + 'pPr/' + W + 'pageBreakBefore') is not None, round(int(x.get('cx')) / 36e4, 1), round(int(x.get('cy')) / 36e4, 1)))
    return o
def add(s, files):
    g = s.g; g.locator('[data-id=s-app-b] .dr-add').scroll_into_view_if_needed(); g.click('[data-id=s-app-b] .dr-add'); g.wait_for_timeout(300)
    with g.expect_file_chooser() as f: g.click('.pk-pc')
    f.value.set_files(files)

with sync_playwright() as p:
    a = Person(p); g = a.g
    try:
        print('--- a job from before the photographs window'); a.new('41 Appendix Street, Testville QLD 4000'); a.idle()
        page = a.api('GET', '/jobs/' + a.j + '/template')['j']; page = (page.get('processed') or page['template']['processed'])['page']
        g.goto(B + '/apps/files/'); old = g.evaluate("""([h])=>{const d=document.createElement('div');d.innerHTML=h;const e=d.querySelector('[data-k=app-a]'),r=[...e.querySelectorAll('table tr')];
          [...e.querySelectorAll('td p')].filter(p=>/^Photograph/.test(p.textContent.trim())).slice(0,7).forEach((p,i)=>{if(i===4)return;p.innerHTML=p.innerHTML.replace(/x{4,}/,'Old caption '+(i+1))});return e.innerHTML}""", [page])
        r = a.api('GET', '/jobs/' + a.j)['j']; j = r.get('job', r); 
        st = dict(j.get('state') or {}); st['off'] = [x for x in st.get('off', []) if x != 's-app-c']; st['off'] += [] if 's-review' in st['off'] else ['s-review']; st.pop('revapp', None)
        q = a.api('PATCH', '/jobs/' + a.j, {'blocks': {'app-a': old}, 'state': st, 'version': j.get('version')}); a.api('DELETE', '/jobs/' + a.j + '/word'); a.open(a.j); a.idle()
        cap = [x.split('|')[1] for x in a.lines('app-a') if 'Photograph' in x]; ok('slots after the last one used are gone from the page', len(cap) == 7 and 'Old caption 7' in cap[-1], (q, len(cap), cap[-2:]))
        ok('Appendix C went along with Document Review', 's-app-c' in off(a), off(a))
        d = a.download(); m = a.note; t = [x for x in d.paras() if x.startswith('Photograph') and ':' in x[:16]]; ok('and from the download', len(t) == 7 and 'Old caption 7' in t[-1], t)
        ok('numbered through', [re.match(r'Photograph (\d+)', x)[1] for x in t] == list('1234567'), t)
        grey = set(media(d, d.photos())); ok('one grey picture stands in every empty frame, not the sample photograph', len(grey) == 1 and len(media(d, d.photos())) == 7, grey)
        from io import BytesIO; rel = {r.get('Id'): r.get('Target') for r in etree.fromstring(d.z.read('word/_rels/document.xml.rels'))}; b = next(d.photos().iter(A_ + 'blip')); im = Image.open(BytesIO(d.z.read('word/' + rel[b.get(REL + 'embed')]))).convert('RGB'); c = im.getpixel((im.width // 4, im.height // 4)); ok('it is plain grey', max(c) - min(c) < 10 and c[0] > 200, c)
        ok('the download says what is missing', 'Photographs 1 to 4, 6 to 7' in m and 'Photograph 5 is an empty slot' in m and 'drawing in Appendix B' in m and 'Figure 1' in m, m); ok('no Appendix C', not any('REVIEWED DOC' in x for x in d.paras()))
        print('--- Document Review and its appendix'); a.part('Document Review'); ok('both come back', not {'s-review', 's-app-c'} & set(off(a)), off(a)); a.part('Document Review'); ok('both go', {'s-review', 's-app-c'} <= set(off(a)), off(a))
        g.click('#ws-undo'); g.wait_for_timeout(300); ok('one step back brings both', not {'s-review', 's-app-c'} & set(off(a)), off(a)); a.part('Document Review'); a.part('Appendix C'); a.idle(); g.reload(); until(g, "document.querySelectorAll('#page section.sec').length>3"); a.idle(); ok('Appendix C can stay on its own when it is put back by hand', 's-app-c' not in off(a) and 's-review' in off(a), off(a)); a.part('Appendix C'); a.idle()
        print('--- one drawing'); one = picture('site plan.png', 1800, 1200, '#dde'); add(a, [one]); until(g, "document.querySelectorAll('.pk-card').length===0"); until(g, "document.querySelectorAll('#page [data-k=app-b] .wimg.has').length===1"); a.idle(); ok('one drawing, turned', bar(a) == ['1 drawing Add more drawings'] and g.evaluate("(()=>{const f=StrataDebug().base.fig,k=Object.keys(f).find(k=>f[k].name==='site plan.png');return f[k].h>f[k].w})()"), bar(a))
        d = a.download(); ok('it fills its page in the download, and the placeholder is gone', len(big(d)) == 1 and not any('PutDrawing' in x for x in d.paras()), big(d))
        print('--- five drawings'); pdf = plans('set of plans.pdf', [(1700, 1200), (1200, 1700), (1700, 1200), (1200, 1700)]); g.click('[data-id=s-app-b] .dr-add'); g.wait_for_timeout(300)
        with g.expect_file_chooser() as f: g.click('.pk-pc')
        f.value.set_files([pdf]); g.wait_for_selector('.pk-ex .pk-it', timeout=60000); g.wait_for_timeout(500); it = g.locator('.pk-ex .pk-it', has_text='Whole page'); ok('every page of the PDF can be chosen', it.count() == 4, it.count())
        for i in (1, 0, 2, 3): it.nth(i).click(); g.wait_for_timeout(80)
        ok('in the order they were clicked', [it.nth(i).get_attribute('data-n') for i in range(4)] == ['2', '1', '3', '4'] and g.inner_text('.pk-ok') == 'Add 4'); g.click('.pk-ok'); until(g, "document.querySelectorAll('#page [data-k=app-b] .wimg.has').length===5"); a.idle(); n = draw(a)
        ok('five drawings in that order', bar(a) == ['5 drawings, each on its own page Add more drawings'] and [re.search(r'age (\d)', x)[1] if 'age ' in x else 'plan' for x in n] == ['plan', '2', '1', '3', '4'], (bar(a), n))
        g.reload(); until(g, "document.querySelectorAll('#page section.sec').length>3"); a.idle(); ok('still there after a refresh', draw(a) == n, draw(a)); d = a.download(); o = big(d)
        ok('five pages of drawings in the download', len(o) == 5 and [x[0] for x in o[1:]] == [True] * 4 and all(x[2] > x[1] and x[2] > 20 for x in o), o); k = [x for x in d.b.iter(W + 'p') if x.find('.//' + A_ + 'blip') is not None and not any(q.tag == W + 'tbl' for q in x.iterancestors())][-5:]; ok('five different ones', len({y for x in k for y in media(d, x)}) == 5)
        def over(i, what): w = g.locator('#page [data-k=app-b] .wimg').nth(i); w.scroll_into_view_if_needed(); w.hover(); g.wait_for_timeout(200); g.click(f'#phctl [data-a={what}]'); g.wait_for_timeout(500)
        over(2, 'up'); m = draw(a); ok('one moves up', m == [n[0], n[2], n[1], n[3], n[4]], m); over(0, 'rm'); ok('the first is taken out and the others move up', draw(a) == m[1:], draw(a)); g.keyboard.press('Control+z'); g.wait_for_timeout(400); ok('undo', draw(a) == m, draw(a)); g.keyboard.press('Control+y'); g.wait_for_timeout(400); a.idle()
        d = a.download(); ok('four in the download', len(big(d)) == 4, big(d))
        for i in range(4): over(0, 'rm')
        a.idle(); ok('all taken out: the place is empty again', bar(a) == ['No drawing yet Add drawings'] and g.locator('#page p.drawhere').count() == 1, bar(a)); d = a.download(); ok('and the download says so', 'drawing in Appendix B' in a.note and any('XPutDrawingHereX' in x for x in d.paras()) and not big(d), (a.note, big(d)))
        print('--- a line after a heading'); a.line('Resultant Damage', 'c-result'); g.keyboard.press('End'); g.keyboard.press('Enter'); a.type('Nothing was found to be damaged.'); g.wait_for_timeout(300); t = g.evaluate("[...document.querySelectorAll('#page [data-id=c-result] .ed>*')].slice(0,2).map(n=>n.tagName+' '+n.className+' '+n.textContent)"); ok('it is a numbered point', t == ['H3  Resultant Damage', 'P n Nothing was found to be damaged.'], t); a.idle(); ok('and it is in Word', 'n|Nothing was found to be damaged.' in a.word(), [x for x in a.word() if 'Nothing' in x]); ok('and in the download', 'Nothing was found to be damaged.' in a.download().paras())
        n = [0]
        def lost(r): n[0] += 1; r.fulfill(status=500, content_type='application/json', body='{"error":"The editor has not finished saving. Try again in a few seconds."}') if n[0] == 1 else r.continue_()
        g.route('**/word/finished*', lost); d = a.download(); ok('an editor that lost touch is replaced, and the download still comes with everything', n[0] == 2 and 'Nothing was found to be damaged.' in d.paras(), n); g.unroute('**/word/finished*')
        ok('no script errors', not a.errs, a.errs)
    finally:
        for j in set(made): a.api('DELETE', '/jobs/' + j)
print(sum(res), 'of', len(res)); sys.exit(0 if all(res) else 1)
