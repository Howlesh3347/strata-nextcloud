/* Strata pictures: put figures and drawings in by hand. Click a frame, or drop files on it. The photo appendix shows what was
   made in the photographs and observations window (strata-obs.js); a click on it opens that window.
   What is chosen is kept in state.fig under the paragraph's own number, so the text of the section is never touched. */
(function (global) {
  'use strict';
  var IMG = /\.(png|jpe?g|webp|gif|bmp)$/i, MAX = 2600;

  global.StrataPhotos = function (A) {
    var $ = A.$, $$ = A.$$, page = A.page, esc = A.esc, busy = false, OB = null;

    // ---- where pictures go ----
    function key(p) { return p.dataset.wp != null ? 'w' + p.dataset.wp : p.dataset.pid || ''; }
    function figs() { var s = A.job().state; return s.fig = s.fig && !Array.isArray(s.fig) ? s.fig : {}; }
    function specOf(p) { var f = figs()[key(p)]; return f && f.img ? f : null; }
    function table() { return $$('.sec .ed table', page).filter(function (t) { return $('.wimg', t) && $('.fld', t) && /Photograph\s*\d/.test(t.textContent); })[0] || null; }
    /* the photo table as pairs of rows: the picture, and its caption below */
    function pairs() {
      var t = table(), o = [];
      if (t) $$('.wimg', t).forEach(function (w) { var tr = w.closest('tr'), nx = tr.nextElementSibling, c = nx && !$('.wimg', nx) && $('p', nx); if (c) o.push({ w: w, p: w.closest('p'), tr: tr, ctr: nx, c: c }); });
      return o;
    }
    function changed(p) { var ed = p && p.closest('.ed[data-k]'); if (ed) { A.job().blocks = A.job().blocks || {}; A.job().blocks[ed.dataset.k] = ed.innerHTML; } }
    function drawingToken(p) { return /^XPut\w+X$/.test(A.clean(A.text(p))); }

    /* the drawings of an appendix: the place the template has for one, and those added behind it, each on a page of its own */
    function isDraw(p) { if (!p || p.closest('table') || p.closest('figure')) return false; return drawingToken(p) || (!!$('.wimg', p) && (!ownPic(p) || !!(figs()[key(p)] || {}).draw)); }
    function drawings(p) { var ed = p.closest('.ed'); return ed ? $$('p', ed).filter(isDraw) : [p]; }

    // ---- getting a picture ready ----
    /* upright, no larger than the report needs, and in a format Word shows */
    function prep(file, turn, photo) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (b) {
        var k = Math.min(1, MAX / Math.max(b.width, b.height)), w = Math.round(b.width * k), h = Math.round(b.height * k), png = /png|gif|bmp/.test(file.type) || /\.(png|gif|bmp)$/i.test(file.name || '');
        if (turn === 'fit') turn = w > h * 1.15 ? 270 : 0;
        turn = turn || 0; if (photo) png = false; // photographs are kept as JPG: a quarter of the size, and no difference to see
        if (!turn && k === 1 && png && file.type === 'image/png' && file.size < 4e6) return { blob: file, w: w, h: h, ext: 'png' };
        var c = document.createElement('canvas'), q = turn % 180; c.width = q ? h : w; c.height = q ? w : h;
        var x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
        if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
        x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 180); x.drawImage(b, -w / 2, -h / 2, w, h);
        return new Promise(function (ok) { c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.9); }).then(function (o) { return { blob: o, w: c.width, h: c.height, ext: png ? 'png' : 'jpg', turned: !!turn }; });
      }, function () { throw new Error('“' + (file.name || 'This file') + '” is not a picture the browser can open' + (/\.hei[cf]$/i.test(file.name || '') ? '. Save iPhone HEIC photos as JPG first.' : '.')); });
    }
    /* a picture waits for the connection instead of being dropped */
    function up(fd) { var job = A.job().id; return (function go() { return A.api('POST', '/jobs/' + encodeURIComponent(job) + '/sources', fd).catch(function (e) { if (!e.off) throw e; A.toast('No connection. The picture goes in as soon as it is back; keep this page open.', true); return new Promise(function (ok) { setTimeout(ok, 4000); }).then(go); }); })(); }
    function put(file, turn, photo) {
      return prep(file, turn, photo).then(function (r) {
        var fd = new FormData(), n = 'pic-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + r.ext;
        fd.append('file', new File([r.blob], n, { type: r.blob.type }));
        return up(fd).then(function (u) { return { img: u.url, w: r.w, h: r.h, name: file.name || '', turned: turn === 'fit' && r.turned }; }).then(function (o) {
          // a light copy for the editor; the finished report gets the good one
          if (Math.max(r.w, r.h) <= 1300) return o;
          return createImageBitmap(r.blob).then(function (b) { var k = 1200 / Math.max(b.width, b.height), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.82); }); })
            .then(function (b) { var f2 = new FormData(); f2.append('file', new File([b], n.replace(/\.\w+$/, '-s.jpg'), { type: 'image/jpeg' })); return up(f2); }).then(function (u) { o.lo = u.url; return o; }, function () { return o; });
        });
      });
    }
    /* three at a time; one bad file does not stop the others */
    function putAll(files, say, photo, turn) {
      var out = [], i = 0, done = 0, bad = [];
      function next() {
        if (i >= files.length) return Promise.resolve();
        var n = i++; return Promise.resolve(files[n].get ? files[n].get() : files[n]).then(function (f) { return put(f, turn || 0, photo); }).then(function (r) { out[n] = r; }, function (e) { bad.push(e.message); }).then(function () { say(++done, files.length); return next(); });
      }
      return Promise.all([next(), next(), next()]).then(function () { if (bad.length) A.toast(allBad(bad)); return out.filter(Boolean); });
    }

    // ---- choosing ----
    function docUrl(d) { return A.base + '/jobs/' + encodeURIComponent(A.job().id) + '/docs/' + encodeURIComponent(d.id) + '?inline=1'; }
    /* many: photographs in order; 'draw': drawings, as many as wanted, also pages of a PDF; first: a document to look into straight away */
    function choose(many, first) {
      var draw = many === 'draw'; if (draw) many = false;
      return new Promise(function (ok) {
        var docs = ((A.job().docs) || []).filter(function (d) { return IMG.test(d.filename || ''); }).sort(function (a, b) { return String(a.filename).localeCompare(b.filename, undefined, { numeric: true }); });
        var box = $('#st-pick') || document.createElement('div'), sel = []; box.id = 'st-pick'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Choose a picture'); A.root.appendChild(box);
        function close(v) { box.remove(); document.removeEventListener('keydown', esc1, true); document.removeEventListener('paste', pasted, true); shut.forEach(function (f) { try { f(); } catch (e) {} }); ok(v || []); }
        function esc1(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
        document.addEventListener('keydown', esc1, true);
        var X = global.StrataExtract, inside = many || !X ? [] : ((A.job().docs) || []).filter(function (d) { return /^(pdf|docx|eml|zip)$/.test(X.kind(d.filename, d.mime)); }), extra = [], shut = [];
        box.innerHTML = '<div class="pk-card"><div class="pk-head"><strong>' + (many ? 'Choose photographs' : draw ? 'Choose drawings' : 'Choose a picture') + '</strong><button type="button" class="st-btn sm pk-x" aria-label="Close">✕</button></div>' +
          '<div class="pk-body">' + (inside.length ? '<div class="pk-docs"><p class="st-sub">Take it from a document: a page as it is, or a picture in it.</p><div class="pk-dl">' + inside.map(function (d, i) { return '<button type="button" class="st-btn sm pk-doc" data-i="' + i + '">' + esc(d.filename) + '</button>'; }).join('') + '</div></div>' : '') +
          '<p class="st-sub pk-say" role="status" hidden></p><div class="pk-grid pk-ex" hidden></div>' +
          (docs.length ? '<p class="st-sub">Pictures in this job' + (many || draw ? '. They go in in the order you click them.' : '.') + '</p><div class="pk-grid pk-pics">' + docs.map(function (d, i) { return '<button type="button" class="pk-it" data-i="' + i + '" title="' + esc(d.filename) + '"><img loading="lazy" alt="" src="' + esc(docUrl(d)) + '"><span>' + esc(d.filename) + '</span></button>'; }).join('') + '</div>' : inside.length ? '' : '<p class="st-sub">There are no pictures in this job’s documents yet.</p>') +
          '</div><div class="pk-foot"><button type="button" class="st-btn pk-pc">From this computer…</button><span class="st-sub pk-tip">' + (many ? '' : 'or press Ctrl+V to paste one') + '</span>' + (many && docs.length ? '<button type="button" class="st-btn pk-all">Select all</button>' : '') + (draw || (many && docs.length) ? (draw ? '<button type="button" class="st-btn pk-every" hidden>All pages</button>' : '') + '<button type="button" class="st-btn pri pk-ok" disabled>Add</button>' : '') + '</div><input type="file" accept="image/*' + (many ? '" multiple' : ',.pdf,.docx,.eml,.zip"' + (draw ? ' multiple' : '')) + ' hidden></div>';
        var file = $('input', box), okb = $('.pk-ok', box), ex = $('.pk-ex', box), sayEl = $('.pk-say', box);
        function pull(d) { return { get: function () { return fetch(docUrl(d), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('“' + d.filename + '” could not be opened'); return r.blob(); }).then(function (b) { return new File([b], d.filename, { type: b.type }); }); } }; }
        function mark() { $$('.pk-pics .pk-it', box).forEach(function (b) { var n = sel.indexOf(+b.dataset.i); b.classList.toggle('on', n >= 0); b.dataset.n = n >= 0 ? n + 1 : ''; }); if (okb) { okb.disabled = !sel.length; okb.textContent = sel.length ? 'Add ' + sel.length : 'Add'; } }
        /* drawings: clicked ones get a number, from the job's pictures and from documents alike */
        var got = [];
        function pick(b, get) { var i = got.findIndex(function (x) { return x.b === b; }); if (i >= 0) got.splice(i, 1); else got.push({ b: b, get: get }); shown(); }
        function shown() { $$('.pk-it', box).forEach(function (b) { var n = got.findIndex(function (x) { return x.b === b; }); b.classList.toggle('on', n >= 0); b.dataset.n = n >= 0 ? n + 1 : ''; }); okb.disabled = !got.length; okb.textContent = got.length ? 'Add ' + got.length : 'Add'; }
        function telling(t) { sayEl.hidden = !t; sayEl.textContent = t || ''; }
        /* the pages and pictures of one document */
        function look(name, blob, btn) {
          $$('.pk-doc', box).forEach(function (b) { b.classList.toggle('pri', b === btn); b.disabled = true; }); ex.hidden = true; if (draw) $$('.pk-it', ex).forEach(function (b) { if (!b.classList.contains('on')) b.remove(); }); else ex.textContent = ''; telling('Opening ' + name + '…');
          return Promise.resolve(blob).then(function (b) { return X.sheets(b, name, function (t) { telling('Reading ' + t); }); }).then(function (r) {
            if (!box.isConnected) { r.close(); return; } shut.push(r.close); extra = r.items; telling(extra.length ? '' : 'There are no pictures in “' + name + '”.');
            extra.forEach(function (x, i) { var b = document.createElement('button'); b.type = 'button'; b.className = 'pk-it'; b.title = x.name; var u = URL.createObjectURL(x.thumb); shut.push(function () { URL.revokeObjectURL(u); }); b.innerHTML = '<img alt="" src="' + u + '"><span>' + esc(x.page ? 'Whole ' + x.name.split(', ').pop() : /^(photo|image)\D*\d+,/i.test(x.name) ? x.name.split(',')[0] : x.name.replace(name.replace(/\.\w+$/, '') + ', ', 'Picture on ').replace(/^Picture on picture /, 'Picture ')) + '</span>'; b.addEventListener('click', function () { if (draw) { pick(b, x.get); return; } telling('Getting ' + x.name + '…'); x.get().then(function (f) { close([f]); }, function (e) { telling(e.message); }); }); ex.appendChild(b); });
            ex.hidden = !ex.firstChild; var ev = $('.pk-every', box), pgs = $$('.pk-it', ex).filter(function (b, i) { return !b.classList.contains('on') && /^Whole/.test(b.textContent); }); if (ev) { ev.hidden = pgs.length < 2; ev.textContent = 'All ' + pgs.length + ' pages of ' + name.slice(0, 40); ev.onclick = function () { pgs.forEach(function (b) { if (!b.classList.contains('on')) b.click(); }); ev.hidden = true; }; } if (extra.length) ex.scrollIntoView({ block: 'nearest' });
          }).catch(function (e) { telling(e.message); }).then(function () { $$('.pk-doc', box).forEach(function (b) { b.disabled = false; }); });
        }
        function given(fs) { var f = Array.from(fs || [])[0]; if (!f) return; if (draw && fs.length > 1 && pics(fs).length === fs.length) { close(pics(fs)); return; } if (many) { close(Array.from(fs)); return; } if (X && /^(pdf|docx|eml|zip)$/.test(X.kind(f.name, f.type))) look(f.name, f, null); else close([f]); }
        function pasted(e) { var fs = Array.from((e.clipboardData && e.clipboardData.files) || []); if (!fs.length) return; e.preventDefault(); e.stopPropagation(); given(fs); }
        document.addEventListener('paste', pasted, true);
        box.addEventListener('dragover', function (e) { e.preventDefault(); e.stopPropagation(); }); box.addEventListener('drop', function (e) { e.preventDefault(); e.stopPropagation(); given(e.dataTransfer.files); });
        box.addEventListener('mousedown', function (e) { if (e.target === box) close(); });
        $('.pk-x', box).addEventListener('click', function () { close(); });
        $('.pk-pc', box).addEventListener('click', function () { file.click(); });
        file.addEventListener('change', function () { given(file.files); });
        $$('.pk-doc', box).forEach(function (b) { b.addEventListener('click', function () { var d = inside[+b.dataset.i]; look(d.filename, pull(d).get(), b); }); });
        $$('.pk-pics .pk-it', box).forEach(function (b) { b.addEventListener('click', function () { var i = +b.dataset.i; if (draw) { pick(b, pull(docs[i]).get); return; } if (!many) { close([pull(docs[i])]); return; } var n = sel.indexOf(i); if (n >= 0) sel.splice(n, 1); else sel.push(i); mark(); }); });
        // the pages are drawn before their documents are closed
        if (draw) okb.addEventListener('click', function () { okb.disabled = true; var out = []; got.reduce(function (q, x, i) { return q.then(function () { telling('Getting ' + (i + 1) + ' of ' + got.length + '…'); return x.get(); }).then(function (f) { out.push(f); }); }, Promise.resolve()).then(function () { out.inOrder = true; close(out); }, function (e) { okb.disabled = false; telling(e.message); }); });
        if (first) look(first.name, first, null);
        if (okb && !draw) { okb.addEventListener('click', function () { close(sel.map(function (i) { return pull(docs[i]); })); }); $('.pk-all', box).addEventListener('click', function () { sel = sel.length === docs.length ? [] : docs.map(function (d, i) { return i; }); mark(); }); }
        ($('.pk-doc', box) || $('.pk-it', box) || $('.pk-pc', box)).focus();
      });
    }

    // ---- putting them in ----
    function pics(list) { return Array.from(list || []).filter(function (f) { return f.get || /^image\//.test(f.type) || IMG.test(f.name || '') || /\.hei[cf]$/i.test(f.name || ''); }).sort(function (a, b) { return a.get || b.get ? 0 : a.name.localeCompare(b.name, undefined, { numeric: true }); }); }
    /* p: the frame to start from, or null for the first empty one */
    function place(files, p) {
      files = pics(files); if (!files.length) { A.toast('Drop picture files here'); return Promise.resolve(); } if (busy) return free().then(function () { return place(files, p); });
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
    /* drawings: into p, and as many more behind it as there are files. p null: behind the last one */
    function draws(files, p, last) {
      var chosen = files && files.inOrder; files = Array.from(files || []); if (busy) return free().then(function () { files.inOrder = chosen; return draws(files, p, last); });
      var pdf = chosen ? null : files.filter(function (f) { return !f.get && !pics([f]).length; })[0];
      if (pdf && global.StrataExtract && /^(pdf|docx|eml|zip)$/.test(global.StrataExtract.kind(pdf.name, pdf.type))) return choose('draw', pdf).then(function (f) { return f.length ? draws(f, p, last) : null; });
      if (!chosen) files = pics(files); if (!files.length) { A.toast('Drop picture or PDF files here'); return Promise.resolve(); }
      busy = true; A.toast(files.length === 1 ? 'Adding the drawing…' : 'Adding ' + files.length + ' drawings…', true); var id = A.job().id, at = key(p || last);
      return putAll(files, function (n, all) { if (all > 1) A.toast('Adding drawing ' + n + ' of ' + all + '…', true); }, false, 'fit').then(function (r) {
        busy = false; var q = $$('.sec .ed p', page).filter(function (x) { return key(x) === at; })[0]; if (!r.length || !A.job() || A.job().id !== id || !q) { render(); return; }
        A.pushUndo(true); var add = !p;
        r.forEach(function (x) {
          if (add) { var n = document.createElement('p'); n.className = 'c'; n.dataset.pid = newId(); n.innerHTML = '<span class="wimg" contenteditable="false">picture</span>'; q.after(n); q = n; }
          add = true; var d = (figs()[key(q)] || {}).draw || (!!q.dataset.pid && q.dataset.pid.indexOf('00F0') === 0 && !drawingToken(q)); set(q, x); if (d) figs()[key(q)].draw = 1;
        });
        render(); changed(q); A.save(); var t = r.filter(function (x) { return x.turned; }).length;
        A.toast((r.length === 1 ? 'Drawing added' : r.length + ' drawings added, each on its own page') + (t ? '. ' + (r.length === 1 ? 'Turned to fill the page' : t + ' turned to fill the page') + '; Turn changes that' : ''));
      }, function (e) { busy = false; A.toast(e.message); });
    }
    /* pages of documents, one after the other below the title of the last appendix */
    function sheets(files, ed) {
      if (busy) return free().then(function () { return sheets(files, ed); }); files = Array.from(files); busy = true; A.toast('Adding ' + files.length + (files.length === 1 ? ' page…' : ' pages…'), true); var id = A.job().id;
      return putAll(files, function (n, all) { if (all > 1) A.toast('Adding page ' + n + ' of ' + all + '…', true); }, false, 0).then(function (r) {
        busy = false; ed = $('.ed[data-k="app-c"]', page); if (!r.length || !ed || !A.job() || A.job().id !== id) return; A.pushUndo(true);
        $$('p', ed).forEach(function (p) { if (!p.textContent.trim() && !$('.wimg', p)) p.remove(); });
        r.forEach(function (x) { var n = document.createElement('p'); n.className = 'c'; n.dataset.pid = newId(); n.innerHTML = '<span class="wimg" contenteditable="false">picture</span>'; ed.appendChild(n); set(n, x); figs()[key(n)].draw = 1; });
        render(); changed(ed.lastElementChild); A.save(); A.toast(r.length === 1 ? 'Page added' : r.length + ' pages added');
      }, function (e) { busy = false; A.toast(e.message); });
    }
    /* the pictures move, the places stay: the first place is the template's own */
    function shift(p, by) { var L = drawings(p), i = L.indexOf(p), q = L[i + by]; if (!q) return; A.pushUndo(true); var f = figs(), a = f[key(p)], b = f[key(q)], da = a.draw, db = b.draw; f[key(p)] = b; f[key(q)] = a; b.draw = da; a.draw = db; if (!b.draw) delete b.draw; if (!a.draw) delete a.draw; changed(p); render(); A.save(); }
    /* a picture in the text goes past the line above or below it, together with its caption */
    function step(p, by) {
      var c = capOf(p), first = p, last = c || p, to = by < 0 ? first.previousElementSibling : last.nextElementSibling; while (to && to.hasAttribute('data-gen')) to = by < 0 ? to.previousElementSibling : to.nextElementSibling; if (!to) return;
      if (by < 0 && to.classList.contains('cap') && ownPic(to.previousElementSibling)) to = to.previousElementSibling; if (by > 0 && ownPic(to) && capOf(to)) to = capOf(to);
      A.pushUndo(true); if (by < 0) to.before(p); else to.after(p); if (c) p.after(c); render(); changed(p); A.save(); p.scrollIntoView({ block: 'center' });
    }
    function set(p, r) {
      if (!key(p)) p.dataset.pid = newId();
      if (drawingToken(p)) { p.innerHTML = '<span class="wimg" contenteditable="false">picture</span>'; changed(p); }
      figs()[key(p)] = { img: r.img, w: r.w, h: r.h, name: r.name }; if (r.lo) figs()[key(p)].lo = r.lo;
    }
    // ---- pictures in the text: a line for the picture and a caption below it ----
    function ownPic(p) { return !!p && !p.closest('table') && String(p.dataset.pid || '').indexOf('00F0') === 0 && !!$('.wimg', p); }
    function capOf(p) { var c = p.nextElementSibling; return c && c.classList.contains('cap') && ($('.fld', c) || String(c.dataset.pid || '').indexOf('00F0') === 0) ? c : null; }
    /* below this line; without files the person chooses first */
    function addAfter(p, files) {
      if (!p) return Promise.resolve();
      return (files ? Promise.resolve(files) : choose(false)).then(function (f) {
        f = pics(f); if (busy) return free().then(function () { return addAfter(p, f); }); if (!f.length || !p.isConnected) return; busy = true; A.toast(f.length === 1 ? 'Adding the picture…' : 'Adding the pictures…', true); var id = A.job().id;
        return putAll(f, function () {}).then(function (r) {
          busy = false; if (!r.length || !A.job() || A.job().id !== id) return; A.pushUndo(true);
          var at = p.isConnected ? p.closest('table') || p : null, last = null; if (!at) { A.toast('That line is not there any more'); return; }
          if (ownPic(at) && capOf(at)) at = capOf(at);
          r.forEach(function (x) {
            var a = document.createElement('p'), c = document.createElement('p'); a.className = 'c'; a.dataset.pid = newId(); a.innerHTML = '<span class="wimg" contenteditable="false">picture</span>'; c.className = 'cap'; c.dataset.pid = newId(); c.innerHTML = 'Figure <span class="fld" contenteditable="false">0</span>: xxxxxxxxxxxx';
            at.after(a, c); at = c; last = c; figs()[a.dataset.pid] = { img: x.img, w: x.w, h: x.h, name: x.name }; if (x.lo) figs()[a.dataset.pid].lo = x.lo;
          });
          render(); changed(last); A.save(); A.toast(r.length === 1 ? 'Picture added. Type its caption' : r.length + ' pictures added. Type their captions');
          // the caption is ready to be typed over
          var ed = last.closest('.ed'), t = last.lastChild, g = document.createRange(); if (ed && t && t.nodeType === 3) { ed.focus({ preventScroll: true }); g.setStart(t, 2); g.setEnd(t, t.nodeValue.length); var q = global.getSelection(); q.removeAllRanges(); q.addRange(g); last.scrollIntoView({ block: 'center' }); }
        }, function (e) { busy = false; A.toast(e.message); });
      });
    }
    /* files that could not be used: every one by its name */
    function allBad(l) {
      if (l.length < 2) return l[0]; var n = l.map(function (t) { return (/^“(.+?)”/.exec(t) || [])[1] || t; });
      return n.length + ' files could not be used: ' + n.slice(0, 8).join(', ') + (n.length > 8 ? ' and ' + (n.length - 8) + ' more' : '') + '. The browser cannot open them as pictures.' + (n.some(function (x) { return /\.hei[cf]$/i.test(x); }) ? ' Save iPhone HEIC photos as JPG first.' : '');
    }
    /* Figures are numbered through as they stand in the report, and the number is one Word counts itself */
    var CAPS = {}, ORPH = {}, CAPJOB = ''; // the number each caption had last, and the mentions of figures that are gone
    function figNumbers(mine) {
      var pid = function (p) { return p.dataset.pid || (p.dataset.wp != null ? 'w' + p.dataset.wp : ''); }, had = CAPS, n = 0, moved = {}, came = {}, gone = {}, J = (A.job() || {}).id || ''; CAPS = {}; if (CAPJOB !== J) { CAPJOB = J; ORPH = {}; had = {}; mine = false; }
      $$('.sec p.cap', page).forEach(function (p) {
        var f = $('.fld', p), t = p.firstChild; while (t && t.nodeType !== 3 && t !== f) t = t.firstChild || t.nextSibling;
        if (!f && t && t.nodeType === 3) { var m = /^(\s*Figure\s+)(\d+)(?=\D|$)/.exec(t.nodeValue); if (m) { f = document.createElement('span'); f.className = 'fld'; f.contentEditable = 'false'; f.textContent = m[2]; var rest = t.splitText(m[1].length); rest.nodeValue = rest.nodeValue.slice(m[2].length); rest.before(f); } }
        else if (f && t && t.nodeType === 3 && /^\s*Figure\s+\d+$/.test(t.nodeValue)) t.nodeValue = 'Figure ';
        if (!f || !/^\s*Figure\b/.test(p.textContent) || p.closest('.sec.off,.blk.off')) return;
        n++; var k = pid(p); if (CAPS[k]) k = ''; var old = k && had[k] ? had[k] : 0, said = /^[1-9]\d*$/.test(f.textContent) ? +f.textContent : 0; if (old) { if (old !== n) moved[old] = n; } else if (said) came[said] = n;
        if (k) CAPS[k] = n; if (f.textContent !== String(n)) f.textContent = n;
      });
      Object.keys(had).forEach(function (k) { if (!CAPS[k]) gone[had[k]] = 1; });
      if (!mine) return;
      // a caption that is there under another identity now is the same figure
      Object.keys(came).forEach(function (x) { if (gone[x]) { delete gone[x]; if (came[x] !== +x) moved[x] = came[x]; delete came[x]; } });
      // "see Figure 4" in a sentence goes along when that figure has another number now. When the figure is gone the sentence
      // says so, and does not name the next one; when it is pasted somewhere else, the sentence finds it again
      if (!Object.keys(moved).length && !Object.keys(gone).length && !Object.keys(came).length) return; var hit = 0, lost = 0, eds = [];
      $$('.sec .ed p:not(.cap),.sec .ed h3', page).forEach(function (p) {
        if (p.closest('.sec.off,.blk.off,.cut') || !/\bFigures?\s+(\d|XX\b)/.test(p.textContent)) return;
        var w = document.createTreeWalker(p, 4), t, o = (pid(p) && ORPH[pid(p)]) || [], q = [], i = 0; while ((t = w.nextNode())) { if (t.parentElement.closest('[data-gen],.fld')) continue; var v = t.nodeValue.replace(/\b(Figures?\s+)((?:\d+|XX)\b(?![.:]?\d|\.[A-Z]\b)(?:\s*(?:,|&|and|to|-|–)\s*(?:\d+|XX)\b(?![.:]?\d))*)(?!\s*(?:,\s*)?(?:of|in|from)\s+(?:the\s+)?(?:AS|NZS|NCC|BCA|ABCB|ISO|EN|[Ss]tandard|Australian|National|Building Code|Volume)\b)/g, function (a, b, c) { return b + c.replace(/\d+|XX/g, function (x) {
          if (x === 'XX') { var was = o[i++]; if (was && came[was]) { hit++; return came[was]; } q.push(was || 0); return x; }
          if (gone[x]) { q.push(+x); lost++; return 'XX'; } if (moved[x]) { hit++; return moved[x]; } return x; }); }); if (v !== t.nodeValue) { t.nodeValue = v; if (eds.indexOf(p) < 0) eds.push(p); } }
        if (pid(p)) { if (q.length) ORPH[pid(p)] = q; else delete ORPH[pid(p)]; }
      });
      if (eds.length) { eds.forEach(changed); A.save(); setTimeout(function () { A.toast((hit ? 'The figures are numbered again. ' + (hit === 1 ? 'One mention' : hit + ' mentions') + ' in the text went along. ' : '') + (lost ? (lost === 1 ? 'One mention names' : lost + ' mentions name') + ' a figure that is gone: it says “Figure XX” there now.' : '')); }, 1200); }
    }
    function newId() {
      var used = figs(), id; do { id = '00F0' + ('0000' + Math.floor(Math.random() * 65536).toString(16)).slice(-4).toUpperCase(); } while (used[id] || GIVEN[id] || page.querySelector('[data-pid="' + id + '"]')); GIVEN[id] = 1; return id;
    }
    var GIVEN = {};
    /* two rows with one number between them (made before 9.14): the second gets its own, and its own photograph back */
    function apart() {
      var had = {}, eds = []; $$('.sec .ed [data-pid^="00F0"]', page).forEach(function (p) {
        var id = p.dataset.pid; if (!had[id]) { had[id] = 1; return; } var n = p.dataset.pid = newId(); had[n] = 1; var i = pairs().findIndex(function (x) { return x.p === p; }), f = i >= 0 && OB ? OB.at(i) : null;
        if (f) figs()[n] = f; else if ($('.wimg', p) && figs()[id]) figs()[n] = JSON.parse(JSON.stringify(figs()[id])); if (eds.indexOf(p) < 0) eds.push(p);
      });
      // captions without a photograph that only repeat another caption: left behind by versions before 9.14
      var t = table(), body = function (r) { var m = /^Photograph\s+\d+\s*:\s*(.*)$/.exec(A.clean(A.text(r))); return m ? m[1] : null; }, real = {}; pairs().forEach(function (x) { real[body(x.c)] = 1; });
      if (t) $$('tr', t).forEach(function (r) { var up = r.previousElementSibling, b = body(r); if (b === null || !real[b] || $('.wimg', r) || !up || $('.wimg', up)) return; var ed = r.closest('.ed'), c = $('p', ed); r.remove(); if (eds.indexOf(c) < 0) eds.push(c); });
      if (eds.length) { eds.forEach(changed); A.save(); }
    }
    /* one more pair of rows at the end */
    function more() {
      // the same row gets the same number in everybody's window, or two people adding photographs would each make their own
      function rowId(n) { var id = '00F' + (0x1000 + n).toString(16).toUpperCase().slice(-4).padStart(4, '0'); id = '00F0' + id.slice(3); return figs()[id] || page.querySelector('[data-pid="' + id + '"]') ? newId() : id; }
      var L = pairs(), l = L[L.length - 1], a = document.createElement('tr'), b = document.createElement('tr');
      a.innerHTML = '<td><p class="u" data-pid="' + rowId(L.length * 2) + '"><span class="wimg" contenteditable="false">picture</span></p></td>';
      b.innerHTML = '<td><p class="u" data-pid="' + rowId(L.length * 2 + 1) + '">Photograph <span class="fld" contenteditable="false">' + (L.length + 1) + '</span>: xxxxxxxxxxxx.</p></td>';
      l.ctr.after(a, b); return pairs();
    }
    /* exactly this many pairs of rows */
    function rowsFor(n) {
      var L = pairs(), out = L.slice(n); while (L.length < n) L = more();
      if (out.length) { var ids = []; out.forEach(function (x) { ids.push(x.p, x.c); delete figs()[key(x.p)]; }); A.forget(ids); out.forEach(function (x) { x.tr.remove(); x.ctr.remove(); }); L = pairs(); }
      number(); return L;
    }
    /* the words after "Photograph 3" */
    function caption(c, html) {
      var f = $('.fld', c), t = document.createElement('p'); if (!f) return; t.innerHTML = ': ' + html; var had = document.createElement('p'); for (var x = f.nextSibling; x; x = x.nextSibling) had.appendChild(x.cloneNode(true));
      if (A.clean(had.textContent) === A.clean(t.textContent) && !!$('.v.o', had) === !!$('.v.o', t)) return;
      while (f.nextSibling) f.nextSibling.remove(); while (t.firstChild) c.appendChild(t.firstChild);
    }
    function blank(x) { return !specOf(x.p) && /^(Photograph\s+\d+\s*:\s*)?x{4,}\.?$/i.test(A.clean(A.text(x.c))); }
    /* a new report starts with one empty frame, not with the template's sixty */
    function tidy() { var L = pairs(), n = L.length, ed; if (n < 2 || OB.isOpen()) return; while (n > 1 && blank(L[n - 1])) n--; if (n === L.length) return; ed = L[0].p; rowsFor(n); changed(ed); A.save(); }
    function remove(p) {
      A.pushUndo(true);
      if (isDraw(p)) { // the next drawings move up, so that the template's own place stays filled
        var D = drawings(p), at = D.indexOf(p), f = figs(); for (; at < D.length - 1; at++) { var s = f[key(D[at + 1])], d = (f[key(D[at])] || {}).draw; f[key(D[at])] = Object.assign({}, s); if (d) f[key(D[at])].draw = 1; else delete f[key(D[at])].draw; }
        p = D[D.length - 1];
      }
      delete figs()[key(p)];
      if (ownPic(p)) { var c = capOf(p), e = p.closest('.ed'); if (c) c.remove(); p.remove(); if (e) { A.job().blocks = A.job().blocks || {}; A.job().blocks[e.dataset.k] = e.innerHTML; } }
      else if (!p.closest('table') && $('.wimg', p)) { p.textContent = 'XPutDrawingHereX'; changed(p); }
      render(); A.save();
    }
    function turn(p, by) {
      var s = specOf(p); if (!s) return; if (busy) { free().then(function () { turn(p, by); }); return; } busy = true;
      fetch(s.img, { credentials: 'same-origin' }).then(function (r) { return r.blob(); }).then(function (b) { return put(new File([b], s.name || 'photo' + (/png/.test(b.type) ? '.png' : '.jpg'), { type: b.type }), by || 90, !!p.closest('table')); }).then(function (r) { busy = false; A.pushUndo(true); r.name = s.name; if (s.draw) r.draw = 1; figs()[key(p)] = r; render(); A.save(); }, function (e) { busy = false; A.toast(e.message); });
    }
    function number() { pairs().forEach(function (x, i) { var f = $('.fld', x.c); if (f && f.textContent !== String(i + 1)) f.textContent = i + 1; }); }

    /* something is still being added: this comes after it */
    function free() { return new Promise(function (ok) { (function w() { if (!busy) ok(); else setTimeout(w, 120); })(); }); }
    // ---- what is shown ----
    var ctl = null, over = null, hideT = 0, msg = '';
    function say(t) { msg = t; var s = $('.phbar:not(.drbar) .ph-say', page); if (s) s.textContent = t; }
    function bar() {
      $$('.phbar:not(.drbar)', page).forEach(function (n) { n.remove(); });
      var t = table(); if (!t) return;
      var L = pairs(), have = L.filter(function (x) { return specOf(x.p); }).length, b = document.createElement('div'); b.className = 'phbar'; b.setAttribute('data-gen', '1');
      b.innerHTML = '<span class="ph-say">' + (have ? have + (have === 1 ? ' photograph' : ' photographs') : 'No photographs yet') + '</span><button type="button" class="ph-open">' + (have ? 'Photographs and observations' : 'Add photographs') + '</button>';
      $('button', b).addEventListener('click', function () { OB.open(); });
      t.closest('.ed').before(b);
    }
    function drawBar() {
      $$('.drbar', page).forEach(function (n) { n.remove(); });
      var seen = [], docs = $('.sec[data-id="s-app-c"]:not(.off) .ed[data-k="app-c"]', page);
      if (docs) {
        seen.push(docs); var nd = $$('p', docs).filter(isDraw).filter(specOf).length, bd = document.createElement('div'); bd.className = 'phbar drbar'; bd.setAttribute('data-gen', '1');
        bd.innerHTML = '<span class="ph-say">' + (nd ? nd + (nd === 1 ? ' page' : ' pages') : 'Only the title so far') + '</span><button type="button" class="dr-add">' + (nd ? 'Add more pages' : 'Add the reviewed documents') + '</button>';
        $('button', bd).addEventListener('click', function () { choose('draw').then(function (f) { if (f.length) sheets(f, docs); }); }); docs.before(bd);
      }
       $$('.sec .ed p', page).filter(isDraw).forEach(function (p) {
        var ed = p.closest('.ed'); if (seen.indexOf(ed) >= 0) return; seen.push(ed);
        var n = drawings(p).filter(specOf).length, b = document.createElement('div'); b.className = 'phbar drbar'; b.setAttribute('data-gen', '1');
        b.innerHTML = '<span class="ph-say">' + (n ? n + (n === 1 ? ' drawing' : ' drawings, each on its own page') : 'No drawing yet') + '</span><button type="button" class="dr-add">' + (n ? 'Add more drawings' : 'Add drawings') + '</button>';
        $('button', b).addEventListener('click', function () { choose('draw').then(function (f) { if (!f.length) return; var L = $$('p', ed).filter(isDraw), e = L.filter(function (x) { return !specOf(x); })[0]; draws(f, e || null, L[L.length - 1]); }); });
        ed.before(b);
      });
    }
    /* a caption of three lines pushes the next photograph to another page */
    function long() { pairs().forEach(function (x, i) { var n = OB.lines(A.clean(A.text(x.c)).replace(/^Photograph\s+\d+\s*:\s*/, ''), i + 1).n; x.ctr.classList.toggle('long', n > 2); }); }
    function render() {
      if (!A.job() || !page) return;
      hideCtl(true); apart(); tidy();
      $$('.sec .ed p', page).forEach(function (p) {
        var w = $('.wimg', p);
        p.classList.toggle('drawhere', drawingToken(p));
        if (!w) return;
        var s = specOf(p); w.classList.toggle('has', !!s); w.draggable = false;
        w.textContent = s ? '' : 'Click to choose a picture, or drop one here';
        w.removeAttribute('style'); w.removeAttribute('title');
        if (s && p.closest('table')) { Object.assign(w.style, OB.face(s.lo || s.img, s.w, s.h, s.crop, s.labels)); w.title = 'Click to change'; }
        else if (s) { p.classList.toggle('intext', ownPic(p) && !isDraw(p)); w.style.backgroundImage = 'url("' + (s.lo || s.img) + '")'; w.style.aspectRatio = s.w + ' / ' + s.h; w.title = s.name || ''; }
      });
      var t = table(); if (t) t.classList.add('phtb');
      number(); figNumbers(render.mine !== false); bar(); drawBar(); long(); if (OB) OB.follow();
    }
    function hideCtl(now) { clearTimeout(hideT); var f = function () { if (ctl) ctl.hidden = true; over = null; }; if (now) f(); else hideT = setTimeout(f, 250); }
    function showCtl(p) {
      clearTimeout(hideT); if (over === p) return; over = p;
      if (!ctl) {
        ctl = document.createElement('div'); ctl.id = 'phctl'; ctl.setAttribute('data-gen', '1');
        ctl.innerHTML = '<button type="button" data-a="rep">Replace…</button><button type="button" data-a="turn" title="Turn a quarter to the right">Turn</button><button type="button" data-a="up" title="Move it up">Move up</button><button type="button" data-a="down" title="Move it down">Move down</button><button type="button" data-a="rm">Remove</button>';
        ctl.addEventListener('mouseenter', function () { clearTimeout(hideT); }); ctl.addEventListener('mouseleave', function () { hideCtl(); });
        ctl.addEventListener('mousedown', function (e) { e.preventDefault(); });
        ctl.addEventListener('click', function (e) { var a = e.target.dataset.a, q = over; if (!q || !a) return; if (a === 'up' || a === 'down') { if (isDraw(q)) shift(q, a === 'up' ? -1 : 1); else step(q, a === 'up' ? -1 : 1); hideCtl(true); } else if (a === 'rep' && isDraw(q)) choose('draw').then(function (f) { if (!f.length) return; var one = f.slice(0, 1); one.inOrder = true; draws(one, q); }); else if (a === 'rep') choose(false).then(function (f) { if (f.length) place(f.slice(0, 1), q); }); else if (a === 'turn') turn(q); else remove(q); });
        page.appendChild(ctl);
      }
      var dl1 = isDraw(p) ? drawings(p).filter(specOf) : null, own1 = !dl1 && ownPic(p); $('[data-a=up]', ctl).hidden = dl1 ? dl1.indexOf(p) < 1 : !own1; $('[data-a=down]', ctl).hidden = dl1 ? dl1.indexOf(p) > dl1.length - 2 : !own1;
      var r = $('.wimg', p).getBoundingClientRect(), g = page.getBoundingClientRect();
      ctl.hidden = false; ctl.style.left = (r.left - g.left + r.width / 2 - ctl.offsetWidth / 2) + 'px'; ctl.style.top = (r.top - g.top + 8) + 'px';
    }
    function slotAt(t) { var w = t && t.closest && t.closest('.wimg'); return w ? w.closest('p') : t && t.closest ? t.closest('p.drawhere') : null; }
    ['cut', 'copy'].forEach(function (what) {
      page.addEventListener(what, function (e) {
        var q = global.getSelection(), ed = e.target.closest && e.target.closest('.sec .ed'); if (!ed || !q.rangeCount || q.isCollapsed) return; var r = q.getRangeAt(0), ps = $$('p,h3', ed).filter(function (p) { return !p.closest('table') && r.intersectsNode(p); });
        if (!ps.some(ownPic)) return; ps.slice().forEach(function (p) { var c = ownPic(p) && capOf(p); if (c && ps.indexOf(c) < 0) ps.splice(ps.indexOf(p) + 1, 0, c); });
        // the line above or below is often touched at its very end only
        ps = ps.filter(function (p) { if (ownPic(p) || p.classList.contains('cap')) return true; var x = document.createRange(); x.selectNodeContents(p); if (p.contains(r.startContainer)) x.setStart(r.startContainer, r.startOffset); if (p.contains(r.endContainer)) x.setEnd(r.endContainer, r.endOffset); return A.clean(x.toString()) === A.clean(p.textContent) && A.clean(p.textContent); });
        var out = document.createElement('div'); ps.forEach(function (p) { var n = p.cloneNode(true); n.removeAttribute('data-pid'); n.removeAttribute('data-wp'); n.removeAttribute('data-ob'); if (ownPic(p)) n.setAttribute('data-strata-fig', JSON.stringify(figs()[key(p)] || {})); $$('[data-gen]', n).forEach(function (g) { g.remove(); }); out.appendChild(n); });
        e.preventDefault(); e.stopPropagation(); e.clipboardData.setData('text/html', '<div data-strata-lines="1">' + out.innerHTML + '</div>'); e.clipboardData.setData('text/plain', ps.map(function (p) { return A.clean(A.text(p)); }).filter(Boolean).join('\n'));
        if (what === 'cut') { A.pushUndo(true); var at = ps[0].previousElementSibling; ps.forEach(function (p) { p.remove(); }); render(); var c1 = at && /^(P|H3)$/.test(at.tagName) ? at : $('p', ed), g1 = document.createRange(); if (c1) { g1.selectNodeContents(c1); g1.collapse(false); q.removeAllRanges(); q.addRange(g1); } changed(at || ed.firstElementChild || ed); A.save(); }
      });
    });
    page.addEventListener('paste', function (e) {
      var h = e.clipboardData && e.clipboardData.getData('text/html') || ''; if (!/data-strata-lines/.test(h)) return; var ed = e.target.closest && e.target.closest('.sec .ed'), q = global.getSelection(), n = q.anchorNode, p = n && (n.nodeType === 1 ? n : n.parentElement).closest('.sec .ed p,.sec .ed h3'); if (!p && n && n === ed) { p = n.childNodes[q.anchorOffset]; while (p && !/^(P|H3)$/.test(p.nodeName)) p = p.previousSibling; } if (!ed || !p || p.closest('table')) return;
      e.preventDefault(); e.stopImmediatePropagation(); var d = new DOMParser().parseFromString(h, 'text/html'), last = p; A.pushUndo(true); if (p.classList.contains('cap') || ownPic(p)) last = capOf(p) || p;
      $$('[data-strata-lines] > p,[data-strata-lines] > h3', d).forEach(function (x) { var y = document.createElement(x.tagName), f = x.getAttribute('data-strata-fig'); y.className = x.className; if (f) { y.dataset.pid = newId(); y.innerHTML = '<span class="wimg" contenteditable="false">picture</span>'; try { figs()[y.dataset.pid] = JSON.parse(f); } catch (z) {} } else { if (x.classList.contains('cap')) y.dataset.pid = newId(); y.innerHTML = x.innerHTML; } last.after(y); last = y; });
      if (!A.clean(p.textContent) && !$('.wimg', p) && p !== last) p.remove(); render(); changed(last); A.save();
    }, true);
    page.addEventListener('mouseover', function (e) { var p = slotAt(e.target); if (p && specOf(p) && !p.closest('table')) showCtl(p); else if (over && !(ctl && ctl.contains(e.target))) hideCtl(); });
    page.addEventListener('click', function (e) { var p = slotAt(e.target); if (!p || busy) return; if (p.closest('table')) { e.preventDefault(); var s = specOf(p); OB.open({ k: s && s.pl, add: !s && !pairs().some(function (x) { return specOf(x.p); }) }); return; } if (specOf(p)) return; e.preventDefault(); if (isDraw(p)) { choose('draw').then(function (f) { if (f.length) draws(f, p); }); return; } choose(false).then(function (f) { if (f.length) place(f, p); }); });
    page.addEventListener('input', function (e) { if (e.target.closest && e.target.closest('.ed') && table() && e.target.contains(table())) long(); });
    // files from the computer, or one photograph onto another
    function target(e) {
      var ty = Array.from((e.dataTransfer && e.dataTransfer.types) || []), mine = false; if (ty.indexOf('Files') < 0) return null;
      var p = slotAt(e.target), db = !p && e.target.closest && e.target.closest('.drbar'); if (db) { var dl = $$('p', db.nextElementSibling).filter(isDraw); return dl.length ? { p: dl[dl.length - 1], el: db, more: true } : null; }
      var f = !mine && e.target.closest && e.target.closest('figure.fig'), t = !mine && !p && e.target.closest && (e.target.closest('.phtb') || e.target.closest('.phbar'));
      var x = !p && !f && !t && e.target.closest && e.target.closest('.ed p,.ed h3'); if (x && (x.closest('.ed').dataset.k === 'cover' || x.closest('table.rev'))) x = null;
      if (x) return { text: x, el: x };
      return p || f || t ? { p: p, fig: f, all: t, mine: mine, el: p ? $('.wimg', p) || p : f ? $('.stage', f) : t } : null;
    }
    var lit = null; function light(n) { if (lit && lit !== n) lit.classList.remove('dropon'); lit = n; if (n) n.classList.add('dropon'); }
    page.addEventListener('dragover', function (e) { var t = target(e); light(t && t.el); if (t) { e.preventDefault(); e.dataTransfer.dropEffect = t.mine ? 'move' : 'copy'; } });
    page.addEventListener('dragleave', function (e) { if (!e.relatedTarget || !page.contains(e.relatedTarget)) light(null); });
    page.addEventListener('drop', function (e) {
      var t = target(e); light(null); if (!t) return; e.preventDefault(); e.stopPropagation();
      if (t.text) { if (pics(e.dataTransfer.files).length) addAfter(t.text, e.dataTransfer.files); else A.toast('Drop picture files here, or use Documents for other files'); return; }
      if (t.all || (t.p && t.p.closest('table'))) OB.open({ files: Array.from(e.dataTransfer.files) }); else if (t.p && isDraw(t.p)) { if (t.more && specOf(t.p)) draws(e.dataTransfer.files, null, t.p); else drop(t.p, e.dataTransfer.files); } else if (t.fig) figure(t.fig.dataset.fig, e.dataTransfer.files); else place(e.dataTransfer.files, t.p);
    });

    /* dropped on a filled drawing: one file takes its place, more go in behind the last */
    function drop(p, files) { files = Array.from(files); if (!specOf(p) || files.length === 1) return draws(files, p); var L = drawings(p); return draws(files, null, L[L.length - 1]); }

    // ---- the report's own figures ----
    function figure(id, files) {
      files = pics(files).slice(0, 1); if (!files.length) return Promise.resolve(); if (busy) { return free().then(function () { return figure(id, files); }); }
      busy = true; A.toast('Adding the picture…', true); var job = A.job().id;
      return putAll(files, function () {}).then(function (r) {
        busy = false; if (!r.length || !A.job() || A.job().id !== job) return; A.pushUndo(true);
        figs()[id] = { img: r[0].img, w: r[0].w, h: r[0].h, name: r[0].name, crop: [0, 0, 1, 1], labels: [] }; if (r[0].lo) figs()[id].lo = r[0].lo;
        A.redraw(); A.save(); A.toast('Picture added');
      }, function (e) { busy = false; A.toast(e.message); });
    }
    OB = global.StrataObs(A, { pairs: pairs, key: key, spec: specOf, figs: figs, rowsFor: rowsFor, caption: caption, changed: changed, render: render, allBad: allBad });
    return {
      render: function () { render.mine = false; try { render(); } finally { render.mine = true; } }, bar: bar, open: function (o) { OB.open(o); }, busy: function () { return OB.isOpen(); }, debug: OB.debug, again: function () { OB.again(); }, resume: function () { OB.resume(); }, reload: function () { $$('.wimg.has', page).forEach(function (w) { var b = w.style.backgroundImage; if (b) { w.style.backgroundImage = 'none'; void w.offsetWidth; w.style.backgroundImage = b; } }); },
      addAfter: addAfter, own: ownPic, numbers: figNumbers, uploading: function () { return busy; }, left: function () { return OB.left(); }, pending: function () { return busy || OB.pending(); },
      /* pasted while the mouse is over a frame: the picture goes in there */
      pasteAt: function (files, el) {
        var h = el || $$(':hover', page).pop(), p = slotAt(h), f = h && h.closest && h.closest('figure.fig'); if (!pics(files).length) return false;
        if (f) { figure(f.dataset.fig, files); return true; }
        if (p && p.closest('table')) { OB.open({ files: Array.from(files) }); return true; }
        if (p && isDraw(p)) { draws(Array.from(files), p); return true; }
        if (p) { place(Array.from(files).slice(0, 1), p); return true; }
        return false;
      },
      /* for the Word file: pictures in the text, with the line each stands behind */
      ownPics: function (idOf, headOf) {
        return $$('.sec .ed p', page).filter(ownPic).map(function (p) { var dr = isDraw(p);
          var c = capOf(p), b = p.previousElementSibling, a = ''; while (b && !a) { a = b.matches('table') ? idOf($$('p', b).pop() || b) : /^(P|H3)$/.test(b.tagName) ? idOf(b) : ''; b = b.previousElementSibling; }
          return [p.dataset.pid, c ? c.dataset.pid || '' : '', a || headOf(p), c ? A.clean(A.text(c)).replace(/^Figure\s+\d+\s*:\s*/, '') : '', dr ? 'drawing' : ''];
        });
      },
      /* pictures the report still waits for, in words */
      missing: function () {
        var o = [], on = function (n) { return !n.closest('.sec.off,.blk.off'); }, F = ((A.job().fill || {}).f) || {};
        [['project_no', 'The job number'], ['address', 'The address'], ['client', 'The client']].forEach(function (x) { if (!$('.v[data-f="' + x[0] + '"]', page)) return; var v = String((F[x[0]] || {}).v || '').trim(); if (!v || /^X[A-Za-z0-9]+X$/.test(v)) o.push(x[1] + ' is not filled in'); else if (/x{2,}|\?{2,}|_{2,}/i.test(v)) o.push(x[1] + ' is not complete: ' + v.slice(0, 80)); else if (x[0] === 'project_no' && /^\d{1,4}$/.test(v)) o.push(x[1] + ' looks too short: ' + v); });
        $$('figure.fig', page).filter(on).forEach(function (f) { var i = $('img.base', f); if (i && i.alt === 'Placeholder picture') o.push(A.clean(A.text($('.cap', f) || f)).slice(0, 120)); });
        var L = pairs().filter(function (x) { return on(x.p); }), no = [], gap = []; L.forEach(function (x, i) { if (!specOf(x.p)) (blank(x) ? gap : no).push(i + 1); });
        if (L.length && L.every(blank)) o.push('Photographs: none have been added');
        else if (gap.length) o.push((gap.length === 1 ? 'Photograph ' : 'Photographs ') + gap.join(', ') + (gap.length === 1 ? ' is an empty slot' : ' are empty slots') + ' between the others');
        if (no.length) { var run = []; no.forEach(function (n) { var l = run[run.length - 1]; if (l && l[1] === n - 1) l[1] = n; else run.push([n, n]); }); o.push((no.length === 1 ? 'Photograph ' : 'Photographs ') + run.map(function (r) { return r[0] === r[1] ? r[0] : r[0] + ' to ' + r[1]; }).join(', ') + (no.length === 1 ? ' has' : ' have') + ' a caption but no picture. The report shows a grey frame there'); }
        var gone1 = $$('.sec .ed p', page).filter(function (p) { return on(p) && !p.closest('.cut') && /\bFigures?\b[^.]*\bXX\b/.test(p.textContent); }).length; if (gone1) o.push((gone1 === 1 ? 'One sentence names' : gone1 + ' sentences name') + ' a figure that is gone (“Figure XX”)');
        var bare = []; L.forEach(function (x, i) { if (specOf(x.p) && /:\s*x{4,}\.?\s*$/i.test(A.clean(A.text(x.c)))) bare.push(i + 1); });
        if (bare.length) o.push((bare.length === 1 ? 'Photograph ' : 'Photographs ') + bare.slice(0, 12).join(', ') + (bare.length > 12 ? ' and more' : '') + (bare.length === 1 ? ' has' : ' have') + ' no caption yet');
        var tiny = []; L.forEach(function (x, i) { var f = specOf(x.p); if (f && (((A.job().state || {}).pho || {}).ph || []).some(function (p) { return !p.img && p.lo && p.lo === f.img; })) tiny.push(i + 1); });
        if (tiny.length) o.push((tiny.length === 1 ? 'Photograph ' : 'Photographs ') + tiny.slice(0, 12).join(', ') + (tiny.length > 12 ? ' and more' : '') + (tiny.length === 1 ? ' is' : ' are') + ' there as a small copy only, because the page was closed while the good one was being saved. Open “Photographs and observations” and add ' + (tiny.length === 1 ? 'it' : 'them') + ' again');
        var mute = $$('.ed[data-k="obs"] p', page).filter(function (p) { return on(p) && !p.closest('.cut') && /^x{4,}\.?\s*\[[\d\s,–-]+\]\.?$/i.test(A.clean(A.text(p))); }).length; if (mute) o.push((mute === 1 ? 'One observation has' : mute + ' observations have') + ' photographs but no caption yet');
        var pho = (A.job().state || {}).pho, ob = $('.ed[data-k="obs"]', page), lone = pho && pho.applied && pho.list && ob && on(ob) ? pho.list.filter(function (s) { return s.in && s.p && s.p.length && !$('[data-ob="' + s.id + '"]', ob); }) : [];
        if (lone.length && L.length) { var np = lone.reduce(function (n, s) { return n + s.p.length; }, 0); o.push((np === 1 ? 'One photograph belongs' : np + ' photographs belong') + ' to ' + (lone.length === 1 ? 'an observation that is' : 'observations that are') + ' no longer in the text. Open “Photographs and observations” and press Done to take ' + (np === 1 ? 'it' : 'them') + ' out'); }
        $$('.sec .ed p', page).filter(function (p) { return on(p) && drawingToken(p); }).forEach(function (p) { o.push('The drawing in ' + A.clean(A.text($('.hd .cc', p.closest('.sec')) || $('.hd', p.closest('.sec')))).toLowerCase().replace(/^a(ppendix )(\w)/, function (_, a, b) { return 'A' + a + b.toUpperCase(); })); });
        return o;
      },
      chooseFigure: function (id) { choose(false).then(function (f) { if (f.length) figure(id, f); }); },
      /* for the Word file: which rows there are, by paragraph id */
      rows: function (idOf) { return pairs().map(function (x) { return [idOf(x.p), idOf(x.c), A.clean(A.text(x.c)).replace(/^Photograph\s+\d+\s*:\s*/, '')]; }).filter(function (x) { return x[0] && x[1]; }); }
    };
  };
})(window);
