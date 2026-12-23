#!/usr/bin/env python3
"""The photographs and observations window, worked with mouse and keyboard, up to the downloaded Word file.

   STRATA_URL=http://localhost:8888/index.php STRATA_USER=.. STRATA_PASS=.. python3 photos.py

   Needs: pip install playwright lxml pillow; a Strata with ONLYOFFICE and the engineering report template. Every picture and
   word here is made up. The job it makes is removed at the end."""
import io, os, re, sys, tempfile, zipfile
from PIL import Image, ImageDraw
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'by_hand.py'), encoding='utf-8').read()
exec(src[src.index('import io'):src.index('with sync_playwright()')])  # Person, Docx and the helpers of the by-hand test
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'

def photo(n, w, h, c):
    i = Image.new('RGB', (w, h), c); d = ImageDraw.Draw(i)
    for q in range(0, w, 40): d.line((q, 0, w - q, h), fill=(q * 7 % 255, q * 3 % 255, 90), width=5)
    d.rectangle((w * .45, h * .45, w * .55, h * .55), fill='white'); d.text((20, 20), n, fill='white'); return i
def pdf(name, pics): f = os.path.join(T, name); pics[0].save(f, save_all=True, append_images=pics[1:], resolution=96); return f
def docx(name, pics):
    f = os.path.join(T, name); z = zipfile.ZipFile(f, 'w'); R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    # the second picture of the file comes first in the text
    for i, p in enumerate(pics): b = io.BytesIO(); p.save(b, 'JPEG'); z.writestr(f'word/media/i{i}.jpg', b.getvalue())
    z.writestr('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + ''.join(f'<Relationship Id="r{i}" Type="{R}/image" Target="media/i{i}.jpg"/>' for i in range(len(pics))) + '</Relationships>')
    z.writestr('word/document.xml', f'<w:document xmlns:w="{W[1:-1]}" xmlns:a="{A[1:-1]}" xmlns:r="{R}"><w:body>' + ''.join(f'<w:p><w:r><a:blip r:embed="r{i}"/></w:r></w:p>' for i in reversed(range(len(pics)))) + '</w:body></w:document>'); z.close(); return f
P = [photo(f'a{i}', *s, c) for i, (s, c) in enumerate([((1200, 900), 'navy'), ((900, 1200), 'darkred'), ((2000, 700), 'darkgreen'), ((60, 60), 'black')])]
D = [photo('d0', 1000, 750, 'purple'), photo('d1', 800, 600, 'teal')]; big = os.path.join(T, 'IMG 1.jpg'); photo('big', 4800, 3600, 'saddlebrown').save(big, quality=95)

with sync_playwright() as p:
    a = Person(p); g = a.g
    try:
        a.new('12 Example Street, Testville QLD 4000'); ok('one empty frame to start with', g.evaluate("document.querySelectorAll('.phtb tr').length") == 2)
        print('--- where they come from'); g.click('.ph-open'); g.wait_for_timeout(300); g.set_input_files('.os-drop input', [pdf('Report.pdf', P), docx('Notes.docx', D), big]); ok('gold numbers show the order', g.evaluate("[...document.querySelectorAll('.os-it.on')].map(b=>b.querySelector('.ob-n').textContent+b.querySelector('.os-name').textContent)") == ['1Report.pdf', '2Notes.docx', '3IMG 1.jpg'])
        g.locator('.os-it').nth(0).click(); g.locator('.os-it').nth(0).click(); ok('chosen again, it goes to the end', g.evaluate("[...document.querySelectorAll('.os-it .ob-n')].map(b=>b.textContent)") == ['3', '1', '2'])
        g.locator('.os-it').nth(1).click(); g.locator('.os-it').nth(2).click(); g.locator('.os-it').nth(1).click(); g.locator('.os-it').nth(2).click(); g.click('.os-ok'); g.wait_for_timeout(500); until(g, "!document.querySelector('#st-obs.busy')")
        ok('order of the documents, then of the pages, without the icon', g.evaluate("[...document.querySelectorAll('.og-it')].map(x=>x.title)") == ['Report, page 1', 'Report, page 2', 'Report, page 3', 'Notes, picture 1', 'Notes, picture 2', 'IMG 1.jpg'], g.evaluate("[...document.querySelectorAll('.og-it')].map(x=>x.title)"))
        print('--- the large photograph'); st = g.locator('.ov-stage').bounding_box(); cx, cy = st['x'] + st['width'] / 2, st['y'] + st['height'] / 2; im = lambda: g.evaluate("(()=>{const a=document.querySelector('.ov-stage img').getBoundingClientRect(),b=document.querySelector('.ov-stage').getBoundingClientRect();return [a.left-b.left,a.top-b.top,b.right-a.right,b.bottom-a.bottom].map(Math.round)})()")
        g.locator('.og-it').nth(1).click(); q = im(); ok('a tall one fills the height, its sides stay empty', q[1] == 0 == q[3] and q[0] > 50 and abs(q[0] - q[2]) < 2, q); g.locator('.og-it').nth(2).click(); q = im(); ok('a very wide one fills the box and nothing stands out', q[1] == 0 == q[3] and q[0] < 0 and q[2] < 0, q)
        g.locator('.og-it').nth(0).click(); g.mouse.click(st['x'] + st['width'] - 15, cy); ok('right side: the next one', '2 of 6' in g.inner_text('.ov-name')); g.mouse.click(st['x'] + 15, cy); ok('left side: the one before', '1 of 6' in g.inner_text('.ov-name'))
        g.mouse.move(st['x'] + 15, cy); g.wait_for_timeout(80); ok('the pointer is the arrow, and there is no button', 'svg' in g.evaluate("getComputedStyle(document.querySelector('.ov-stage')).cursor") and g.evaluate("getComputedStyle(document.querySelector('.ov-stage'),'::before').content") in ('none', 'normal'))
        g.mouse.move(cx, cy); [(g.mouse.wheel(0, -300), g.wait_for_timeout(50)) for _ in range(3)]; g.mouse.down(); g.mouse.move(cx + 2000, cy + 2000, steps=6); g.mouse.up(); q = im(); fx = round(g.evaluate("document.querySelector('.ov-frame').offsetLeft")); ok('it cannot be dragged out of its frame', abs(q[0] - fx) < 2 and q[1] == 0, [q, fx])
        g.click('[data-m=circle]'); g.click('[data-m=arrow]'); z = g.evaluate("document.querySelector('.ov-z').value"); g.click('.ov-add'); g.wait_for_timeout(150); ok('added with the button, on to the next one', '2 of 6' in g.inner_text('.ov-name') and g.locator('.oc-t').count() == 1)
        print('--- captions'); a.plus(1); g.locator('.oc.on .oc-cap').click(); a.type('Cracking and separation of masonry observed'); g.locator('.oc.on .oc-own').nth(1).click(); g.wait_for_timeout(150); a.type('Crack width of 4 mm measured'); g.locator('.oc.on .oc-cap').click(); g.keyboard.press('Enter'); g.wait_for_timeout(150); ok('Enter starts the next observation', g.locator('.oc').count() == 2)
        a.plus(2); g.locator('.oc.on .oc-cap').click(); a.paste('Long words of a caption that goes on ' * 12); v = g.locator('.oc.on .oc-cap').input_value(); ok('a pasted caption is cut at two lines, at a word', 60 < len(v) < 260 and v.split(' ')[-1] in 'Long words of a caption that goes on'.split(), v)
        n = len(v); g.keyboard.press('End'); a.type(' and a good many more words that do not fit any more at all'); ok('typing stops at two lines', len(g.locator('.oc.on .oc-cap').input_value()) < n + 40); g.keyboard.press('Control+a'); a.type('Wide view of the fence')
        g.click('.on-h'); a.type('Internal'); g.keyboard.press('Enter'); g.wait_for_timeout(150); a.plus(5); g.locator('.og-it').nth(3).drag_to(g.locator('.oc.on .oc-tiles')); g.wait_for_timeout(150); g.locator('.oc.on .oc-cap').click(); a.type('View of the room')
        print('--- into the report'); a.done(); a.idle(); d = a.download()
        o = [q for q in a.lines('obs') if q[:2] != 'u|']; ok('headings, points and numbers', o == ['n|External', 'n2|Cracking and separation of masonry observed. [1-2]', 'n2|Wide view of the fence. [3]', 'n|Internal', 'n2|View of the room. [4-5]'], o); ok('orange where a caption of its own is used', g.evaluate("[document.querySelectorAll('.ed[data-k=obs] .v.o').length,document.querySelectorAll('.phtb .v.o').length]") == [1, 1])
        ph = d.photos(); rows = ph.findall(W + 'tr'); cap = [re.sub(r'\s+', ' ', d.txt(r)) for r in rows[1::2]]; ok('downloaded straight away, every caption is right', cap == ['Photograph 1: Cracking and separation of masonry observed.', 'Photograph 2: Crack width of 4 mm measured.', 'Photograph 3: Wide view of the fence.', 'Photograph 4: View of the room.', 'Photograph 5: View of the room.'], cap)
        ok('the points are in Word too', all(any(d2 == q.split('|')[1] for d2 in d.paras()) for q in o), [q for q in d.paras() if '[' in q]); ex = [[int(e.get(k)) for k in ('cx', 'cy')] for r in rows[::2] for e in r.iter(WP + 'inline') for e in [e.find(WP + 'extent')]]
        ok('every photograph fills the height of its row and stays inside it', len(ex) == 5 and all(abs(h - 3594450) < 40 and w <= 6257290 + 40 for w, h in ex), ex); ok('the rows kept their size', all(r.find(W + 'trPr/' + W + 'trHeight').get(W + 'val') == '5670' for r in rows[::2]))
        geo = [e.get('prst') for e in rows[0].iter(A + 'prstGeom')]; ok('circle and arrow are shapes that can be moved in Word', 'ellipse' in geo and 'straightConnector1' in geo, geo); rel = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', re.sub(r'(Target="[^"]+")([^>]*)(Id="[^"]+")', r'\3\2\1', d.z.read('word/_rels/document.xml.rels').decode())))
        px = [Image.open(io.BytesIO(d.z.read('word/' + rel[next(r.iter(A + 'blip')).get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')]))) for r in rows[::2]]; ok('good copies, cut to what shows, no larger than print needs', px[3].size[1] in range(1150, 1200) and px[0].size[0] < 1200 and all(max(q.size) <= 2100 for q in px), [q.size for q in px]); ok('nothing left over in the file', len([n for n in d.z.namelist() if 'strata_' in n]) == 5, [n for n in d.z.namelist() if 'strata_' in n])
        print('--- open again'); g.locator('.phtb .wimg').nth(0).click(); g.wait_for_timeout(600); ok('it remembers the zoom, the marks and the gallery', g.evaluate("document.querySelector('.ov-z').value") == z and g.locator('.ov-stage .gd').count() == 2 and g.locator('.og-it').count() == 6, (z, g.evaluate("document.querySelector('.ov-z').value"))); g.keyboard.press('Escape'); until(g, "!document.querySelector('#st-obs')")
        a.pick('Cracking and separation', 'Crack width of 4 mm measured.', 'obs'); a.fill('Wide view of the fence', 'Fence seen from the street', 'obs'); g.wait_for_timeout(500); g.click('.ph-open'); g.wait_for_timeout(500); ok('words changed in the report are in the window', g.locator('.oc-cap').nth(1).input_value().startswith('Fence seen from the street')); a.done(); ok('and the choice is kept', 'n2|Crack width of 4 mm measured. [1-2]' in a.lines('obs'), a.lines('obs')); ok('the caption follows', any('3: Fence seen from the street.' in re.sub(r'\s+', ' ', q) for q in a.lines('app-a')), a.lines('app-a'))
        a.open(a.j); g.click('.ph-open'); g.wait_for_timeout(700); ok('also after loading the page again', g.locator('.og-it').count() == 6 and g.locator('.oc-t').count() == 5); a.done()
        print('--- Word stays usable while a picture changes'); a.idle(); g.click('.ws-peek'); g.wait_for_timeout(1500); g.click('.ws-peek'); g.wait_for_timeout(600); g.locator('.phtb .wimg').nth(1).click(); g.wait_for_timeout(500); g.click('[data-m=box]'); a.done(); g.click('.ws-peek'); g.wait_for_timeout(300)
        seen = g.evaluate("new Promise(ok=>{let c=0,n=0,t=setInterval(()=>{if(!document.querySelector('#ww-cover').hidden)c++;if(document.querySelectorAll('.ww-holder').length>1)n++;if(document.querySelectorAll('.ww-holder').length===1&&n&&!StrataDebug().stale){clearInterval(t);ok([c,n])}},50);setTimeout(()=>ok([c,n,'late']),60000)})"); ok('a new copy came in without covering the page', seen[0] == 0 and seen[1] > 0 and len(seen) == 2, seen)
        ok('no script errors', not a.errs, a.errs)
    finally:
        for j in set(made): a.api('DELETE', '/jobs/' + j)
print(sum(res), 'of', len(res)); sys.exit(0 if all(res) else 1)
