/* StrataWord — Exact Pass 1 / Pass 2 Word (.docx) compiler ported verbatim from Strata hub.html
   Preserves all untouched runs, fonts, styles, content controls, headers, footers, page breaks, and shapes. */
(function (global) {
  'use strict';
  var NS = {
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
    wp14: 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing',
    pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
    wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
    wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
    mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
    xml: 'http://www.w3.org/XML/1998/namespace'
  };
  var RPR_ORDER = ['rStyle','rFonts','b','bCs','i','iCs','caps','smallCaps','strike','dstrike','outline','shadow','emboss','imprint','noProof','snapToGrid','vanish','webHidden','color','spacing','w','kern','position','sz','szCs','highlight','u','effect','bdr','shd','fitText','vertAlign','rtl','cs','em','lang','eastAsianLayout','specVanish','oMath'];
  var STORES = {
    '{6668398D-A668-4E3E-A5EB-62B293D839F1}': 'docProps/app.xml',
    '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}': 'docProps/core.xml'
  };

  function isW(n, l) { return n && n.nodeType === 1 && n.namespaceURI === NS.w && n.localName === l; }
  function wa(n, l) { return n ? (n.getAttributeNS(NS.w, l) || n.getAttribute('w:' + l)) : null; }
  function mk(doc, l) { return doc.createElementNS(NS.w, 'w:' + l); }
  function kids(n, l, nsKey) {
    var uri = nsKey ? NS[nsKey] : NS.w, o = [];
    if (!n) return o;
    for (var c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1 && c.namespaceURI === uri && c.localName === l) o.push(c);
    }
    return o;
  }
  function kid(n, l, nsKey) { return kids(n, l, nsKey)[0] || null; }
  function all(n, l, nsKey) { return n ? Array.prototype.slice.call(n.getElementsByTagNameNS(nsKey ? NS[nsKey] : NS.w, l)) : []; }
  function ancestor(n, fn) { for (var x = n && n.parentNode; x && x.nodeType === 1; x = x.parentNode) if (fn(x)) return x; return null; }
  function nrm(s) { return String(s || '').replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\u200b/g, ''); }
  function squash(s) { return nrm(s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function cleanText(t) { return String(t || '').replace(/\u200b/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }
  function hiddenP(p) { return !!ancestor(p, function (x) { return (x.namespaceURI === NS.w && x.localName === 'txbxContent') || (x.namespaceURI === NS.mc && x.localName === 'Fallback'); }); }
  function hiddenFallback(n) { return !!ancestor(n, function (p) { return p.namespaceURI === NS.mc && p.localName === 'Fallback'; }); }
  function innermost(p) { return !all(p, 'p').length; }

  function crc32(u) {
    var t = crc32.t;
    if (!t) {
      t = crc32.t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
      }
    }
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u.length; i++) c = t[(c ^ u[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function streamAll(s) { return new Response(s).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function inflateRaw(u) { return streamAll(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))); }
  function deflateRaw(u) { return streamAll(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate-raw'))); }

  function unzip(u) {
    var dv = new DataView(u.buffer, u.byteOffset, u.byteLength), e = u.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return Promise.reject(new Error('That is not a Word (.docx) file'));
    var n = dv.getUint16(e + 10, true), off = dv.getUint32(e + 16, true), fs = [], dec = new TextDecoder();
    for (var i = 0; i < n; i++) {
      var m = dv.getUint16(off + 10, true), cs = dv.getUint32(off + 20, true),
          nl = dv.getUint16(off + 28, true), xl = dv.getUint16(off + 30, true),
          cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
      var name = dec.decode(u.subarray(off + 46, off + 46 + nl));
      var lnl = dv.getUint16(lo + 26, true), lxl = dv.getUint16(lo + 28, true);
      fs.push({ name: name, m: m, raw: u.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + cs) });
      off += 46 + nl + xl + cl;
    }
    return Promise.all(fs.map(function (f) {
      if (f.m === 0) return { name: f.name, data: f.raw };
      if (f.m === 8) return inflateRaw(f.raw).then(function (d) { return { name: f.name, data: d }; });
      return Promise.reject(new Error('Unsupported zip method ' + f.m));
    }));
  }

  function zip(files) {
    var enc = new TextEncoder();
    return Promise.all(files.map(function (f) {
      var comp = f.data.length > 64 && !/\.(png|jpe?g|gif|webp)$/i.test(f.name);
      return (comp ? deflateRaw(f.data) : Promise.resolve(f.data)).then(function (c) {
        return { name: enc.encode(f.name), data: f.data, comp: comp ? c : f.data, m: comp ? 8 : 0, crc: crc32(f.data) };
      });
    })).then(function (items) {
      var parts = [], cd = [], off = 0;
      items.forEach(function (it) {
        var lh = new ArrayBuffer(30), v = new DataView(lh);
        v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(8, it.m, true);
        v.setUint32(14, it.crc, true); v.setUint32(18, it.comp.length, true);
        v.setUint32(22, it.data.length, true); v.setUint16(26, it.name.length, true);
        parts.push(new Uint8Array(lh), it.name, it.comp);
        var ch = new ArrayBuffer(46), c = new DataView(ch);
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
        c.setUint16(10, it.m, true); c.setUint32(16, it.crc, true);
        c.setUint32(20, it.comp.length, true); c.setUint32(24, it.data.length, true);
        c.setUint16(28, it.name.length, true); c.setUint32(42, off, true);
        cd.push(new Uint8Array(ch), it.name);
        off += 30 + it.name.length + it.comp.length;
      });
      var cds = cd.reduce(function (s, a) { return s + a.length; }, 0);
      var eocd = new ArrayBuffer(22), ev = new DataView(eocd);
      ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, items.length, true);
      ev.setUint16(10, items.length, true); ev.setUint32(12, cds, true); ev.setUint32(16, off, true);
      return new Blob(parts.concat(cd, [new Uint8Array(eocd)]), {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
    });
  }

  function slots(p) {
    var o = [], fld = 0;
    function walk(n, sdt) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1) continue;
        if (c.namespaceURI === NS.mc && c.localName === 'Fallback') continue;
        if (isW(c, 'pPr') || isW(c, 'del') || isW(c, 'instrText') || isW(c, 'rPr')) continue;
        if (isW(c, 'sdt')) { var sc = kid(c, 'sdtContent'); if (sc) walk(sc, c); continue; }
        if (isW(c, 'r')) {
          for (var k = c.firstChild; k; k = k.nextSibling) {
            if (k.nodeType !== 1) continue;
            if (isW(k, 'fldChar')) { var ty = wa(k, 'fldCharType'); if (ty === 'begin') fld = 1; else if (ty === 'separate') fld = 2; else if (ty === 'end') fld = 0; continue; }
            if (fld === 1) continue;
            if (isW(k, 't')) {
              var tx = k.textContent || '';
              for (var i = 0; i < tx.length; i++) o.push({ ch: tx[i], t: k, i: i, r: c, sdt: sdt });
            } else if (isW(k, 'tab')) { o.push({ ch: '\t', el: k, r: c, sdt: sdt }); }
            else if (isW(k, 'br') || isW(k, 'cr')) { o.push({ ch: '\n', el: k, r: c, sdt: sdt }); }
          }
          continue;
        }
        walk(c, sdt);
      }
    }
    walk(p, null);
    return o;
  }
  function wText(p) { return slots(p).map(function (s) { return s.ch; }).join(''); }

  /* Word-level LCS diff (exact hub.html engine) */
  function toks(s) { var o = [], re = /\s+|[A-Za-z0-9\u00C0-\u024F'’]+|[^\sA-Za-z0-9\u00C0-\u024F]/g, m; while ((m = re.exec(s))) o.push({ s: m[0], i: m.index }); return o; }
  function hunks(a, b) {
    var A = toks(a), B = toks(b), n = A.length, m = B.length, i, j;
    [A, B].forEach(function (X) { X.forEach(function (t) { t.k = /^\s+$/.test(t.s) ? ' ' : t.s; }); });
    var pre = 0; while (pre < n && pre < m && A[pre].k === B[pre].k) pre++;
    var suf = 0; while (suf < n - pre && suf < m - pre && A[n - 1 - suf].k === B[m - 1 - suf].k) suf++;
    var a0 = pre, a1 = n - suf, b0 = pre, b1 = m - suf, N = a1 - a0, M = b1 - b0, L = [];
    for (i = 0; i <= N; i++) L.push(new Uint16Array(M + 1));
    for (i = N - 1; i >= 0; i--) for (j = M - 1; j >= 0; j--) L[i][j] = A[a0 + i].k === B[b0 + j].k ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var ops = []; i = 0; j = 0;
    while (i < N || j < M) {
      if (i < N && j < M && A[a0 + i].k === B[b0 + j].k) { ops.push(['=', a0 + i, b0 + j]); i++; j++; }
      else if (j < M && (i >= N || L[i][j + 1] >= L[i + 1][j])) { ops.push(['+', null, b0 + j]); j++; }
      else { ops.push(['-', a0 + i, null]); i++; }
    }
    var out = [], cur = null, ai = a0, pos = function (k) { return k < n ? A[k].i : a.length; };
    ops.forEach(function (o) {
      if (o[0] === '=') { if (cur) { out.push(cur); cur = null; } ai = o[1] + 1; return; }
      if (!cur) cur = { os: pos(ai), oe: pos(ai), ins: '' };
      if (o[0] === '-') { cur.oe = A[o[1]].i + A[o[1]].s.length; ai = o[1] + 1; } else cur.ins += B[o[2]].s;
    });
    if (cur) out.push(cur);
    return out;
  }

  function cleanRPr(rPr) {
    if (!rPr) return null;
    var c = rPr.cloneNode(true);
    kids(c, 'highlight').forEach(function (x) { x.remove(); });
    kids(c, 'rStyle').forEach(function (x) { if (/placeholder/i.test(wa(x, 'val') || '')) x.remove(); });
    kids(c, 'vanish').forEach(function (x) { x.remove(); });
    kids(c, 'rPrChange').forEach(function (x) { x.remove(); });
    return c;
  }
  function putR(pr, e) {
    var k = RPR_ORDER.indexOf(e.localName), ref = null;
    kids(pr, e.localName).forEach(function (x) { x.remove(); });
    for (var c = pr.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1 && RPR_ORDER.indexOf(c.localName) > k) { ref = c; break; }
    }
    pr.insertBefore(e, ref);
  }
  var HI = true; // yellow marks on changed words: on for a one-off export, off for the job's own Word file
  function hiRPr(doc, pr) { if (!HI) return pr; var h = mk(doc, 'highlight'); h.setAttributeNS(NS.w, 'w:val', 'yellow'); putR(pr, h); return pr; }
  function newRun(doc, rPr, text, fmt) {
    var r = mk(doc, 'r'), pr = cleanRPr(rPr) || mk(doc, 'rPr');
    if (fmt) {
      if (fmt.b) putR(pr, mk(doc, 'b'));
      if (fmt.i) putR(pr, mk(doc, 'i'));
      if (fmt.u) { var u = mk(doc, 'u'); u.setAttributeNS(NS.w, 'w:val', 'single'); putR(pr, u); }
    }
    hiRPr(doc, pr); r.appendChild(pr);
    text.split('\n').forEach(function (t, i) {
      if (i) r.appendChild(mk(doc, 'br'));
      if (t) { var e = mk(doc, 't'); e.setAttributeNS(NS.xml, 'xml:space', 'preserve'); e.textContent = t; r.appendChild(e); }
    });
    return r;
  }
  function splitBefore(s) {
    var r = s.r, doc = r.ownerDocument, before = r.cloneNode(false), pr = kid(r, 'rPr');
    if (pr) before.appendChild(pr.cloneNode(true));
    var moved = false;
    for (var c = r.firstChild; c;) {
      var nx = c.nextSibling;
      if (c.nodeType === 1 && c.localName === 'rPr' && c.namespaceURI === NS.w) { c = nx; continue; }
      if (s.t && c === s.t) {
        if (s.i > 0) {
          var t0 = mk(doc, 't'); t0.setAttributeNS(NS.xml, 'xml:space', 'preserve');
          t0.textContent = s.t.textContent.slice(0, s.i);
          s.t.textContent = s.t.textContent.slice(s.i);
          s.t.setAttributeNS(NS.xml, 'xml:space', 'preserve');
          before.appendChild(t0); moved = true;
        }
        break;
      }
      if (s.el && c === s.el) break;
      before.appendChild(c); moved = true; c = nx;
    }
    if (moved) r.parentNode.insertBefore(before, r);
    return r;
  }
  function runEmpty(r) {
    for (var c = r.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && !(c.localName === 'rPr' && c.namespaceURI === NS.w)) return false;
    return true;
  }
  function applyHunks(p, hs, touched) {
    if (!hs.length) return false;
    var doc = p.ownerDocument;
    hs = hs.slice().sort(function (x, y) { return x.os - y.os; });
    for (var h = hs.length - 1; h >= 0; h--) {
      var H = hs[h], sl = slots(p), ins = H.ins, anchor = null, place = null;
      if (ins) {
        if (H.oe > H.os) {
          var s = sl[H.os]; anchor = s.r;
          place = function (n) { var r = splitBefore(s); r.parentNode.insertBefore(n, r); };
          if (s.sdt) touched.add(s.sdt);
        } else {
          var L = sl[H.os - 1], R = sl[H.os];
          if (L && R && L.sdt === R.sdt) { anchor = R.r; place = function (n) { var r = splitBefore(R); r.parentNode.insertBefore(n, r); }; if (R.sdt) touched.add(R.sdt); }
          else if (L && !L.sdt) { anchor = L.r; place = function (n) { L.r.parentNode.insertBefore(n, L.r.nextSibling); }; }
          else if (R && !R.sdt) { anchor = R.r; place = function (n) { var r = splitBefore(R); r.parentNode.insertBefore(n, r); }; }
          else if (L) { anchor = L.r; place = function (n) { L.sdt.parentNode.insertBefore(n, L.sdt.nextSibling); }; }
          else if (R) { anchor = R.r; place = function (n) { var r = splitBefore(R); r.parentNode.insertBefore(n, r); }; }
          else { place = function (n) { p.appendChild(n); }; }
        }
        place(newRun(doc, anchor ? kid(anchor, 'rPr') : null, ins));
      }
      if (H.oe > H.os) {
        sl = slots(p);
        var off = ins ? ins.length : 0, gone = sl.slice(H.os + off, H.oe + off), byT = new Map();
        gone.forEach(function (s) {
          if (s.sdt) touched.add(s.sdt);
          if (s.t) { if (!byT.has(s.t)) byT.set(s.t, []); byT.get(s.t).push(s.i); }
          else if (s.el) s.el.remove();
        });
        byT.forEach(function (ix, t) {
          var str = t.textContent, set = new Set(ix), k = '';
          for (var q = 0; q < str.length; q++) if (!set.has(q)) k += str[q];
          if (k) { t.textContent = k; t.setAttributeNS(NS.xml, 'xml:space', 'preserve'); } else t.remove();
        });
        gone.forEach(function (s) { if (s.r.parentNode && runEmpty(s.r)) s.r.remove(); });
      }
    }
    touched.forEach(function (sd) {
      if (!sd.parentNode) return;
      var ct = kid(sd, 'sdtContent');
      if (ct && !all(ct, 't').length && !all(ct, 'br').length && !all(ct, 'tab').length) sd.remove();
    });
    var bs = ancestor(p, function (n) { return isW(n, 'sdt'); });
    if (bs) touched.add(bs);
    return true;
  }
  function setPText(p, newText, touched) { return applyHunks(p, hunks(nrm(wText(p)), nrm(newText)), touched); }

  function markFilled(sd) {
    var pr = kid(sd, 'sdtPr'); if (!pr) return;
    kids(pr, 'showingPlcHdr').forEach(function (x) { x.remove(); });
    var ct = kid(sd, 'sdtContent');
    all(ct, 'rStyle').forEach(function (x) { if (/placeholder/i.test(wa(x, 'val') || '')) x.remove(); });
    var dt = kid(pr, 'date'), txt = all(ct, 't').map(function (t) { return t.textContent; }).join('');
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(txt.trim());
    if (dt && m) dt.setAttributeNS(NS.w, 'w:fullDate', m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) + 'T00:00:00Z');
  }
  function bindKey(sd) { var pr = kid(sd, 'sdtPr'), db_ = pr && kid(pr, 'dataBinding'); return db_ ? (wa(db_, 'storeItemID') + '|' + wa(db_, 'xpath')) : null; }
  function sdtValue(sd) { return all(kid(sd, 'sdtContent'), 't').map(function (t) { return t.textContent; }).join(''); }
  function setSdtText(sd, v) {
    var ct = kid(sd, 'sdtContent'); if (!ct) return;
    var ts = all(ct, 't'); if (!ts.length) return;
    ts.forEach(function (t, i) { t.textContent = i ? '' : v; if (!i) t.setAttributeNS(NS.xml, 'xml:space', 'preserve'); });
    var r = ancestor(ts[0], function (n) { return isW(n, 'r'); });
    if (r) { var pr = kid(r, 'rPr'); if (!pr) { pr = mk(r.ownerDocument, 'rPr'); r.insertBefore(pr, r.firstChild); } hiRPr(r.ownerDocument, pr); }
    markFilled(sd);
  }
  function storeSet(ctx, key, v) {
    var parts = key.split('|'), id = parts[0], xp = parts[1], path = STORES[id];
    if (!path) Object.keys(ctx.xml).forEach(function (n) {
      if (/^customXml\/itemProps\d+\.xml$/.test(n)) {
        var di = ctx.xml[n].documentElement;
        if (di && (di.getAttribute('ds:itemID') || di.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/customXml', 'itemID')) === id) path = n.replace('itemProps', 'item');
      }
    });
    var d = path && ctx.xml[path]; if (!d) return;
    var n = d.documentElement, steps = xp.split('/').filter(Boolean);
    for (var i = 0; i < steps.length && n; i++) {
      var m = /^(?:[^:]+:)?([^\[]+)(?:\[(\d+)\])?$/.exec(steps[i]), ln = m[1], ix = +(m[2] || 1);
      if (i === 0) { if (n.localName !== ln) return; continue; }
      var hits = [];
      for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && c.localName === ln) hits.push(c);
      n = hits[ix - 1];
    }
    if (n) { n.textContent = v; ctx.dirty[path] = 1; }
  }

  function firmText(t, firm) {
    var fm = firm || {};
    return String(t || '').replace(/@(full|short|engineer|title|prefix)/g, function (m, k) { return fm[k] || m; });
  }
  function syncCheck(paras, wmap, firm) {
    if (!wmap || !wmap.paras) return 'This template has not been synced yet.';
    if (paras.length !== wmap.paras) return 'This Word file is not the template this slot was synced with (' + paras.length + ' paragraphs, expected ' + wmap.paras + ').';
    var bad = 0, n = 0;
    Object.keys(wmap.txt || {}).forEach(function (o) {
      var want = wmap.txt[o];
      if (!want || (/@(full|short|engineer|title)/.test(want) && !firm)) return;
      n++;
      var p = paras[+o];
      if (!p || squash(wText(p)).replace(/\s/g, '') !== squash(firmText(want, firm)).replace(/\s/g, '')) bad++;
    });
    if (n && bad) return 'This Word file is not the template this slot was synced with (' + bad + ' of ' + n + ' lines differ).';
    return '';
  }

  function checkTemplate(bytes, wmap, firm) {
    return unzip(bytes).then(function (files) {
      var d = null;
      files.forEach(function (x) { if (x.name === 'word/document.xml') d = new DOMParser().parseFromString(new TextDecoder().decode(x.data), 'application/xml'); });
      if (!d) return 'That is not a Word document.';
      var body = kid(d.documentElement, 'body');
      return syncCheck(all(body, 'p').filter(function (p) { return !hiddenP(p); }), wmap, firm);
    }, function () { return 'That file could not be read.'; });
  }

  function headLevel(p) {
    var pp = isW(p, 'p') ? kid(p, 'pPr') : null, st = (pp && wa(kid(pp, 'pStyle'), 'val')) || '';
    var m = /^Heading(\d)/i.exec(st);
    if (m) return +m[1];
    if (/^Appendix/i.test(st)) return 1;
    return 0;
  }

  function pageText(n) {
    var s = '';
    (function walk(x) {
      for (var c = x.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) s += c.nodeValue;
        else if (c.nodeType === 1) {
          if (skipEl(c)) continue;
          if (c.tagName === 'BR') { if (c.nextSibling || c.previousSibling) s += '\n'; continue; }
          walk(c);
        }
      }
    })(n);
    return nrm(s);
  }
  function skipEl(c) { return c.hasAttribute('data-gen') || c.classList.contains('wimg') || c.tagName === 'BUTTON' || c.classList.contains('cut') || c.classList.contains('stamp'); }
  var W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
  function pidOf(p) { return (p.getAttributeNS(W14, 'paraId') || '').toUpperCase(); }
  function newPid() { return ('00000000' + Math.floor(0x01000000 + Math.random() * 0x7E000000).toString(16)).slice(-8).toUpperCase(); }

  /* opts.master: build the job's own Word file instead of a download. Left-out sections stay in, nothing is highlighted. */
  function exportWord(bytes, filename, pageEl, wmap, fill, state, firm, opts) {
    var master = !!(opts && opts.master);
    if (!window.DecompressionStream || !window.CompressionStream) {
      return Promise.reject(new Error('Use a recent Chrome, Edge, or Firefox browser to export Word files.'));
    }
    var P1 = {};
    function $$(sel, el) { return Array.prototype.slice.call((el || pageEl).querySelectorAll(sel)); }
    function offIn(n) { return !!(n.closest && n.closest('.sec.off,.blk.off,.pane-no-export')); }
    function hubPText(n) {
      var s = '';
      (function walk(x) {
        for (var c = x.firstChild; c; c = c.nextSibling) {
          if (c.nodeType === 3) s += c.nodeValue;
          else if (c.nodeType === 1) {
            if (c.hasAttribute('data-gen') || c.classList.contains('wimg') || c.tagName === 'BUTTON' || c.classList.contains('cut') || c.classList.contains('stamp')) continue;
            if (c.dataset && c.dataset.f && P1[c.dataset.f] != null) { s += P1[c.dataset.f]; continue; }
            if (c.tagName === 'BR') { if (c.nextSibling || c.previousSibling) s += '\n'; continue; }
            walk(c);
          }
        }
      })(n);
      return nrm(s);
    }
    function hubRuns(n) {
      var o = [];
      (function walk(x, f) {
        for (var c = x.firstChild; c; c = c.nextSibling) {
          if (c.nodeType === 3) { if (c.nodeValue) o.push({ t: nrm(c.nodeValue), f: f }); }
          else if (c.nodeType === 1) {
            if (c.hasAttribute('data-gen') || c.classList.contains('wimg') || c.tagName === 'BUTTON' || c.classList.contains('cut') || c.classList.contains('stamp')) continue;
            if (c.dataset && c.dataset.f && P1[c.dataset.f] != null) { o.push({ t: nrm(P1[c.dataset.f]), f: f }); continue; }
            if (c.tagName === 'BR') { o.push({ t: '\n', f: f }); continue; }
            var g = { b: f.b || /^(B|STRONG)$/.test(c.tagName), i: f.i || /^(I|EM)$/.test(c.tagName), u: f.u || c.tagName === 'U' };
            walk(c, g);
          }
        }
      })(n, {});
      return o;
    }
    function hubVal(key, tok) {
      var vs = $$('.v[data-f="' + key + '"]'), best = null;
      for (var i = 0; i < vs.length; i++) {
        var t = cleanText(hubPText(vs[i]));
        if (!t || t === tok) continue;
        if (!vs[i].classList.contains('r')) return t;
        if (best == null) best = t;
      }
      return best;
    }
    function newTable(doc, hubT, tables, protoOf) {
      var pt = tables[protoOf.table != null ? protoOf.table : 1]; if (!pt) return null;
      var t = mk(doc, 'tbl'), tp = kid(pt, 'tblPr'); if (tp) t.appendChild(tp.cloneNode(true));
      var rows = $$('tr', hubT), n = Math.max.apply(null, rows.map(function (r) { return r.cells.length; }).concat([1]));
      var gw = kid(pt, 'tblGrid'), total = 0;
      if (gw) kids(gw, 'gridCol').forEach(function (g) { total += +wa(g, 'w') || 0; });
      total = total || 9000;
      var grid = mk(doc, 'tblGrid');
      for (var i = 0; i < n; i++) { var g = mk(doc, 'gridCol'); g.setAttributeNS(NS.w, 'w:w', String(Math.floor(total / n))); grid.appendChild(g); }
      t.appendChild(grid);
      var cp = all(pt, 'tc')[0], cpPr = cp && kid(cp, 'tcPr'), cpar = cp && kid(cp, 'p'), ppr = cpar && kid(cpar, 'pPr');
      var rr = cpar ? slots(cpar).filter(function (s) { return s.r; })[0] : null, rPr = rr ? kid(rr.r, 'rPr') : null;
      rows.forEach(function (row) {
        var tr = mk(doc, 'tr');
        Array.prototype.forEach.call(row.cells, function (cell) {
          var tc = mk(doc, 'tc'), pr = cpPr ? cpPr.cloneNode(true) : mk(doc, 'tcPr');
          kids(pr, 'tcW').forEach(function (x) { x.remove(); });
          var w = mk(doc, 'tcW'); w.setAttributeNS(NS.w, 'w:w', String(Math.floor(total / n))); w.setAttributeNS(NS.w, 'w:type', 'dxa');
          pr.insertBefore(w, pr.firstChild); tc.appendChild(pr);
          var p = mk(doc, 'p'); if (ppr) p.appendChild(ppr.cloneNode(true));
          hubRuns(cell).forEach(function (seg) { p.appendChild(newRun(doc, rPr, seg.t, seg.f)); });
          tc.appendChild(p); tr.appendChild(tc);
        });
        t.appendChild(tr);
      });
      return t;
    }

    return unzip(bytes).then(function (files) {
      var ctx = { xml: {}, dirty: {}, media: [], rels: [], rid: 1, exts: {} };
      var P = new DOMParser();
      var rep = { span: [], changed: 0, added: 0, deleted: 0, cellLines: 0, parts: [], kept: [], figs: [], warn: [] };
      files.forEach(function (f) {
        if (/\.(xml|rels)$/i.test(f.name)) ctx.xml[f.name] = P.parseFromString(new TextDecoder().decode(f.data), 'application/xml');
      });
      var doc = ctx.xml['word/document.xml']; if (!doc) throw new Error('Invalid Word document');
      var body = kid(doc.documentElement, 'body');
      var bodyEls = Array.prototype.filter.call(body.childNodes, function (n) { return n.nodeType === 1; });
      var paras = all(body, 'p').filter(function (p) { return !hiddenP(p); });
      var tables = all(body, 'tbl').filter(function (x) { return !hiddenP(x); });
      var why = syncCheck(paras, wmap, firm);
      if (why) throw new Error(why);

      var parts = Object.keys(ctx.xml).filter(function (n) { return /^word\/(document|header\d*|footer\d*)\.xml$/.test(n); });
      var touched = new Set(), had1 = {}; // a line keeps its name, also when the file is made again from the template

      HI = !master;
      var outer = {}, wpPid = {};
      if (master) {
        parts.forEach(function (pn) { all(ctx.xml[pn], 'p').forEach(function (p) { if (!pidOf(p)) { p.setAttributeNS(W14, 'w14:paraId', newPid()); ctx.dirty[pn] = 1; } }); });
        paras.forEach(function (p, i) { wpPid[i] = pidOf(p); });
      }
      function mark(p, at, text, key) {
        if (!master || hiddenFallback(p)) return;
        var id = pidOf(p); (outer[id] = outer[id] || []).push([at, text, 'st:f:' + key]);
      }

      // Pass 1: document-wide spanning placeholders
      (wmap.spanning || []).forEach(function (sp) {
        var val = hubVal(sp.key, sp.tok), n = 0;
        if (!val || val === sp.tok) {
          if (master && sp.mode !== 'rev') parts.forEach(function (pn) { all(ctx.xml[pn], 'p').forEach(function (p) { var i; if (innermost(p) && (i = nrm(wText(p)).indexOf(sp.tok)) >= 0) mark(p, i, sp.tok, sp.key); }); });
          rep.span.push({ sp: sp, n: 0, skip: true }); return;
        }
        P1[sp.key] = val;
        if (sp.mode === 'rev') {
          all(doc, 'p').forEach(function (p) {
            if (!innermost(p) || !ancestor(p, function (x) { return x.localName === 'txbxContent'; })) return;
            var t0 = nrm(wText(p)), m = /\s[-\u2013]\s*(A)\s*$/.exec(t0); if (!m) return;
            var hasNo = all(p, 'sdt').some(function (sd) { var k = bindKey(sd); return k && /Company\[1\]$/.test(k); }) || t0.indexOf('XInsertPRJX') >= 0;
            if (!hasNo) return;
            var at = t0.length - m[0].length + m[0].lastIndexOf('A'); mark(p, at, val, sp.key);
            if (applyHunks(p, [{ os: at, oe: at + 1, ins: val }], touched)) { ctx.dirty['word/document.xml'] = 1; if (!hiddenFallback(p)) n++; }
          });
          rep.span.push({ sp: sp, n: n });
          return;
        }
        parts.forEach(function (pn) {
          all(ctx.xml[pn], 'p').forEach(function (p) {
            if (!innermost(p)) return;
            var t0 = nrm(wText(p)); if (t0.indexOf(sp.tok) < 0) return;
            var hs = [], idx, from = 0;
            while ((idx = t0.indexOf(sp.tok, from)) >= 0) { mark(p, idx, val, sp.key); hs.push({ os: idx, oe: idx + sp.tok.length, ins: val }); from = idx + sp.tok.length; }
            if (applyHunks(p, hs, touched)) { ctx.dirty[pn] = 1; if (!hiddenFallback(p)) n += hs.length; }
          });
        });
        rep.span.push({ sp: sp, n: n });
      });

      // Pass 2: word-level diff per paragraph, preserving runs & content controls
      var seen = new Set(), seenT = new Set(), protoOf = wmap.proto || {}, last = null;
      function protoPara(cls) { var o = protoOf[cls] != null ? protoOf[cls] : protoOf.u; return o != null ? paras[o] : null; }
      function addPara(hubEl, afterEl) {
        var cls = hubEl.tagName === 'H3' ? 'h3' : (String(hubEl.className).split(' ').filter(function (c) { return /^(n|n2|n3|u|bl|li|c|cap)$/.test(c); })[0] || 'u');
        var pr = protoPara(cls), np = mk(doc, 'p');
        if (pr) {
          var pp = kid(pr, 'pPr');
          if (pp) {
            pp = pp.cloneNode(true);
            kids(pp, 'sectPr').forEach(function (x) { x.remove(); });
            kids(pp, 'rPr').forEach(function (x) { kids(x, 'ins').concat(kids(x, 'del'), kids(x, 'highlight')).forEach(function (y) { y.remove(); }); });
            np.appendChild(pp);
          }
        }
        var rr = pr ? slots(pr).filter(function (s) { return s.r && !s.sdt; })[0] : null, rPr = rr ? kid(rr.r, 'rPr') : null;
        hubRuns(hubEl).forEach(function (seg) { np.appendChild(newRun(doc, rPr, seg.t, seg.f)); });
        if (master) { var id = hubEl.getAttribute('data-pid'); if (!/^[1-7][0-9A-F]{7}$|^0[1-9A-F][0-9A-F]{6}$|^00F0[0-9A-F]{4}$/.test(id || '') || had1[id]) id = newPid(); had1[id] = 1; np.setAttributeNS(W14, 'w14:paraId', id); hubEl.setAttribute('data-pid', id); }
        if (afterEl && afterEl.parentNode) afterEl.parentNode.insertBefore(np, afterEl.nextSibling);
        else body.insertBefore(np, kid(body, 'sectPr'));
        rep.added++;
        return np;
      }
      function topOf(n) { while (n.parentNode && n.parentNode !== body) n = n.parentNode; return n; }

      var scopes = $$('.cover table.rev').concat($$('.sec'));
      scopes.forEach(function (sc) {
        if (sc.classList.contains('sec')) {
          var wr = (sc.dataset.wr || '').split('-'), hd = sc.dataset.wp != null ? paras[+sc.dataset.wp] : null;
          last = hd ? topOf(hd) : (bodyEls[+wr[0]] || null);
          if (offIn(sc)) return;
        } else { last = null; }
        var items = sc.tagName === 'TABLE' ? $$('p', sc) : $$('.ed p, .ed h3, .ed table', sc);
        items.forEach(function (n) {
          if (offIn(n) || n.hasAttribute('data-keep') || n.classList.contains('cut')) return;
          if (n.tagName !== 'TABLE' && n.closest('td,th')) {
            if (n.dataset.wp != null) {
              var o = +n.dataset.wp;
              if (!seen.has(o) && paras[o]) { seen.add(o); if (setPText(paras[o], hubPText(n), touched)) rep.changed++; }
            } else if (n.closest('table[data-wt]')) rep.cellLines++;
            return;
          }
          if (n.tagName === 'TABLE') {
            if (n.dataset.wt != null && tables[+n.dataset.wt]) { seenT.add(+n.dataset.wt); last = topOf(tables[+n.dataset.wt]); }
            else {
              var nt = newTable(doc, n, tables, protoOf);
              if (nt) {
                if (last && last.parentNode) last.parentNode.insertBefore(nt, last.nextSibling);
                else body.insertBefore(nt, kid(body, 'sectPr'));
                last = nt; rep.added++;
              }
            }
            return;
          }
          var o2 = n.dataset.wp != null ? +n.dataset.wp : null;
          if (o2 != null && !seen.has(o2) && paras[o2]) {
            seen.add(o2);
            if (setPText(paras[o2], hubPText(n), touched)) rep.changed++;
            last = topOf(paras[o2]);
            return;
          }
          if (!hubPText(n).trim()) return;
          last = addPara(n, last);
        });
      });

      // Deleted lines inside included sections
      (wmap.known || []).forEach(function (o) {
        if (seen.has(o)) return;
        var hubEl = pageEl.querySelector('[data-wp="' + o + '"]');
        if (hubEl && !hubEl.classList.contains('cut')) return;
        var p = paras[o]; if (!p || !p.parentNode) return;
        var owner = null;
        Object.keys(wmap.blocks || {}).forEach(function (id) { var r = wmap.blocks[id], ix = bodyEls.indexOf(topOf(p)); if (ix >= r[0] && ix <= r[1]) owner = id; });
        var blk = owner && pageEl.querySelector('.blk[data-id="' + owner + '"]');
        if (blk && offIn(blk)) return;
        var pp = kid(p, 'pPr');
        if (pp && kid(pp, 'sectPr')) { kids(p, 'r').forEach(function (r) { r.remove(); }); return; }
        var tc = ancestor(p, function (n) { return isW(n, 'tc'); });
        if (tc) {
          if (kids(tc, 'p').length < 2) { kids(p, 'r').forEach(function (r) { r.remove(); }); kids(p, 'sdt').forEach(function (r) { r.remove(); }); }
          else p.remove();
          rep.deleted++; return;
        }
        p.remove(); rep.deleted++;
      });

      // Linked content controls sync
      var bound = {};
      touched.forEach(function (sd) { if (!sd.parentNode) return; markFilled(sd); var k = bindKey(sd); if (k) bound[k] = sdtValue(sd); });
      Object.keys(bound).forEach(function (k) {
        storeSet(ctx, k, bound[k]);
        parts.forEach(function (n) {
          all(ctx.xml[n], 'sdt').forEach(function (sd) {
            if (bindKey(sd) === k && sdtValue(sd) !== bound[k]) { setSdtText(sd, bound[k]); ctx.dirty[n] = 1; }
          });
        });
      });

      if (master) {
        HI = true;
        var S0 = new XMLSerializer(), changed = {};
        ctx.dirty['word/document.xml'] = 1;
        Object.keys(ctx.dirty).forEach(function (n) { var x = S0.serializeToString(ctx.xml[n]); changed[n] = /^<\?xml/.test(x) ? x : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + x; });
        return { parts: changed, wp: wpPid, spans: outer };
      }

      // Left-out sections / sub-blocks (preserving closing page break!)
      var keep = (state && Array.isArray(state.keep)) ? state.keep : [];
      $$('.sec.off, .blk.off').forEach(function (n) {
        var id = n.dataset.id; if (!id) return;
        if (keep.indexOf(id) >= 0) { rep.kept.push(id); return; }
        if (n.classList.contains('blk') && n.closest('.sec.off')) return;
        var r = n.classList.contains('sec') ? (n.dataset.wr || '').split('-') : ((wmap.blocks && wmap.blocks[id]) || (n.dataset.wr || '').split('-'));
        if (r.length < 2) return;
        var endsSec = !n.classList.contains('sec') && bodyEls[+r[1] + 1] && headLevel(bodyEls[+r[1] + 1]) === 1;
        for (var i = +r[0]; i <= +r[1]; i++) {
          var e = bodyEls[i]; if (!e || !e.parentNode) continue;
          if (endsSec && isW(e, 'p') && !wText(e).trim() && all(e, 'br').some(function (b) { return wa(b, 'type') === 'page'; })) continue;
          var pp = isW(e, 'p') ? kid(e, 'pPr') : null;
          if (pp && kid(pp, 'sectPr')) { Array.prototype.slice.call(e.childNodes).forEach(function (c) { if (c !== pp) c.remove(); }); continue; }
          if (all(e, 'sectPr').length) continue;
          e.remove();
        }
        rep.parts.push(id);
      });

      ctx.dirty['word/document.xml'] = 1;
      var S = new XMLSerializer(), enc = new TextEncoder();
      var out = files.map(function (f) {
        if (ctx.dirty[f.name]) {
          var s = S.serializeToString(ctx.xml[f.name]);
          if (!/^<\?xml/.test(s)) s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + s;
          return { name: f.name, data: enc.encode(s) };
        }
        return f;
      }).concat(ctx.media);

      return zip(out).then(function (blob) {
        var outName = /\.docx$/i.test(filename) ? filename : (filename + '.docx');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = outName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return rep;
      });
    }).then(function (r) { HI = true; return r; }, function (e) { HI = true; throw e; });
  }

  global.StrataWord = {
    pageText: pageText,
    skipEl: skipEl,
    newPid: newPid,
    checkTemplate: checkTemplate,
    exportWord: exportWord,
    firmText: firmText,
    unzip: unzip
  };
})(window);
