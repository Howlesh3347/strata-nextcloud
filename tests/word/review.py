#!/usr/bin/env python3
"""The final review: the photographs two on a page, what Strata finds by itself in the finished report, the pages as pictures for the
   assistant, and its findings shown to the engineer.

   STRATA_URL=http://localhost:8888/index.php STRATA_USER=.. STRATA_PASS=.. python3 review.py

   Needs the same as by_hand.py. Every address, name and picture here is made up. The jobs it makes are removed at the end."""
import base64, json, os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'by_hand.py'), encoding='utf-8').read()
exec(compile(src[:src.index('\nwith sync_playwright()')], 'by_hand.py', 'exec'))

def tool(s, name, args): # the way an assistant calls it, with a token of its own
    r = s.g.evaluate("([t,n,a])=>fetch(OC.generateUrl('/apps/strata/api/v1/mcp'),{method:'POST',credentials:'omit',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:n,arguments:a}})}).then(r=>r.json())", [s.tok, name, args]); return r['result']
def dialog(s):
    s.g.click('#ws-export-btn'); s.g.wait_for_timeout(200); s.g.click('#m-exp-review'); until(s.g, "document.querySelector('#st-modal-body').innerText.includes('Checked by Strata')", 90); s.g.wait_for_timeout(200)
    t = s.g.inner_text('#st-modal-body'); s.g.keyboard.press('Escape'); s.g.wait_for_timeout(200); return t

with sync_playwright() as p:
    a = Person(p); g = a.g
    try:
        g.goto(B + '/apps/strata/'); g.wait_for_timeout(800); r = a.api('POST', '/tokens', {'name': 'review test'})['j']; a.tok = next(v for v in (r.get('token'), r.get('raw'), r.get('value')) if isinstance(v, str)); tid = r.get('id') or (r.get('item') or {}).get('id')
        print('--- photographs'); a.new('51 Review Road, Testville QLD 4000'); a.idle(); a.window([picture(f'{i}.jpg', 1200, 900, c) for i, c in enumerate(['#a33', '#3a3', '#33a', '#aa3', '#3aa'])]); [a.plus(i) for i in range(5)]; g.locator('.oc-cap').first.click(); a.type('Cracking to the northern wall'); a.done(); a.idle()
        d = a.download(); tr = d.photos().findall(W + 'tr'); n = [i for i, x in enumerate(tr) if any(q.get(W + 'val') not in ('0', 'false') for q in x.iter(W + 'pageBreakBefore'))]; ok('only the first photograph starts a page, so there are two on each', len(tr) == 10 and n == [0], (len(tr), n))
        print('--- what Strata finds'); a.sel('X[DiscussionHere]X.', 's-disc'); a.type('The wall in Figure 7 was measured measured at 5 mm. [CHECK WITH THE BUILDER]'); g.keyboard.press('Enter'); a.type('Refer to Appendix D for the results of this investigation'); g.wait_for_timeout(500); a.idle(); t = dialog(a)
        for what, x in (('a figure that does not exist', 'Figure 7, which is not in the report'), ('a word twice', 'measured measured'), ('a note in capitals', 'CHECK WITH THE BUILDER'), ('an appendix that does not exist', 'Appendix D'), ('no full stop', 'No full stop'), ('placeholders', 'placeholders'), ('a figure without a picture', 'No picture yet'), ('the drawing', 'drawing in Appendix B')): ok('found: ' + what, x in t, t[:900])
        ok('and where', re.search(r'\b6\.1\b|\b5\.1\b', t) is not None, t[:600]); ok('nothing said about the photographs', 'same picture' not in t and 'only one on a page' not in t, t)
        print('--- the assistant'); r = tool(a, 'strata_review_report', {'job_id': a.j}); x = r['content'][0]['text']; ok('gets the report as text with its numbers', re.search(r'\n\d\.1\. The wall in Figure 7', x) is not None and 'Photograph 5: Cracking to the northern wall' in x, x[:400]); ok('the checks', 'AUTOMATIC CHECKS' in x and 'measured measured' in x); ok('and the rules', 'would a careful reader notice this' in x)
        r = tool(a, 'strata_review_report', {'job_id': a.j, 'pages': '1-8'}); im = r['content'][1] if len(r['content']) > 1 else {}; b = base64.b64decode(im.get('data', '')); ok('sees the pages', b[:2] == b'\xff\xd8' and Image.open(io.BytesIO(b)).size[0] > 1500 and re.search(r'Pages 1 to 8 of \d+', r['content'][0]['text']) is not None, r['content'][0]['text'][:300])
        r = tool(a, 'strata_review_report', {'job_id': a.j, 'pages': 'all'}); ok('a wrong range is explained', r.get('isError') and '1-8' in r['content'][0]['text'])
        was = g.evaluate("(StrataDebug().base.ai||0)"); r = tool(a, 'strata_update_job', {'job_id': a.j, 'patch': {'check': {'verdict': 'Ready after small corrections', 'items': [{'level': 'fix', 'where': '6.1', 'what': 'The conclusion says north, <b>the photographs</b> show south.', 'fix': 'Use northern in both.'}, {'level': 'look', 'what': 'Photograph 2 is dark.'}, {'level': 'fix'}]}}}); x = json.loads(r['content'][0]['text']); ok('its findings are taken, an empty one is left out and said so', x['ok'] and any('check' in q for q in x['notes']), x)
        until(g, "(StrataDebug().base.check||{}).verdict", 40); ok('that is no change to the report', g.evaluate("(StrataDebug().base.ai||0)") == was); a.idle(); t = dialog(a); ok('the engineer sees them', all(q in t for q in ('Ready after small corrections', 'The conclusion says north, the photographs show south.', 'Use northern in both.', 'Photograph 2 is dark.')), t[-700:])
        a.fill('Refer to Appendix D for the results of this investigation', 'Nothing further was found.', 's-disc'); g.wait_for_timeout(1500); a.idle(); t = dialog(a); ok('what was put right is gone from the list, the findings stay', 'Appendix D' not in t and 'Photograph 2 is dark.' in t, t[:500])
        ok('no script errors', not a.errs, a.errs); a.api('DELETE', '/tokens/' + str(tid))
    finally:
        for j in set(made): a.api('DELETE', '/jobs/' + j)
print(sum(res), 'of', len(res)); sys.exit(0 if all(res) else 1)
