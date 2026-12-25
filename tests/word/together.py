#!/usr/bin/env python3
"""Bad internet, and several people in one job. Everything typed has to be on every page, on the server and in the Word file,
   word for word, however often this is repeated.

   ROUNDS=20 PEOPLE=3 python3 together.py    (the same settings as by_hand.py, with STRATA_USER2 and STRATA_PASS2)

   Every address, name and picture here is made up. The jobs it makes are removed at the end."""
import json, os, random
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'by_hand.py'), encoding='utf-8').read()
exec(compile(src[:src.index('\nwith sync_playwright()')], 'by_hand.py', 'exec'))
N, M = int(os.environ.get('ROUNDS', 6)), int(os.environ.get('PEOPLE', 3)); rnd = random.Random(int(os.environ.get('SEED', 9)))
WORDS = 'water entered through the open joint between roof sheet and flashing during heavy rain while wind pushed it under the ridge cap near box gutter wall lining'.split()

def sentence(who): return who + ' ' + ' '.join(rnd.choice(WORDS) for _ in range(rnd.randint(5, 11))) + ' ' + str(rnd.randint(100, 999)) + '.'
def end_of(s, t, sec='s-disc', polite=True):
    for _ in range(4):  # the page can move a little when somebody else's lines arrive between looking and clicking
        x = s.box(t, sec); s.g.mouse.click(x[0] + 2, x[1])
        if polite: until(s.g, "(()=>{const q=getSelection(),n=q.anchorNode,e=n&&(n.nodeType===1?n:n.parentElement),p=e&&e.closest('p');return !p||!StrataDebug().held.some(h=>h===p.dataset.pid||h==='w'+p.dataset.wp)})()", 60, 100)  # somebody else is still typing in this line: wait, as a person would
        if s.g.evaluate("t=>{const q=getSelection(),n=q.anchorNode,e=n&&(n.nodeType===1?n:n.parentElement),p=e&&e.closest('p');if(!p||!p.textContent.includes(t))return false;const r=document.createRange();r.selectNodeContents(p);r.collapse(false);q.removeAllRanges();q.addRange(r);return true}", t): break
        s.g.wait_for_timeout(150)
    s.g.wait_for_timeout(40)
def server(s): return s.api('GET', '/jobs/' + s.j)['j']
def plain(h): return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', h).replace('&nbsp;', ' ').replace('\xa0', ' ').replace('\u200b', ''))
def words(s, k='disc'): return re.sub(r'\s+', ' ', s.g.evaluate("k=>[...document.querySelectorAll(`.ed[data-k=\"${k}\"] p`)].map(p=>p.textContent).join(' ')", k).replace('\xa0', ' ').replace('\u200b', ''))
def value(s, k): return s.g.evaluate("k=>[...new Set([...document.querySelectorAll(`.v[data-f=\"${k}\"]`)].map(v=>v.textContent))].join('/')", k)
def settle(ps, t=60):  # everybody saved, everybody at the same version, the one with the Word file in step
    e = time.time() + t
    while time.time() < e:
        ps[0].g.wait_for_timeout(500); q = [p.g.evaluate("(()=>{const d=StrataDebug();return [d.unsaved||d.saving,d.version,d.lead,!!d.doc,d.behind||d.syncing||d.stale]})()") for p in ps]
        if not any(x[0] for x in q) and len({x[1] for x in q}) == 1 and any(x[2] and x[3] and not x[4] for x in q): ps[0].g.wait_for_timeout(1700); q2 = [p.g.evaluate("StrataDebug().version") for p in ps]
        else: continue
        if len(set(q2)) == 1 and q2[0] == q[0][1]: return True
    print('  not settled', q); return False
def lead(ps): return [p for p in ps if p.g.evaluate('StrataDebug().lead')][0]
def same(name, ps, want, k='disc'):
    ok(name + ': settled', settle(ps)); L = lead(ps); w = re.sub(r'\s+', ' ', ' '.join(q.split('|', 1)[1] for q in L.word()).replace('\xa0', ' ')); sv = plain(server(L)['blocks'][k])
    for who, t in [(f'page {i + 1}', words(p, k)) for i, p in enumerate(ps)] + [('server', sv), ('Word', w)]:
        bad = [q for q in want if t.count(q) != 1]; ok(f'{name}: {who} has all {len(want)}, once', not bad, [(q, t.count(q), [t[max(0, m.start() - 60):m.start() + 160] for m in re.finditer(re.escape(q.split()[0]), t)][:2]) for q in bad][:3])
def lost(s): return s.g.evaluate("document.querySelector('#st-modal-title')&&!document.querySelector('#st-modal').hidden?document.querySelector('#st-modal-body').innerText:''")

with sync_playwright() as p:
    ps = [Person(p)]; a = ps[0]
    try:
        a.new('12 Example Street, Testville QLD 4000'); a.idle(); a.line('X[DiscussionHere]X', 's-disc'); a.paste('\r\n'.join(f'Paragraph {i} starts here.' for i in 'ABCDEFGH')); a.fill('XClientNameX', 'Example Client', 's-intro'); a.idle(); want = [f'Paragraph {i} starts here.' for i in 'ABCDEFGH']
        if os.environ.get('ONLY') != 'people':
          print('--- the connection drops while one person types')
          for r, sec in enumerate([4, 20, 9, 35][:max(2, min(4, N // 2))]):
              q = sentence(f'Offline{r}'); i = 'ABCDEFGH'[r]; end_of(a, f'Paragraph {i} starts'); a.type(' ' + q[:20]); a.c.set_offline(True); a.type(q[20:]); a.sel(value(a, 'client'), 's-intro'); a.type(f'Client Number {r}'); a.g.wait_for_timeout(sec * 1000)
              if r == 1: ok('it says that there is no connection', 'No connection' in a.g.inner_text('#ws-status') and a.g.is_visible('#st-net'), a.g.inner_text('#ws-status'))
              q2 = sentence(f'Later{r}'); end_of(a, f'Paragraph {i} starts'); a.g.keyboard.press('Enter'); a.type(q2); a.c.set_offline(False); want += [q, q2]; a.g.wait_for_timeout(1500); a.idle()
              ok(f'after {sec} seconds: the value', value(a, 'client') == f'Client Number {r}' and server(a)['fill']['f']['client']['v'] == f'Client Number {r}' and any(f'Client Number {r}' in z for z in a.word()), (value(a, 'client'), server(a)['fill']['f']['client']))
          same('back again', [a], want); ok('the message is gone', not a.g.is_visible('#st-net'))
          q = sentence('Closed'); end_of(a, 'Paragraph E starts'); a.c.set_offline(True); a.type(' ' + q); a.g.wait_for_timeout(1500); st = a.c.storage_state(); a.c.set_offline(False)
          a.g.evaluate("void (window.fetch=()=>new Promise(()=>{}))"); a.g.reload(); until(a.g, "document.querySelectorAll('#page section.sec').length>3"); until(a.g, '!!StrataDebug().doc', 90); a.idle(); want.append(q); same('closed while offline, opened again', [a], want)
          d = a.download(); t = re.sub(r'\s+', ' ', ' '.join(d.paras())); ok('the finished file has every word', all(q in t for q in want), [q for q in want if q not in t])
        print('--- several people'); ps += [Person(p, 'STRATA_USER2', 'STRATA_PASS2') for _ in range(M - 1)]
        for b in ps[1:]: b.open(a.j, True)
        ok('only one window has the Word file', sum(q.g.evaluate('StrataDebug().lead') for q in ps) == 1); until(a.g, f'StrataDebug().people>={M - 1}', 15); ok('everybody sees who else is there', a.g.is_visible('#ws-people'))
        keys = [('client', 'Client'), ('client_ref', 'Ref'), ('inspector', 'Name')]
        for r in range(N):
            # everybody at the end of a paragraph of their own, letters mixed in time; one of them changes a value as well
            qs = [sentence(f'P{r}W{n}') for n in range(M)]
            for n, s in enumerate(ps): end_of(s, f"Paragraph {'ABCDEFGH'[(r + n * 2) % 8]} starts"); (s.g.keyboard.press('Enter') if (r + n) % 3 == 0 else s.type(' '))
            pos = [0] * M
            while any(pos[n] < len(qs[n]) for n in range(M)):
                n = rnd.randrange(M); k = rnd.randint(1, 7)
                if pos[n] < len(qs[n]): ps[n].type(qs[n][pos[n]:pos[n] + k]); pos[n] += k
            want += qs; v = ps[r % M]; tv = max(s.g.evaluate('StrataDebug().version') for s in ps); until(v.g, f'StrataDebug().version>={tv}', 30, 100); nv = f'Client Round {r}'; v.sel(value(v, 'client').split('/')[0], 's-intro'); v.type(nv)
            if r % 4 == 3: ps[(r + 1) % M].c.set_offline(True); z = sentence(f'P{r}X'); end_of(ps[(r + 1) % M], f"Paragraph {'ABCDEFGH'[(r + 5) % 8]} starts"); ps[(r + 1) % M].type(' ' + z); want.append(z); ps[(r + 1) % M].g.wait_for_timeout(4000); ps[(r + 1) % M].c.set_offline(False)
            if r % 3 == 2 or r == N - 1:
                settle(ps); vs = [value(s, 'client') for s in ps]; ok(f'round {r}: the value', set(vs) == {nv} and server(a)['fill']['f']['client']['v'] == nv, (vs, server(a)['fill']['f']['client'])); same(f'round {r}', ps, want)
                [ok('nobody is told that words were lost', not lost(s), lost(s)[:200]) for s in ps]
        print('--- the same line'); b = ps[1]; end_of(a, 'Paragraph H starts'); a.type(' '); T9 = "(()=>{const p=[...document.querySelectorAll('.ed[data-k=disc] p')].find(p=>p.textContent.includes('Paragraph H starts'));return StrataDebug().held.some(h=>h===p.dataset.pid||h==='w'+p.dataset.wp)})()"; t9 = time.time()
        while time.time() - t9 < 12 and not b.g.evaluate(T9): a.type(' '); a.g.wait_for_timeout(600)
        end_of(b, 'Paragraph H starts', polite=False); b.type('zzz'); b.g.wait_for_timeout(300); ok('a line somebody types in is theirs for the moment', 'zzz' not in words(b), [q for q in b.lines('disc') if 'zzz' in q]); ok('and it says whose', 'typing here' in b.g.evaluate("[...document.querySelectorAll('style')].map(s=>s.textContent).join('')"))
        print('--- parts, structure notes, undo'); n0 = len(server(a)['state']['off']); a.part('Recommendations'); b.part('Document Review'); settle(ps); off = server(a)['state']['off']; ok('two parts taken out at once are both out', len(off) >= n0 + 2 and len({q.g.evaluate("document.querySelectorAll('.sec.off').length") for q in ps}) == 1, off)
        q = sentence('MineA'); end_of(a, 'Paragraph B starts'); a.g.wait_for_timeout(1600); a.type(' ' + q); q2 = sentence('TheirsB'); end_of(b, 'Paragraph D starts'); b.type(' ' + q2); settle(ps); a.g.keyboard.press('Control+z'); a.g.wait_for_timeout(600); settle(ps); ok('undo takes back my own words and keeps theirs', q not in words(a) and q2 in words(a) and q2 in words(b), (q in words(a), q2 in words(a), q2 in words(b))); want.append(q2)
        print('--- Word View and the finished file'); L = lead(ps); o = [s for s in ps if s is not L][0]; o.g.click('#ws-peek'); until(o.g, "StrataDebug().lead&&document.querySelector('#strata-root').classList.contains('st-word')&&!!StrataDebug().doc", 60); ok('another window can take the Word file over', sum(s.g.evaluate('StrataDebug().lead') for s in ps) == 1 and o.g.evaluate('StrataDebug().lead'))
        L.g.click('#ws-peek'); L.g.wait_for_timeout(2500); ok('but not while somebody works in it', not L.g.evaluate('StrataDebug().lead') and 'Word View' in L.g.inner_text('#st-toast'), L.g.inner_text('#st-toast')); o.g.click('#ws-peek'); o.g.wait_for_timeout(1500)
        end_of(L, 'Paragraph C starts'); q = sentence('Last'); L.type(' ' + q); want.append(q); d = L.download(); t = re.sub(r'\s+', ' ', ' '.join(d.paras())); ok('a download right after typing, from the window without the Word file, has every word', all(z in t for z in want), [z for z in want if z not in t][:4]); same('at the end', ps, want)
        print('--- the Analysis Module writes while people work'); r = a.api('PATCH', '/jobs/' + a.j, {'patch': {'tag': 'v1', 'blocks': {'c-main': '<p class="n">The Analysis Module wrote this conclusion.</p><p class="n">And a second one.</p>'}, 'f': {'client_ref': {'v': 'REF 42', 'c': 'g'}}}}); q = sentence('During'); end_of(a, 'Paragraph F starts'); a.type(' ' + q); want.append(q); same('with the Analysis Module', ps, want); same('its own part', ps, ['The Analysis Module wrote this conclusion.', 'And a second one.'], 'c-main'); ok('its value is there too', all(value(s, 'client_ref') == 'REF 42' for s in ps), [value(s, 'client_ref') for s in ps])
        print('--- the job is deleted'); a.api('DELETE', '/jobs/' + a.j); until(b.g, "document.querySelector('#st-net')&&!document.querySelector('#st-net').hidden", 15); ok('the others are told', 'deleted' in b.g.inner_text('#st-net'), b.g.inner_text('#st-net')); ok('no script errors', not any(s.errs for s in ps), [s.errs for s in ps])
    finally:
        for j in set(made): a.api('DELETE', '/jobs/' + j)
print(sum(res), 'of', len(res), f'({len(want)} sentences)'); sys.exit(0 if all(res) else 1)
