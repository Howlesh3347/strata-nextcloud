#!/usr/bin/env python3
"""Does Strata say what is going on, and does "one person at a time" hold? The same settings as by_hand.py, with STRATA_USER
   (an admin), STRATA_USER2 and STRATA_PASS2. Every address, name and picture here is made up. The jobs are removed at the end."""
import json, os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'by_hand.py'), encoding='utf-8').read()
exec(compile(src[:src.index('\nwith sync_playwright()')], 'by_hand.py', 'exec'))
SHOT = os.environ.get('SHOTS', '')
def shot(s, n):
    if SHOT: s.g.screenshot(path=f'{SHOT}/{n}.png')
def chip(s): return s.g.evaluate("(()=>{const c=document.querySelector('#ws-wordst');return c.hidden?'':c.querySelector('.t').textContent})()")
def spin(s): return s.g.evaluate("getComputedStyle(document.querySelector('#ws-wordst .ww-spin')).display!=='none'")
def panel(s): return s.g.evaluate("[...document.querySelectorAll('#st-work .wk')].map(w=>w.innerText.replace(/\\s+/g,' ')).join(' / ')")
def seen(s, js, t, step=100):  # everything that was shown until js is true
    out = []; e = time.time() + t
    while time.time() < e:
        q = panel(s)
        if q and (not out or out[-1] != q): out.append(q)
        if s.g.evaluate(js): return out
        s.g.wait_for_timeout(step)
    raise Exception('never: ' + js + ' ' + str(out))
def one(s, on): return s.api('PUT', '/admin/access', {'one_person': on})
def at(s, j): s.j = j; s.g.goto(B + '/apps/strata/job/' + j)
def shut(s): return s.g.is_visible('#tab-locked')
IN = "!document.querySelector('#tab-workspace').hidden&&document.querySelectorAll('#page section.sec').length>3"

with sync_playwright() as p:
    a = Person(p); g = a.g; b = None
    try:
        a.new('12 Example Street, Testville QLD 4000')
        print('--- the Word file behind the page')
        first = [chip(a)]; e = time.time() + 90
        while time.time() < e and first[-1] != 'Word up to date':
            g.wait_for_timeout(300); c = chip(a)
            if c != first[-1]: first.append(c); shot(a, 'chip-' + str(len(first)))
        ok('a new job: says that Word opens, then that it is up to date', first[-1] == 'Word up to date' and any(c in ('Opening Word', 'Making Word file') for c in first), first); a.idle()
        a.line('X[DiscussionHere]X', 's-disc'); a.paste('First paragraph.\r\nSecond paragraph.'); a.idle(); g.wait_for_timeout(1500); ok('single words do not make it flicker', chip(a) == 'Word up to date', chip(a))
        a.part('Appendix B'); until(g, "/syncing/.test(document.querySelector('#ws-wordst').textContent)", 5); ok('a part taken out: Word is catching up, with a turning ring', spin(a)); g.wait_for_timeout(6500); s6 = g.inner_text('#ws-wordst'); shot(a, 'late')
        ok('it counts the seconds', re.search(r'\d+ s$', s6) or s6 == 'Word up to date', s6); ok('it says that work can go on', 'You can go on working' in g.get_attribute('#ws-wordst', 'title') or s6 == 'Word up to date')
        until(g, "document.querySelector('#ws-wordst .t').textContent==='Word up to date'", 90); d = g.evaluate("(()=>{const d=StrataDebug();return [d.stale,d.behind]})()"); ok('up to date is true when it says so', d == [False, False], d); ok('the ring is gone', not spin(a))
        a.g.locator('.rail-go').first.click(); peek = g.locator('#ws-peek, .ws-peek').first
        print('--- a download says what it is doing'); a.part('Appendix B'); g.wait_for_timeout(300); g.click('#ws-export-btn'); g.wait_for_timeout(200)
        with g.expect_download(timeout=150000) as dl:
            g.click('#m-exp-word'); l = seen(a, "document.querySelector('#ws-status').textContent==='Word file downloaded'", 150); 
        print('     ', l); ok('the panel names the steps', any('Getting the Word file' in x for x in l) and any('finished file' in x for x in l), l); g.wait_for_timeout(400); ok('and goes away', panel(a) == '', panel(a))
        if g.is_visible('#st-modal'): g.keyboard.press('Escape')
        g.click('#ws-export-btn'); g.wait_for_timeout(200); g.click('#m-exp-word'); g.wait_for_timeout(700); shot(a, 'download')
        with g.expect_download(timeout=150000): 
            g.click('#ws-export-btn'); g.wait_for_timeout(200); g.click('#m-exp-word'); g.wait_for_timeout(200); ok('pressed twice: made once', 'already being made' in g.inner_text('#st-toast'), g.inner_text('#st-toast'))
        g.wait_for_timeout(1500); g.evaluate("document.querySelector('#st-modal-close').click()"); a.idle()
        g.route('**/word/finished', lambda r: r.fulfill(status=422, content_type='application/json', body='{"error":"Something went wrong here."}')); g.click('#ws-export-btn'); g.wait_for_timeout(200); g.click('#m-exp-word'); until(g, "!!document.querySelector('#st-work .wk.bad')", 60)
        g.wait_for_timeout(6000); shot(a, 'failed'); ok('a download that fails stays on the screen with the reason', 'No Word file was made' in panel(a) and 'Something went wrong here.' in panel(a), panel(a)); g.unroute('**/word/finished')
        with g.expect_download(timeout=150000): g.locator('#st-work button', has_text='Try again').click()
        ok('Try again makes the file', True); g.wait_for_timeout(1200); g.evaluate("document.querySelector('#st-modal-close').click()")
        print('--- documents'); g.route('**/docs', lambda r: (g.wait_for_timeout(900), r.continue_()) if r.request.method == 'POST' else r.continue_())
        f1 = picture('one.png', 400, 300, '#406080'); f2 = picture('two.png', 400, 300, '#604080'); g.click('#ws-docs-btn'); g.wait_for_timeout(200); g.set_input_files('#ws-docs-drawer input[type=file]', [f1, f2]); l = seen(a, "/2 files uploaded/.test(document.querySelector('#st-toast').textContent)", 30)
        ok('an upload names each file', any('1 of 2' in x and 'one.png' in x for x in l) and any('2 of 2' in x and 'two.png' in x for x in l), l); g.unroute('**/docs'); g.keyboard.press('Escape'); g.mouse.click(900, 500)
        print('--- photographs go on behind the page'); hold = []; g.route('**/sources', lambda r: hold.append(r) if b'-s.jpg' not in (r.request.post_data_buffer or b'')[:400] else r.continue_())
        a.window([picture('p1.png', 1600, 1200, '#507060')]); g.wait_for_timeout(800); ok('no second message while the window with the photographs is open', 'photograph' not in panel(a), panel(a)); [r.continue_() for r in hold]; g.unroute('**/sources'); g.wait_for_timeout(1000); a.done(); a.idle()
        print('--- no connection'); a.c.set_offline(True); until(g, "/waits: offline/.test(document.querySelector('#ws-wordst').textContent)", 20); ok('Word waits for the connection', True); shot(a, 'offline'); a.c.set_offline(False); until(g, "document.querySelector('#ws-wordst .t').textContent==='Word up to date'", 90); ok('and is up to date again', True); a.idle()

        print('--- one person at a time'); b = Person(p, 'STRATA_USER2', 'STRATA_PASS2'); A = g.evaluate("document.querySelector('#strata-root').dataset.displayName")
        r = one(a, True); ok('an admin switches it on', r['s'] == 200 and r['j'].get('one_person') is True, r); g.wait_for_timeout(4500)
        b.g.goto(B + '/apps/strata/'); until(b.g, "!!document.querySelector('.jb-open')", 20); q = b.g.evaluate("j=>document.querySelector(`.jb-open[data-id=\"${j}\"]`).textContent", a.j); ok('the list says who has the job open', q == 'Open now: ' + A, q); shot(b, 'list')
        r = b.api('PUT', '/admin/access', {'one_person': False}); ok('only an admin can change it', r['s'] == 403, r['s'])
        b.g.locator(f'.js-open[data-id="{a.j}"]').click(); until(b.g, "!document.querySelector('#tab-locked').hidden", 15); t = b.g.inner_text('#tab-locked'); shot(b, 'locked'); ok('the second one sees who has it', A + ' has ' + a.j + ' open' in t and 'opens here by itself' in t, t)
        until(g, "!document.querySelector('#ws-knock').hidden", 12); ok('the first one sees that somebody waits', 'is waiting' in g.inner_text('#ws-knock'), g.inner_text('#ws-knock')); shot(a, 'knock'); ok('only the first one has the job', not b.g.is_visible('#tab-workspace') and g.is_visible('#tab-workspace'))
        a.line('First paragraph.', 's-disc'); a.type('Written just before leaving.'); g.click('#ws-back'); t0 = time.time(); until(b.g, IN, 30); ok(f'it opens for the second one by itself ({time.time() - t0:.0f} s), with the last words', 'Written just before leaving.' in b.g.inner_text('#page')); b.idle()
        g.wait_for_timeout(800); g.locator(f'.js-open[data-id="{a.j}"]').click(); until(g, "!document.querySelector('#tab-locked').hidden", 15); ok('now it is the other way round', 'has ' + a.j + ' open' in g.inner_text('#lk-title')); g.reload(); until(g, "!document.querySelector('#tab-locked').hidden", 20); ok('loading the page again does not get in', not g.is_visible('#tab-workspace')); g.click('#lk-back'); g.wait_for_timeout(500); ok('back to the list', g.is_visible('#jobs-list')); until(b.g, "document.querySelector('#ws-knock').hidden", 100); ok('nobody waits any more', True)
        print('--- the same person in two windows'); w = b.c.new_page(); w.goto(B + '/apps/strata/job/' + a.j); until(w, IN, 30); ok('is let in', True); w.close()
        print('--- closed without a word'); at(a, a.j); until(g, "!document.querySelector('#tab-locked').hidden", 15); b.g.close(); until(g, IN, 100); ok('the tab is closed: free', True); a.idle()
        print('--- somebody left it open'); b.g = b.c.new_page(); at(b, a.j); until(b.g, "!document.querySelector('#tab-locked').hidden", 20); g.wait_for_timeout(6000); ok('it stays while the first one was active', shut(b) and g.is_visible('#tab-workspace'))
        a.line('Second paragraph.', 's-disc'); a.type('The very last words.'); g.evaluate("(()=>{const n=Date.now.bind(Date),d=11*60000;Date.now=()=>n()+d})()"); until(g, "!document.querySelector('#tab-locked').hidden", 60); t = g.inner_text('#tab-locked'); shot(a, 'given'); ok('after ten minutes without a touch it is handed over', 'was waiting for it' in t and 'saved' in t, t)
        until(b.g, IN, 40); ok('the one who waited has it, with every word', 'The very last words.' in b.g.inner_text('#page')); b.idle(); ok('and it does not jump back', not g.is_visible('#tab-workspace'))
        print('--- the connection was gone for long'); b.g.on('dialog', lambda d: d.accept()); b.line('First' if 'First paragraph.' in b.g.inner_text('#page') else 'Written just', 's-disc'); b.c.set_offline(True); b.type('Typed without a connection.'); b.g.wait_for_timeout(80000); at(a, a.j); until(g, IN, 40); ok('free after a good minute without a sign of life', True); a.idle(); b.c.set_offline(False)
        until(b.g, "!document.querySelector('#tab-locked').hidden", 60); t = b.g.inner_text('#tab-locked'); ok('back again: closed there, and it says that everything is saved', 'Everything you wrote is saved' in t, t); shot(b, 'lost'); until(g, "document.querySelector('#page').innerText.includes('Typed without a connection.')", 30); ok('what was typed without a connection is in the job', True)
        g.click('#ws-back'); until(b.g, "!document.querySelector('#lk-open').hidden", 30); b.g.click('#lk-open'); until(b.g, IN, 30); ok('and can be opened again with one click', True); b.idle()
        print('--- switched off'); one(a, False); at(a, a.j); until(g, IN, 30); g.wait_for_timeout(5000); ok('two people are in again', g.is_visible('#tab-workspace') and b.g.is_visible('#tab-workspace')); g.wait_for_timeout(1500); ok('the one without the Word file sees where it is', 'Word: ' in chip(a) or 'Word: ' in chip(b), (chip(a), chip(b))); shot(a, 'away')
        one(a, True); g.wait_for_timeout(12000); ok('switched on while two are in: exactly one stays', g.is_visible('#tab-workspace') != b.g.is_visible('#tab-workspace'), (g.is_visible('#tab-workspace'), b.g.is_visible('#tab-workspace')))
        g.goto(B + '/apps/strata/'); g.wait_for_timeout(1000); g.click('.st-nav-btn[data-tab="settings"]'); g.wait_for_timeout(2000); ok('the setting is on the admin page', g.is_checked('#adm-one')); g.locator('#adm-one').scroll_into_view_if_needed(); shot(a, 'setting'); g.click('#adm-one'); g.wait_for_timeout(1000); ok('and can be switched there', a.api('GET', '/admin/access')['j']['config']['one_person'] is False); g.click('#adm-one'); g.wait_for_timeout(800)
        ok('no errors in the browser', not a.errs and not b.errs, a.errs + b.errs)
    finally:
        try:
            one(a, True)
            for j in made: a.api('DELETE', '/jobs/' + j)
        except Exception as x: print('not cleaned up', x)
print(f'{sum(res)}/{len(res)}'); sys.exit(0 if all(res) else 1)
