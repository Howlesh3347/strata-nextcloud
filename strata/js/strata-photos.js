/* Strata pictures: put photographs, figures and drawings in by hand. Click a frame, or drop files on it. The photo appendix
   takes many at once, writes the captions from the Observations and takes out the rows that are not used.
   What is chosen is kept in state.fig under the paragraph's own number, so the text of the section is never touched. */
(function (global) {
  'use strict';
  var IMG = /\.(png|jpe?g|webp|gif|bmp)$/i, MAX = 2000;

  global.StrataPhotos = function (A) {
    var $ = A.$, $$ = A.$$, page = A.page, esc = A.esc, busy = false;

    // ---- where pictures go ----
    function key(p) { return p.dataset.wp != null ? 'w' + p.dataset.wp : p.dataset.pid || ''; }
    function figs() { var s = A.job().state; return s.fig = s.fig && !Array.isArray(s.fig) ? s.fig : {}; }
    function specOf(p) { var f = figs()[key(p)]; return f && f.img ? f : null; }
    function table() { return $$('.sec .ed table', page).filter(function (t) { return $$('.wimg', t).length > 1; })[0] || null; }
    /* the photo table as pairs of rows: the picture, and its caption below */
    function pairs() {
      var t = table(), o = [];
      if (t) $$('.wimg', t).forEach(function (w) { var tr = w.closest('tr'), nx = tr.nextElementSibling, c = nx && !$('.wimg', nx) && $('p', nx); if (c) o.push({ w: w, p: w.closest('p'), tr: tr, ctr: nx, c: c }); });
      return o;
    }
    function changed(p) { var ed = p && p.closest('.ed[data-k]'); if (ed) { A.job().blocks = A.job().blocks || {}; A.job().blocks[ed.dataset.k] = ed.innerHTML; } }
    function drawingToken(p) { return /^XPut\w+X$/.test((p.textContent || '').trim()); }

    // ---- getting a picture ready ----
    /* upright, no larger than the report needs, and in a format Word shows */
    function prep(file, turn, photo) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (b) {
        var k = Math.min(1, MAX / Math.max(b.width, b.height)), w = Math.round(b.width * k), h = Math.round(b.height * k), png = /png|gif|bmp/.test(file.type) || /\.(png|gif|bmp)$/i.test(file.name || '');
        if (photo) png = false; // photographs are kept as JPG: a quarter of the size, and no difference to see
        if (!turn && k === 1 && png && file.type === 'image/png' && file.size < 4e6) return { blob: file, w: w, h: h, ext: 'png' };
        var c = document.createElement('canvas'), q = (turn || 0) % 180; c.width = q ? h : w; c.height = q ? w : h;
        var x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
        if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
        x.translate(c.width / 2, c.height / 2); x.rotate((turn || 0) * Math.PI / 180); x.drawImage(b, -w / 2, -h / 2, w, h);
        return new Promise(function (ok) { c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.9); }).then(function (o) { return { blob: o, w: c.width, h: c.height, ext: png ? 'png' : 'jpg' }; });
      }, function () { throw new Error('“' + (file.name || 'This file') + '” is not a picture the browser can open' + (/\.hei[cf]$/i.test(file.name || '') ? '. Save iPhone HEIC photos as JPG first.' : '.')); });
    }
    function put(file, turn, photo) {
      return prep(file, turn, photo).then(function (r) {
        var fd = new FormData(), n = 'pic-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + r.ext;
        fd.append('file', new File([r.blob], n, { type: r.blob.type }));
        return A.api('POST', '/jobs/' + encodeURIComponent(A.job().id) + '/sources', fd).then(function (u) { return { img: u.url, w: r.w, h: r.h, name: file.name || '' }; });
      });
    }
    /* three at a time; one bad file does not stop the others */
    function putAll(files, say, photo) {
      var out = [], i = 0, done = 0, bad = [];
      function next() {
        if (i >= files.length) return Promise.resolve();
        var n = i++; return Promise.resolve(files[n].get ? files[n].get() : files[n]).then(function (f) { return put(f, 0, photo); }).then(function (r) { out[n] = r; }, function (e) { bad.push(e.message); }).then(function () { say(++done, files.length); return next(); });
      }
      return Promise.all([next(), next(), next()]).then(function () { if (bad.length) A.toast(bad[0] + (bad.length > 1 ? ' (and ' + (bad.length - 1) + ' more)' : '')); return out.filter(Boolean); });
    }

    // ---- choosing ----
    function docUrl(d) { return A.base + '/jobs/' + encodeURIComponent(A.job().id) + '/docs/' + encodeURIComponent(d.id) + '?inline=1'; }
    function choose(many) {
      return new Promise(function (ok) {
        var docs = ((A.job().docs) || []).filter(function (d) { return IMG.test(d.filename || ''); }).sort(function (a, b) { return String(a.filename).localeCompare(b.filename, undefined, { numeric: true }); });
        var box = $('#st-pick') || document.createElement('div'), sel = []; box.id = 'st-pick'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Choose a picture'); A.root.appendChild(box);
        function close(v) { box.remove(); document.removeEventListener('keydown', esc1, true); ok(v || []); }
        function esc1(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
        document.addEventListener('keydown', esc1, true);
        box.innerHTML = '<div class="pk-card"><div class="pk-head"><strong>' + (many ? 'Choose photographs' : 'Choose a picture') + '</strong><button type="button" class="st-btn sm pk-x" aria-label="Close">✕</button></div>' +
          (docs.length ? '<p class="st-sub">Pictures in this job' + (many ? '. They go in in the order you click them.' : '.') + '</p><div class="pk-grid">' + docs.map(function (d, i) { return '<button type="button" class="pk-it" data-i="' + i + '" title="' + esc(d.filename) + '"><img loading="lazy" alt="" src="' + esc(docUrl(d)) + '"><span>' + esc(d.filename) + '</span></button>'; }).join('') + '</div>' : '<p class="st-sub">There are no pictures in this job’s documents yet.</p>') +
          '<div class="pk-foot"><button type="button" class="st-btn pk-pc">From this computer…</button>' + (many && docs.length ? '<button type="button" class="st-btn pk-all">Select all</button><button type="button" class="st-btn pri pk-ok" disabled>Add</button>' : '') + '</div><input type="file" accept="image/*"' + (many ? ' multiple' : '') + ' hidden></div>';
        var file = $('input', box), okb = $('.pk-ok', box);
        function pull(d) { return { get: function () { return fetch(docUrl(d), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('“' + d.filename + '” could not be opened'); return r.blob(); }).then(function (b) { return new File([b], d.filename, { type: b.type }); }); } }; }
        function mark() { $$('.pk-it', box).forEach(function (b) { var n = sel.indexOf(+b.dataset.i); b.classList.toggle('on', n >= 0); b.dataset.n = n >= 0 ? n + 1 : ''; }); if (okb) { okb.disabled = !sel.length; okb.textContent = sel.length ? 'Add ' + sel.length : 'Add'; } }
        box.addEventListener('mousedown', function (e) { if (e.target === box) close(); });
        $('.pk-x', box).addEventListener('click', function () { close(); });
        $('.pk-pc', box).addEventListener('click', function () { file.click(); });
        file.addEventListener('change', function () { if (file.files.length) close(Array.from(file.files)); });
        $$('.pk-it', box).forEach(function (b) { b.addEventListener('click', function () { var i = +b.dataset.i; if (!many) { close([pull(docs[i])]); return; } var n = sel.indexOf(i); if (n >= 0) sel.splice(n, 1); else sel.push(i); mark(); }); });
        if (okb) { okb.addEventListener('click', function () { close(sel.map(function (i) { return pull(docs[i]); })); }); $('.pk-all', box).addEventListener('click', function () { sel = sel.length === docs.length ? [] : docs.map(function (d, i) { return i; }); mark(); }); }
        ($('.pk-it', box) || $('.pk-pc', box)).focus();
      });
    }

    // ---- putting them in ----
    function pics(list) { return Array.from(list || []).filter(function (f) { return f.get || /^image\//.test(f.type) || IMG.test(f.name || '') || /\.hei[cf]$/i.test(f.name || ''); }).sort(function (a, b) { return a.get || b.get ? 0 : a.name.localeCompare(b.name, undefined, { numeric: true }); }); }
    /* p: the frame to start from, or null for the first empty one */
    function place(files, p) {
      files = pics(files); if (!files.length || busy) { if (busy) A.toast('Still adding the last pictures'); else A.toast('Drop picture files here'); return Promise.resolve(); }
      busy = true; bar();
      var id = A.job().id, at = p ? key(p) : '';
      return putAll(files, function (n, all) { say('Adding ' + n + ' of ' + all + '…'); }, !p || !!p.closest('table')).then(function (r) {
        busy = false; if (!r.length || !A.job() || A.job().id !== id) { render(); return; }
        A.pushUndo(true);
        var L = pairs(), one = at && !L.some(function (x) { return key(x.p) === at; });
        if (one) { var q = $$('.sec .ed p', page).filter(function (x) { return key(x) === at; })[0]; if (q) set(q, r[0]); }
        else {
          var i = at ? L.findIndex(function (x) { return key(x.p) === at; }) : 0, first = !!at;
          r.forEach(function (x) { while (i < L.length && !first && specOf(L[i].p)) i++; first = false; if (i >= L.length) L = more(); set(L[i].p, x); i++; });
          changed(L[0].p);
        }
        render(); A.save(); A.toast(r.length === 1 ? 'Picture added' : r.length + ' pictures added');
      }, function (e) { busy = false; bar(); A.toast(e.message); });
    }
    function set(p, r) {
      if (!key(p)) p.dataset.pid = newId();
      if (drawingToken(p)) { p.innerHTML = '<span class="wimg" contenteditable="false">picture</span>'; changed(p); }
      figs()[key(p)] = { img: r.img, w: r.w, h: r.h, name: r.name };
    }
    function newId() { return '00F0' + ('0000' + Math.floor(Math.random() * 65536).toString(16)).slice(-4).toUpperCase(); }
    /* one more pair of rows at the end */
    function more() {
      var L = pairs(), l = L[L.length - 1], a = document.createElement('tr'), b = document.createElement('tr');
      a.innerHTML = '<td><p class="u" data-pid="' + newId() + '"><span class="wimg" contenteditable="false">picture</span></p></td>';
      b.innerHTML = '<td><p class="u" data-pid="' + newId() + '">Photograph <span class="fld" contenteditable="false">' + (L.length + 1) + '</span>: xxxxxxxxxxxx.</p></td>';
      l.ctr.after(a, b); return pairs();
    }
    function remove(p) {
      A.pushUndo(true); delete figs()[key(p)];
      if (!p.closest('table') && $('.wimg', p)) { p.textContent = 'XPutDrawingHereX'; changed(p); }
      render(); A.save();
    }
    function turn(p) {
      var s = specOf(p); if (!s || busy) return; busy = true;
      fetch(s.img, { credentials: 'same-origin' }).then(function (r) { return r.blob(); }).then(function (b) { return put(new File([b], s.name || 'photo' + (/png/.test(b.type) ? '.png' : '.jpg'), { type: b.type }), 90, !!p.closest('table')); }).then(function (r) { busy = false; A.pushUndo(true); r.name = s.name; figs()[key(p)] = r; render(); A.save(); }, function (e) { busy = false; A.toast(e.message); });
    }
    function swap(a, b) {
      var f = figs(), x = f[a], y = f[b]; if (a === b || !x) return;
      A.pushUndo(true); f[b] = x; if (y && y.img) f[a] = y; else delete f[a]; render(); A.save(); A.toast('Photographs swapped');
    }
    function dropUnused() {
      var L = pairs(), out = L.filter(function (x) { return !specOf(x.p); }); if (out.length === L.length) out.shift();
      if (!out.length) return;
      A.pushUndo(true); var ids = [];
      out.forEach(function (x) { [x.p, x.c].forEach(function (p) { ids.push(p); }); });
      A.forget(ids); var ed = out[0].p; ed = ed.closest('.ed'); out.forEach(function (x) { x.tr.remove(); x.ctr.remove(); });
      number(); A.job().blocks = A.job().blocks || {}; A.job().blocks[ed.dataset.k] = ed.innerHTML;
      render(); A.save(); A.toast(out.length + ' empty rows taken out');
    }
    function number() { pairs().forEach(function (x, i) { var f = $('.fld', x.c); if (f && f.textContent !== String(i + 1)) f.textContent = i + 1; }); }

    // ---- captions ----
    /* "Cracking to the wall. [3-5]" gives photographs 3, 4 and 5 that caption */
    function fromObs() {
      var o = {};
      $$('.ed[data-k="obs"] p', page).forEach(function (p) {
        if (p.closest('.cut')) return;
        var t = A.clean(A.text(p)), m = /^([\s\S]*?)\s*((?:\[[\d\s,–—\-&and]+\]\s*)+)\.?$/.exec(t); if (!m || !m[1]) return;
        m[2].replace(/(\d+)\s*(?:[–—-]\s*(\d+))?/g, function (_, a, b) { for (var n = +a, e = Math.min(b ? +b : +a, +a + 200); n <= e; n++) o[n] = /[.!?]$/.test(m[1]) ? m[1] : m[1] + '.'; });
      });
      return o;
    }
    function captions() {
      var o = fromObs(), L = pairs(), n = 0;
      if (!Object.keys(o).length) { A.toast('No photo numbers like [1-4] at the end of the Observations'); return; }
      A.pushUndo(true);
      L.forEach(function (x, i) {
        var t = o[i + 1], f = $('.fld', x.c); if (!t || !f) return;
        var had = A.clean(A.text(x.c)).replace(/^Photograph\s+\d+\s*:\s*/, ''); if (had === t) return;
        while (f.nextSibling) f.nextSibling.remove(); f.after(document.createTextNode(': ' + t)); n++;
      });
      if (n) { changed(L[0].c); A.save(); }
      A.toast(n ? n + ' captions written from the Observations' : 'The captions already match the Observations');
    }

    // ---- what is shown ----
    var ctl = null, over = null, hideT = 0, msg = '';
    function say(t) { msg = t; var s = $('.phbar .ph-say', page); if (s) s.textContent = t; }
    function bar() {
      $$('.phbar', page).forEach(function (n) { n.remove(); });
      var t = table(); if (!t) return;
      var L = pairs(), have = L.filter(function (x) { return specOf(x.p); }).length, b = document.createElement('div'); b.className = 'phbar'; b.setAttribute('data-gen', '1');
      b.innerHTML = '<span class="ph-say">' + (busy ? esc(msg || 'Adding…') : have ? have + ' of ' + L.length + ' photo rows used' : 'No photographs yet') + '</span>' +
        '<button type="button" data-a="add">Add photographs…</button><button type="button" data-a="cap" title="Uses the photo numbers at the end of each observation, such as [1-4]">Captions from Observations</button>' +
        (have && have < L.length ? '<button type="button" data-a="cut">Remove ' + (L.length - have) + ' empty rows</button>' : '');
      if (busy) $$('button', b).forEach(function (x) { x.disabled = true; });
      b.addEventListener('click', function (e) { var a = e.target.dataset.a; if (a === 'add') choose(true).then(function (f) { if (f.length) place(f, null); }); else if (a === 'cap') captions(); else if (a === 'cut') dropUnused(); });
      t.closest('.ed').before(b);
    }
    function render() {
      if (!A.job() || !page) return;
      hideCtl(true);
      $$('.sec .ed p', page).forEach(function (p) {
        var w = $('.wimg', p);
        p.classList.toggle('drawhere', drawingToken(p));
        if (!w) return;
        var s = specOf(p); w.classList.toggle('has', !!s); w.draggable = !!s;
        w.textContent = s ? '' : 'Click to choose a picture, or drop one here';
        if (s) { w.style.backgroundImage = 'url("' + s.img + '")'; w.style.aspectRatio = s.w + ' / ' + s.h; w.title = s.name || ''; } else { w.removeAttribute('style'); w.removeAttribute('title'); }
      });
      var t = table(); if (t) t.classList.add('phtb');
      number(); bar();
    }
    function hideCtl(now) { clearTimeout(hideT); var f = function () { if (ctl) ctl.hidden = true; over = null; }; if (now) f(); else hideT = setTimeout(f, 250); }
    function showCtl(p) {
      clearTimeout(hideT); if (over === p) return; over = p;
      if (!ctl) {
        ctl = document.createElement('div'); ctl.id = 'phctl'; ctl.setAttribute('data-gen', '1');
        ctl.innerHTML = '<button type="button" data-a="rep">Replace…</button><button type="button" data-a="turn" title="Turn a quarter to the right">Turn</button><button type="button" data-a="rm">Remove</button>';
        ctl.addEventListener('mouseenter', function () { clearTimeout(hideT); }); ctl.addEventListener('mouseleave', function () { hideCtl(); });
        ctl.addEventListener('mousedown', function (e) { e.preventDefault(); });
        ctl.addEventListener('click', function (e) { var a = e.target.dataset.a, q = over; if (!q || !a) return; if (a === 'rep') choose(false).then(function (f) { if (f.length) place(f.slice(0, 1), q); }); else if (a === 'turn') turn(q); else remove(q); });
        page.appendChild(ctl);
      }
      var r = $('.wimg', p).getBoundingClientRect(), g = page.getBoundingClientRect();
      ctl.hidden = false; ctl.style.left = (r.left - g.left + r.width / 2 - ctl.offsetWidth / 2) + 'px'; ctl.style.top = (r.top - g.top + 8) + 'px';
    }
    function slotAt(t) { var w = t && t.closest && t.closest('.wimg'); return w ? w.closest('p') : t && t.closest ? t.closest('p.drawhere') : null; }
    page.addEventListener('mouseover', function (e) { var p = slotAt(e.target); if (p && specOf(p)) showCtl(p); else if (over && !(ctl && ctl.contains(e.target))) hideCtl(); });
    page.addEventListener('click', function (e) { var p = slotAt(e.target); if (!p || specOf(p) || busy) return; e.preventDefault(); choose(!!p.closest('table')).then(function (f) { if (f.length) place(f, p); }); });
    // files from the computer, or one photograph onto another
    page.addEventListener('dragstart', function (e) { var p = slotAt(e.target); if (!p || !specOf(p)) return; e.dataTransfer.setData('text/x-strata-photo', key(p)); e.dataTransfer.effectAllowed = 'move'; });
    function target(e) {
      var ty = Array.from((e.dataTransfer && e.dataTransfer.types) || []), mine = ty.indexOf('text/x-strata-photo') >= 0; if (!mine && ty.indexOf('Files') < 0) return null;
      var p = slotAt(e.target), f = !mine && e.target.closest && e.target.closest('figure.fig'), t = !mine && !p && e.target.closest && (e.target.closest('.phtb') || e.target.closest('.phbar'));
      return p || f || t ? { p: p, fig: f, all: t, mine: mine, el: p ? $('.wimg', p) || p : f ? $('.stage', f) : t } : null;
    }
    var lit = null; function light(n) { if (lit && lit !== n) lit.classList.remove('dropon'); lit = n; if (n) n.classList.add('dropon'); }
    page.addEventListener('dragover', function (e) { var t = target(e); light(t && t.el); if (t) { e.preventDefault(); e.dataTransfer.dropEffect = t.mine ? 'move' : 'copy'; } });
    page.addEventListener('dragleave', function (e) { if (!e.relatedTarget || !page.contains(e.relatedTarget)) light(null); });
    page.addEventListener('drop', function (e) {
      var t = target(e); light(null); if (!t) return; e.preventDefault(); e.stopPropagation();
      if (t.mine) swap(e.dataTransfer.getData('text/x-strata-photo'), key(t.p)); else if (t.fig) figure(t.fig.dataset.fig, e.dataTransfer.files); else place(e.dataTransfer.files, t.p);
    });

    // ---- the report's own figures ----
    function figure(id, files) {
      files = pics(files).slice(0, 1); if (!files.length || busy) return Promise.resolve();
      busy = true; A.toast('Adding the picture…');
      return putAll(files, function () {}).then(function (r) {
        busy = false; if (!r.length) return; A.pushUndo(true);
        figs()[id] = { img: r[0].img, w: r[0].w, h: r[0].h, name: r[0].name, crop: [0, 0, 1, 1], labels: [] };
        A.redraw(); A.save();
      });
    }
    return {
      render: render, bar: bar,
      chooseFigure: function (id) { choose(false).then(function (f) { if (f.length) figure(id, f); }); },
      /* for the Word file: which rows there are, by paragraph id */
      rows: function (idOf) { return pairs().map(function (x) { return [idOf(x.p), idOf(x.c)]; }).filter(function (x) { return x[0] && x[1]; }); }
    };
  };
})(window);
