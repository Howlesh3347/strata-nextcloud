/* The photographs and observations window. Left: the observations, each with its photographs and one caption. Right: the
   gallery, with the chosen photograph large. What is made here is kept in state.pho and written into the report (the
   Observations and the photo appendix) when the window closes. Text changed in the report itself is read back on opening. */
(function (global) {
  'use strict';
  /* the photo box of the template: 17.38 cm wide and 9.98 cm high. A photograph always fills the height */
  var BOX = 6257290 / 3594450, HIGH = 3594450, FULL = 2600, LIGHT = 1100, LINE = 4920, PLACE = 'xxxxxxxxxxxx.';

  global.StrataObs = function (A, H) {
    var $ = A.$, $$ = A.$$, page = A.page, esc = A.esc, X = global.StrataExtract;
    var M = null, win = null, V = null, local = {}, jobId = '', saveT = 0, hoverT = 0, only = false, closing = false;
    /* messages stand in the window while it is open */
    function note(t) { if (!win || closing) { A.toast(t); return; } var n = document.createElement('div'); n.className = 'ob-undo ob-note'; n.setAttribute('role', 'status'); n.textContent = t; $$('.ob-note', win).forEach(function (o) { o.remove(); }); win.appendChild(n); setTimeout(function () { n.remove(); }, Math.max(4500, 1500 + 60 * t.length)); }
    function id() { return Math.random().toString(36).slice(2, 9); }
    function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
    function dot(s) { s = clean(s); return !s || /[.!?)]$/.test(s) ? s : s + '.'; }
    function model() { var s = A.job().state, m = s.pho; if (!m || Array.isArray(m) || !m.list) m = { docs: [], ph: [], list: [], view: {}, on: '' }; if (!m.view || Array.isArray(m.view)) m.view = {}; return m; }
    /* Ctrl+Z in the window: the observations, their photographs, captions, zoom and marks, step by step */
    var past = [], ahead = [], lastS = '', lastT = 0, lastF = null, lastPh = null;
    var lastB = '', lastW = false; function turnedOnes() { return M.ph.filter(function (p) { return p.tf; }).map(function (p) { return p.id; }); }
    function bare() { return JSON.stringify([M.list, M.view, turnedOnes()], function (k, v) { return k === 'crop' ? 0 : v; }); }
    function shot() { return JSON.stringify([M.list, M.view, turnedOnes()]); }
    function step0() { past = []; ahead = []; lastS = shot(); lastB = bare(); lastPh = M.ph.slice(); lastT = 0; lastF = null; }
    function log() {
      if (!win || closing) return; var s = shot(), f = document.activeElement, typing = f && /^(INPUT|TEXTAREA)$/.test(f.tagName); if (s === lastS && M.ph.length === lastPh.length) return;
      // letters typed after each other are one step, and so is one turn of the wheel
      var b = bare(), only1 = !typing && b === lastB, wheel = only1 && lastW && Date.now() - lastT < 500; lastB = b; lastW = only1;
      if (!wheel && !(typing && f === lastF && Date.now() - lastT < 1200)) { past.push([lastS, lastPh]); if (past.length > 80) past.shift(); }
      ahead = []; lastS = s; lastPh = M.ph.slice(); lastT = Date.now(); lastF = typing ? f : null;
    }
    var TURNS = {};
    function undo(redo) {
      if (closing || win.classList.contains('busy')) { note('One moment, a photograph is still being turned or added'); return; }
      log(); var from = redo ? ahead : past, to = redo ? past : ahead; if (!from.length) { note(redo ? 'Nothing to redo' : 'Nothing to undo'); return; }
      var f = document.activeElement, sl = f && f.classList.contains('oc-cap') && f.closest('[data-s]'); to.push([lastS, lastPh]); var s = from.pop(), v = JSON.parse(s[0]);
      M.list = v[0]; M.view = v[1]; s[1].forEach(function (p) { if (M.ph.indexOf(p) < 0) M.ph.push(p); }); M.ph = M.ph.filter(function (p) { return s[1].indexOf(p) >= 0 || (!p.tf && !s[1].some(function (q) { for (var t = q.tf; t; t = TURNS[t]) if (t === p.id) return true; return false; })); }); /* photographs added since stay; of a turned one only the copy of that step */ M.ph.sort(function (a, b) { var i = s[1].indexOf(a), j = s[1].indexOf(b); return (i < 0 ? 1e6 : i) - (j < 0 ? 1e6 : j); }); lastS = s[0]; lastPh = M.ph.slice(); lastF = null;
      if (!slot(M.on)) M.on = ''; active(); var k = V && V.k, vp = V && V.ph, was0 = V && (s[1].concat(M.ph, lastPh).filter(function (p) { return p.id === V.ph; })[0] || TURNS[V.ph] && { tf: TURNS[V.ph] } || {}).tf; draw1(); if (V) { var at0 = k && every().filter(function (q) { return q.x.k === k; })[0], ph0 = at0 ? at0.x.ph : rec(vp) ? vp : (M.ph.filter(function (p) { return p.id === was0 || p.tf === vp; })[0] || M.ph[0] || {}).id; if (ph0) show(ph0, at0 ? k : ''); } if (sl && slot(sl.dataset.s)) drawSlots(sl.dataset.s); $$('.ob-undo', win).forEach(function (o) { o.remove(); }); keep();
    }
    function keep(now) { if (!A.job() || A.job().id !== jobId || !M) return; log(); A.job().state.pho = M; clearTimeout(saveT); saveT = setTimeout(function () { saveT = 0; if (A.job() && A.job().id === jobId) A.save(); }, now ? 0 : 900); }
    /* only the small copy is there: the window was closed before the good one had been sent */
    function half(p) { return !p.img && !(local[p.id] && local[p.id].full); }
    function rec(pid) { return M.ph.filter(function (x) { return x.id === pid; })[0]; }
    function slot(sid) { return M.list.filter(function (x) { return x.id === sid; })[0]; }
    function points() { return M.list.filter(function (x) { return x.p; }); }
    /* every place a photograph has in an observation. flat: without the ones that only point at a photograph shown before (same) */
    function every() { var o = [], k = {}; points().forEach(function (s) { s.p.forEach(function (x) { o.push({ s: s, x: x }); }); }); o.forEach(function (q) { if (!q.x.same) k[q.x.k] = 1; }); o.forEach(function (q) { if (q.x.same && !k[q.x.same]) { var was = q.x.same; delete q.x.same; k[q.x.k] = 1; o.forEach(function (z) { if (z.x.same === was) z.x.same = q.x.k; }); } }); return o; }
    function flat() { return every().filter(function (q) { return !q.x.same; }); }
    function numbers() { var by = {}, k = {}; flat().forEach(function (q, i) { (by[q.x.ph] = by[q.x.ph] || []).push(i + 1); k[q.x.k] = i + 1; }); every().forEach(function (q) { if (q.x.same) k[q.x.k] = k[q.x.same]; }); return { ph: by, k: k }; }
    function active() { var s = slot(M.on); if (s && s.p) return s; s = points().pop(); if (!s) { s = { id: id(), c: '', p: [] }; M.list.push(s); } M.on = s.id; return s; }

    // ---- two lines at most, measured in the report's own letters ----
    var ruler = document.createElement('canvas').getContext('2d');
    function lines(t, no) {
      ruler.font = '400 110px "Segoe UI", Selawik, "Open Sans", Arial, sans-serif'; var sp = ruler.measureText(' ').width, w = 0, n = 1;
      ('Photograph ' + (no > 99 ? 888 : no > 9 || !no ? 88 : 8) + ': ' + dot(t)).split(' ').forEach(function (x) { var l = ruler.measureText(x).width; if (w && w + sp + l > LINE) { n++; w = l; } else w += (w ? sp : 0) + l; while (w > LINE) { n++; w -= LINE; } });
      return { n: n, left: Math.max(0, Math.floor(((2 - n) * LINE + LINE - w) / ruler.measureText('n').width) - 1) };
    }
    /* Typing stops at the end of the second line. A longer text that is pasted is cut at a word: the pasted words, never
       the ones that were there. no: the highest photograph number this caption stands behind */
    function hold(ta, set, say, no) {
      var ok = ta.value, full = false, half = false, num = no || function () { return 0; };
      function fits(v) { return lines(v, num()).n <= 2; }
      function show() { if (ta.classList.contains('oc-cap')) setTimeout(function () { ta.style.height = 'auto'; ta.style.height = Math.max(60, ta.scrollHeight + 2) + 'px'; }, 0); var l = lines(ta.value, num()); say.textContent = !clean(ta.value) ? '' : l.n > 2 ? 'Longer than two lines. Shorten it, or the next photograph moves to another page.' : l.n === 2 && l.left < 25 ? (l.left > 2 ? 'About ' + l.left + ' letters left' : 'Two lines are full') : ''; say.classList.toggle('bad', l.n > 2); }
      ta.addEventListener('input', function (e) {
        var v = ta.value.replace(/[\r\n]+/g, ' '), at = ta.selectionStart, more = v.length > ok.length;
        if (more && fits(ok) && (full || !fits(v))) {
          if (/Paste|Drop/.test(e.inputType || '')) {
            // what stands behind the cursor was there before; the words in front of it that are new are the pasted ones
            var end = v.slice(at), a = 0; while (a < ok.length - end.length && ok[a] === v[a]) a++;
            var w = v.slice(a, at).split(' '); var lw = ''; while (w.length && !fits(v.slice(0, a) + w.join(' ') + end)) lw = w.pop();
            // one long word (a web address, a file path): as much of it as there is room for
            if (lw.length > 40) { var hd = v.slice(0, a) + w.join(' ') + (w.length ? ' ' : ''), lo = 0, hi = lw.length; while (lo < hi) { var md = (lo + hi + 1) >> 1; if (fits(hd + lw.slice(0, md) + end)) lo = md; else hi = md - 1; } if (lo) w.push(lw.slice(0, lo)); }
            v = v.slice(0, a) + w.join(' ') + end; at = v.length - end.length; note('Cut to two lines');
          } else { at = Math.max(0, at - (v.length - ok.length)); ta.value = ok; ta.selectionStart = ta.selectionEnd = at; half = half || (!full && at === ok.length && /\S/.test(e.data || '') && /\S$/.test(ok)); full = true; show(); say.textContent = 'Two lines is the most that fits'; say.classList.add('bad'); return; }
        }
        if (v !== ta.value) { ta.value = v; ta.selectionStart = ta.selectionEnd = Math.min(at, v.length); }
        if (!more) full = half = false;
        ok = v; set(v); show(); keep();
      });
      // a word that was stopped halfway goes when the caption is left
      ta.addEventListener('blur', function () { if (!half) return; half = full = false; ok = ta.value = ta.value.replace(/[\s,;]*\S+$/, ''); set(ok); show(); keep(); });
      show();
    }

    // ---- pictures: one for the screen and the editor, one for the finished report ----
    function size(b, max, q) {
      var k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
      return new Promise(function (ok) { c.toBlob(function (o) { ok({ blob: o, w: c.width, h: c.height }); }, 'image/jpeg', q); });
    }
    function prep(file, name) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (b) {
        return Promise.all([size(b, b.width / b.height > 2 ? FULL * 2 : FULL, 0.88), size(b, LIGHT, 0.8)]).then(function (r) { b.close(); return { full: r[0], lo: r[1] }; });
      }, function () { throw new Error('“' + name + '” is not a picture the browser can open' + (/\.hei[cf]$/i.test(name) ? '. Save iPhone HEIC photos as JPG first.' : '.')); });
    }
    function url(p) { return (local[p.id] && local[p.id].url) || p.lo || p.img; }
    /* The originals wait on this computer until they are saved: closing the page in the middle does not lose the good copy */
    var DB = null, DAY = 864e5;
    function shelf(mode, fn) {
      DB = DB || new Promise(function (ok, no) { try { var r = global.indexedDB.open('strata-photographs', 1); r.onupgradeneeded = function () { r.result.createObjectStore('p'); }; r.onsuccess = function () { ok(r.result); }; r.onerror = no; } catch (e) { no(e); } });
      return DB.then(function (d) { return new Promise(function (ok, no) { var t = d.transaction('p', mode), v = fn(t.objectStore('p')); t.oncomplete = function () { ok(v && 'result' in v ? v.result : null); }; t.onerror = t.onabort = no; }); }).catch(function () { return null; });
    }
    function shelve(p, l) { shelf('readwrite', function (s) { s.put({ t: Date.now(), full: l.full, lo: l.lo }, jobId + '/' + p.id); }); }
    function unshelve(job, id) { shelf('readwrite', function (s) { s.delete(job + '/' + id); }); }
    /* photographs of this job that did not get all the way up: they go on from here, without being added again */
    function cut() { return (((A.job() || {}).state || {}).pho || {}).ph ? A.job().state.pho.ph.filter(function (p) { return (!p.img || !p.lo) && !local[p.id]; }) : []; }
    function goOn(p) { var l = local[p.id]; if (l && !p.lo) send(p, 'lo'); if (l && l.full && !p.img) send(p, 'full'); }
    function resume() {
      var job = jobId, l = M.ph.filter(function (p) { return (!p.img || !p.lo) && !local[p.id]; }), n = 0;
      shelf('readwrite', function (s) { var c = s.openCursor(); c.onsuccess = function () { var x = c.result; if (!x) return; if (Date.now() - x.value.t > 30 * DAY) x.delete(); x.continue(); }; });
      return Promise.all(l.map(function (p) { return shelf('readonly', function (s) { return s.get(job + '/' + p.id); }).then(function (v) { if (!v || !v.full || !v.full.blob || jobId !== job || local[p.id]) return; n++; local[p.id] = { url: URL.createObjectURL(v.lo.blob), full: v.full, lo: v.lo }; }); })).then(function () { return n; });
    }
    /* going up: the light ones first, then the originals of photographs in use, then the rest */
    var queue = [], busy = 0, jobs = {}, down = false;
    function send(p, what) {
      var k = p.id + what; if (jobs[k]) return jobs[k];
      var j = { p: p, what: what }; j.done = new Promise(function (ok, no) { j.ok = ok; j.no = no; }); j.done.catch(function () {}); jobs[k] = j.done; queue.push(j); pump(); return j.done;
    }
    function pump() {
      while (busy < 3 && queue.length) {
        var used = M ? numbers().ph : {}, best = 0; queue.forEach(function (q, i) { if (rank(q) < rank(queue[best])) best = i; });
        run(queue.splice(best, 1)[0]);
      }
      function rank(q) { return q.what === 'lo' ? 0 : used[q.p.id] ? 1 : 2; }
      said();
    }
    function run(j) {
      busy++; var l = local[j.p.id], d = l && l[j.what], job = jobId, mm = M, fd = new FormData(), n = 'ph-' + j.p.id + (j.what === 'lo' ? '-s' : '') + '.jpg', tries = 0;
      if (!d) { busy--; j.no(new Error('gone')); pump(); return; }
      fd.append('file', new File([d.blob], n, { type: 'image/jpeg' }));
      (function go() { return A.api('POST', '/jobs/' + encodeURIComponent(job) + '/sources', fd)
        // without a connection it waits for one: a photograph is never given up because of that
        .catch(function (e) { if (e.off) down = true; else if (++tries > 3) throw e; said(); return new Promise(function (ok) { setTimeout(ok, e.off ? 4000 : 1500 * tries); }).then(go); }); })()
      .then(function (u) {
        down = false; j.p[j.what === 'lo' ? 'lo' : 'img'] = u.url; if (j.what === 'full') { delete l.full; unshelve(job, j.p.id); } busy--; j.ok(); if (mm === M) keep(); pump();
      }, function (e) { busy--; delete jobs[j.p.id + j.what]; j.no(e); note('A photograph could not be saved: ' + e.message); pump(); });
    }
    function said() { var s = win && $('.ob-say', win); if (s && !closing) { var n = queue.length + busy; s.textContent = work ? work : n && down ? 'No connection. ' + n + (n === 1 ? ' picture waits' : ' pictures wait') + ' for it' : n ? 'Saving ' + n + (n === 1 ? ' picture' : ' pictures') : ''; } }
    var work = '';

    // ---- adding photographs ----
    /* list: [{name, blob or get(), doc}], in the order they were chosen */
    function bring(list, into) {
      var added = [], bad = [], job = jobId; X.lost();
      work = 'Getting the photographs…'; said(); if (win) win.classList.add('busy');
      return list.reduce(function (P, d) {
        return P.then(function () { return d.blob ? d.blob : d.get(); }).then(function (b) { return X.get(b, d.name, function (t) { work = 'Reading ' + t; said(); }); }).then(function (r) {
          X.lost().forEach(function (n) { bad.push('“' + n + '” cannot be opened by the browser. Save it as JPG first'); });
          if (!r.length) { if (!bad.length) bad.push('No photographs in “' + d.name + '”'); return null; }
          return r.reduce(function (Q, f, i) {
            return Q.then(function () { if (job !== jobId || !M) return null; work = d.name + ': photograph ' + (i + 1) + ' of ' + r.length; said(); return prep(f.file, f.name); }).then(function (z) {
              if (!z || !M) return;
              // one of which only the small copy had arrived: this is the good one for it
              var half = M.ph.filter(function (q) { return !q.img && !(local[q.id] && local[q.id].full) && q.n === f.name && Math.abs(q.w / q.h - z.full.w / z.full.h) < 0.01; })[0];
              if (half) { local[half.id] = { url: URL.createObjectURL(z.lo.blob), full: z.full, lo: z.lo }; shelve(half, local[half.id]); if (!half.lo) send(half, 'lo'); send(half, 'full'); added.push(half); return; }
              var p = { id: id() + id().slice(0, 3), n: f.name, d: d.doc || '', w: z.full.w, h: z.full.h, img: '', lo: '' };
              local[p.id] = { url: URL.createObjectURL(z.lo.blob), full: z.full, lo: z.lo }; shelve(p, local[p.id]); M.ph.push(p); added.push(p); send(p, 'lo'); send(p, 'full');
              if (into) into.p.push({ k: id(), ph: p.id, crop: fit(p), m: [] });
              if (win && !$('.ob-src', win)) { drawThumbs(); if (!V || !rec(V.ph)) show(p.id); if (into) drawSlots(); }
            }, function (e) { bad.push(e.message); });
          }, Promise.resolve()).then(function () { if (d.doc && M && M.docs.indexOf(d.doc) < 0 && added.some(function (p) { return p.d === d.doc; })) M.docs.push(d.doc); });
        }).catch(function (e) { bad.push(e.message); });
      }, Promise.resolve()).then(function () {
        work = ''; if (win) win.classList.remove('busy'); said(); keep(); added.bad = bad.length; if (bad.length) note((added.length ? added.length + (added.length === 1 ? ' photograph' : ' photographs') + ' in the gallery. ' : '') + H.allBad(bad));
        return added;
      });
    }
    /* the documents of the job, and anything from the computer. The gold numbers are the order they were chosen in */
    function sources() {
      if (!win || $('.ob-src', win)) return;
      var docs = ((A.job().docs) || []).filter(function (d) { return X.kind(d.filename, d.mime); }).map(function (d) { return { name: d.filename, doc: String(d.id), kind: X.kind(d.filename, d.mime), get: function () { return fetch(docUrl(d), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('“' + d.filename + '” could not be opened'); return r.blob(); }); } }; });
      docs.sort(function (a, b) { return (a.kind === 'pic') - (b.kind === 'pic') || a.name.localeCompare(b.name, undefined, { numeric: true }); });
      var seen = {}; docs = docs.filter(function (d) { var k = d.name; if (seen[k] && d.kind !== 'pic') return false; seen[k] = 1; return true; });
      var pick = [], el = document.createElement('div'); el.className = 'ob-src'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Add photographs');
      el.innerHTML = '<div class="os-card"><h2>Where are the photographs?</h2><p class="os-lead">Choose documents or pictures. They are taken in the order you choose them.</p><div class="os-list"></div>' +
        '<label class="os-drop"><input type="file" multiple accept=".pdf,.docx,.eml,.zip,image/*"><strong>Drop photographs or documents here</strong><span>or click to choose them from this computer</span></label>' +
        '<div class="os-foot"><button type="button" class="ob-btn os-no">' + (M.ph.length ? 'Back' : 'Close') + '</button><button type="button" class="ob-btn pri os-ok">Get photographs</button></div></div>';
      var L = $('.os-list', el), NAME = { pdf: 'PDF', docx: 'Word', eml: 'Email', zip: 'Zip', pic: 'Picture' };
      function draw() {
        L.textContent = '';
        if (!docs.length) L.innerHTML = '<p class="os-none">This job has no documents with photographs yet.</p>';
        docs.forEach(function (d) {
          var n = pick.indexOf(d), had = d.doc && M.docs.indexOf(d.doc) >= 0 && M.ph.some(function (p) { return p.d === d.doc; }) && !M.ph.some(function (p) { return p.d === d.doc && half(p); }), b = document.createElement('button'); b.type = 'button'; b.className = 'os-it' + (n >= 0 ? ' on' : ''); b.setAttribute('aria-pressed', n >= 0);
          b.innerHTML = '<i class="ob-n' + (n >= 0 ? '' : ' none') + '">' + (n >= 0 ? n + 1 : '') + '</i><span class="os-name">' + esc(d.name) + '</span><span class="os-kind">' + (had ? 'Already in the gallery' : NAME[d.kind]) + '</span>';
          b.disabled = !!had; b.addEventListener('click', function () { var i = pick.indexOf(d); if (i >= 0) pick.splice(i, 1); else pick.push(d); draw(); }); L.appendChild(b);
        });
        $('.os-ok', el).textContent = pick.length ? 'Get photographs from ' + pick.length : 'Get photographs'; $('.os-ok', el).classList.toggle('dim', !pick.length);
      }
      function files(fs) { files1(fs).forEach(function (d) { docs.push(d); pick.push(d); }); draw(); L.scrollTop = L.scrollHeight; }
      $('input', el).addEventListener('change', function () { files(this.files); this.value = ''; });
      el.addEventListener('dragover', function (e) { e.preventDefault(); e.stopPropagation(); $('.os-drop', el).classList.add('hot'); });
      el.addEventListener('dragleave', function (e) { if (!el.contains(e.relatedTarget)) $('.os-drop', el).classList.remove('hot'); });
      el.addEventListener('drop', function (e) { e.preventDefault(); e.stopPropagation(); $('.os-drop', el).classList.remove('hot'); files(e.dataTransfer.files); });
      $('.os-no', el).addEventListener('click', function () { el.remove(); if (!M.ph.length && !points().some(function (s) { return clean(s.c); })) done(); else draw1(); });
      $('.os-ok', el).addEventListener('click', function () { if (!pick.length) { note('Choose a document or a picture first'); return; } el.remove(); draw1(); bring(pick).then(function (r) { if (r.length && !r.bad) note(r.length + (r.length === 1 ? ' photograph' : ' photographs') + ' in the gallery'); if (win) draw1(); }); });
      $('.ob-main', win).appendChild(el); draw(); ($('.os-it:not(:disabled)', el) || $('.os-no', el)).focus();
    }
    function files1(fs) {
      var ok = [], no = []; Array.from(fs || []).forEach(function (f) { (X.kind(f.name, f.type) ? ok : no).push(f); });
      if (no.length) note('“' + no[0].name + '” has no photographs that can be used');
      return ok.sort(function (a, b) { return X.kind(a.name, a.type) === 'pic' && X.kind(b.name, b.type) === 'pic' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : 0; }).map(function (f) { return { name: f.name, kind: X.kind(f.name, f.type), blob: f, doc: '' }; });
    }
    function docUrl(d) { return A.base + '/jobs/' + encodeURIComponent(A.job().id) + '/docs/' + encodeURIComponent(d.id) + '?inline=1'; }

    // ---- a picture, cropped and marked ----
    /* fills the height of the box. Only a picture wider than the box loses its sides */
    function fit(p) { var r = p.w / p.h; if (r <= BOX) return [0, 0, 1, 1]; var c = BOX / r; return [(1 - c) / 2, 0, (1 + c) / 2, 1]; }
    function face(src, w, h, crop, marks) {
      var c = crop || [0, 0, 1, 1], cw = c[2] - c[0], ch = c[3] - c[1], pos = function (a, d) { return d > 0.9999 ? 0 : a / (1 - d) * 100; }, im = [], sz = [], at = [];
      if (marks && marks.length) {
        var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), k = ch * h / HIGH; s.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        s.setAttribute('viewBox', [c[0] * w, c[1] * h, cw * w, ch * h].join(' ')); s.setAttribute('width', Math.round(cw * w)); s.setAttribute('height', Math.round(ch * h)); s.setAttribute('preserveAspectRatio', 'none');
        marks.forEach(function (m) { var g = A.drawMark(m, cw * w, k); $$('.grip,[fill="transparent"],[stroke="transparent"]', g).forEach(function (x) { x.remove(); }); s.appendChild(g); });
        im.push('url("data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(s)).replace(/'/g, '%27') + '")'); sz.push('100% 100%'); at.push('0 0');
      }
      im.push('url("' + src + '")'); sz.push(100 / cw + '% ' + 100 / ch + '%'); at.push(pos(c[0], cw) + '% ' + pos(c[1], ch) + '%');
      return { backgroundImage: im.join(','), backgroundSize: sz.join(','), backgroundPosition: at.join(','), backgroundRepeat: 'no-repeat', aspectRatio: cw * w + ' / ' + ch * h };
    }

    // ---- the large picture ----
    var stage = null, img = null, svg = null, S = { z: 1, x: 0, y: 0 };
    function marksNow() { return V.m; }
    function geo() { var r = stage.getBoundingClientRect(), p = rec(V.ph), s0 = r.height / p.h; var fw = Math.min(r.width, r.height * p.w / p.h); return { w: r.width, h: r.height, p: p, s: s0 * S.z, r: r, fw: fw, ox: (r.width - fw) / 2 }; }
    function pin() { var g = geo(), W = g.p.w * g.s, Hh = g.p.h * g.s; S.y = Math.min(0, Math.max(g.h - Hh, S.y)); S.x = Math.min(g.ox, Math.max(g.ox + g.fw - W, S.x)); }
    function cropNow() { var g = geo(), W = g.p.w * g.s, Hh = g.p.h * g.s, f = function (v) { return Math.round(Math.max(0, Math.min(1, v)) * 1e5) / 1e5; }; return [f((g.ox - S.x) / W), f(-S.y / Hh), f((g.ox + g.fw - S.x) / W), f((g.h - S.y) / Hh)]; }
    function fromCrop(c) { var p = rec(V.ph), r = stage.getBoundingClientRect(); S.z = Math.max(1, Math.min(8, 1 / (c[3] - c[1]))); var s = r.height / p.h * S.z; S.x = r.width / 2 - (c[0] + c[2]) / 2 * p.w * s; S.y = -c[1] * p.h * s; pin(); }
    function lay() {
      if (!V || !rec(V.ph)) return; pin(); var g = geo();
      [img, svg].forEach(function (n) { n.style.width = g.p.w * g.s + 'px'; n.style.height = g.p.h * g.s + 'px'; n.style.left = S.x + 'px'; n.style.top = S.y + 'px'; });
      var fr = $('.ov-frame', stage); fr.style.left = g.ox + 'px'; fr.style.width = g.fw + 'px'; fr.hidden = g.ox < 1;
      svg.setAttribute('viewBox', '0 0 ' + g.p.w + ' ' + g.p.h); svg.textContent = ''; var k = g.p.h / S.z / HIGH;
      marksNow().forEach(function (m, i) { var n = A.drawMark(m, g.p.w / S.z * 0.8, k); n.setAttribute('class', 'gd' + (i === V.sel ? ' sel' : '')); n.setAttribute('data-i', i); svg.appendChild(n); });
      $('.ov-z', win).value = Math.round(Math.log(S.z) / Math.log(8) * 100); $('.ov-rm', win).hidden = V.sel < 0;
    }
    /* show a photograph of the gallery, or one that is in an observation */
    function show(pid, k, peek) {
      var p = rec(pid); if (!p || !win) return;
      var pl = k ? every().filter(function (q) { return q.x.k === k; })[0] : null, was = pl ? pl.x : M.view[pid] || {};
      V = { ph: pid, k: pl ? k : '', m: JSON.parse(JSON.stringify(was.m || [])), sel: -1, peek: !!peek, sure: V && peek ? (V.peek ? V.sure : { ph: V.ph, k: V.k }) : null };
      $('.ob-view', win).classList.remove('none'); if (img.dataset.of !== pid) { img.dataset.of = pid; img.src = url(p); }
      fromCrop(was.crop || fit(p)); lay(); label();
      // the sharper one follows for zooming in
      if (!peek && p.img && p.img !== p.lo) { var big = new Image(); big.onload = function () { if (V && V.ph === pid) img.src = p.img; }; big.src = p.img; }
      if (!peek) mark();
    }
    function label() {
      var i = M.ph.indexOf(rec(V.ph)), n = numbers(), at = V.k ? [n.k[V.k]] : n.ph[V.ph] || [], s = active(), j = points().indexOf(s) + 1;
      $('.ov-name', win).textContent = V.k ? 'Photograph ' + at[0] + ' of the report' : (i + 1) + ' of ' + M.ph.length + (at.length ? ', in the report as ' + at.join(' and ') : '');
      $('.ov-from', win).textContent = rec(V.ph).n;
      var b = $('.ov-add', win); b.textContent = V.k ? 'Back to the gallery' : 'Add to observation ' + j; b.classList.toggle('pri', !V.k);
      $('.ov-del', win).hidden = !!V.k || at.length > 0;
    }
    function mark() { $$('.og-it', win).forEach(function (b) { b.classList.toggle('cur', !!V && !V.k && b.dataset.p === V.ph); }); $$('.oc-t', win).forEach(function (b) { b.classList.toggle('cur', !!V && !!V.k && b.dataset.k === V.k); }); }
    function stored() {
      if (!V) return; V.peek = false; var c = cropNow();
      if (V.k) { var q = every().filter(function (q) { return q.x.k === V.k; })[0]; if (q && q.x.same) { delete q.x.same; note('This observation now shows the photograph once more, with its own zoom and marks'); setTimeout(function () { drawSlots(); drawThumbs(); label(); }, 0); } if (q) { q.x.crop = c; q.x.m = JSON.parse(JSON.stringify(V.m)); var t = $('.oc-t[data-k="' + V.k + '"] .oc-pic', win); if (t) Object.assign(t.style, face(url(rec(V.ph)), rec(V.ph).w, rec(V.ph).h, c, V.m)); } }
      else M.view[V.ph] = { crop: c, m: JSON.parse(JSON.stringify(V.m)) };
      keep();
    }
    function zoom(z, cx, cy) { var g = geo(); if (cx === undefined) { cx = g.w / 2; cy = g.h / 2; } z = Math.max(1, Math.min(8, z)); var f = z / S.z; S.x = cx - (cx - S.x) * f; S.y = cy - (cy - S.y) * f; S.z = z; lay(); stored(); }
    function step(d) {
      if (!V) return; var l, i;
      if (V.k) { l = every(); i = l.findIndex(function (q) { return q.x.k === V.k; }) + d; if (l[i]) show(l[i].x.ph, l[i].x.k); return; }
      l = shown(); i = l.findIndex(function (p) { return p.id === V.ph; }) + d; if (l[i]) { show(l[i].id); var t = $('.og-it[data-p="' + l[i].id + '"]', win); if (t) t.scrollIntoView({ block: 'nearest' }); }
    }
    /* into the observation that is open, with the zoom and place it has now */
    function add(pid, to, at) {
      var s = to || active(), p = rec(pid); if (!p) return;
      var mine = V && V.ph === pid && !V.k, v = M.view[pid] || {}, x = { k: id(), ph: pid, crop: mine ? cropNow() : v.crop || fit(p), m: JSON.parse(JSON.stringify((mine ? V.m : v.m) || [])) };
      // already in the report for another observation: that one is pointed at, instead of printing the photograph twice
      var first = flat().filter(function (q) { return q.x.ph === pid && q.s !== s; })[0], z0 = function (c, m) { return JSON.stringify([(c || fit(p)).map(function (n) { return Math.round(n * 200); }), m || []]); };
      if (first && (z0(first.x.crop, first.x.m) === z0(x.crop, x.m) || !M.view[pid])) { x.same = first.x.k; x.crop = first.x.crop; x.m = JSON.parse(JSON.stringify(first.x.m || [])); }
      s.p.splice(at === undefined ? s.p.length : at, 0, x); M.on = s.id; send1(p); keep(); drawSlots(); drawThumbs(); if (V) label(); return x;
    }
    function send1(p) { if (local[p.id] && local[p.id].full && !p.img) send(p, 'full'); pump(); }
    function addShown() {
      if (!V) return; if (V.k) { show(V.ph); return; }
      var l = shown(), i = l.findIndex(function (p) { return p.id === V.ph; }), cur = V.ph; add(cur);
      // on to the next one that is not used yet
      var n = numbers().ph, r = l.slice(i + 1).filter(function (p) { return !n[p.id]; })[0]; if (r) show(r.id); else { label(); mark(); }
    }
    function tool(t) {
      if (!V) return; var c = cropNow(), p = rec(V.ph), W = (c[2] - c[0]) * p.w, Hh = (c[3] - c[1]) * p.h, x = c[0] * p.w + W / 2, y = c[1] * p.h + Hh / 2, d = Math.min(W, Hh), r = Math.round;
      V.m.push(t === 'circle' ? { t: 'circle', cx: r(x), cy: r(y), w: r(d * 0.36), h: r(d * 0.36), rot: 0 } : t === 'arrow' ? { t: 'arrow', x: r(x - d * 0.22), y: r(y - d * 0.22), ax: r(x), ay: r(y) } : t === 'box' ? { t: 'box', cx: r(x), cy: r(y), w: r(d * 0.5), h: r(d * 0.32), rot: 0 } : { t: 'tag', text: 'Label', x: r(x - d * 0.2), y: r(y - d * 0.25), ax: r(x), ay: r(y) });
      V.sel = V.m.length - 1; lay(); stored(); if (t === 'tag') word(V.sel);
    }
    function word(i) { var L = V.m[i], t = prompt('Words on the label', L.text || ''); if (t === null) return; if (clean(t)) L.text = clean(t); else V.m.splice(i, 1); V.sel = -1; lay(); stored(); }
    function unmark() { if (V && V.sel >= 0) { V.m.splice(V.sel, 1); V.sel = -1; lay(); stored(); } }
    var turning = false, again2 = 0; // Turn pressed again while one turn is still being made
    function turn() {
      var p = V && rec(V.ph); if (!p) return; if (win.classList.contains('busy')) { if (turning) again2++; else note('One moment, photographs are still being added'); return; } win.classList.add('busy'); turning = true;
      var src = local[p.id] && local[p.id].full ? Promise.resolve(local[p.id].full.blob) : fetch(p.img || p.lo, { credentials: 'same-origin' }).then(function (r) { return r.blob(); });
      src.then(createImageBitmap).then(function (b) {
        var c = document.createElement('canvas'); c.width = b.height; c.height = b.width; var x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(Math.PI / 2); x.drawImage(b, -b.width / 2, -b.height / 2);
        return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.92); });
      }).then(function (b) { return prep(b, p.n); }).then(function (z) {
        // a turned photograph is a new picture everywhere it is used; its crop starts again, its marks turn along
        var zf = z.full.w / (p.h || z.full.w), turned = function (m) { return (m || []).map(function (L0) { var L = JSON.parse(JSON.stringify(L0)); [['x', 'y'], ['ax', 'ay'], ['cx', 'cy']].forEach(function (a) { if (L[a[0]] == null || L[a[1]] == null) return; var x0 = L[a[0]]; L[a[0]] = ((p.h || 0) - L[a[1]]) * zf; L[a[1]] = x0 * zf; }); if (L.w != null && L.h != null && L.t !== 'tag') { var w0 = L.w; L.w = L.h * zf; L.h = w0 * zf; } return L; }); };
        var q = { tf: p.id, o: { id: p.id, n: p.n, d: p.d, w: p.w, h: p.h, img: p.img, lo: p.lo }, id: id() + id().slice(0, 3), n: p.n, d: p.d, w: z.full.w, h: z.full.h, img: '', lo: '' }; local[q.id] = { url: URL.createObjectURL(z.lo.blob), full: z.full, lo: z.lo }; shelve(q, local[q.id]);
        var only1 = V.k && every().filter(function (f) { return f.x.ph === p.id; }).length > 1 ? V.k : '';
        M.ph.splice(M.ph.indexOf(p) + (only1 ? 1 : 0), only1 ? 0 : 1, q); every().forEach(function (f) { if (only1 && f.x.k === only1) delete f.x.same; if (f.x.ph === p.id && (!only1 || f.x.k === only1)) { f.x.b = [f.x.crop, f.x.m]; f.x.ph = q.id; f.x.crop = fit(q); f.x.m = turned(f.x.m); } }); TURNS[q.id] = p.id; if (!only1) delete M.view[p.id]; send(q, 'lo'); send(q, 'full'); keep();
        var k = V.k; win.classList.remove('busy'); turning = false; draw1(); show(q.id, k); if (again2) { again2--; turn(); }
      }).catch(function (e) { win.classList.remove('busy'); turning = false; again2 = 0; note('The photograph could not be turned: ' + e.message); });
    }
    var TAP = { i: -1, t: 0 };
    function stageEvents() {
      function zone(e) { var r = stage.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; return e.target.closest('[data-part]') ? 0 : x < 0.16 ? -1 : x > 0.84 ? 1 : 0; }
      stage.addEventListener('pointermove', function (e) { if (e.buttons) return; var z = zone(e); stage.classList.toggle('zl', z < 0); stage.classList.toggle('zr', z > 0); });
      stage.addEventListener('pointerleave', function () { stage.classList.remove('zl', 'zr'); });
      stage.addEventListener('wheel', function (e) { if (!V) return; e.preventDefault(); var r = stage.getBoundingClientRect(); zoom(S.z * Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
      stage.addEventListener('dblclick', function (e) { var g = e.target.closest('.gd'); if (!g && !zone(e)) zoom(S.z > 1.05 ? 1 : 2.2, e.clientX - stage.getBoundingClientRect().left, e.clientY - stage.getBoundingClientRect().top); });
      stage.addEventListener('pointerdown', function (e) {
        if (!V || e.button) return; var t = e.target.closest('[data-part]'), gd = t && t.closest('.gd'), z = zone(e); e.preventDefault(); if (document.activeElement && win.contains(document.activeElement)) document.activeElement.blur();
        if (!gd && z) { step(z); return; }
        var x0 = e.clientX, y0 = e.clientY, s0 = { x: S.x, y: S.y }, i = gd ? +gd.dataset.i : -1, part = t && t.getAttribute('data-part'), L0 = gd && JSON.parse(JSON.stringify(V.m[i])), moved = false, p = rec(V.ph);
        V.sel = i; lay(); stage.classList.add('grab');
        // two presses on a label change its words. (Drawing the marks anew keeps the browser from telling a double-click)
        var twice = gd && V.m[i].t === 'tag' && TAP.i === i && Date.now() - TAP.t < 450; TAP = { i: i, t: twice ? 0 : Date.now() }; if (twice) { stage.classList.remove('grab'); word(i); return; }
        function mv(ev) {
          var dx = ev.clientX - x0, dy = ev.clientY - y0; if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return; moved = true;
          if (i < 0) { S.x = s0.x + dx; S.y = s0.y + dy; lay(); return; }
          var k = 1 / geo().s, L = V.m[i], cl = function (v, m) { return Math.round(Math.max(0, Math.min(m, v))); }; dx *= k; dy *= k;
          if (part === 'size') { L.w = Math.max(12, Math.round(L0.w + 2 * dx)); L.h = Math.max(12, Math.round(L0.h + 2 * dy)); }
          else if (part === 'rot') { var r = stage.getBoundingClientRect(); L.rot = Math.round(Math.atan2((ev.clientY - r.top - S.y) * k - L0.cy, (ev.clientX - r.left - S.x) * k - L0.cx) * 180 / Math.PI + 90); }
          else if (part === 'target') { L.ax = cl(L0.ax + dx, p.w); L.ay = cl(L0.ay + dy, p.h); }
          else if (part === 'tail') { L.x = cl(L0.x + dx, p.w); L.y = cl(L0.y + dy, p.h); }
          else if (L.t === 'arrow') { L.x = cl(L0.x + dx, p.w); L.y = cl(L0.y + dy, p.h); L.ax = cl(L0.ax + dx, p.w); L.ay = cl(L0.ay + dy, p.h); }
          else if (L.t === 'tag') { L.x = cl(L0.x + dx, p.w); L.y = cl(L0.y + dy, p.h); }
          else { L.cx = cl(L0.cx + dx, p.w); L.cy = cl(L0.cy + dy, p.h); }
          lay();
        }
        function up() { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); stage.classList.remove('grab'); if (moved) stored(); }
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
      });
    }

    // ---- the gallery ----
    function shown() { var n = numbers().ph; return M.ph.filter(function (p) { return !only || !n[p.id] || (V && V.ph === p.id); }); }
    function drawThumbs() {
      if (!win) return; var g = $('.og-grid', win), n = numbers().ph, top = g.scrollTop, l = shown(), used = Object.keys(n).length; g.textContent = '';
      l.forEach(function (p) {
        var b = document.createElement('div'); b.className = 'og-it' + (n[p.id] ? ' used' : ''); b.dataset.p = p.id; b.draggable = true; b.tabIndex = 0; b.setAttribute('role', 'button'); b.title = p.n; b.setAttribute('aria-label', p.n + (n[p.id] ? ', photograph ' + n[p.id].join(' and ') : ''));
        b.innerHTML = '<img alt="" loading="lazy" draggable="false" src="' + esc(url(p)) + '">' + (half(p) ? '<em class="og-half" title="Only a small copy was saved. Add this photograph again and it is replaced by the sharp one.">Add again</em>' : '') + (n[p.id] ? '<i class="ob-n">' + n[p.id].join(', ') + '</i>' : '') + '<button type="button" class="og-add" tabindex="-1" aria-label="Add to the open observation" title="Add to the open observation">+</button>';
        g.appendChild(b);
      });
      if (!M.ph.length) { var e0 = document.createElement('p'); e0.className = 'og-none'; e0.textContent = 'No photographs yet. '; var b0 = btn('ob-btn', 'Add photographs'); b0.addEventListener('click', sources); e0.append(document.createElement('br'), b0, document.createElement('br'), 'or drop photographs and documents here'); g.appendChild(e0); }
      g.scrollTop = top; $('.og-cnt', win).textContent = M.ph.length ? used + ' of ' + M.ph.length + ' used' : ''; $('.ob-view', win).classList.toggle('none', !M.ph.length); mark();
    }

    // ---- the observations ----
    var AREAS = ['External', 'Internal', 'Roof', 'Roofing Space', 'Subflooring Space'];
    function btn(cls, t, tip) { var b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = t; if (tip) { b.title = tip; b.setAttribute('aria-label', tip); } return b; }
    function drawSlots(focus) {
      if (!win) return; var L = $('.ob-list', win), n = numbers().k, top = L.scrollTop, no = 0; L.textContent = '';
      M.list.forEach(function (s, i) {
        var c = document.createElement('section'); c.dataset.s = s.id;
        var tools = document.createElement('div'); tools.className = 'oc-tools';
        var up = btn('oc-b', '↑', 'Move up'), dn = btn('oc-b', '↓', 'Move down'), rm = btn('oc-b', '✕', s.p ? 'Take this observation out' : 'Take this heading out');
        up.disabled = !i; dn.disabled = i === M.list.length - 1; tools.append(up, dn, rm);
        up.addEventListener('click', function () { move(i, -1); }); dn.addEventListener('click', function () { move(i, 1); });
        rm.addEventListener('click', function () { var was = M.list.slice(); M.list.splice(i, 1); keep(); draw1(); if (s.p ? s.p.length || clean(s.c) : clean(s.h)) back(was, !s.p ? 'Heading taken out' : s.p.length ? 'Observation taken out. Its photographs are still in the gallery.' : 'Observation taken out'); });
        if (!s.p) {
          c.className = 'oc-head'; var h = document.createElement('input'); h.value = s.h; h.setAttribute('list', 'ob-areas'); h.placeholder = 'Heading, such as External'; h.setAttribute('aria-label', 'Heading'); h.addEventListener('input', function () { s.h = h.value; keep(); });
          h.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var x = M.list[i + 1]; if (x && x.p) { M.on = x.id; drawSlots(x.id); } else after(i); } });
          c.append(h, tools); L.appendChild(c); if (focus === s.id) h.focus(); return;
        }
        no++; c.className = 'oc' + (s.id === M.on ? ' on' : ''); c.setAttribute('aria-label', 'Observation ' + no);
        var hd = document.createElement('div'); hd.className = 'oc-hd'; hd.innerHTML = '<strong>Observation ' + no + '</strong><span>' + refs(s, n).replace(/^\[|\]$/g, '').replace(/-/g, ' to ').replace(/^(.+)$/, 'Photographs $1') + '</span>'; if (s.p.length === 1) hd.querySelector('span').textContent = 'Photograph ' + n[s.p[0].k]; hd.appendChild(tools); c.appendChild(hd);
        var tl = document.createElement('div'); tl.className = 'oc-tiles'; if (!s.p.length) tl.innerHTML = '<p class="oc-hint">' + (s.ref && !flat().length ? 'Photographs ' + esc(s.ref.replace(/[\[\]]/g, '')) + ' in the text now. ' : '') + 'Drag photographs here, or press + on them in the gallery.</p>';
        s.p.forEach(function (x, j) {
          var p = rec(x.ph); if (!p) return; var t = document.createElement('div'); t.className = 'oc-t'; t.dataset.k = x.k; t.draggable = true;
          t.innerHTML = '<div role="button" tabindex="0" class="oc-box" aria-label="Adjust photograph ' + n[x.k] + '" title="Click to zoom, move or mark it"><span class="oc-pic"></span><i class="ob-n">' + n[x.k] + '</i></div>';
          Object.assign($('.oc-pic', t).style, face(url(p), p.w, p.h, x.crop, x.m));
          var off = btn('oc-x', '✕', 'Take photograph ' + n[x.k] + ' out of this observation'), own = btn('oc-own' + (x.own != null ? ' on' : ''), 'Own caption', x.own != null ? 'Use the shared caption again' : 'Give this photograph a caption of its own'); own.setAttribute('aria-pressed', x.own != null);
          $('.oc-box', t).addEventListener('click', function () { on(s); show(x.ph, x.k); });
          off.addEventListener('click', function (e) { e.stopPropagation(); s.p.splice(j, 1); on(s); if (V && V.k === x.k) V.k = ''; keep(); draw1(); });
          own.addEventListener('click', function (e) { e.stopPropagation(); if (x.own != null) { delete x.own; delete x.use; } else { x.own = ''; x.use = ''; } s.ok = false; s.say = ''; on(s); keep(); drawSlots('own-' + x.k); });
          t.append(off, own); tl.appendChild(t);
        });
        c.appendChild(tl);
        var ta = document.createElement('textarea'), say = document.createElement('p'); ta.rows = 2; ta.className = 'oc-cap'; ta.value = s.c; ta.spellcheck = true; ta.placeholder = s.p.length > 1 ? 'Caption for these ' + s.p.length + ' photographs' : 'Caption'; ta.setAttribute('aria-label', 'Caption of observation ' + no); say.className = 'oc-say'; say.setAttribute('aria-live', 'polite');
        hold(ta, function (v) { s.c = v; }, say, function () { var k = numbers().k; return Math.max.apply(0, [0].concat(s.p.map(function (x) { return k[x.k] || 0; }))) || flat().length + 1; }); ta.addEventListener('focus', function () { on(s); }); ta.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); after(i); } });
        c.append(ta, say);
        s.p.forEach(function (x) {
          if (x.own == null) return; var r = document.createElement('div'); r.className = 'oc-ownrow'; r.innerHTML = '<i class="ob-n">' + n[x.k] + '</i>'; var o = document.createElement('textarea'), q = document.createElement('p'); o.rows = 1; o.value = x.own; o.placeholder = 'Caption for photograph ' + n[x.k] + ' only'; o.setAttribute('aria-label', o.placeholder); q.className = 'oc-say'; q.setAttribute('aria-live', 'polite');
          function grow() { o.style.height = 'auto'; o.style.height = o.scrollHeight + 2 + 'px'; }
          hold(o, function (v) { x.own = v; x.use = ''; s.ok = false; s.say = ''; grow(); }, q, function () { return numbers().k[x.k]; }); o.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); after(i); } }); o.addEventListener('focus', function () { on(s); });
          var w = document.createElement('div'); w.append(o, q); r.appendChild(w); c.appendChild(r); if (focus === 'own-' + x.k) setTimeout(function () { grow(); o.focus(); }, 0); else setTimeout(grow, 0);
        });
        c.addEventListener('mousedown', function () { on(s); });
        L.appendChild(c); if (focus === s.id) { ta.focus(); c.scrollIntoView({ block: 'nearest' }); }
      });
      L.scrollTop = top; if (focus) { var f = $('[data-s="' + focus + '"]', L); if (f) f.scrollIntoView({ block: 'nearest' }); } mark();
    }
    function on(s) { if (M.on === s.id) return; M.on = s.id; $$('.oc', win).forEach(function (c) { c.classList.toggle('on', c.dataset.s === s.id); }); if (V) label(); }
    function move(i, d) { var x = M.list.splice(i, 1)[0]; M.list.splice(i + d, 0, x); keep(); drawSlots(); drawThumbs(); }
    /* Enter goes on to the next observation, or starts one */
    function after(i) { var x = M.list[i + 1]; if (!x || !x.p || x.p.length || clean(x.c)) { x = { id: id(), c: '', p: [] }; M.list.splice(i + 1, 0, x); } M.on = x.id; keep(); drawSlots(x.id); if (V) label(); }
    function refs(s, n) {
      if (!s.p.length) return ''; var l = s.p.map(function (x) { return n[x.k]; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).sort(function (a, b) { return a - b; }), o = [];
      l.forEach(function (x) { var z = o[o.length - 1]; if (z && x === z[1] + 1) z[1] = x; else o.push([x, x]); }); return '[' + o.map(function (z) { return z[0] === z[1] ? z[0] : z[0] + '-' + z[1]; }).join(', ') + ']';
    }
    function back(was, say) { var t = document.createElement('div'); t.className = 'ob-undo'; t.setAttribute('role', 'status'); t.textContent = say; var b = btn('ob-btn', 'Undo'); b.addEventListener('click', function () { M.list = was; t.remove(); keep(); draw1(); }); t.appendChild(b); $$('.ob-undo', win).forEach(function (o) { o.remove(); }); win.appendChild(t); setTimeout(function () { t.remove(); }, 7000); }
    function draw1() { drawSlots(); drawThumbs(); if (V && rec(V.ph)) { if (V.k && !every().some(function (q) { return q.x.k === V.k; })) V.k = ''; label(); lay(); } else if (M.ph.length) show(M.ph[0].id); said(); }

    // ---- dragging ----
    function dnd() {
      var D = null, hot = null; function late(e, t) { var r = t.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; }
      function lit(n, c) { if (hot) hot.classList.remove('hot', 'pre', 'post'); hot = n; if (n) n.classList.add(c || 'hot'); }
      win.addEventListener('dragstart', function (e) { var t = e.target.closest && e.target.closest('.oc-t,.og-it'); if (!t) return; D = t.dataset.k ? { k: t.dataset.k } : { ph: t.dataset.p }; e.dataTransfer.setData('text/x-strata-ob', '1'); e.dataTransfer.effectAllowed = 'copyMove'; });
      win.addEventListener('dragend', function () { D = null; lit(null); });
      win.addEventListener('dragover', function (e) {
        var f = Array.from(e.dataTransfer.types).indexOf('Files') >= 0; if (!D && !f) return; e.preventDefault(); e.dataTransfer.dropEffect = D && D.k ? 'move' : 'copy';
        var t = e.target.closest('.oc-t'), c = e.target.closest('.oc'); lit(t && D ? t : c || (f ? $('.ob-gal', win) : null), t && D ? (late(e, t) ? 'post' : 'pre') : 'hot');
        var L = $('.ob-list', win), r = L.getBoundingClientRect(); if (e.clientX < r.right) { if (e.clientY < r.top + 50) L.scrollTop -= 14; else if (e.clientY > r.bottom - 50) L.scrollTop += 14; }
      });
      win.addEventListener('dragleave', function (e) { if (!win.contains(e.relatedTarget)) lit(null); });
      win.addEventListener('drop', function (e) {
        e.preventDefault(); e.stopPropagation(); lit(null); var c = e.target.closest('.oc'), t = e.target.closest('.oc-t'), s = c && slot(c.dataset.s), d = D; D = null;
        if (!d) { var l = files1(e.dataTransfer.files); if (l.length) bring(l, s || null).then(function () { if (win) draw1(); }); return; }
        if (!s) return; var end = t && late(e, t) ? 1 : 0, at = t ? s.p.findIndex(function (x) { return x.k === t.dataset.k; }) + end : undefined;
        if (d.ph) { add(d.ph, s, at); return; }
        if (t && t.dataset.k === d.k) return;
        var q = every().filter(function (q) { return q.x.k === d.k; })[0]; if (!q) return; q.s.p.splice(q.s.p.indexOf(q.x), 1); at = t ? s.p.findIndex(function (x) { return x.k === t.dataset.k; }) + end : s.p.length; s.p.splice(at, 0, q.x); M.on = s.id; keep(); draw1();
      });
    }

    // ---- opening and closing ----
    function open(o) {
      o = o || {}; if (win || !A.job()) { return; }
      if (jobId !== A.job().id) { jobId = A.job().id; local = {}; jobs = {}; queue = []; }
      if (!o.back && cut().length) { M = A.job().state.pho; resume().then(function () { open(Object.assign({}, o, { back: 1 })); setTimeout(function () { if (M) M.ph.forEach(goOn); }, 300); }); return; }
      PHO0 = JSON.stringify(A.job().state.pho || null); M = model();
      // turned, but the page was closed before the turned picture was sent: the one from before the turn is there
      M.ph.forEach(function (p, i) { if (p.lo || p.img || local[p.id] || !p.o || !(p.o.lo || p.o.img)) return; var had = M.ph.some(function (x) { return x.id === p.o.id; }); if (had) p.drop = 1; else M.ph[i] = p.o; every().forEach(function (f) { if (f.x.ph === p.id) { f.x.ph = p.o.id; if (f.x.b) { f.x.crop = f.x.b[0]; f.x.m = f.x.b[1]; } } }); }); M.ph = M.ph.filter(function (p) { return !p.drop; });
      var gone = M.ph.filter(function (p) { return !p.lo && !p.img && !local[p.id]; });
      if (gone.length) {
        M.ph = M.ph.filter(function (p) { return gone.indexOf(p) < 0; }); var ids = gone.map(function (p) { return p.id; }); M.docs = M.docs.filter(function (d) { return !gone.some(function (p) { return p.d === d; }); });
        M.list.forEach(function (s) { if (s.p) s.p = s.p.filter(function (x) { return ids.indexOf(x.ph) < 0; }); });
        setTimeout(function () { note((gone.length === 1 ? 'One photograph' : gone.length + ' photographs') + ' had not been saved when the page was closed: ' + gone.slice(0, 3).map(function (p) { return p.n; }).join(', ') + (gone.length > 3 ? ' and more' : '') + '. Add ' + (gone.length === 1 ? 'it' : 'them') + ' again.'); }, 400);
      }
      out0 = []; readBack(); if (!M.list.length) M.list = [{ id: id(), h: 'External' }, { id: id(), c: '', p: [] }]; if (!points().length) active(); closing = false; V = null; only = false;
      win = document.createElement('div'); win.id = 'st-obs'; win.setAttribute('role', 'dialog'); win.setAttribute('aria-modal', 'true'); win.setAttribute('aria-label', 'Photographs and observations');
      win.innerHTML = '<header class="ob-top"><h1>Photographs and observations</h1><span class="ob-say" role="status"></span><button type="button" class="ob-btn ob-more">Add photographs</button><button type="button" class="ob-btn pri ob-done">Done</button></header>' +
        '<div class="ob-main"><div class="ob-left"><div class="ob-list"></div><div class="ob-new"><button type="button" class="ob-btn on-o">Add observation</button><button type="button" class="ob-btn on-h">Add heading</button></div><datalist id="ob-areas">' + AREAS.map(function (a) { return '<option value="' + a + '">'; }).join('') + '</datalist></div>' +
        '<div class="ob-right"><div class="ob-view none"><div class="ov-stage" tabindex="-1"><img alt="" draggable="false"><svg></svg><i class="ov-frame" hidden></i></div><div class="ov-info"><span class="ov-name"></span><span class="ov-from"></span><button type="button" class="ob-btn pri ov-add">Add to observation</button></div>' +
        '<div class="ov-bar"><label class="ov-zoom">Zoom <input type="range" class="ov-z" min="0" max="100" value="0"></label><button type="button" class="ob-btn ov-fit">Whole photo</button><button type="button" class="ob-btn ov-turn">Turn</button><span class="ov-sep"></span>' +
        '<button type="button" class="ob-btn" data-m="circle">Circle</button><button type="button" class="ob-btn" data-m="arrow">Arrow</button><button type="button" class="ob-btn" data-m="box">Outline</button><button type="button" class="ob-btn" data-m="tag">Label</button><button type="button" class="ob-btn ov-rm" hidden>Remove mark</button><span class="ov-gap"></span><button type="button" class="ob-btn ov-del" title="Take this photograph out of the gallery">Delete</button></div></div>' +
        '<div class="ob-gal"><div class="og-hd"><strong>Gallery</strong><span class="og-cnt"></span><label><input type="checkbox" class="og-only"> Only unused</label></div><div class="og-grid"></div></div></div></div>';
      win.className = A.root.classList.contains('st-light') ? 'st-light' : ''; document.body.appendChild(win); document.documentElement.classList.add('ob-open'); stage = $('.ov-stage', win); img = $('img', stage); svg = $('svg', stage); svg.setAttribute('class', 'lbl'); svg.setAttribute('preserveAspectRatio', 'none');
      stageEvents(); dnd(); step0();
      $('.ob-done', win).addEventListener('click', done); $('.ob-more', win).addEventListener('click', sources);
      $('.on-o', win).addEventListener('click', function () { var i = M.list.indexOf(slot(M.on)), e = M.list.length - 1; after(i >= 0 && clean(slot(M.on).c) && i === e ? i : e); });
      $('.on-h', win).addEventListener('click', function () { var h = { id: id(), h: '' }, l = M.list[M.list.length - 1], x = l && l.p && !l.p.length && !clean(l.c) ? l : { id: id(), c: '', p: [] }; if (x === l) M.list.pop(); M.list.push(h, x); M.on = x.id; keep(); drawSlots(h.id); if (V) label(); });
      $('.ov-z', win).addEventListener('input', function () { if (V) zoom(Math.pow(8, this.value / 100)); }); $('.ov-fit', win).addEventListener('click', function () { if (!V) return; fromCrop(fit(rec(V.ph))); lay(); stored(); });
      $('.ov-turn', win).addEventListener('click', turn); $('.ov-rm', win).addEventListener('click', unmark); $('.ov-add', win).addEventListener('click', addShown); $$('[data-m]', win).forEach(function (b) { b.addEventListener('click', function () { tool(b.dataset.m); }); });
      $('.ov-del', win).addEventListener('click', function () { if (!V || V.k) return; var i = M.ph.indexOf(rec(V.ph)); step(1); if (V.ph === M.ph[i].id) step(-1); M.ph.splice(i, 1); if (!M.ph.length) { V = null; M.docs = []; } keep(); draw1(); });
      $('.og-only', win).addEventListener('change', function () { only = this.checked; drawThumbs(); });
      var g = $('.og-grid', win);
      g.addEventListener('click', function (e) { var t = e.target.closest('.og-it'); if (!t) return; if (e.target.closest('.og-add')) { clearTimeout(hoverT); show(t.dataset.p); add(t.dataset.p); mark(); return; } show(t.dataset.p); });
      g.addEventListener('dblclick', function (e) { var t = e.target.closest('.og-it'); if (t && !e.target.closest('.og-add')) add(t.dataset.p); });
      g.addEventListener('mouseover', function (e) { var t = e.target.closest('.og-it'); clearTimeout(hoverT); if (t && (!V || V.ph !== t.dataset.p || V.k)) hoverT = setTimeout(function () { show(t.dataset.p, '', true); }, 140); });
      g.addEventListener('mouseleave', function () { clearTimeout(hoverT); if (V && V.peek && V.sure) { var s = V.sure; show(s.ph, s.k); } });
      document.addEventListener('keydown', keys, true); global.addEventListener('resize', lay);
      draw1(); if (o.k && flat().some(function (q) { return q.x.k === o.k; })) { var q = flat().filter(function (q) { return q.x.k === o.k; })[0]; M.on = q.s.id; drawSlots(q.s.id); show(q.x.ph, o.k); }
      var c1 = $('.oc.on', win); if (c1) c1.scrollIntoView({ block: 'center' });
      if (out0.length) { var was0 = M.list.slice(), had0 = out0.slice(); back(was0.concat(had0), had0.length === 1 ? 'The observation “' + clean(had0[0].c || had0[0].h).slice(0, 60) + '” was taken out of the report. Its photographs are in the gallery.' : had0.length + ' observations were taken out of the report. Their photographs are in the gallery.'); }
      win.tabIndex = -1; win.focus({ preventScroll: true });
      if (o.files) bring(files1(o.files), o.into || null).then(function () { if (win) draw1(); }); else if (!M.ph.length || o.add) sources();
    }
    function keys(e) {
      if (!win) return; var t = e.target, typing = /^(INPUT|TEXTAREA)$/.test(t.tagName) && t.type !== 'range' && t.type !== 'checkbox';
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); var s = $('.ob-src', win); if (s) $('.os-no', s).click(); else if (typing) t.blur(); else done(); return; }
      if (e.key === 'Tab') { var f = $$('button:not(:disabled),input,textarea,[tabindex="0"]', $('.ob-src', win) || win).filter(function (x) { return x.offsetParent; }), a = f[0], z = f[f.length - 1]; if (!win.contains(t)) { e.preventDefault(); a.focus(); } else if (e.shiftKey && t === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && t === z) { e.preventDefault(); a.focus(); } return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && !$('.ob-src', win)) { e.preventDefault(); e.stopPropagation(); undo(e.key.toLowerCase() === 'y' || e.shiftKey); return; }
      if (typing || $('.ob-src', win) || !V) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (t.type === 'range') return; e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (V.sel >= 0) { e.preventDefault(); unmark(); } }
      else if ((e.key === 'Enter' || e.key === ' ') && t.classList.contains('oc-box')) { e.preventDefault(); t.click(); }
      else if (e.key === 'Enter' && !t.closest('button')) { e.preventDefault(); if (t.classList.contains('og-it')) show(t.dataset.p); addShown(); }
    }
    var placing = false;
    /* close: the photographs that are used have to be up first, then everything goes into the report */
    function done() {
      if (!win || closing) return; var need = [];
      flat().forEach(function (q) { var p = rec(q.x.ph); if (p && !p.lo && local[p.id]) need.push(send(p, 'lo')); if (p && !p.img && local[p.id] && local[p.id].full) need.push(send(p, 'full')); });
      closing = true; win.classList.add('busy'); var s = $('.ob-say', win); if (need.length) s.textContent = 'Saving the photographs…';
      Promise.all(need).then(function () { return true; }, function (e) { note('Not every photograph is saved yet: ' + e.message + '. Press Done to try again.'); return false; }).then(function (ok) {
        closing = false; if (!win) return; win.classList.remove('busy'); if (!ok) { said(); return; }
        document.removeEventListener('keydown', keys, true); global.removeEventListener('resize', lay); clearTimeout(hoverT); var shell = win; win = null; V = null; placing = true;
        // the window stays on the screen until its photographs are in the report
        shell.style.pointerEvents = 'none'; $('.ob-say', shell).textContent = 'Placing the photographs…'; function off() { placing = false; shell.remove(); document.documentElement.classList.remove('ob-open'); }
        var M0 = M, m0 = JSON.stringify(M), b0 = PHO0; A.job().state.pho = M; clearTimeout(saveT); saveT = 0;
        // what a colleague did with the photographs in the meantime comes in first, then everything goes into the report once
        A.fresh().then(function () { off(); if (!A.job() || A.job().id !== jobId || win) return; M = A.job().state.pho && A.job().state.pho.list ? model() : M0; if (JSON.stringify(M) !== m0 && b0 !== 'null') PHO0 = JSON.stringify(global.StrataSync.value(JSON.parse(m0), JSON.parse(b0), JSON.parse(JSON.stringify(M)))); /* what a colleague did stays */ apply(); var no = points().filter(function (s) { return s.p.length && !clean(s.c) && !s.p.every(function (x) { return x.own != null && clean(x.own); }); }).length; if (no) setTimeout(function () { note(no === 1 ? 'One observation has no caption yet' : no + ' observations have no caption yet'); }, 2700); });
      });
    }

    // ---- into the report ----
    /* the words of an observation and the photograph numbers behind them. A caption can end in square brackets of its own */
    function split(t, s) {
      var c = s && clean(s.c) ? bar(dot(s.c)) : ''; if (c && t.indexOf(c) === 0) { var z = clean(t.slice(c.length)).replace(/\.$/, ''); if (!z) return null; if (/^(\[[\d\s,–—\-&and]+\]\s*)+$/.test(z)) return [t, bar(s.c), z]; }
      return /^([\s\S]*?)\s*((?:\[[\d\s,–—\-&and]+\]\s*)+)\.?$/.exec(t);
    }
    function obsEd() { return $('.ed[data-k="obs"]', page); }
    function text(p) { return clean(A.text(p)); }
    function capText(c) { var t = text(c).replace(/^Photograph\s+\d+\s*:\s*/, ''); return /^x{4,}\.?$/i.test(t) ? '' : t; }
    function choice(shown, list) { return '<span class="v o" data-c="' + esc(list.join('|')) + '">' + esc(shown) + '</span>'; }
    function bar(s) { return String(s).replace(/\|/g, '/'); }
    var quiet = false;
    /* The step back holds the observations as they were when the window was opened, not as they are in it now: otherwise the
       report goes back and the window does not. Photographs added since stay in the gallery */
    var PHO0 = null;
    function undoStep() {
      var s = A.job().state, now = s.pho, was = PHO0 && JSON.parse(PHO0); if (!was || !was.list) was = { docs: [], ph: [], list: [], view: {}, on: '' };
      var have = {}; was.ph = M.ph.concat((was.ph || []).filter(function (p) { return !M.ph.some(function (x) { return x.id === p.id; }); })).filter(function (p) { if (have[p.id]) return false; have[p.id] = 1; return true; }); was.docs = M.docs;
      s.pho = was; A.pushUndo(true); s.pho = now;
    }
    function apply() {
      M.list.forEach(function (s) { if (s.p) s.p.forEach(function (x) { if (x.own != null && !clean(x.own)) { delete x.own; delete x.use; } }); });
      var F = flat(), n = numbers().k, some = points().some(function (s) { return clean(s.c) || s.p.length; }), before = JSON.stringify([A.job().state.fig, (A.job().blocks || {}).obs, (A.job().blocks || {})['app-a']]);
      if (!M.applied && !M.ph.length && !some) return; // opened and closed again
      if (!quiet) undoStep(); M.applied = true; delete M.gone;
      // no photographs here, but captions in the report already: those stay as they are
      var bare = !F.length && !H.pairs().some(function (r) { return H.spec(r.p); }) && H.pairs().some(function (r) { return capText(r.c); });
      // the photo appendix: one pair of rows for each photograph, and one empty pair when there are none
      var L = bare ? H.pairs() : H.rowsFor(Math.max(1, F.length)), figs = H.figs();
      if (!bare) L.forEach(function (r, i) {
        var q = F[i], k = H.key(r.p); if (!q) { delete figs[k]; H.caption(r.c, esc(PLACE)); return; }
        var p = rec(q.x.ph), sh = bar(dot(q.s.c)), own = q.x.own != null ? bar(dot(q.x.own)) : '';
        figs[k] = { img: p.img || p.lo, lo: p.lo || p.img, w: p.w, h: p.h, name: p.n, crop: q.x.crop || fit(p), labels: q.x.m || [], pl: q.x.k };
        H.caption(r.c, own && q.x.use === 'shared' ? esc(sh) : own && q.x.use === 'own' ? esc(own) : own ? choice(own, sh ? [sh, own] : [own]) : esc(sh || PLACE));
      });
      H.changed(L[0].p);
      if (some) observations(n); else noneLeft();
      A.job().state.pho = M; H.render(); A.save();
      if (JSON.stringify([A.job().state.fig, (A.job().blocks || {}).obs, (A.job().blocks || {})['app-a']]) !== before && !quiet) note(F.length ? F.length + (F.length === 1 ? ' photograph' : ' photographs') + ' placed in the report' : 'Observations updated');
    }
    /* the last observation was taken out: its line goes too, and the place to write the next one stays */
    function noneLeft() {
      var ed = obsEd(), l = ed ? listed(ed).filter(function (p) { return p.dataset.ob; }) : []; if (!l.length) return; var keep1 = l.filter(function (p) { return p.classList.contains('n2'); })[0] || l[0];
      var hd = keep1.classList.contains('n2') ? l[l.indexOf(keep1) - 1] : null; // and the heading above it
      l.forEach(function (p) { if (p !== keep1 && p !== hd) p.remove(); }); keep1.removeAttribute('data-ob'); keep1.textContent = PLACE; H.changed(ed);
    }
    /* the line of one observation has the same id in everybody's window */
    function lineId(t) { var h = 0x811c9dc5; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return ('00000000' + (0x01000000 + (h >>> 0) % 0x7E000000).toString(16)).slice(-8).toUpperCase(); }
    function listed(ed) { return $$('p.n,p.n2,p.n3,p.bl', ed).filter(function (p) { return !p.closest('.cut') && !p.closest('table'); }); }
    /* the points under Observations. Lines that are already there are kept and reworded, so Word only sees what changed */
    function observations(n) {
      var ed = obsEd(); if (!ed) return; var want = [], head = null, F0 = flat().length;
      M.list.forEach(function (s) { if (!s.p) { head = clean(s.h) ? s : null; return; } if (!clean(s.c) && !s.p.length) return; if (head) { want.push(head); head = null; } want.push(s); });
      var have = listed(ed), last = -1, heads = want.some(function (s) { return !s.p; }), first = have[0] || null, at = null;
      want.forEach(function (s) {
        var cls = s.p && heads && want.indexOf(s) > want.findIndex(function (q) { return !q.p; }) ? 'n2' : 'n', i = have.findIndex(function (p, j) { return j > last && p.dataset.ob === s.id && p.classList.contains(cls); });
        if (i < 0) { i = have.findIndex(function (p, j) { return j > last && p.classList.contains(cls) && !want.some(function (q) { return q.id === p.dataset.ob; }); }); if (i >= 0 && have.slice(last + 1, i).some(function (p) { return want.some(function (q) { return q.id === p.dataset.ob; }); })) i = -1; }
        var el; if (i >= 0) { el = have[i]; last = i; } else { el = document.createElement('p'); el.className = cls; if (at) at.after(el); else if (first) first.before(el); else ed.appendChild(el); }
        if (!el.dataset.pid && el.dataset.wp == null) { var pd = lineId(s.id); if (!page.querySelector('[data-pid="' + pd + '"]')) el.dataset.pid = pd; }
        el.dataset.ob = s.id; at = el; s._el = el; s.in = 1;
        var h; if (s.p && !clean(s.c)) s.say = ''; if (!s.p) { s.was = clean(s.h); h = esc(s.was); } else {
          var owns = s.p.filter(function (x) { return x.own != null; }).map(function (x) { return bar(dot(x.own)); }).filter(function (t, j, l) { return l.indexOf(t) === j; }), c = bar(dot(s.c)) || owns[0] || PLACE, r = s.p.length ? refs(s, n) : F0 ? '' : s.ref || '';
          s.was = s.say || c; h = (owns.length && !s.ok && !s.say ? choice(c, [c].concat(owns.filter(function (t) { return t !== c; }))) : esc(s.say || c)) + (r ? ' ' + r : '');
        }
        var t = document.createElement('p'); t.innerHTML = h; if (text(t) !== text(el) || !!$('.v.o', t) !== !!$('.v.o', el)) el.innerHTML = h;
      });
      var used = want.map(function (s) { var e = s._el; delete s._el; return e; }); have.forEach(function (p) { if (used.indexOf(p) < 0) p.remove(); });
      H.changed(ed);
    }

    // ---- back from the report: what was changed there by hand, by the AI, or before this window existed ----
    var out0 = []; // observations that were deleted in the report itself
    function readBack() {
      var ed = obsEd(), by = {}, old = {}, rows = H.pairs();
      flat().forEach(function (q) { by[q.x.k] = q; });
      rows.forEach(function (r, i) {
        var f = H.spec(r.p), t = capText(r.c); if (!f) return; var q = f.pl && by[f.pl];
        if (!q) { old[i + 1] = { f: f, t: t }; return; }
        if (!t || !M.applied) return; var sh = bar(dot(q.s.c));
        if (q.x.own != null && t === bar(dot(q.x.own))) q.x.use = $('.v.o', r.c) ? '' : 'own'; else if (t === sh) { if (q.x.own != null) q.x.use = 'shared'; } else if (q.x.own == null && q.s.was && t === bar(dot(q.s.was))) { /* reworded in the window, not placed yet */ } else { q.x.own = t; q.x.use = 'own'; q.s.ok = true; }
      });
      function photo(o) { var p = M.ph.filter(function (x) { return x.img === o.f.img; })[0]; if (!p) { p = { id: id() + id().slice(0, 3), n: o.f.name || 'Photograph', d: '', w: o.f.w, h: o.f.h, img: o.f.img, lo: o.f.lo || o.f.img }; M.ph.push(p); } return { k: id(), ph: p.id, crop: o.f.crop || fit(p), m: o.f.labels || [] }; }
      if (ed) {
        var L = listed(ed), out = [], found = {}, N0 = numbers().k;
        L.forEach(function (p, i) {
          var t = text(p), s = p.dataset.ob && slot(p.dataset.ob), m = split(t, s && s.p ? s : M.list.filter(function (x) { return x.p && clean(x.c) && t.indexOf(bar(dot(x.c))) === 0; })[0]), w = clean(m ? m[1] : t);
          if (/^x{2,}\.?$/i.test(w) || (!w && !m)) { if (s && s.p && s.p.length && !found[s.id]) { found[s.id] = 1; out.push(s); } return; } // no caption yet
          var isHead = !m && !p.classList.contains('n2') && !p.classList.contains('bl') && w.length < 60 && !/[.!?]$/.test(w);
          if (s && !!s.p === isHead) s = null;
          if (!s) s = M.list.filter(function (x) { return !found[x.id] && !!x.p === !isHead && (isHead ? clean(x.h) === w : clean(x.c) && dot(x.c) === dot(w)); })[0];
          if (s && found[s.id]) s = null;
          // reworded by the AI: the numbers behind it say which observation it is
          if (!s && m) s = M.list.filter(function (x) { return !found[x.id] && x.p && x.p.length && refs(x, N0) === clean(m[2]); })[0];
          if (isHead) {
            var nx = L[i + 1]; if (!s && p.dataset.wp != null && (!nx || /^x{2,}\.?$/i.test(text(nx)) || !nx.classList.contains('n2'))) return; // a heading of the template without points
            if (!s) s = { id: id(), h: w }; if (!s.was || clean(s.was) !== w) s.h = w; s.was = w; // reworded in the window and not placed yet: the window's words stay
          } else {
            if (!s) s = { id: id(), c: w, p: [] };
            else if (M.applied) { var a = dot(w), owns = s.p.map(function (x) { return x.own != null ? bar(dot(x.own)) : null; }), open1 = !!$('.v.o', p); if (a === bar(dot(s.c))) { if (!open1 && owns.some(Boolean)) { s.ok = true; s.say = ''; } } else if (owns.indexOf(a) >= 0) { s.say = a; s.ok = true; } else if (a !== s.say && !(s.was && a === bar(dot(s.was)))) { s.c = w; s.say = ''; } }
            s.was = w;
            s.ref = m && clean(m[2]) || '';
            if (m && !s.p.length) m[2].replace(/(\d+)\s*(?:[–—-]\s*(\d+))?/g, function (_, a, b) { for (var n = +a, e = Math.min(b ? +b : +a, +a + 200); n <= e; n++) if (old[n]) { var x = photo(old[n]); if (old[n].t && dot(old[n].t) !== dot(s.c)) { x.own = old[n].t; x.use = 'own'; } s.p.push(x); delete old[n]; } });
          }
          p.dataset.ob = s.id; found[s.id] = 1; s.in = 1; out.push(s);
        });
        // observations that are not in the report: kept when they have photographs or were never placed
        M.list.forEach(function (s) { if (M.applied && s.in && !found[s.id] && s.p && (clean(s.c) || s.p.length)) { out0.push(s); found[s.id] = 1; M.gone = (M.gone || []).concat(s.p.map(function (x) { return x.k; })); } });
        M.list.forEach(function (s, i) { if (found[s.id] || (M.applied && s.in && (!s.p || !s.p.length) && (s.p ? clean(s.c) : 1))) return; var j = -1; for (var b = i - 1; b >= 0 && j < 0; b--) j = out.indexOf(M.list[b]); out.splice(j + 1, 0, s); });
        M.list = out;
      }
      // photographs placed without an observation
      var l = null; Object.keys(old).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) { var o = old[n]; if ((M.gone || []).indexOf(o.f.pl) >= 0) return; /* its observation was deleted in the report, and Done was not pressed since */ if (!l || dot(l.c) !== dot(o.t)) M.list.push(l = { id: id(), c: o.t, p: [] }); l.p.push(photo(o)); });
    }
    /* An observation is reworded in the report itself: the captions of its photographs follow, except captions of their own */
    function follow() {
      var m = A.job() && A.job().state && A.job().state.pho, ed = obsEd(), hit = null; if (win || placing || !m || !m.applied || !m.list || !ed) return;
      var rows = null; listed(ed).forEach(function (p) {
        var s = p.dataset.ob && m.list.filter(function (x) { return x.id === p.dataset.ob; })[0]; if (!s || !s.p || !s.p.length || $('.v.o', p)) return;
        var g = split(text(p), s), w = clean(g ? g[1] : text(p)), was = bar(dot(s.c)), say = bar(dot(w)); if (!w || /^x{2,}\.?$/i.test(w) || say === was || say === s.say || (s.was && say === bar(dot(s.was))) || s.p.some(function (x) { return x.own != null && bar(dot(x.own)) === say; })) return;
        s.c = w; s.was = w; s.say = ''; rows = rows || H.pairs();
        rows.forEach(function (r) { var f = H.spec(r.p), x = f && s.p.filter(function (y) { return y.k === f.pl; })[0]; if (x && x.own == null && capText(r.c) === was) { H.caption(r.c, esc(say)); hit = r.p; } });
      });
      if (hit) { H.changed(hit); A.save(); }
    }
    var followT = 0; page.addEventListener('input', function (e) { if (!e.target.closest || !e.target.closest('.ed[data-k="obs"]')) return; clearTimeout(followT); followT = setTimeout(follow, 700); });
    var api0; return api0 = { follow: follow, open: open, face: face, fit: fit, lines: lines, left: function () { return { n: queue.length + busy, down: down }; }, pending: function () { return placing || queue.length + busy > 0 || !!saveT; }, isOpen: function () { return !!win; },
      /* the photograph that belongs in row i of the appendix */
      at: function (i) { if (!A.job() || !A.job().state.pho) return null; M = win ? M : model(); var q = flat()[i], p = q && rec(q.x.ph); return p ? { img: p.img || p.lo, lo: p.lo || p.img, w: p.w, h: p.h, name: p.n, crop: q.x.crop || fit(p), labels: q.x.m || [], pl: q.x.k } : null; },
      /* a job is opened: photographs that were cut off last time go up now, and the report gets the good ones */
      resume: function () {
        if (win || !A.job() || A.job().gone) return; if (jobId !== A.job().id) { jobId = A.job().id; local = {}; jobs = {}; queue = []; }
        var job = jobId, l = cut(); if (!l.length) return; M = A.job().state.pho;
        resume().then(function (n) {
          if (!n || win || !A.job() || A.job().id !== job) return; var mine = l.filter(function (p) { return local[p.id]; }); A.toast((n === 1 ? 'One photograph was' : n + ' photographs were') + ' cut off last time. Saving goes on now');
          mine.forEach(goOn); Promise.all(mine.map(function (p) { return Promise.all([jobs[p.id + 'lo'], jobs[p.id + 'full']]); })).then(function () {
            if (win || !A.job() || A.job().id !== job) return; var now = {}; mine.forEach(function (p) { now[p.id] = p; });
            (A.job().state.pho.ph || []).forEach(function (p) { var q = now[p.id]; if (q) { p.img = p.img || q.img; p.lo = p.lo || q.lo; } }); A.save(); if (A.job().state.pho.applied) api0.again(); A.toast((n === 1 ? 'The photograph is' : 'The ' + n + ' photographs are') + ' saved now');
          }, function () {});
        });
      },
      /* two people changed the photographs: the report is made again from both */
      again: function () { if (win || !A.job() || !A.job().state.pho || !A.job().state.pho.applied) return; jobId = A.job().id; M = model(); quiet = true;
        // lines reworded in the report count; one that went missing while two versions were put together comes back
        var was = M.list.slice(); out0 = []; readBack(); out0.slice().forEach(function (s) { M.list.splice(Math.min(was.indexOf(s), M.list.length), 0, s); }); out0 = [];
        try { apply(); } finally { quiet = false; } }, debug: function () { return M; } };
  };
})(window);
