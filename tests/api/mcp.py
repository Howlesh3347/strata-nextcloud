#!/usr/bin/env python3
"""Analysis Module (MCP) and API checks. Needs a running Strata with one template.
   STRATA_URL=http://localhost:8888/index.php STRATA_USER=... STRATA_PASS=... python3 mcp.py
   Makes its own job and removes it again."""
import base64, json, os, re, sys, threading, urllib.request, http.cookiejar
B = os.environ.get('STRATA_URL', 'http://localhost:8888/index.php').rstrip('/'); U, P = os.environ['STRATA_USER'], os.environ['STRATA_PASS']
A = B + '/apps/strata/api/v1'; res = []
def ok(n, c, x=''): res.append(bool(c)); print('ok  ' if c else 'FAIL', n, '' if c else str(x)[:400])
jar = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def web(m, url, body=None, h=None, op=jar):
    d = json.dumps(body).encode() if body is not None and not isinstance(body, bytes) else body
    r = urllib.request.Request(url, data=d, method=m, headers={'Content-Type': 'application/json', 'Accept': 'application/json', **(h or {})})
    try:
        with op.open(r) as f: s, t = f.status, f.read()
    except urllib.error.HTTPError as e: s, t = e.code, e.read()
    try: return s, json.loads(t)
    except Exception: return s, t.decode('utf-8', 'replace')
t = jar.open(B + '/login').read().decode(); tok = re.search(r'data-requesttoken="([^"]+)"', t)[1]
import urllib.parse
jar.open(urllib.request.Request(B + '/login', data=urllib.parse.urlencode({'user': U, 'password': P, 'requesttoken': tok}).encode(), headers={'Origin': re.match(r'https?://[^/]+', B)[0]})).read()
def fresh(): return re.search(r'data-requesttoken="([^"]+)"', jar.open(B + '/apps/strata/').read().decode())[1]
rt = {'requesttoken': fresh()}
s, j = web('POST', A + '/tokens', {'name': 'self test'}, rt); T = j.get('token') if isinstance(j, dict) else None; T = T if isinstance(T, str) else (j.get('raw') or j.get('value')); ok('a token can be made', s in (200, 201) and T, j)
tid = (j.get('id') or (j.get('item') or {}).get('id'))
nc = urllib.request.build_opener()
def rpc(m, p=None, i=1, token=None, raw=None):
    return web('POST', A + '/mcp', raw if raw is not None else {'jsonrpc': '2.0', 'id': i, 'method': m, **({'params': p} if p is not None else {})}, {'Authorization': 'Bearer ' + (token or T)}, nc)
def tool(n, a=None):
    s, r = rpc('tools/call', {'name': n, 'arguments': a or {}}); x = r['result']; t = x['content'][0]['text']
    try: return x.get('isError', False), json.loads(t)
    except Exception: return x.get('isError', False), t
s, r = rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 't', 'version': '1'}}); ok('initialize', s == 200 and r['result']['protocolVersion'] == '2025-06-18' and r['result']['serverInfo']['name'] == 'strata', r)
s, r = rpc('initialize', {'protocolVersion': '1999-01-01'}); ok('unknown protocol gets one we know', r['result']['protocolVersion'].startswith('202'), r)
s, r = web('POST', A + '/mcp', {'jsonrpc': '2.0', 'method': 'notifications/initialized'}, {'Authorization': 'Bearer ' + T}, nc); ok('notifications are accepted without an answer', s == 202, (s, r))
s, r = rpc('ping'); ok('ping gives an empty object', r.get('result') == {}, r)
s, r = web('POST', A + '/mcp', [{'jsonrpc': '2.0', 'id': 1, 'method': 'ping'}, {'jsonrpc': '2.0', 'method': 'notifications/x'}, {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'}], {'Authorization': 'Bearer ' + T}, nc); ok('several requests at once', isinstance(r, list) and [x['id'] for x in r] == [1, 2], r)
s, r = rpc('tools/list'); names = [x['name'] for x in r['result']['tools']]; ok('seven tools', len(names) == 7, names)
ok('no token, no answer', web('POST', A + '/mcp', {'jsonrpc': '2.0', 'id': 1, 'method': 'ping'}, {}, nc)[0] == 401); ok('wrong token, no answer', rpc('ping', token='nope')[0] == 401)
ok('nonsense is refused', 'error' in rpc('', raw=b'{{{')[1]); ok('unknown method', rpc('foo/bar')[1]['error']['code'] == -32601); ok('unknown tool', tool('strata_nope')[0])
e, r = tool('strata_get_briefing'); ok('briefing', not e and 'strata_get_job' in str(r)); e, r = tool('strata_list_templates'); ok('templates', not e and r['templates'], r); slot = r['templates'][0]['slot_id']
s, job = web('POST', A + '/jobs', {'address': '1 Test Street, Testville QLD 4000', 'slot_id': slot}, rt); J = job['id']; ok('job made', s == 201, job)
try:
    e, r = tool('strata_get_job', {'job_id': J}); ok('get job', not e and r['id'] == J, r); ok('get job: not found', tool('strata_get_job', {'job_id': 'ST-0'})[0])
    e, r = tool('strata_update_job', {'job_id': J, 'patch': {'f': {'client': {'v': 'Example Client', 'c': 'g'}, 'insp_date': '01/02/2026', 'dol': {'v': '3/2/2026', 'c': 'purple'}, 'bad': {'x': 1}, '@engineer': {'v': 'Someone', 'c': 'g'}},
        'blocks': {'disc': '<p class="n">First point – “quoted”.</p><p class="n">Second.<script>alert(1)</script><img src=x onerror=alert(1)></p>', 'made_up': '<p>x</p>', 'cover': '<p>x</p>', 'disc_step1': '<p>notes</p>'}, 'fig': {'fig1': {'crop': [0, 0, 5, 1]}}, 'off': ['s-maint', 's-nothing'], 'open': 's-review', 'firm': {'name': 'x'}, 'wat': 1, 'tag': 'Test'}})
    n = ' '.join(r.get('notes', [])); ok('update answers with notes', not e and r['ok'] and all(k in n for k in ('insp_date', 'dol', 'f.bad', '@engineer', 'made_up', 'cover', 'crop', 's-nothing', 'firm', 'wat')), r)
    e, g = tool('strata_get_job', {'job_id': J}); f, b = g['fill']['f'], g['blocks']
    ok('values', f['client'] == {'v': 'Example Client', 'c': 'g'} and f['insp_date'] == {'v': '01/02/2026', 'c': 'o'} and f['dol']['c'] == 'o' and 'bad' not in f and '@engineer' not in f, f)
    ok('text kept, code taken out', '– “quoted”.' in b['disc'] and 'Second.' in b['disc'] and 'script' not in b['disc'] and 'onerror' not in b['disc'] and '<img' not in b['disc'], b['disc']); ok('no made-up sections', 'made_up' not in b and 'cover' not in b, list(b))
    ok('parts', 's-maint' in g['state']['off'] and 's-review' not in g['state']['off'], g['state']['off']); ok('inner workings stay inside', not {'wb', 'wv', 'wl', 'wf', 'wkey'} & set(g['state']), list(g['state'])); ok('firm details untouched', 'firm' not in g['fill'], list(g['fill']))
    e, r = tool('strata_update_job', {'job_id': J, 'patch': 'text'}); ok('a patch that is not an object is refused', e, r); e, r = tool('strata_update_job', {'job_id': 'ST-0', 'patch': {'f': {}}}); ok('update: job not found', e, r)
    # saved in the same moment by several
    def one(i): tool('strata_update_job', {'job_id': J, 'patch': {'f': {'k%d' % i: {'v': str(i), 'c': 'g'}}}})
    th = [threading.Thread(target=one, args=(i,)) for i in range(12)]; [x.start() for x in th]; [x.join() for x in th]
    e, g = tool('strata_get_job', {'job_id': J}); ok('twelve saves at once all arrive', all('k%d' % i in g['fill']['f'] for i in range(12)), [k for k in g['fill']['f'] if k[0] == 'k'])
    # pictures: one by one
    for k in ('w1', 'w2'): web('PATCH', A + '/jobs/' + J, {'state': {'fig': {k: {'img': '/x', 'w': 1, 'h': 1}}}}, rt)
    s, g = web('PATCH', A + '/jobs/' + J, {'state': {'fig': {'w1': None}}}, rt); ok('pictures are kept one by one', list(g['state']['fig']) == ['w2'], g['state']['fig'])
    # documents
    def up(name, data):
        bd = 'x' * 20; body = (f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode() + data + f'\r\n--{bd}--\r\n'.encode()
        return web('POST', A + f'/jobs/{J}/docs', body, {**rt, 'Content-Type': 'multipart/form-data; boundary=' + bd})[1]
    d = up('mail.eml', 'Subject: caf\u00e9 \u2013 200 m\u00b2'.encode('cp1252')); e, r = tool('strata_get_document', {'job_id': J, 'doc_id': d['id']}); ok('an old-style email reads well', not e and 'café – 200 m²' in r['text'], r)
    d = up('long.txt', ('é' * 90000).encode()); e, r = tool('strata_get_document', {'job_id': J, 'doc_id': d['id']}); e2, r2 = tool('strata_get_document', {'job_id': J, 'doc_id': d['id'], 'offset': 80000}); ok('long text comes in parts', len(r['text']) == 80000 and 'offset=80000' in r['more'] and len(r2['text']) == 10000 and 'more' not in r2, r.get('more'))
    d = up('a.pdf', b'%PDF-1.4 x'); e, r = tool('strata_get_document', {'job_id': J, 'doc_id': d['id']}); e2, r2 = tool('strata_get_document', {'job_id': J, 'doc_id': d['id'], 'include_base64': True}); ok('binary files', 'note' in r and base64.b64decode(r2['base64']) == b'%PDF-1.4 x', r); ok('document not found', tool('strata_get_document', {'job_id': J, 'doc_id': 'zz'})[0])
finally:
    web('DELETE', A + '/jobs/' + J, None, rt)
    if tid: web('DELETE', A + f'/tokens/{tid}', None, rt); ok('a removed token stops working', rpc('ping')[0] == 401)
print(sum(res), 'of', len(res)); sys.exit(0 if all(res) else 1)
