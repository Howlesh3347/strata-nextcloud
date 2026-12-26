/* Strata Nextcloud App Frontend Controller — Full Offline Strata Workspace Parity */
(function () {
  'use strict';
  var root = document.getElementById('strata-root');
  if (!root) return;

  var IS_ADMIN = root.dataset.admin === '1';
  var INITIAL_JOB = root.dataset.initialJob || '';
  var API_BASE = (window.OC && OC.generateUrl) ? OC.generateUrl('/apps/strata/api/v1') : '/index.php/apps/strata/api/v1';

  var TEMPLATES = [];
  var USER_PREFS = {};
  var CUR_JOB = null;
  var CUR_TPL = null;
  var POLL_TIMER = 0;
  var SAVE_TIMER = 0;
  var IS_SAVING = false;
  var UNDO_STACK = [];
  var REDO_STACK = [];
  var WV = null, WORD_ON = root.dataset.word === '1', EDITS = 0, NEW_F = {};

  var $ = function (s, p) { return (p || root).querySelector(s); };
  var $$ = function (s, p) { return Array.prototype.slice.call((p || root).querySelectorAll(s)); };
  var COVER_TPL_HTML = (function () { var el = $('.cover .ed[data-k="cover"]'); return el ? el.innerHTML : ''; })();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function cleanText(t) { return String(t || '').replace(/\u200b/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }
  function fmtBytes(b) { b = Number(b || 0); return b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB'; }
  function fmtTime(ts) { return ts ? new Date(ts * 1000).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'; }

  /* what is going on: the chip for the Word file and the panel for work that takes a while */
  var STAT = window.StrataStatus({
    root: root, offline: function () { return !!OFF_AT; }, photos: function () { return $$('.wimg.has', pageEl).length; },
    word: function () {
      if (!WV || !CUR_JOB || CUR_JOB.gone || $('#tab-workspace').hidden || !BEATS) return null;
      if (!LEAD && !WV.running()) return PEOPLE.length ? { k: 'away', who: PEOPLE[0].uid === ME ? 'another window' : PEOPLE[0].name.split(' ')[0] + '’s window' } : { k: 'open' };
      return WV.phase();
    },
    retry: function () { if (WV) WV.retry(); },
    tick: function () {
      if (IS_SAVING) { SLOW = SLOW || Date.now(); if (Date.now() - SLOW > 6000 && !OFF_AT && !BUSY) showStatus('Saving… slow connection'); } else SLOW = 0;
      if (!CUR_JOB || !PH || $('#tab-workspace').hidden) return; var l = PH.left(), n = l.n;
      if (!n || PH.busy()) { STAT.end('photos'); return; }
      STAT.work('photos', l.down ? n + (n === 1 ? ' photograph waits' : ' photographs wait') + ' for the connection' : 'Saving ' + n + (n === 1 ? ' photograph' : ' photographs'), 'You can go on working. If you close the page, saving goes on when you open the job here again.');
    }
  }), SLOW = 0;
  var toastT = 0;
  function toast(msg, stay) {
    var el = $('#st-toast'); el.textContent = msg; el.hidden = false; el.classList.toggle('busy', !!stay);
    clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, stay ? 90000 : Math.max(2600, 1200 + 55 * String(msg).length));
  }

  function copyStr(text, label) {
    if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(label || 'Copied'); }, function () { fallbackCopy(text, label); });
    } else fallbackCopy(text, label);
  }
  function fallbackCopy(text, label) {
    var a = document.activeElement, sel = window.getSelection();
    var rng = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
    var ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(label || 'Copied'); } catch (e) { toast('Copy failed'); }
    ta.remove();
    if (a && a.focus) try { a.focus({ preventScroll: true }); } catch (e) {}
    if (rng && sel) try { sel.removeAllRanges(); sel.addRange(rng); } catch (e) {}
  }

  /* the words of a line with their bold, italics and underline, as HTML */
  function lineHtml(n) {
    var o = ''; Array.from(n.childNodes).forEach(function (c) {
      if (c.nodeType === 3) { o += esc(c.nodeValue.replace(/\u200b/g, '')); return; }
      if (c.nodeType !== 1 || window.StrataWord.skipEl(c)) return;
      if (c.tagName === 'BR') { o += '<br>'; return; }
      var t = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u' }[c.tagName], h = lineHtml(c); o += t ? '<' + t + '>' + h + '</' + t + '>' : h;
    }); return o;
  }
  function copySectionRich(sec) {
    var cl = sec.cloneNode(true), plain = [], html = '<div style="font-family:Calibri,Segoe UI,Arial,sans-serif;font-size:11pt;color:#000;line-height:1.4">';
    cl.querySelectorAll('[data-gen],button,.stamp,.dw,.why,.bar,.cut').forEach(function (n) { n.remove(); });
    cl.querySelectorAll('.hd,h3,p,table,blockquote').forEach(function (n) {
      if (n.tagName !== 'TABLE' && n.closest('table')) return;
      if (n.tagName === 'TABLE') {
        var rows = [];
        html += '<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:10.5pt;margin:6pt 0 10pt">';
        n.querySelectorAll('tr').forEach(function (tr) {
          var cells = []; html += '<tr>';
          tr.querySelectorAll('th,td').forEach(function (c) { var tag = c.tagName.toLowerCase(), ps = $$('p', c), t = (ps.length ? ps : [c]).map(function (p) { return cleanText(window.StrataWord.pageText(p)); }); cells.push(t.join(' ')); html += '<' + tag + (tag === 'th' ? ' style="background:#f59e0b;font-weight:bold"' : '') + '>' + (ps.length ? ps : [c]).map(lineHtml).join('<br>') + '</' + tag + '>'; });
          html += '</tr>'; rows.push(cells.join('\t'));
        });
        html += '</table>'; plain.push(rows.join('\n')); return;
      }
      if (n.classList.contains('hd')) $$('br', n).forEach(function (b) { b.replaceWith(' '); });
      var t = cleanText(n.classList.contains('hd') ? n.textContent : window.StrataWord.pageText(n)).replace(/[ \t]+/g, ' '); if (!t) return;
      if (n.classList.contains('hd')) html += '<h2 style="font-size:14pt;font-weight:bold;margin:12pt 0 6pt">' + esc(t) + '</h2>';
      else if (n.tagName === 'H3') html += '<h3 style="font-size:12pt;font-weight:bold;margin:10pt 0 4pt">' + esc(t) + '</h3>';
      else html += '<p style="margin:0 0 6pt' + (n.matches('.q,blockquote') ? ';margin-left:36pt' : '') + '">' + (n.matches('.bl') ? '•&nbsp;&nbsp;' : '') + lineHtml(n) + '</p>';
      plain.push((n.matches('.bl') ? '• ' : '') + t);
    });
    html += '</div>'; plain = plain.join('\n\n');
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' })
      })]).then(function () { toast('Section copied for Word'); }, function () { copyStr(plain, 'Section copied'); });
    } else copyStr(plain, 'Section copied');
  }

  function reqToken() {
    if (window.OC && OC.requestToken) return OC.requestToken;
    var head = document.querySelector('head');
    return (head && head.dataset && head.dataset.requesttoken) || '';
  }

  function api(method, path, body, isRaw, again) {
    var headers = { 'requesttoken': reqToken(), 'Accept': 'application/json' };
    var opts = { method: method, headers: headers, credentials: 'same-origin' };
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var stop = window.AbortController && !(body instanceof FormData) ? new AbortController() : null, t = stop ? setTimeout(function () { stop.abort(); }, /\/(finished|review|card)$/.test(path) ? 600000 : /\/word|source|template/.test(path) ? 90000 : 30000) : 0;
    if (stop) opts.signal = stop.signal;
    var off = function (msg, st) { var e = new Error(msg); e.off = true; e.status = st || 0; return e; };
    return fetch(API_BASE + path, opts).then(function (r) {
      if (!r.ok) return r.text().then(function (t) {
        var msg = '', j = null;
        try { j = JSON.parse(t); if (j.error) msg = j.error; else if (j.message) msg = j.message; } catch (e) {}
        // the page was open for so long that its pass ran out: a new one, and once more
        if (r.status === 412 && !again) return newToken().then(function (ok) { if (!ok) throw signedOut(); return api(method, path, body, isRaw, true); });
        if (r.status === 401 || r.status === 412) throw signedOut();
        if (r.status === 408 || r.status === 429 || r.status >= 500 && !msg || r.status === 502 || r.status === 503 || r.status === 504) throw off('The server does not answer at the moment.', r.status);
        var e2 = new Error(msg || 'HTTP ' + r.status); e2.status = r.status; throw e2;
      });
      return isRaw ? r.arrayBuffer().then(function (b) { return new Uint8Array(b); }) : r.json();
    }, function () { throw off('No connection to the server.'); }).catch(function (e) { if (e && e.name === 'AbortError') throw off('The server takes too long to answer.'); throw e; }).finally(function () { clearTimeout(t); });
  }
  function signedOut() { var e = new Error('You are signed out. Sign in again in another tab; what you wrote is kept here.'); e.off = e.out = true; e.status = 401; return e; }
  function newToken() {
    return fetch(window.OC && OC.generateUrl ? OC.generateUrl('/csrftoken') : '/index.php/csrftoken', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (!j || !j.token) return false; if (window.OC) OC.requestToken = j.token; document.head.dataset.requesttoken = j.token; return true; }, function () { return false; });
  }

  // ---- Theme & Workspace Text Zoom ----
  if (localStorage.getItem('strata-nc-light') === '1') root.classList.add('st-light');
  $('#btn-theme').addEventListener('click', function () {
    var on = root.classList.toggle('st-light');
    localStorage.setItem('strata-nc-light', on ? '1' : '0');
  });
  var wsZoom = parseFloat(localStorage.getItem('strata-nc-zoom') || '1') || 1;
  function applyZoom() {
    wsZoom = Math.max(0.85, Math.min(1.35, Math.round(wsZoom * 20) / 20));
    root.style.setProperty('--ws-zoom', String(wsZoom));
    localStorage.setItem('strata-nc-zoom', String(wsZoom));
  }
  applyZoom();

  // ---- Undo / Redo ----
  function updateUndoBtns() {
    var u = $('#ws-undo'), r = $('#ws-redo');
    var w = WV && WV.active();
    if (u) u.disabled = !w && UNDO_STACK.length === 0;
    if (r) r.disabled = !w && REDO_STACK.length === 0;
  }
  /* One history for everything on the page: wording, values, parts, pictures and marks. Each step holds how it was before. */
  var OWN = ['wb', 'wv', 'wl', 'wf', 'wkey', 'wd', 'ai', 'rv', 'check', 'stamp'], GROUP = null; // what is remembered about the Word layer is about now, not about then
  function valuesOf() { return Object.assign({}, (CUR_JOB.fill && !Array.isArray(CUR_JOB.fill.f) && CUR_JOB.fill.f) || {}, NEW_F); }
  function snapJob() {
    if (!CUR_JOB) return null;
    var f = {}, s = {}, v = valuesOf(), st = CUR_JOB.state || {};
    Object.keys(v).forEach(function (k) { if (v[k]) f[k] = JSON.stringify([v[k].v == null ? '' : v[k].v, v[k].c || 'g']); });
    Object.keys(st).forEach(function (k) { if (OWN.indexOf(k) < 0 && st[k] !== undefined) s[k] = JSON.stringify(st[k]); });
    var b = Object.assign({}, CUR_JOB.blocks || {}), cv = $('.cover .ed[data-k="cover"]'); if (b.cover === undefined && cv && $('table.rev', cv)) b.cover = cv.innerHTML; // the first page is put together from two parts
    return { a: CUR_JOB.address || '', b: b, f: f, s: s };
  }
  function diffKeys(x, y) { return Object.keys(Object.assign({}, x, y)).filter(function (k) { return x[k] !== y[k]; }); }
  function sameSnap(x, y) { return x.a === y.a && !diffKeys(x.b, y.b).length && !diffKeys(x.f, y.f).length && !diffKeys(x.s, y.s).length; }
  function pushUndo(force) {
    if (!CUR_JOB || (!force && GROUP)) return;
    var s = snapJob(); if (force) GROUP = null;
    if (UNDO_STACK.length && sameSnap(UNDO_STACK[UNDO_STACK.length - 1], s)) return;
    UNDO_STACK.push(s); if (UNDO_STACK.length > 80) UNDO_STACK.shift();
    REDO_STACK = []; updateUndoBtns();
  }
  /* Typing is one step until the person pauses, goes to another line, turns from typing to deleting, or ends a sentence */
  function typingStep(e, ed) {
    var q = window.getSelection(), n = q && q.anchorNode, p = n && (n.nodeType === 1 ? n : n.parentElement); p = p && (p.closest('.v[data-f]') || p.closest('p,h3,td,blockquote')) || ed;
    var ty = e.inputType || '', how = ty === 'insertText' || ty === 'insertCompositionText' ? 'type' : /^deleteContent/.test(ty) ? 'del' : ty || 'other', now = Date.now();
    var goesOn = GROUP && GROUP.p === p && GROUP.how === how && /^(type|del)$/.test(how) && now - GROUP.t < 1500 && !(GROUP.end && how === 'type');
    if (!goesOn) { GROUP = null; pushUndo(false); }
    GROUP = { p: p, how: how, t: now, end: goesOn && GROUP.dot && /^\s$/.test(e.data || '') , dot: /[.!?]$/.test(e.data || '') };
  }
  /* what somebody else or the AI changed is not taken back by an undo here */
  function rebase(was, now) {
    [UNDO_STACK, REDO_STACK].forEach(function (l) { l.forEach(function (s) {
      diffKeys(was.b, now.b).forEach(function (k) { if (now.b[k] === undefined) delete s.b[k]; else s.b[k] = was.b[k] === undefined || s.b[k] === undefined || s.b[k] === was.b[k] ? now.b[k] : window.StrataSync.section(was.b[k], s.b[k], now.b[k]); });
      diffKeys(was.f, now.f).forEach(function (k) { if (now.f[k] === undefined) delete s.f[k]; else s.f[k] = now.f[k]; });
      diffKeys(was.s, now.s).forEach(function (k) { if (now.s[k] === undefined) delete s.s[k]; else s.s[k] = was.s[k] === undefined || s.s[k] === undefined ? now.s[k] : JSON.stringify(window.StrataSync.value(JSON.parse(was.s[k]), JSON.parse(s.s[k]), JSON.parse(now.s[k]))); });
      if (was.a !== now.a) s.a = now.a;
    }); });
  }
  function restoreSnap(d) {
    if (!CUR_JOB || !d) return;
    var was = snapJob(), st = CUR_JOB.state = CUR_JOB.state || {}, top = $('.st-main').scrollTop, before = {};
    $$('.ed[data-k]', $('#page')).forEach(function (e) { before[e.dataset.k] = e.textContent; });
    CUR_JOB.address = d.a;
    CUR_JOB.blocks = Object.assign({}, d.b);
    diffKeys(was.b, d.b).forEach(function (k) { if (d.b[k] === undefined) CUR_JOB.blocks[k] = tplBlock(k); });
    diffKeys(was.s, d.s).forEach(function (k) { if (d.s[k] !== undefined) st[k] = JSON.parse(d.s[k]); else st[k] = Array.isArray(st[k]) ? [] : typeof st[k] === 'object' ? {} : ''; });
    CUR_JOB.fill = CUR_JOB.fill || {}; var F = CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {}, changedF = diffKeys(was.f, d.f);
    changedF.forEach(function (k) { var x = d.f[k] ? JSON.parse(d.f[k]) : ['', 'r']; F[k] = NEW_F[k] = Object.assign({}, F[k] || {}, NEW_F[k] || {}, { v: x[0], c: x[1] }); if (st.wf) st.wf[k] = String(x[0]); });
    GROUP = null; closeCard(); $('#st-menu').hidden = true;
    renderWorkspace(false);
    // the same value inside sections that were edited: those hold it in their own text
    changedF.forEach(function (k) { var x = d.f[k] ? JSON.parse(d.f[k]) : null; $$('.v[data-f="' + CSS.escape(k) + '"]', pageEl).forEach(function (v) { if (x && String(x[0]) !== '') { v.textContent = x[0]; v.className = 'v ' + x[1]; } }); });
    $('.st-main').scrollTop = top; updateCounts(); scheduleSave();
    showChange(before, changedF, diffKeys(was.s, d.s), was, d);
  }
  /* a section as the template has it */
  function tplBlock(k) { var pg = new DOMParser().parseFromString(((CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.page) || '') + ((CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.rev) || ''), 'text/html'), e = pg.querySelector('.ed[data-k="' + CSS.escape(k) + '"]'); return e ? e.innerHTML : k === 'cover' ? COVER_TPL_HTML : ''; }
  function point(el) { if (el.animate) el.animate([{ boxShadow: '0 0 0 6px rgba(240,180,41,0)', background: 'rgba(240,180,41,0)' }, { boxShadow: '0 0 0 6px rgba(240,180,41,.28)', background: 'rgba(240,180,41,.28)', offset: 0.25 }, { boxShadow: '0 0 0 6px rgba(240,180,41,0)', background: 'rgba(240,180,41,0)' }], { duration: 1300, easing: 'ease' }); }
  /* go to what has just changed, and point at it */
  function showChange(before, fs, ss, was, d) {
    var el = null, bar = $('.ws-bar').getBoundingClientRect().bottom;
    $$('.ed[data-k]', pageEl).some(function (e) {
      var x = before[e.dataset.k], y = e.textContent; if (x === undefined || x === y || e.closest('.sec.off,.blk.off,.sec.hid,.blk.hid')) return false;
      var i = 0, w = document.createTreeWalker(e, 4), n, at = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++;
      while ((n = w.nextNode())) { at += n.nodeValue.length; if (at > i || (at === i && at === y.length)) { el = n.parentElement.closest('.v,p,h3,td,blockquote') || e; break; } }
      el = el || e; return true;
    });
    if (!el && fs.length) el = $('.v[data-f="' + CSS.escape(fs[0]) + '"]', pageEl);
    if (!el && ss.length) {
      var id = ['off', 'keep'].reduce(function (o, k) { if (o || ss.indexOf(k) < 0) return o; var a = JSON.parse(was.s[k] || '[]'), b = JSON.parse(d.s[k] || '[]'); return a.concat(b).filter(function (x) { return (a.indexOf(x) < 0) !== (b.indexOf(x) < 0); })[0]; }, '');
      if (id) el = $('[data-id="' + CSS.escape(id) + '"]', pageEl);
      if (!el && ss.indexOf('fig') >= 0) { var a = JSON.parse(was.s.fig || '{}'), b = JSON.parse(d.s.fig || '{}'), k = Object.keys(Object.assign({}, a, b)).filter(function (x) { return JSON.stringify(a[x]) !== JSON.stringify(b[x]); })[0]; if (k) el = $('figure[data-fig="' + CSS.escape(k) + '"]', pageEl) || $('[data-pid="' + CSS.escape(k) + '"]', pageEl) || $('[data-wp="' + CSS.escape(k.slice(1)) + '"]', pageEl); }
    }
    if (!el) return;
    var r = el.getBoundingClientRect(); if (r.bottom < bar + 20 || r.top > window.innerHeight - 60) el.scrollIntoView({ block: 'center' });
    point(el);
  }
  function doUndo() {
    if (WV && WV.active()) { WV.undo().catch(function () {}); return; }
    if (!CUR_JOB) return; GROUP = null;
    var now = snapJob(); while (UNDO_STACK.length && sameSnap(UNDO_STACK[UNDO_STACK.length - 1], now)) UNDO_STACK.pop();
    if (!UNDO_STACK.length) { updateUndoBtns(); toast('Nothing to undo'); return; }
    REDO_STACK.push(now); restoreSnap(UNDO_STACK.pop()); updateUndoBtns(); toast('Undone');
  }
  function doRedo() {
    if (WV && WV.active()) { WV.redo().catch(function () {}); return; }
    if (!CUR_JOB) return; GROUP = null;
    var now = snapJob(); while (REDO_STACK.length && sameSnap(REDO_STACK[REDO_STACK.length - 1], now)) REDO_STACK.pop();
    if (!REDO_STACK.length) { updateUndoBtns(); toast('Nothing to redo'); return; }
    UNDO_STACK.push(now); restoreSnap(REDO_STACK.pop()); updateUndoBtns(); toast('Redone');
  }
  $('#ws-undo').addEventListener('click', doUndo);
  $('#ws-redo').addEventListener('click', doRedo);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { $('#st-card').hidden = true; $('#st-menu').hidden = true; $('#st-fmtbar').hidden = true; if (!$('#st-modal').hidden) { e.preventDefault(); $('#st-modal-close').click(); } }
    var z = (e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key); if (!z || $('#tab-workspace').hidden || document.getElementById('st-obs')) return;
    // a box to type in (the address at the top, a search box, the structure notes) has the browser's own undo
    var a = document.activeElement; if (a && !a.closest('#page') && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
    e.preventDefault(); if (e.key.toLowerCase() === 'y' || e.shiftKey) doRedo(); else doUndo();
  });
  $('#page').addEventListener('beforeinput', function (e) { if (e.inputType === 'historyUndo') { e.preventDefault(); doUndo(); } else if (e.inputType === 'historyRedo') { e.preventDefault(); doRedo(); } });

  // ---- The address bar: every job has its own address, and Back goes back ----
  var BASE_URL = (window.OC && OC.generateUrl) ? OC.generateUrl('/apps/strata/') : '';
  function goUrl(path, instead) {
    if (!BASE_URL || !window.history || !history.pushState) return;
    var to = BASE_URL + (path || '') + (root.classList.contains('strata-standalone') || /[?&]standalone=1/.test(location.search) ? '?standalone=1' : ''); if (location.pathname + location.search === to) return;
    try { history[instead ? 'replaceState' : 'pushState']({ strata: 1 }, '', to); } catch (e) {}
  }
  function urlJob() { var m = /\/apps\/strata\/job\/([^/?#]+)/.exec(location.pathname); return m ? decodeURIComponent(m[1]) : ''; }
  window.addEventListener('popstate', function () {
    var id = urlJob(); if (document.getElementById('st-obs')) { if (CUR_JOB) goUrl('job/' + encodeURIComponent(CUR_JOB.id)); return; }
    if (!id) { if (!$('#tab-workspace').hidden) showTab('jobs'); } else if (CUR_JOB && CUR_JOB.id === id) { if ($('#tab-workspace').hidden) openJob(id); } else openJob(id);
  });

  // ---- Tabs ----
  function showTab(name) {
    if (name !== 'workspace' && name !== 'locked' && urlJob()) goUrl('');
    if (name !== 'locked') { clearTimeout(LOCK_T); if (LOCKED) { if (name !== 'workspace') api('GET', '/jobs/' + encodeURIComponent(LOCKED) + '/version?win=' + WIN + '&do=bye').catch(function () {}); LOCKED = ''; document.title = TITLE; } }
    if (name !== 'workspace') { OPENING++; STAT.end('open'); }
    $$('.st-nav-btn[data-tab]').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
    if (name !== 'workspace' && !$('#tab-workspace').hidden) leaveJob();
    $$('.st-tab').forEach(function (t) { t.hidden = t.id !== 'tab-' + name; });
    if (name !== 'workspace') { stopPoll(); $('#ws-docs-drawer').hidden = true; $('#st-fmtbar').hidden = true; }
    if (name !== 'tokens') { var to = $('#tok-once'); if (to) { to.hidden = true; to.innerHTML = ''; } }
    if (name === 'jobs') loadJobs();
    if (name === 'tokens') loadTokens();
    if (name === 'templates' && IS_ADMIN) loadAdminTemplates();
    if (name === 'downloads' && IS_ADMIN) loadAdminDownloads();
    if (name === 'settings' && IS_ADMIN) loadAdminSettings();
  }
  $$('.st-nav-btn[data-tab]').forEach(function (b) { b.addEventListener('click', function () { if (b.dataset.tab === 'workspace' && CUR_JOB && $('#tab-workspace').hidden) openJob(CUR_JOB.id); else showTab(b.dataset.tab); }); });

  // Guides sub-tabs + AI platform tabs
  $$('.js-gtab').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('.js-gtab').forEach(function (x) { x.classList.toggle('on', x === b); });
      $$('.st-guide').forEach(function (g) { g.hidden = g.id !== 'guide-' + b.dataset.g; });
    });
  });
  $$('.js-ptab').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('.js-ptab').forEach(function (x) { x.classList.toggle('on', x === b); });
      $$('.st-plat').forEach(function (p) { p.hidden = p.id !== 'plat-' + b.dataset.p; });
    });
  });
  $$('.js-go-tab').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });
  var cmp = $('#copy-master-prompt');
  if (cmp) cmp.addEventListener('click', function () { copyStr($('#master-prompt').textContent, 'Master Module prompt copied'); });
  var csc = $('#copy-server-cmd');
  if (csc) csc.addEventListener('click', function () { copyStr($('#server-deploy-cmd').textContent, 'Deploy command copied'); });

  function loadUserPrefs() {
    return api('GET', '/prefs').then(function (r) { USER_PREFS = (r && r.start_off) || {}; }, function () {});
  }

  // ---- Modal & Discussion Step 1 Structure Slide-Out Drawer ----
  function openStructDrawer() {
    if (!CUR_JOB) return;
    var dr = $('#st-struct-drawer'), ed = $('#st-struct-ed');
    var html = (CUR_JOB.blocks && typeof CUR_JOB.blocks.disc_step1 === 'string' && CUR_JOB.blocks.disc_step1.trim())
      ? CUR_JOB.blocks.disc_step1
      : '';
    ed.innerHTML = html;
    dr.hidden = false;
  }
  $('#st-struct-drawer').addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); this.hidden = true; } });
  $('#st-struct-close').addEventListener('click', function () { $('#st-struct-drawer').hidden = true; });
  $('#st-struct-ed').addEventListener('input', function () {
    if (!CUR_JOB) return;
    CUR_JOB.blocks = CUR_JOB.blocks || {};
    CUR_JOB.blocks.disc_step1 = this.innerHTML;
    scheduleSave();
  });

  function openModal(title, html, wide) {
    $('#st-modal-title').textContent = title;
    $('#st-modal-body').innerHTML = html;
    $('.st-modal-box', $('#st-modal')).classList.toggle('wide', !!wide);
    $('#st-modal').hidden = false;
  }
  $('#st-modal-close').addEventListener('click', function () { $('#st-modal').hidden = true; $('#st-modal-body').innerHTML = ''; });

  // ---- Templates loader ----
  function loadTemplates(full) {
    return api('GET', '/templates' + (full ? '?full=1' : '')).then(function (res) {
      TEMPLATES = res.templates || [];
      ['#nj-slot', '#ws-slot'].forEach(function (sel) {
        var el = $(sel); if (!el) return;
        var prev = el.value;
        el.innerHTML = TEMPLATES.length
          ? TEMPLATES.map(function (t) { return '<option value="' + esc(t.slot_id) + '">' + esc(t.label) + '</option>'; }).join('')
          : '<option value="engineering-report">No templates uploaded yet (Admin -> Templates)</option>';
        if (prev && TEMPLATES.some(function (t) { return t.slot_id === prev; })) el.value = prev;
      });
      return TEMPLATES;
    });
  }

  // ---- Jobs Register ----
  /* who has which job open right now, looked up again while the list is on the screen */
  var OPEN = {}, OPEN_T = 0;
  function openSay(id) { return OPEN[id] && OPEN[id].length ? OPEN[id].join(' and ') + (OPEN[id].length > 1 ? ' have' : ' has') + ' this job open right now.\n\n' : ''; }
  function openBy(l) {
    if (l) OPEN = l; $$('.jb-open', $('#jobs-list')).forEach(function (n) { var t = openSay(n.dataset.id) ? 'Open now: ' + OPEN[n.dataset.id].join(', ') : ''; if (n.textContent !== t) n.textContent = t; });
    clearTimeout(OPEN_T); OPEN_T = setTimeout(function again() { if ($('#tab-jobs').hidden) return; if (document.hidden) { OPEN_T = setTimeout(again, 10000); return; } api('GET', '/jobs?only=open').then(function (r) { openBy(r.open || {}); }, function () { openBy(); }); }, 10000);
  }
  function loadJobs() {
    $('#jobs-list').innerHTML = 'Loading jobs…'; clearTimeout(OPEN_T);
    api('GET', '/jobs').then(function (res) {
      openBy(res.open); var list = res.jobs || [], find = $('#jobs-find'); find.hidden = list.length < 4 && !find.value;
      find.oninput = function () { var q = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean), n = 0; $$('tbody tr', $('#jobs-list')).forEach(function (tr) { var t = tr.dataset.t || '', hit = q.every(function (w) { return t.indexOf(w) >= 0; }); tr.hidden = !hit; if (hit) n++; }); var no = $('.jobs-no', $('#jobs-list')); if (no) no.hidden = n > 0; };
      if (!list.length) { $('#jobs-list').innerHTML = '<p class="st-sub">No jobs yet. Click <strong>+ New Job</strong> to create one.</p>'; return; }
      var rows = list.map(function (j) {
        return '<tr data-t="' + esc([j.address, j.id, j.project_no, j.created_by_name || j.created_by, j.card_title].filter(Boolean).join(' ').toLowerCase()) + '">' +
          '<td><strong>' + esc(j.address || '(Draft — no address yet)') + '</strong><br><span class="jb-open" data-id="' + esc(j.id) + '"></span></td>' +
          '<td><button type="button" class="st-badge id-btn js-copy-id" data-id="' + esc(j.id) + '">' + esc(j.id) + '</button></td>' +
          '<td>' + esc(j.slot_id) + '</td>' +
          '<td>' + esc(j.created_by_name || j.created_by) + '<br><small class="st-sub">' + esc(fmtTime(j.created_at)) + '</small></td>' +
          '<td>' + (j.card_id ? j.card_files + ' on card (' + fmtBytes(j.card_bytes) + ')' + (j.doc_count ? '<br>' : '') : '') + (j.doc_count || !j.card_id ? j.doc_count + ' files (' + fmtBytes(j.upload_bytes) + ')' : '') + '</td>' +
          '<td class="st-row">' +
            '<button type="button" class="st-btn sm pri js-open" data-id="' + esc(j.id) + '">Open</button>' +
            (j.doc_count ? '<button type="button" class="st-btn sm js-purge" data-id="' + esc(j.id) + '">Purge Uploads</button>' : '') +
            '<button type="button" class="st-btn sm dan js-del" data-id="' + esc(j.id) + '">Delete</button>' +
          '</td></tr>';
      }).join('');
      setTimeout(openBy, 0); $('#jobs-list').innerHTML = '<table class="st-tbl"><thead><tr><th>Property Address</th><th>Job ID</th><th>Template</th><th>Created By</th><th>Uploads</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table><p class="st-sub jobs-no" hidden>No job matches that search.</p>'; if (find.value) find.oninput();
      $$('.js-copy-id', $('#jobs-list')).forEach(function (b) { b.addEventListener('click', function () { copyStr(b.dataset.id, 'Copied Job ID: ' + b.dataset.id); }); });
      $$('.js-open', $('#jobs-list')).forEach(function (b) { b.addEventListener('click', function () { openJob(b.dataset.id); }); });
      $$('.js-purge', $('#jobs-list')).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm(openSay(b.dataset.id) + 'Purge all raw uploaded files from ' + b.dataset.id + '? Report text and values stay intact.')) return;
          api('POST', '/jobs/' + encodeURIComponent(b.dataset.id) + '/purge', {}).then(function (r) { toast('Purged ' + r.purged_count + ' files (' + fmtBytes(r.freed_bytes) + ' freed)'); loadJobs(); }, function (e) { toast(e.message); });
        });
      });
      $$('.js-del', $('#jobs-list')).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm(openSay(b.dataset.id) + 'Delete job ' + b.dataset.id + ' permanently?')) return;
          api('DELETE', '/jobs/' + encodeURIComponent(b.dataset.id)).then(function () { toast('Deleted ' + b.dataset.id); loadJobs(); }, function (e) { toast(e.message); });
        });
      });
    }, function (e) { $('#jobs-list').innerHTML = '<p class="st-sub">Error loading jobs: ' + esc(e.message) + '</p>'; });
  }
  // ---- New job: from a Deck card, or blank ----
  var DECK = root.dataset.deck === '1', NJ_LISTS = [], NJ_SEQ = 0;
  function njTab(which) {
    var card = DECK && which === 'card';
    $('#nj-tabs').hidden = !DECK;
    $('#nj-card').hidden = !card; $('#nj-blank').hidden = card;
    [['#nj-tab-card', card], ['#nj-tab-blank', !card]].forEach(function (t) { $(t[0]).classList.toggle('on', t[1]); $(t[0]).setAttribute('aria-selected', String(t[1])); });
    if (card) njBoards(); else $('#nj-addr').focus();
  }
  function njClose() { $('#new-job-bar').hidden = true; $('#nj-find').value = ''; }
  function njRemember(id) { try { if (id === undefined) return localStorage.getItem('strata:board'); localStorage.setItem('strata:board', id); } catch (_) {} return null; }
  function njBoards() {
    $('#nj-lists').innerHTML = '<p class="st-sub">Loading cards…</p>';
    api('GET', '/deck/boards').then(function (r) {
      var list = r.boards || [], last = njRemember();
      $('#nj-board').innerHTML = list.map(function (b) { return '<option value="' + b.id + '">' + esc(b.title) + '</option>'; }).join('');
      if (!list.length) { $('#nj-lists').innerHTML = '<p class="st-sub">You have no Deck boards yet. Use Blank job instead.</p>'; return; }
      if (last && list.some(function (b) { return String(b.id) === last; })) $('#nj-board').value = last;
      njCards();
    }, function (e) { $('#nj-lists').innerHTML = '<p class="st-sub">' + esc(e.message) + '</p>'; });
  }
  function njCards() {
    var id = $('#nj-board').value, seq = ++NJ_SEQ; if (!id) return;
    njRemember(id);
    api('GET', '/deck/boards/' + encodeURIComponent(id)).then(function (r) {
      if (seq !== NJ_SEQ) return;
      NJ_LISTS = r.lists || []; njDraw(); $('#nj-find').focus();
    }, function (e) { if (seq === NJ_SEQ) $('#nj-lists').innerHTML = '<p class="st-sub">' + esc(e.message) + '</p>'; });
  }
  function njDraw() {
    var q = $('#nj-find').value.trim().toLowerCase().split(/\s+/).filter(Boolean), shown = 0;
    var html = NJ_LISTS.map(function (l) {
      var cards = l.cards.filter(function (c) { var t = c.title.toLowerCase(); return q.every(function (w) { return t.indexOf(w) >= 0; }); });
      if (!cards.length) return '';
      shown += cards.length;
      return '<section class="nj-list"><h3>' + esc(l.title) + ' <span>' + cards.length + '</span></h3>' + cards.map(function (c) {
        return '<button type="button" class="nj-item' + (c.job_id ? ' has' : '') + '" data-id="' + c.id + '" data-job="' + esc(c.job_id || '') + '">' +
          '<span class="nj-main"><strong>' + esc(c.address || c.title) + '</strong>' +
          '<small>' + (c.project_no ? 'Job ' + esc(c.project_no) + ' · ' : '') + c.files + (c.files === 1 ? ' file' : ' files') + '</small></span>' +
          '<span class="nj-act">' + (c.job_id ? 'Open ' + esc(c.job_id) : 'Start job') + '</span></button>';
      }).join('') + '</section>';
    }).join('');
    $('#nj-lists').innerHTML = shown ? html : '<p class="st-sub">' + (q.length ? 'No cards match that search.' : 'This board has no cards yet.') + '</p>';
    $$('.nj-item', $('#nj-lists')).forEach(function (b) {
      b.addEventListener('click', function () { if (b.dataset.job) { njClose(); openJob(b.dataset.job); } else njConfirm(b.dataset.id); });
    });
  }
  /* a suburb in capitals, as Deck and the post have it, is written the way the report writes it */
  function calm(a) { return String(a || '').replace(/\b[A-Z][A-Z'’-]{2,}\b/g, function (w) { return /^(QLD|NSW|VIC|TAS|ACT|CBD|PO|RMB|LOT)$/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase().replace(/([-'’])([a-z])/g, function (_, x, y) { return x + y.toUpperCase(); }); }); }
  function njConfirm(cardId) {
    return api('GET', '/deck/cards/' + encodeURIComponent(cardId)).then(function (c) {
      if (c.job_id) { njClose(); openJob(c.job_id); return; }
      var files = c.files.length
        ? '<ul class="nj-files">' + c.files.map(function (f) { return '<li><span>' + esc(f.name) + '</span><small>' + fmtBytes(f.size) + '</small></li>'; }).join('') + '</ul>'
        : '<p class="st-sub">No files on this card yet. Files added to it later will show up in the job.</p>';
      openModal('New job from card', '<p class="st-sub nj-from">' + esc(c.board) + ' · ' + esc(c.title) + '</p>' +
        '<form id="nj-form" class="nj-form">' +
        '<label>Address<input class="st-input" id="njc-addr" value="' + esc(calm(c.address)) + '"></label>' +
        '<label>Job number<input class="st-input" id="njc-no" value="' + esc(c.project_no) + '" placeholder="Without the letters in front"></label>' +
        '<label>Template<select class="st-select" id="njc-slot">' + $('#nj-slot').innerHTML + '</select></label>' +
        '<div class="nj-lab">Files from the card</div>' + files +
        '<div class="st-row nj-go"><button type="submit" class="st-btn pri" id="njc-go">Create &amp; Open</button></div></form>');
      $('#nj-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var go = $('#njc-go'); if (go.disabled) return; go.disabled = true; go.textContent = 'Creating…';
        api('POST', '/deck/cards/' + encodeURIComponent(c.id) + '/job', { address: $('#njc-addr').value.trim(), project_no: $('#njc-no').value.trim(), slot_id: $('#njc-slot').value }).then(function (j) {
          $('#st-modal-close').click(); njClose(); openJob(j.id);
        }, function (err) { go.disabled = false; go.textContent = 'Create & Open'; toast(err.message); });
      });
      $('#njc-addr').focus();
    }, function (e) { toast(e.message); });
  }
  $('#btn-new-job').addEventListener('click', function () { $('#new-job-bar').hidden = false; njTab('card'); });
  $('#nj-tab-card').addEventListener('click', function () { njTab('card'); });
  $('#nj-tab-blank').addEventListener('click', function () { njTab('blank'); });
  $('#nj-board').addEventListener('change', njCards);
  $('#nj-find').addEventListener('input', njDraw);
  $('#nj-addr').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#nj-create').click(); } else if (e.key === 'Escape') njClose(); });
  $('#nj-find').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var f = $$('.nj-item', $('#nj-lists')); if (f.length === 1) f[0].click(); } });
  $('#nj-card-cancel').addEventListener('click', njClose);
  $('#nj-cancel').addEventListener('click', njClose);
  $('#nj-create').addEventListener('click', function () {
    var b = this; if (b.disabled) return; b.disabled = true; b.textContent = 'Creating…'; var end = function () { b.disabled = false; b.textContent = 'Create & Open'; };
    api('POST', '/jobs', { address: $('#nj-addr').value.trim(), slot_id: $('#nj-slot').value }).then(function (job) {
      end(); $('#nj-addr').value = ''; $('#new-job-bar').hidden = true; openJob(job.id);
    }, function (e) { end(); toast(e.message); });
  });

  // ---- Placeholder Figure SVG (exact offline Strata look) ----
  function placeholderImg(id) {
    var aer = id === 'fig2', w = 800, h = aer ? 470 : 560, lab = aer ? 'Aerial image (Nearmap screenshot)' : 'Front elevation photo';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<rect width="100%" height="100%" fill="#3a3a37"/><rect x="10" y="10" width="' + (w - 20) + '" height="' + (h - 20) + '" fill="none" stroke="#6a6963" stroke-width="2" stroke-dasharray="10 8"/>' +
      '<g transform="translate(' + (w / 2 - 60) + ' ' + (h / 2 - 70) + ')" fill="none" stroke="#9a9890" stroke-width="5" stroke-linejoin="round"><rect x="0" y="0" width="120" height="90" rx="10"/><circle cx="36" cy="30" r="11"/><path d="M6 82l38-36 26 24 16-12 28 24"/></g>' +
      '<text x="50%" y="' + (h / 2 + 60) + '" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="26" fill="#bdbdbd">' + lab + '</text></svg>';
    return 'data:image/svg+xml;base64,' + btoa(svg);
  }

  // ---- Aerial marks, drawn at the size the template's own shapes will have in Word ----
  function sv(t, a) { var e = document.createElementNS('http://www.w3.org/2000/svg', t); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); return e; }
  /* L: the mark, W: picture width in pixels, k: picture pixels per Word unit for the current crop, G: the template's shapes, measured */
  function drawMark(L, W, k, G) {
    var g = sv('g', {}), u = W / 100, font = 'Calibri, Carlito, "Segoe UI", Arial, sans-serif';
    if (L.t === 'box' || L.t === 'circle') {
      var b = G.box || { w: 28575, color: '#FF0000', dash: 'sysDash' }, sw = Math.max(1, b.w * k);
      var da = b.dash === 'sysDash' ? (3 * sw) + ' ' + sw : b.dash === 'sysDot' || b.dash === 'dot' ? sw + ' ' + sw : (4 * sw) + ' ' + (3 * sw);
      var bg = sv('g', { transform: 'rotate(' + (L.rot || 0) + ' ' + L.cx + ' ' + L.cy + ')' }), x0 = L.cx - L.w / 2, y0 = L.cy - L.h / 2;
      var shape = function (o) { return L.t === 'box' ? sv('rect', Object.assign({ x: x0, y: y0, width: L.w, height: L.h }, o)) : sv('ellipse', Object.assign({ cx: L.cx, cy: L.cy, rx: L.w / 2, ry: L.h / 2 }, o)); };
      bg.append(shape({ fill: 'none', stroke: b.color, 'stroke-width': sw, 'stroke-dasharray': da }),
        shape({ fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(2.4 * u, sw * 3), 'pointer-events': 'stroke', 'data-part': 'move' }),
        sv('circle', { 'class': 'grip', cx: x0 + L.w, cy: y0 + L.h, r: 1.1 * u, fill: '#fff', stroke: '#2a2a2a', 'stroke-width': 0.3 * u, 'data-part': 'size' }),
        sv('circle', { 'class': 'grip', cx: L.cx, cy: y0 - 3 * u, r: 1.1 * u, fill: '#4cc9f0', stroke: '#fff', 'stroke-width': 0.3 * u, 'data-part': 'rot' }));
      g.append(bg);
    } else if (L.t === 'arrow') {
      var an = G.line || { w: 31750, color: '#FF0000' }, w1 = Math.max(1, an.w * k), l1 = Math.hypot(L.ax - L.x, L.ay - L.y) || 1, vx = (L.ax - L.x) / l1, vy = (L.ay - L.y) / l1, h1 = Math.min(l1, w1 * 4.5), q1 = w1 * 2.4, ex = L.ax - vx * h1, ey = L.ay - vy * h1;
      g.append(sv('line', { x1: L.x, y1: L.y, x2: ex, y2: ey, stroke: an.color, 'stroke-width': w1 }), sv('polygon', { points: [L.ax, L.ay, ex - vy * q1, ey + vx * q1, ex + vy * q1, ey - vx * q1].join(' '), fill: an.color }),
        sv('line', { x1: L.x, y1: L.y, x2: L.ax, y2: L.ay, stroke: 'transparent', 'stroke-width': Math.max(2.4 * u, w1 * 3), 'data-part': 'move' }),
        sv('circle', { 'class': 'grip', cx: L.x, cy: L.y, r: 1.1 * u, fill: '#fff', stroke: '#2a2a2a', 'stroke-width': 0.3 * u, 'data-part': 'tail' }), sv('circle', { 'class': 'grip', cx: L.ax, cy: L.ay, r: 1.1 * u, fill: '#fff', stroke: '#2a2a2a', 'stroke-width': 0.3 * u, 'data-part': 'target' }));
    } else if (L.t === 'tag') {
      var lb = G.label || { cx: 1091862, cy: 247650, text: 'Subject Property', pt: 9, ln: 6350 }, ln = G.line || { w: 31750, color: '#FF0000' }, txt = L.text || '';
      var bw = Math.max(lb.cx * 0.45, lb.cx * txt.length / Math.max(8, (lb.text || '').length)) * k, bh = lb.cy * k, lx = L.x, ly = L.y;
      if (L.ax != null) {
        var dx = L.ax - lx, dy = L.ay - ly, kk = Math.min(Math.abs(dx) > 1 ? (bw / 2) / Math.abs(dx) : 1e9, Math.abs(dy) > 1 ? (bh / 2) / Math.abs(dy) : 1e9, 1);
        var sx = lx + dx * kk, sy = ly + dy * kk, lw = Math.max(1, ln.w * k), len = Math.hypot(L.ax - sx, L.ay - sy) || 1, ux = (L.ax - sx) / len, uy = (L.ay - sy) / len;
        var ah = Math.min(len, lw * 4.5), aw = lw * 2.4, bx = L.ax - ux * ah, by = L.ay - uy * ah;
        g.append(sv('line', { x1: sx, y1: sy, x2: bx, y2: by, stroke: ln.color, 'stroke-width': lw }),
          sv('polygon', { points: [L.ax, L.ay, bx - uy * aw, by + ux * aw, bx + uy * aw, by - ux * aw].join(' '), fill: ln.color }),
          sv('circle', { cx: L.ax, cy: L.ay, r: Math.max(1.4 * u, ah), fill: 'transparent', 'data-part': 'target' }));
      }
      g.append(sv('rect', { x: lx - bw / 2, y: ly - bh / 2, width: bw, height: bh, fill: '#fff', stroke: '#000', 'stroke-width': Math.max(0.6, (lb.ln || 6350) * k), 'data-part': 'move' }));
      var t = sv('text', { x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': (lb.pt || 9) * 12700 * k, 'font-weight': '700', 'font-family': font, fill: '#000', 'data-part': 'move' });
      t.textContent = txt; g.append(t);
    } else if (L.t === 'north') {
      var n = G.north || { cx: 638093, cy: 623187, fill: '#0070C0', text: 'North', pt: 7 }, w = n.cx * k, h = n.cy * k, head = h * 0.45, shw = w * 0.5;
      var ng = sv('g', { transform: 'translate(' + L.x + ' ' + L.y + ')' });
      ng.append(sv('polygon', { points: [0, -h / 2, w / 2, -h / 2 + head, shw / 2, -h / 2 + head, shw / 2, h / 2, -shw / 2, h / 2, -shw / 2, -h / 2 + head, -w / 2, -h / 2 + head].join(' '), fill: n.fill, stroke: '#000', 'stroke-width': Math.max(0.6, 9525 * k), 'stroke-linejoin': 'miter' }));
      var nt = sv('text', { x: 0, y: -h / 2 + head + (h - head) / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': (n.pt || 7) * 12700 * k, 'font-weight': '700', 'font-family': font, fill: '#000' });
      nt.textContent = n.text || 'North'; ng.append(nt, sv('rect', { x: -w / 2, y: -h / 2, width: w, height: h, fill: 'transparent', 'data-part': 'move' })); g.append(ng);
    }
    return g;
  }

  /* labels and the north mark never leave the cropped picture (Word does the same) */
  function inCrop(L, W, H, c, k, G) {
    if (L.t !== 'tag' && L.t !== 'north') return L;
    var w, h, n = G.north || { cx: 638093, cy: 623187 }, lb = G.label || { cx: 1091862, cy: 247650, text: 'Subject Property' };
    if (L.t === 'north') { w = n.cx * k; h = n.cy * k; } else { w = Math.max(lb.cx * 0.45, lb.cx * (L.text || '').length / Math.max(8, (lb.text || '').length)) * k; h = lb.cy * k; }
    return Object.assign({}, L, { x: Math.max(c[0] * W + w / 2, Math.min(c[2] * W - w / 2, L.x)), y: Math.max(c[1] * H + h / 2, Math.min(c[3] * H - h / 2, L.y)) });
  }

  var MARKED = null; // the picture whose mark is selected, for the Delete key
  document.addEventListener('pointerdown', function (e) { if (MARKED && !MARKED.fig.contains(e.target)) { MARKED.pick(-1); MARKED = null; } }, true);
  document.addEventListener('keydown', function (e) {
    if (!MARKED || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
    var a = document.activeElement; if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    e.preventDefault(); MARKED.remove();
  });

  var PH = null; // pictures put in by hand (strata-photos.js)
  function initFigures(page) {
    var fill = (CUR_JOB && CUR_JOB.fill) || {}, state = (CUR_JOB && CUR_JOB.state) || (CUR_JOB.state = { off: [], fig: {} });
    state.fig = state.fig && !Array.isArray(state.fig) ? state.fig : {};
    var G = (CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.wordmap && CUR_TPL.processed.wordmap.gshape) || {};
    MARKED = null;
    $$('figure.fig', page).forEach(function (fig) {
      var id = fig.dataset.fig, stage = $('.stage', fig), img = $('img.base', stage);
      if (!stage || !img) return;
      fig.querySelectorAll('[data-gen]').forEach(function (n) { n.remove(); });
      var spec = (fill.fig && fill.fig[id]) || {}, mine = state.fig[id];
      // a picture the engineer chose stands before the one the AI placed
      if (mine && mine.img) spec = { img: mine.img, crop: [0, 0, 1, 1], labels: [] };
      if (!spec.img) {
        img.src = placeholderImg(id);
        img.alt = 'Placeholder picture'; img.title = 'Click to choose a picture, or drop one here';
        img.onclick = function () { if (PH) PH.chooseFigure(id); };
        var ask = document.createElement('div'); ask.className = 'ftb'; ask.setAttribute('data-gen', '1'); ask.innerHTML = '<button type="button">Choose a picture…</button>'; ask.firstChild.addEventListener('click', img.onclick); stage.after(ask);
        return;
      }
      img.onclick = null; img.alt = ''; img.removeAttribute('title');
      // always the state as it is now: saving, undo and updates from others can replace the object
      function st() { var f = CUR_JOB.state.fig = CUR_JOB.state.fig && !Array.isArray(CUR_JOB.state.fig) ? CUR_JOB.state.fig : {}; return f[id] || (f[id] = { crop: (spec.crop || [0, 0, 1, 1]).slice() }); }
      function labs() { return st().labels || spec.labels || []; }
      function own() { var s = st(); if (!s.labels) s.labels = JSON.parse(JSON.stringify(spec.labels || [])); return s.labels; }
      st();
      var marks = !!(spec.labels && spec.labels.length) || /aerial/i.test(($('.cap', fig) || {}).textContent || '');
      var clip = document.createElement('div'); clip.className = 'clip'; clip.setAttribute('data-gen', '1');
      var shade = document.createElement('div'); shade.className = 'shade'; clip.appendChild(shade);
      var cbox = document.createElement('div'); cbox.className = 'cbox'; cbox.setAttribute('data-gen', '1');
      cbox.title = 'Drag edges or corners to crop';
      ['n', 'e', 's', 'w'].forEach(function (h) { var b = document.createElement('b'); b.dataset.h = h; cbox.appendChild(b); });
      ['nw', 'ne', 'sw', 'se'].forEach(function (h) { var i = document.createElement('i'); i.dataset.h = h; cbox.appendChild(i); });
      stage.append(clip, cbox);
      var svg = null, sel = -1, tb = null, me = { fig: fig, pick: function (i) { sel = i; draw(); }, remove: function () { if (sel < 0) return; pushUndo(true); own().splice(sel, 1); sel = -1; MARKED = null; draw(); scheduleSave(); } };
      function pick(i) { sel = i; MARKED = i < 0 ? null : me; draw(); }
      function place() {
        var c = st().crop;
        [cbox, shade].forEach(function (n) {
          n.style.left = c[0] * 100 + '%'; n.style.top = c[1] * 100 + '%';
          n.style.width = (c[2] - c[0]) * 100 + '%'; n.style.height = (c[3] - c[1]) * 100 + '%';
        });
      }
      function draw() {
        if (!svg || !img.naturalWidth) return;
        var W = img.naturalWidth, c = st().crop, k = (c[2] - c[0]) * W / (G.pic || 5551423);
        svg.setAttribute('viewBox', '0 0 ' + W + ' ' + img.naturalHeight); svg.textContent = '';
        labs().forEach(function (L, i) { var g = drawMark(inCrop(L, W, img.naturalHeight, c, k, G), W, k, G); g.setAttribute('class', 'gd' + (i === sel ? ' sel' : '')); g.setAttribute('data-i', i); svg.append(g); });
        $('.ftb-rm', tb).disabled = sel < 0;
      }
      tb = document.createElement('div'); tb.className = 'ftb'; tb.setAttribute('data-gen', '1'); stage.after(tb);
      var add = function (label, tip, fn, cls) { var b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = tip; if (cls) b.className = cls; b.addEventListener('click', fn); tb.append(b); };
      if (marks) {
        svg = sv('svg', { 'class': 'lbl', 'data-gen': '1', preserveAspectRatio: 'none' }); stage.append(svg);
        var put = function (make, words) { return function again() { if (!img.naturalWidth) { if (!img.complete) { toast('One moment, the picture is still loading'); img.addEventListener('load', again, { once: true }); } return; } pushUndo(true); var c = st().crop, W = img.naturalWidth, H = img.naturalHeight, X = function (f) { return Math.round((c[0] + (c[2] - c[0]) * f) * W); }, Y = function (f) { return Math.round((c[1] + (c[3] - c[1]) * f) * H); }; own().push(make(X, Y, c, W, H)); pick(own().length - 1); scheduleSave(); if (document.activeElement && tb.contains(document.activeElement)) document.activeElement.blur(); if (words) setTimeout(function () { reword(own().length - 1, true); }, 60); }; }; // the words are asked for at once, and a space typed next does not press the button again
        add('Add label', 'A label with an arrow. Double-click it to change the words.', put(function (X, Y) { return { t: 'tag', text: 'Subject Property', x: X(0.3), y: Y(0.2), ax: X(0.5), ay: Y(0.45) }; }, true));
        add('Add outline', 'A red outline to put around the building', put(function (X, Y, c, W, H) { return { t: 'box', cx: X(0.5), cy: Y(0.5), w: Math.round((c[2] - c[0]) * W * 0.2), h: Math.round((c[3] - c[1]) * H * 0.25), rot: 0 }; }));
        add('North mark', 'The template’s north mark', function () { var i = labs().findIndex(function (x) { return x.t === 'north'; }); if (i >= 0) { pick(i); return; } put(function (X, Y) { return { t: 'north', x: X(0.08), y: Y(0.88), s: 8 }; })(); });
        add('Remove', 'Remove the selected mark (or press Delete)', function () { me.remove(); }, 'ftb-rm');
        add('Reset marks', 'Back to the marks the AI placed', function () { pushUndo(true); delete st().labels; pick(-1); scheduleSave(); });
        // the mark is drawn again on every click, so the browser never sees two clicks on the same thing
        var twice = { i: -1, t: 0 }; function reword(i, same1) { var L = labs()[i]; if (!L || L.t !== 'tag') return; var t = prompt('Label text', L.text || ''); if (t === null || !t.trim()) return; if (!same1) pushUndo(true); own()[i].text = t.trim(); draw(); scheduleSave(); }
        svg.addEventListener('pointerdown', function (e) {
          var t = e.target.closest && e.target.closest('[data-part]'), g = t && t.closest('.gd'); if (!g || e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); if (document.activeElement && document.activeElement.isContentEditable) document.activeElement.blur();
          var i = +g.dataset.i, part = t.getAttribute('data-part'), L0 = JSON.parse(JSON.stringify(labs()[i])), r = stage.getBoundingClientRect(), k = img.naturalWidth / r.width, x0 = e.clientX, y0 = e.clientY, moved = false;
          pick(i);
          function mv(ev) {
            var dx = (ev.clientX - x0) * k, dy = (ev.clientY - y0) * k;
            if (!moved) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) <= 2) return; moved = true; pushUndo(true); }
            var L = own()[i]; if (!L) return;
            var cl = function (v, m) { return Math.round(Math.max(0, Math.min(m, v))); }, W = img.naturalWidth, H = img.naturalHeight;
            if (L.t === 'tag') { if (part === 'target') { L.ax = cl(L0.ax + dx, W); L.ay = cl(L0.ay + dy, H); } else { L.x = cl(L0.x + dx, W); L.y = cl(L0.y + dy, H); } }
            else if (L.t === 'north') { L.x = cl(L0.x + dx, W); L.y = cl(L0.y + dy, H); }
            else if (part === 'size') { var a = (L0.rot || 0) * Math.PI / 180; L.w = Math.round(Math.max(8, L0.w + 2 * (dx * Math.cos(a) + dy * Math.sin(a)))); L.h = Math.round(Math.max(8, L0.h + 2 * (-dx * Math.sin(a) + dy * Math.cos(a)))); }
            else if (part === 'rot') { L.rot = Math.round(Math.atan2((ev.clientY - r.top) * k - L0.cy, (ev.clientX - r.left) * k - L0.cx) * 180 / Math.PI + 90); if (L.rot > 180) L.rot -= 360; }
            else { L.cx = cl(L0.cx + dx, W); L.cy = cl(L0.cy + dy, H); }
            draw();
          }
          function up() { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); if (moved) { scheduleSave(); return; } if (twice.i === i && Date.now() - twice.t < 450) { twice.t = 0; reword(i); } else twice = { i: i, t: Date.now() }; }
          document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
        });
      }
      add('Copy picture', 'Copy the cropped picture', function () { copyCroppedFig(img, st().crop); });
      add('Replace picture…', 'Use another picture here. Its marks start again.', function () { if (PH) PH.chooseFigure(id); });
      img.onload = function () { place(); draw(); };
      img.src = spec.img; place(); if (img.complete) draw();
      cbox.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return; e.preventDefault();
        var h = e.target.dataset.h || 'move', r = stage.getBoundingClientRect(), c0 = st().crop.slice(), x0 = e.clientX, y0 = e.clientY, moved = false;
        function cl(v, a, b) { return Math.max(a, Math.min(b, v)); }
        function mv(ev) {
          var dx = (ev.clientX - x0) / r.width, dy = (ev.clientY - y0) / r.height;
          if (!moved) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) <= 4) return; moved = true; pushUndo(true); }
          var a = c0[0], b = c0[1], c = c0[2], d = c0[3];
          if (h === 'move') { var w = c - a, hh = d - b; a = cl(a + dx, 0, 1 - w); b = cl(b + dy, 0, 1 - hh); c = a + w; d = b + hh; }
          else { if (h.indexOf('w') >= 0) a = cl(a + dx, 0, c - 0.05); if (h.indexOf('e') >= 0) c = cl(c + dx, a + 0.05, 1); if (h.indexOf('n') >= 0) b = cl(b + dy, 0, d - 0.05); if (h.indexOf('s') >= 0) d = cl(d + dy, b + 0.05, 1); }
          st().crop = [a, b, c, d]; place(); draw();
        }
        function up() {
          document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
          if (moved) scheduleSave();
        }
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
      });
    });
  }

  function copyCroppedFig(img, crop) {
    try {
      var cv = document.createElement('canvas');
      var W = img.naturalWidth, H = img.naturalHeight;
      cv.width = Math.round((crop[2] - crop[0]) * W); cv.height = Math.round((crop[3] - crop[1]) * H);
      cv.getContext('2d').drawImage(img, crop[0] * W, crop[1] * H, cv.width, cv.height, 0, 0, cv.width, cv.height);
      cv.toBlob(function (blob) {
        if (blob && window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
          navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () { toast('Cropped picture copied'); });
        }
      });
    } catch (e) {}
  }

  function preloadJobImages(job) {
    var src = (job && job.fill && job.fill.src) || {};
    var fig = (job && job.fill && job.fill.fig) || {};
    var seen = {};
    function grab(url) {
      if (!url || typeof url !== 'string' || seen[url]) return;
      seen[url] = 1;
      var im = new Image(); im.src = url;
    }
    Object.keys(src).forEach(function (k) { if (src[k] && src[k].img) grab(src[k].img); });
    Object.keys(fig).forEach(function (k) { if (fig[k] && fig[k].img) grab(fig[k].img); });
  }

  // ---- Workspace ----
  var OPENING = 0;
  function openJob(jobId) {
    var me = ++OPENING, left = leaveJob(); clearTimeout(LOCK_T); STAT.work('open', 'Opening ' + jobId, '');
    var enter = Promise.race([left, wait(1500)]).then(function () { return api('GET', '/jobs/' + encodeURIComponent(jobId) + '/version?win=' + WIN + '&do=enter'); }).catch(function () { return null; });
    Promise.all([loadTemplates(true), loadUserPrefs(), enter]).then(function (r) { if (me === OPENING && r[2] && r[2].locked) return { locked: r[2].locked }; return api('GET', '/jobs/' + encodeURIComponent(jobId)).then(jobTpl); }).then(function (job) {
      if (me !== OPENING) return; STAT.end('open'); if (job.locked) { locked(jobId, job.locked.name, 'wait'); return; }
      CUR_JOB = job; known(job, true); PHO0 = null; TOPV = job.version; EDITS = 0; NEW_F = {}; DOCS_SIG = ''; goUrl('job/' + encodeURIComponent(job.id));
      preloadJobImages(job);
      UNDO_STACK = []; REDO_STACK = []; updateUndoBtns();
      $('#nav-ws').hidden = false;
      showTab('workspace');
      var back = bringBack();
      renderWorkspace(false);
      if (back) { scheduleSave(); toast('Work that had not been saved yet is back in this job'); }
      setTimeout(function () { if (PH && CUR_JOB === job) PH.resume(); }, 4000);
      startPoll(); // the first answer also says whether this window looks after the Word file
      var pop = $('#btn-popout');
      if (pop) pop.href = (window.OC && OC.generateUrl) ? OC.generateUrl('/apps/strata/job/' + encodeURIComponent(job.id) + '?standalone=1') : ('?standalone=1');
    }, function (e) {
      if (me !== OPENING) return;
      if (e.off) { STAT.work('open', 'Opening ' + jobId, e.out ? 'You are signed out. Sign in in another tab.' : 'No connection. Trying again every few seconds.'); setTimeout(function () { if (me === OPENING && $('#tab-workspace').hidden) openJob(jobId); }, 5000); return; }
      STAT.bad('open', 'Could not open ' + jobId, e.message, function () { openJob(jobId); });
    });
  }

  // ---- One person at a time (a setting for admins) ----
  var LOCK_T = 0, LOCKED = '', TITLE = document.title;
  /* how: 'wait' somebody else has the job | 'lost' somebody took it while this window had no connection | 'given' handed over after a long pause */
  function locked(id, who, how, unsaved1) {
    var first = who.split(' ')[0]; showTab('locked'); goUrl('job/' + encodeURIComponent(id), true); LOCKED = id; clearTimeout(LOCK_T); var me = OPENING;
    $('#lk-title').textContent = how === 'given' ? who + ' has taken over ' + id : who + ' has ' + id + ' open';
    $('#lk-text').textContent = how === 'given' ? 'Nobody had touched the job here for a while and ' + first + ' was waiting for it. Everything you wrote is saved.' : how === 'lost' ? 'Only one person at a time can work in a job, so it is closed here. ' + (unsaved1 ? 'Your last words could not be saved. They are kept in this browser and come back when you open the job here again.' : 'Everything you wrote is saved.') : 'Only one person at a time can work in a job. ' + first + ' can see that you are waiting. If nobody touches the job for 10 minutes, it is saved and handed to you.';
    $('#lk-open').hidden = true; document.title = TITLE;
    var line = function (t, spin) { $('#lk-wait').hidden = !t; $('#lk-wait span').textContent = t; $('#lk-wait .ww-spin').style.display = spin ? '' : 'none'; };
    var free = function () { line(how === 'wait' ? '' : 'The job is free again.', false); $('#lk-open').hidden = false; $('#lk-title').textContent = id + ' is free now'; $('#lk-text').textContent = ''; document.title = 'Free now: ' + id; };
    var ask = function () {
      if ($('#tab-locked').hidden || LOCKED !== id || me !== OPENING) return; var again = function () { LOCK_T = setTimeout(ask, 4000); };
      // only somebody who is waiting for it is announced to the other one
      api('GET', how === 'wait' ? '/jobs/' + encodeURIComponent(id) + '/version?win=' + WIN + '&do=wait' : '/jobs?only=open').then(function (v) {
        if ($('#tab-locked').hidden || LOCKED !== id || me !== OPENING) return;
        var has = how === 'wait' ? v.locked && v.locked.name : ((v.open || {})[id] || [])[0];
        if (has) { if (how === 'wait' && has !== who) { locked(id, has, how); return; } line(how === 'wait' ? 'Waiting. The job opens here by itself as soon as it is free.' : has + ' is working in it now.', how === 'wait'); again(); return; }
        if (how === 'wait' && !document.hidden) { openJob(id); return; }
        free(); if (how === 'wait') again(); else LOCK_T = setTimeout(ask, 8000);
      }, function (e) { if (e.status === 404) { line('This job has been deleted.', false); return; } line('No connection. Trying again every few seconds.', true); again(); });
    };
    line(how === 'wait' ? 'Waiting. The job opens here by itself as soon as it is free.' : '', how === 'wait'); LOCK_T = setTimeout(ask, how === 'wait' ? 3000 : 1500);
  }
  $('#lk-open').addEventListener('click', function () { if (LOCKED) openJob(LOCKED); });
  $('#lk-back').addEventListener('click', function () { showTab('jobs'); });
  /* somebody waits for the job that is open here */
  var KNOCK = '', ACT = Date.now(), GIVING = false, AWAY = 600000;
  ['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(function (n) { document.addEventListener(n, function () { ACT = Date.now(); }, { capture: true, passive: true }); });
  function knocked(l) {
    var t = (l || []).join(' and '), n = $('#ws-knock'); n.hidden = !t; if (!t) { KNOCK = ''; return; }
    n.textContent = t.split(' ')[0] + (l.length > 1 ? ' and others are waiting' : ' is waiting'); n.title = t + (l.length > 1 ? ' want' : ' wants') + ' to open this job. It is free when you go back to Jobs or close this page.';
    if (KNOCK !== t) { KNOCK = t; toast(t + (l.length > 1 ? ' are' : ' is') + ' waiting to open this job. It is free when you go back to Jobs.'); }
    if (GIVING || BUSY || OFF_AT || Date.now() - ACT < AWAY || (WV && WV.active() && WV.idle() < AWAY)) return;
    // nobody has been here for a long time: everything is saved, then the one who waits gets it
    var id = CUR_JOB.id, t0 = Date.now(), here = function () { return CUR_JOB && CUR_JOB.id === id && ACT < t0 && !$('#tab-workspace').hidden; }; GIVING = true;
    var d = document.querySelector('#st-obs .ob-done'); if (d) d.click();
    (function w() { if (here() && (PH && (PH.busy() || PH.pending())) && Date.now() - t0 < 120000) return wait(500).then(w); return Promise.resolve(); })()
      .then(function () { return here() && !(PH && (PH.busy() || PH.pending())) ? allSaved(15000) : false; })
      .then(function (ok) { GIVING = false; if (ok && here()) { $('#st-modal-close').click(); locked(id, l[0], 'given'); } }, function () { GIVING = false; });
  }
  /* somebody else has the job, although it is open here: this window had no connection for a while, or the setting was just switched on */
  function thrown(who) {
    if (GIVING) return; GIVING = true; var id = CUR_JOB.id; stopPoll(); if (WV) { setView(false); }
    allSaved(15000).then(function (ok) { GIVING = false; if (CUR_JOB && CUR_JOB.id === id && !$('#tab-workspace').hidden) locked(id, who, 'lost', !ok); }, function () { GIVING = false; startPoll(); });
  }

  /* a job keeps the template version it started with: fetch that one when the template has been changed since */
  var OLD_TPL = {};
  function jobTpl(job) {
    var v = job && job.template_ver;
    if (!v || OLD_TPL[v]) return Promise.resolve(job);
    return api('GET', '/jobs/' + encodeURIComponent(job.id) + '/template').then(function (t) { OLD_TPL[v] = t; return job; }, function () { return job; });
  }

  /* the cursor (or selection) as character positions, so that it survives the page being drawn again */
  function caretIn(ed) {
    var q = window.getSelection(); if (!q || !q.rangeCount || !ed.contains(q.anchorNode)) return null;
    var g = q.getRangeAt(0), r = document.createRange(), L = leafs(ed), at = function (n, o) {
      r.selectNodeContents(ed); r.setEnd(n, o); var all = r.toString().length, el = n.nodeType === 1 ? n : n.parentElement, i = L.findIndex(function (x) { return x.contains(el); }), id = i < 0 ? null : L[i].dataset.pid ? '[data-pid="' + L[i].dataset.pid + '"]' : L[i].dataset.wp != null ? '[data-wp="' + L[i].dataset.wp + '"]' : null;
      if (i < 0 && n.nodeType === 1 && n.childNodes[o]) { var c = n.childNodes[o]; i = L.findIndex(function (x) { return x === c || c.contains(x); }); return { all: all, i: i, o: 0 }; }
      if (i < 0) return { all: all, i: -1, o: 0 }; r.selectNodeContents(L[i]); r.setEnd(n, o); return { all: all, i: i, o: r.toString().length, id: id, t: L[i].textContent };
    };
    var x = at(g.startContainer, g.startOffset), y = g.collapsed ? x : at(g.endContainer, g.endOffset); return { n: L.length, s: x, e: y, one: g.collapsed };
  }
  /* where the cursor belongs when somebody else's words have come into the same line */
  function moved1(a, o, b) {
    if (a === undefined || a === b) return o; a = a.replace(/\u00a0/g, ' '); b = b.replace(/\u00a0/g, ' '); var head = a.slice(0, o), tail = a.slice(o); if (b.indexOf(head) === 0) return o; if (b.slice(b.length - tail.length) === tail) return b.length - tail.length;
    for (var n = Math.min(24, o); n > 2; n -= 3) { var i = b.lastIndexOf(head.slice(-n)); if (i >= 0) return i + n; } return Math.min(o, b.length);
  }
  /* the lines of a section, cells of tables included */
  function leafs(ed) { return $$('p,h3,td,th,blockquote,.cv,.ttl', ed).filter(function (n) { return !n.querySelector('p,h3,td,th,blockquote'); }); }
  function putCaret(ed, c) {
    if (!ed || !c) return;
    var L = leafs(ed), r = document.createRange(), spot = function (p) {
      var box = (p.id && $(p.id, ed)) || (c.n === L.length && p.i >= 0 ? L[p.i] : ed), o = box === ed ? p.all : moved1(p.t, p.o, box.textContent), w = document.createTreeWalker(box, 4), n, at = 0, last = null;
      while ((n = w.nextNode())) { last = n; if (o <= at + n.nodeValue.length) return [n, o - at]; at += n.nodeValue.length; }
      return last ? [last, last.nodeValue.length] : [box, 0];
    };
    var a = spot(c.s), b = c.one ? a : spot(c.e); r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]);
    var top = $('.st-main').scrollTop; ed.focus({ preventScroll: true }); var q = window.getSelection(); q.removeAllRanges(); q.addRange(r); $('.st-main').scrollTop = top;
  }
  /* a placeholder: something still has to be put here */
  function isGap(t) { return /X[A-Za-z0-9]*[A-Z][A-Za-z0-9]*X\b/.test(String(t || '')) || /\bXX+\b|x{4,}|^\s*choose\s+one\b/i.test(String(t || '')); }
  /* headings with a choice in them, such as the title of the drawing appendix */
  function titles() {
    return $$('section.sec[data-wp] > .hd [data-c]', pageEl).map(function (e) { var s = e.closest('.sec'); return { id: s.dataset.id, wp: s.dataset.wp, el: e, list: e.getAttribute('data-c').split('|').filter(Boolean) }; });
  }
  function applyTitles() { var t = CUR_JOB.state.ttl || {}; titles().forEach(function (x) { if (t[x.id]) x.el.textContent = t[x.id]; }); }
  function setTitle(id, t) {
    var st = CUR_JOB.state; st.ttl = Object.assign({}, st.ttl && !Array.isArray(st.ttl) ? st.ttl : {}); st.ttl[id] = t; applyTitles(); drawRail(); showParts(); scheduleSave();
  }
  function renderWorkspace(preserveFocusedBlock) {
    if (!CUR_JOB) return;
    CUR_TPL = (CUR_JOB.template_ver && OLD_TPL[CUR_JOB.template_ver]) || TEMPLATES.find(function (t) { return t.slot_id === CUR_JOB.slot_id; }) || TEMPLATES[0] || null;
    // Sync top bar address from AI/document field if job.address is blank
    var docAddr = (CUR_JOB.fill && CUR_JOB.fill.f && CUR_JOB.fill.f.address && CUR_JOB.fill.f.address.v) ? String(CUR_JOB.fill.f.address.v).trim() : '';
    if ((!CUR_JOB.address || !CUR_JOB.address.trim()) && docAddr && docAddr !== 'XFullAddressX') {
      CUR_JOB.address = docAddr;
    }
    $('#ws-addr').value = CUR_JOB.address || '';
    $('#ws-copy-id').textContent = CUR_JOB.id;
    if (CUR_TPL) $('#ws-slot').value = CUR_TPL.slot_id;
    if (!OFF_AT) showStatus('Saved');
    renderJobDocs();

    var page = $('#page');
    var activeEd = preserveFocusedBlock && document.activeElement && document.activeElement.closest && document.activeElement.closest('.ed[data-k]');
    var activeKey = activeEd ? activeEd.dataset.k : null;
    var savedActiveHtml = activeEd ? activeEd.innerHTML : null, caretAt = activeEd ? caretIn(activeEd) : null;

    if (!CUR_TPL || !CUR_TPL.processed) {
      $('#rp').innerHTML = '<div class="st-card" style="text-align:center">No Processed Template uploaded yet. Ask an Admin to upload <code>engineering-report.tpl.json</code> in the <strong>Templates</strong> tab.</div>';
      return;
    }

    var proc = CUR_TPL.processed;
    var wmap = proc.wordmap || {};
    var firm = CUR_TPL.firm || (CUR_JOB.fill && CUR_JOB.fill.firm) || {};
    var fill = CUR_JOB.fill || {};
    var state = CUR_JOB.state || (CUR_JOB.state = { off: [], fig: {} });
    var blocks = CUR_JOB.blocks || {};

    // Reset cover from original template HTML so <x-f> placeholders re-hydrate cleanly on every render/AI update
    var coverEd = $('.cover .ed[data-k="cover"]', page);
    if (coverEd && COVER_TPL_HTML && activeKey !== 'cover') coverEd.innerHTML = COVER_TPL_HTML;

    $('#rv').innerHTML = proc.rev || '';
    $('#rp').innerHTML = proc.page || '';
    var todayStr = new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $$('.fld.today', page).forEach(function (f) { f.textContent = todayStr; });
    $$('#rv .fld', page).forEach(function (f) { if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(f.textContent.trim())) f.textContent = new Date().toLocaleDateString('en-AU', { day: '2-digit', month: '2-digit', year: 'numeric' }); });

    // the last appendix has only its title in the template: the pages of the reviewed documents go below it
    $$('.sec[data-id="s-app-c"]', page).forEach(function (x) { if ($('.ed', x)) return; var ac = document.createElement('div'); ac.className = 'ed'; ac.dataset.k = 'app-c'; ac.contentEditable = 'true'; ac.spellcheck = false; x.appendChild(ac); });
    Object.keys(blocks).forEach(function (k) {
      if (k === activeKey) return;
      var ed = $('.ed[data-k="' + k + '"]', page);
      if (ed && typeof blocks[k] === 'string') ed.innerHTML = blocks[k];
    });
    if (activeKey && savedActiveHtml !== null) {
      var edCur = $('.ed[data-k="' + activeKey + '"]', page);
      if (edCur) edCur.innerHTML = REMOTE && typeof blocks[activeKey] === 'string' ? blocks[activeKey] : savedActiveHtml;
    }

    // Hydrate <x-f> values (also fallback address from top-bar job.address if filled)
    $$('x-f', page).forEach(function (x) {
      var k = x.getAttribute('k'), ph = x.textContent;
      if (k && k.charAt(0) === '@') {
        var fv = firm[k.slice(1)];
        if (fv) { x.replaceWith(document.createTextNode(fv)); return; }
      }
      var f = fill.f && fill.f[k];
      var val = (f && f.v != null && String(f.v).trim() !== '') ? String(f.v) : '';
      if (k === 'address' && (!val || val === ph) && CUR_JOB.address && CUR_JOB.address.trim()) {
        val = CUR_JOB.address.trim();
        f = { v: val, c: 'g' };
      }
      var s = document.createElement('span');
      // wording that the template itself suggests is there to be checked, it is not missing
      var std = !val && !isGap(ph) && ph.trim() !== ''; s.className = 'v ' + (std ? 'o' : f ? (f.c || 'g') : 'r'); if (std) s.setAttribute('data-std', '1');
      s.dataset.f = k || '';
      if (x.getAttribute('data-c')) s.setAttribute('data-c', x.getAttribute('data-c'));
      s.textContent = val || ph;
      x.replaceWith(s);
    });
    var movedIn = {};
    // Also sync any already-hydrated .v[data-f] spans (e.g. inside saved cover block) if fill.f has a value
    $$('.v[data-f]', page).forEach(function (s) {
      var k = s.dataset.f;
      if (!k) return;
      var f = fill.f && fill.f[k], was = PREV_F ? PREV_F[k] : (state.wf && state.wf[k] !== undefined ? { v: state.wf[k] } : null);
      // a value the AI has just changed also changes inside sections that were already edited, unless the engineer put something else there
      var moved = f && was && !/^X[A-Za-z0-9]+X$/.test(String(f.v)) && String(f.v) !== String(was.v) && cleanText(s.textContent) === cleanText(String(was.v));
      if (moved) { var me = s.closest('.ed[data-k]'); if (me && blocks[me.dataset.k]) movedIn[me.dataset.k] = me; }
      if (s.classList.contains('r') && !(f && f.v) && !isGap(s.textContent) && s.textContent.trim()) { s.className = 'v o'; s.setAttribute('data-std', '1'); }
      if (f && f.v != null && String(f.v).trim() !== '' && (moved || s.classList.contains('r') || (s.dataset.std && String(f.v) !== s.textContent) || /^X[A-Za-z0-9]+X$/.test(s.textContent.trim()))) {
        s.textContent = String(f.v);
        s.className = 'v ' + (f.c || 'g'); s.removeAttribute('data-std');
      }
    });
    $$('.sec .ed', page).forEach(function (d) { if (bareLines(d)) movedIn[d.dataset.k] = d; }); // written before 9.12
    applyTitles();
    // a first page that was saved on another day: Word writes the day of today there, so the page does too
    $$('.cover .fld', page).forEach(function (f) { var t = f.textContent.trim(); if (f.classList.contains('today') || /^[A-Z][a-z]+day,? \d{1,2} [A-Z][a-z]+ \d{4}$/.test(t)) f.textContent = todayStr; else if (f.closest('table.rev') && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(t)) f.textContent = new Date().toLocaleDateString('en-AU', { day: '2-digit', month: '2-digit', year: 'numeric' }); });

    // remember what the AI's values were, so that only a value the AI changes later is ever replaced
    state.wf = {}; Object.keys(fill.f || {}).forEach(function (k) { if (fill.f[k] && fill.f[k].v != null) state.wf[k] = String(fill.f[k].v); });
    PREV_F = null;
    Object.keys(movedIn).forEach(function (k) { CUR_JOB.blocks[k] = movedIn[k].innerHTML; });
    if (Object.keys(movedIn).length) scheduleSave();

    // Sections + sub-blocks: Copy section, Leave out, Delete in Word, per-user Start collapsed
    var slotKey = CUR_TPL ? CUR_TPL.slot_id : CUR_JOB.slot_id;
    var userStart = Array.isArray(USER_PREFS[slotKey]) ? USER_PREFS[slotKey].slice() : (wmap.startOff || []).slice();
    var offList = Array.isArray(state.off) ? state.off : userStart.slice();
    var keepList = Array.isArray(state.keep) ? state.keep : [];
    state.off = offList; state.keep = keepList;

    function startRow(id) {
      var row = document.createElement('div'); row.className = 'dw-row'; row.setAttribute('data-gen', '1');
      var lbl = document.createElement('label'); lbl.className = 'dw';
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = userStart.indexOf(id) >= 0;
      cb.addEventListener('change', function () {
        var i = userStart.indexOf(id);
        if (cb.checked) { if (i < 0) userStart.push(id); } else if (i >= 0) userStart.splice(i, 1);
        USER_PREFS[slotKey] = userStart.slice();
        api('PUT', '/prefs', { slot_id: slotKey, start_off: userStart }).then(function () { toast('Saved to your personal template preference'); }, function () {});
      });
      lbl.append(cb, document.createTextNode('Start new jobs without this part (just me)'));
      row.append(lbl);
      return row;
    }
    $$('section.sec', page).forEach(function (sec) {
      var hd = $('.hd', sec); if (!hd) return;
      var csec = document.createElement('button'); csec.type = 'button'; csec.className = 'csec'; csec.setAttribute('data-gen', '1');
      csec.textContent = 'Copy section'; csec.title = 'Copy entire section with formatting for Word';
      csec.addEventListener('click', function (e) { e.stopPropagation(); copySectionRich(sec); });
      hd.append(csec, partBtns(sec.dataset.id)); hd.after(startRow(sec.dataset.id));
    });
    $$('.blk.opt', page).forEach(function (bk) {
      var id = bk.dataset.id, bar = document.createElement('div'); bar.className = 'bar'; bar.setAttribute('data-gen', '1');
      var bt = document.createElement('span'); bt.className = 'bt'; bt.textContent = bk.dataset.t || id;
      var bw = document.createElement('span'); bw.className = 'bw';
      bar.append(bt, bw, startRow(id), partBtns(id)); bk.prepend(bar);
    });

    // Discussion Step 1 Structure pill (opens clean slide-out drawer from the right; never exported to Word)
    var discSec = $('section.sec[data-id="s-disc"]', page);
    if (discSec && !$('.struct-pill', discSec)) {
      var pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'struct-pill';
      pill.setAttribute('data-gen', '1');
      pill.innerHTML = '<span>Structure</span> <b>‹</b>';
      pill.title = 'Open Step 1 Discussion Structure (working notes — not exported to Word)';
      pill.addEventListener('click', function () { openStructDrawer(); });
      discSec.appendChild(pill);
    }

    // Either/or options
    var opts = state.opt || (fill && fill.opt) || {};
    $$('[data-opt]', page).forEach(function (el) {
      var k = el.getAttribute('data-opt'), v = el.getAttribute('data-v');
      el.classList.toggle('cut', !!(opts[k] && opts[k] !== v));
    });

    // Figures & AI Stamps
    initFigures(page);
    if (PH) PH.render();
    var stamps = state.stamp || {};
    $$('section.sec, .cover', page).forEach(function (card) {
      var keys = $$('.ed[data-k]', card).map(function (e) { return e.dataset.k; });
      var latest = null;
      keys.forEach(function (k) { if (stamps[k] && (!latest || (stamps[k].t || 0) > (latest.t || 0))) latest = stamps[k]; });
      if (latest && latest.tag) {
        var sp = document.createElement('span'); sp.className = 'stamp'; sp.setAttribute('data-gen', '1');
        sp.textContent = '[' + latest.tag + ']'; card.appendChild(sp);
      }
    });

    matchParts();
    drawRail();
    showParts();
    if (activeKey && caretAt) putCaret($('.ed[data-k="' + activeKey + '"]', page), caretAt);
    updateCounts();
    if (WV) WV.rendered(REMOTE);
    REMOTE = false;
  }

  // ---- Parts of the report: hide here, or delete from Word ----
  var IC = {
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    shut: '<path d="M10.6 5.1C11 5 11.5 5 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7c2 0 3.8-.6 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>',
    bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    back: '<path d="M4 10h10a6 6 0 0 1 0 12h-3M4 10l5-5M4 10l5 5"/>'
  };
  function icon(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + IC[n] + '</svg>'; }
  function partMode(id) { var st = (CUR_JOB && CUR_JOB.state) || {}; return (st.off || []).indexOf(id) < 0 ? 'on' : (st.keep || []).indexOf(id) >= 0 ? 'hide' : 'del'; }
  /* 'on' shown, 'hide' hidden in Simplified View only, 'del' taken out of the Word report as well */
  /* the appendix with the reviewed documents belongs to Document Review: without the one the other is an empty heading */
  function withPart(id) {
    var by = function (re) { return $$('section.sec', pageEl).filter(function (s) { var h = $('.hd', s); return h && re.test((h.textContent || '').replace(/Copy section.*$/, '').replace(/\s+/g, ' ').trim()); })[0]; };
    var a = by(/^(\d+\.?\s*)?Document Review$/i), c = by(/^APPENDIX\s*[A-Z]\s*REVIEWED DOC/i);
    return a && c && a !== c ? { rev: a.dataset.id, app: c.dataset.id, mate: id === a.dataset.id ? c.dataset.id : '' } : null;
  }
  function setPart(id, mode) {
    if (!CUR_JOB || partMode(id) === mode) return '';
    pushUndo(true);
    var w = withPart(id), st = CUR_JOB.state, also = '';
    if (w && id === w.app) { if (mode === 'on' && partMode(w.rev) === 'del') st.revapp = 1; else delete st.revapp; }
    if (w && w.mate && mode !== 'hide' && partMode(w.mate) !== mode && partMode(w.mate) !== 'hide') { also = w.mate; delete st.revapp; }
    putPart(id, mode); if (also) putPart(also, mode);
    showParts(); updateCounts(); scheduleSave(); return also;
  }
  /* jobs where only the section was taken out (older ones, or by the assistant) */
  function matchParts() {
    var w = withPart(''); if (!w || !CUR_JOB || CUR_JOB.state.revapp || partMode(w.rev) !== 'del' || partMode(w.app) !== 'on') return;
    putPart(w.app, 'del'); scheduleSave();
  }
  function putPart(id, mode) {
    var st = CUR_JOB.state, set = function (k, on) { var l = Array.isArray(st[k]) ? st[k] : (st[k] = []), i = l.indexOf(id); if (on && i < 0) l.push(id); else if (!on && i >= 0) l.splice(i, 1); };
    set('off', mode !== 'on'); set('keep', mode === 'hide');
  }
  function partBtns(id) {
    var w = document.createElement('span'); w.className = 'pt'; w.setAttribute('data-gen', '1'); w.contentEditable = 'false';
    w.innerHTML = '<button type="button" class="pt-eye"></button><button type="button" class="pt-bin"></button>'; w.dataset.part = id;
    $('.pt-eye', w).addEventListener('click', function (e) { e.stopPropagation(); setPart(id, partMode(id) === 'hide' ? 'on' : 'hide'); });
    $('.pt-bin', w).addEventListener('click', function (e) { e.stopPropagation(); var d = partMode(id) === 'del'; var also = setPart(id, d ? 'on' : 'del'); toast(d ? 'Back in the report' + (also ? ', with its appendix' : '') : also ? 'Taken out of the Word report, with the appendix of reviewed documents. The same button puts both back.' : 'Taken out of the Word report. The same button puts it back.'); });
    return w;
  }
  function showParts() {
    $$('section.sec, .blk.opt', pageEl).forEach(function (n) { var m = partMode(n.dataset.id); n.classList.toggle('off', m === 'del'); n.classList.toggle('hid', m === 'hide'); });
    $$('.blk.opt > .bar .bw', pageEl).forEach(function (b) { b.textContent = b.closest('.blk').classList.contains('hid') ? 'hidden here, still in Word' : 'not in the report'; });
    $$('.pt[data-part]', $('#ws-page-wrap')).forEach(function (w) {
      var m = partMode(w.dataset.part), e = $('.pt-eye', w), b = $('.pt-bin', w), row = w.closest('.rail-row');
      e.innerHTML = icon(m === 'hide' ? 'shut' : 'eye'); b.innerHTML = icon(m === 'del' ? 'back' : 'bin');
      e.hidden = m === 'del';
      e.title = m === 'hide' ? 'Show in Simplified View' : 'Hide in Simplified View (stays in Word)';
      b.title = m === 'del' ? 'Put back in the Word report' : 'Delete from the Word report';
      [e, b].forEach(function (x) { x.setAttribute('aria-label', x.title); });
      w.classList.toggle('set', m !== 'on');
      if (row) { row.classList.toggle('off-item', m === 'del'); row.classList.toggle('hid-item', m === 'hide'); }
    });
  }
  function drawRail() {
    var outl = $('#ws-outline'); outl.innerHTML = '<div class="rail-hd">On this report</div>';
    $$('section.sec', pageEl).forEach(function (sec) {
      var hd = $('.hd', sec); if (!hd) return;
      var label = (hd.childNodes[0] ? hd.childNodes[0].textContent.replace(/\s+/g, ' ').trim() : sec.dataset.id).replace(/^APPENDIX\s+([A-Z])\s*([A-Z].*)$/i, function (_, a, b) { return 'Appendix ' + a + ' — ' + b.charAt(0) + b.slice(1).toLowerCase(); });
      var row = document.createElement('div'); row.className = 'rail-row';
      var b = document.createElement('button'); b.type = 'button'; b.className = 'rail-go'; b.textContent = label; b.title = label;
      b.addEventListener('click', function () { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      row.append(b, partBtns(sec.dataset.id)); outl.appendChild(row);
    });
    var st = document.createElement('button'); st.type = 'button'; st.className = 'rail-struct'; st.textContent = 'Discussion structure'; st.title = 'Step 1 working notes. Never in Word.';
    st.addEventListener('click', openStructDrawer); outl.appendChild(st);
  }

  var REMOTE = false, PREV_F = null;
  function updateCounts() {
    var page = $('#page');
    var g = 0, o = 0, r = 0;
    $$('.v', page).forEach(function (v) {
      if (v.closest('.sec.off, .blk.off, .pane-hidden')) return;
      if (v.classList.contains('g')) g++;
      else if (v.classList.contains('o')) o++;
      else if (v.classList.contains('r')) r++;
    });
    r += gaps().length;
    var cg = $('#cnt-g span'), co = $('#cnt-o span'), cr = $('#cnt-r span');
    if (cg) cg.textContent = String(g);
    if (co) co.textContent = String(o);
    if (cr) cr.textContent = String(r);
  }
  /* left-over placeholders in the text itself: XX, XXX, xxxxxxxx. One for each, by the line it is in */
  function gaps() {
    var o = []; $$('.sec .ed p, .sec .ed h3', pageEl).forEach(function (p) {
      if (p.closest('.sec.off,.blk.off,.cut,table.rev') || !/X|xxxx/.test(p.textContent)) return;
      var t = ''; (function walk(n) { Array.from(n.childNodes).forEach(function (c) { if (c.nodeType === 3) t += c.nodeValue; else if (c.nodeType === 1 && !c.classList.contains('v') && !c.classList.contains('cut') && !window.StrataWord.skipEl(c)) walk(c); else t += ' '; }); })(p);
      (t.match(/\bX[A-Za-z0-9]*[A-Z][A-Za-z0-9]*X\b|\bXX+\b|\bx{4,}\b/g) || []).forEach(function () { o.push(p); });
    }); return o;
  }
  var jumpIdx = { g: 0, o: 0, r: 0 };
  ['g', 'o', 'r'].forEach(function (col) {
    var btn = $('#cnt-' + col);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var list = $$('#page .v.' + col).filter(function (v) { return !v.closest('.sec.off, .blk.off, .pane-hidden'); });
      if (col === 'r') list = list.concat(gaps()).sort(function (a, b) { return a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1; });
      if (!list.length) { toast('None in this report'); return; }
      var el = list[jumpIdx[col] % list.length];
      jumpIdx[col]++;
      if (WV && WV.active()) { WV.jump(el); return; }
      var shut = el.closest('.sec.hid, .blk.hid'); while (shut) { setPart(shut.dataset.id, 'on'); shut = el.closest('.sec.hid, .blk.hid'); }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var cls = 'v-flash-' + col;
      el.classList.remove('v-flash-g', 'v-flash-o', 'v-flash-r');
      void el.offsetWidth;
      el.classList.add(cls);
      setTimeout(function () { el.classList.remove(cls); }, 1500);
    });
  });

  // ---- Floating Paragraph Copy + Add/Remove (+/-) Bar (#pbar) ----
  var pageEl = $('#page'), pbar = $('#pbar'), padd = $('#padd'), pdel = $('#pdel'), pcopy = $('#pcopy'), ppic = $('#ppic');
  var pcur = null, pHide = 0;

  function itemKind(p) {
    if (!p || p.closest('table.phtb')) return null;
    var tr = p.closest('tr');
    if (tr && tr.closest('table.tb') && !tr.querySelector('th')) return { k: 'tr', el: tr };
    var ed = p.closest('.ed[data-k]'); if (!ed) return null;
    var dk = ed.dataset.k;
    if (dk === 'review') {
      if (p.matches('p.n3')) return { k: 'rev-doc', el: p };
      if (p.matches('p.n2')) return { k: 'sub', el: p };
    }
    if (dk === 'obs') {
      if (p.matches('p.n')) return { k: 'obs-hd', el: p };
      if (p.matches('p.n2')) return { k: 'sub', el: p };
    }
    return null;
  }
  function placePcopy(p) {
    var ik = itemKind(p);
    if (!p || (!cleanText(p.innerText || '') && !ik)) { pbar.hidden = true; pcur = null; return; }
    var target = (ik && ik.k === 'tr') ? ik.el : p;
    var rect = target.getBoundingClientRect(), pr = pageEl.getBoundingClientRect();
    var r = document.createRange(); r.selectNodeContents(p);
    var rs = r.getClientRects(), last = rs.length ? rs[rs.length - 1] : rect;
    padd.hidden = !ik; pdel.hidden = !ik; pcopy.hidden = false; ppic.hidden = !!p.closest('table,.cap,.cover') || !p.closest('.sec');
    var barW = (ik ? 96 : 34) + (ppic.hidden ? 0 : 31);
    var canOutside = (pr.right + 12 + barW) < (window.innerWidth - 10);
    pbar.style.top = (last.top - pr.top + last.height / 2 - 14) + 'px';
    pbar.style.left = (canOutside ? (pr.width + 10) : (pr.width - barW - 8)) + 'px';
    pbar.hidden = false; pcopy._p = p; pcopy._ik = ik;
  }
  pageEl.addEventListener('mousemove', function (e) {
    if (WV && WV.active()) return;
    if (pbar && (e.target === pbar || pbar.contains(e.target))) { clearTimeout(pHide); return; }
    var p = e.target.closest && e.target.closest('.ed p, .ed blockquote, .ed h3, .ed li, .ed table.tb tr');
    if (p && p.tagName === 'TR') p = p.querySelector('p') || p;
    if (p && (p !== pcur || pbar.hidden)) { clearTimeout(pHide); pcur = p; placePcopy(p); }
    else if (p) clearTimeout(pHide);
    else if (pcur) { clearTimeout(pHide); pHide = setTimeout(function () { pbar.hidden = true; pcur = null; }, 650); }
  });
  pbar.addEventListener('mouseenter', function () { clearTimeout(pHide); });
  pbar.addEventListener('mouseleave', function () { if (WV && WV.active()) return; pHide = setTimeout(function () { pbar.hidden = true; pcur = null; }, 350); });
  pageEl.addEventListener('mouseleave', function () { if (WV && WV.active()) return; pHide = setTimeout(function () { pbar.hidden = true; pcur = null; }, 450); });
  pbar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  pcopy.addEventListener('click', function () { if (pcopy._p) copyStr(cleanText(pcopy._p.innerText || ''), 'Paragraph copied'); });
  ppic.addEventListener('click', function () { if (PH && pcopy._p) PH.addAfter(pcopy._p); });
  padd.addEventListener('click', function () {
    var ik = pcopy._ik; if (!ik) return;
    var made = null;
    pushUndo(true);
    var ed = ik.el.closest('.ed[data-k]');
    if (ik.k === 'tr') {
      var tr0 = ik.el, ntr = ik.el.cloneNode(true);
      ntr.querySelectorAll('td').forEach(function (td) { td.innerHTML = '<p class="u"><br></p>'; });
      ntr.querySelectorAll('p').forEach(function (p) { p.innerHTML = '&nbsp;'; }); ntr.removeAttribute('data-sent');
      if (tr0.closest('table.rev')) {
        // the next issue: today, the next letter, the same author. From now on this letter is the one of the report
        var was0 = $$('td', tr0).map(function (td) { return cleanText(td.innerText || td.textContent); }), let0 = /^[A-Y]$/.test(was0[1]) ? String.fromCharCode(was0[1].charCodeAt(0) + 1) : '', cells = $$('td', ntr), rv0 = $('.v[data-f="rev"]', tr0), rc0 = $('.v[data-f="rev_comment"]', tr0);
        [rv0, rc0].forEach(function (v) { if (v) v.replaceWith(document.createTextNode(v.textContent)); });
        var d0 = $('.fld', tr0); if (d0) d0.replaceWith(document.createTextNode(d0.textContent)); var t1 = new Date();
        [('0' + t1.getDate()).slice(-2) + '/' + ('0' + (t1.getMonth() + 1)).slice(-2) + '/' + t1.getFullYear(), null, null, 'Revision'].forEach(function (t, n) { if (t && cells[n]) $('p', cells[n]).textContent = t; });
        if (cells[1]) $('p', cells[1]).innerHTML = '<span class="v g" data-f="rev">' + esc(let0 || 'B') + '</span>'; if (cells[2]) $('p', cells[2]).innerHTML = $$('td', tr0)[2].innerHTML.replace(/<\/?p[^>]*>/g, '');
        CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {}; CUR_JOB.fill.f.rev = NEW_F.rev = { v: let0 || 'B', c: 'g' };
      }
      ik.el.parentNode.insertBefore(ntr, ik.el.nextSibling); toast('Row added'); made = ntr.querySelector('p');
    } else if (ik.k === 'rev-doc') {
      var after = ik.el; while (after.nextElementSibling && after.nextElementSibling.matches('p.n2')) after = after.nextElementSibling;
      var h = document.createElement('p'); h.className = 'n3'; h.textContent = 'XXReportNameXX by XXCompanyNameXX, dated XXReportDateXX:';
      var pt = document.createElement('p'); pt.className = 'n2'; pt.textContent = 'XX.';
      after.parentNode.insertBefore(h, after.nextSibling); after.parentNode.insertBefore(pt, h.nextSibling); toast('Document item added'); made = h;
    } else if (ik.k === 'obs-hd') {
      var after2 = ik.el; while (after2.nextElementSibling && after2.nextElementSibling.matches('p.n2')) after2 = after2.nextElementSibling;
      var h2 = document.createElement('p'); h2.className = 'n'; h2.textContent = 'New Area';
      var pt2 = document.createElement('p'); pt2.className = 'n2'; pt2.textContent = 'XXX.';
      after2.parentNode.insertBefore(h2, after2.nextSibling); after2.parentNode.insertBefore(pt2, h2.nextSibling); toast('Observation sub-heading added'); made = h2;
    } else if (ik.k === 'sub') {
      var pt3 = document.createElement('p'); pt3.className = 'n2'; pt3.textContent = 'XX.';
      ik.el.parentNode.insertBefore(pt3, ik.el.nextSibling); toast('Point added'); made = pt3;
    }
    if (ed && CUR_JOB) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave(); }
    if (WV && WV.active()) WV.afterBar(made);
    else if (made && ed) { var mr = document.createRange(), mq = window.getSelection(); ed.focus({ preventScroll: true }); mr.selectNodeContents(made); mq.removeAllRanges(); mq.addRange(mr); }
  });
  pdel.addEventListener('click', function () {
    var ik = pcopy._ik; if (!ik) return;
    pushUndo(true);
    var ed = ik.el.closest('.ed[data-k]');
    if (ik.k === 'tr') {
      var rows = Array.from(ik.el.parentNode.children).filter(function (r) { return !r.querySelector('th'); });
      if (rows.length <= 1) { toast('Keep at least one row'); return; }
      if (WV && WV.running()) WV.noteRow(ik.el);
      var last = ik.el.closest('table.rev') && $('.v[data-f="rev"]', ik.el); ik.el.remove(); toast('Row removed');
      if (last && ed) { // the newest issue was taken out: the one before it is the issue of this report again, on the cover too
        var up1 = $$('table.rev tr', ed).filter(function (t) { return t.cells.length > 2 && !$('th', t); }).pop(), c1 = up1 && up1.cells[1], l1 = c1 && cleanText(c1.textContent);
        if (/^[A-Z]$/.test(l1 || '')) { ($('p', c1) || c1).innerHTML = '<span class="v g" data-f="rev">' + l1 + '</span>'; syncVal($('.v', c1)); }
      }
    } else if (ik.k === 'rev-doc' || ik.k === 'obs-hd') {
      var sel = ik.k === 'rev-doc' ? 'p.n3' : 'p.n';
      if (ik.el.parentNode.querySelectorAll(sel).length <= 1) { toast('Keep at least one item'); return; }
      var cur = ik.el.nextElementSibling;
      while (cur && cur.matches('p.n2')) { var nx = cur.nextElementSibling; cur.remove(); cur = nx; }
      ik.el.remove(); toast('Item removed');
    } else if (ik.k === 'sub') { ik.el.remove(); toast('Point removed'); }
    pbar.hidden = true;
    if (ed && CUR_JOB) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave(); }
    if (WV && WV.active()) WV.afterBar(null);
  });

  // ---- Floating Text-Formatting Toolbar on Selection ----
  var fmtBar = $('#st-fmtbar');
  /* values with choices have a dashed line under them, which the browser takes for an underline: switch it off meanwhile */
  function styleSel(cmd) { pageEl.classList.add('plain'); document.execCommand(cmd, false, null); pageEl.classList.remove('plain'); }
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'u' || !document.activeElement || !document.activeElement.closest('#page .ed')) return;
    e.preventDefault(); pushUndo(true); styleSel('underline');
  });
  function textNodes(el) { var o = [], w = document.createTreeWalker(el, 4), n; while ((n = w.nextNode())) o.push(n); return o; }
  function updateFmtBar() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { fmtBar.hidden = true; return; }
    var rng = sel.getRangeAt(0);
    var anc = rng.commonAncestorContainer;
    var el = anc.nodeType === 1 ? anc : anc.parentElement;
    if (!el || !el.closest('#page .ed[contenteditable="true"]')) { fmtBar.hidden = true; return; }
    var rect = rng.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { fmtBar.hidden = true; return; }
    if (el.closest('.ed[data-k="cover"]')) { fmtBar.hidden = true; return; }
    fmtBar.hidden = false; lightBar(rng, el);
    // always in the same place, just below the bar at the top, so that it never lies over the lines being worked on. When the
    // selection itself is up there, it goes to the bottom of the window
    var bw = fmtBar.offsetWidth || 280, bh = fmtBar.offsetHeight || 34, pr = pageEl.getBoundingClientRect(), y = $('.ws-bar').getBoundingClientRect().bottom + 8;
    fmtBar.style.left = Math.min(window.innerWidth - bw - 10, Math.max(10, pr.left + pr.width / 2 - bw / 2)) + 'px';
    fmtBar.style.top = (rect.top < y + bh + 26 && rect.bottom > y - 26 ? window.innerHeight - bh - 14 : y) + 'px';
  }
  /* the buttons that are on for what is selected */
  function lightBar(rng, el) {
    var ed = el.closest('.ed'), ps = $$('p', ed).filter(function (q) { return rng.intersectsNode(q); }), cls = { num: 'n', point: 'n2', bullet: 'bl', abc: 'al', quote: 'q', sub: 'sb' }, ns = textNodes(ed).filter(function (n) { return n.nodeValue.trim() && rng.intersectsNode(n) && !(n === rng.endContainer && rng.endOffset === 0) && !(n === rng.startContainer && rng.startOffset >= n.nodeValue.length); });
    var all = function (sel) { return ns.length > 0 && ns.every(function (n) { return n.parentElement.closest(sel); }); };
    $$('button[data-cmd]', fmtBar).forEach(function (b) {
      var c = b.dataset.cmd, on = cls[c] ? ps.length > 0 && ps.every(function (p) { return p.classList.contains(cls[c]); }) : c === 'bold' ? all('b,strong,h3') : c === 'italic' ? all('i,em,.ed.cap,p.cap') : c === 'underline' ? all('u') : c === 'hilite' ? all('mark,[style*="background"]') : c === 'red' ? all('font[color="#ff0000"]') : false;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
  }
  document.addEventListener('selectionchange', function () {
    if (!$('#tab-workspace').hidden) updateFmtBar();
  });
  fmtBar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  $$('button[data-cmd]', fmtBar).forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cmd = btn.dataset.cmd;
      var sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      var el = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
      var ed = el && el.closest('.ed[data-k]');
      if (!ed) return;
      pushUndo(true);
      if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline') {
        styleSel(cmd);
      } else if (cmd === 'sz-up' || cmd === 'sz-down') {
        var cur = parseInt(document.queryCommandValue('fontSize') || '3', 10) || 3;
        var next = Math.max(1, Math.min(7, cur + (cmd === 'sz-up' ? 1 : -1)));
        document.execCommand('fontSize', false, String(next));
      } else if (cmd === 'hilite') {
        document.execCommand('hiliteColor', false, 'rgba(250, 204, 21, 0.35)');
      } else if (cmd === 'red') {
        document.execCommand('styleWithCSS', false, false); var isRed = /^(rgb\(255, 0, 0\)|#ff0000)$/i.test(document.queryCommandValue('foreColor'));
        if (isRed) { var rr = sel.getRangeAt(0), keep = caretIn(ed); $$('font[color="#ff0000"]', ed).filter(function (n) { return rr.intersectsNode(n); }).forEach(function (n) { while (n.firstChild) n.before(n.firstChild); n.remove(); }); putCaret(ed, keep); } else document.execCommand('foreColor', false, '#ff0000');
      } else if (cmd === 'clear') {
        document.execCommand('removeFormat', false, null);
      } else if (cmd === 'bullet' || cmd === 'num' || cmd === 'point' || cmd === 'sub' || cmd === 'abc' || cmd === 'quote') {
        var rg = sel.getRangeAt(0), ps = $$('p', ed).filter(function (q) { return rg.intersectsNode(q) && !q.closest('table'); });
        var to = { bullet: 'bl', num: 'n', point: 'n2', sub: 'sb', abc: 'al', quote: 'q' }[cmd];
        var bold = function (q) { return q.textContent.trim() && !textNodes(q).some(function (n) { return n.nodeValue.trim() && !n.parentElement.closest('b,strong'); }); };
        var off = ps.length && ps.every(function (q) { return q.classList.contains(to) && (cmd !== 'sub' || bold(q)); });
        ps.forEach(function (q) {
          var wasSub = cmd !== 'sub' && q.classList.contains('sb') && bold(q);
          q.classList.remove('n', 'n2', 'n3', 'bl', 'al', 'q', 'sb', 'li', 'mk', 'u'); q.removeAttribute('data-mk'); q.classList.add(off ? (cmd === 'sub' && hasKind(ed, 'n') ? 'n' : 'u') : to);
          if (wasSub) { var r5 = document.createRange(); r5.selectNodeContents(q); sel.removeAllRanges(); sel.addRange(r5); document.execCommand('bold', false, null); } // the bold came with the subheading
          if (cmd === 'sub') { var r2 = document.createRange(); r2.selectNodeContents(q); sel.removeAllRanges(); sel.addRange(r2); if (bold(q) === off) document.execCommand('bold', false, null); }
          if (cmd === 'quote') { var r3 = document.createRange(), ital = textNodes(q).every(function (n) { return !n.nodeValue.trim() || n.parentElement.closest('i,em'); }); r3.selectNodeContents(q); sel.removeAllRanges(); sel.addRange(r3); if (ital === off) document.execCommand('italic', false, null); }
        });
        if (ps.length > 1) { var r4 = document.createRange(); r4.setStart(ps[0], 0); r4.setEnd(ps[ps.length - 1], ps[ps.length - 1].childNodes.length); sel.removeAllRanges(); sel.addRange(r4); }
      }
      if (CUR_JOB) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave(); }
      updateFmtBar();
    });
  });

  /* A triple click also takes in the start of the next line, and deleting then pulls that line up. Keep the selection to the line itself. */
  function trimSel() {
    var q = window.getSelection(); if (!q || !q.rangeCount || q.isCollapsed) return;
    var r = q.getRangeAt(0), up = function (n) { return n.nodeType === 1 ? n : n.parentElement; }, block = 'p,h3,blockquote,td,th,.cv,.ttl,.cl';
    var a = up(r.startContainer).closest(block), b = up(r.endContainer).closest(block) || (r.endContainer.nodeType === 1 && r.endContainer.childNodes[r.endOffset] && r.endContainer.childNodes[r.endOffset].nodeType === 1 ? r.endContainer.childNodes[r.endOffset] : null); if (!a || !b || a === b || !a.closest('#page .ed')) return;
    if (b.contains(r.endContainer)) { var x = document.createRange(); x.selectNodeContents(b); x.setEnd(r.endContainer, r.endOffset); if (cleanText(x.toString())) return; }
    var all = $$(block, pageEl).filter(function (n) { return !n.querySelector(block); }), i = all.indexOf(b.querySelector(block) || b), z = i > 0 ? all[i - 1] : a; if (z !== a && !(a.compareDocumentPosition(z) & 4)) z = a;
    var g = r.cloneRange(); g.setEnd(z, z.childNodes.length); q.removeAllRanges(); q.addRange(g);
  }
  pageEl.addEventListener('mouseup', function (e) { if (e.detail >= 3) { trimSel(); setTimeout(trimSel, 0); } }); // at once: letters typed straight away can come before the timer
  /* What is pasted comes in as lines, each with its kind and its bold, italic and underlined words. Numbers, dots and letters
     that Word wrote in front are taken off and become the page's own. Inside a value, a heading or a table cell it stays words.
     A line: { k: '' as the line it lands in, or n, n2, bl, al, q, sub; s: [[words, 'biu'], …] } */
  var MARKS = [[/^\s*[•·▪◦‣●○■□–\uf0b7\uf0a7]\s*[\t ]+/, 'bl'], [/^\s*[o§-]\t+/, 'bl'], [/^\s*\(\d{1,3}\)[\t ]+/, 'n2'], [/^\s*\d{1,3}(?:\.\d{1,3})+\.[\t ]+/, 'n'], [/^\s*\d{1,3}(?:\.\d{1,3})+\t+/, 'n'], [/^\s*\d{1,3}[.)]\t+/, 'n'], [/^\s*\(?[a-z][.)]\t+/, 'al'], [/^\s*\(?[ivx]{1,5}[.)]\t+/i, 'al']];
  function unmark(l) {
    var t = l.s.map(function (x) { return x[0]; }).join(''), i;
    for (i = 0; i < MARKS.length; i++) { var m = MARKS[i][0].exec(t); if (!m) continue; var n = m[0].length; while (n > 0 && l.s.length) { if (l.s[0][0].length <= n) { n -= l.s[0][0].length; l.s.shift(); } else { l.s[0][0] = l.s[0][0].slice(n); n = 0; } } l.k = l.k || MARKS[i][1]; if (/^\s*\d/.test(m[0]) && MARKS[i][1] === 'n') return unmark(l); break; }
    return l;
  }
  function tidyLine(l, ends) {
    l.s.forEach(function (x) { x[0] = x[0].replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\t\r\n ]+/g, ' ').replace(/[\u200b\u00ad]/g, ''); });
    for (var i = 1; i < l.s.length; i++) if (/ $/.test(l.s[i - 1][0])) l.s[i][0] = l.s[i][0].replace(/^ /, '');
    if (ends && l.s.length) { l.s[0][0] = l.s[0][0].replace(/^ +/, ''); l.s[l.s.length - 1][0] = l.s[l.s.length - 1][0].replace(/ +$/, ''); }
    l.s = l.s.filter(function (x) { return x[0]; }); return l;
  }
  function plainLines(t) { var L = t.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split(/\n+/); return L.map(function (x) { return L.length > 1 || /\t/.test(x) ? unmark({ k: '', s: [[x, '']] }) : { k: '', s: [[x, '']] }; }); }
  function richLines(html) {
    var d = new DOMParser().parseFromString(html, 'text/html'), out = [], cur = null, BL = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|TR|PRE|SECTION|ARTICLE|DD|DT)$/;
    function css(e, n) { var m = new RegExp('(?:^|;)\\s*' + n + '\\s*:\\s*([^;]+)', 'i').exec(e.getAttribute('style') || ''); return m ? m[1].trim() : ''; }
    function open(k, c) { cur = { k: k || '', s: [], in: (c && c.left) || 0 }; out.push(cur); }
    function add(t, f) { if (!cur) { if (!t.trim()) return; open(''); } var l = cur.s[cur.s.length - 1]; if (l && l[1] === f) l[0] += t; else cur.s.push([t, f]); }
    (function walk(n, f, list) {
      Array.from(n.childNodes).forEach(function (c) {
        if (c.nodeType === 3) { add(c.nodeValue.replace(/[\r\n]+/g, ' '), f); return; }
        if (c.nodeType !== 1 || /^(STYLE|SCRIPT|HEAD|META|LINK|TITLE|IMG|BUTTON|DEL|S|STRIKE)$/.test(c.tagName)) return;
        // from Word: words that were deleted with Track Changes, comments, footnotes, and anything hidden
        var sty = c.getAttribute('style') || '', cls = c.getAttribute('class') || ''; if (/mso-element\s*:\s*(comment|footnote|endnote|header|footer)/i.test(sty) || /mso-(comment|footnote|endnote)-(reference|id|continue|continuation)|(^|;)\s*(display\s*:\s*none|mso-hide\s*:\s*all)/i.test(sty) || /msoDel\b|MsoComment|Mso(Foot|End)note/i.test(cls) || (c.tagName === 'A' && /^#?_(ftn|edn|msocom)/i.test(c.getAttribute('name') || (c.getAttribute('href') || '').replace(/^[^#]*/, '')))) return;
        if (/^(SUP|SUB)$/.test(c.tagName) || /vertical-align\s*:\s*(super|sub)\b/.test(sty)) { var up1 = c.tagName === 'SUP' || /vertical-align\s*:\s*super/.test(sty), sm = c.textContent.trim(), L1 = '0123456789+-=()n', S1 = up1 ? '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ' : '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙ'; if (sm && sm.length < 6 && Array.from(sm).every(function (x) { return L1.indexOf(x) >= 0; })) { add(Array.from(sm).map(function (x) { return S1[L1.indexOf(x)]; }).join(''), f); return; } }
        if (c.tagName === 'BR') { if (cur) { var k0 = cur.k; open(k0); } return; }
        var g = f, w = css(c, 'font-weight'), it = css(c, 'font-style'), u = css(c, 'text-decoration(?:-line)?');
        if (/^(B|STRONG)$/.test(c.tagName) && w !== 'normal' && w !== '400' || w === 'bold' || +w >= 600) { if (g.indexOf('b') < 0) g += 'b'; } else if (w === 'normal' || w === '400') g = g.replace('b', '');
        if (/^(I|EM)$/.test(c.tagName) || /italic|oblique/.test(it)) { if (g.indexOf('i') < 0) g += 'i'; } else if (it === 'normal') g = g.replace('i', '');
        if (c.tagName === 'U' || /underline/.test(u)) { if (g.indexOf('u') < 0) g += 'u'; }
        // the number or dot Word writes in front of a list line
        if (/mso-list\s*:\s*ignore/i.test(c.getAttribute('style') || '')) { var t = c.textContent.replace(/\u00a0/g, ' ').trim(); if (!cur) open(''); if (t) cur.k = /^\(\d+\)$/.test(t) ? 'n2' : /^\d/.test(t) ? 'n' : /^\(?[a-z]{1,4}[.)]$/i.test(t) && t !== 'o' ? 'al' : 'bl'; return; }
        if (/^(TD|TH)$/.test(c.tagName)) { if (cur && cur.s.length) add(' ', f); walk(c, g, list); return; }
        if (/^(UL|OL)$/.test(c.tagName)) { cur = null; walk(c, g, c.tagName === 'UL' ? 'bl' : /^[a-z]$/.test(c.getAttribute('type') || '') || /alpha/.test(css(c, 'list-style-type')) ? 'al' : 'n'); cur = null; return; }
        if (BL.test(c.tagName)) {
          var had = c.querySelector('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,tr,table,ul,ol'), k = c.tagName === 'LI' ? list || 'bl' : c.tagName === 'BLOCKQUOTE' ? 'q' : /^H[1-6]$/.test(c.tagName) ? 'sub' : '';
          if (c.tagName === 'LI' && c.parentElement && c.parentElement.closest('ol ol,ul ol') && k === 'n') k = 'al';
          var left = parseFloat(css(c, 'margin-left')) || 0;
          if (had && c.tagName !== 'LI') { var q0 = k; cur = null; var a0 = out.length; walk(c, g, list); if (q0) out.slice(a0).forEach(function (l) { l.k = l.k || q0; }); cur = null; return; }
          open(k, { left: left }); var a1 = out.length; walk(c, g, list); if (k === 'bl' || k === 'n' || k === 'al') out.slice(a1).forEach(function (l) { l.k = l.k === '' && l.s.length ? k : l.k; }); cur = null; return;
        }
        walk(c, g, list);
      });
    })(d.body, '', '');
    out = out.map(function (l) { return tidyLine(unmark(l), true); }).filter(function (l) { return l.s.length; });
    out.forEach(function (l) {
      var all = function (c) { return l.s.every(function (x) { return !x[0].trim() || x[1].indexOf(c) >= 0; }); };
      if (!l.k && all('b') && l.s.map(function (x) { return x[0]; }).join('').length < 90) l.k = 'sub';
      else if (!l.k && all('i') && l.in > 0) l.k = 'q';
      if (l.k === 'sub') l.s = [[l.s.map(function (x) { return x[0]; }).join(''), 'b']];
    });
    return out;
  }
  function segsHtml(s) { return s.map(function (x) { var h = esc(x[0]).replace(/\n/g, '<br>'); [['u', 'u'], ['i', 'i'], ['b', 'b']].forEach(function (z) { if (x[1].indexOf(z[0]) >= 0) h = '<' + z[1] + '>' + h + '</' + z[1] + '>'; }); return h; }).join(''); }
  /* a longer text as it was written, dots and all. Word's own copy has no empty line between paragraphs: those get one */
  function wordsOf(t, html) {
    t = t.replace(/\r\n?/g, '\n').replace(/[\u00a0\t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return !/\n\n/.test(t) && (html.match(/<p\b/gi) || []).length > 1 ? t.replace(/\n/g, '\n\n') : t;
  }
  /* put a run of nodes at the cursor and stand behind it */
  function putHtml(r, h) { var t = document.createElement('template'); t.innerHTML = h; var last = t.content.lastChild; if (!last) return null; r.insertNode(t.content); return last; }
  /* take out what is selected and stay in the line where it began, also when the whole line was selected */
  function cutSel(r) {
    var q = window.getSelection(), up = function (n) { return n.nodeType === 1 ? n : n.parentElement; }, a = up(r.startContainer).closest('p,h3'), b = up(r.endContainer).closest('p,h3');
    // a heading that was selected together with the lines below it goes as well
    if (a && b && a !== b && a.tagName === 'H3' && b.tagName === 'P' && !b.closest('table')) { var y = document.createRange(); y.selectNodeContents(a); y.setEnd(r.startContainer, r.startOffset); if (!y.toString()) { var np = document.createElement('p'); np.className = b.className; a.before(np); r.setStart(np, 0); a = np; } }
    if (!a || !b || (a !== b && (a.closest('table') || b.closest('table') || a.parentNode !== b.parentNode))) { document.execCommand('delete'); return q.getRangeAt(0); }
    r.deleteContents(); var c = document.createRange();
    if (a === b) { c.setStart(r.startContainer, r.startOffset); if (!a.contains(c.startContainer)) c.selectNodeContents(a); }
    else { var last = a.lastChild; while (b.firstChild) a.appendChild(b.firstChild); b.remove(); if (last) c.setStartAfter(last); else c.setStart(a, 0); }
    c.collapse(true); q.removeAllRanges(); q.addRange(c); return c;
  }
  function caretAfter(n) { if (!n) return; while (n.lastChild && n.nodeType === 1) n = n.lastChild; var c = document.createRange(), q = window.getSelection(); if (n.nodeType === 3) c.setStart(n, n.nodeValue.length); else c.setStartAfter(n); c.collapse(true); q.removeAllRanges(); q.addRange(c); }
  /* Typing or pasting over a value together with other words: the value goes with them, so the new words are ordinary ones */
  function freeValues(ed) {
    var q = window.getSelection(); if (!q || !q.rangeCount || q.isCollapsed) return; var r = q.getRangeAt(0);
    var inside = $$('.v,[data-c],.optw', ed).filter(function (v) { if (!r.intersectsNode(v)) return false; var x = document.createRange(); x.selectNodeContents(v); 
      // an end of the selection inside the value counts as outside when there are no letters between it and the edge
      if (v.contains(r.startContainer)) { var y = x.cloneRange(); y.setEnd(r.startContainer, r.startOffset); if (y.toString()) return false; } if (v.contains(r.endContainer)) { var z = x.cloneRange(); z.setStart(r.endContainer, r.endOffset); if (z.toString()) return false; }
      if (!v.contains(r.startContainer) && r.compareBoundaryPoints(Range.START_TO_START, x) > 0) return false; if (!v.contains(r.endContainer) && r.compareBoundaryPoints(Range.END_TO_END, x) < 0) return false; return cleanText(r.toString()) !== cleanText(v.textContent); });
    if (!inside.length) {
      // exactly one value is selected: the new words go inside it, wherever the browser put the ends of the selection
      var v1 = $$('.v,[data-c]', ed).filter(function (v) { return r.intersectsNode(v) && !v.querySelector('.v,[data-c]') && cleanText(v.textContent) && cleanText(r.toString()) === cleanText(v.textContent); })[0];
      if (v1 && !(v1.contains(r.startContainer) && v1.contains(r.endContainer) && r.startContainer !== v1)) { var g = document.createRange(), ns = textNodes(v1); if (ns.length) { g.setStart(ns[0], 0); g.setEnd(ns[ns.length - 1], ns[ns.length - 1].nodeValue.length); q.removeAllRanges(); q.addRange(g); } }
      return;
    }
    var at = caretIn(ed);
    inside.forEach(function (v) { while (v.firstChild) v.before(v.firstChild); v.remove(); }); ed.normalize(); putCaret(ed, at); FREED = ed;
  }
  /* the browser gives words typed over a coloured value that value's colour: they are ordinary words */
  var FREED = null;
  function plainFonts(ed) {
    FREED = null; var l = $$('font[color]:not([color="#ff0000"]),span:not([class]):not([data-f]):not([data-c]):not([data-gen])', ed); if (!l.length) return; var at = caretIn(ed);
    l.forEach(function (n) { if (n.tagName === 'FONT' && n.getAttribute('size')) { n.removeAttribute('color'); return; } while (n.firstChild) n.before(n.firstChild); n.remove(); }); ed.normalize(); if (at) putCaret(ed, at);
  }
  pageEl.addEventListener('dblclick', function (e) {
    var v = e.target.closest && e.target.closest('.v[data-f]'), q = window.getSelection(); if (!v || !q.rangeCount) return; var r = q.getRangeAt(0), a = v.contains(r.startContainer), b = v.contains(r.endContainer); if (a && b) return;
    var w = document.createRange(); w.selectNodeContents(v); if (a) w.setStart(r.startContainer, r.startOffset); if (b) w.setEnd(r.endContainer, r.endOffset); if (w.toString()) { q.removeAllRanges(); q.addRange(w); }
  });
  pageEl.addEventListener('beforeinput', function (e) { var ed = e.target.closest && e.target.closest('.ed[contenteditable="true"]'); if (!ed || e.defaultPrevented) return; if (valueKeys(e, ed)) return; if (/^(insertText|insertCompositionText|insertParagraph|deleteContent)/.test(e.inputType)) freeValues(ed); });

  pageEl.addEventListener('paste', function (e) {
    var ed = e.target.closest && e.target.closest('.ed[contenteditable="true"]'), cd = e.clipboardData; if (!ed || !cd) return;
    var t = cd.getData('text/plain'), html = cd.getData('text/html') || '';
    if (!t) {
      // a picture on its own: into the frame it is pasted on, or as a figure below this line
      var fs = Array.from(cd.files || []).filter(function (f) { return /^image\//.test(f.type); }); if (!fs.length || !PH) return;
      e.preventDefault(); e.stopPropagation(); if (PH.pasteAt(fs, e.target.closest('figure.fig,.wimg'))) return;
      var q0 = window.getSelection(), n0 = q0 && q0.anchorNode && (q0.anchorNode.nodeType === 1 ? q0.anchorNode : q0.anchorNode.parentElement), p0 = n0 && n0.closest('.ed p,.ed h3');
      if (p0 && p0.closest('.sec') && ed.dataset.k !== 'cover') PH.addAfter(p0.closest('table') ? p0 : p0, fs); else toast('A picture cannot go here. Click in a paragraph first, or on a picture frame.');
      return;
    }
    if (/class="v [gor]"[^>]*data-f=|data-f="[^"]*"[^>]*class="v [gor]"/.test(html)) return; // from this page: values stay values
    e.preventDefault(); e.stopPropagation(); pushUndo(true); trimSel(); freeValues(ed);
    var q = window.getSelection(); if (!q.rangeCount) return;
    var r = q.getRangeAt(0), up = function (n) { return n.nodeType === 1 ? n : n.parentElement; };
    var L = html && /<(p|div|li|b|i|em|strong|h\d|span|u|br|td)\b/i.test(html) ? richLines(html) : []; if (!L.length || !cleanText(L.map(function (l) { return l.s.map(function (x) { return x[0]; }).join(''); }).join('\n'))) L = plainLines(t);
    // when some of the lines came with a number, the ones without had none
    if (L.filter(function (l) { return l.k === 'n'; }).length > 1) L.forEach(function (l) { l.k = l.k || 'plain'; });
    var one = L.length === 1; L.forEach(function (l) { tidyLine(l, !one); });
    // a few words from the middle of a sentence keep the space in front of them and behind
    if (one && L[0].s.length && !/[\r\n]/.test(t.replace(/^[\r\n]+|[\r\n]+$/g, ''))) { if (/^[ \u00a0]/.test(t) && !/^ /.test(L[0].s[0][0])) L[0].s[0][0] = ' ' + L[0].s[0][0]; var z = L[0].s[L[0].s.length - 1]; if (/[ \u00a0]$/.test(t.replace(/[\r\n]+$/, '')) && !/ $/.test(z[0])) z[0] += ' '; }
    var words = function (l) { return l.s.map(function (x) { return x[0]; }).join(''); };
    if (ed.dataset.k === 'review') L.forEach(function (l) { if (l.k !== 'n2' && /,?\s*(un)?dated\b[^:]{0,60}:\s*$/i.test(words(l))) l.k = 'n3'; });
    var v0 = up(r.startContainer).closest('.v,[data-c]'), v1 = up(r.endContainer).closest('.v,[data-c]');
    // the selection can start or end just outside the value it covers
    var v = v0 || v1 || $$('.v,[data-c]', ed).filter(function (x) { return r.toString() && x.textContent === r.toString() && r.intersectsNode(x); })[0];
    if (v && ed.contains(v) && (!v0 || !v1 || v0 === v1) && (v0 || v1 ? true : v.textContent === r.toString())) {
      var p = v.closest('p'), free = !v.dataset.f, alone = free && p && !v.closest('table') && cleanText(p.textContent).replace(/\.$/, '') === cleanText(v.textContent).replace(/\.$/, ''), x = v.ownerDocument.createRange();
      // the client's instructions keep their paragraphs, with a line between them
      var first = alone || one ? words(L[0]) : v.dataset.f === 'instructions' ? wordsOf(t, html) : L.map(words).join(ed.dataset.k === 'cover' ? ' ' : '\n');
      x.selectNodeContents(v); if (v0 === v) x.setStart(r.startContainer, r.startOffset); if (v1 === v) x.setEnd(r.endContainer, r.endOffset);
      if (x.toString() === v.textContent) first = first.trim();
      var nx = v.nextSibling, dot = nx && nx.nodeType === 3 && /^\s*\./.test(nx.nodeValue); if (dot) first = first.replace(/\.$/, '');
      x.deleteContents(); var bh = document.createRange(); bh.selectNodeContents(v); bh.setStart(x.endContainer, x.endOffset); if (/^\./.test(bh.toString()) && /\.$/.test(first)) first = first.replace(/\.$/, '');
      var fr = document.createDocumentFragment(), last = null;
      first.split('\n').forEach(function (l, i) { if (i) fr.appendChild(last = document.createElement('br')); if (l) fr.appendChild(last = document.createTextNode(l)); });
      if (last) x.insertNode(fr); var end = last || v;
      if (alone) L.slice(1).reduce(function (after, l) { var n = document.createElement('p'); n.className = kindFor(l, p, ed); n.innerHTML = segsHtml(l.s); after.after(n); end = n; return n; }, p);
      caretAfter(end); syncVal(v.closest('.v[data-f]')); done(); return;
    }
    if (!r.collapsed) r = cutSel(r);
    var at = up(r.startContainer), box = at.closest(one ? 'td,th,blockquote,h3' : 'td,th,blockquote') || (ed.dataset.k === 'cover' ? ed : null), here = at.closest('p,h3,blockquote'), capt = at.closest('p.cap');
    if (one || box || capt || !here || !here.closest('.ed')) {
      // one line, or a place that holds one line
      var h = L.map(function (l, i) { return segsHtml(l.k === 'sub' && one && here && cleanText(here.textContent) ? [[words(l), '']] : l.s); }).join(box && !capt && ed.dataset.k !== 'cover' ? '<br>' : ' '), emptyLine = one && here && here.tagName === 'P' && !capt && !box && !cleanText(here.textContent);
      if (emptyLine && L[0].k) here.className = kindFor(L[0], here, ed);
      if (emptyLine) $$('br', here).forEach(function (b) { b.remove(); });
      r = document.createRange(); if (emptyLine && !here.contains(q.getRangeAt(0).startContainer)) { r.selectNodeContents(here); r.collapse(false); } else r = q.getRangeAt(0);
      caretAfter(putHtml(r, h)); done(); return;
    }
    // several lines: what stood behind the cursor goes behind the last one
    var tail = document.createRange(); tail.setStart(r.startContainer, r.startOffset); tail.setEnd(here, here.childNodes.length); var rest = tail.extractContents(), wasEmpty = !cleanText(here.textContent);
    if (here.tagName === 'H3' && wasEmpty) { var hp = document.createElement('p'); hp.className = hasKind(ed, 'n') ? 'n' : 'u'; here.replaceWith(hp); here = hp; }
    var base = here.tagName === 'H3' ? Object.assign(document.createElement('p'), { className: hasKind(ed, 'n') ? 'n' : 'u' }) : here.cloneNode(false), after = here, lastP = here;
    base.removeAttribute('data-pid'); base.removeAttribute('data-wp'); base.removeAttribute('data-ob');
    L.forEach(function (l, i) {
      var h = segsHtml(l.s);
      if (!i) { if (wasEmpty) { here.textContent = ''; here.className = kindFor(l, base, ed); here.innerHTML = h; } else { var g = document.createRange(); g.selectNodeContents(here); g.collapse(false); putHtml(g, l.k === 'sub' ? esc(words(l)) : h); } return; }
      var n = document.createElement('p'); n.className = kindFor(l, base, ed); n.innerHTML = h; after.after(n); after = lastP = n;
    });
    var end1 = lastP.lastChild; if (cleanText(rest.textContent) || (rest.querySelector && rest.querySelector('.fld,.wimg'))) lastP.appendChild(rest); caretAfter(end1); done();
    function done() { $$('p', ed).forEach(function (n) { if (!n.childNodes.length) n.innerHTML = '<br>'; }); var ev = new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }); ev._own = 1; ed.dispatchEvent(ev); GROUP = null; }
  });
  /* the kind a pasted line gets: its own when this section has such lines, otherwise that of the line it lands in */
  function hasKind(ed, k) { return !!$('p.' + k, ed) || new RegExp('<p class="' + k + '[ "]').test(tplBlock(ed.dataset.k)); }
  function kindFor(l, p, ed) {
    var c = (String(p.className).match(/\b(n|n2|n3|u|bl|al|q|sb|c|cap|li)\b/) || ['u'])[0]; if (c === 'cap' || c === 'c') c = 'u'; if (/^(bl|al|q|sb)$/.test(c) && (l.k === '' || l.k === 'n')) c = hasKind(ed, 'n') ? 'n' : 'u';
    if (l.k === 'plain') return /^(n|n2|n3|u)$/.test(c) && !/^(obs|review)$/.test(ed.dataset.k) ? 'u' : c;
    if (l.k === 'n3') return 'n3'; if (l.k === 'sub') return /^(obs|review)$/.test(ed.dataset.k) ? c : hasKind(ed, 'n') ? 'sb' : 'u'; if (l.k === 'bl' || l.k === 'al' || l.k === 'q') return l.k; if (l.k === 'n2') return hasKind(ed, 'n2') || hasKind(ed, 'n') ? 'n2' : c; if (l.k === 'n') return hasKind(ed, 'n') || c === 'n' ? 'n' : c; return c;
  }

  // ---- Editing, choices, hover cards ----
  function caretEl() { var q = window.getSelection(), n = q && q.anchorNode; return n ? (n.nodeType === 1 ? n : n.parentElement) : null; }
  pageEl.addEventListener('keydown', function (e) {
    var ed = e.target.closest && e.target.closest('.ed[contenteditable="true"]'), q = window.getSelection(), el = caretEl(); if (!ed || !q || !el || e.isComposing) return;
    // Tab goes to the next cell of a table. In the text it must not jump to a button, where the next letters would press it
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault(); var td = el.closest('td,th'), cs = td && $$('td,th', td.closest('table')), nx1 = cs && cs[cs.indexOf(td) + (e.shiftKey ? -1 : 1)];
      if (nx1) { var g1 = document.createRange(); g1.selectNodeContents($('p', nx1) || nx1); q.removeAllRanges(); q.addRange(g1); } return;
    }
    // on the cover every value is one line: Enter finishes it
    if (e.key === 'Enter' && !e.shiftKey && ed.dataset.k === 'cover') { e.preventDefault(); ed.blur(); q.removeAllRanges(); return; }
    // at the start of a numbered line Backspace takes the number off first, as Word does
    if (e.key === 'Backspace' && q.isCollapsed && !e.ctrlKey && !e.metaKey) {
      var p = el.closest('p'); if (!p || p.closest('table') || !/\b(n|n2|n3|bl|al|q|sb|mk)\b/.test(p.className)) return;
      var r = document.createRange(); r.selectNodeContents(p); r.setEnd(q.anchorNode, q.anchorOffset); if (r.toString().replace(/\u200b/g, '')) return;
      e.preventDefault(); pushUndo(true); p.classList.remove('n', 'n2', 'n3', 'bl', 'al', 'q', 'sb', 'mk'); p.removeAttribute('data-mk'); p.classList.add('u'); saveEd(ed);
    }
  });
  /* A picture is not joined to the line above or below it: Word would lose it */
  pageEl.addEventListener('beforeinput', function (e) {
    var ed = e.target.closest && e.target.closest('.sec .ed[contenteditable="true"]'), q = window.getSelection(); if (!ed || e.defaultPrevented || !/^delete(Content|Word|SoftLine|HardLine)/.test(e.inputType) || !q.rangeCount || !q.isCollapsed) return;
    var back = /Backward/.test(e.inputType), r = q.getRangeAt(0), el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement, p = el.closest('p,h3'); if (!p || p.closest('table') || p.parentElement !== ed) return;
    var x = document.createRange(); x.selectNodeContents(p); if (back) x.setEnd(r.startContainer, r.startOffset); else x.setStart(r.startContainer, r.startOffset); if (x.toString().replace(/[\s\u200b]/g, '')) return;
    var pic = function (n) { return !!(n && n.matches('p,figure') && $('.wimg', n)); }, n = back ? p.previousElementSibling : p.nextElementSibling; if (!pic(p) && !pic(n)) return;
    e.preventDefault(); if (pic(p) || cleanText(p.textContent) || /\bcap\b/.test(p.className)) { toast('To take the picture out, click it and choose Remove'); return; }
    pushUndo(true); var o = back ? p.nextElementSibling : p.previousElementSibling; p.remove(); if (o && !pic(o)) { var g = document.createRange(); g.selectNodeContents(o); g.collapse(back); q.removeAllRanges(); q.addRange(g); } saveEd(ed); GROUP = null; // an empty line beside a picture may go
  });
  pageEl.addEventListener('beforeinput', function (e) {
    var ed = e.target.closest && e.target.closest('.sec .ed[contenteditable="true"]'), q = window.getSelection(); if (!ed || e.defaultPrevented || (e.inputType !== 'deleteContentForward' && e.inputType !== 'deleteByCut') || !q.rangeCount || q.isCollapsed) return;
    // three clicks and Delete: the line goes, not only its words. (Backspace empties it, to type something else)
    // several whole lines, deleted or cut: no empty number stays behind
    var r = q.getRangeAt(0), bare = function (t) { return String(t).replace(/[\s\u200b]/g, ''); }, all = $$('p,h3', ed).filter(function (x) { return !x.closest('table,.cut'); }), ps = all.filter(function (x) { return r.intersectsNode(x); });
    var i1 = ps.length - 1; if (i1 > 0) { var tl = document.createRange(); tl.selectNodeContents(ps[i1]); if (ps[i1].contains(r.endContainer)) tl.setEnd(r.endContainer, r.endOffset); if (!bare(tl.toString()) && bare(ps[i1].textContent)) ps.pop(); }
    if (ps.length > 1 && ps.length < all.length && ps.every(function (x) { return x.parentElement === ed && !$('.wimg', x); }) && !$$('table,figure', ed).some(function (x) { return r.intersectsNode(x); }) && bare(r.toString()) === bare(ps.map(function (x) { return x.textContent; }).join(''))) {
      e.preventDefault(); pushUndo(true); var af = all[all.indexOf(ps[ps.length - 1]) + 1], be = all[all.indexOf(ps[0]) - 1]; ps.forEach(function (x) { x.remove(); }); var g0 = document.createRange(), t0 = af || be; g0.selectNodeContents(t0); g0.collapse(t0 === af); q.removeAllRanges(); q.addRange(g0); saveEd(ed); GROUP = null; return;
    }
    if (e.inputType !== 'deleteContentForward') return;
    var a = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement, p = a.closest('p'); if (!p || p.closest('table,figure') || p.parentElement !== ed || $('.wimg', p) || $$('p,h3', ed).filter(function (x) { return !x.closest('table,.cut'); }).length < 2) return;
    var w = document.createRange(); w.selectNodeContents(p); if (cleanText(r.toString()) !== cleanText(p.textContent)) return;
    e.preventDefault(); pushUndo(true); var nx = p.nextElementSibling, pv = p.previousElementSibling; p.remove(); var g = document.createRange(), to = nx && /^(P|H3)$/.test(nx.tagName) ? nx : pv; if (to) { g.selectNodeContents(to); g.collapse(to === nx); q.removeAllRanges(); q.addRange(g); } saveEd(ed); GROUP = null;
  });
  /* a whole numbered line emptied with Backspace, to type something else, and then left empty: its number does not stay behind */
  var EMPTIED = null;
  pageEl.addEventListener('beforeinput', function (e) {
    if (!/^delete(ContentBackward|ByCut)$/.test(e.inputType)) return; var q = window.getSelection(); if (!q.rangeCount || q.isCollapsed) return;
    var el = q.getRangeAt(0).startContainer, p = (el.nodeType === 1 ? el : el.parentElement).closest('.sec .ed p'); if (!p || p.closest('table,figure') || !/\b(n|n2|n3|bl|al)\b/.test(p.className) || cleanText(q.toString()) !== cleanText(p.textContent)) return;
    EMPTIED = p;
  }, true);
  document.addEventListener('selectionchange', function () {
    var p = EMPTIED; if (!p) return; if (!p.isConnected || cleanText(p.textContent)) { if (!p.isConnected || EMPTIED.dataset.gone) EMPTIED = null; return; }
    var q = window.getSelection(), n = q.rangeCount && q.anchorNode; if (n && (p === n || p.contains(n))) return; var ed = p.closest('.ed[contenteditable="true"]'); EMPTIED = null;
    if (!ed || n && n.nodeType === 1 && n.classList.contains('ed') || $$('p,h3', ed).length < 2) return; p.remove(); saveEd(ed);
  });
  function saveEd(ed) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; updateCounts(); scheduleSave(); }
  /* the firm's letters stand in front of the job number already */
  function bareNo(v) {
    var pf = (CUR_TPL && CUR_TPL.firm && CUR_TPL.firm.prefix) || '', t = cleanText(v.textContent); if (!v.isConnected || v.dataset.f !== 'project_no' || !pf || t.slice(0, pf.length).toUpperCase() !== pf.toUpperCase() || !/^[\s-]*\d/.test(t.slice(pf.length))) return;
    v.textContent = t.slice(pf.length).replace(/^[\s-]+/, ''); syncVal(v); var ed = v.closest('.ed[data-k]'); if (ed) saveEd(ed);
  }
  /* a date typed as 23/12/2026 in the text of the report becomes 23 December 2026 once the cursor leaves it */
  var MONTHS = 'January February March April May June July August September October November December'.split(' '), LASTV = null;
  function longDate(v) {
    if (!v || !v.isConnected || !v.dataset.f || !v.closest('.sec') || v.closest('table.rev')) return; var t = cleanText(v.textContent), m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(t), mw = !m && /^(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})$/.exec(t);
    if (mw && MONTHS.indexOf(mw[2]) >= 0) { if (new Date(+mw[3], MONTHS.indexOf(mw[2]), +mw[1]).getDate() !== +mw[1]) { toast(mw[2] + ' ' + mw[3] + ' has no day ' + +mw[1] + '. Check this date.'); v.className = 'v o'; } return; }
    if (!m || !/date|^dol$/.test(v.dataset.f)) return;
    if (+m[2] < 1 || +m[2] > 12) { toast('There is no month ' + +m[2] + '. Dates are day/month/year. Check this date.'); v.className = 'v o'; return; }
    if (new Date(+m[3], +m[2] - 1, +m[1]).getDate() !== +m[1]) { toast(MONTHS[m[2] - 1] + ' ' + m[3] + ' has no day ' + +m[1] + '. Check this date.'); v.className = 'v o'; return; }
    if (!/date/.test(v.dataset.f)) return;
    v.textContent = +m[1] + ' ' + MONTHS[m[2] - 1] + ' ' + m[3]; syncVal(v); var ed = v.closest('.ed[data-k]'); if (ed) saveEd(ed);
  }
  document.addEventListener('selectionchange', function () { if (!CUR_JOB || (WV && WV.active())) return; var el = caretEl(), v = el && el.closest && el.closest('#page .v[data-f]'); if (LASTV && LASTV !== v) { longDate(LASTV); bareNo(LASTV); } LASTV = v || null; });
  /* a value typed in one place shows in every place */
  /* the words the template has in this place */
  function hint(k) { var d = new DOMParser().parseFromString(((CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.page) || '') + COVER_TPL_HTML + ((CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.rev) || ''), 'text/html'), x = d.querySelector('x-f[k="' + CSS.escape(k) + '"]'); return x ? x.textContent : 'X' + k.replace(/(^|_)(\w)/g, function (a, b, c) { return c.toUpperCase(); }) + 'X'; }
  /* nothing in it any more: the placeholder comes back, here and everywhere else */
  function emptyVal(k) {
    var h = hint(k), eds = []; CUR_JOB.fill = CUR_JOB.fill && !Array.isArray(CUR_JOB.fill) ? CUR_JOB.fill : {}; CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {};
    CUR_JOB.fill.f[k] = NEW_F[k] = Object.assign({}, CUR_JOB.fill.f[k] || {}, { v: '', c: 'r' });
    $$('.v[data-f="' + CSS.escape(k) + '"]', pageEl).forEach(function (v) { v.textContent = h; v.className = isGap(h) ? 'v r' : 'v o'; var ed = v.closest('.ed[data-k]'); if (ed && eds.indexOf(ed) < 0) eds.push(ed); });
    eds.forEach(function (ed) { if ((CUR_JOB.blocks || {})[ed.dataset.k] !== undefined) CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; });
    if (k === 'address') { CUR_JOB.address = ''; $('#ws-addr').value = ''; } updateCounts(); scheduleSave();
  }
  /* Typing over a whole value, or deleting its last letter: the browser would take the value itself away, and the words after
     that would belong to nothing. So this is done here. */
  function valueKeys(e, ed) {
    var q = window.getSelection(); if (!q.rangeCount || e.isComposing) return false; var r = q.getRangeAt(0), del = /^delete/.test(e.inputType), ins = e.inputType === 'insertText' || e.inputType === 'insertReplacementText'; if (!del && !ins) return false;
    var tidy = function (t) { return String(t).replace(/\u200b/g, ''); }, v = null, a = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    if (del && !r.collapsed && e.inputType === 'deleteContentForward' && a.closest('.sec p') && !a.closest('table') && cleanText(r.toString()) === cleanText(a.closest('p').textContent)) return false; // the whole line goes
    if (r.collapsed) {
      if (!del) return false; v = a.closest('.v[data-f],.v[data-c]'); var t = v && tidy(v.textContent); if (!v || !t) return false;
      var pre = document.createRange(); pre.selectNodeContents(v); pre.setEnd(r.startContainer, r.startOffset); var at = tidy(pre.toString()).length;
      if (t.length !== 1 && !(/Word|Line/.test(e.inputType) && !/\s/.test(t))) return false; if (/Backward/.test(e.inputType) ? !at : at) return false;
    } else {
      var sel = cleanText(r.toString()); if (!sel) return false; v = $$('.v[data-f],.v[data-c]', ed).filter(function (x) { return r.intersectsNode(x) && cleanText(x.textContent) === sel; })[0]; if (!v) return false;
      // a whole line that holds nothing but this value is deleted as a line
      if (del && v.closest('p') && cleanText(v.closest('p').textContent) === sel && !v.contains(r.startContainer) && !v.contains(r.endContainer)) return false;
    }
    e.preventDefault(); typingStep(e, ed); var word = ins ? e.data || (e.dataTransfer && e.dataTransfer.getData('text/plain')) || '' : ''; v.textContent = word || '\u200b';
    if (del) v.setAttribute('data-was', '1'); var g = document.createRange(); g.setStart(v.firstChild, v.firstChild.nodeValue.length); g.collapse(true); q.removeAllRanges(); q.addRange(g);
    var ev = new InputEvent('input', { bubbles: true, inputType: e.inputType, data: e.data }); ev._own = 1; ed.dispatchEvent(ev); return true;
  }
  document.addEventListener('selectionchange', function () {
    if (!CUR_JOB) return; var el = caretEl(); $$('.v[data-was]', pageEl).forEach(function (v) {
      if (v.textContent.replace(/[\u200b\s]/g, '')) { v.removeAttribute('data-was'); return; } if (el && v.contains(el) && document.activeElement && document.activeElement.contains(v)) return;
      v.removeAttribute('data-was');
      // words that belong to the sentence only when they apply ("in the presence of the X, X") may be left out; a bare value may not
      var h = v.dataset.f ? hint(v.dataset.f) : '', part = v.closest('.sec') && /^\s*[a-z][a-z ]+\sX[A-Za-z]+X/.test(h) && $$('.v[data-f="' + CSS.escape(v.dataset.f) + '"]', pageEl).length === 1;
      if (v.dataset.f && !part) emptyVal(v.dataset.f); else { var ed = v.closest('.ed[data-k]'); v.remove(); if (ed) saveEd(ed); }
    });
  });
  function syncVal(fSpan) {
    if (fSpan && fSpan.dataset.f) {
      var eds = [], fk = fSpan.dataset.f, newV = cleanText(window.StrataWord.pageText(fSpan));
      if (newV && !/^X[A-Za-z0-9]+X$/.test(newV)) {
        fSpan.className = 'v g'; fSpan.removeAttribute('data-std'); if (cardV === fSpan) closeCard();
        CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f || {};
        CUR_JOB.fill.f[fk] = Object.assign({}, CUR_JOB.fill.f[fk] || {}, { v: newV, c: 'g' });
        $$('.v[data-f="' + fk + '"]', pageEl).forEach(function (other) {
          if (other === fSpan || (other.textContent === newV && other.className === 'v g' && !other.dataset.std)) return;
          other.textContent = newV; other.className = 'v g'; other.removeAttribute('data-std');
          // a section that was edited before is kept as it stands on the page: the new value belongs in there, or the old one is back after a reload
          var ed = other.closest('.ed[data-k]'); if (ed && (CUR_JOB.blocks || {})[ed.dataset.k] !== undefined && eds.indexOf(ed) < 0) eds.push(ed);
        });
        eds.forEach(function (ed) { CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; });
        NEW_F[fk] = CUR_JOB.fill.f[fk];
        if (fk === 'address') { CUR_JOB.address = newV; $('#ws-addr').value = newV; }
        updateCounts();
      }
    }
  }
  /* Every line of the report is a paragraph with a kind. After a heading the browser starts a bare block instead: that one becomes
     a line like the ones that follow it, or it would never reach Word */
  function bareLines(ed) {
    var n = 0; Array.from(ed.childNodes).forEach(function (d) {
      if (d.nodeType === 3 ? !d.nodeValue.trim() : d.tagName !== 'DIV' || d.dataset.gen || d.className || $('table,p,figure', d)) return;
      var q = window.getSelection(), has = q && q.anchorNode && (d === q.anchorNode || d.contains(q.anchorNode)), node = has && q.anchorNode, off = has && q.anchorOffset, p = document.createElement('p'), nx = d.nextElementSibling;
      while (nx && nx.tagName !== 'P') nx = nx.nextElementSibling;
      var c = nx && /\b(n|n2|u)\b/.exec(nx.className); p.className = c ? c[1] : hasKind(ed, 'n2') && /^(obs|review)$/.test(ed.dataset.k) ? 'n2' : hasKind(ed, 'n') ? 'n' : 'u';
      d.before(p); if (d.nodeType === 3) p.appendChild(d); else { while (d.firstChild) p.appendChild(d.firstChild); d.remove(); } n++;
      if (has) { var r = document.createRange(); r.setStart(node === d && d.nodeType !== 3 ? p : node, off); r.collapse(true); q.removeAllRanges(); q.addRange(r); }
    });
    return n;
  }
  pageEl.addEventListener('input', function (e) {
    var ed = e.target.closest && e.target.closest('.ed[data-k]');
    if (!ed || !CUR_JOB) return;
    if (ed.dataset.k !== 'cover') bareLines(ed);
    if (e.inputType === 'insertParagraph') { var np = caretEl(); np = np && np.closest('p.sb'); if (np && !cleanText(np.textContent)) np.className = hasKind(ed, 'n') ? 'n' : 'u'; } // a subheading is one line
    if (FREED === ed) plainFonts(ed);
    if (!e._own) typingStep(e, ed);
    // Sync spanning fields (address, client, project_no, etc.) across all copies in the workspace
    var sel = window.getSelection();
    var aNode = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    var fSpan = aNode && aNode.closest && aNode.closest('.v[data-f]');
    // the invisible sign that kept an emptied value open is not needed any more
    if (fSpan && fSpan.textContent.length > 1 && fSpan.textContent.indexOf('\u200b') >= 0) { var zw = document.createTreeWalker(fSpan, 4), zn; while ((zn = zw.nextNode())) for (var zi; (zi = zn.nodeValue.indexOf('\u200b')) >= 0 && fSpan.textContent.length > 1;) zn.deleteData(zi, 1); }
    syncVal(fSpan);
    CUR_JOB.blocks = CUR_JOB.blocks || {};
    CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML;
    if (/^insert(Paragraph|FromPaste)$/.test(e.inputType)) giveIds(); // a line made with Enter starts as a copy of the one before it, its id included
    scheduleSave();
  });
  /* A click only puts the cursor there. Where there are choices, it shows them */
  pageEl.addEventListener('click', function (e) {
    var v = e.target.closest && e.target.closest('[data-c]'), sel = window.getSelection(); if (!v || (sel && !sel.isCollapsed) || (WV && WV.active()) || e.detail > 1) return;
    showChoices(v, null);
  });

  var hoverT = 0, cardHideT = 0, cardV = null, cardKeepUntil = 0, ptr = { x: 0, y: 0 };
  var cardEl = $('#st-card');
  document.addEventListener('pointermove', function (e) { ptr.x = e.clientX; ptr.y = e.clientY; });
  function keepCard() { cardKeepUntil = Date.now() + 900; }
  function isCardZooming() { return !!$('.vw.act', cardEl); }
  function closeCard() { clearTimeout(hoverT); cardEl.hidden = true; cardV = null; }
  /* never left behind when its value has gone or changed */
  setInterval(function () { if (cardEl.hidden || !cardV || (WV && WV.active())) return; if (!cardV.isConnected || !cardV.getClientRects().length) closeCard(); }, 400);
  function confirmStd(v) {
    var k = v.dataset.f, t = cleanText(v.textContent); if (k) syncVal(v); $$(k ? '.v[data-f="' + CSS.escape(k) + '"]' : '.v', pageEl).forEach(function (o) { if (k || o === v) { o.className = 'v g'; o.removeAttribute('data-std'); } });
    var ed = v.closest('.ed[data-k]'); if (ed) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; } updateCounts(); scheduleSave(); if (t) toast('Confirmed: ' + t.slice(0, 40));
  }
  function scheduleCardHide() {
    if (isCardZooming() || Date.now() < cardKeepUntil) return;
    clearTimeout(cardHideT);
    cardHideT = setTimeout(function () { if (!isCardZooming() && Date.now() >= cardKeepUntil) closeCard(); }, 260);
  }
  function placeHoverCard(v) {
    if (!v || cardEl.hidden) return;
    var r = (WV && WV.active() && v._rect) || v.getBoundingClientRect();
    var pad = 12, vw = window.innerWidth, vh = window.innerHeight;
    var cw = cardEl.offsetWidth || 430, ch = cardEl.offsetHeight || 260;
    var left = Math.min(vw - cw - pad, Math.max(pad, r.left));
    var below = vh - r.bottom - pad;
    var above = r.top - pad;
    var top;
    // above the value first: the lines below it are the ones still to be read
    if (r.top - Math.max(pad, $('.ws-bar').getBoundingClientRect().bottom) >= ch + 10) top = r.top - ch - 8;
    else if (below >= ch + 8) top = r.bottom + 8;
    else if (above >= ch + 8) top = r.top - ch - 8;
    else top = Math.max(pad, vh - ch - pad);
    cardEl.style.left = left + 'px';
    cardEl.style.top = top + 'px';
  }
  pageEl.addEventListener('mouseover', function (e) {
    var v = e.target.closest && e.target.closest('.v');
    if (!v || !CUR_JOB || isCardZooming()) return;
    clearTimeout(hoverT); clearTimeout(cardHideT);
    hoverT = setTimeout(function () { showHoverCard(v); }, 380);
  });
  pageEl.addEventListener('mouseout', function (e) {
    var v = e.target.closest && e.target.closest('.v');
    if (!v) return;
    clearTimeout(hoverT);
    var rel = e.relatedTarget;
    if (rel && (v.contains(rel) || cardEl.contains(rel))) return;
    scheduleCardHide();
  });
  cardEl.addEventListener('mouseenter', function () { clearTimeout(cardHideT); });
  cardEl.addEventListener('mouseleave', function () { scheduleCardHide(); });
  $('.st-main').addEventListener('scroll', function () { if (!isCardZooming()) closeCard(); fmtBar.hidden = true; });

  function parseRef(ref) {
    var p = String(ref || '').split('#');
    var s = CUR_JOB && CUR_JOB.fill && CUR_JOB.fill.src && CUR_JOB.fill.src[p[0]];
    return s ? { s: s, keys: p[1] ? p[1].split('+') : [] } : null;
  }
  function resolveSrcImg(s) {
    if (!s) return '';
    if (s.img) return s.img;
    if (s.fig && CUR_JOB && CUR_JOB.fill && CUR_JOB.fill.fig && CUR_JOB.fill.fig[s.fig]) return CUR_JOB.fill.fig[s.fig].img || '';
    return '';
  }
  function boxOf(s, k) {
    var b = s && s.box && s.box[k];
    if (!b) return null;
    if (Array.isArray(b)) return { b: b, t: '' };
    return b.b ? { b: b.b, t: b.t || '' } : null;
  }
  function regionOf(s, keys) {
    var bs = keys.map(function (k) { return boxOf(s, k); }).filter(Boolean);
    if (!bs.length) return null;
    var x0 = Math.min.apply(null, bs.map(function (b) { return b.b[0]; }));
    var y0 = Math.min.apply(null, bs.map(function (b) { return b.b[1]; }));
    var x1 = Math.max.apply(null, bs.map(function (b) { return b.b[2]; }));
    var y1 = Math.max.apply(null, bs.map(function (b) { return b.b[3]; }));
    var mx = (x1 - x0) * 0.15 + 0.025, my = (y1 - y0) * 0.15 + 0.025, lab = bs.some(function (b) { return b.t; }) ? 0.06 : 0;
    return [Math.max(0, x0 - mx), Math.max(0, y0 - my - lab), Math.min(1, x1 + mx), Math.min(1, y1 + my)];
  }
  function optsOf(k) {
    var f = (k && CUR_JOB && CUR_JOB.fill && CUR_JOB.fill.f && CUR_JOB.fill.f[k]) || null;
    if (!f) return [];
    var out = [{ v: f.v, label: f.label || 'Original', note: f.note || '', src: f.src || [] }];
    if (Array.isArray(f.alt)) {
      f.alt.forEach(function (a) {
        if (typeof a === 'string') out.push({ v: a, label: 'Option', note: '', src: [] });
        else if (a && typeof a === 'object') out.push({ v: a.v != null ? a.v : '', label: a.label || 'Alternative', note: a.note || '', src: a.src || [] });
      });
    }
    if (Array.isArray(f.opts)) {
      f.opts.forEach(function (a) { out.push({ v: String(a), label: 'Option', note: '', src: [] }); });
    }
    return out;
  }
  function buildTextViewer(it) {
    var s = it.s, tv = document.createElement('div'); tv.className = 'tv';
    var paper = document.createElement('div'); paper.className = 'paper';
    if (Array.isArray(s.text)) {
      s.text.forEach(function (seg) {
        if (typeof seg === 'string') paper.append(document.createTextNode(seg));
        else if (seg && typeof seg === 'object') {
          var m = document.createElement('mark'); m.textContent = seg.t || '';
          if (it.keys.indexOf(seg.k) >= 0) m.className = 'hot';
          paper.append(m);
        }
      });
    } else {
      paper.textContent = String(s.text || '');
    }
    tv.append(paper);
    var hot = $('mark.hot', paper);
    if (hot) requestAnimationFrame(function () { tv.scrollTop = Math.max(0, hot.offsetTop - Math.min(40, tv.clientHeight / 4)); });
    return tv;
  }
  function buildImgViewer(it, nav) {
    var s = it.s, url = resolveSrcImg(s), box = document.createElement('div'); box.className = 'vw';
    if (!url) { box.classList.add('none'); box.innerHTML = '<div class="by">No picture available.</div>'; return box; }
    var layer = document.createElement('div'); layer.className = 'ly';
    var img = document.createElement('img'); img.alt = s.t || 'Source'; img.src = url; img.draggable = false;
    layer.append(img); box.append(layer);
    // Draw exact bounding boxes + labels (matching offline hub.html)
    var keysToDraw = it.keys.length ? it.keys : (s.box ? Object.keys(s.box) : []);
    keysToDraw.forEach(function (k) {
      var bx = boxOf(s, k); if (!bx) return;
      var hl = document.createElement('div'); hl.className = 'hl' + (bx.b[1] < 0.06 ? ' in' : '');
      hl.style.left = bx.b[0] * 100 + '%'; hl.style.top = bx.b[1] * 100 + '%';
      hl.style.width = (bx.b[2] - bx.b[0]) * 100 + '%'; hl.style.height = (bx.b[3] - bx.b[1]) * 100 + '%';
      if (bx.t) { var sp = document.createElement('span'); sp.className = 'hlt'; sp.textContent = bx.t; hl.append(sp); }
      layer.append(hl);
    });
    var sc = 1, tx = 0, ty = 0, fitS = 1, dn = null;
    function clampPan() {
      var bw = box.clientWidth, bh = box.clientHeight, w = img.naturalWidth * sc, h = img.naturalHeight * sc;
      tx = w >= bw ? Math.min(0, Math.max(bw - w, tx)) : (bw - w) / 2;
      ty = h >= bh ? Math.min(0, Math.max(bh - h, ty)) : (bh - h) / 2;
    }
    function apply() { clampPan(); layer.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + sc + ')'; layer.style.setProperty('--s', sc); }
    function fit() {
      var bw = box.clientWidth, W = img.naturalWidth, H = img.naturalHeight;
      if (!W || !bw) return;
      layer.style.width = W + 'px'; layer.style.height = H + 'px';
      var r = regionOf(s, keysToDraw) || [0, 0, 1, 1];
      var rw = (r[2] - r[0]) * W, rh = (r[3] - r[1]) * H;
      box.style.height = Math.round(Math.max(115, Math.min(300, bw * rh / rw))) + 'px';
      var bh = box.clientHeight;
      sc = Math.min(bw / rw, bh / rh);
      var cov = Math.max(bw / W, bh / H);
      if (sc < cov && (!keysToDraw.length || (rw * cov <= bw + 1 && rh * cov <= bh + 1))) sc = cov;
      fitS = sc;
      tx = bw / 2 - ((r[0] + r[2]) / 2 * W) * sc;
      ty = bh / 2 - ((r[1] + r[3]) / 2 * H) * sc;
      apply();
      placeHoverCard(cardV);
    }
    if (img.complete && img.naturalWidth) requestAnimationFrame(fit);
    else img.addEventListener('load', function () { requestAnimationFrame(fit); });
    var fb = document.createElement('button'); fb.type = 'button'; fb.className = 'fitb'; fb.textContent = 'Fit';
    fb.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    fb.addEventListener('click', function (e) { e.stopPropagation(); fit(); });
    box.append(fb);
    function zoneAt(x, y) {
      if (!nav || box.classList.contains('act')) return 0;
      var r = box.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return 0;
      var f = (x - r.left) / r.width;
      return f < 1 / 3 ? -1 : f > 2 / 3 ? 1 : 0;
    }
    function showZone(x, y) { var z = zoneAt(x, y); box.classList.toggle('zl', z < 0); box.classList.toggle('zr', z > 0); }
    box.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return; e.preventDefault();
      dn = { x: e.clientX, y: e.clientY, tx: tx, ty: ty, act: box.classList.contains('act') };
      if (dn.act) try { box.setPointerCapture(e.pointerId); } catch (_) {}
    });
    box.addEventListener('pointermove', function (e) {
      if (dn && dn.act) { tx = dn.tx + (e.clientX - dn.x); ty = dn.ty + (e.clientY - dn.y); apply(); return; }
      showZone(e.clientX, e.clientY);
    });
    box.addEventListener('pointerleave', function () { box.classList.remove('zl', 'zr'); });
    box.addEventListener('pointerup', function (e) {
      if (dn && !dn.act && Math.abs(e.clientX - dn.x) + Math.abs(e.clientY - dn.y) < 5) {
        var z = zoneAt(e.clientX, e.clientY);
        if (z) { dn = null; nav(z); return; }
        $$('.vw.act', cardEl).forEach(function (b) { b.classList.remove('act'); });
        box.classList.remove('zl', 'zr'); box.classList.add('act');
      }
      dn = null;
    });
    requestAnimationFrame(function () { showZone(ptr.x, ptr.y); });
    box.addEventListener('wheel', function (e) {
      if (!box.classList.contains('act')) return;
      e.preventDefault();
      var r = box.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      var minS = Math.min(fitS, Math.min(box.clientWidth / img.naturalWidth, box.clientHeight / img.naturalHeight));
      var ns = Math.max(minS, Math.min(fitS * 12, sc * Math.exp(-e.deltaY * 0.0016)));
      tx = mx - (mx - tx) * (ns / sc); ty = my - (my - ty) * (ns / sc); sc = ns; apply();
    }, { passive: false });
    return box;
  }
  function buildSourcesView(refs) {
    var wrap = document.createElement('div'); wrap.className = 'srcs';
    var items = refs.map(parseRef).filter(Boolean);
    if (!items.length) return wrap;
    var title = document.createElement('div'); title.className = 'st';
    var stage = document.createElement('div'); stage.className = 'vwrap';
    var strip = items.length > 1 ? document.createElement('div') : null;
    if (strip) strip.className = 'strip';
    var cur = 0;
    wrap.append(title, stage);
    function show(i) {
      if (stage.firstChild) keepCard();
      cur = (i + items.length) % items.length;
      var it = items[cur];
      title.textContent = (items.length > 1 ? (cur + 1) + '/' + items.length + ' · ' : '') + (it.s.t || 'Source');
      stage.textContent = '';
      stage.append(it.s.text ? buildTextViewer(it) : buildImgViewer(it, items.length > 1 ? function (d) { show(cur + d); } : null));
      if (strip) $$('.thumb', strip).forEach(function (t, j) { t.classList.toggle('on', j === cur); });
      placeHoverCard(cardV);
    }
    if (strip) {
      items.forEach(function (it, i) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'thumb';
        b.addEventListener('click', function (e) { e.stopPropagation(); show(i); });
        var url = resolveSrcImg(it.s);
        if (it.s.text || !url) {
          var tt = document.createElement('span'); tt.className = 'tt'; tt.textContent = (it.s.t || 'Text').slice(0, 40); b.append(tt);
        } else {
          var keys = it.keys.length ? it.keys : (it.s.box ? Object.keys(it.s.box) : []);
          var r = regionOf(it.s, keys) || [0, 0, 1, 1], rw = Math.max(0.05, r[2] - r[0]);
          var im = document.createElement('span'); im.className = 'tb';
          im.style.backgroundImage = 'url("' + url + '")';
          im.style.backgroundSize = (100 / rw) + '% auto';
          im.style.backgroundPosition = (rw > 0.97 ? 50 : (r[0] / (1 - rw)) * 100) + '% ' + ((r[1] + r[3]) / 2 * 100) + '%';
          b.append(im);
        }
        strip.append(b);
      });
      wrap.append(strip);
    }
    show(0);
    return wrap;
  }

  function showHoverCard(v) {
    if (!v || !v.isConnected || !$('#st-menu').hidden || (cardV !== v && !(WV && WV.active()) && !v.matches(':hover'))) return;
    cardV = v;
    var k = v.dataset.f || '';
    var f = (k && CUR_JOB && CUR_JOB.fill && CUR_JOB.fill.f && CUR_JOB.fill.f[k]) || null;
    var opts = optsOf(k);
    var curAlt = parseInt(v.dataset.alt || '0', 10) || 0;
    var activeOpt = opts[curAlt] || null;
    var note = v.dataset.note || (activeOpt && activeOpt.note) || (f && f.note) || '';
    var sug = v.dataset.sug || '';
    var col = v.classList.contains('g') ? 'g' : v.classList.contains('o') ? 'o' : 'r';
    var rawSrcs = (activeOpt && activeOpt.src && activeOpt.src.length) ? activeOpt.src : ((f && f.src) ? (Array.isArray(f.src) ? f.src : [f.src]) : []);
    if (!Array.isArray(rawSrcs)) rawSrcs = [rawSrcs];
    if (!note && !sug && !rawSrcs.length && opts.length <= 1 && col !== 'r' && !(WV && WV.active())) return;

    cardEl.textContent = '';
    var ch = document.createElement('div'); ch.className = 'ch';
    ch.innerHTML = '<span class="dot ' + col + '"></span><strong>' + esc(col === 'g' ? 'Sure' : v.dataset.std ? 'Standard wording' : col === 'o' ? 'Check' : 'Not found') + '</strong>' + (k ? ' <span class="st-sub">· ' + esc(k) + '</span>' : '');
    {
      if (v.dataset.std) { var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'mini pri cpy'; ok.textContent = 'It is right'; ok.title = 'Mark this value as checked'; ok.addEventListener('click', function () { pushUndo(true); confirmStd(v); closeCard(); }); ch.append(ok); }
      var cb = document.createElement('button'); cb.type = 'button'; cb.className = 'mini cpy'; cb.textContent = 'Copy'; cb.title = 'Copy this value';
      cb.addEventListener('click', function () { copyStr(v.textContent.trim(), 'Copied: ' + v.textContent.trim().slice(0, 40)); });
      ch.append(cb);
    }
    cardEl.append(ch);
    if (note) { var nd = document.createElement('div'); nd.className = 'note'; nd.textContent = note; cardEl.append(nd); }
    else if (v.dataset.std) { var nd3 = document.createElement('div'); nd3.className = 'by'; nd3.textContent = 'This is how the template has it. Click it for other choices, type over it, or confirm it.'; cardEl.append(nd3); }
    else if (col === 'r') { var nd2 = document.createElement('div'); nd2.className = 'note'; nd2.textContent = 'Not found in the job documents.'; cardEl.append(nd2); }
    if (f && f.by) { var bd = document.createElement('div'); bd.className = 'by'; bd.textContent = f.by; cardEl.append(bd); }
    if (sug) {
      var ap = document.createElement('button'); ap.type = 'button'; ap.className = 'mini pri'; ap.textContent = 'Apply: ' + sug.slice(0, 50);
      ap.addEventListener('click', function () {
        pushUndo(true);
        var ed = v.closest('.ed[data-k]'); v.replaceWith(document.createTextNode(sug));
        if (ed) { CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave(); }
        closeCard(); toast('Applied');
      });
      cardEl.append(ap);
    }
    if (!k && col === 'o') {
      var ds = document.createElement('button'); ds.type = 'button'; ds.className = 'mini'; ds.textContent = 'Dismiss flag';
      ds.addEventListener('click', function () {
        pushUndo(true);
        var ed = v.closest('.ed[data-k]'); v.replaceWith(document.createTextNode(v.textContent));
        if (ed) { CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave(); }
        closeCard(); toast('Flag dismissed');
      });
      cardEl.append(ds);
    }
    if (rawSrcs.length) cardEl.append(buildSourcesView(rawSrcs));

    // Reversible alternative suggestions (click any option to apply; previous option stays clickable to switch back!)
    if (opts.length > 1) {
      var alts = document.createElement('div'); alts.className = 'alts';
      var at = document.createElement('div'); at.className = 'at'; at.textContent = 'Other options';
      alts.append(at);
      opts.forEach(function (o, idx) {
        if (idx === curAlt) return;
        var row = document.createElement('div'); row.className = 'alt';
        var tx = document.createElement('div'); tx.className = 'atx'; tx.textContent = (o.v && String(o.v).trim()) ? String(o.v) : '(leave out)';
        row.append(tx);
        if (o.note) { var an = document.createElement('div'); an.className = 'an'; an.textContent = o.note; row.append(an); }
        var am = document.createElement('div'); am.className = 'am';
        var al = document.createElement('span'); al.className = 'al'; al.textContent = o.label || 'Option';
        var ab = document.createElement('button'); ab.type = 'button'; ab.className = 'mini pri'; ab.textContent = 'Apply';
        ab.addEventListener('click', function (e) {
          e.stopPropagation();
          pushUndo(true);
          var newVal = o.v != null ? String(o.v) : '';
          v.dataset.alt = String(idx);
          v.textContent = newVal;
          v.className = 'v g';
          $$('.v[data-f="' + k + '"]', pageEl).forEach(function (other) {
            if (other !== v) { other.textContent = newVal; other.className = 'v g'; other.dataset.alt = String(idx); }
          });
          if (k === 'address' && newVal) { CUR_JOB.address = newVal; $('#ws-addr').value = newVal; }
          $$('.ed[data-k]', pageEl).forEach(function (ed) {
            if (ed.querySelector('.v[data-f="' + k + '"]')) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; }
          });
          if (WV) NEW_F[k] = Object.assign({}, f || {}, { v: f && f.v, c: f && f.c });
          updateCounts(); scheduleSave(); showHoverCard(v);
          toast('Applied: ' + (newVal.trim() ? newVal.slice(0, 38) : 'left out'));
        });
        am.append(al, ab); row.append(am); alts.append(row);
      });
      cardEl.append(alts);
    }

    cardEl.hidden = false;
    placeHoverCard(v);
  }
  document.addEventListener('pointerdown', function (e) {
    var t = e.target;
    if (!(t.closest && t.closest('.vw'))) $$('.vw.act', cardEl).forEach(function (b) { b.classList.remove('act'); });
    if (cardV && !cardEl.contains(t) && !(t.closest && t.closest('.v'))) closeCard();
  }, true);
  document.addEventListener('click', function (e) {
    if (!$('#st-menu').contains(e.target) && e.target.id !== 'ws-export-btn' && !(e.target.closest && e.target.closest('#page [data-c]'))) $('#st-menu').hidden = true;
    var dr = $('#ws-docs-drawer'), db = $('#ws-docs-btn');
    if (dr && !dr.hidden && !dr.contains(e.target) && !db.contains(e.target)) dr.hidden = true;
  });

  /* What can be picked for a value or an either/or line: used by right-click on the page and in Word. */
  function choicesFor(el) {
    var wmap = (CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.wordmap) || {};
    var v = el.closest('[data-c],.v[data-f]');
    if (v) {
      var sp = (v.dataset.f && (wmap.spanning || []).find(function (x) { return x.key === v.dataset.f; })) || null;
      var pf = (CUR_TPL && CUR_TPL.firm && CUR_TPL.firm.prefix) || '', pn = CUR_JOB.fill && CUR_JOB.fill.f && CUR_JOB.fill.f.project_no && CUR_JOB.fill.f.project_no.v;
      var list = (v.getAttribute('data-c') || '').split('|').filter(function (x) { return x !== ''; }).map(function (x) { return x.replace(/@prefix/g, pf).replace(/XInsertPRJX/g, pn || 'XInsertPRJX'); });
      if (!sp && !list.length && !v.dataset.f) return null;
      return {
        info: sp ? 'Export Word replaces <code>' + esc(sp.tok) + '</code> in: ' + esc(sp.where || 'whole document') + '.' : '',
        title: 'Choices from Word template',
        items: list.map(function (c) {
          return { label: c, run: function () {
            var sc = v.closest('.hd') && v.closest('.sec'); if (sc) { setTitle(sc.dataset.id, c); return; }
            v.textContent = c; if (v.classList.contains('v')) { v.className = 'v g'; v.removeAttribute('data-std'); }
            if (/XInsertPRJX/.test(c)) { v.innerHTML = esc(c).replace('XInsertPRJX', '<span class="v r" data-f="project_no">XInsertPRJX</span>'); } else if (pn && c.indexOf(pf + pn) >= 0) v.innerHTML = esc(c).replace(esc(pf + pn), esc(pf) + '<span class="v g" data-f="project_no">' + esc(pn) + '</span>');
            if (v.dataset.f) {
              $$('.v[data-f="' + v.dataset.f + '"]', pageEl).forEach(function (o) { o.textContent = c; o.className = 'v g'; o.removeAttribute('data-std'); });
              CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {};
              CUR_JOB.fill.f[v.dataset.f] = NEW_F[v.dataset.f] = Object.assign({}, CUR_JOB.fill.f[v.dataset.f] || {}, { v: c, c: 'g' });
            }
            var ed = v.closest('.ed[data-k]'); if (ed && CUR_JOB) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; }
            updateCounts(); scheduleSave();
          } };
        })
      };
    }
    var optEl = el.closest('[data-opt]');
    var o = optEl && (wmap.options || []).find(function (x) { return x.key === optEl.dataset.opt; });
    if (!o) return null;
    var cur = (CUR_JOB.state && CUR_JOB.state.opt && CUR_JOB.state.opt[o.key]) || null;
    var pick = function (val) {
      return function () {
        CUR_JOB.state = CUR_JOB.state || {};
        CUR_JOB.state.opt = CUR_JOB.state.opt && !Array.isArray(CUR_JOB.state.opt) ? CUR_JOB.state.opt : {};
        // an empty choice is kept as '' so that it is saved over the earlier one
        CUR_JOB.state.opt[o.key] = val;
        $$('[data-opt="' + o.key + '"]', pageEl).forEach(function (n) { n.classList.toggle('cut', !!(val && n.dataset.v !== val)); });
        scheduleSave();
      };
    };
    return { info: '', title: o.label, items: Object.keys(o.choices || {}).map(function (val) { return { label: o.choices[val], on: cur === val, run: pick(val) }; }).concat([{ label: 'Show every version', run: pick('') }]) };
  }
  /* at: where the mouse is, or nothing for just below the value */
  function showChoices(el, at) {
    var c = choicesFor(el); if (!c || !(c.items.length || at)) return false;
    var m = $('#st-menu'), v = el.closest('.v[data-f]'), more = [];
    if (at) {
      if (v || el.closest('[data-c]')) { var w = v || el.closest('[data-c]'); more.push(['Copy', function () { copyStr(w.textContent.trim(), 'Copied: ' + w.textContent.trim().slice(0, 40)); }]); }
      if (v && v.closest('.ed') && $$('.v[data-f="' + CSS.escape(v.dataset.f) + '"]', pageEl).length > 1) more.push(['Let this place differ from the others', function () { unlink(v); }]);
    }
    closeCard();
    m.innerHTML = (c.info && at ? '<div class="mi">' + c.info + '</div>' : '') + (c.items.length ? '<div class="mh">' + esc(c.title) + '</div>' : '') +
      c.items.map(function (i) { return '<button type="button"' + (i.on ? ' class="on"' : '') + '>' + esc(i.label) + '</button>'; }).join('') + (more.length ? '<div class="mh">This value</div>' : '') + more.map(function (x) { return '<button type="button">' + esc(x[0]) + '</button>'; }).join('');
    $$('button', m).forEach(function (b, n) { b.addEventListener('mousedown', function (e) { e.preventDefault(); }); b.addEventListener('click', function () { m.hidden = true; if (n < c.items.length) { pushUndo(true); c.items[n].run(); } else more[n - c.items.length][1](); }); });
    m.hidden = false; var r = el.getBoundingClientRect(), bw = m.offsetWidth, bh = m.offsetHeight, x = at ? at.x : r.left, y = at ? at.y : r.bottom + 6;
    if (y + bh > window.innerHeight - 8) y = at ? window.innerHeight - bh - 8 : r.top - bh - 6 > 8 ? r.top - bh - 6 : window.innerHeight - bh - 8;
    m.style.left = Math.max(8, Math.min(window.innerWidth - bw - 8, x)) + 'px'; m.style.top = Math.max(8, y) + 'px';
    return true;
  }
  /* the same value in several places, but worded differently in this one */
  function unlink(v) {
    pushUndo(true); var ed = v.closest('.ed[data-k]'); v.removeAttribute('data-f'); v.className = 'v g'; if (!v.getAttribute('data-c')) v.replaceWith(document.createTextNode(v.textContent)); toast('This place can now be worded on its own');
    $$('.ed[data-k]', pageEl).forEach(function (e) { if (CUR_JOB.blocks && CUR_JOB.blocks[e.dataset.k] === undefined && e !== ed) return; CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[e.dataset.k] = e.innerHTML; });
    updateCounts(); scheduleSave();
  }
  pageEl.addEventListener('contextmenu', function (e) {
    var el = e.target.closest && e.target.closest('[data-c],.v[data-f],[data-opt]'); if (el && (choicesFor(el) || el.matches('.v[data-f]'))) { e.preventDefault(); showChoices(el, { x: e.clientX, y: e.clientY }); }
  });
  document.addEventListener('keydown', function (e) { if (!$('#st-menu').hidden && e.key !== 'Escape' && !e.ctrlKey && !e.metaKey && !$('#st-menu').contains(e.target)) $('#st-menu').hidden = true; });

  function scheduleSave() {
    if (!CUR_JOB) return;
    if (CUR_JOB.gone) return;
    EDITS++; keepSoon(); if (OFF_AT) { if (WV && WV.running() && !FROM_WV) WV.local(); return; } // the next try saves it
    showStatus('Saving…'); clearTimeout(SAVE_TIMER); SAVE_FROM = SAVE_FROM || Date.now(); SAVE_TIMER = setTimeout(saveNow, Math.max(0, Math.min(700, SAVE_FROM + 2500 - Date.now())));
    if (WV && WV.running() && !FROM_WV) WV.local();
  }
  var FROM_WV = false, SAVING = null, SAVE_FROM = 0;
  var ME = root.dataset.uid || '';
  /* Each window has a name of its own, kept when it is loaded again. A copy of a tab gets a new one. */
  var WIN = (function () { var w = ''; try { w = sessionStorage.getItem('strata:win') || ''; sessionStorage.removeItem('strata:win'); } catch (e) {} return w || Math.random().toString(36).slice(2, 10) + Date.now().toString(36); })(), SEQ = Date.now();
  window.addEventListener('pageshow', function () { try { sessionStorage.removeItem('strata:win'); } catch (e) {} });
  /* What the server had when this window last looked. Everything that is different from it is not saved yet. */
  var KNOWN = { blocks: {}, state: {}, address: '', slot: '' }, WKEYS = ['wb', 'wv', 'wl', 'wf', 'wkey', 'wd'], THEIRS = ['ai', 'stamp', 'check', 'rv'];
  function changedIn(part) {
    var now = CUR_JOB[part] || {}, out = {};
    Object.keys(now).forEach(function (k) { if (part === 'state' && THEIRS.indexOf(k) >= 0) return; if (now[k] !== undefined && JSON.stringify(now[k]) !== KNOWN[part][k]) out[k] = now[k]; });
    // pictures go up one by one, so that two people adding pictures keep each other's
    if (part === 'state' && out.fig) {
      var was = figsKnown(), f = {}; now = Array.isArray(out.fig) ? {} : out.fig;
      Object.keys(now).forEach(function (k) { if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) f[k] = now[k]; });
      Object.keys(was).forEach(function (k) { if (now[k] === undefined) f[k] = null; });
      if (Object.keys(f).length) out.fig = f; else delete out.fig;
    }
    return out;
  }
  function figsKnown() { var f = KNOWN.state.fig ? JSON.parse(KNOWN.state.fig) : {}; return f && !Array.isArray(f) ? f : {}; }
  function known(from, fresh) {
    if (!fresh && from.state && from.state.fig) { var f = figsKnown(); Object.keys(from.state.fig).forEach(function (k) { if (from.state.fig[k] === null) delete f[k]; else f[k] = from.state.fig[k]; }); from = Object.assign({}, from, { state: Object.assign({}, from.state, { fig: f }) }); }
    ['blocks', 'state'].forEach(function (part) { if (fresh) KNOWN[part] = {}; Object.keys(from[part] || {}).forEach(function (k) { KNOWN[part][k] = JSON.stringify(from[part][k]); }); });
    if (from.address !== undefined) KNOWN.address = from.address; if (from.slot_id !== undefined) KNOWN.slot = from.slot_id;
  }
  /* every line gets its id when it is written, so that it is the same line in everybody's window */
  function giveIds() {
    $$('.sec .ed[data-k]', pageEl).forEach(function (ed) {
      var k = ed.dataset.k, b = CUR_JOB.blocks || {}; if (b[k] === undefined || JSON.stringify(b[k]) === KNOWN.blocks[k]) return;
      var used = {}, did = false;
      $$('p,h3', ed).forEach(function (p) {
        if (p.closest('table,[data-gen]') || p.closest('.cut')) return; var id = p.dataset.pid || (p.dataset.wp != null ? 'w' + p.dataset.wp : '');
        if (id && used[id]) { p.removeAttribute('data-wp'); id = ''; } if (!id) { id = p.dataset.pid = window.StrataWord.newPid(); did = true; } used[id] = 1;
      });
      $$('table', ed).forEach(function (t) { if (t.closest('[data-gen]') || t.dataset.tid || $('[data-pid],[data-wp]', t)) return; t.dataset.tid = window.StrataWord.newPid(); did = true; });
      if (did) b[k] = ed.innerHTML;
    });
  }
  function body0() {
    var b = { win: WIN, had: CUR_JOB.version, seq: ++SEQ }, x = changedIn('blocks'), y = changedIn('state'), was = {}, addr = CUR_JOB.address || '';
    if (WV && !LEAD) WKEYS.forEach(function (k) { delete y[k]; }); // only the window with the Word file knows about these
    if (addr !== KNOWN.address) b.address = addr; if (CUR_JOB.slot_id !== KNOWN.slot) b.slot_id = CUR_JOB.slot_id;
    if (Object.keys(x).length) b.blocks = x;
    if (Object.keys(y).length) { b.state = y; Object.keys(y).forEach(function (k) { if (k !== 'fig' && WKEYS.indexOf(k) < 0 && KNOWN.state[k]) was[k] = JSON.parse(KNOWN.state[k]); }); if (Object.keys(was).length) b.wasS = was; }
    if (Object.keys(NEW_F).length) b.fill = { f: NEW_F };
    return b;
  }
  function unsaved() { return !!CUR_JOB && (Object.keys(NEW_F).length > 0 || (CUR_JOB.address || '') !== KNOWN.address || Object.keys(changedIn('blocks')).length > 0 || Object.keys(changedIn('state')).some(function (k) { return WKEYS.indexOf(k) < 0; })); }

  // ---- What is not saved yet is also kept on this computer, with the text it was written over ----
  var KEEP_T = 0;
  function keepNow() {
    clearTimeout(KEEP_T); KEEP_T = 0; if (!CUR_JOB) return true; var id = CUR_JOB.id + ':' + WIN;
    if (CUR_JOB.gone || !unsaved()) { window.StrataSync.forget(id); return true; }
    var x = changedIn('blocks'), y = changedIn('state'), b = {}, s = {}; WKEYS.forEach(function (k) { delete y[k]; });
    Object.keys(x).forEach(function (k) { b[k] = [KNOWN.blocks[k] ? JSON.parse(KNOWN.blocks[k]) : null, x[k]]; });
    Object.keys(y).forEach(function (k) { s[k] = k === 'fig' ? [null, y[k]] : [KNOWN.state[k] ? JSON.parse(KNOWN.state[k]) : null, y[k]]; });
    return window.StrataSync.keep(id, { t: Date.now(), who: ME, made: CUR_JOB.created_at, b: b, s: s, f: Object.assign({}, SENT_F, NEW_F), a: (CUR_JOB.address || '') !== KNOWN.address ? [KNOWN.address, CUR_JOB.address] : null });
  }
  function keepSoon() { if (!KEEP_T) KEEP_T = setTimeout(keepNow, 400); }
  /* the job was closed, or the computer went off, before everything was saved: it is worked into the job as it is now */
  function bringBack() {
    var did = false, lost = [];
    window.StrataSync.kept(CUR_JOB.id, WIN).forEach(function (o) {
      window.StrataSync.forget(o.key); if (o.who !== ME || (o.made && CUR_JOB.created_at && o.made !== CUR_JOB.created_at)) return; // from a job of the same number that was deleted
      Object.keys(o.b || {}).forEach(function (k) { var now = (CUR_JOB.blocks || {})[k], h = now === undefined ? o.b[k][1] : window.StrataSync.section(o.b[k][0], o.b[k][1], now, lost); if (h !== now) { CUR_JOB.blocks = CUR_JOB.blocks && !Array.isArray(CUR_JOB.blocks) ? CUR_JOB.blocks : {}; CUR_JOB.blocks[k] = h; did = true; } });
      var st = CUR_JOB.state = CUR_JOB.state || {};
      Object.keys(o.s || {}).forEach(function (k) {
        if (k === 'fig') { var f = Object.assign({}, st.fig && !Array.isArray(st.fig) ? st.fig : {}); Object.keys(o.s.fig[1]).forEach(function (i) { if (o.s.fig[1][i] === null) delete f[i]; else f[i] = o.s.fig[1][i]; }); if (JSON.stringify(f) !== JSON.stringify(st.fig)) { st.fig = f; did = true; } return; }
        var v = window.StrataSync.value(o.s[k][0], o.s[k][1], st[k]); if (JSON.stringify(v) !== JSON.stringify(st[k])) { st[k] = v; did = true; }
      });
      if (Object.keys(o.f || {}).length) { CUR_JOB.fill = CUR_JOB.fill && !Array.isArray(CUR_JOB.fill) ? CUR_JOB.fill : {}; CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {}; Object.keys(o.f).forEach(function (k) { if (((CUR_JOB.fill.f[k] || {}).v) === o.f[k].v) return; CUR_JOB.fill.f[k] = NEW_F[k] = o.f[k]; did = true; }); }
      if (o.a && CUR_JOB.address === o.a[0]) { CUR_JOB.address = o.a[1]; did = true; }
    });
    if (lost.length) setTimeout(function () { sayLost(lost, ''); }, 300);
    return did;
  }

  // ---- Saving ----
  var PHO0 = null; // the photographs as they were before both changed them, until this window has seen what became of them
  var STAY = 0; // the result of a download is there long enough to be read
  var OFF_AT = 0, TRY = 0, SENT_F = {}, OFF_WHY = null;
  function lineDown(e) {
    var first = !OFF_AT; OFF_AT = OFF_AT || Date.now(); OFF_WHY = e; TRY++;
    var safe = keepNow(); showStatus(e.out ? 'Signed out' : 'No connection');
    if (first) netBar(WV && WV.active() && !e.out ? 'No connection. Typing in Word View waits until it is back. In Simplified View you can go on working.' : e.out ? 'You are signed out. ' + (safe ? 'What you write is kept on this computer.' : 'Keep this window open.') + ' Sign in in another tab, then come back here.' : 'No connection. ' + (safe ? 'You can go on working: everything is kept on this computer and saved as soon as the connection is back.' : 'You can go on working, but keep this window open: this computer has no room to keep a copy.'));
  }
  function lineUp() {
    if (!OFF_AT) return; OFF_AT = 0; TRY = 0; OFF_WHY = null; netBar('');
    $$('img', pageEl).forEach(function (i) { if (i.src && i.complete && !i.naturalWidth) i.src = i.src; }); if (PH) PH.reload();
    if (WV && WV.running()) WV.reconnect();
  }
  function netBar(t) { var n = document.getElementById('st-net'); if (!n) { n = document.createElement('div'); n.id = 'st-net'; n.setAttribute('role', 'status'); root.appendChild(n); } n.textContent = t; n.hidden = !t; }
  function showStatus(t) { if ((BUSY || Date.now() < STAY) && /^(Saved|Saving…|Synced)$/.test(t)) return; $('#ws-status').textContent = t; $('#ws-status').classList.toggle('bad', /^(No connection|Signed out|Not saved)/.test(t)); }
  window.addEventListener('online', function () { if (CUR_JOB && OFF_AT) beat(); });
  window.addEventListener('offline', function () { if (CUR_JOB) lineDown({}); });
  function typingIn(k) { var el = caretEl(), v = el && el.closest && el.closest('.v[data-f]'); return !!(v && v.dataset.f === k && Date.now() - TYPED < 6000) || (k === 'address' && document.activeElement === $('#ws-addr')); }
  function saveNow() {
    if (!CUR_JOB) return Promise.resolve();
    clearTimeout(SAVE_TIMER);
    if (IS_SAVING) return SAVING.then(saveNow);
    giveIds();
    // Only what changed here goes up. The server is told which version this window knows, and never lets older words over newer ones.
    var body = body0(), had = CUR_JOB.version, id = CUR_JOB.id, at = EDITS;
    if (Object.keys(body).length <= 3) { keepNow(); if (!OFF_AT) showStatus('Saved'); return Promise.resolve(); }
    IS_SAVING = true; SAVE_FROM = 0; SENT_F = NEW_F; NEW_F = {};
    body = JSON.parse(JSON.stringify(body)); // as it is now, whatever is typed while it travels
    SAVING = api('PATCH', '/jobs/' + encodeURIComponent(id), body).then(function (u) {
      IS_SAVING = false; var sentF = SENT_F; SENT_F = {}; if (u.version > TOPV) TOPV = u.version;
      // a value somebody else changed a moment earlier: whoever is still typing in it has the last word, otherwise theirs stays
      (u.staleF || []).forEach(function (k) { if (!NEW_F[k] && sentF[k] && typingIn(k)) NEW_F[k] = sentF[k]; });
      if (!CUR_JOB || CUR_JOB.id !== id) return;
      lineUp();
      // Keep working on the same job object: the buttons on the page hold on to it, and anything typed while this was
      // on its way stays and is saved next.
      var stale = u.stale || [], ok = { blocks: Object.assign({}, body.blocks || {}), state: body.state || {} }; stale.forEach(function (k) { delete ok.blocks[k]; });
      if (body.address !== undefined) ok.address = body.address; if (body.slot_id !== undefined) ok.slot_id = body.slot_id;
      if (u.version > had + 1 && PHO0 === null && body.state && body.state.pho) PHO0 = JSON.stringify((body.wasS || {}).pho || null);
      known(ok);
      if (u.version > had + 1 || stale.length || (u.staleF && u.staleF.length)) { showStatus('Saving…'); pull(); return; }
      ['version', 'updated_by', 'updated_at', 'docs', 'template_ver'].forEach(function (k) { CUR_JOB[k] = u[k]; });
      if (at === EDITS) CUR_JOB.fill = u.fill;
      keepNow(); showStatus(unsaved() ? 'Saving…' : 'Saved');
    }, function (e) {
      IS_SAVING = false; NEW_F = Object.assign(SENT_F, NEW_F); SENT_F = {}; if (!CUR_JOB || CUR_JOB.id !== id) return;
      if (e.status === 404) { gone(); return; }
      if (e.off || e.status === 409) { lineDown(e); clearTimeout(SAVE_TIMER); SAVE_TIMER = setTimeout(saveNow, Math.min(15000, 1000 * Math.pow(1.7, TRY))); return; }
      keepNow(); showStatus('Not saved'); toast('Not saved: ' + e.message); clearTimeout(SAVE_TIMER); SAVE_TIMER = setTimeout(saveNow, 15000);
    });
    return SAVING;
  }
  /* true when everything that was typed is on the server. For a download: asks for it at most this long */
  function allSaved(ms) {
    var end = Date.now() + (ms || 20000);
    return (function go() { return saveNow().then(function () { if (!CUR_JOB || !unsaved()) return true; if (Date.now() > end) return false; return new Promise(function (ok) { setTimeout(ok, 500); }).then(go); }); })();
  }
  /* somebody deleted this job: say so, and leave the words on the screen */
  function gone() {
    if (!CUR_JOB || CUR_JOB.gone) return; CUR_JOB.gone = true; keepNow(); stopPoll(); clearTimeout(SAVE_TIMER); if (WV) { setView(false); WV.stop(); }
    showStatus('Not saved'); netBar('This job has been deleted, so nothing more is saved here. Copy what you still need before you leave this page.');
  }
  /* closing the window straight after typing: the last words still go up */
  window.addEventListener('pagehide', function () {
    try { sessionStorage.setItem('strata:win', WIN); } catch (e) {}
    if (LOCKED) try { fetch(API_BASE + '/jobs/' + encodeURIComponent(LOCKED) + '/version?win=' + WIN + '&do=bye', { keepalive: true, credentials: 'same-origin', headers: { 'requesttoken': reqToken() } }).catch(function () {}); } catch (e) {}
    if (!CUR_JOB || CUR_JOB.gone || $('#tab-workspace').hidden) return; keepNow();
    var send = function (m, p, b) { try { fetch(API_BASE + '/jobs/' + encodeURIComponent(CUR_JOB.id) + p, { method: m, keepalive: true, credentials: 'same-origin', headers: { 'requesttoken': reqToken(), 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: b }).catch(function () {}); } catch (e) {} };
    if (unsaved()) { giveIds(); var body = body0(), t = JSON.stringify(body); if (new Blob([t]).size > 60000 && body.state) { WKEYS.forEach(function (k) { delete body.state[k]; }); t = JSON.stringify(body); } if (new Blob([t]).size < 63000) send('PATCH', '', t); }
    send('GET', '/version?win=' + WIN + '&do=bye');
  });
  window.addEventListener('beforeunload', function (e) { if (CUR_JOB && !CUR_JOB.gone && !$('#tab-workspace').hidden && (IS_SAVING || unsaved() || (PH && PH.pending()))) { e.preventDefault(); e.returnValue = ''; } });
  /* leaving a job inside Strata */
  function leaveJob() {
    if (!CUR_JOB) return Promise.resolve(); if (WV) { if (WV.running()) WV.sync(); setView(false); } saveNow(); if (WV) WV.stop(); stopPoll(); hold([]);
    LEAD = false; netBar(''); knocked([]); ['word', 'docs', 'photos'].forEach(STAT.end); return api('GET', '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/version?win=' + WIN + '&do=bye').catch(function () {});
  }
  $('#ws-addr').addEventListener('change', function () {
    if (!CUR_JOB) return;
    var val = this.value.trim(); if (val === (CUR_JOB.address || '')) return; pushUndo(true);
    CUR_JOB.address = val; if (!val) { emptyVal('address'); return; }
    if (val) {
      CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f || {};
      CUR_JOB.fill.f.address = { v: val, c: 'g' };
      $$('.v[data-f="address"]', pageEl).forEach(function (sp) { sp.textContent = val; sp.className = 'v g'; });
      $$('.ed[data-k]', pageEl).forEach(function (ed) {
        if (ed.querySelector('.v[data-f="address"]')) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; }
      });
    }
    if (val) NEW_F.address = { v: val, c: 'g' };
    scheduleSave();
  });
  $('#ws-slot').addEventListener('change', function () {
    if (!CUR_JOB) return;
    if (WV) { setView(false); WV.stop(); }
    var done = function () { CUR_JOB.state.wb = {}; CUR_JOB.state.wv = {}; CUR_JOB.state.wl = {}; CUR_JOB.state.wd = {}; CUR_JOB.state.wkey = ''; jobTpl(CUR_JOB).then(function () { renderWorkspace(false); if (WV && LEAD) WV.start(); }); };
    CUR_JOB.slot_id = $('#ws-slot').value; saveNow().then(done, done);
  });
  $('#ws-back').addEventListener('click', function () { showTab('jobs'); });
  $('#ws-copy-id').addEventListener('click', function () { if (CUR_JOB) copyStr(CUR_JOB.id, 'Copied Job ID: ' + CUR_JOB.id); });

  // ---- What others and the AI change ----
  /* The job as the server has it, put together with what this window has not saved yet. Somebody typing is never interrupted:
     what others changed is shown at the next pause. */
  var TYPED = 0, TOPV = 0, PULLING = null, DOCS_SIG = '';
  pageEl.addEventListener('keydown', function () { TYPED = Date.now(); }, true);
  pageEl.addEventListener('input', function () { TYPED = Date.now(); }, true);
  $('#st-struct-ed').addEventListener('keydown', function () { TYPED = Date.now(); }, true);
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function pull() {
    if (PULLING) return PULLING; if (!CUR_JOB) return Promise.resolve(); var id = CUR_JOB.id, t0 = Date.now();
    var go = function () {
      if (!CUR_JOB || CUR_JOB.id !== id) return null;
      return api('GET', '/jobs/' + encodeURIComponent(id)).then(jobTpl).then(function (fresh) {
        if (!CUR_JOB || CUR_JOB.id !== id) return null;
        if (fresh.version < TOPV) return wait(100).then(go); // asked for before our own last save arrived: too old to put anything together with
        // a save on its way, a window with photographs open, or typing: a moment later, with the job as it is then
        if (IS_SAVING) return SAVING.then(go);
        // somebody who writes on and on does not hold it up for longer than a few seconds: the cursor stays where it is
        var early = function () { var gap = Date.now() - TYPED, all = Date.now() - t0; return (PH && PH.busy()) || COMPOSING || gap < (all < 2500 ? 1000 : all < 4500 ? 160 : 0); };
        if (early()) return wait(120).then(function again() { return early() ? wait(120).then(again) : go(); });
        absorb(fresh); return null;
      });
    };
    return PULLING = go().then(function () { PULLING = null; }, function (e) { PULLING = null; if (e.status === 404) gone(); });
  }
  var COMPOSING = false; pageEl.addEventListener('compositionstart', function () { COMPOSING = true; }); pageEl.addEventListener('compositionend', function () { COMPOSING = false; });
  /* lines added further up must not push away what is being read or written here */
  function holdSpot() {
    var top = $('.ws-bar').getBoundingClientRect().bottom, a = caretEl(), p = a && a.closest && a.closest('#page .ed p,#page .ed h3'), r = p && p.getBoundingClientRect(); if (!r || r.bottom < top || r.top > window.innerHeight) p = $$('.ed p,.ed h3', pageEl).filter(function (x) { return x.getBoundingClientRect().top >= top; })[0];
    if (!p) return function () {}; var y = p.getBoundingClientRect().top, s = p.dataset.pid ? '[data-pid="' + p.dataset.pid + '"]' : p.dataset.wp != null ? '[data-wp="' + p.dataset.wp + '"]' : '';
    return function () { var q = s && $(s, pageEl); if (q && q.getClientRects().length) $('.st-main').scrollTop += q.getBoundingClientRect().top - y; };
  }
  function look1(j) { var s = Object.assign({}, j.state); WKEYS.concat(['rv', 'ai']).forEach(function (k) { delete s[k]; }); return JSON.stringify([j.address, j.slot_id, j.template_ver, j.blocks, s, j.fill, j.docs]); }
  function absorb(fresh) {
    var S = window.StrataSync, lost = [], was = snapJob(), old = CUR_JOB, before = look1(old), mine = changedIn('blocks'), run = WV && WV.running(), had = JSON.parse(JSON.stringify({ blocks: fresh.blocks, state: fresh.state })), keepF = Object.assign({}, NEW_F);
    had.address = fresh.address; had.slot_id = fresh.slot_id;
    fresh.blocks = fresh.blocks && !Array.isArray(fresh.blocks) ? fresh.blocks : {}; fresh.state = fresh.state || {};
    var pj = [KNOWN.state.pho, JSON.stringify((old.state || {}).pho), JSON.stringify(fresh.state.pho)], twoPho = !!(pj[1] && pj[2] && pj[1] !== pj[0] && pj[2] !== pj[0] && pj[1] !== pj[2]); // both changed the photographs
    // values first: each has one wording now, so the sentences around it can be put together without tripping over it
    // observations and photo rows are written from the photographs window: when two people changed them, they are written again from what both had there
    var lostPho = [], phoOn = !!(fresh.state.pho && fresh.state.pho.applied) || !!((old.state || {}).pho && old.state.pho.applied); if (phoOn) ['obs', 'app-a'].forEach(function (k) { if (mine[k] !== undefined && fresh.blocks[k] !== undefined && JSON.stringify(fresh.blocks[k]) !== KNOWN.blocks[k]) twoPho = true; });
    var fo = (old.fill && old.fill.f) || {}, fn = (fresh.fill && fresh.fill.f) || {}, now1 = {}; Object.keys(fn).concat(Object.keys(keepF)).forEach(function (k) { var x = keepF[k] || fn[k], y = fo[k], z = fn[k]; if (x && x.v != null && String(x.v) !== '' && ((y && y.v !== x.v) || (z && z.v !== x.v))) now1[k] = x; });
    var even = function (h) { if (!Object.keys(now1).length || typeof h !== 'string') return h; var t = document.createElement('template'), did = false; t.innerHTML = h; t.content.querySelectorAll('.v[data-f]').forEach(function (v) { var x = now1[v.dataset.f]; if (!x || cleanText(v.textContent) === cleanText(String(x.v)) || isGap(v.textContent) || v.querySelector('br')) return; v.textContent = String(x.v); did = true; }); return did ? t.innerHTML : h; };
    Object.keys(mine).forEach(function (k) { fresh.blocks[k] = fresh.blocks[k] === undefined ? mine[k] : S.section(even(KNOWN.blocks[k] ? JSON.parse(KNOWN.blocks[k]) : null), even(mine[k]), even(fresh.blocks[k]), /^(obs|app-a)$/.test(k) ? lostPho : lost); });
    Object.keys(old.state || {}).forEach(function (k) {
      if (THEIRS.indexOf(k) >= 0 || old.state[k] === undefined) return;
      if (WKEYS.indexOf(k) >= 0) { if (run) fresh.state[k] = old.state[k]; return; } // only the window with the Word file knows about these
      var j = JSON.stringify(old.state[k]); if (j === KNOWN.state[k]) return;
      fresh.state[k] = S.value(KNOWN.state[k] ? JSON.parse(KNOWN.state[k]) : null, old.state[k], fresh.state[k]);
    });
    if ((old.address || '') !== KNOWN.address) fresh.address = old.address;
    if (old.slot_id !== KNOWN.slot) fresh.slot_id = old.slot_id;
    if (Object.keys(keepF).length) { fresh.fill = fresh.fill && !Array.isArray(fresh.fill) ? fresh.fill : {}; fresh.fill.f = Object.assign({}, fresh.fill.f, keepF); }
    PREV_F = (old.fill && old.fill.f) || null; CUR_JOB = fresh; known(had, true);
    var same = before === look1(fresh);
    if (same) { PREV_F = null; ['version', 'updated_by', 'updated_at', 'docs', 'template_ver'].forEach(function (k) { old[k] = fresh[k]; }); old.state = old.state || {}; if (!run) WKEYS.forEach(function (k) { if (fresh.state[k] !== undefined) old.state[k] = fresh.state[k]; }); THEIRS.forEach(function (k) { if (fresh.state[k] !== undefined) old.state[k] = fresh.state[k]; }); CUR_JOB = old; if (WV) WV.rendered(true); }
    else { rebase(was, snapJob()); REMOTE = true; var spot = holdSpot(); renderWorkspace(true); spot(); if (fresh.updated_by !== ME && !PEOPLE.length) toast('Updated by ' + fresh.updated_by); }
    if (twoPho && PH) PH.again();
    // the same caption reworded by both: the second one hears about it, as with any other line
    if (PHO0 !== null) { pj[0] = PHO0; twoPho = true; PHO0 = null; }
    if (twoPho && pj[0] && pj[1] && pj[2]) try { var cap = function (s) { var o = {}; ((s && JSON.parse(s)) || {}).list.forEach(function (x) { if (x.p) o[x.id] = cleanText(x.c || '').replace(/\.$/, ''); }); return o; }, c0 = cap(pj[0]), c1 = cap(pj[1]), c2 = cap(pj[2]); Object.keys(c1).forEach(function (k) { if (c1[k] && c0[k] !== undefined && c2[k] !== undefined && c1[k] !== c0[k] && c2[k] !== c0[k] && c1[k] !== c2[k] && lost.indexOf(c1[k]) < 0) lost.push(c1[k]); }); } catch (e) { /* no photographs in one of them */ }
    if (lostPho.length) { var there = cleanText(($('.ed[data-k="obs"]', pageEl) || {}).textContent || '') + ' ' + cleanText(($('.ed[data-k="app-a"]', pageEl) || {}).textContent || ''); lostPho.forEach(function (t) { t = cleanText(t).replace(/\s*\[[\d\s,–-]+\]\.?$/, ''); if (t && !/Photograph\s*\d+\s*:/.test(t) && there.indexOf(t.replace(/\.$/, '')) < 0) lost.push(t); }); }
    // the drawer with the structure notes, when it is open
    var sd = $('#st-struct-ed'); if (!$('#st-struct-drawer').hidden && typeof CUR_JOB.blocks.disc_step1 === 'string' && sd.innerHTML !== CUR_JOB.blocks.disc_step1) { var sf = sd.contains(document.activeElement) || document.activeElement === sd, sc = sf ? caretIn(sd) : null, st0 = sd.scrollTop; sd.innerHTML = CUR_JOB.blocks.disc_step1; if (sc) putCaret(sd, sc); sd.scrollTop = st0; }
    if (lost.length) sayLost(lost, fresh.updated_by);
    if (unsaved()) scheduleSave(); else { keepNow(); if (!OFF_AT) showStatus('Saved'); }
  }
  /* two people changed the very same words: the ones saved first stay, the others are offered here */
  function sayLost(l, who) {
    l = l.map(function (t) { return String(t || '').trim(); }).filter(Boolean); if (!l.length) return;
    openModal('The same words were changed twice', '<p>' + esc(who && who !== ME ? who : 'Somebody') + ' changed the same words at the same time, and that version was saved first. This is what you had:</p>' + l.map(function (t, i) { return '<blockquote class="lost">' + esc(t) + '</blockquote><button type="button" class="st-btn sm js-lost" data-i="' + i + '">Copy my version</button>'; }).join(''));
    $$('.js-lost', $('#st-modal-body')).forEach(function (b) { b.addEventListener('click', function () { copyStr(l[+b.dataset.i], 'Copied. Paste it where you want it'); }); });
  }

  // ---- Who else is here, and which window looks after the Word file ----
  var PEOPLE = [], LEAD = false, BEATS = 0, BEATING = false, NEXT_DO = '', HANDING = false, WISH = null, WISH_T = 0, BUSY = 0; // BUSY: a finished file is being made here
  function myLine() {
    if (!document.hasFocus() || (WV && WV.active())) return ''; var a = document.activeElement, q = window.getSelection(); if (!a || !a.closest('#page .ed[data-k]') || !q || !q.anchorNode || Date.now() - TYPED > 25000) return '';
    var n = q.anchorNode.nodeType === 1 ? q.anchorNode : q.anchorNode.parentElement, p = n && n.closest('#page p,#page h3'); return p ? p.dataset.pid || (p.dataset.wp != null ? 'w' + p.dataset.wp : '') : '';
  }
  function beat(what) {
    if (!CUR_JOB || CUR_JOB.gone) return Promise.resolve(null); if (BEATING && !what) return BEATING;
    var id = CUR_JOB.id, d = what || '', docs = BEATS++ % 6 === 5;
    return BEATING = api('GET', '/jobs/' + encodeURIComponent(id) + '/version?win=' + WIN + '&at=' + encodeURIComponent(myLine()) + '&front=' + (WV && WV.active() && !WV.quiet() ? 1 : BUSY ? 2 : 0) + (docs ? '&docs=1' : '') + (d ? '&do=' + d : '')).then(function (v) {
      BEATING = false; if (!CUR_JOB || CUR_JOB.id !== id) return null;
      if (OFF_AT) { lineUp(); saveNow(); }
      if (v.locked) { thrown(v.locked.name); return v; } knocked(v.knock);
      hold(v.people || []);
      if (v.version > CUR_JOB.version && !IS_SAVING) pull();
      if (v.wait && WISH) WISH_T = Date.now();
      if (v.docs) { if (DOCS_SIG && DOCS_SIG !== v.docs) api('GET', '/jobs/' + encodeURIComponent(id)).then(function (j) { if (CUR_JOB && CUR_JOB.id === id) { CUR_JOB.docs = j.docs; renderJobDocs(); } }, function () {}); DOCS_SIG = v.docs; }
      if (WV) {
        if (v.lead && !LEAD) { LEAD = true; startWord(v.version); } else if (!v.lead && LEAD) { LEAD = false; if (WV.active()) setView(false); WV.stop(); }
        else if (v.lead && !WV.running()) startWord(v.version);
        if (v.ask && !HANDING && !BUSY) handOver();
      }
      return v;
    }, function (e) { BEATING = false; if (!CUR_JOB || CUR_JOB.id !== id) return null; if (e.status === 404) gone(); else if (e.off) lineDown(e); return null; });
  }
  /* another window needs the Word file: everything typed goes in, then it gets it */
  function handOver() {
    if (WV && WV.active()) { if (!WV.quiet()) return; HANDING = true; setView(false).then(function () { HANDING = false; toast('Simplified View is back: a colleague needs the Word file'); handOver(); }, function () { HANDING = false; }); return; }
    HANDING = true; var end = function () { HANDING = false; if (!CUR_JOB || (WV && WV.active())) return; WV.stop(); LEAD = false; beat('give'); };
    Promise.race([WV.settle(), wait(9000)]).then(end, end);
  }
  /* this window needs the Word file itself: for Word View or a finished report */
  /* A window that takes the Word file over first gets what the others wrote. With an older page beside a newer Word file, its
     older lines would count as changed here and go over the newer ones */
  var STARTING = false;
  function startWord(ver) {
    if (STARTING) return; var id = CUR_JOB.id, go = function () { STARTING = false; if (CUR_JOB && CUR_JOB.id === id && !CUR_JOB.gone && LEAD && WV && !WV.running()) WV.start(); };
    if (!(ver > CUR_JOB.version)) { go(); return; } STARTING = true; pull().then(go, go);
  }
  function getLead() {
    if (LEAD) return Promise.resolve(); if (WISH) return WISH; var t0 = WISH_T = Date.now(), said = false;
    var go = function () { return beat('want').then(function (v) { if (LEAD) return null; if (v && v.busy) throw new Error(v.busy + ' is working in Word View. Ask ' + v.busy.split(' ')[0] + ' to go back to Simplified View first. After two minutes without typing it goes by itself.'); if (!v && Date.now() - t0 > 4000 || Date.now() - WISH_T > 40000) throw new Error('No connection to the Word file. Try again in a moment.'); if (!said && Date.now() - t0 > 900) { said = true; toast('Getting the Word file from the other window…', true); } return wait(800).then(go); }); };
    var end = function () { WISH = null; if (said && /^Getting the Word/.test($('#st-toast').textContent)) $('#st-toast').hidden = true; }; WISH = go(); WISH.then(end, end); return WISH;
  }
  /* the line somebody else is typing in is theirs for that moment. Marked with a style of its own, so nothing of it is saved in the text */
  var HELD = {}, heldCss = document.createElement('style'); document.head.appendChild(heldCss);
  function hold(l) {
    PEOPLE = l; var css = '', me = myLine(), n = {}, first = HELD; HELD = {}; // who was in the line first keeps it, also when the other one has put the cursor there
    l.forEach(function (x) {
      n[x.uid] = x; if (!x.at || (x.at === me && !first[x.at]) || !/^[\w]+$/.test(x.at)) return; HELD[x.at] = x.name;
      var sel = '#strata-root #page ' + (x.at[0] === 'w' ? '[data-wp="' + x.at.slice(1) + '"]:not([data-pid])' : '[data-pid="' + x.at + '"]'), nm = String(x.name).replace(/["\\\n<]/g, ' ');
      css += sel + '{position:relative;outline:1.5px solid #c98a12;outline-offset:3px;border-radius:2px}' + sel + '::after{content:"' + nm + ' is typing here";position:absolute;right:0;top:-17px;padding:0 6px;font:600 11px/16px system-ui,sans-serif;text-indent:0;color:#1b1400;background:#f0b429;border-radius:3px;pointer-events:none;z-index:4}';
    });
    if (heldCss.textContent !== css) heldCss.textContent = css;
    var b = $('#ws-people'); if (!b) return; var ks = Object.keys(n);
    b.hidden = !l.length; b.innerHTML = ks.slice(0, 5).map(function (k) { var x = n[k], t = x.name + (k === ME ? ' (another window)' : '') + (x.word ? ' is in Word View' : ' is in this job'); return '<span title="' + esc(t) + '" aria-label="' + esc(t) + '">' + esc(x.name.split(/\s+/).map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase()) + '</span>'; }).join('');
  }
  function heldBy(p) { return p && (HELD[p.dataset.pid] || HELD[p.dataset.wp != null && !p.dataset.pid ? 'w' + p.dataset.wp : '']); }
  pageEl.addEventListener('beforeinput', function (e) {
    if (!Object.keys(HELD).length) return; var who = '', rs = e.getTargetRanges ? Array.from(e.getTargetRanges()) : [], r = document.createRange();
    $$('p,h3', pageEl).some(function (p) { var h = heldBy(p); if (!h) return false; r.selectNodeContents(p); if (rs.some(function (g) { return r.comparePoint(g.startContainer, g.startOffset) <= 0 && r.comparePoint(g.endContainer, g.endOffset) >= 0; })) who = h; return !!who; });
    if (who) { e.preventDefault(); e.stopImmediatePropagation(); toast(who + ' is typing in this line. You can write here in a moment.'); }
  }, true);
  var POLLS = 0;
  function startPoll() { stopPoll(); BEATS = 0; var me = ++POLLS; (function go() { beat().then(function () { if (POLLS !== me || !CUR_JOB || CUR_JOB.gone) return; POLL_TIMER = setTimeout(go, OFF_AT ? 3000 : PEOPLE.length ? 1300 : 4000); }); })(); }
  function stopPoll() { POLLS++; clearTimeout(POLL_TIMER); POLL_TIMER = 0; }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && CUR_JOB && !$('#tab-workspace').hidden) beat(); });
  $('#ws-refresh').addEventListener('click', function () { var b = this, end = function () { b.disabled = false; b.textContent = 'Refresh'; }; TYPED = 0; b.disabled = true; b.textContent = 'Refreshing…'; saveNow().then(pull).then(function () { end(); toast(OFF_AT ? 'No connection. Try again when it is back' : 'Up to date'); }, end); });

  // Floating Documents popover (anchored cleanly below Documents button) + Inline Preview
  function previewDoc(d) {
    var url = API_BASE + '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/docs/' + encodeURIComponent(d.id) + '?inline=1';
    var name = d.filename || 'Document';
    var ext = name.split('.').pop().toLowerCase();
    if (/^(png|jpe?g|webp|gif|bmp|svg)$/.test(ext)) {
      openModal(name, '<img class="st-preview-img" src="' + esc(url) + '" alt="' + esc(name) + '">', true);
    } else if (ext === 'pdf') {
      openModal(name, '<iframe class="st-preview-pdf" src="' + esc(url) + '"></iframe>', true);
    } else if (/^(eml|txt|md|json|csv|log)$/.test(ext)) {
      openModal(name, '<p class="st-sub">Loading preview…</p>', true);
      fetch(url, { credentials: 'same-origin' }).then(function (r) { return ext === 'eml' ? r.arrayBuffer().then(function (b) { return new TextDecoder('latin1').decode(b); }) : r.text(); }).then(function (txt) {
        if (ext === 'eml' && window.StrataExtract) {
          return window.StrataExtract.mail(txt).then(function (m) {
            var h = function (n, t) { return t ? '<div><b>' + n + '</b> ' + esc(t) + '</div>' : ''; };
            $('#st-modal-body').innerHTML = '<div class="st-mail"><div class="st-mail-h">' + h('From', m.from) + h('To', m.to) + h('Sent', m.date) + h('Subject', m.subject) + (m.files.length ? h('Attached', m.files.join(', ')) : '') + '</div><div class="st-mail-b"></div></div>';
            var b = $('.st-mail-b', $('#st-modal-body')); if (m.html) b.innerHTML = m.html; else { b.style.whiteSpace = 'pre-wrap'; b.textContent = m.text; }
          });
        }
        $('#st-modal-body').innerHTML = '<pre class="st-preview-txt">' + esc(txt.slice(0, 60000)) + '</pre>';
      }, function () { $('#st-modal-body').innerHTML = '<p class="st-sub">Could not preview this file. Use Download instead.</p>'; });
    } else {
      window.open(url, '_blank', 'noopener');
    }
  }
  function renderJobDocs() {
    var docs = (CUR_JOB && CUR_JOB.docs) || [];
    $('#ws-docs-cnt').textContent = String(docs.length);
    if (!docs.length) { $('#ws-docs-list').innerHTML = '<p class="st-sub" style="margin:4px 0">No documents uploaded yet.</p>'; return; }
    $('#ws-docs-list').innerHTML = docs.map(function (d, i) {
      return '<div class="ws-doc-row">' +
        '<div class="ws-doc-meta">' +
          '<span class="ws-doc-name js-prev-doc" data-i="' + i + '" title="Click to preview ' + esc(d.filename) + '">' + esc(d.filename) + '</span>' +
          '<div class="ws-doc-sub"><span class="st-badge">' + esc(d.kind) + '</span>' + (d.from_card ? '<span class="st-badge ok" title="Kept in the Deck card\'s folder">Deck card</span>' : '') + '<span>' + fmtBytes(d.size_bytes) + '</span></div>' +
        '</div>' +
        '<div class="ws-doc-acts">' +
          '<button type="button" class="st-btn sm js-prev-doc" data-i="' + i + '" title="Preview">👁</button>' +
          '<a class="st-btn sm" href="' + esc(API_BASE + '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/docs/' + encodeURIComponent(d.id)) + '" title="Download">↓</a>' +
          '<button type="button" class="st-btn sm dan js-del-doc" data-id="' + esc(d.id) + '" title="Remove">✕</button>' +
        '</div></div>';
    }).join('');
    $$('.js-prev-doc', $('#ws-docs-list')).forEach(function (b) {
      b.addEventListener('click', function () {
        var d = docs[parseInt(b.dataset.i, 10)];
        if (d) previewDoc(d);
      });
    });
    $$('.js-del-doc', $('#ws-docs-list')).forEach(function (b) {
      b.addEventListener('click', function () {
        api('DELETE', '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/docs/' + encodeURIComponent(b.dataset.id)).then(function () {
          CUR_JOB.docs = (CUR_JOB.docs || []).filter(function (x) { return x.id !== b.dataset.id; }); renderJobDocs(); toast(/^card_/.test(b.dataset.id) ? 'Taken off the card. The file is kept in “_Removed from card”.' : 'File removed');
        });
      });
    });
  }
  function uploadFiles(fileList) {
    if (!CUR_JOB || !fileList || !fileList.length) return;
    var arr = Array.prototype.slice.call(fileList);
    var id = CUR_JOB.id, n = 0;
    arr.reduce(function (p, f) {
      return p.then(function () {
        var fd = new FormData(); fd.append('file', f); if (CUR_JOB && CUR_JOB.id === id) STAT.work('docs', arr.length > 1 ? 'Uploading file ' + (n + 1) + ' of ' + arr.length : 'Uploading the file', (f.name || 'Pasted file') + ' (' + fmtBytes(f.size) + ')');
        return api('POST', '/jobs/' + encodeURIComponent(id) + '/docs', fd).then(function (doc) { n++; if (!CUR_JOB || CUR_JOB.id !== id) return; CUR_JOB.docs = CUR_JOB.docs || []; CUR_JOB.docs.unshift(doc); });
      });
    }, Promise.resolve()).then(function () { STAT.end('docs'); renderJobDocs(); toast(arr.length === 1 ? 'File uploaded' : arr.length + ' files uploaded'); }, function (e) { renderJobDocs(); STAT.bad('docs', (n ? n + ' of ' + arr.length + ' files uploaded. ' : '') + '“' + ((arr[n] || {}).name || 'The file') + '” was not', e.message, function () { uploadFiles(arr.slice(n)); }); });
  }
  $('#ws-docs-btn').addEventListener('click', function (e) {
    e.stopPropagation();
    var dr = $('#ws-docs-drawer');
    if (!dr.hidden) { dr.hidden = true; return; }
    var r = this.getBoundingClientRect();
    dr.style.top = (r.bottom + 8) + 'px';
    dr.style.right = Math.max(12, window.innerWidth - r.right) + 'px';
    dr.hidden = false;
  });
  $('#ws-docs-close').addEventListener('click', function () { $('#ws-docs-drawer').hidden = true; });
  $('#ws-drop').addEventListener('click', function () { $('#ws-file-in').click(); });
  $('#ws-file-in').addEventListener('change', function () { uploadFiles(this.files); this.value = ''; });
  $('#ws-drop').addEventListener('dragover', function (e) { e.preventDefault(); this.classList.add('over'); });
  $('#ws-drop').addEventListener('dragleave', function () { this.classList.remove('over'); });
  $('#ws-drop').addEventListener('drop', function (e) { e.preventDefault(); this.classList.remove('over'); uploadFiles(e.dataTransfer.files); });
  document.addEventListener('paste', function (e) {
    if (!CUR_JOB || $('#tab-workspace').hidden) return;
    var drOpen = !$('#ws-docs-drawer').hidden;
    var active = document.activeElement;
    var inEditable = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || (active.closest && active.closest('.ed[contenteditable="true"]')));
    if (!drOpen && inEditable) return;
    var cd = e.clipboardData;
    if (!cd) return;
    var files = [];
    if (cd.items && cd.items.length) {
      for (var i = 0; i < cd.items.length; i++) {
        if (cd.items[i].kind === 'file') {
          var f = cd.items[i].getAsFile();
          if (f) {
            if (!f.name || /^image\.(png|jpe?g|webp|gif)$/i.test(f.name)) {
              var ext = (f.type && f.type.split('/')[1]) ? f.type.split('/')[1].replace('jpeg', 'jpg') : 'png';
              var d = new Date(), pad = function (n) { return String(n).padStart(2, '0'); };
              var stamp = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds());
              f = new File([f], 'pasted-' + stamp + '.' + ext, { type: f.type || 'image/png' });
            }
            files.push(f);
          }
        }
      }
    } else if (cd.files && cd.files.length) {
      files = Array.prototype.slice.call(cd.files);
    }
    if (!files.length) return;
    e.preventDefault();
    if (!drOpen && PH && PH.pasteAt(files)) return;
    if (!drOpen) {
      var r = $('#ws-docs-btn').getBoundingClientRect();
      $('#ws-docs-drawer').style.top = (r.bottom + 8) + 'px';
      $('#ws-docs-drawer').style.right = Math.max(12, window.innerWidth - r.right) + 'px';
      $('#ws-docs-drawer').hidden = false;
    }
    uploadFiles(files);
  });
  $('#ws-purge-docs').addEventListener('click', function () {
    if (!CUR_JOB) return;
    var mine = (CUR_JOB.docs || []).filter(function (d) { return !d.from_card; });
    if (!mine.length) { toast((CUR_JOB.docs || []).length ? 'These files belong to the Deck card, so they are never purged here.' : 'Nothing to purge.'); return; }
    if (!confirm('Purge all raw uploaded files in this job? Report text and hover pictures stay intact.' + (mine.length < CUR_JOB.docs.length ? ' Files on the Deck card are kept.' : ''))) return;
    api('POST', '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/purge', {}).then(function (r) {
      CUR_JOB.docs = (CUR_JOB.docs || []).filter(function (d) { return d.from_card; }); renderJobDocs(); toast('Purged ' + r.purged_count + ' files (' + fmtBytes(r.freed_bytes) + ' freed)');
    });
  });

  // Export dropdown (offline Strata style: Export Word + Save File options)
  function saveBlob(bytes, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
  }
  function wordName() {
    var no = CUR_JOB.fill && CUR_JOB.fill.f && CUR_JOB.fill.f.project_no && CUR_JOB.fill.f.project_no.v;
    return [no && no !== 'XInsertPRJX' ? ((CUR_TPL.firm && CUR_TPL.firm.prefix) || '') + no : '', CUR_JOB.address || CUR_JOB.id, CUR_TPL.label || 'Report'].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]+/g, ' ') + '.docx';
  }
  function finishWord(toCard) {
    $('#ws-status').textContent = toCard ? 'Saving to the card…' : 'Getting the Word file…';
    return WV.finish(toCard).then(function (r) {
      STAT.end('word');
      if (toCard) { toast(r.loose ? 'Saved in the card’s folder: ' + r.name + '. It shows on the card at the next change there.' : 'Saved on the Deck card: ' + r.name); var id = CUR_JOB.id; api('GET', '/jobs/' + encodeURIComponent(id)).then(function (j) { if (CUR_JOB && CUR_JOB.id === id) { CUR_JOB.docs = j.docs; renderJobDocs(); } }, function () {}); } else saveBlob(r, wordName());
      STAY = Date.now() + 4000; $('#ws-status').textContent = toCard ? 'On the card' : 'Word file downloaded'; if (!toCard) toast('Word file downloaded. Page numbers in the contents list are counted by the editor here; in Word, click the list and press F9 to count them again.');
      var l = WV.apart(), miss = PH ? PH.missing() : [];
      var gaps = miss.length ? '<p>This is still open:</p><ul>' + miss.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '';
      if (!l.length && gaps) openModal('Before you send it', gaps);
      if (l.length) openModal('Check these lines in the Word file', gaps + '<p>' + (l.length === 1 ? 'One line' : l.length + ' lines') + ' could not be matched with the Word file. Compare them before you send it:</p><ul>' + l.slice(0, 20).map(function (t) { return '<li>' + esc(t.slice(0, 220)) + '</li>'; }).join('') + '</ul>');
    }, function (e) { $('#ws-status').textContent = 'Not finished'; if ($('#tab-workspace').hidden) { STAT.end('word'); toast(e.message); return; } STAT.bad('word', toCard ? 'Not saved to the card' : 'No Word file was made', e.message, function () { whenWord(function () { return finishWord(toCard); }, toCard ? 'Saving to the card…' : 'Getting the Word file…'); }); });
  }
  /* the last look at the finished report: what Strata finds by itself, and what the assistant found */
  function whenWord(run, busy, bad) {
    if (STAT.busy('word') || BUSY) { var one = 'One moment, the Word file is already being made'; toast(one); if (bad) bad(one + '. Open this again when it is done.'); return; }
    $('#ws-status').textContent = busy; var bad0 = bad; bad = function (m) { if (bad0) { STAT.end('word'); bad0(m); } else STAT.bad('word', 'No Word file was made', m, function () { whenWord(run, busy); }); };
    STAT.work('word', busy.replace('…', ''), 'Saving your last changes.'); if (!LEAD) setTimeout(function () { if (!LEAD) STAT.step('word', 'Getting the Word file from the other window.'); }, 1200);
    allSaved(15000).then(function (ok) { if (!ok) throw new Error(OFF_WHY && OFF_WHY.out ? 'You are signed out, so the last changes are not in the report yet. Sign in in another tab and try again.' : 'There is no connection at the moment, so the last changes are not in the report yet. Try again when it is back.'); return getLead(); }).then(function () { BUSY++; var free1 = function () { BUSY = Math.max(0, BUSY - 1); }; setTimeout(free1, 420000); whenWord1(function () { var r = run(); (r && r.then ? r.then(free1, free1) : free1()); }, busy, function (m) { free1(); bad(m); }); }).catch(function (e) { showStatus(OFF_AT ? 'No connection' : 'Not finished'); bad(e.message); });
  }
  function whenWord1(run, busy, bad) {
    if (STARTING) { setTimeout(function () { if (CUR_JOB) whenWord1(run, busy, bad); }, 250); return; }
    WV.start(); $('#ws-status').textContent = busy; if (!WV.isReady()) STAT.step('word', 'Waiting until Word has opened.');
    var id = CUR_JOB.id, n = 0, t = setInterval(function () {
      if (!CUR_JOB || CUR_JOB.id !== id || !WV.running()) { clearInterval(t); STAT.end('word'); return; }
      if (WV.isReady()) { clearInterval(t); WV.sync().then(run); }
      else if (++n > 360 || (WV.failed() && n > 60)) { clearInterval(t); $('#ws-status').textContent = 'Not finished'; bad(WV.failed() || 'The Word file did not open in time. Try again.'); }
    }, 250);
  }
  /* click on a finding: the window closes and the line is shown */
  $('#st-modal-body').addEventListener('click', goFinding); $('#st-modal-body').addEventListener('keydown', function (e) { if (e.key === 'Enter') goFinding(e); });
  function goFinding(e) {
    var li = e.target.closest && e.target.closest('li.go'); if (!li) return; var id = li.dataset.pid || '', el = li.dataset.go ? $$(li.dataset.go, pageEl).filter(function (n) { return n.offsetParent; })[0] : id === 'cover' ? $('.cover .v.r', pageEl) || $('.cover', pageEl) : $('[data-pid="' + CSS.escape(id) + '"]', pageEl) || (WV && WV.find(id)); if (!el) { toast('This line is only in the Word file'); return; }
    $('#st-modal-close').click(); if (WV && WV.active()) setView(false); setTimeout(function () { el.scrollIntoView({ block: 'center' }); point(el.closest('p,h3,tr,.ttl') || el); }, 60);
  }
  function showReview() {
    var row = function (x) { return '<li class="' + (x.level === 'look' ? 'look' : 'fix') + (x.pid || x.go || x.where === 'Cover' ? ' go" tabindex="0" role="button" title="Go to this line" ' + (x.go ? 'data-go="' + esc(x.go) : 'data-pid="' + esc(x.pid || 'cover')) : '') + '">' + (x.where ? '<b>' + esc(x.where) + '</b> ' : '') + esc(x.what) + (x.fix ? '<small>' + esc(x.fix) + '</small>' : '') + '</li>'; };
    var part = function (t, l) { return l.length ? '<h4>' + t + '</h4><ul class="rv">' + l.map(row).join('') + '</ul>' : ''; };
    var both = function (l) { return part('Fix before sending', l.filter(function (x) { return x.level !== 'look'; })) + part('Worth a look', l.filter(function (x) { return x.level === 'look'; })); };
    openModal('Final review', '<p class="st-sub" id="rv-own">Reading the finished report…</p><div id="rv-ai"></div>', true);
    var c = CUR_JOB.state && CUR_JOB.state.check, say = 'Job ID: ' + CUR_JOB.id + ' — final review';
    $('#rv-ai').innerHTML = '<h3>Review by the Analysis Module</h3>' + (c && c.t ? '<p class="st-sub">' + new Date(c.t * 1000).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }) + (c.verdict ? '. <strong>' + esc(c.verdict) + '</strong>' : '') + '</p>' + (both(c.items || []) || '<p>Nothing stood out.</p>') : '') +
      '<p class="st-sub">Logic, photographs and layout are read by the Analysis Module. ' + (c && c.t ? 'For a new review, paste' : 'Paste') + ' this into the chat: <button type="button" class="st-btn sm" id="rv-copy">' + esc(say) + '</button></p>';
    $('#rv-copy').addEventListener('click', function () { navigator.clipboard.writeText(say).then(function () { toast('Copied for the chat'); }, function () {}); });
    whenWord(function () {
      return WV.finish('review').then(function (r) {
        STAT.end('word'); $('#ws-status').textContent = 'Synced'; var el = $('#rv-own'); if (!el) return;
        var gaps = (PH ? PH.missing() : []).filter(function (t) { return !/no picture|no caption|is not filled in$/.test(t); }).map(function (t) { var f = /^Figure\s*(\d+)/.exec(t); return { level: 'fix', where: /is not complete: |looks too short: /.test(t) ? 'Cover' : '', what: (f || /^The drawing/.test(t) ? 'No picture yet: ' : '') + t, go: f ? 'figure[data-fig="fig' + f[1] + '"]' : /^The drawing/.test(t) ? 'p.drawhere' : /is not complete: |looks too short: /.test(t) ? '.cover .v[data-f="' + (/^The job/.test(t) ? 'project_no' : /^The addr/.test(t) ? 'address' : 'client') + '"]' : '.ph-open' }; });
        el.outerHTML = '<h3>Checked by Strata</h3>' + (r.notes || []).map(function (t) { return '<p class="st-sub">' + esc(t) + '</p>'; }).join('') + (both(r.checks.concat(gaps)) || '<p>Nothing left over, missing or out of place.</p>');
      }, function (e) { STAT.end('word'); $('#ws-status').textContent = 'Not finished'; var el = $('#rv-own'); if (el) el.textContent = e.message; });
    }, 'Reading the finished report…', function (m) { var el = $('#rv-own'); if (el) el.textContent = m; });
  }
  function showChanges() {
    openModal('Changes written to the Word file', '<p class="st-sub">Saving what was typed…</p>', true);
    WV.changes().then(function (r) { $('#st-modal-body').innerHTML = (r.ok ? '' : '<p class="st-sub">The editor is still saving. Open this again in a few seconds for the last lines.</p>') + r.html; }, function (e) { $('#st-modal-body').innerHTML = '<p class="st-sub">' + esc(e.message) + '</p>'; });
  }
  function runExportWord() {
    if (WV && CUR_JOB) {
      // the job has its own Word file: once it is in step with the page, hand that one over
      whenWord(function () { return finishWord(false); }, 'Getting the Word file…');
      return;
    }
    if (!CUR_JOB || !CUR_TPL || !CUR_TPL.processed) { toast('Select a synced template first'); return; }
    $('#ws-status').textContent = 'Building Word file…';
    api('GET', '/templates/' + encodeURIComponent(CUR_TPL.slot_id) + '/source?job=' + encodeURIComponent(CUR_JOB.id), undefined, true).then(function (bytes) {
      var fname = (CUR_JOB.address || CUR_JOB.id) + ' - ' + (CUR_TPL.source_filename || 'Report.docx');
      return window.StrataWord.exportWord(bytes, fname, $('#page'), CUR_TPL.processed.wordmap, CUR_JOB.fill, CUR_JOB.state, CUR_TPL.firm);
    }).then(function (rep) {
      $('#ws-status').textContent = 'Exported .docx';
      openModal('Word File Exported', '<p>Downloaded to your device. All untouched text kept the exact template formatting.</p><ul>' +
        '<li>Document-wide placeholders replaced: ' + rep.span.filter(function (x) { return !x.skip && x.n; }).map(function (x) { return esc(x.sp.key) + ' (' + x.n + ')'; }).join(', ') + '</li>' +
        '<li>Lines changed: ' + rep.changed + ', added: ' + rep.added + ', deleted: ' + rep.deleted + '</li>' +
        '<li>Left-out sections removed: ' + rep.parts.length + '</li>' +
        '<li>Changed text is highlighted yellow for your review in Word.</li></ul>');
    }, function (e) { $('#ws-status').textContent = 'Export failed'; toast('Export Word failed: ' + e.message); });
  }
  $('#ws-export-btn').addEventListener('click', function (e) {
    e.stopPropagation();
    var m = $('#st-menu');
    m.innerHTML = '<div class="mh">Export Report</div>' +
      '<button type="button" id="m-exp-word"><strong>' + (WV ? 'Download Word file (.docx)' : 'Export Word (.docx)') + '</strong></button>' +
      (WV && CUR_JOB.card_id ? '<button type="button" id="m-exp-card">Save Word file to the Deck card</button>' : '') +
      (WV ? '<button type="button" id="m-exp-review">Final review</button>' : '') +
      (WV ? '<button type="button" id="m-exp-log">See every change</button><button type="button" id="m-exp-new">Start again from the template…</button>' : '') +
      '<div class="mh">Offline Save File</div>' +
      '<button type="button" id="m-exp-save">Export Save (.save.json)</button>' +
      '<button type="button" id="m-imp-save">Load Save (.save.json)</button>';
    var r = this.getBoundingClientRect();
    m.style.left = Math.max(12, r.right - 220) + 'px'; m.style.top = (r.bottom + 6) + 'px'; m.hidden = false;
    $('#m-exp-word', m).addEventListener('click', function () { m.hidden = true; runExportWord(); });
    if ($('#m-exp-card', m)) $('#m-exp-card', m).addEventListener('click', function () { m.hidden = true; whenWord(function () { return finishWord(true); }, 'Saving to the card…'); });
    if ($('#m-exp-review', m)) $('#m-exp-review', m).addEventListener('click', function () { m.hidden = true; showReview(); });
    if ($('#m-exp-log', m)) $('#m-exp-log', m).addEventListener('click', function () { m.hidden = true; whenWord(showChanges, 'Reading the changes…'); });
    if ($('#m-exp-new', m)) $('#m-exp-new', m).addEventListener('click', function () {
      m.hidden = true;
      if (confirm('Make this job’s Word file again from the firm’s template? Wording, values, pictures and marks shown in Strata carry over. Formatting and anything else added only in Word do not.')) getLead().then(function () { return WV.reset(); }).catch(function (e) { toast(e.message); });
    });
    $('#m-exp-save', m).addEventListener('click', function () {
      m.hidden = true;
      var save = Object.assign({ strata_save: 1, slot: CUR_JOB.slot_id, blocks: CUR_JOB.blocks, state: CUR_JOB.state }, CUR_JOB.fill || {});
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' }));
      a.download = (CUR_JOB.address || CUR_JOB.id) + '.save.json'; a.click();
    });
    $('#m-imp-save', m).addEventListener('click', function () {
      m.hidden = true;
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,.save.json';
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0]; if (!f) return;
        f.text().then(function (t) {
          api('PATCH', '/jobs/' + encodeURIComponent(CUR_JOB.id), { patch: JSON.parse(t), updated_by: 'Save File Import' }).then(function (u) {
            CUR_JOB = u; NEW_F = {}; known(u, true); REMOTE = true; renderWorkspace(false); toast('Save File loaded');
          });
        }).catch(function () { toast('Invalid .save.json file'); });
      });
      inp.click();
    });
  });

  // ---- Simplified View on top, Word View underneath ----
  var LAYERS = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>';
  var mainEl = $('.st-main'), peek = $('#ws-peek'), swapping = false;
  /* the Word layer covers exactly the space below the top bar, so nothing moves when it comes forward */
  function fitWord() {
    var box = $('#ws-word'), m = mainEl.getBoundingClientRect(), top = Math.round($('.ws-bar').getBoundingClientRect().bottom + 6);
    if ($('#tab-workspace').hidden) return;
    box.style.top = top + 'px'; box.style.left = Math.round(m.left) + 'px'; box.style.width = Math.round(mainEl.clientWidth) + 'px'; box.style.height = Math.max(300, Math.round(m.bottom - top)) + 'px';
    peek.style.right = Math.round(window.innerWidth - m.left - mainEl.clientWidth + 26) + 'px';
  }
  /* where the work is: the line being typed in, or the line about a third of the way down */
  function lineHere() {
    var top = $('.ws-bar').getBoundingClientRect().bottom, end = window.innerHeight, sel = window.getSelection(), n = sel && sel.anchorNode;
    n = n && (n.nodeType === 1 ? n : n.parentElement); n = n && n.closest('#page .ed p, #page .ed h3');
    var seen = function (r) { return r.height > 0 && r.bottom > top + 10 && r.top < end - 40; };
    if (n && seen(n.getBoundingClientRect())) return { el: n, top: Math.max(top, n.getBoundingClientRect().top) };
    var cov = $('.cover', pageEl).getBoundingClientRect(); if (cov.bottom > top + (end - top) * 0.4) return { first: true, top: top };
    var want = top + (end - top) * 0.3, best = null, gap = 1e9;
    // a picture in the middle of the screen is what is being looked at
    var fig = $$('.sec:not(.off):not(.hid) figure.fig', pageEl).filter(function (f) { var r = $('.stage', f).getBoundingClientRect(), mid = (top + end) / 2; return r.top < mid && r.bottom > mid; })[0];
    if (fig) return { fig: fig.dataset.wp, el: fig, top: Math.min(end - 60, $('.stage', fig).getBoundingClientRect().bottom - 20) };
    $$('.sec:not(.off):not(.hid) .ed p, .sec:not(.off):not(.hid) .ed h3', pageEl).forEach(function (p) { var r = p.getBoundingClientRect(); if (!seen(r)) return; var g = r.top <= want && r.bottom >= want ? 0 : Math.min(Math.abs(r.top - want), Math.abs(r.bottom - want)); if (g < gap) { gap = g; best = { el: p, top: Math.max(top, r.top) }; } });
    if (best) return best;
    var sec = $$('.sec', pageEl).filter(function (x) { return seen(x.getBoundingClientRect()); })[0];
    return sec ? { el: sec, top: want } : { first: true, top: top };
  }
  function setView(word) {
    if (!WV || swapping || word === WV.active()) return Promise.resolve();
    closeCard(); $('#st-fmtbar').hidden = true;
    if (word) {
      var at = lineHere(); fitWord(); WV.show(at); root.classList.add('st-word');
    }
    var end = function () {
      peek.classList.toggle('on', word); peek.innerHTML = LAYERS + '<span>' + (word ? 'Simplified View' : 'Word View') + '</span>';
      peek.title = word ? 'Back to Simplified View, at this line' : 'See this place in the Word file'; peek.setAttribute('aria-label', peek.title); peek.setAttribute('aria-pressed', String(word));
      updateUndoBtns();
    };
    if (word) { end(); return Promise.resolve(); }
    swapping = true;
    return WV.hide().then(function (l) {
      swapping = false; root.classList.remove('st-word'); end();
      if (l && l.el) {
        var p = l.el, box = p.closest('.sec.hid, .blk.hid'); if (box) p = $('.hd, .bar', box) || p;
        var r = p.getBoundingClientRect(), bar = $('.ws-bar').getBoundingClientRect().bottom, want = Math.min(Math.max(l.top === null ? bar + 40 : l.top, bar + 14), window.innerHeight - 90);
        mainEl.scrollTop += r.top - want;
        point(p);
      }
    });
  }
  if (WORD_ON && window.StrataWordView) {
    WV = window.StrataWordView({
      $: $, $$: $$, page: pageEl, esc: esc, api: api, toast: toast,
      job: function () { return CUR_JOB; }, tpl: function () { return CUR_TPL; },
      scheduleSave: function () { FROM_WV = true; try { scheduleSave(); } finally { FROM_WV = false; } }, saveNow: saveNow, allSaved: allSaved, offline: function () { return !!OFF_AT; },
      status: function (t) { if (!BUSY && Date.now() >= STAY && !IS_SAVING && !OFF_AT && !(/^(Synced|Saved)$/.test(t) && unsaved())) $('#ws-status').textContent = t; },
      showHoverCard: function (v) { if (!isCardZooming()) { clearTimeout(cardHideT); showHoverCard(v); } }, closeCard: closeCard, scheduleCardHide: scheduleCardHide,
      closeMenus: function () { $('#st-menu').hidden = true; $('#ws-docs-drawer').hidden = true; },
      updateCounts: updateCounts, choices: choicesFor, copySection: copySectionRich,
      setFill: function (k, f) { CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {}; CUR_JOB.fill.f[k] = f; NEW_F[k] = f; },
      step: function (t) { STAT.step('word', t); }, photoRows: function (idOf) { return PH ? PH.rows(idOf) : []; }, ownPics: function (idOf, headOf) { return PH ? PH.ownPics(idOf, headOf) : []; }, titles: titles, setTitle: setTitle,
      setAddress: function (a) { CUR_JOB.address = a; $('#ws-addr').value = a; },
      barFor: function (p) {
        var ik = itemKind(p); if (!ik) return false; // Word has its own copying
        padd.hidden = false; pdel.hidden = false; pcopy.hidden = true; ppic.hidden = true; pcopy._p = p; pcopy._ik = ik; pbar.hidden = false; return true;
      }
    });
    WV.warm(root.dataset.wordUrl || '');
    peek.innerHTML = LAYERS + '<span>Word View</span>'; peek.hidden = false;
    peek.addEventListener('click', function () { if (WV.active()) { setView(false); return; } getLead().then(function () { return setView(true); }, function (e) { toast(e.message); }); });
    fitWord(); window.addEventListener('resize', fitWord);
    if (window.ResizeObserver) { var ro = new ResizeObserver(fitWord); ro.observe(mainEl); ro.observe($('.ws-bar')); }
    window.StrataDebug = function () { return Object.assign(WV.debug(), { unsaved: unsaved(), saving: IS_SAVING, off: !!OFF_AT, lead: LEAD, people: PEOPLE.length, held: Object.keys(HELD), version: CUR_JOB && CUR_JOB.version, open: changedIn('state') }); };
  }

  // how much of the top the bar takes: it wraps onto two lines in a narrow window
  function barHeight() { var b = $('.ws-bar').getBoundingClientRect(); if (b.height) root.style.setProperty('--barh', Math.round(b.bottom - $('.st-main').getBoundingClientRect().top) + 'px'); }
  if (window.ResizeObserver) new ResizeObserver(barHeight).observe($('.ws-bar'));
  if (window.StrataExtract) window.StrataExtract.setBase((window.OC && OC.filePath ? OC.filePath('strata', 'js', 'vendor/') : '/custom_apps/strata/js/vendor/'));
  window.StrataObsDebug = function () { return PH && PH.debug(); };
  if (window.StrataPhotos) PH = window.StrataPhotos({
    drawMark: function (L, W, k) { return drawMark(L, W, k, (CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.wordmap && CUR_TPL.processed.wordmap.gshape) || {}); },
    $: $, $$: $$, page: pageEl, root: root, esc: esc, api: api, base: API_BASE, toast: toast, clean: cleanText, text: function (p) { return window.StrataWord.pageText(p); },
    job: function () { return CUR_JOB; }, pushUndo: pushUndo, save: scheduleSave, redraw: function () { initFigures(pageEl); PH.render(); },
    fresh: function () { return Promise.race([saveNow().then(pull), wait(OFF_AT ? 0 : 6000)]).catch(function () {}); }, forget: function (ps) { if (WV) WV.forget(ps); }
  });

  // ---- Personal API Tokens ----
  function loadTokens() {
    api('GET', '/tokens').then(function (res) {
      var list = res.tokens || [];
      if (!list.length) { $('#tok-list').innerHTML = '<p class="st-sub">No API tokens created yet.</p>'; return; }
      $('#tok-list').innerHTML = '<table class="st-tbl"><thead><tr><th>Label</th><th>Created</th><th>Last Used</th><th></th></tr></thead><tbody>' +
        list.map(function (t) {
          return '<tr><td><strong>' + esc(t.label) + '</strong></td><td>' + fmtTime(t.created_at) + '</td><td>' + fmtTime(t.last_used_at) + '</td>' +
            '<td><button type="button" class="st-btn sm dan js-rev-tok" data-id="' + esc(t.id) + '">Revoke</button></td></tr>';
        }).join('') + '</tbody></table>';
      $$('.js-rev-tok', $('#tok-list')).forEach(function (b) {
        b.addEventListener('click', function () {
          api('DELETE', '/tokens/' + encodeURIComponent(b.dataset.id)).then(function () {
            var to = $('#tok-once'); if (to) { to.hidden = true; to.innerHTML = ''; }
            toast('Token revoked'); loadTokens();
          });
        });
      });
    });
  }
  $('#tok-create').addEventListener('click', function () {
    api('POST', '/tokens', { label: $('#tok-label').value.trim() || 'Strata MCP & API Token' }).then(function (res) {
      $('#tok-label').value = '';
      var mcpUrl = window.location.origin + API_BASE + '/mcp?token=' + res.token;
      var agyMcp = JSON.stringify({
        mcpServers: {
          strata: {
            serverUrl: window.location.origin + API_BASE + '/mcp',
            headers: { Authorization: 'Bearer ' + res.token }
          }
        }
      }, null, 2);
      var psCmd = "'" + JSON.stringify({ url: window.location.origin, token: res.token }) + "' | Set-Content \"$env:USERPROFILE\\.strata.json\" -Encoding UTF8";
      var box = $('#tok-once');
      box.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<strong>1. MCP Connector URL <span class="st-sub" style="font-weight:400">(Claude Web/Desktop &amp; ChatGPT Connectors — paste into Add Custom Connector; shown once)</span></strong>' +
          '<button type="button" class="st-btn sm pri" id="tok-copy-mcp">Copy MCP URL</button>' +
        '</div>' +
        '<code>' + esc(mcpUrl) + '</code>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px">' +
          '<strong>2. Antigravity MCP Config <span class="st-sub" style="font-weight:400">(add inside %USERPROFILE%\\.gemini\\config\\mcp_config.json)</span></strong>' +
          '<button type="button" class="st-btn sm" id="tok-copy-agy">Copy Antigravity MCP</button>' +
        '</div>' +
        '<code>' + esc(agyMcp) + '</code>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px">' +
          '<strong>3. Local CLI Setup <span class="st-sub" style="font-weight:400">(optional — paste into PowerShell if using local snap_pdf.py / strata_client.py)</span></strong>' +
          '<button type="button" class="st-btn sm" id="tok-copy-cmd">Copy PowerShell</button>' +
        '</div>' +
        '<code>' + esc(psCmd) + '</code>';
      box.hidden = false;
      $('#tok-copy-mcp', box).addEventListener('click', function () { copyStr(mcpUrl, 'MCP Connector URL copied'); });
      $('#tok-copy-agy', box).addEventListener('click', function () { copyStr(agyMcp, 'Antigravity MCP JSON copied'); });
      $('#tok-copy-cmd', box).addEventListener('click', function () { copyStr(psCmd, 'PowerShell command copied'); });
      loadTokens();
    }, function (e) { toast(e.message); });
  });

  // ---- Admin Views ----
  var uploadTargetSlot = '';
  function loadAdminTemplates() {
    if (!IS_ADMIN) return;
    loadTemplates(true).then(function (list) {
      if (!list.length) { $('#adm-tpl-list').innerHTML = '<p class="st-sub">No templates installed yet.</p>'; return; }
      $('#adm-tpl-list').innerHTML = '<table class="st-tbl"><thead><tr><th>Template</th><th>Synced</th><th>Source Word (.docx)</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
        list.map(function (t) {
          return '<tr><td><strong>' + esc(t.label) + '</strong><br><small class="st-sub">' + esc(t.slot_id) + '</small></td><td>' + esc(t.synced_date || '—') + '</td>' +
            '<td>' + (t.has_source ? esc(t.source_filename) : '<span class="st-sub">None uploaded</span>') + '</td>' +
            '<td><span class="st-badge ' + (t.has_source ? 'ok' : 'bad') + '">' + (t.has_source ? 'Source Ready' : 'Missing .docx') + '</span></td>' +
            '<td class="st-row"><button type="button" class="st-btn sm js-up-src" data-slot="' + esc(t.slot_id) + '">' + (t.has_source ? 'Replace .docx' : 'Upload .docx') + '</button>' +
            '<button type="button" class="st-btn sm dan js-del-tpl" data-slot="' + esc(t.slot_id) + '">Delete</button></td></tr>';
        }).join('') + '</tbody></table>';
      $$('.js-up-src', $('#adm-tpl-list')).forEach(function (b) { b.addEventListener('click', function () { uploadTargetSlot = b.dataset.slot; $('#adm-src-in').click(); }); });
      $$('.js-del-tpl', $('#adm-tpl-list')).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('Delete template ' + b.dataset.slot + '?')) return;
          api('DELETE', '/admin/templates/' + encodeURIComponent(b.dataset.slot)).then(function () { toast('Template deleted'); loadAdminTemplates(); });
        });
      });
    });
  }
  if (IS_ADMIN) {
    $('#adm-add-proc').addEventListener('click', function () { $('#adm-proc-in').click(); });
    $('#adm-proc-in').addEventListener('change', function () {
      var f = this.files && this.files[0]; this.value = ''; if (!f) return;
      var fd = new FormData(); fd.append('file', f);
      STAT.work('admin', 'Uploading the processed template', f.name + ' (' + fmtBytes(f.size) + ')'); api('POST', '/admin/templates', fd).then(function () { STAT.end('admin'); toast('Processed Template uploaded'); loadAdminTemplates(); }, function (e) { STAT.bad('admin', 'The template was not uploaded', e.message); });
    });
    $('#adm-src-in').addEventListener('change', function () {
      var f = this.files && this.files[0]; this.value = ''; if (!f || !uploadTargetSlot) return;
      var fd = new FormData(); fd.append('file', f);
      STAT.work('admin', 'Uploading the Word template', f.name + ' (' + fmtBytes(f.size) + ')'); api('POST', '/admin/templates/' + encodeURIComponent(uploadTargetSlot) + '/source', fd).then(function () { STAT.end('admin'); toast('Source Template (.docx) uploaded'); loadAdminTemplates(); }, function (e) { STAT.bad('admin', 'The template was not uploaded', e.message); });
    });
  }

  function loadAdminDownloads() {
    if (!IS_ADMIN) return;
    api('GET', '/admin/downloads').then(function (res) {
      var files = res.files || [];
      if (!files.length) { $('#adm-dl-list').innerHTML = '<p class="st-sub">No skill zips or offline files uploaded yet.</p>'; return; }
      $('#adm-dl-list').innerHTML = '<table class="st-tbl"><thead><tr><th>File</th><th>Version</th><th>Size</th><th>Updated</th><th>Actions</th></tr></thead><tbody>' +
        files.map(function (f) {
          var ver = f.version && f.version !== '—' ? '<span class="st-badge ok">' + esc(f.version) + '</span>' : '<span class="st-sub">—</span>';
          return '<tr><td><strong>' + esc(f.name) + '</strong></td><td>' + ver + '</td><td>' + fmtBytes(f.size) + '</td><td>' + fmtTime(f.mtime) + '</td>' +
            '<td class="st-row"><a class="st-btn sm pri" href="' + esc(API_BASE + '/admin/downloads/' + encodeURIComponent(f.name)) + '">Download</a>' +
            '<button type="button" class="st-btn sm dan js-del-dl" data-name="' + esc(f.name) + '">Delete</button></td></tr>';
        }).join('') + '</tbody></table>';
      $$('.js-del-dl', $('#adm-dl-list')).forEach(function (b) {
        b.addEventListener('click', function () { api('DELETE', '/admin/downloads/' + encodeURIComponent(b.dataset.name)).then(function () { toast('Deleted'); loadAdminDownloads(); }); });
      });
    });
  }
  if (IS_ADMIN) {
    $('#adm-add-dl').addEventListener('click', function () { $('#adm-dl-in').click(); });
    $('#adm-dl-in').addEventListener('change', function () {
      var arr = Array.prototype.slice.call(this.files || []); this.value = '';
      arr.reduce(function (p, f, i) { return p.then(function () { STAT.work('admin', 'Uploading file ' + (i + 1) + ' of ' + arr.length, f.name + ' (' + fmtBytes(f.size) + ')'); var fd = new FormData(); fd.append('file', f); return api('POST', '/admin/downloads', fd); }); }, Promise.resolve())
        .then(function () { STAT.end('admin'); toast('Uploaded ' + arr.length + ' file(s)'); loadAdminDownloads(); }, function (e) { STAT.bad('admin', 'Not every file was uploaded', e.message); loadAdminDownloads(); });
    });
  }

  function drawWord(p) {
    $('#adm-word-state').textContent = 'Checking…'; $('#adm-word-state').className = 'st-badge';
    p.then(function (r) {
      $('#adm-word-url').value = r.url || ''; $('#adm-word-inside').value = r.inside || ''; $('#adm-word-self').value = r.self || '';
      $('#adm-word-secret').value = ''; $('#adm-word-secret').placeholder = r.has_secret ? 'Saved. Type to replace it.' : 'Shared key';
      var ok = /^ok/.test(r.check || ''); $('#adm-word-state').textContent = ok ? 'Working (version ' + r.check.slice(3) + ')' : (r.check || 'Not set up'); $('#adm-word-state').className = 'st-badge ' + (ok ? 'ok' : 'bad');
    }, function (e) { toast(e.message); });
  }
  if (IS_ADMIN) $('#adm-word-save').addEventListener('click', function () {
    drawWord(api('PUT', '/admin/word', { url: $('#adm-word-url').value, inside: $('#adm-word-inside').value, self: $('#adm-word-self').value, secret: $('#adm-word-secret').value }));
  });

  function loadAdminSettings() {
    if (!IS_ADMIN) return;
    api('GET', '/admin/access').then(function (res) {
      var cfg = res.config || {}, dir = res.directory || {};
      $('#adm-allow-all').checked = !!cfg.allow_all; $('#adm-one').checked = !!cfg.one_person;
      $('#adm-clients').value = (cfg.client_names || []).join('\n');
      $('#adm-users').innerHTML = (dir.users || []).map(function (u) {
        var chk = u.is_admin || (cfg.allowed_users || []).indexOf(u.uid) >= 0;
        return '<label class="st-check"><input type="checkbox" class="js-au" value="' + esc(u.uid) + '"' + (chk ? ' checked' : '') + (u.is_admin ? ' disabled' : '') + '> ' + esc(u.display_name) + ' (' + esc(u.uid) + ')' + (u.is_admin ? ' — Admin' : '') + '</label>';
      }).join('');
      $('#adm-groups').innerHTML = (dir.groups || []).map(function (g) {
        var chk = (cfg.allowed_groups || []).indexOf(g.gid) >= 0;
        return '<label class="st-check"><input type="checkbox" class="js-ag" value="' + esc(g.gid) + '"' + (chk ? ' checked' : '') + '> ' + esc(g.display_name) + '</label>';
      }).join('');
    });
    drawWord(api('GET', '/admin/word'));
    api('GET', '/admin/purge').then(function (res) {
      $('#adm-storage-summary').innerHTML = '<span class="st-badge">Total uploads: ' + res.total_docs + ' files (' + fmtBytes(res.total_bytes) + ')</span>';
      var jobs = (res.jobs || []).filter(function (j) { return j.doc_count > 0; });
      if (!jobs.length) { $('#adm-storage-jobs').innerHTML = '<p class="st-sub">No uploaded files currently stored across jobs.</p>'; return; }
      $('#adm-storage-jobs').innerHTML = '<table class="st-tbl"><thead><tr><th></th><th>Job</th><th>Uploads</th><th>Last Updated</th></tr></thead><tbody>' +
        jobs.map(function (j) {
          return '<tr><td><input type="checkbox" class="js-pj" value="' + esc(j.id) + '"></td><td>' + esc(j.id) + ' · ' + esc(j.address || 'Draft') + '</td><td>' + j.doc_count + ' (' + fmtBytes(j.upload_bytes) + ')</td><td>' + fmtTime(j.updated_at) + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
  }
  if (IS_ADMIN) {
    $('#adm-save-access').addEventListener('click', function () {
      var users = $$('.js-au:checked').filter(function (c) { return !c.disabled; }).map(function (c) { return c.value; });
      var groups = $$('.js-ag:checked').map(function (c) { return c.value; });
      api('PUT', '/admin/access', { allow_all: $('#adm-allow-all').checked, allowed_users: users, allowed_groups: groups }).then(function () { toast('Access rules saved'); }, function (e) { toast(e.message); });
    });
    $('#adm-one').addEventListener('change', function () {
      var c = this, want = c.checked; c.disabled = true;
      api('PUT', '/admin/access', { one_person: want }).then(function (r) { c.disabled = false; c.checked = !!r.one_person; toast(r.one_person ? 'One person at a time from now on' : 'Several people can work in one job now'); }, function (e) { c.disabled = false; c.checked = !want; toast(e.message); });
    });
    $('#adm-save-clients').addEventListener('click', function () {
      api('PUT', '/admin/access', { client_names: $('#adm-clients').value.split('\n') }).then(function (r) { $('#adm-clients').value = r.client_names.join('\n'); toast('Client names saved'); }, function (e) { toast(e.message); });
    });
    $('#adm-purge-old').addEventListener('click', function () {
      var days = parseInt($('#adm-purge-days').value || '0', 10);
      if (!confirm('Purge raw uploads across jobs older than ' + days + ' days?')) return;
      api('POST', '/admin/purge', { older_than_days: days }).then(function (r) { toast('Purged ' + r.purged_count + ' files across ' + r.affected_jobs + ' jobs (' + fmtBytes(r.freed_bytes) + ' freed)'); loadAdminSettings(); });
    });
    $('#adm-purge-sel').addEventListener('click', function () {
      var ids = $$('.js-pj:checked').map(function (c) { return c.value; });
      if (!ids.length) { toast('Select at least one job'); return; }
      if (!confirm('Purge raw uploads from ' + ids.length + ' selected job(s)?')) return;
      api('POST', '/admin/purge', { job_ids: ids }).then(function (r) { toast('Purged ' + r.purged_count + ' files (' + fmtBytes(r.freed_bytes) + ' freed)'); loadAdminSettings(); });
    });
  }

  // ---- Boot ----
  var INITIAL_CARD = root.dataset.initialCard || '0';
  function boot() {
    if (INITIAL_JOB) { openJob(INITIAL_JOB); return; }
    loadJobs();
    if (DECK && INITIAL_CARD !== '0') njConfirm(INITIAL_CARD);
  }
  loadTemplates(false).then(boot, boot);
})();
