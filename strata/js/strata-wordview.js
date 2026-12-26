/* Strata Word View: the real Word file, loaded underneath the Simplified View and kept in step with it, paragraph by
   paragraph, using each paragraph's own id. Simplified View is where the work happens and holds the features (sources,
   options, choices, counters). Showing the Word layer only brings it to the front, at the same line. */
(function (global) {
  'use strict';
  var SW = global.StrataWord;

  function norm(s) { return String(s || '').replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b\u00ad]/g, '').replace(/\u2011/g, '-').replace(/[ \t]+/g, ' ').trim(); }
  function hash(s) { s = norm(s); var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }

  global.StrataWordView = function (A) {
    var $ = A.$, $$ = A.$$, page = A.page, esc = A.esc;
    var box = $('#ws-word'), stage = $('#ww-stage'), cover = $('#ww-cover'), bar = $('#pbar');
    var on = false, front = false, ready = false, editor = null, frame = null, src = null, origin = '', key = '', holder = null, seq = 0;
    var next = null, touched = 0; // the copy being made ready behind the one in use
    var META = null, DOC = null, seen = {}, ignore = {}, missing = {}, dels = {}, copyNo = 0, syncing = false, again = false, justStarted = false;
    var backTo = '', openSig = '', viewOff = {}, nextOff = [], askOff = [], waits = {}, asks = 0, caret = null, menuEls = {}, opening = 0, wantGo = null, reopenT = 0, lastErr = '';

    // ---- reading the page ----
    function tagOf(v) {
      if (v.dataset.f) return 'st:f:' + v.dataset.f;
      if (v.dataset.opt) return 'st:o:' + v.dataset.opt + ':' + (v.dataset.v || '');
      if (v.getAttribute('data-c')) return 'st:c:';
      return 'st:v:';
    }
    function isMark(c) { return c.classList.contains('v') || c.hasAttribute('data-c') || c.hasAttribute('data-opt'); }
    function colOf(v) { return !v || !v.classList.contains('v') ? '' : v.classList.contains('g') ? 'g' : v.classList.contains('o') ? 'o' : 'r'; }
    /* a paragraph as pieces: [label, text, colour, formatting, element, text nodes] */
    function pieces(p) {
      var out = [];
      (function walk(x, v, f) {
        for (var c = x.firstChild; c; c = c.nextSibling) {
          if (c.nodeType === 3) add(v, f, c.nodeValue, c);
          else if (c.nodeType === 1) {
            if (SW.skipEl(c)) continue;
            if (c.tagName === 'BR') { if (c.nextSibling || c.previousSibling) add(v, f, '\n', c); continue; }
            var g = f;
            if (/^(B|STRONG)$/.test(c.tagName) && g.indexOf('b') < 0) g += 'b';
            if (/^(I|EM)$/.test(c.tagName) && g.indexOf('i') < 0) g += 'i';
            if (c.tagName === 'U' && g.indexOf('u') < 0) g += 'u';
            if ((c.tagName === 'MARK' || (c.style && c.style.backgroundColor && !/transparent|inherit|initial/.test(c.style.backgroundColor))) && g.indexOf('h') < 0) g += 'h';
            if (c.tagName === 'FONT' && /^#?ff0000$|^red$/i.test(c.getAttribute('color') || '') && g.indexOf('r') < 0) g += 'r';
            if (c.tagName === 'FONT' && c.getAttribute('size')) g = g.replace(/s\d/, '') + (c.getAttribute('size') === '3' ? '' : 's' + c.getAttribute('size'));
            walk(c, isMark(c) ? c : v, g);
          }
        }
      })(p, null, '');
      function add(v, f, t, n) {
        if (!t) return;
        t = t.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\u200b/g, '');
        var l = out[out.length - 1];
        if (l && l[4] === v && l[3] === f) { l[1] += t; l[5].push(n); } else out.push([v ? tagOf(v) : '', t, colOf(v), f, v, [n]]);
      }
      return out;
    }
    function segs(p) {
      var o = pieces(p).map(function (x) { return [x[0], x[1], x[2], x[3]]; });
      if (o.length) { o[0][1] = o[0][1].replace(/^\s+/, ''); var z = o[o.length - 1]; if (!z[0]) z[1] = z[1].replace(/\s+$/, ''); }
      return o.filter(function (x) { return x[1]; });
    }
    function clsOf(p) { return p.tagName === 'H3' ? 'h3' : (String(p.className).split(' ').filter(function (c) { return /^(n|n2|n3|u|bl|al|q|sb|li|c|cap|mk)$/.test(c); })[0] || 'u'); }
    function blockOf(p) { var e = p.closest('.ed[data-k]'); return e ? e.dataset.k : ''; }
    /* left out on the page, or not in the copy that is open (it comes in when the copy is made again) */
    function offIn(n) { if (n.closest('.sec.off,.blk.off')) return true; var b = n.closest('.blk'), s = n.closest('.sec'); return !!((b && viewOff[b.dataset.id]) || (s && viewOff[s.dataset.id])); }
    /* every paragraph the page shows, in order; gives each one its id */
    function pageParas() {
      var used = {}, out = [];
      $$('.cover table.rev p, .sec .ed p, .sec .ed h3', page).forEach(function (p) {
        if (p.classList.contains('cut') || p.closest('.cut') || p.hasAttribute('data-keep') || (p.closest('table.rev') && $('.fld', p))) return;
        var id = p.dataset.pid || (p.dataset.wp != null ? META.wp[p.dataset.wp] : '') || '';
        if (id && used[id]) { id = ''; p.removeAttribute('data-pid'); p.removeAttribute('data-wp'); }
        if (id) used[id] = 1;
        out.push({ el: p, id: id, off: offIn(p), k: blockOf(p) });
      });
      return out;
    }
    function spansNow() {
      var o = {};
      pageParas().forEach(function (x) {
        if (!x.id) return;
        var at = 0, l = [];
        pieces(x.el).forEach(function (s) { if (s[0]) l.push([at, s[1], s[0], s[2]]); at += Array.from(s[1]).length; });
        if (l.length) o[x.id] = l;
      });
      // cover, headers and footers: remembered from last time, with today's colours
      Object.keys(META.spans || {}).forEach(function (id) {
        if (o[id]) return;
        o[id] = META.spans[id].map(function (s) { return [s[0], s[1], s[2], colourOf(s[2]) || 'g']; });
      });
      return o;
    }
    function colourOf(tag) { if (tag.indexOf('st:f:') !== 0) return ''; var v = page.querySelector('.v[data-f="' + CSS.escape(tag.slice(5)) + '"]'); return colOf(v); }

    // ---- talking to the editor ----
    function ask(what, a) {
      return new Promise(function (ok, no) {
        if (!src) { no(new Error('The editor is not open')); return; }
        if (what === 'go' && frame && front) try { frame.focus(); frame.contentWindow.focus(); } catch (e) {}
        var ms = 25000 + (DOC && DOC.o ? DOC.o.length * 50 : 0); // a report with hundreds of photographs takes the editor longer
        var id = ++asks, t = setTimeout(function () { delete waits[id]; no(new Error('The editor did not answer')); }, ms);
        waits[id] = function (m) { clearTimeout(t); delete waits[id]; m.error ? no(new Error(m.error)) : ok(m.r); };
        src.postMessage({ strataAsk: 1, do: what, a: Object.assign({ ms: ms - 5000 }, a || {}), id: id }, origin);
      });
    }
    global.addEventListener('message', function (e) {
      var m = e.data;
      if (!m || m.strata !== 1 || !origin || e.origin !== origin) return;
      var f = holder && $('iframe', holder), g = next && $('iframe', next.holder), from = null;
      // only the plugin inside an editor we opened
      try { from = e.source.parent; if (!$$('iframe', stage).some(function (i) { return i.contentWindow === from; })) return; } catch (x) { return; }
      if (m.t === 'reply') { if (waits[m.id]) waits[m.id](m); return; }
      if (g && from === g.contentWindow) { if (m.t === 'doc') { next.src = e.source; next.frame = g; next.doc = m; whenQuiet(next); } return; }
      if (!f || from !== f.contentWindow) return;
      src = e.source; frame = f;
      if (/^(caret|press|scroll|doc|choice)$/.test(m.t)) touched = Date.now();
      if (m.t === 'doc') onDoc(m);
      else if (!front && /^(hover|unhover|press|scroll|caret|choice)$/.test(m.t)) return;
      else if (m.t === 'hover') onHover(m);
      else if (m.t === 'unhover') { clearTimeout(hoverT); setTimeout(function () { if (!document.querySelector('#st-card:hover')) A.scheduleCardHide(); }, 120); }
      else if (m.t === 'press' || m.t === 'scroll') { clearTimeout(hoverT); A.closeCard(); A.closeMenus(); if (m.t === 'scroll') bar.hidden = true; }
      else if (m.t === 'caret') onCaret(m);
      else if (m.t === 'choice') onChoice(m);
      else if (m.t === 'key' && !front) giveBack(m);
      else if (m.t === 'stuck' && ready) open(true);
    });

    // ---- the keyboard stays with the page ----
    /* the editor takes the keyboard when it opens. As long as it is underneath, the keyboard goes straight back */
    var lastAt = null;
    document.addEventListener('selectionchange', function () {
      var a = document.activeElement, q = global.getSelection();
      if (!on || front || !a || a.tagName === 'IFRAME' || a === document.body) return;
      lastAt = { el: a, r: q && q.rangeCount && a.isContentEditable ? q.getRangeAt(0).cloneRange() : null };
    });
    document.addEventListener('focusin', function (e) { if (on && !front && e.target.tagName !== 'IFRAME') lastAt = { el: e.target, r: lastAt && lastAt.el === e.target ? lastAt.r : null }; });
    global.addEventListener('blur', function () {
      setTimeout(function () {
        var a = document.activeElement; if (!on || front || !a || a.tagName !== 'IFRAME' || !box.contains(a)) return;
        refocus(a);
      }, 0);
    });
    var taken = null; // where the cursor stood when the editor took the keyboard
    function spotOf(r) { var n = r.startContainer, p = (n.nodeType === 1 ? n : n.parentElement).closest('p,h3'); if (!p) return null; var g = document.createRange(); g.selectNodeContents(p); g.setEnd(n, r.startOffset); return { p: p, o: g.toString().length, t: Date.now() }; }
    function goTo(x) { var w = document.createTreeWalker(x.p, 4), n, at = 0, q = global.getSelection(); while ((n = w.nextNode())) { if (x.o <= at + n.nodeValue.length) { q.collapse(n, x.o - at); return; } at += n.nodeValue.length; } }
    function refocus(a) {
      if (a) a.blur(); var l = lastAt; if (!l || !l.el.isConnected) return false;
      l.el.focus({ preventScroll: true });
      if (l.r && l.el.contains(l.r.startContainer)) { var q = global.getSelection(); q.removeAllRanges(); q.addRange(l.r); taken = l.r.collapsed ? spotOf(l.r) : null; }
      return true;
    }
    /* a key that still ended up in the editor underneath: it never reaches the Word file, and is typed where the person was */
    function giveBack(m) {
      var a = document.activeElement; if (a && a.tagName === 'IFRAME' && box.contains(a) && !refocus(a)) return;
      if (m.ctrl) return; var q = global.getSelection(), now = q.rangeCount && q.isCollapsed ? spotOf(q.getRangeAt(0)) : null, was = taken; taken = null;
      if (m.key.length === 1) {
        // letters typed since then are on the page already: this one belongs in front of them
        var late1 = was && now && Date.now() - was.t < 3000 && was.p === now.p && was.o < now.o; if (late1) goTo(was);
        document.execCommand('insertText', false, m.key);
        if (late1) { now.o++; goTo(now); } if (was) { was.o++; taken = was; }
      } else if (m.key === 'Enter') document.execCommand('insertParagraph'); else if (m.key === 'Backspace') document.execCommand('delete'); else if (m.key === 'Delete') document.execCommand('forwardDelete');
    }
    function tellFront() { if (src) ask('front', { on: front }).catch(function () {}); }

    /* Better still: the browser does not let the editor take the keyboard by itself at all. This has to be on the frame before
       it goes into the page, and the editor makes its own frame. Clicking in it, or handing it over on purpose, still works. */
    /* Where the editor has the same address as this page the browser does not hold it back: there its frames simply do not
       get to ask for the keyboard as long as they are underneath. */
    function calm(w) {
      try {
        if (!w.strataCalm && w.HTMLElement) {
          var f = w.HTMLElement.prototype.focus, g = w.focus; w.strataCalm = true;
          w.HTMLElement.prototype.focus = function (o) { if (front || !on) return f.call(this, o); }; w.focus = function () { if (front || !on) return g.call(w); };
        }
        for (var i = 0; i < w.frames.length; i++) calm(w.frames[i]);
      } catch (e) { w = null; /* another address: the browser looks after it */ }
      return !!w;
    }
    setInterval(function () { if (on) $$('iframe', box).forEach(function (f) { if (f.contentWindow && !f.strataFar && !calm(f.contentWindow)) f.strataFar = true; }); }, 60);
    function noGrab(h) { h.replaceChild = function (n, o) { if (n.tagName === 'IFRAME') n.allow = (n.allow ? n.allow.replace(/;?\s*$/, '; ') : '') + "focus-without-user-activation 'none'"; return Node.prototype.replaceChild.call(h, n, o); }; }

    // ---- opening ----
    function setCover(t, bad) { cover.hidden = !t; cover.classList.toggle('bad', !!bad); $('#ww-cover-t').textContent = t || ''; $('#ww-retry').hidden = !bad; }
    function loadApi(url) {
      if (global.DocsAPI) return Promise.resolve();
      return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = url; s.onload = ok; s.onerror = function () { s.remove(); no(new Error('The Word editor could not be reached.')); }; document.head.appendChild(s); });
    }
    function jobUrl(p) { return '/jobs/' + encodeURIComponent(A.job().id) + '/word' + (p || ''); }
    function gz(text) {
      var b = new Blob([text]);
      return global.CompressionStream ? new Response(b.stream().pipeThrough(new CompressionStream('gzip'))).blob() : Promise.resolve(b);
    }
    function start() {
      var tpl = A.tpl(), wmap = tpl.processed.wordmap || {};
      setCover('Making the Word file from the template…'); snap = null; first = true;
      return A.api('GET', '/templates/' + encodeURIComponent(tpl.slot_id) + '/source?job=' + encodeURIComponent(A.job().id), undefined, true).then(function (bytes) {
        // what the page says at this moment: anything typed while the file is being made still has to go in
        snap = { v: {}, t: {} };
        $$('.v[data-f]', page).forEach(function (v) { if (snap.v[v.dataset.f] === undefined && !v.closest('.cut')) snap.v[v.dataset.f] = norm(v.textContent); });
        $$('.sec .ed [data-wp]', page).forEach(function (p) { snap.t[p.dataset.wp] = hash(SW.pageText(p)); });
        return SW.exportWord(bytes, '', page, wmap, A.job().fill, A.job().state, tpl.firm, { master: true });
      }).then(function (r) {
        var ranges = {};
        $$('section.sec[data-wr], .blk[data-wr]', page).forEach(function (n) { var x = n.dataset.wr.split('-'); ranges[n.dataset.id] = [+x[0], +x[1]]; });
        return gz(JSON.stringify({ parts: r.parts, wp: r.wp, spans: r.spans, ranges: ranges }));
      }).then(function (blob) {
        var fd = new FormData(); fd.append('data', blob, 'data');
        return A.api('POST', jobUrl(), fd);
      }).then(function (m) { justStarted = true; var st = A.job().state; st.wb = {}; st.wv = {}; st.wl = {}; st.wd = {}; $$('.sec .ed p.al,.sec .ed p.q,.sec .ed p.sb', page).forEach(function (p) { if (p.dataset.pid && !p.closest('table')) forced[p.dataset.pid] = 'u'; }); saveBlocks(); return m; });
    }
    var snap = null;
    function saveBlocks() {
      // new lines were given ids: keep them
      $$('.sec .ed[data-k]', page).forEach(function (ed) { if ($('[data-pid]', ed)) { A.job().blocks = A.job().blocks || {}; A.job().blocks[ed.dataset.k] = ed.innerHTML; } });
      A.scheduleSave();
    }
    /* one after the other: two copies asked for at the same moment could leave the server with another one than this window uses */
    var asking = Promise.resolve(), using = ''; // using: the copy this window works in, whatever is being prepared behind it
    function open(fresh) {
      if (!A.job() || !A.tpl() || !A.tpl().processed) return Promise.resolve();
      var me = ++opening; return asking = asking.catch(function () {}).then(function () { return me === opening && A.job() ? openNow(me, fresh) : null; });
    }
    function openNow(me, fresh) {
      var first = !editor, behind1 = !first && ready, sig = '';
      if (!behind1) setCover('Opening the Word file…');
      return A.api('GET', jobUrl()).then(function (m) { return m.exists ? m : start().then(function (r) { first = false; return r; }, function (e) { first = false; throw e; }); }).then(function (m) {
        if (me !== opening) return null;
        META = m; META.wp = m.wp || {}; META.spans = m.spans || {};
        askOff = offList().slice(); sig = figSig(); if (!behind1) openSig = sig;
        return A.api('POST', jobUrl('/open'), { spans: spansNow(), values: valuesNow(), groups: groupsNow(), off: askOff, fresh: !!fresh, using: ready ? using : '' });
      }).then(function (o) {
        if (!o || me !== opening) return null;
        origin = new URL(o.api).origin; key = o.key; nextOff = o.off || askOff;
        if (A.job().state.wkey !== key) { A.job().state.wkey = key; A.scheduleSave(); }
        return loadApi(o.api).then(function () { if (me !== opening) return; if (behind1 && ready) mountNext(o.config, nextOff.slice(), sig); else { openSig = sig; mount(o.config); } });
      }).catch(function (e) {
        if (me !== opening) return; lastErr = e.message; var down = e.off || A.offline() || /could not be reached/.test(e.message);
        if (behind1 && ready) { if (down || ++late < 4) later(down ? 8000 : 6000, true); else A.toast('Word could not be brought up to date: ' + e.message); return; }
        if (down || ++late < 4) { setCover(down ? 'No connection to the Word file. It opens as soon as the connection is back.' : 'Opening the Word file…'); clearTimeout(reopenT); planned = false; reopenT = setTimeout(function () { if (on && !ready) open(fresh); }, down ? 5000 : 3000); } else setCover(e.message, true);
      });
    }
    function mount(cfg) {
      var old = editor, oldHolder = holder, id = 'ww-ed-' + (++seq);
      holder = document.createElement('div'); holder.className = 'ww-holder'; holder.innerHTML = '<div id="' + id + '"></div>'; noGrab(holder);
      stage.appendChild(holder);
      using = cfg.document.key; viewOff = {}; nextOff.forEach(function (i) { viewOff[i] = 1; }); ready = false; src = null; DOC = null; seen = {}; missing = {}; tried = {}; same = {}; mem = {}; freed = {}; opening1 = true; copyNo++; waits = {}; A.closeCard(); bar.hidden = true;
      if (oldHolder) oldHolder.classList.add('old');
      var alive = false;
      cfg.events = {
        onAppReady: function () { alive = true; },
        onDocumentReady: function () { setTimeout(function () { if (oldHolder) drop(old, oldHolder); old = oldHolder = null; }, 200); },
        onError: function (e) { if (A.offline() || ready) { broken = true; if (!A.offline()) later(1500, true); return; } setCover('The Word editor reported a problem: ' + ((e.data && e.data.errorDescription) || 'unknown'), true); },
        onOutdatedVersion: function () { open(false); },
        onDocumentStateChange: function (e) { if (front) A.status(e.data ? 'Saving…' : 'Saved'); }
      };
      editor = new global.DocsAPI.DocEditor(id, cfg);
      // an editor that never reports in is replaced by a new one
      clearTimeout(watchT); var mine = editor;
      watchT = setTimeout(function () { if (on && editor === mine && !ready && ++late < 4) open(true); }, (old ? 35000 : 75000) + more());
      // the editor's own start can trip over itself and leave an empty frame: no need to wait long for that one
      setTimeout(function () { if (on && editor === mine && !alive && !ready && ++late < 4) { slow = true; open(true); } }, slow ? 40000 : old ? 9000 : 15000);
    }
    /* Pictures, marks and parts reach Word in a fresh copy. It loads out of sight behind the one in use, which goes on working.
       Once it is ready and the person pauses, the two change places at the same spot. */
    function mountNext(cfg, off, sig) {
      dropNext();
      var id = 'ww-ed-' + (++seq), h = document.createElement('div'), n = next = { holder: h, off: off, sig: sig, key: cfg.document.key, src: null, frame: null, doc: null, going: false };
      h.className = 'ww-holder next'; h.innerHTML = '<div id="' + id + '"></div>'; noGrab(h); stage.appendChild(h);
      cfg.events = { onAppReady: function () { n.alive = true; }, onError: function () { failNext(n); }, onOutdatedVersion: function () { failNext(n); } };
      n.editor = new global.DocsAPI.DocEditor(id, cfg);
      n.watch = setTimeout(function () { failNext(n); }, 60000 + more());
      // now and then the editor trips over itself while starting. It says it is there within three seconds or not at all
      n.start = setTimeout(function () { if (next === n && !n.alive && !n.src) failNext(n, 100); }, slow ? 25000 : 9000);
      // the new copy asks for the keyboard when it opens: it stays with the one in use
      n.guard = setInterval(function () { var a = document.activeElement; if (front && a && a.tagName === 'IFRAME' && h.contains(a) && frame) try { frame.focus(); frame.contentWindow.focus(); } catch (e) {} }, 40);
    }
    function dropNext() { var n = next; if (!n) return; next = null; clearTimeout(n.watch); clearTimeout(n.start); clearInterval(n.guard); drop(n.editor, n.holder); }
    function failNext(n, ms) { if (next !== n) return; if (n.start && ms) slow = true; dropNext(); if (++late < 4) check(ms || 4000); }
    function whenQuiet(n) {
      if (n.going) return; n.going = true; clearTimeout(n.watch); var t0 = Date.now();
      (function look1() {
        if (next !== n || !on) return;
        var rest = Date.now() - touched, long = Date.now() - t0;
        if (syncing || (front && rest < (long < 20000 ? 1600 : 500))) { setTimeout(look1, 120); return; }
        change(n);
      })();
    }
    function soon(p, ms, none) { return Promise.race([p.catch(function () { return none; }), new Promise(function (ok) { setTimeout(function () { ok(none); }, ms); })]); }
    function settled(ms) { var t0 = Date.now(); return new Promise(function (ok) { (function w() { if (!syncing && !again || Date.now() - t0 > ms) ok(); else setTimeout(w, 40); })(); }); }
    function change(n) {
      // the page first takes everything from the copy in use, then hands it to the new one
      soon(ask('look').then(function () { return sync(); }), 2500).then(function () { return front ? soon(ask('here'), 1200, null) : null; }).then(function (at) {
        if (next !== n || !on) return;
        if (syncing) { n.going = false; whenQuiet(n); return; }
        ask('flush').catch(function () {});
        var old = editor, oldHolder = holder; oldHolder.classList.add('old');
        next = null; clearInterval(n.guard);
        editor = n.editor; holder = n.holder; frame = n.frame; src = n.src; openSig = n.sig; using = n.key;
        viewOff = {}; n.off.forEach(function (i) { viewOff[i] = 1; });
        ready = false; DOC = null; seen = {}; missing = {}; tried = {}; same = {}; mem = {}; freed = {}; opening1 = true; copyNo++; A.closeCard(); bar.hidden = true;
        onDoc(n.doc);
        // the last words typed go in first, then the same spot
        var t1 = Date.now();
        new Promise(function (ok) { (function w() { if (Date.now() - t1 > 5000 || (!syncing && !again && !behind())) ok(); else setTimeout(w, 60); })(); }).then(function () { return at ? soon(ask('there', Object.assign({ focus: front }, at)), 4500) : null; }).then(function () { oldHolder.classList.add('gone'); if (holder === n.holder) holder.classList.remove('next'); if (front && frame) try { frame.focus(); frame.contentWindow.focus(); } catch (e) {} setTimeout(function () { drop(old, oldHolder); }, 400); check(400); });
      });
    }
    function more() { return Math.min(120000, page.querySelectorAll('.wimg.has').length * 400); } // a file with hundreds of photographs opens slower
    var broken = false; // the editor lost touch with its copy
    var watchT = 0, late = 0, slow = false; // slow: a connection that needs more time than that
    function drop(ed, h) { try { ed.destroyEditor(); } catch (e) {} h.remove(); }
    function close() {
      opening++; late = 0; clearTimeout(reopenT); planned = false; clearTimeout(watchT); dropNext();
      if (editor) drop(editor, holder);
      editor = holder = src = DOC = META = null; ready = false; key = using = ''; ignore = {}; dels = {}; forced = {}; bar.hidden = true; A.closeCard(); setCover('');
    }
    /* parts deleted from Word. A part that is only hidden in Simplified View stays in Word */
    function offList() { var s = A.job().state || {}, keep = s.keep || []; return (s.off || []).filter(function (i) { return keep.indexOf(i) < 0; }); }
    function figSig() { var f = (A.job().fill && A.job().fill.fig) || {}, s = (A.job().state && A.job().state.fig) || {}; return JSON.stringify([(((A.job().fill || {}).f || {}).rev || {}).v || '', Object.keys(Object.assign({}, f, s)).sort().map(function (k) { var a = f[k] || {}, b = s[k] || {}, own = !!b.img; return b.img || a.img ? [k, String(b.img || a.img).slice(-200), b.crop || (own ? 0 : a.crop) || 0, b.labels || (own ? 0 : a.labels) || 0] : 0; }).filter(Boolean), photoRows().map(function (r) { return r.slice(0, 2); }), ownPics().map(function (r) { return [r[0], r[1]]; })]); }
    function ownPics() { return META ? A.ownPics(function (p) { return p.dataset.pid || META.wp[p.dataset.wp] || ''; }, function (p) { return p.closest('.sec') ? META.wp[p.closest('.sec').dataset.wp] || '' : ''; }) : []; }
    function photoRows() { return META ? A.photoRows(function (p) { return p.dataset.pid || META.wp[p.dataset.wp] || ''; }) : []; }
    /* only a part was taken out or put back: nothing more of the kind is likely to follow, so Word gets it soon */
    function onlyParts() { return figSig() === (next ? next.sig : openSig); }
    function stale() { var o = next ? next.off.slice() : Object.keys(viewOff); return JSON.stringify(offList().slice().sort()) !== JSON.stringify(o.sort()) || figSig() !== (next ? next.sig : openSig); }
    /* parts and pictures are put in by making the copy again, out of sight */
    function check(ms) { if (on && META && editor && ready && stale()) later(ms); }
    function valuesNow() {
      var o = {};
      $$('.v[data-f]', page).forEach(function (v) { var k = v.dataset.f, t = norm(v.textContent); if (!o[k] && t && !ph(t) && !v.closest('.cut')) o[k] = t; });
      return o;
    }
    /* the points under each heading: numbered from (1) again under the next one */
    function groupsNow() {
      var o = [], g = null, k = null, bl = [];
      pageParas().forEach(function (x) {
        var c = clsOf(x.el);
        if (x.el.closest('table')) return;
        if (c === 'bl' && x.id) bl.push(x.id);
        if (x.k !== k || c === 'n' || c === 'n3' || c === 'h3') { g = null; k = x.k; }
        if (c !== 'n2') return;
        if (!g) o.push(g = []);
        if (x.id) g.push(x.id);
      });
      // which lines stand in which part now, so that a part can be taken out also when all its lines are new
      var parts = {}; $$('.sec[data-id],.blk[data-id]', page).forEach(function (s) { var l = $$('.ed p,.ed h3', s).filter(function (p) { return !p.closest('.cut'); }).map(function (p) { return p.dataset.pid || (p.dataset.wp != null ? META.wp[p.dataset.wp] : '') || ''; }).filter(Boolean); if (l.length) parts[s.dataset.id] = l.slice(0, 80); });
      return { parts: parts, points: o.filter(function (l) { return l.length; }), bullets: bl, photos: photoRows(), pics: ownPics(), issues: (function () { var a0 = null, tx = function (c) { return c.textContent.replace(/[\u200b]/g, '').replace(/\s+/g, ' ').trim(); }; return $$('.cover table.rev tr', page).filter(function (t) { return t.cells.length > 2 && !$('th', t) && tx(t.cells[0]) !== 'Date'; }).map(function (t) { var a = tx(t.cells[2]); if (a0 === null) a0 = a; return [$('.fld', t.cells[0]) ? null : tx(t.cells[0]), a === a0, tx(t.cells[1]), t.cells[3] ? tx(t.cells[3]) : '']; }); })(), today: [new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)], picked: pageParas().filter(function (x) { var k = x.id && x.el.dataset.opt, o = (job().state || {}).opt || {}; return k && o[k] && o[k] === x.el.dataset.v; }).map(function (x) { return x.id; }), marked: pageParas().filter(function (x) { return x.id && $('mark,[style*="background"]', x.el); }).map(function (x) { return x.id; }) };
    }
    function ph(t) { return /^X[A-Za-z0-9]+X$/.test(norm(t)); }

    // ---- keeping page and document in step ----
    function onDoc(m) {
      var t = {}, o = [], bypid = {}, looks = {}, pics = {};
      m.p.forEach(function (x) { if (t[x[0]] === undefined) { t[x[0]] = x[1]; looks[x[0]] = x[2] || ''; if (x[3]) pics[x[0]] = x[3]; o.push(x[0]); seen[x[0]] = 1; } });
      m.c.forEach(function (c) { if (c[3]) (bypid[c[3]] = bypid[c[3]] || []).push(c); });
      DOC = { t: t, l: looks, o: o, c: m.c, by: bypid, pics: pics };
      if (!ready) { ready = true; late = 0; clearTimeout(watchT); if (front) { if (wantAt) toLine(wantAt); else if (backTo && t[backTo] !== undefined) ask('go', { pid: backTo }).catch(function () {}); } backTo = ''; setCover(''); sendMenus(); tellFront(); A.updateCounts(); }
      sync();
    }
    function job() { return A.job(); }
    function base() { var s = job().state; s.wb = s.wb && !Array.isArray(s.wb) ? s.wb : {}; s.wv = s.wv && !Array.isArray(s.wv) ? s.wv : {}; s.wl = s.wl && !Array.isArray(s.wl) ? s.wl : {}; s.wd = s.wd && !Array.isArray(s.wd) ? s.wd : {}; return s; }
    function touch(k) { var ed = page.querySelector('.ed[data-k="' + CSS.escape(k) + '"]'); if (ed) { job().blocks = job().blocks || {}; job().blocks[k] = ed.innerHTML; } }
    var gen = 0, typing = {};
    function allow() { gen++; }
    var pushT = 0, firstT = 0, sentAt = {}, lastSent = 0;
    function local() {
      allow(); if (!on) return;
      // typing goes over in small batches, not letter by letter
      clearTimeout(pushT); firstT = firstT || Date.now();
      pushT = setTimeout(function () { firstT = 0; sync(); }, Date.now() - firstT > 1200 ? 0 : front ? 0 : 350);
      check(700);
    }
    function sync() {
      if (!on || !ready || !DOC || !job()) return Promise.resolve();
      if (syncing) { again = true; return Promise.resolve(); }
      syncing = true; again = false;
      return pass().catch(function (e) { if (global.console) console.warn('Strata sync', e); }).then(function (more) {
        syncing = false;
        if ((again || more === true) && ++rounds < 12) return sync();
        rounds = 0;
      });
    }

    /* the lines the template puts on the page, apart from tables */
    var tplL = null, tplOf = null;
    function tplLines() {
      var pg = A.tpl().processed.page || ''; if (tplOf === pg) return tplL;
      var d = new DOMParser().parseFromString(pg, 'text/html'); tplOf = pg;
      return tplL = $$('.sec .ed p[data-wp], .sec .ed h3[data-wp]', d).filter(function (p) { return !p.closest('table'); }).map(function (p) { return { wp: p.dataset.wp, k: p.closest('.ed').dataset.k }; });
    }
    var rounds = 0, late0 = null;
    function pass() {
      var B = base(), keep = JSON.stringify([B.wb, B.wv, B.wl]), changed = {}, ops = [], dirty = false, D = DOC;

      // values that appear in several places
      var keys = {};
      D.c.forEach(function (c) { if (c[1].indexOf('st:f:') === 0) (keys[c[1].slice(5)] = keys[c[1].slice(5)] || []).push(c[2]); });
      if (!front) late0 = null; else if (!late0) { late0 = {}; Object.keys(keys).forEach(function (k) { var v = $$('.v[data-f="' + CSS.escape(k) + '"]', page).filter(function (v) { return !v.closest('.cut'); })[0], pv = v ? norm(v.textContent).replace(/\s+/g, '') : null; late0[k] = pv ? keys[k].map(norm).filter(function (d) { return d.replace(/\s+/g, '') !== pv; }) : []; }); }
      Object.keys(keys).forEach(function (k) {
        var vs = $$('.v[data-f="' + CSS.escape(k) + '"]', page).filter(function (v) { return !v.closest('.cut'); });
        var pv = vs.length ? norm(vs[0].textContent) : null, b = B.wv[k], ds = keys[k].map(norm);
        if (pv === null || !pv) return;
        if (!b) {
          if ((justStarted && !(snap && snap.v[k] !== pv)) || ds.every(function (d) { return d === pv; })) { B.wv[k] = [pv, ds[0]]; dirty = true; }
          else { ops.push(valOp(k, vs[0])); B.wv[k] = [pv, pv]; dirty = true; }
          return;
        }
        var tight = function (t) { return String(t).replace(/\s+/g, ''); }, all = ds.every(function (d) { return tight(d) === tight(pv); }), typed = ds.filter(function (d) { return d !== b[1]; })[0];
        // several lines in one value: Word has its own way of writing the breaks
        if (all) { if (b[0] !== pv || typed !== undefined) { B.wv[k] = [pv, ds[0]]; dirty = true; } return; }
        // a place that lagged behind when Word View came to the front was not typed there: the page still wins
        if (front && !late0[k]) late0[k] = [];
        if (front && typed !== undefined && late0[k].indexOf(typed) < 0 && typed !== '' && !(ph(typed) && !ph(pv))) {
          // let the typing come to rest before the other places follow
          if (!typing[k] || typing[k].v !== typed) { typing[k] = { v: typed, t: Date.now() }; }
          if (Date.now() - typing[k].t < 1100) { clearTimeout(typing.timer); typing.timer = setTimeout(sync, 1150); return; }
          delete typing[k];
          setValue(k, typed, vs, changed);
          ops.push({ op: 'val', key: k, text: typed, from: b[1], col: colOf(vs[0]) || 'g' });
          B.wv[k] = [typed, typed]; dirty = true;
        } else if (pv !== b[0] || typed !== undefined) {
          ops.push(valOp(k, vs[0])); B.wv[k] = [pv, pv]; dirty = true;
        }
      });
      // headings with a choice in them (what the drawing appendix shows)
      A.titles().forEach(function (x) {
        var id = META.wp[x.wp], d = id && D.t[id]; if (d === undefined || offIn(x.el)) return;
        var have = x.list.filter(function (c) { return d.indexOf(c) >= 0; }).sort(function (a, b) { return b.length - a.length; })[0], want = norm(x.el.textContent), k = '@' + x.id, b = B.wv[k];
        if (!have) return;
        if (have === want) { if (!b || b[0] !== want || b[1] !== want) { B.wv[k] = [want, want]; dirty = true; } return; }
        if (front && b && have !== b[1] && want === b[0]) { A.setTitle(x.id, have); B.wv[k] = [have, have]; dirty = true; return; }
        ops.push({ op: 'title', pid: id, key: k, from: have, to: want }); B.wv[k] = [want, want]; dirty = true;
      });
      // one that Word will not take must not hold up the rest
      if (ops.length && !ops.some(function (o) { return (tried[JSON.stringify(o)] || 0) < 3; })) { ops = []; heal(); }
      if (ops.length) {
        flush(changed, dirty);
        return send(ops, B, keep).then(function () { return true; });
      }

      // paragraphs
      var P = pageParas(), have = {};
      align(P, B, D);
      P.forEach(function (x) { if (x.id) have[x.id] = x; });
      var lastId = '', lastK = null;
      P.forEach(function (x, i) {
        if (x.off) return;
        var t = SW.pageText(x.el);
        if (!x.id) {
          var tr = x.el.closest('tr'), tb = x.el.closest('table');
          if (tb) { tableOps(tb, tr, ops, lastId, have, changed); return; }
          if (!norm(t)) return;
          x.id = SW.newPid(); x.el.dataset.pid = x.id; changed[x.k] = 1; have[x.id] = x;
          ops.push(insOp(x, P, i, D)); B.wb[x.id] = [hash(t), null, x.k, clsOf(x.el)];
          return;
        }
        var d = D.t[x.id], b = B.wb[x.id];
        if (d === undefined) {
          if (ops.some(function (o) { return o.pid === x.id; }) || server(x)) return;
          if (b && b[1] !== null && !seen[x.id]) {
            // this copy never had the line: the editor was closed before it had passed it on. The page has it, so it goes back in
            if (!norm(t) || x.el.closest('td') || (missing[x.id] = (missing[x.id] || 0) + 1) < 2) { if (norm(t) && !x.el.closest('td')) again = true; return; }
            delete missing[x.id]; ops.push(insOp(x, P, i, D)); B.wb[x.id] = [hash(t), null, x.k, clsOf(x.el)]; delete B.wl[x.id]; dirty = true; return;
          }
          if (b && b[1] !== null && front) {
            if ((missing[x.id] = (missing[x.id] || 0) + 1) < 2) { again = true; return; }
            // taken out in the document
            changed[x.k] = 1; delete B.wb[x.id]; delete missing[x.id]; dirty = true;
            var row = x.el.closest('tr'); if (row && $$('p', row).every(function (p) { return D.t[p.dataset.pid || META.wp[p.dataset.wp]] === undefined; })) row.remove(); else if (!x.el.closest('td')) x.el.remove(); else x.el.innerHTML = '<br>';
            return;
          }
          if (b && norm(t) && !x.el.closest('td,th') && (b[1] !== null || !seen[x.id])) {
            // Word lost this line, or it was sent to a copy that has just been replaced: it goes in again
            if ((missing[x.id] = (missing[x.id] || 0) + 1) < 2) { again = true; return; }
            delete missing[x.id]; ops.push(insOp(x, P, i, D)); B.wb[x.id] = [hash(t), null, x.k, clsOf(x.el)]; dirty = true; return;
          }
          if (!norm(t)) return;
          if (x.el.closest('td,th')) {
            // a table line that was taken out and brought back: Word gets it again as a new line
            if (x.el.dataset.pid && x.el.dataset.pid !== x.id) return; // went in with the cell before it
            var tr1 = x.el.closest('tr'); if ($$('p', tr1).some(function (p) { var q = p.dataset.pid || META.wp[p.dataset.wp]; return q && D.t[q] !== undefined; })) return;
            if ((missing[x.id] = (missing[x.id] || 0) + 1) < 2) { again = true; return; }
            $$('p', tr1).forEach(function (p) { var q = p.dataset.pid || META.wp[p.dataset.wp]; if (q) { delete B.wb[q]; delete B.wl[q]; } });
            tr1.removeAttribute('data-sent'); if (!idIn(tr1.closest('table'))) tr1.closest('table').removeAttribute('data-sent');
            tableOps(tr1.closest('table'), tr1, ops, '', have, changed); dirty = true; return;
          }
          ops.push(insOp(x, P, i, D)); B.wb[x.id] = [hash(t), null, x.k, clsOf(x.el)]; dirty = true;
          return;
        }
        delete missing[x.id];
        var hp = hash(t), hd = hash(d);
        if (!b) {
          if ((justStarted && x.el.dataset.wp != null && !(snap && snap.t[x.el.dataset.wp] !== hp)) || norm(t) === norm(d)) { B.wb[x.id] = [hp, hd, x.k, clsOf(x.el)]; dirty = true; }
          else { ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = [hp, null, x.k, clsOf(x.el)]; dirty = true; }
          return;
        }
        // our own change has arrived. Anything typed on the page since then still has to follow
        if (b[1] === null) {
          if (hp === b[0] && norm(t) !== norm(d)) {
            // it did not arrive after all: put it together with whatever is there now and send it again
            var mix = !front || older(d, t, hd, b) ? t : merge(same[x.id], t, d);
            if (mix !== null && norm(mix) !== norm(t)) { setPara(x.el, mix, D.by[x.id] || []); changed[x.k] = 1; }
            ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = note(b, [hash(SW.pageText(x.el)), null, x.k, clsOf(x.el)]); dirty = true; return;
          }
          b = B.wb[x.id] = note(b, [b[0], hd, x.k, clsOf(x.el)]); dirty = true;
        }
        // a value that is ordinary wording here now ("Let this place differ"): Word lets go of it as well, or it would go on following the others
        if (!front && norm(t) === norm(d) && D.by[x.id]) {
          var keysP = pieces(x.el).map(function (s) { return s[0]; }), loose = D.by[x.id].map(function (c) { return c[1]; }).filter(function (g) { return g.indexOf('st:f:') === 0 && keysP.indexOf(g) < 0; });
          if (loose.length && !freed[x.id + loose]) { freed[x.id + loose] = 1; ops.push({ op: 'free', pid: x.id, tags: loose }); }
        }
        if (hp === b[0] && hd === b[1]) { same[x.id] = d; return; }
        // a number that Word counts by itself (a figure, a page): not a change of words
        if (!front && hd !== b[1] && $('.fld', x.el) && norm(t).replace(/\d+/g, '#') === norm(d).replace(/\d+/g, '#')) { B.wb[x.id] = note(b, [hp, hd, x.k, clsOf(x.el)]); same[x.id] = d; dirty = true; return; }
        // Simplified View is in front: what stands there is the report, whatever an older copy says
        if (!front) {
          if (norm(t) === norm(d)) B.wb[x.id] = note(b, [hp, hd, x.k, clsOf(x.el)]);
          else { ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = note(b, [hp, null, x.k, clsOf(x.el)]); }
          dirty = true; return;
        }
        if (hd !== b[1] && Date.now() - (sentAt[x.id] || 0) < 5000 && hp !== hd && older(d, t, hd, b)) {
          // two people's changes crossed and the editor took ours back: send it again
          ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = [hp, null, x.k, clsOf(x.el), b[4]]; dirty = true;
        } else if (hd !== b[1] && opening1 && older(d, t, hd, b)) {
          // this copy was made just before the last words were typed: the page has them, so they go back in
          ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = note(b, [hp, null, x.k, clsOf(x.el)]); dirty = true;
        } else if (hd !== b[1] && hp !== b[0] && norm(t) !== norm(d)) {
          // typed in both layers at once: keep both where they are apart, otherwise the layer in front wins
          var both = merge(same[x.id], t, d), say = both === null ? (front ? d : t) : both;
          if (norm(say) !== norm(t)) { setPara(x.el, say, D.by[x.id] || []); changed[x.k] = 1; }
          if (norm(say) !== norm(d)) { ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = note(b, [hash(SW.pageText(x.el)), null, x.k, clsOf(x.el)]); }
          else B.wb[x.id] = note(b, [hash(SW.pageText(x.el)), hd, x.k, clsOf(x.el)]);
          dirty = true;
        } else if (hd !== b[1]) {
          // typed in the document
          if (norm(t) !== norm(d)) { setPara(x.el, d, D.by[x.id] || []); changed[x.k] = 1; }
          B.wb[x.id] = note(b, [hash(SW.pageText(x.el)), hd, x.k, clsOf(x.el)]); dirty = true;
        } else {
          if (norm(t) !== norm(d)) { ops.push({ op: 'set', pid: x.id, was: d, segs: segs(x.el), field: !!$('.fld', x.el) }); B.wb[x.id] = note(b, [hp, null, x.k, clsOf(x.el)]); }
          else B.wb[x.id] = [hp, hd, x.k, clsOf(x.el)];
          dirty = true;
        }
      });

      // the look of each line: numbering, dot points, bold and so on. A line whose words are still on their way waits for them
      var way = {}; ops.forEach(function (o) { if (o.pid) way[o.pid] = 1; });
      P.forEach(function (x) {
        if (!x.id || x.off || way[x.id] || D.t[x.id] === undefined || !B.wb[x.id] || B.wb[x.id][1] === null) return;
        if (looks(x, P, B, D, ops, changed)) dirty = true;
      });

      // one click on Bullets in Word changes every line of that list, when nothing is selected
      if (front) { var turned = P.filter(function (x) { return x.turned; }); P.forEach(function (x) { delete x.turned; }); if (turned.length > 4) setTimeout(function () { if (front && global.confirm(turned.length + ' numbered paragraphs have just become dot points. Word does that to the whole list when nothing is selected. Take it back?')) ask('undo').catch(function () {}); }, 50); }

      // pictures put in with Word: the page shows that there is one
      P.forEach(function (x) {
        var w = $('.wpic', x.el);
        // a place for a drawing that is empty again: the picture still in this copy is on its way out
        if (w && /^X\w+X$/.test(norm(SW.pageText(x.el)))) { w.remove(); return; }
        if (!x.id || x.off || D.t[x.id] === undefined || x.el.closest('table') || $('.wimg', x.el) || server(x) || /^X\w+X$/.test(norm(D.t[x.id])) || /^X\w+X$/.test(norm(SW.pageText(x.el)))) return;
        var n = D.pics[x.id] || 0;
        if (!!w === !!n) return;
        if (w) w.remove(); else { w = document.createElement('span'); w.className = 'wpic'; w.setAttribute('data-gen', '1'); w.contentEditable = 'false'; w.textContent = 'Picture, placed in Word View'; x.el.appendChild(w); }
        changed[x.k] = 1;
      });

      // taken out on the page
      Object.keys(B.wb).forEach(function (id) {
        if (have[id]) return;
        var k = B.wb[id][2], ed = page.querySelector('.ed[data-k="' + CSS.escape(k || '') + '"]');
        if (ed && offIn(ed)) return;
        delete B.wl[id];
        if (D.t[id] === undefined) { delete B.wb[id]; dirty = true; return; }
        ops.push({ op: 'del', pid: id, was: D.t[id] }); delete B.wb[id]; dirty = true; ignore[id] = 1; dels[id] = copyNo; B.wd[id] = 1;
      });
      Object.keys(B.wd).forEach(function (id) { if (have[id]) { delete B.wd[id]; dirty = true; } else if (D.t[id] !== undefined && !ignore[id] && !dels[id]) { ops.push({ op: 'del', pid: id, was: D.t[id] }); ignore[id] = 1; dels[id] = copyNo; } });
      var wd = Object.keys(B.wd); if (wd.length > 400) wd.slice(0, wd.length - 300).forEach(function (id) { delete B.wd[id]; });
      // lines of the template that were taken out on the page but are still here, for the same reason
      if (!ops.length && !justStarted) tplLines().forEach(function (l) {
        var id = META.wp[l.wp]; if (!id || D.t[id] === undefined || have[id] || ignore[id] || B.wb[id] || !norm(D.t[id])) return;
        var ed = page.querySelector('.ed[data-k="' + CSS.escape(l.k) + '"]'); if (!ed || offIn(ed) || !(job().blocks || {})[l.k] || page.querySelector('[data-wp="' + l.wp + '"]')) return;
        ops.push({ op: 'del', pid: id, was: D.t[id] }); ignore[id] = 1; dels[id] = copyNo; dirty = true;
      });
      // this copy was made just before a line was taken out: it goes from here too
      Object.keys(dels).forEach(function (id) {
        if (have[id]) { delete dels[id]; return; }
        if (D.t[id] === undefined || dels[id] === copyNo || way[id] || server({ id: id, el: page })) return;
        ops.push({ op: 'del', pid: id, was: D.t[id] }); dirty = true; dels[id] = copyNo; ignore[id] = 1;
      });
      rowDeletes(ops, D);

      // new lines typed in the document
      var known = {}; Object.keys(META.wp).forEach(function (w) { known[META.wp[w]] = 1; });
      var fresh = D.o.filter(function (id) { return !have[id] && !known[id] && !ignore[id] && !B.wb[id] && id.indexOf('00F0') !== 0; });
      justStarted = false;
      var next = fresh.length ? ask('where', { ids: fresh }).then(function (w) { return adopt(fresh, w || {}, have, B, D, changed); }) : Promise.resolve(false);
      return next.then(function (got) {
        flush(changed, dirty || got);
        if (ops.length) return send(ops, B, keep).then(function (log) { if (log && log.length && global.console) console.warn('Strata', log); if (wantGo) { var g = wantGo; wantGo = null; ask('go', g).catch(function () {}); } return ops.length > 0 && !(log && log.length === ops.length); });
        if (!again) opening1 = false; showSaved();
        return false;
      });
    }
    /* rows of photographs and pictures in the text are put in by the server when the copy is made again */
    function server(x) { return String(x.id).indexOf('00F0') === 0 || !!x.el.closest('table.phtb'); }
    // ---- the look of a line ----
    var mem = {}; // what each line looked like when both layers last agreed
    function readLook(s, n) {
      var bits = String(s).split(' '), f = new Array(n).fill('');
      var kind = bits.shift(); while (bits.length && !/^\d+-\d+[a-z]/.test(bits[0])) kind += ' ' + bits.shift();
      bits.forEach(function (b) { var m = /^(\d+)-(\d+)(\w+)$/.exec(b); if (m) for (var i = +m[1]; i < +m[2] && i < n; i++) f[i] = m[3]; });
      return { k: kind, f: f };
    }
    function pageLook(p) {
      var f = []; pieces(p).forEach(function (x) { var z = Array.from(x[3]).length ? x[3] : ''; for (var i = 0; i < x[1].length; i++) f.push(z); });
      return { k: clsOf(p), f: f };
    }
    function writeLook(l) { var o = l.k, i = 0, j; while (i < l.f.length) { for (j = i + 1; j < l.f.length && l.f[j] === l.f[i]; j++); if (l.f[i]) o += ' ' + i + '-' + j + l.f[i]; i = j; } return o; }
    /* the old marks, moved to where the characters are now; new characters take after their neighbour */
    function moveLook(t0, t1, f) {
      if (t0 === t1) return f.slice();
      var a = 0, b = 0; while (a < t0.length && a < t1.length && t0[a] === t1[a]) a++;
      while (b < t0.length - a && b < t1.length - a && t0[t0.length - 1 - b] === t1[t1.length - 1 - b]) b++;
      var mid = [], z = a > 0 ? f[a - 1] : f[t0.length - b] || ''; for (var i = a; i < t1.length - b; i++) mid.push(z || '');
      return f.slice(0, a).concat(mid, f.slice(t0.length - b, t0.length));
    }
    function has(f, c) { return c === 's' ? (/s(\d)/.exec(f || '') || [0, 0])[1] | 0 : (f || '').indexOf(c) >= 0 ? 1 : 0; }
    function rawText(p) { return pieces(p).map(function (x) { return x[1]; }).join(''); }
    function looks(x, P, B, D, ops, changed) {
      var t = rawText(x.el), d = D.t[x.id], pl = pageLook(x.el), dl = readLook(D.l[x.id], d.length), ps = writeLook(pl), ds = D.l[x.id], w = B.wl[x.id], m = mem[x.id], cell = !!x.el.closest('table'), L = Math.min(t.length, d.length), fits = norm(t.slice(0, L)) === norm(d.slice(0, L));
      function keep(a, b) { B.wl[x.id] = [a, b]; if (b !== null) mem[x.id] = { t: t, d: d, p: pageLook(x.el), w: dl }; }
      var anew = !w && forced[x.id] && fits && !cell;
      if (anew) { m = mem[x.id] = { t: t, d: d, p: { k: forced[x.id], f: dl.f.slice() }, w: dl }; w = B.wl[x.id] = ['?', ds]; delete forced[x.id]; }
      if (w && w[1] === null) { keep(w[0], ds); w = B.wl[x.id]; m = mem[x.id]; m.p = readLook(w[0], t.length); if (ps === w[0]) return true; }
      if (!w) {
        // first meeting: sizes and highlights set on the page still have to go to Word
        if (/ \d+-\d+\w*[hrs]/.test(ps)) { var bare = { k: pl.k, f: pl.f.map(function (q) { return q.replace(/h|r|s\d/g, ''); }) }; keep(writeLook(bare), ds); mem[x.id].p = bare; again = true; } else keep(ps, ds);
        return true;
      }
      if (ps === w[0] && ds === w[1] && (!m || (m.t === t && m.d === d))) { if (!m) mem[x.id] = { t: t, d: d, p: pl, w: dl }; return false; }
      var was = m || { t: t, d: d, p: readLook(w[0], t.length), w: readLook(w[1], d.length) }, sure = !!m, did = false, i, ch;
      // changed in Word
      var exp = moveLook(was.d, d, was.w.f);
      if (front && dl.k !== was.w.k && !cell && !(dl.k === 'cap' && was.w.k === 'u' && /^(c|cap)$/.test(pl.k)) && !(dl.k === 'u' && /^(q|sb|c|cap)$/.test(pl.k))) { if (dl.k === 'bl' && pl.k === 'n') x.turned = 1; setKind(x, dl.k); did = true; }
      if (fits && front) {
        var nf = null;
        for (i = 0; i < L; i++) for (ch of 'biu') { var a = has(dl.f[i], ch), b0 = has(exp[i], ch); if (a !== b0 && (sure || a) && has(pl.f[i], ch) !== a) { nf = nf || pl.f.slice(); nf[i] = a ? (nf[i].replace(/s\d/, '') + ch + (/s\d/.exec(nf[i]) || [''])[0]) : nf[i].replace(ch, ''); } }
        if (nf) { repaint(x.el, nf); did = true; }
      }
      if (did) { changed[x.k] = 1; keep(writeLook(pageLook(x.el)), ds); return true; }
      // changed on the page
      var ep = moveLook(was.t, t, was.p.f), marks = [], last = null;
      if (fits) for (i = 0; i < L; i++) {
        var s = {}, any = false;
        for (ch of 'biuhrs') { var v = has(pl.f[i], ch), o = has(ep[i], ch); if ((v !== o && (sure || v)) || (!front && /[biu]/.test(ch) && has(dl.f[i], ch) !== has(exp[i], ch) && has(dl.f[i], ch) !== v)) { s[ch] = ch === 's' ? (v ? v - 3 : 0) : v; any = true; } }
        if (!any) { last = null; continue; }
        var js = JSON.stringify(s); if (last && last.j === js) last.m[1] = i + 1; else { last = { j: js, m: [i, i + 1, s] }; marks.push(last.m); }
      }
      // the red and yellow of the template's own hint do not belong to the words that took its place
      if (anew && L) marks.unshift([0, L, { r: 0, h: 0 }]);
      var kind = !cell && pl.k !== 'mk' && (pl.k !== was.p.k || (!front && sure && dl.k !== was.w.k && dl.k !== pl.k && !(/^(u|c|cap|li|sb|q)$/.test(pl.k) && /^(u|cap)$/.test(dl.k)))) ? pl.k : '';
      if (!marks.length && !kind) { if (ps !== w[0] || ds !== w[1] || !m || m.t !== t || m.d !== d) { keep(ps, ds); return ps !== w[0] || ds !== w[1]; } return false; }
      var op = { op: 'look', pid: x.id, marks: marks };
      if (kind) { op.kind = kind; op.like = kind === 'q' || kind === 'cap' || kind === 'sb' ? '' : likeFor(x, kind, P, D); op.body = bodyFor(x, P, D); if (/^(al|n2)$/.test(kind) && op.like) { var hi = P.indexOf(x), nb = [P[hi - 1], P[hi + 1]]; if (!nb.some(function (y) { return y && y.id === op.like; })) op.restart = kind; } }
      ops.push(op); B.wl[x.id] = [ps, null]; return true;
    }
    /* a line of this kind to copy the numbering from: the nearest one before it, or the template's own */
    function likeFor(x, kind, P, D) {
      var want = kind === 'c' || kind === 'cap' ? 'u' : kind, i = P.indexOf(x);
      // the line just before it, also when that one is only now becoming the same kind
      if (/^(al|bl|n2)$/.test(want) && i > 0 && P[i - 1].k === x.k && P[i - 1].id && !P[i - 1].off && !P[i - 1].el.closest('table') && clsOf(P[i - 1].el) === want && D.t[P[i - 1].id] !== undefined) return P[i - 1].id;
      function fits(y) { return y !== x && y.id && !y.off && !y.el.closest('table') && clsOf(y.el) === want && D.l[y.id] !== undefined && readLook(D.l[y.id], 0).k === want; }
      for (var j = i - 1; j >= 0 && P[j].k === x.k; j--) if (fits(P[j])) return P[j].id;
      for (j = i + 1; j < P.length && P[j].k === x.k; j++) if (fits(P[j])) return P[j].id;
      if (want === 'u') return '';
      for (j = 0; j < P.length; j++) if (fits(P[j])) return P[j].id;
      return '';
    }
    /* an ordinary line of the same section, for the space between lines */
    function bodyFor(x, P, D) { var y = P.filter(function (z) { return z !== x && z.k === x.k && z.id && D.t[z.id] !== undefined && !z.el.closest('table') && /^(n|n2|u)$/.test(clsOf(z.el)); })[0]; return y ? y.id : ''; }
    function setKind(x, k) {
      var el = x.el, mk = /^mk:/.test(k) ? k.slice(3) : ''; k = mk ? 'mk' : k;
      if ((k === 'h3') !== (el.tagName === 'H3')) {
        var n = document.createElement(k === 'h3' ? 'h3' : 'p'); Array.from(el.attributes).forEach(function (a) { if (a.name !== 'class') n.setAttribute(a.name, a.value); });
        while (el.firstChild) n.appendChild(el.firstChild); el.replaceWith(n); x.el = el = n;
      }
      if (el.tagName !== 'H3') { el.classList.remove('n', 'n2', 'n3', 'u', 'bl', 'al', 'q', 'sb', 'li', 'c', 'cap', 'mk'); el.classList.add(k); }
      if (mk) el.setAttribute('data-mk', mk); else el.removeAttribute('data-mk');
    }
    /* write a paragraph again with these marks, keeping its values */
    function repaint(p, f) { keepCaret(p, function () { repaint1(p, f); }); }
    function repaint1(p, f) {
      var out = document.createDocumentFragment(), at = 0, box = null, el = null;
      pieces(p).forEach(function (x) {
        if (x[4] !== el || !x[4]) { el = x[4]; box = el ? el.cloneNode(false) : null; if (box) out.appendChild(box); }
        var i = 0, t = x[1], raw = x[5].map(function (n) { return n.nodeType === 3 ? n.nodeValue.replace(/\u200b/g, '') : '\n'; }).join('');
        while (i < t.length) {
          for (var j = i + 1; j < t.length && f[at + j] === f[at + i]; j++);
          var fr = document.createDocumentFragment(), g = f[at + i] || ''; raw.slice(i, j).split('\n').forEach(function (s, q) { if (q) fr.appendChild(document.createElement('br')); if (s) fr.appendChild(document.createTextNode(s)); });
          var top = fr; [['s', 'font'], ['r', 'font'], ['h', 'mark'], ['u', 'u'], ['i', 'i'], ['b', 'strong']].forEach(function (z) { if (!has(g, z[0])) return; var e = document.createElement(z[1]); if (z[0] === 's') e.setAttribute('size', has(g, 's')); if (z[0] === 'r') e.setAttribute('color', '#ff0000'); e.appendChild(top); top = e; });
          (box || out).appendChild(top); i = j;
        }
        at += t.length;
      });
      $$('[data-gen]', p).forEach(function (n) { out.appendChild(n); });
      p.textContent = ''; p.appendChild(out);
    }

    var freed = {}; // values that were let go in this copy
    var same = {}; // each line's wording when both layers last agreed
    function merge(base, a, b) {
      if (base === undefined) return null;
      base = norm(base); a = norm(a); b = norm(b);
      function hunk(x) { var i = 0, j = 0; while (i < base.length && i < x.length && base[i] === x[i]) i++; while (j < base.length - i && j < x.length - i && base[base.length - 1 - j] === x[x.length - 1 - j]) j++; return [i, base.length - j, x.slice(i, x.length - j)]; }
      var p = hunk(a), q = hunk(b); if (p[0] > q[0]) { var z = p; p = q; q = z; }
      if (p[1] > q[0] || (p[0] === q[0] && p[1] === q[1])) return null;
      return base.slice(0, p[0]) + p[2] + base.slice(p[1], q[0]) + q[2] + base.slice(q[1]);
    }
    /* remember the last few wordings of a line, to tell an older copy from a newer one */
    function note(b, n) { var h = (b[4] ? b[4].split(' ') : []); if (b[1] && b[1] !== n[1]) h.push(b[1]); if (h.length) n[4] = h.slice(-5).join(' '); return n; }
    function older(d, t, hd, b) {
      if (b[4] && b[4].split(' ').indexOf(hd) >= 0) return true;
      var a = norm(d).split(' '), c = norm(t).split(' '), i = 0; if (a.length >= c.length && norm(d).length >= norm(t).length) return false;
      for (var j = 0; j < c.length && i < a.length; j++) if (c[j].indexOf(a[i]) === 0) i++;
      return i === a.length;
    }
    var opening1 = false;
    var tried = {};
    /* what we remember is only true once Word has really taken the change */
    function send(ops, B, keep) {
      // only what was asked for just now is taken back, never what was learnt from Word in the meantime
      function undo(list) {
        var k = JSON.parse(keep), s = base();
        (list || ops).forEach(function (o) {
          if (o.key) { if (k[1][o.key]) s.wv[o.key] = k[1][o.key]; else delete s.wv[o.key]; }
          if (o.pid) { ['wb', 'wl'].forEach(function (n) { var was = k[n === 'wb' ? 0 : 2][o.pid]; if (was) s[n][o.pid] = was; else delete s[n][o.pid]; }); delete mem[o.pid]; }
        });
        allow();
      }
      ops = ops.filter(function (o) { var k = JSON.stringify(o); if ((tried[k] = (tried[k] || 0) + 1) <= 3) return true; heal(); return false; }); // never go round in circles
      if (!ops.length) return Promise.resolve([]);
      lastSent = Date.now(); ops.forEach(function (o) { if (o.op === 'set') sentAt[o.pid] = Date.now(); });
      return ask('apply', { ops: ops }).then(function (r) { if (!Array.isArray(r)) { undo(); throw new Error('The editor was busy'); }
        var gone = {}; r.forEach(function (l) { var m = /^moved (\w+)/.exec(l); if (m) gone[m[1]] = 1; });
        var back = ops.filter(function (o) { return gone[o.pid]; }); if (back.length) undo(back);
        return r; }, function (e) { undo(); throw e; });
    }
    function flush(changed, dirty) {
      var ks = Object.keys(changed).filter(Boolean);
      ks.forEach(touch);
      if (ks.length) { A.updateCounts(); sendMenus(); }
      if (ks.length || dirty) A.scheduleSave();
    }
    function valOp(k, v) { return { op: 'val', key: k, text: v.textContent.replace(/\u00a0/g, ' '), col: colOf(v) }; }
    function setValue(k, text, vs, changed) {
      var ph = /^X[A-Za-z0-9]+X$/.test(text), was = (job().fill && job().fill.f && job().fill.f[k]) || null;
      var c = ph ? 'r' : (was && norm(was.v) === text ? (was.c || 'g') : 'g');
      vs.forEach(function (v) { v.textContent = text; v.className = 'v ' + c; var b = blockOf(v); if (b) changed[b] = 1; });
      if (!ph) A.setFill(k, Object.assign({}, was || {}, { v: text, c: c }));
      if (k === 'address' && !ph) A.setAddress(text);
    }

    /* put the document's wording into the page's paragraph, keeping its coloured values */
    function setPara(p, text, ctl) { keepCaret(p, function () { setPara1(p, text, ctl); }); }
    /* the person's own cursor stays with the words around it */
    function keepCaret(p, fn) {
      var q = global.getSelection(), pos = null, was = '';
      if (q && q.rangeCount && p.contains(q.anchorNode) && document.activeElement && document.activeElement.contains(p)) { var r = document.createRange(); r.selectNodeContents(p); r.setEnd(q.getRangeAt(0).endContainer, q.getRangeAt(0).endOffset); pos = r.toString().length; was = p.textContent; }
      fn();
      if (pos === null || !p.isConnected) return;
      var now = p.textContent, a = 0; while (a < was.length && a < now.length && was[a] === now[a]) a++;
      if (pos > a) pos = Math.max(a, pos + now.length - was.length);
      var w = document.createTreeWalker(p, 4), n, at = 0, g = document.createRange(); g.selectNodeContents(p); g.collapse(false);
      while ((n = w.nextNode())) { if (pos <= at + n.nodeValue.length) { g.setStart(n, pos - at); g.collapse(true); break; } at += n.nodeValue.length; }
      q.removeAllRanges(); q.addRange(g);
    }
    function setPara1(p, text, ctl) {
      text = text.replace(/[\r\n\t ]+$/, '');
      var ps = pieces(p), groups = [], want = [], at = 0, bad = false;
      ps.forEach(function (x) { var l = groups[groups.length - 1]; if (l && l.v === x[4]) { l.t += x[1]; l.n = l.n.concat(x[5]); } else groups.push({ v: x[4], g: x[0], t: x[1], n: x[5].slice() }); });
      ctl.forEach(function (c) {
        if (!c[2]) return;
        var i = text.indexOf(c[2], at); if (i < 0) { bad = true; return; }
        if (i > at) want.push(['', text.slice(at, i)]);
        want.push([c[1], c[2]]); at = i + c[2].length;
      });
      if (at < text.length) want.push(['', text.slice(at)]);
      if (!bad && groups.length === want.length && groups.every(function (g, i) { return g.g === want[i][0]; })) {
        groups.forEach(function (g, i) { if (g.t === want[i][1]) return; if (g.v) { g.v.textContent = want[i][1]; } else editNodes(g.n, want[i][1]); });
        return;
      }
      // the pieces no longer line up: rebuild, reusing the values that are still there
      var pool = groups.filter(function (g) { return g.v; }), fragm = document.createDocumentFragment();
      want.forEach(function (w) {
        if (w[0]) {
          var i = pool.findIndex(function (g) { return g.g === w[0]; }), v = i >= 0 ? pool.splice(i, 1)[0].v.cloneNode(false) : null;
          if (v) { v.textContent = w[1]; fragm.appendChild(v); return; }
        }
        w[1].split('\n').forEach(function (t, i) { if (i) fragm.appendChild(document.createElement('br')); if (t) fragm.appendChild(document.createTextNode(t)); });
      });
      $$('[data-gen]', p).forEach(function (g) { fragm.appendChild(g); });
      p.textContent = ''; p.appendChild(fragm);
    }
    function editNodes(ns, text) {
      var tn = ns.filter(function (n) { return n.nodeType === 3; }), old = ns.map(function (n) { return n.nodeType === 3 ? n.nodeValue.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\u200b/g, '') : '\n'; });
      if (!tn.length || text.indexOf('\n') >= 0 || old.indexOf('\n') >= 0) {
        var f = document.createDocumentFragment();
        text.split('\n').forEach(function (t, i) { if (i) f.appendChild(document.createElement('br')); if (t) f.appendChild(document.createTextNode(t)); });
        ns[0].parentNode.insertBefore(f, ns[0]); ns.forEach(function (n) { n.remove(); }); return;
      }
      var whole = old.join(''), a = 0, b = 0;
      while (a < whole.length && a < text.length && whole[a] === text[a]) a++;
      while (b < whole.length - a && b < text.length - a && whole[whole.length - 1 - b] === text[text.length - 1 - b]) b++;
      var s = a, e = whole.length - b, ins = text.slice(a, text.length - b), pos = 0, put = false;
      tn.forEach(function (n, i) {
        var t = old[i], x0 = pos, x1 = pos + t.length; pos = x1;
        if (x1 < s || x0 > e) return;
        var here = !put && (e > s ? x1 > s : x1 >= s);
        n.nodeValue = t.slice(0, Math.max(0, s - x0)) + (here ? ins : '') + t.slice(Math.max(0, Math.min(e, x1) - x0)); if (here) put = true;
      });
      if (!put && ins) tn[tn.length - 1].nodeValue += ins;
    }

    /* a section was rewritten (by the AI, or pasted): give its lines the ids of the lines they replace */
    function align(P, B, D) {
      var ks = {};
      P.forEach(function (x) { if (!x.id && !x.off && !x.el.closest('table')) (ks[x.k] = ks[x.k] || []).push(x); });
      Object.keys(ks).forEach(function (k) {
        var mine = P.filter(function (x) { return x.k === k && !x.el.closest('table'); }), taken = {};
        mine.forEach(function (x) { if (x.id) taken[x.id] = 1; });
        var olds = D.o.filter(function (id) { return B.wb[id] && B.wb[id][2] === k && !taken[id]; });
        if (!olds.length) return;
        ks[k].forEach(function (x) { var t = norm(SW.pageText(x.el)), i = olds.findIndex(function (id) { return norm(D.t[id]) === t; }); if (t && i >= 0) { give(x, olds[i]); olds.splice(0, i + 1).slice(0, i).forEach(function (o) { left.push(o); }); } });
        var rest = left.concat(olds); left = [];
        ks[k].filter(function (x) { return !x.id; }).forEach(function (x) { var c = clsOf(x.el), i = rest.findIndex(function (id) { return B.wb[id][3] === c; }); if (i >= 0) give(x, rest.splice(i, 1)[0]); });
      });
      // keep the document's order: an id may only be reused where the order still holds
      var pos = {}; D.o.forEach(function (id, i) { pos[id] = i; });
      Object.keys(ks).forEach(function (k) {
        var last = -1;
        P.filter(function (x) { return x.k === k; }).forEach(function (x) { if (!x.id || pos[x.id] === undefined) return; if (pos[x.id] < last) { if (x.gave) { x.id = ''; delete x.el.dataset.pid; } } else last = pos[x.id]; });
      });
      function give(x, id) { forced[id] = B.wb[id][3] || 'u'; delete B.wl[id]; delete mem[id]; x.id = id; x.gave = 1; x.el.dataset.pid = id; }
    }
    var left = [], forced = {}; // forced: lines written anew over an old one. The page says how they look, down to the last word

    function insOp(x, P, i, D) {
      var op = { op: 'ins', pid: x.id, segs: segs(x.el) }, c = clsOf(x.el), j;
      for (j = i - 1; j >= 0 && P[j].k === x.k; j--) if (P[j].id && !P[j].off && !P[j].el.closest('table') && (D.t[P[j].id] !== undefined || norm(SW.pageText(P[j].el)))) { op.after = P[j].id; break; } // not behind an empty line: Word does not have that one
      if (!op.after) for (j = i + 1; j < P.length && P[j].k === x.k; j++) if (P[j].id && D.t[P[j].id] !== undefined) { op.before = P[j].id; break; }
      if (!op.after && !op.before) { var s = x.el.closest('.sec'), prev = null; for (j = i - 1; j >= 0 && P[j].el.closest('.sec') === s; j--) if (P[j].id && D.t[P[j].id] !== undefined) { prev = P[j].id; break; } op.after = prev || META.wp[s.dataset.wp]; }
      var near = P.filter(function (y) { return y !== x && y.id && D.t[y.id] !== undefined && clsOf(y.el) === c && !y.el.closest('table'); });
      var mine = near.filter(function (y) { return y.k === x.k; }), up = mine.filter(function (y) { return P.indexOf(y) < i; });
      // an ordinary line is only like the ordinary lines of its own section: elsewhere they are notes, captions and frames
      var same = up[up.length - 1] || mine[0] || (c === 'u' ? null : near[0]), proto = (A.tpl().processed.wordmap.proto || {})[c];
      op.like = same ? same.id : (proto != null ? META.wp[proto] : '') || op.after || op.before;
      // points, letters and dots go on with the list of the line before them. The first one under a heading starts counting again
      if (/^(n2|al|bl)$/.test(c)) {
        var pv = P[i - 1], nx = P[i + 1], isC = function (y) { return y && y.k === x.k && y.id && !y.off && !y.el.closest('table') && clsOf(y.el) === c; };
        if (isC(pv)) { op.like = pv.id; same = pv; }
        else if (isC(nx) && D.t[nx.id] !== undefined) { op.like = nx.id; same = nx; }
        else if (same && c !== 'bl') op.restart = c;
      }
      if (c !== 'cap') op.own = true;
      if (!same && /^(bl|al|q|sb|cap|u)$/.test(c)) { op.kind = c; op.body = bodyFor(x, P, D); var b0 = op.body || op.like; op.like = b0; }
      return op;
    }
    function cellSegs(td) {
      var p = $('p', td); if (!p) { p = document.createElement('p'); p.className = 'u'; while (td.firstChild) p.appendChild(td.firstChild); td.appendChild(p); }
      p.removeAttribute('data-wp'); p.dataset.pid = SW.newPid(); base().wb[p.dataset.pid] = [hash(SW.pageText(p)), null, blockOf(p), clsOf(p)]; return [p.dataset.pid, segs(p)];
    }
    function idIn(n) { var o = ''; $$('p', n).forEach(function (p) { var id = p.dataset.pid || META.wp[p.dataset.wp]; if (!o && id && DOC.t[id] !== undefined) o = id; }); return o; }
    function tableOps(tb, tr, ops, lastId, have, changed) {
      if (tr.dataset.sent || tb.dataset.sent) return;
      var k = blockOf(tb);
      if (!idIn(tb)) {
        var P = pageParas(), i = P.findIndex(function (x) { return tb.contains(x.el); }), prev = ''; while (--i >= 0) if (P[i].id && P[i].k === k) { prev = P[i].id; break; }
        if (!prev) prev = META.wp[tb.closest('.sec').dataset.wp];
        ops.push({ op: 'table', after: prev, rows: $$('tr', tb).map(function (r) { return Array.from(r.cells).map(cellSegs); }) });
        tb.setAttribute('data-sent', '1'); changed[k] = 1; return;
      }
      if ($$('p', tr).some(function (p) { var id = p.dataset.pid || META.wp[p.dataset.wp]; return id && DOC.t[id] !== undefined; })) return;
      var up = tr.previousElementSibling, before = false; while (up && (!idIn(up) || $('th', up))) up = up.previousElementSibling;
      if (!up) { up = tr.nextElementSibling; while (up && !idIn(up)) up = up.nextElementSibling; before = !!up; }
      if (!up) { up = tr.previousElementSibling; while (up && !idIn(up)) up = up.previousElementSibling; }
      if (!up) return;
      ops.push({ op: 'row', near: idIn(up), before: before, cells: Array.from(tr.cells).map(cellSegs) });
      tr.setAttribute('data-sent', '1'); changed[k] = 1;
    }
    function rowDeletes(ops, D) {
      // a table line taken out: remove the row, not just its words
      var del = ops.filter(function (o) { return o.op === 'del'; }); if (!del.length) return;
      del.forEach(function (o) { if (rowOf[o.pid]) { var r = rowOf[o.pid]; if (!r.done) { r.done = 1; o.op = 'delrow'; } else o.op = 'skip'; } });
    }
    var rowOf = {};
    function noteRow(tr) { var r = { done: 0 }; $$('p', tr).forEach(function (p) { var id = p.dataset.pid || (META && META.wp[p.dataset.wp]); if (id) rowOf[id] = r; }); }

    /* photo rows: the server takes them out or adds them when the copy is made again */
    function forget(ps) { var s = base(); ps.forEach(function (p) { var id = p.dataset.pid || (META && META.wp[p.dataset.wp]); if (id) { delete s.wb[id]; delete s.wl[id]; ignore[id] = 1; } }); }
    function adopt(ids, w, have, B, D, changed) {
      var got = false;
      ids.forEach(function (id) {
        var i = w[id]; if (!i) ignore[id] = 1; if (!i || have[id]) return;
        var prev = have[i.prev], el;
        if (i.row) {
          var up = have[i.prevRow] && have[i.prevRow].el.closest('tr'); if (!up || up.closest('table.rev')) { ignore[id] = 1; return; }
          if (!i.row.every(function (r) { return !have[r]; })) { ignore[id] = 1; return; }
          var tr = up.cloneNode(true); tr.removeAttribute('data-sent');
          Array.from(tr.cells).forEach(function (td, n) { var pid = i.row[n]; td.innerHTML = '<p class="u"' + (pid ? ' data-pid="' + pid + '"' : '') + '></p>'; var p = td.firstChild; p.textContent = pid ? norm(D.t[pid]) : ''; if (!p.textContent) p.innerHTML = '<br>'; if (pid) { have[pid] = { el: p, id: pid, k: blockOf(up) }; B.wb[pid] = [hash(p.textContent), hash(D.t[pid]), blockOf(up), 'u']; } });
          up.after(tr); changed[blockOf(up)] = 1; got = true; return;
        }
        if (!prev) {
          var sec = $$('.sec', page).filter(function (s) { return META.wp[s.dataset.wp] === i.prev; })[0], ed = sec && $('.ed[data-k]', sec);
          if (!ed) { ignore[id] = 1; return; }
          el = mk(id, i, have, D); ed.prepend(el);
        } else {
          if (prev.el.closest('table')) { var tb = prev.el.closest('table'); if (tb.classList.contains('rev')) { ignore[id] = 1; return; } el = mk(id, i, have, D); tb.after(el); }
          else { el = mk(id, i, have, D); prev.el.after(el); }
        }
        have[id] = { el: el, id: id, k: blockOf(el) }; B.wb[id] = [hash(SW.pageText(el)), hash(D.t[id]), blockOf(el), clsOf(el)]; changed[blockOf(el)] = 1; got = true;
      });
      return got;
    }
    function mk(id, i, have, D) {
      var like = have[i.like], el = document.createElement(like && like.el.tagName === 'H3' ? 'h3' : 'p');
      el.className = like ? clsOf(like.el) : 'u'; if (el.tagName === 'H3') el.className = '';
      el.dataset.pid = id; el.textContent = norm(D.t[id]);
      var x = { el: el }, k = readLook(D.l[id] || 'u', 0).k; if (k !== (el.tagName === 'H3' ? 'h3' : clsOf(el)) && !(k === 'u' && /^(li|c)$/.test(clsOf(el)))) { setKind(x, k); el = x.el; }
      if (el.textContent && el.textContent.length === D.t[id].length) repaint(el, readLook(D.l[id] || 'u', D.t[id].length).f.map(function (q) { return el.tagName === 'H3' ? '' : q; }));
      if (!el.textContent) el.innerHTML = '<br>'; return el;
    }

    // ---- hover cards, choices, + and - ----
    var hoverT = 0;
    function elFor(m) {
      var cs = [];
      if (m.pid) { var x = pageParas().filter(function (y) { return y.id === m.pid; })[0]; if (x) cs = pieces(x.el).filter(function (s) { return s[4] && s[0] === m.tag; }).map(function (s) { return s[4]; }); }
      var hit = cs.filter(function (v) { return norm(v.textContent) === norm(m.text); })[0] || cs[0];
      if (!hit && m.tag.indexOf('st:f:') === 0) hit = page.querySelector('.v[data-f="' + CSS.escape(m.tag.slice(5)) + '"]');
      return hit || null;
    }
    function toHost(r) { var b = frame.getBoundingClientRect(); return { left: b.left + r.left, right: b.left + r.right, top: b.top + r.top, bottom: b.top + r.bottom, width: r.right - r.left, height: r.bottom - r.top }; }
    function onHover(m) {
      var v = elFor(m); if (!v || !v.classList.contains('v')) return;
      clearTimeout(hoverT);
      hoverT = setTimeout(function () { v._rect = toHost(m.rect && m.rect.right > m.rect.left ? m.rect : { left: m.x, right: m.x + 2, top: m.y - 8, bottom: m.y + 8 }); A.showHoverCard(v); }, 180);
    }
    function sendMenus() {
      if (!src) return;
      var out = {}; menuEls = {};
      pageParas().forEach(function (x) {
        if (!x.id || x.off) return;
        pieces(x.el).forEach(function (s) { if (!s[4]) return; var c = A.choices(s[4]); if (c && c.items.length) put(x.id + '|' + s[0], c); });
        var o = x.el.closest('[data-opt]') || $('[data-opt]', x.el); if (o) { var c2 = A.choices(o); if (c2) put(x.id + '|', c2); }
      });
      $$('.v[data-c][data-f]', page).forEach(function (v) { var c = A.choices(v); if (c && !out['|' + tagOf(v)]) put('|' + tagOf(v), c); });
      function put(k, c) { if (out[k]) return; out[k] = { title: c.title, items: c.items.map(function (i) { return i.label; }) }; menuEls[k] = c; }
      ask('menus', { menus: out }).catch(function () {});
    }
    function onChoice(m) {
      var c = menuEls[m.pid + '|' + m.tag] || menuEls['|' + m.tag] || menuEls[m.pid + '|']; if (!c || !c.items[m.n]) return;
      c.items[m.n].run(); local(); setTimeout(sendMenus, 50);
    }
    function onCaret(m) {
      caret = m;
      if (!m.pid) { bar.hidden = true; return; }
      var x = pageParas().filter(function (y) { return y.id === m.pid; })[0];
      if (!x || !A.barFor(x.el)) { bar.hidden = true; return; }
      var f = frame.getBoundingClientRect(), b = box.getBoundingClientRect();
      bar.style.top = (f.top - b.top + (m.top + m.bottom) / 2 - 14) + 'px';
      bar.style.left = (f.left - b.left + m.view.right - 130) + 'px';
    }
    function afterBar(el) { if (el) wantGo = { el: el }; allow(); sync(); if (wantGo && wantGo.el) { var id = wantGo.el.dataset.pid; wantGo = id ? { pid: id, sel: true } : null; } bar.hidden = true; }

    // ---- the two layers ----
    function idOf(el) { var x = pageParas().filter(function (y) { return y.el === el || y.el.contains(el); })[0]; return x && x.id && DOC && DOC.t[x.id] !== undefined ? x.id : ''; }
    /* show this line of Simplified View in the Word layer, at the same height */
    var wantAt = null;
    function toLine(at) {
      wantAt = null;
      if (!DOC || !frame) return Promise.resolve();
      var P = pageParas(), i = at.el ? P.findIndex(function (x) { return x.el === at.el || x.el.contains(at.el); }) : -1, id = '';
      if (i < 0 && at.el) i = P.findIndex(function (x) { return at.el.compareDocumentPosition(x.el) & 4; });
      if (at.first) return ask('go', { start: true }).catch(function () {});
      if (at.fig && DOC.t[META.wp[at.fig]] !== undefined) id = META.wp[at.fig];
      for (var j = i; j >= 0 && j < P.length && !id; j++) if (P[j].id && DOC.t[P[j].id] !== undefined) id = P[j].id;
      for (j = i; j >= 0 && !id; j--) if (P[j].id && DOC.t[P[j].id] !== undefined) id = P[j].id;
      if (!id) return Promise.resolve();
      return ask('go', { pid: id, top: Math.max(170, at.top - frame.getBoundingClientRect().top) }).catch(function () {});
    }
    /* the line of Simplified View that the Word layer is showing */
    function lineNow() {
      if (!ready || !DOC) return Promise.resolve(null);
      return Promise.race([ask('place'), new Promise(function (ok) { setTimeout(ok, 900); })]).then(function (r) {
        if (!r || !r.pid) return null;
        var have = {}; pageParas().forEach(function (x) { if (x.id) have[x.id] = x.el; });
        $$('figure.fig[data-wp]', page).forEach(function (f) { have[META.wp[f.dataset.wp]] = f; });
        var i = DOC.o.indexOf(r.pid), el = have[r.pid] || null;
        for (var j = i; j >= 0 && !el; j--) el = have[DOC.o[j]] || null;
        return { el: el, top: r.top === null || !frame ? null : r.top + frame.getBoundingClientRect().top };
      }, function () { return null; });
    }
    var planned = false; // a new copy is on its way
    function later(ms, must) {
      clearTimeout(reopenT); planned = true; if (must) broken = true;
      // pictures and parts: Word gets them in one go, once the person has stopped adding them
      reopenT = setTimeout(function () { planned = false; if (!on) return; if (!ready || (next && next.going)) { later(900); return; } if (stale() || broken) { broken = false; refresh(); } }, front || must ? ms || 1500 : Math.max(ms || 0, onlyParts() ? 2500 : 3500));
    }
    /* The connection was gone for a while. What the editor did in that time cannot be trusted: a new copy takes the page as it is */
    function reconnect() { if (!on) return; late = 0; if (!ready) { open(true); return; } later(front ? 300 : 1200, true); }
    /* A line sent from here that will not stay in this copy (the editor can hold on to a line after two people's changes
       cross): send it again, and if that does not help, carry on in a fresh copy. */
    var apartAt = 0, tries = 0, sig0 = '';
    function heal() { again = false; if (apartAt) apartAt = Math.min(apartAt, Date.now() - 6000); }
    /* The last safety net. Page and Word say different things for a while and nothing is on its way: first everything is sent once
       more, then Word gets a new copy, and that again and again with longer pauses, for as long as it takes. */
    setInterval(function () {
      if (!on || !ready || syncing || !DOC || front || A.offline()) return;
      if (!next && !planned && stale()) { later(0); return; } // a picture or a part that changed while Word was opening
      if (!behind()) { apartAt = 0; tries = 0; return; }
      var s = apart().join('|'), now = Date.now(); if (!apartAt || s !== sig0) { sig0 = s; apartAt = now; return; }
      if (next && next.going) return; var t = now - apartAt;
      if (t > 3000 && t < 7000) { tried = {}; var wb = base().wb; pageParas().filter(other).forEach(function (x) { delete wb[x.id]; }); // whatever was remembered about these lines is wrong
        allow(); ask('look').then(sync, function () {}); return; }
      if (t < 8000 + Math.min(tries, 6) * 9000) return;
      tries++; apartAt = now; tried = {}; late = 0; if (next) dropNext(); refresh();
    }, 2500);
    /* does Word say something else here? Lines in tables count too, as soon as Word has them */
    function other(x) {
      if (x.off || !x.id || !META) return false; var t = norm(SW.pageText(x.el)), d = DOC.t[x.id];
      return d === undefined ? !!t : t !== norm(d);
    }
    /* the lines that are still different, for the person to look at */
    function apart() { return DOC && META ? pageParas().filter(other).map(function (x) { return norm(SW.pageText(x.el)); }).concat(leftIn().map(function (id) { return 'Still in Word, but not on the page: ' + norm(DOC.t[id]); })) : []; }
    /* lines that were taken out here and are still in Word */
    function leftIn() { if (!DOC || !META) return []; var have = {}; pageParas().forEach(function (x) { if (x.id) have[x.id] = 1; }); return Object.keys(dels).filter(function (id) { return !have[id] && DOC.t[id] !== undefined && !!norm(DOC.t[id]); }); }
    /* is there wording on the page that Word does not have? */
    function behind() { return !!DOC && (pageParas().some(other) || leftIn().length > 0); }
    function inStep(n) {
      return sync().then(function () {
        if (!on || !behind() || n <= 0) return null;
        return new Promise(function (ok) { setTimeout(ok, 900); }).then(function () {
          if (!behind()) return null;
          allow(); // nobody else has passed these lines on: this window does
          if (n === 1) return refresh().then(function () { return new Promise(function (ok) { var c = 0, t = setInterval(function () { if ((ready && !syncing && !behind()) || ++c > 80 || !on) { clearInterval(t); ok(); } }, 250); }); });
          return inStep(n - 1);
        });
      });
    }
    function refresh() {
      if (!on) return Promise.resolve();
      if (!ready && front && caret) backTo = caret.pid || backTo;
      broken = false;
      // what was sent a moment ago has to be with the server before the next copy is made from it
      making++; var done = function () { making--; };
      var p = (ready ? soon(ask('look').then(sync), 6000).then(function () { if (Date.now() - lastSent > 6000) return null; return soon(ask('flush'), 3000).then(function () { return new Promise(function (ok) { setTimeout(ok, 450); }); }); }) : Promise.resolve()).then(A.saveNow).then(function () { return open(true); });
      p.then(done, done); return p;
    }
    /* what the person is told about the Word file */
    var making = 0, first = false; // first: the file is being made from the template
    function phase() {
      if (!on) return null; if (cover.classList.contains('bad') && !cover.hidden) return { k: 'bad', t: lastErr };
      if (!ready) return { k: first ? 'make' : 'open' };
      if (next || planned || broken || making || stale()) return { k: 'late' };
      return { k: syncing || again || behind() ? 'text' : 'ok' };
    }
    var toldAi = -1;
    function showSaved() {
      A.status('Synced'); var ai = (job().state && job().state.ai) || 0;
      if (ai && ai !== toldAi && !behind()) { toldAi = ai; A.api('POST', jobUrl('/claim'), { version: ai }).catch(function () { toldAi = -1; }); }
    }

    // ---- jumping through values ----
    function jump(el) {
      var x = pageParas().filter(function (y) { return y.el.contains(el); })[0], tag = tagOf(el);
      if (!DOC) return;
      var list = x && x.id ? (DOC.by[x.id] || []).filter(function (c) { return c[1] === tag; }) : DOC.c.filter(function (c) { return c[1] === tag; });
      var mine = x ? pieces(x.el).filter(function (s) { return s[0] === tag; }).map(function (s) { return s[4]; }).indexOf(el) : 0;
      var c = list[Math.max(0, mine)] || list[0];
      if (c) ask('go', { id: c[0] }).catch(function () {}); else if (x && x.id) ask('go', { pid: x.id }).catch(function () {});
    }

    // ---- finished file, changes ----
    /* what each line says in the copy of this window: the finished file has to say the same */
    function linesNow() { var o = {}; if (!ready || !DOC) return o; pageParas().forEach(function (x) { if (!x.id || x.off || DOC.t[x.id] === undefined || $('.fld', x.el)) return; var t = norm(SW.pageText(x.el)); if (t) o[x.id] = t; }); return o; } // the page's own words: the file takes them where it says something else
    function finish(toCard, again1) { // toCard: 'review' reads the finished report instead
      A.step(again1 ? 'Word needed a fresh copy. Trying once more.' : ready && phase().k === 'late' ? 'Word is taking in the last changes.' : 'Comparing every line with the Word file.');
      return (ready ? ask('look').then(function () { return inStep(3); }, function () {}).then(function () { return ask('flush'); }).catch(function () {}) : Promise.resolve()).then(function () { return new Promise(function (ok) { setTimeout(ok, 500); }); }).then(function () { return A.allSaved(15000); }).then(function (ok) {
        if (!ok) throw new Error('There is no connection at the moment, so the last changes are not in the report yet. Try again when it is back.'); return ready ? ask('pages', { ids: $$('section.sec[data-wp]', page).map(function (s) { return META.wp[s.dataset.wp]; }).filter(Boolean) }).catch(function () { return {}; }) : {}; }).then(function (pg) { A.step(toCard === 'review' ? 'Checking the finished report.' : 'Making the finished file.'); return A.api('POST', jobUrl(toCard === 'review' ? '/review' : toCard ? '/card' : '/finished'), { values: valuesNow(), groups: Object.assign(groupsNow(), again1 ? { force: [1] } : {}), pages: pg || {}, using: ready ? using : '', lines: linesNow() }, !toCard); }).catch(function (e) {
        // the editor lost touch with its copy: a new one takes what the page has, and then once more
        if (again1 || !on || !/not finished saving|not in step/.test(e.message)) throw e; A.step('Word needs a fresh copy. This takes a little longer.');
        return open(true).then(function () { return new Promise(function (ok) { var c = 0, t = setInterval(function () { if ((ready && !next && !syncing && !behind()) || ++c > 160 || !on) { clearInterval(t); ok(); } }, 250); }); }).then(function () { return finish(toCard, true); });
      });
    }
    function changes() {
      return A.api('POST', jobUrl('/save'), { using: ready ? using : '' }).then(function (m) {
        var W = { CHANGED: 'Changed', ADDED: 'Added', REMOVED: 'Removed', FORMAT: 'Formatting', STYLE: 'Style or numbering', PICTURE: 'Picture', LINKED: 'Linked detail', CONFLICT: 'Needs a look', WARN: 'Note' };
        var l = (m.log || []).slice().reverse();
        return { ok: m.ok, html: l.length ? '<ul class="ww-log">' + l.map(function (x) { return '<li class="' + esc(x[0]) + '"><b>' + (W[x[0]] || esc(x[0])) + '</b> <small>' + new Date(x[3] * 1000).toLocaleString('en-AU') + '</small>' + (x[0] === 'CHANGED' || x[0] === 'CONFLICT' ? '<del>' + esc(x[1]) + '</del><ins>' + esc(x[2]) + '</ins>' : '<span>' + esc(x[1]) + '</span>') + '</li>'; }).join('') + '</ul>' : '<p class="st-sub">Nothing has been changed in the Word file yet.</p>' };
      });
    }
    $('#ww-retry').addEventListener('click', function () { if (editor) close(); open(true); });

    return {
      /* the editor's own files, fetched before a job is opened, so that opening one takes less time */
      warm: function (url) {
        if (!url) return; var u = url.replace(/\/$/, '') + '/web-apps/apps/api/documents/';
        loadApi(u + 'api.js').catch(function () {});
        setTimeout(function () { if (on) return; var i = document.createElement('iframe'); i.src = u + 'preload.html'; i.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'; i.setAttribute('aria-hidden', 'true'); i.tabIndex = -1; document.body.appendChild(i); setTimeout(function () { i.remove(); }, 60000); }, 300);
      },
      /* load the Word layer underneath, out of sight */
      start: function () { if (on) return; on = true; box.hidden = false; box.inert = !front; open(false); },
      stop: function () { on = front = false; box.hidden = true; wantAt = null; page.prepend(bar); bar.hidden = true; close(); openSig = ''; },
      show: function (at) {
        front = true; touched = Date.now(); box.inert = false; box.appendChild(bar); bar.hidden = true; caret = null; tellFront(); if (ready && stale()) check(60);
        if (!on) { on = true; box.hidden = false; open(false); } else if (!editor && !cover.classList.contains('bad')) { /* still opening */ } else if (cover.classList.contains('bad')) open(true);
        if (ready) { sync().then(sendMenus); return toLine(at); }
        wantAt = at; return Promise.resolve();
      },
      hide: function () {
        return lineNow().then(function (l) {
          // what was typed in Word comes to the page first. From then on the page decides
          var last = ready ? soon(ask('look').then(function () { return settled(1500); }), 2500) : Promise.resolve();
          return last.then(function () { return l; });
        }).then(function (l) { front = false; tellFront(); if (ready) ask('flush').catch(function () {}); box.inert = true; wantAt = null; page.prepend(bar); bar.hidden = true; clearTimeout(hoverT); return l; });
      },
      find: function (id) { if (!META) return null; var w = Object.keys(META.wp).filter(function (k) { return META.wp[k] === id; })[0]; return w === undefined ? null : page.querySelector('[data-wp="' + w + '"]'); },
      active: function () { return front; }, /* Word View is in front, but nobody has done anything in it for two minutes */ quiet: function () { return front && ready && Date.now() - touched > 120000; }, running: function () { return on; }, isReady: function () { return on && ready; },
      phase: phase, retry: function () { $('#ww-retry').click(); }, idle: function () { return Date.now() - touched; },
      failed: function () { return cover.classList.contains('bad') ? lastErr : ''; },
      rendered: function (remote) {
        if (!on) return;
        if (!remote) check(1500); else check(4000);
        if (ready) sync();
      },
      local: local, sync: sync, refresh: refresh, reconnect: reconnect,
      /* everything on the page goes into Word and Word hands it to the server: before another window takes over */
      settle: function () { if (!ready) return Promise.resolve(); return ask('look').then(function () { return inStep(2); }).then(function () { return ask('flush'); }).then(function () { return A.api('POST', jobUrl('/save'), { using: using }); }).catch(function () {}); }, jump: jump, afterBar: afterBar, noteRow: noteRow, forget: forget, apart: apart, finish: finish, changes: changes,
      undo: function () { return ask('undo'); }, redo: function () { return ask('redo'); },
      reset: function () { return A.api('DELETE', jobUrl()).then(function () { var s = job().state; s.wb = {}; s.wv = {}; s.wl = {}; s.wd = {}; s.wkey = ''; $$('[data-sent]', page).forEach(function (n) { n.removeAttribute('data-sent'); }); if (editor) close(); return on ? open(true) : null; }); },
      debug: function () { return { doc: DOC, meta: META, key: key, syncing: syncing, base: job() && job().state, err: lastErr, stale: !!(META && ready && (next || stale())), behind: !!(META && ready && behind()) }; }
    };
  };
})(window);
