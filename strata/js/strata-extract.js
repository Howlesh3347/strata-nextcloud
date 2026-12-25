/* Photographs out of documents, in the browser: PDF, Word, email and zip files. They come out in the order a reader meets
   them: page by page, top to bottom, left to right. Logos, icons and repeats are left out. */
(function (global) {
  'use strict';
  var PIC = /\.(png|jpe?g|webp|gif|bmp)$/i, HEIC = /\.hei[cf]$/i, base = '';

  function kind(name, type) {
    name = String(name || ''); type = String(type || '');
    if (/\.pdf$/i.test(name) || type === 'application/pdf') return 'pdf';
    if (/\.docx$/i.test(name) || /wordprocessingml/.test(type)) return 'docx';
    if (/\.eml$/i.test(name) || type === 'message/rfc822') return 'eml';
    if (/\.zip$/i.test(name) || /zip/.test(type)) return 'zip';
    if (PIC.test(name) || HEIC.test(name) || /^image\/(?!svg)/.test(type)) return 'pic';
    return '';
  }
  function mime(name) { var e = (/\.(\w+)$/.exec(name) || ['', ''])[1].toLowerCase(); return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', pdf: 'application/pdf' }[e] || ''; }

  // ---- PDF ----
  var pdfP = null;
  function pdfLib() {
    return pdfP = pdfP || new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = base + 'pdf.min.js';
      s.onload = function () { try { global.StrataPdf.GlobalWorkerOptions.workerPort = new Worker(base + 'pdf.worker.min.js'); ok(global.StrataPdf); } catch (e) { no(e); } };
      s.onerror = function () { pdfP = null; no(new Error('The PDF reader could not be loaded')); }; document.head.appendChild(s);
    });
  }
  function mul(a, b) { return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; }
  function pixels(img, K) {
    var c = document.createElement('canvas'); c.width = img.width; c.height = img.height; var x = c.getContext('2d', { willReadFrequently: true });
    if (img.bitmap) { x.drawImage(img.bitmap, 0, 0); return c; }
    var d = x.createImageData(img.width, img.height), o = d.data, s = img.data, n = img.width * img.height, i;
    if (img.kind === K.RGBA_32BPP) o.set(s.subarray(0, n * 4));
    else if (img.kind === K.RGB_24BPP) for (i = 0; i < n; i++) { o[i * 4] = s[i * 3]; o[i * 4 + 1] = s[i * 3 + 1]; o[i * 4 + 2] = s[i * 3 + 2]; o[i * 4 + 3] = 255; }
    else return null; // black and white drawings
    x.putImageData(d, 0, 0); return c;
  }
  /* the same picture used twice in one document is one photograph */
  function mark(c) {
    var x = c.getContext('2d', { willReadFrequently: true }), h = 0x811c9dc5, i, y;
    for (y = 1; y < 24; y++) { var d = x.getImageData(0, Math.floor(c.height * y / 24), c.width, 1).data; for (i = 0; i < d.length; i += 44) h = Math.imul(h ^ d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16), 0x01000193); }
    return c.width + 'x' + c.height + ':' + (h >>> 0);
  }
  function objOf(page, id) { return new Promise(function (ok) { var t = setTimeout(function () { ok(null); }, 20000); try { (id.indexOf('g_') === 0 ? page.commonObjs : page.objs).get(id, function (o) { clearTimeout(t); ok(o); }); } catch (e) { clearTimeout(t); ok(null); } }); }
  function fromPdf(blob, name, say) {
    return Promise.all([pdfLib(), blob.arrayBuffer()]).then(function (r) {
      var L = r[0], task = L.getDocument({ data: new Uint8Array(r[1]), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
      return task.promise.then(function (doc) {
        var out = [], seen = {}, n = 0;
        function next() {
          if (n >= doc.numPages) return Promise.resolve();
          var no = ++n; say(name + ', page ' + no + ' of ' + doc.numPages);
          return doc.getPage(no).then(function (page) {
            return Promise.all([page.getOperatorList(), page.getTextContent().catch(function () { return { items: [] }; })]).then(function (r2) {
              var ops = r2[0], tags = r2[1].items.filter(function (x) { return /^\s*(photo(graph)?|image)\s*#?\d+\s*$/i.test(x.str); }).map(function (x) { return { t: x.str.trim(), x: x.transform[4] + (x.width || 0) / 2, y: -x.transform[5] }; });
              function called(q) { var best = '', gap = 40; tags.forEach(function (t) { var dy = t.y < q.top ? q.top - t.y : t.y > q.bot ? t.y - q.bot : 0, dx = t.x < q.x - 10 ? 1e3 : t.x > q.x + q.w + 10 ? 1e3 : 0; if (dy + dx < gap) { gap = dy + dx; best = t.t; } }); return best; }
              var m = [1, 0, 0, 1, 0, 0], st = [], hits = [], O = L.OPS;
              ops.fnArray.forEach(function (fn, i) {
                var a = ops.argsArray[i];
                if (fn === O.save) st.push(m); else if (fn === O.restore) m = st.pop() || m; else if (fn === O.transform) m = mul(m, a);
                else if (fn === O.paintFormXObjectBegin) { st.push(m); if (a && a[0]) m = mul(m, a[0]); } else if (fn === O.paintFormXObjectEnd) m = st.pop() || m;
                else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject) {
                  var w = Math.hypot(m[0], m[1]), h = Math.hypot(m[2], m[3]), xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
                  hits.push({ id: a[0], w: w, h: h, x: Math.min.apply(0, xs), top: -Math.max.apply(0, ys), bot: -Math.min.apply(0, ys), turn: Math.abs(m[1]) > Math.abs(m[0]) ? (m[1] > 0 ? 270 : 90) : m[0] < 0 && m[3] < 0 ? 180 : 0 });
                }
              });
              hits = hits.filter(function (q) { return q.w > 45 && q.h > 45; });
              // rows from the top, each row from the left
              hits.sort(function (p, q) { return p.top - q.top; }); var rows = [];
              hits.forEach(function (q) { var l = rows[rows.length - 1]; if (l && (q.top + q.bot) / 2 < l.bot) { l.q.push(q); } else rows.push({ bot: q.bot, q: [q] }); });
              hits = []; rows.forEach(function (l) { l.q.sort(function (p, q) { return p.x - q.x; }); hits = hits.concat(l.q); });
              return hits.reduce(function (P, q) {
                return P.then(function () { return typeof q.id === 'string' ? objOf(page, q.id) : q.id; }).then(function (img) {
                  if (!img || img.width < 200 || img.height < 150) return null;
                  var ar = img.width / img.height; if (ar > 5 || ar < 0.2) return null;
                  var c = pixels(img, L.ImageKind); if (!c) return null;
                  var k = mark(c); if (seen[k]) return null; seen[k] = 1;
                  if (q.turn) { var z = document.createElement('canvas'), s = q.turn % 180; z.width = s ? c.height : c.width; z.height = s ? c.width : c.height; var x = z.getContext('2d'); x.translate(z.width / 2, z.height / 2); x.rotate(q.turn * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2); c = z; }
                  return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.93); }).then(function (b) { if (b) { var tag = called(q); out.push({ file: b, name: (tag ? tag + ', ' : '') + name.replace(/\.pdf$/i, '') + ', page ' + no }); } });
                });
              }, Promise.resolve());
            }).then(function () { page.cleanup(); return next(); });
          });
        }
        // several photographs on one page: say which one
        return next().then(function () { var by = {}; out.forEach(function (x) { (by[x.name] = by[x.name] || []).push(x); }); Object.keys(by).forEach(function (k) { if (by[k].length > 1) by[k].forEach(function (x, i) { x.name = k + ', picture ' + (i + 1); }); }); doc.destroy(); return out; });
      }, function (e) { throw new Error('“' + name + '” could not be read' + (e && e.name === 'PasswordException' ? ': it has a password' : '')); });
    });
  }

  // ---- Word ----
  function fromDocx(blob, name) {
    return blob.arrayBuffer().then(function (b) { return global.StrataWord.unzip(new Uint8Array(b)); }).then(function (fs) {
      var by = {}, dec = new TextDecoder(), X = new DOMParser(); fs.forEach(function (f) { by[f.name] = f.data; });
      if (!by['word/document.xml']) throw new Error('“' + name + '” is not a Word file');
      var rel = {}, r = by['word/_rels/document.xml.rels']; if (r) Array.from(X.parseFromString(dec.decode(r), 'text/xml').getElementsByTagName('Relationship')).forEach(function (e) { rel[e.getAttribute('Id')] = 'word/' + String(e.getAttribute('Target')).replace(/^\/?word\//, ''); });
      var out = [], seen = {}, d = X.parseFromString(dec.decode(by['word/document.xml']), 'text/xml');
      Array.from(d.getElementsByTagName('*')).forEach(function (e) {
        var id = e.localName === 'blip' ? e.getAttribute('r:embed') : e.localName === 'imagedata' ? e.getAttribute('r:id') : null, p = id && rel[id];
        if (!p || seen[p] || !by[p]) return; seen[p] = 1; if (!PIC.test(p)) { if (/\.(emf|wmf|hei[cf]|tiff?)$/i.test(p) && by[p].length > 20000) LOST.push(name + ', a picture as ' + p.split('.').pop().toUpperCase()); return; }
        out.push({ file: new Blob([by[p]], { type: mime(p) }), name: name.replace(/\.docx$/i, '') + ', picture ' + (out.length + 1) });
      });
      return out;
    }).then(large);
  }
  /* pictures as large as a photograph */
  function large(list) {
    return list.reduce(function (P, x) { return P.then(function (o) { return createImageBitmap(x.file).then(function (b) { var ar = b.width / b.height; if (b.width >= 240 && b.height >= 180 && ar < 5 && ar > 0.2) o.push(x); b.close(); return o; }, function () { LOST.push(x.name); return o; }); }); }, Promise.resolve([]));
  }
  var LOST = []; // pictures that were in there but cannot be read by a browser

  // ---- email ----
  function bin(s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; }
  function parts(raw) {
    var i = raw.search(/\r?\n\r?\n/), head = (i < 0 ? raw : raw.slice(0, i)).replace(/\r?\n[ \t]+/g, ' '), body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '');
    function h(n) { return (new RegExp('^' + n + ':\\s*(.*)$', 'im').exec(head) || ['', ''])[1]; }
    var type = h('Content-Type'), bd = /boundary="?([^";]+)"?/i.exec(type), out = [];
    if (/^multipart\//i.test(type) && bd) { body.split('--' + bd[1]).slice(1).forEach(function (p) { if (p.slice(0, 2) !== '--') out = out.concat(parts(p.replace(/^\r?\n/, ''))); }); return out; }
    if (/^message\/rfc822/i.test(type)) return parts(body);
    var nm = (/(?:file)?name\*?="?(?:utf-8'')?([^";]+)"?/i.exec(h('Content-Disposition')) || /name="?([^";]+)"?/i.exec(type) || ['', ''])[1]; try { nm = decodeURIComponent(nm); } catch (e) {}
    nm = nm.replace(/=\?[^?]+\?B\?([^?]+)\?=/gi, function (_, b) { try { return new TextDecoder().decode(bin(atob(b))); } catch (e) { return ''; } }).replace(/=\?[^?]+\?Q\?([^?]+)\?=/gi, function (_, q) { return q.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, function (_, x) { return String.fromCharCode(parseInt(x, 16)); }); });
    var t = type.split(';')[0].trim().toLowerCase(); if (!kind(nm, t)) return [];
    if (!/base64/i.test(h('Content-Transfer-Encoding'))) return [];
    try { return [{ name: nm || 'attachment', type: t, data: bin(atob(body.replace(/[^A-Za-z0-9+/=]/g, ''))) }]; } catch (e) { return []; }
  }
  /* the email as a person reads it. Only plain formatting is kept: nothing in it can run or load anything */
  function mail(raw) {
    function words(s) { return String(s || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, function (_, cs, k, t) { try { return new TextDecoder(cs).decode(bin(/b/i.test(k) ? atob(t) : t.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); }))); } catch (e) { return t; } }); }
    var out = { html: '', text: '', files: [] };
    (function part(raw, top) {
      var i = raw.search(/\r?\n\r?\n/), head = (i < 0 ? raw : raw.slice(0, i)).replace(/\r?\n[ \t]+/g, ' '), body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '');
      function h(n) { return (new RegExp('^' + n + ':\\s*(.*)$', 'im').exec(head) || ['', ''])[1].trim(); }
      if (top) { out.from = words(h('From')); out.to = words(h('To')); out.date = h('Date'); out.subject = words(h('Subject')); var d = new Date(out.date); if (!isNaN(d)) out.date = d.toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
      var type = h('Content-Type') || 'text/plain', bd = /boundary="?([^";]+)"?/i.exec(type);
      if (/^multipart\//i.test(type) && bd) { body.split('--' + bd[1]).slice(1).forEach(function (p) { if (p.slice(0, 2) !== '--') part(p.replace(/^\r?\n/, '')); }); return; }
      var nm = words((/(?:file)?name\*?="?(?:utf-8'')?([^";]+)"?/i.exec(h('Content-Disposition')) || /name="?([^";]+)"?/i.exec(type) || ['', ''])[1]); try { nm = decodeURIComponent(nm); } catch (e) {}
      if (nm || /attachment/i.test(h('Content-Disposition')) || !/^text\/(plain|html)/i.test(type)) { if (nm && !/^image\d*\.(png|gif|jpe?g)$/i.test(nm)) out.files.push(nm); return; }
      var enc = h('Content-Transfer-Encoding').toLowerCase(), cs = (/charset="?([^";\s]+)"?/i.exec(type) || ['', 'utf-8'])[1], t = body;
      if (enc === 'base64') try { t = atob(body.replace(/[^A-Za-z0-9+/=]/g, '')); } catch (e) {} else if (enc === 'quoted-printable') t = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, function (_, x) { return String.fromCharCode(parseInt(x, 16)); });
      try { t = new TextDecoder(cs).decode(bin(t)); } catch (e) { t = new TextDecoder().decode(bin(t)); }
      if (/^text\/html/i.test(type)) out.html = out.html || t; else out.text = out.text || t.trim();
    })(raw, true);
    if (out.html) {
      var d = new DOMParser().parseFromString(out.html, 'text/html'), OK = { P: 1, BR: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, UL: 1, OL: 1, LI: 1, TABLE: 1, TBODY: 1, THEAD: 1, TR: 1, TD: 1, TH: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, BLOCKQUOTE: 1, HR: 1 }, to = document.createElement('div');
      (function copy(from, into) { Array.from(from.childNodes).forEach(function (c) { if (c.nodeType === 3) { into.appendChild(document.createTextNode(c.nodeValue)); return; } if (c.nodeType !== 1 || /^(STYLE|SCRIPT|HEAD|TITLE|META|LINK|OBJECT|IFRAME|IMG|SVG)$/i.test(c.tagName)) return; var n = OK[c.tagName] ? document.createElement(c.tagName) : into; if (n !== into) into.appendChild(n); copy(c, n); }); })(d.body, to);
      out.html = to.textContent.trim() ? to.innerHTML : '';
    }
    return Promise.resolve(out);
  }
  function fromEml(blob, name, say) {
    return blob.arrayBuffer().then(function (b) { return parts(new TextDecoder('latin1').decode(b)); }).then(function (l) { return all(l.map(function (p) { return { name: p.name, blob: new Blob([p.data], { type: p.type }) }; }), say, true); });
  }
  function fromZip(blob, name, say) {
    return blob.arrayBuffer().then(function (b) { return global.StrataWord.unzip(new Uint8Array(b)); }).then(function (fs) {
      return all(fs.filter(function (f) { return kind(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name); }).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); }).map(function (f) { return { name: f.name.split('/').pop(), blob: new Blob([f.data], { type: mime(f.name) }) }; }), say);
    });
  }
  function all(list, say, mail) { return list.reduce(function (P, f) { return P.then(function (o) { return get(f.blob, f.name, say, mail).then(function (r) { return o.concat(r); }); }); }, Promise.resolve([])); }
  /* what one picture can be taken from: every page of a PDF as it looks, and the photographs in it. For anything else, its
     pictures. Each has a small copy to show and get() for the real one */
  function sheets(blob, name, say) {
    say = say || function () {}; var pics = function (l) { return l.map(function (x) { return { name: x.name, thumb: x.file, get: function () { return Promise.resolve(new File([x.file], x.name + (/png/.test(x.file.type) ? '.png' : '.jpg'), { type: x.file.type || 'image/jpeg' })); } }; }); };
    if (kind(name, blob.type) !== 'pdf') return get(blob, name, say).then(function (l) { return { items: pics(l), close: function () {} }; });
    return Promise.all([pdfLib(), blob.arrayBuffer()]).then(function (r) { return r[0].getDocument({ data: new Uint8Array(r[1]), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise; }).then(function (doc) {
      function draw(no, max, type) {
        return doc.getPage(no).then(function (page) {
          var v = page.getViewport({ scale: 1 }), k = max / Math.max(v.width, v.height), w = page.getViewport({ scale: k }), c = document.createElement('canvas'); c.width = Math.round(w.width); c.height = Math.round(w.height);
          var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
          return page.render({ canvasContext: x, viewport: w }).promise.then(function () { page.cleanup(); return new Promise(function (ok) { c.toBlob(ok, type, 0.85); }); });
        });
      }
      var out = [], n = 0, short = name.replace(/\.pdf$/i, ''), last = doc.numPages;
      function next() {
        if (n >= last) return Promise.resolve(); var no = ++n; say(name + ', page ' + no + ' of ' + last);
        return draw(no, 360, 'image/jpeg').then(function (b) { out.push({ name: short + ', page ' + no, page: true, thumb: b, get: function () { return draw(no, 2600, 'image/png').then(function (p) { return new File([p], short + ', page ' + no + '.png', { type: 'image/png' }); }); } }); }).then(next);
      }
      return next().then(function () { return fromPdf(blob, name, say); }).then(function (l) { return { items: last <= 3 ? out.concat(pics(l)) : pics(l).concat(out), close: function () { doc.destroy(); } }; });
    }, function (e) { throw new Error('“' + name + '” could not be read' + (e && e.name === 'PasswordException' ? ': it has a password' : '')); });
  }
  function get(blob, name, say, mail) {
    say = say || function () {}; var k = kind(name, blob.type); say(name);
    if (k === 'pdf') return fromPdf(blob, name, say);
    if (k === 'docx') return fromDocx(blob, name);
    if (k === 'eml') return fromEml(blob, name, say);
    if (k === 'zip') return fromZip(blob, name, say);
    if (k === 'pic') { var one = [{ file: blob, name: name }]; return mail ? large(one) : Promise.resolve(one); }
    return Promise.reject(new Error('Photographs cannot be taken out of “' + name + '”. Use a PDF, a Word file, an email or pictures.'));
  }
  /* the names of what could not be read since the last time this was asked */
  function lost() { var l = LOST; LOST = []; return l; }
  global.StrataExtract = { lost: lost, mail: mail, get: get, sheets: sheets, kind: kind, setBase: function (b) { base = b; } };
})(window);
