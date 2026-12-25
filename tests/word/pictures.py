#!/usr/bin/env python3
"""Pictures: moved, cut and pasted, the pages of Appendix C, and two people with photographs in one job.
   Runs like by_hand.py, with STRATA_USER2 and STRATA_PASS2 for the second half. Everything here is made up."""
import json, os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'together.py'), encoding='utf-8').read()
exec(compile(src[:src.index('\nwith sync_playwright()')].replace('os.path.abspath(__file__)', repr(os.path.abspath(__file__))), 'together.py', 'exec'))
def order(s, k='disc'): return s.g.evaluate("k=>[...document.querySelectorAll(`.ed[data-k=\"${k}\"] p`)].map(p=>p.querySelector('.wimg.has')?'[pic]':p.textContent.trim()).filter(Boolean)", k)
def in_word(d, a, b):  # what stands between two lines in the file
    o = []; on = False
    for p in d.b.iter(W + 'p'):
        t = d.txt(p).strip()
        if a in t: on = True
        if on and (t or p.find('.//' + W + 'drawing') is not None): o.append('[pic]' if p.find('.//' + W + 'drawing') is not None and not t else t)
        if b in t and on: break
    return o
def lines_at(s, t, sec='s-disc'): x = s.box(t, sec); s.g.mouse.move(x[0] + 5, x[1]); s.g.wait_for_timeout(400)

with sync_playwright() as p:
    a = Person(p); g = a.g; ps = [a]
    try:
        a.new('12 Example Street, Testville QLD 4000'); a.idle(); a.line('X[DiscussionHere]X', 's-disc'); a.paste('Line one here.\r\nLine two here.\r\nLine three here.'); a.idle()
        if os.environ.get('ONLY') != 'people':
          print('--- a picture in the text'); lines_at(a, 'Line one'); a.files(lambda: g.click('#ppic'), [picture('wall.png', 900, 600, '#246')]); until(g, "document.querySelector('.ed[data-k=disc] .wimg.has')"); g.wait_for_timeout(300); a.type('The wall'); a.idle()
          ok('it stands behind its line', order(a)[:3] == ['Line one here.', '[pic]', 'Figure 3: The wall'], order(a)); w = g.locator('.ed[data-k=disc] .wimg.has').first; w.hover(); g.wait_for_timeout(300); g.click('#phctl [data-a=down]'); g.wait_for_timeout(300)
          ok('Move down takes the caption along', order(a) == ['Line one here.', 'Line two here.', '[pic]', 'Figure 3: The wall', 'Line three here.'], order(a)); a.idle(); d = a.download(); q = in_word(d, 'Line one here', 'Line three here'); ok('in Word too', q == ['Line one here.', 'Line two here.', '[pic]', 'Figure 3: The wall', 'Line three here.'], q)
          g.evaluate("(()=>{const e=document.querySelector('.ed[data-k=disc]'),i=[...e.childNodes].findIndex(p=>p.querySelector&&p.querySelector('.wimg')),r=document.createRange();r.setStart(e,i);r.setEnd(e,i+2);e.focus();const q=getSelection();q.removeAllRanges();q.addRange(r)})()"); g.keyboard.press('Control+x'); g.wait_for_timeout(400); ok('cut out', order(a) == ['Line one here.', 'Line two here.', 'Line three here.'], order(a))
          end_of(a, 'Line three here'); g.keyboard.press('Control+v'); g.wait_for_timeout(500); ok('and pasted with its caption', order(a) == ['Line one here.', 'Line two here.', 'Line three here.', '[pic]', 'Figure 3: The wall'], order(a)); a.idle(); d = a.download(); q = in_word(d, 'Line three here', 'The wall'); ok('Word has it once, in the new place', q == ['Line three here.', '[pic]', 'Figure 3: The wall'] and sum('The wall' in z for z in d.paras()) == 1, q)
          print('--- Appendix C'); g.locator('.rail-go', has_text='Appendix C').click(); g.wait_for_timeout(400); a.files(lambda: g.locator('[data-id=s-app-c] .dr-add').click(), [picture(f'page{i}.png', 1000, 1414, c) for i, c in ((1, '#eee'), (2, '#dde'), (3, '#edd'))]); until(g, "document.querySelectorAll('.ed[data-k=app-c] .wimg.has').length===3", 40); a.idle(); d = a.download()
          body = [e for e in d.b if e.tag in (W + 'p', W + 'tbl')]; i = max(n for n, e in enumerate(body) if 'APPENDIX C' in d.txt(e)); after = [e for e in body[i + 1:] if e.find('.//' + W + 'drawing') is not None]; ok('three pages behind the title', len(after) == 3, len(after)); ok('kept after a reload', (g.reload(), until(g, "document.querySelectorAll('.ed[data-k=app-c] .wimg.has').length===3", 40))[1]); a.idle()
          print('--- the last look'); g.click('#ws-export-btn'); g.locator('#st-menu button', has_text='Final review').click(); until(g, "document.querySelector('#st-modal-body li.go')", 60); t = g.locator('#st-modal-body li.go').first; t.click(); g.wait_for_timeout(500); ok('a click on a finding closes the list and goes there', not g.is_visible('#st-modal'))
          print('--- a tab of its own'); s2 = a.c.new_page(); s2.goto(B + '/apps/strata/job/' + a.j + '?standalone=1'); until(s2, "document.querySelectorAll('#page section.sec').length>3"); s2.click('#ws-export-btn', timeout=4000); ok('Export can be pressed', s2.is_visible('#m-exp-word')); s2.close(); g.wait_for_timeout(1000)
        if os.environ.get('STRATA_USER2'):
            print('--- two people with photographs'); b = Person(p, 'STRATA_USER2', 'STRATA_PASS2'); ps.append(b); b.open(a.j, True)
            for s, c, n in ((a, '#a44', 'one'), (b, '#4a4', 'two')): s.g.locator('.rail-go', has_text='Appendix A').click(); s.g.wait_for_timeout(500); s.g.click('.ph-open'); s.g.wait_for_timeout(500); s.g.click('.ob-more') if not s.g.query_selector('.os-drop') else None; s.g.wait_for_timeout(200); s.g.set_input_files('.os-drop input', [picture(f'{n}{i}.png', 1200, 900, c) for i in (1, 2)]); s.g.click('.os-ok'); s.g.wait_for_timeout(600); until(s.g, "!document.querySelector('#st-obs.busy')"); s.g.locator('.on-o').click() if s.g.locator('.oc-cap').last.input_value() else None; s.g.locator('.oc-cap').last.click(); s.g.keyboard.type(f'Crack seen by {n}'); [(s.g.locator(f'.og-it[title="{n}{i}.png"]').hover(), s.g.locator(f'.og-it[title="{n}{i}.png"] .og-add').click()) for i in (1, 2)]
            a.g.click('.ob-done'); b.g.click('.ob-done'); until(a.g, "!document.querySelector('#st-obs')", 30); until(b.g, "!document.querySelector('#st-obs')", 30); a.g.wait_for_timeout(4000); settle(ps)
            for n, s in enumerate(ps): o = s.lines('obs'); ph = [z for z in s.lines('app-a') if 'Photograph' in z]; ok(f'page {n + 1}: both observations and all four photographs', any('Crack seen by one' in z for z in o) and any('Crack seen by two' in z for z in o) and len(ph) == 4 and s.g.evaluate("document.querySelectorAll('.phtb .wimg.has').length") == 4, (o, ph))
            d = ps[1].download(); ok('and in the finished file', len(d.photos().findall(W + 'tr')) == 8 and sum('Crack seen by' in z and 'Photograph' not in z for z in d.paras()) == 2, [z for z in d.paras() if 'Crack' in z])
            print('--- a picture and typing in the same section'); n0 = order(a).count('[pic]'); end_of(b, 'Line one here'); a.files(lambda: (lines_at(a, 'Line two'), a.g.click('#ppic')), [picture('roof.png', 700, 500, '#852')]); b.type(' And more was typed here meanwhile.'); until(a.g, "document.querySelectorAll('.ed[data-k=disc] .wimg.has').length===" + str(n0 + 1), 40); settle(ps)
            for n, s in enumerate(ps): z = order(s); ok(f'page {n + 1}: the picture and the words', z.count('[pic]') == n0 + 1 and 'Line one here. And more was typed here meanwhile.' in z, z)
            print('--- a drawing while a colleague types'); end_of(b, 'Line one here'); a.g.locator('p.drawhere').scroll_into_view_if_needed(); a.files(lambda: a.g.locator('p.drawhere').click(), [picture('layout.png', 1400, 1000, '#8ab')]); b.type(' During the drawing.'); settle(ps)
            for n, s in enumerate(ps): ok(f'page {n + 1} shows it', until(s.g, "document.querySelectorAll('#page [data-k=app-b] .wimg.has').length===1&&!document.querySelector('#page p.drawhere')", 40))
            b.g.reload(); b.open(a.j, True); settle(ps); ok('still there after a reload', until(b.g, "document.querySelectorAll('#page [data-k=app-b] .wimg.has').length===1", 40)); d = b.download(); ok('and the download does not call it missing', 'drawing in Appendix B' not in b.note and not any('XPutDrawingHereX' in x for x in d.paras()), b.note); [s.g.keyboard.press('Escape') for s in ps]
            print('--- structure notes'); 
            for s in ps: s.g.locator('.struct-pill').click(); s.g.wait_for_timeout(300)
            e = "([t])=>{const d=document.querySelector('#st-struct-ed');d.focus();const r=document.createRange();r.selectNodeContents(d);r.collapse(false);const q=getSelection();q.removeAllRanges();q.addRange(r);document.execCommand('insertParagraph');document.execCommand('insertText',false,t)}"
            a.g.evaluate(e, ['Note of one']); settle(ps); b.g.evaluate(e, ['Note of two']); settle(ps); a.g.evaluate(e, ['Third note']); settle(ps); t = plain(server(a)['blocks']['disc_step1']); ok('everybody keeps the notes of the others', all(z in t for z in ('Note of one', 'Note of two', 'Third note')), t[-200:]); [s.g.click('#st-struct-close') for s in ps]
            print('--- both press Export in the same second'); q = sentence('Final'); end_of(a, 'Line three here'); a.type(' ' + q); settle(ps); files = []
            for s in ps: s.g.on('download', lambda d: files.append(d)); s.g.click('#ws-export-btn')
            for s in ps: s.g.click('#m-exp-word')
            t = time.time()
            while len(files) < 2 and time.time() - t < 150: a.g.wait_for_timeout(500); b.g.wait_for_timeout(100)
            ok('both get a file', len(files) == 2); ok('and both have the last words', all(q in ' '.join(re.sub(r'\s+', ' ', z) for z in Docx(f.path()).paras()) for f in files)); settle(ps)
            print('--- start again from the template while a colleague types'); [s.g.keyboard.press('Escape') for s in ps]; a.g.wait_for_timeout(300); L = lead(ps); o = [s for s in ps if s is not L][0]; end_of(o, 'Line two here'); L.g.click('#ws-export-btn'); L.g.click('#m-exp-new'); q = sentence('Again'); o.type(' ' + q); settle(ps, 90); ok('no line is there twice', all(sum(q in z for z in s.lines('disc')) == 1 for s in ps), [s.lines('disc') for s in ps]); w = ' '.join(lead(ps).word()); ok('in Word neither', w.count(q) == 1 and w.count('Line three here.') == 1, (w.count(q), w.count('Line three here.')))
            ok('no script errors', not any(s.errs for s in ps), [s.errs for s in ps])
    finally:
        for j in set(made): a.api('DELETE', '/jobs/' + j)
print(sum(res), 'of', len(res)); sys.exit(0 if all(res) else 1)
