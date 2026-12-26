/* Strata link: runs inside the document editor and talks to the Strata page around it. It only acts for the page that
   opened the editor, and only on the document that is open. */
(function () {
  'use strict';
  var P = window.Asc.plugin, GUID = 'asc.{5A7A1A9E-57A7-4A11-9E57-5712A7A00001}';
  var HOST = null, host = window.parent.parent;
  try { HOST = new URL(new URLSearchParams(window.parent.location.search).get('parentOrigin') || '').origin; } catch (e) {}

  function post(m) { if (HOST) { m.strata = 1; host.postMessage(m, HOST); } }

  // ---- commands run in the document, one after another ----
  var queue = Promise.resolve();
  function run(fn, args, recalc) {
    var job = queue.then(function () {
      return new Promise(function (ok) {
        window.Asc.scope = window.Asc.scope || {};
        window.Asc.scope.a = args || {};
        var t = setTimeout(function () { ok({ error: 'timeout' }); }, (args && args.ms) || 20000);
        P.callCommand(fn, false, !!recalc, function (r) { clearTimeout(t); ok(r); });
      });
    });
    queue = job.catch(function () {});
    return job;
  }
  /* editor methods share the same line: the editor answers one request at a time */
  function method(name, args) {
    var job = queue.then(function () {
      return new Promise(function (ok) { var t = setTimeout(ok, 1500); P.executeMethod(name, args || [], function (r) { clearTimeout(t); ok(r); }); });
    });
    queue = job.catch(function () {});
    return job;
  }

  /* Everything readable in the document: [paragraph id, text] and [control id, label, text, paragraph id]. */
  var SNAP = function () {
    try {
    var o = { Numbering: false, NewLineSeparator: '\n', TabSymbol: '\t', ParaSeparator: '', TableCellSeparator: '', TableRowSeparator: '' };
    var ON = { Numbering: true, NewLineSeparator: '\n', TabSymbol: '\t', ParaSeparator: '' };
    var d = Api.GetDocument();
    var hex = function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8).toUpperCase(); };
    var ps = d.GetAllParagraphs(), out = [], ctl = [];
    // words inside text boxes (the cover's artwork, labels on the aerial picture) are not lines of the report
    var boxed = {};
    (d.GetAllShapes ? d.GetAllShapes() : []).forEach(function (s) { var c = s.GetContent ? s.GetContent() : s.GetDocContent && s.GetDocContent(); if (c && c.GetAllParagraphs) c.GetAllParagraphs().forEach(function (p) { boxed[hex(p.GetParaId())] = 1; }); });
    var used = {}, ix = {};
    for (var i = 0; i < ps.length; i++) {
      if (boxed[hex(ps[i].GetParaId())]) continue;
      var id = hex(ps[i].GetParaId()), tx = ps[i].GetText(o).replace(/[\r\n]+$/, '');
      if (id === '00000000' || used[id]) {
        // a line without an identity of its own: blank ones do not matter, others get one
        if (!tx.trim()) continue;
        do { id = hex(0x10000000 + Math.floor(Math.random() * 0x60000000)); } while (used[id]);
        ps[i].SetParaId(parseInt(id, 16));
      }
      used[id] = 1; ix[id] = out.length;
      // its look: the kind of line (from the number in front of it) and which characters are bold, italic or underlined
      var full = ps[i].GetText(ON).replace(/[\r\n]+$/, ''), pre = full.length > tx.length ? full.slice(0, full.length - tx.length).trim() : '', st = ps[i].GetStyle(), sn = st ? st.GetName() : '';
      var kind = /^heading [2-9]$/i.test(sn) ? 'h3' : !pre && /^caption$/i.test(sn) ? 'cap' : !pre ? 'u' : /^\d+\.\d+\.\d+\.?$/.test(pre) ? 'n3' : /^\d+\.\d+\.?$/.test(pre) ? 'n' : /^\(\d+\)$/.test(pre) ? 'n2' : /^[a-z]\)$/.test(pre) ? 'al' : /^[\u2022\u00b7\uf0b7\u25cf\u25aa\uf0a7\u2013\uf0d8\uf0fcso\u00a7\u00d8\u00fcq*-]$/.test(pre) ? 'bl' : 'mk:' + pre;
      var pos = 0, look = '', from = 0, cur = '', bits = [], pics = 0;
      var walk = function (box) {
        for (var w = 0; w < box.GetElementsCount(); w++) {
          var e = box.GetElement(w), ty = e && e.GetClassType ? e.GetClassType() : '';
          if (ty === 'run') {
            var t0 = e.GetText(o); if (!t0.length) continue;
            var tp = e.GetTextPr(); bits.push([t0, (tp.GetBold() ? 'b' : '') + (tp.GetItalic() ? 'i' : '') + (tp.GetUnderline() ? 'u' : '')]);
          } else if (e && e.GetElementsCount) walk(e); else bits.push([null, '']);
        }
      };
      walk(ps[i]);
      // a piece the editor does not hand over (a figure number in Word's short form): what stands between its neighbours
      bits.forEach(function (b, n) {
        var len = b[0] === null ? 0 : b[0].length;
        if (b[0] === null) { for (var q = n + 1; q < bits.length && bits[q][0] === null; q++); var z = q < bits.length ? tx.indexOf(bits[q][0], pos) : tx.length; len = z > pos ? z - pos : 0; }
        if (!len) return;
        if (b[1] !== cur) { if (cur) look += ' ' + from + '-' + pos + cur; cur = b[1]; from = pos; }
        pos += len;
      });
      if (cur) look += ' ' + from + '-' + pos + cur;
      if (!tx.trim() || kind === 'cap' || kind === 'u') try { pics = ps[i].GetAllDrawingObjects ? ps[i].GetAllDrawingObjects().length : 0; } catch (x) {}
      out.push(pics ? [id, tx, kind + look, pics] : [id, tx, kind + look]);
    }
    var cs = d.GetAllContentControls();
    for (var j = 0; j < cs.length; j++) {
      var tag = cs[j].GetTag() || '';
      if (tag.indexOf('st:') !== 0) continue;
      var t = '', pid = '';
      if (cs[j].GetClassType() === 'inlineLvlSdt') {
        for (var k = 0; k < cs[j].GetElementsCount(); k++) { var e = cs[j].GetElement(k); if (e && e.GetText) t += e.GetText(o); }
        var pp = cs[j].GetParentParagraph(); if (pp) pid = hex(pp.GetParaId());
        // an emptied value shows a grey hint, which is not part of the wording
        if (t && t === cs[j].GetPlaceholderText()) { if (ix[pid] !== undefined) out[ix[pid]][1] = out[ix[pid]][1].replace(t, ''); t = ''; }
      } else { t = cs[j].GetContent().GetText(o).replace(/[\r\n]+$/, ''); }
      ctl.push([cs[j].GetInternalId(), tag, t, pid]);
    }
    return { p: out, c: ctl };
    } catch (e) { return { error: String(e && e.stack || e) }; }
  };

  /* Changes asked for by Strata, applied together so one Undo takes them back. */
  var APPLY = function () {
    var ops = Asc.scope.a.ops, d = Api.GetDocument(), log = [];
    d.RemoveSelection();
    var o = { Numbering: false, NewLineSeparator: '\n', TabSymbol: '\t', ParaSeparator: '' };
    var hex = function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8).toUpperCase(); };
    var COL = { g: [24, 128, 56], o: [194, 100, 1], r: [217, 48, 37] };
    var at = {}, ps = d.GetAllParagraphs();
    for (var i = 0; i < ps.length; i++) at[hex(ps[i].GetParaId())] = ps[i];
    var fill = function (run, text) {
      var bits = String(text).split(/(\n|\t)/);
      for (var i = 0; i < bits.length; i++) { if (bits[i] === '\n') run.AddLineBreak(); else if (bits[i] === '\t') run.AddTabStop(); else if (bits[i]) run.AddText(bits[i]); }
    };
    var setRun = function (run, text) { run.ClearContent(); fill(run, text); };
    var paint = function (run, c) { if (COL[c]) run.SetColor(COL[c][0], COL[c][1], COL[c][2], false); if (c === 'g' || c === 'o') run.SetHighlight('none'); };
    var tagOf = function (e) { var t = e.GetTag && e.GetTag(); return t && t.indexOf('st:') === 0 ? t : ''; };
    // dropdowns and date boxes inside a line come back as a different kind of object: use the ordinary one with the same id
    var ctlById = null, plain = function (e) {
      if (!ctlById) { ctlById = {}; d.GetAllContentControls().forEach(function (c) { ctlById[c.GetInternalId()] = c; }); }
      return (e.GetInternalId && ctlById[e.GetInternalId()]) || e;
    };
    var leaves = function (box, tag, out) {
      var top = !out.length, had = false;
      for (var i = 0; i < box.GetElementsCount(); i++) {
        var e = box.GetElement(i);
        if (!e || !e.GetClassType) { out.push({ r: null, t: '', g: tag, box: box, i: i }); had = true; continue; }
        if (/Form$/.test(e.GetClassType())) e = plain(e);
        var ty = e.GetClassType();
        if (ty === 'run') out.push({ r: e, t: e.GetText(o), g: tag, box: box, i: i });
        else if (ty === 'inlineLvlSdt') leaves(e, tagOf(e) || tag, out);
        else if (e.GetElementsCount) leaves(e, tag, out);
        else { out.push({ r: null, t: '', g: tag, box: box, i: i }); had = true; }
      }
      // pieces the editor does not hand over get the words that stand between their neighbours
      if (top && had && box.GetClassType && box.GetClassType() === 'paragraph') {
        var full = box.GetText(o).replace(/[\r\n]+$/, ''), at0 = 0;
        out.forEach(function (x, n) {
          if (!x.r) { for (var q = n + 1; q < out.length && (!out[q].r || !out[q].t); q++); var z = q < out.length ? full.indexOf(out[q].t, at0) : full.length; x.t = z > at0 ? full.slice(at0, z) : ''; }
          at0 += x.t.length;
        });
      }
      return out;
    };
    /* change the wording of a list of runs, touching only what differs */
    var edit = function (rs, text) {
      var old = ''; rs.forEach(function (x) { old += x.t; });
      if (old === text) return true;
      if (!rs.length) return false;
      var a = 0, b = 0;
      while (a < old.length && a < text.length && old[a] === text[a]) a++;
      while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
      var s = a, e = old.length - b, ins = text.slice(a, text.length - b), pos = 0, put = false;
      for (var i = 0; i < rs.length; i++) {
        var x = rs[i], x0 = pos, x1 = pos + x.t.length; pos = x1;
        if (x1 < s || x0 > e || (x1 === x0) || !x.r) continue;
        var here = !put && (e > s ? x1 > s : x1 >= s);
        var cut = x.t.slice(0, Math.max(0, s - x0)) + (here ? ins : '') + x.t.slice(Math.max(0, Math.min(e, x1) - x0));
        if (here) put = true;
        if (cut !== x.t) {
          // an emptied dropdown would show its hint ("Choose one") again, so it goes with its words
          if (!cut && x.box.GetClassType && x.box.GetClassType() === 'inlineLvlSdt' && !tagOf(x.box) && x.box.GetElementsCount() === 1) x.box.Delete(false); else setRun(x.r, cut);
          x.t = cut;
        }
      }
      if (!put && ins) { for (var z = rs.length - 1; z > 0 && !rs[z].r; z--); if (rs[z].r) { fill(rs[z].r, ins); rs[z].t += ins; } }
      return true;
    };
    /* own: a new line, which looks as it does on the page and not like the line it was copied from */
    var build = function (p, segs, look, own) {
      segs.forEach(function (s) {
        if (!s[1]) return;
        var r = Api.CreateRun(); if (look) r.SetTextPr(look);
        fill(r, s[1]);
        var f = s[3] || ''; if (own && look) { if (look.GetBold()) r.SetBold(false); if (look.GetItalic()) r.SetItalic(false); if (look.GetUnderline()) r.SetUnderline(false); if (f.indexOf('h') < 0) r.SetHighlight('none'); if (f.indexOf('r') < 0 && !s[0]) r.SetColor(0, 0, 0, true); }
        if (f.indexOf('b') >= 0) r.SetBold(true); if (f.indexOf('i') >= 0) r.SetItalic(true); if (f.indexOf('u') >= 0) r.SetUnderline(true); if (f.indexOf('r') >= 0 && !s[0]) r.SetColor(255, 0, 0, false); if (f.indexOf('h') >= 0) r.SetHighlight('yellow');
        if (s[0]) {
          paint(r, s[2]);
          var c = Api.CreateInlineLvlSdt(); c.SetTag(s[0]); c.SetAlias('strata'); c.AddElement(r, 0); p.AddElement(c);
        } else p.AddElement(r);
      });
    };
    /* A value is written in one piece. The editor copies linked details (address, client, job number) to their other places by
       itself; changed letter by letter, a half-changed one could end up there. */
    var whole = function (rs, text) {
      var old = ''; rs.forEach(function (x) { old += x.t; }); if (old === text) return;
      var w = rs.filter(function (x) { return x.r; }); if (!w.length) { edit(rs, text); return; }
      w.slice(1).forEach(function (x) { if (x.t) { x.r.ClearContent(); x.t = ''; } }); setRun(w[0].r, text); w[0].t = text;
    };
    var lookOf = function (p) {
      var l = leaves(p, '', []), x = null;
      for (var i = 0; i < l.length && !x; i++) if (!l[i].g && l[i].t && l[i].r) x = l[i].r;
      return x ? x.GetTextPr() : (p.GetParagraphMarkTextPr ? p.GetParagraphMarkTextPr() : null);
    };
    var setPara = function (p, segs, field) {
      var l = leaves(p, '', []), groups = [], cur = null;
      l.forEach(function (x) { if (!cur || cur.g !== x.g || (x.g && cur.box !== x.box)) { cur = { g: x.g, box: x.box, rs: [] }; groups.push(cur); } cur.rs.push(x); });
      groups = groups.filter(function (g) { return g.g || g.rs.some(function (x) { return x.t; }); });
      var want = segs.filter(function (s) { return s[0] || s[1]; });
      if (groups.length && groups.length === want.length && groups.every(function (g, i) { return g.g === want[i][0]; })) {
        groups.forEach(function (g, i) { (g.g.indexOf('st:f:') === 0 ? whole : edit)(g.rs, want[i][1]); if (g.g) g.rs.forEach(function (x) { if (x.r) paint(x.r, want[i][2]); }); });
        return;
      }
      // a line with a number that Word counts itself is only reworded: written anew, the number would stand there twice
      if ((field || l.some(function (x) { return !x.r && x.t; })) && l.length) { edit(l, want.map(function (s) { return s[1]; }).join('')); return; }
      var marks = {}; groups.forEach(function (g) { if (g.g) marks[g.g] = 1; });
      if (l.length && !want.some(function (s) { return s[0]; }) && !Object.keys(marks).length) { edit(l, want.map(function (s) { return s[1]; }).join('')); return; }
      var look = lookOf(p); p.RemoveAllElements(); build(p, want, look);
    };
    /* a list that starts again from the first number, looking like the one it was copied from */
    var again = function (p, kind) {
      try {
        var l = p.GetIndLeft(), f = p.GetIndFirstLine(), lv = d.CreateNumbering('numbered').GetLevel(0);
        lv.SetCustomType(kind === 'al' ? 'lowerLetter' : 'decimal', kind === 'al' ? '%1)' : '(%1)', 'left'); p.SetNumbering(lv); if (l !== undefined) p.SetIndLeft(l); if (f !== undefined) p.SetIndFirstLine(f);
      } catch (e) { log.push('list ' + e.message); }
    };
    /* turn a line into this kind: numbered, dot point, a) b) c), quote, caption or plain. like: a line that is one already */
    var makeKind = function (p, kind, like, body) {
      var plain1 = function () { p.SetStyle(d.GetDefaultStyle('paragraph')); p.SetNumbering(null); p.SetIndLeft(0); p.SetIndFirstLine(0); if (body) { p.SetJc('both'); p.SetSpacingBefore(body.GetSpacingBefore() || 0); p.SetSpacingAfter(body.GetSpacingAfter() || 0); } };
      if (like) {
        p.SetStyle(like.GetStyle() || d.GetDefaultStyle('paragraph')); p.SetNumbering(like.GetNumbering() || null);
        p.SetIndLeft(like.GetIndLeft() || 0); p.SetIndFirstLine(like.GetIndFirstLine() || 0);
      } else if (kind === 'bl') { p.SetNumbering(d.CreateNumbering('bullet').GetLevel(0)); p.SetIndLeft(1571); p.SetIndFirstLine(-360); }
      else if (kind === 'al') { var lv = d.CreateNumbering('numbered').GetLevel(0); lv.SetCustomType('lowerLetter', '%1)', 'left'); p.SetNumbering(lv); p.SetIndLeft(1571); p.SetIndFirstLine(-360); }
      else if (kind === 'cap') { plain1(); var cs = d.GetStyle('Caption') || d.GetStyle('caption'); if (cs) p.SetStyle(cs); p.SetJc('center'); }
      else if (kind === 'sb') { plain1(); p.SetIndLeft(851); p.SetIndFirstLine(0); p.SetJc('left'); p.SetKeepNext(true); }
      else if (kind === 'q') { plain1(); p.SetIndLeft(851); p.SetIndFirstLine(0); p.SetJc('both'); }
      else plain1();
    };
    var clone = function (like, id) { var n = like.Copy(); n.RemoveAllElements(); n.SetParaId(parseInt(id, 16)); at[id] = n; return n; };
    /* lines taken out of a table: whole rows and whole tables go, not just their words */
    var going = {}; ops.forEach(function (x) { if (x.op === 'del') going[x.pid] = x.was; });
    var all = function (qs) { return qs.length > 0 && qs.every(function (q) { var i = hex(q.GetParaId()); return going[i] !== undefined || !q.GetText(o).trim(); }); };
    ops.forEach(function (x) {
      try {
        var p = at[x.pid];
        if (p && x.was !== undefined && p.GetText(o).replace(/[\r\n]+$/, '') !== x.was) { log.push('moved ' + x.pid); return; }
        if (x.op === 'set' && p) setPara(p, x.segs, x.field);
        else if (x.op === 'free' && p) x.tags.forEach(function (t) { d.GetContentControlsByTag(t).forEach(function (c) { var q = c.GetParentParagraph && c.GetParentParagraph(); if (q && hex(q.GetParaId()) === x.pid) c.Delete(true); }); });
        else if (x.op === 'title' && p) { var tl = leaves(p, '', []), tt = tl.map(function (q) { return q.t; }).join(''); if (tt.indexOf(x.from) >= 0) edit(tl, tt.replace(x.from, function () { return x.to; })); }
        else if (x.op === 'look' && p) {
          if (x.kind) makeKind(p, x.kind, x.like && at[x.like], x.body && at[x.body]); if (x.restart) again(p, x.restart);
          var size = 0; leaves(p, '', []).forEach(function (q) { var z = q.r && q.r.GetTextPr().GetFontSize(); if (!size && z) size = z; });
          if (!size) { var sty = p.GetStyle(); while (sty && !size) { size = sty.GetTextPr().GetFontSize() || 0; sty = sty.GetBasedOn && sty.GetBasedOn(); } }
          size = size || x.size || 22;
          (x.marks || []).forEach(function (m) {
            var at0 = 0;
            leaves(p, '', []).forEach(function (q) {
              var a0 = Math.max(0, m[0] - at0), b0 = Math.min(q.t.length, m[1] - at0); at0 += q.t.length;
              if (a0 >= b0 || !q.r) return;
              var g = a0 === 0 && b0 === q.t.length ? q.r : q.r.GetRange(a0, b0), s = m[2]; if (!g) return;
              if (s.b !== undefined) g.SetBold(!!s.b); if (s.i !== undefined) g.SetItalic(!!s.i); if (s.u !== undefined) g.SetUnderline(!!s.u); if (s.r !== undefined && (s.r || !q.g)) g.SetColor(s.r ? 255 : 0, 0, 0, !s.r);
              if (s.h !== undefined) g.SetHighlight(s.h ? 'yellow' : 'none'); if (s.s !== undefined) g.SetFontSize(Math.max(8, size + 2 * s.s));
            });
          });
        }
        else if (x.op === 'val') {
          if (!String(x.text == null ? '' : x.text).trim()) return;
          var here = d.GetCurrentParagraph(), hid = here ? hex(here.GetParaId()) : '';
          d.GetContentControlsByTag('st:f:' + x.key).forEach(function (c) {
            if (c.GetClassType() !== 'inlineLvlSdt') return;
            var l = leaves(c, 'x', []);
            if (!l.length) { var r = Api.CreateRun(); c.AddElement(r, 0); l = [{ r: r, t: '' }]; }
            var now = ''; l.forEach(function (q) { now += q.t; });
            // someone may be typing in this one right now: leave its words alone
            var par = c.GetParentParagraph(), mine = par && hid && hex(par.GetParaId()) === hid;
            if (x.from === undefined || !mine || now.replace(/\s+/g, ' ').trim() === x.from) whole(l, x.text);
            l.forEach(function (q) { if (q.r) paint(q.r, x.col); });
          });
        } else if (x.op === 'ins') {
          if (at[x.pid]) return;
          var ref = at[x.after] || at[x.before], like = at[x.like] || ref; if (!ref) { log.push('no place for ' + x.pid); return; }
          var look = lookOf(like), n = clone(like, x.pid); build(n, x.segs, look, x.own);
          ref.InsertParagraph(n, at[x.after] ? 'after' : 'before', false);
          // the inserted copy can be a new object: find it again and keep its identity
          var nb = at[x.after] ? ref.GetNext() : ref.GetPrevious();
          if (nb && nb.GetClassType && nb.GetClassType() === 'paragraph') { nb.SetParaId(parseInt(x.pid, 16)); at[x.pid] = nb; if (x.kind) makeKind(nb, x.kind, null, at[x.body]); if (x.restart) again(nb, x.restart); }
        } else if (x.op === 'del' && p) {
          var tcell = p.GetParentTableCell(), tab = tcell && p.GetParentTable();
          if (tab) {
            var tps = []; for (var ri = 0; ri < tab.GetRowsCount(); ri++) for (var ci = 0; ci < tab.GetRow(ri).GetCellsCount(); ci++) tps = tps.concat(tab.GetRow(ri).GetCell(ci).GetContent().GetAllParagraphs());
            var rps = [], trow = tcell.GetParentRow(); for (var cj = 0; cj < trow.GetCellsCount(); cj++) rps = rps.concat(trow.GetCell(cj).GetContent().GetAllParagraphs());
            if (all(tps)) { tps.forEach(function (q) { delete at[hex(q.GetParaId())]; }); tab.Delete(); }
            else if (all(rps)) { rps.forEach(function (q) { delete at[hex(q.GetParaId())]; }); tab.RemoveRow(tcell); }
            else p.RemoveAllElements();
          } else { p.Delete(); delete at[x.pid]; }
        }
        else if (x.op === 'row') {
          var q = at[x.near], cell = q && q.GetParentTableCell(); if (!cell) { log.push('no row'); return; }
          var tb = q.GetParentTable(), row = tb.AddRow(cell, !!x.before);
          var nr = x.before ? cell.GetParentRow().GetPrevious() : cell.GetParentRow().GetNext(), src = cell.GetParentRow();
          x.cells.forEach(function (c, i) {
            var to = nr.GetCell(i), from = src.GetCell(i); if (!to) return;
            var a = to.GetContent().GetElement(0), b = from.GetContent().GetElement(0);
            var lk = lookOf(b); a.RemoveAllElements(); a.SetParaId(parseInt(c[0], 16)); at[c[0]] = a; build(a, c[1], lk);
          });
        } else if (x.op === 'delrow' && p) { var ce = p.GetParentTableCell(); if (ce) p.GetParentTable().RemoveRow(ce); }
        else if (x.op === 'table') {
          var rf = at[x.after]; if (!rf) return;
          var cols = 1; x.rows.forEach(function (r) { cols = Math.max(cols, r.length); });
          var t = Api.CreateTable(cols, x.rows.length); t.SetWidth('percent', 100);
          ['Top', 'Bottom', 'Left', 'Right', 'InsideH', 'InsideV'].forEach(function (s) { t['SetTableBorder' + s]('single', 4, 0, 128, 128, 128); });
          x.rows.forEach(function (r, i) { r.forEach(function (c, j) { var a = t.GetRow(i).GetCell(j).GetContent().GetElement(0); a.SetParaId(parseInt(c[0], 16)); build(a, c[1], null); }); });
          var box = rf.GetParent ? rf.GetParent() : d, ix = rf.GetPosInParent(); (box && box.AddElement ? box : d).AddElement(ix + 1, t);
        } else if (x.op === 'cut') {
          // take a whole section out: every top-level element that holds one of these paragraphs
          var gone = {}; x.pids.forEach(function (i) { gone[i] = 1; });
          for (var i = d.GetElementsCount() - 1; i >= 0; i--) {
            var e = d.GetElement(i), ty = e.GetClassType(), id = '';
            if (ty === 'paragraph') id = hex(e.GetParaId());
            else if (ty === 'table' || ty === 'blockLvlSdt') { var c0 = e.GetAllParagraphs ? e.GetAllParagraphs() : []; id = c0.length ? hex(c0[0].GetParaId()) : ''; }
            if (!gone[id]) continue;
            if (ty === 'paragraph' && e.GetSection && x.keep && x.keep.indexOf(id) >= 0) { e.RemoveAllElements(); continue; }
            d.RemoveElement(i);
          }
        } else if (x.op === 'pic' && p) {
          var ds = p.GetAllDrawingObjects ? p.GetAllDrawingObjects() : [], w = x.w, h = x.h, im;
          im = ds.filter(function (g) { return g.GetClassType() === 'image'; })[0] || null;
          if (im) { var W = im.GetWidth(); h = Math.round(W * x.h / x.w); w = W; }
          var pic = Api.CreateImage(x.src, w, h);
          if (im && im.ReplacePlaceholder === undefined && im.Delete) im.Delete();
          p.AddDrawing(pic);
        }
      } catch (e) { log.push(x.op + ' ' + (x.pid || x.key || '') + ': ' + e.message); }
    });
    return log;
  };

  /* For paragraphs Strata has not seen: what is before them, which earlier paragraph looks the same, and their table row. */
  var WHERE = function () {
    var hex = function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8).toUpperCase(); };
    var d = Api.GetDocument(), ask = Asc.scope.a.ids, out = {};
    // text boxes sit outside the run of the report
    var ps = d.GetAllParagraphs().filter(function (p) { var b = p.GetParent && p.GetParent(); return !(b && b.GetClassType && b.GetClassType() === 'documentContent' && !p.GetParentTableCell()); });
    var sig = function (p) { var s = p.GetStyle(), n = p.GetNumbering && p.GetNumbering(); return (s ? s.GetName() : '') + '|' + (n ? n.GetLevelIndex() : '') + '|' + (p.GetIndLeft() || ''); };
    for (var i = 0; i < ps.length; i++) {
      var id = hex(ps[i].GetParaId());
      if (ask.indexOf(id) >= 0) {
        var me = sig(ps[i]), like = '';
        for (var j = i - 1; j >= 0 && j > i - 60 && !like; j--) if (sig(ps[j]) === me && ask.indexOf(hex(ps[j].GetParaId())) < 0) like = hex(ps[j].GetParaId());
        var c = ps[i].GetParentTableCell(), row = null;
        if (c) { var r = c.GetParentRow(); row = []; for (var k = 0; k < r.GetCellsCount(); k++) { var q = r.GetCell(k).GetContent().GetAllParagraphs(); row.push(q.length ? hex(q[0].GetParaId()) : ''); } }
        out[id] = { prev: i ? hex(ps[i - 1].GetParaId()) : '', like: like, row: row, prevRow: c && ps[i] && row && c.GetParentRow().GetPrevious() ? hex(c.GetParentRow().GetPrevious().GetCell(0).GetContent().GetElement(0).GetParaId()) : '' };
      }
    }
    return out;
  };

  /* the page each heading is on, for the contents list */
  var PAGES = function () {
    var out = {}, a = Asc.scope.a.ids;
    Api.GetDocument().GetAllParagraphs().forEach(function (p) {
      var id = ('00000000' + (p.GetParaId() >>> 0).toString(16)).slice(-8).toUpperCase(); if (a.indexOf(id) < 0) return;
      var r = p.GetRange(), t = p.GetText({ Numbering: false }), n = t.replace(/[\r\n]+$/, '').length; if (n > 1 && p.GetRange(n - 1, n)) r = p.GetRange(n - 1, n);
      var g = r.GetStartPage ? r.GetStartPage() : -1; if (g >= 0) out[id] = g + 1; // counted from 0
    });
    return out;
  };

  var CARET = function () {
    var p = Api.GetDocument().GetCurrentParagraph(); if (!p) return null;
    return ('00000000' + (p.GetParaId() >>> 0).toString(16)).slice(-8).toUpperCase();
  };
  var GOTO = function () {
    var a = Asc.scope.a, d = Api.GetDocument(), hex = function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8).toUpperCase(); };
    if (d.MoveCursorToMainDocument) d.MoveCursorToMainDocument();
    if (a.start) { d.MoveCursorToStart(); return true; }
    if (a.id) { var cs = d.GetAllContentControls(); for (var i = 0; i < cs.length; i++) if (cs[i].GetInternalId() === a.id) { cs[i].GetRange ? cs[i].GetRange().Select() : cs[i].Select(); return true; } }
    var ps = d.GetAllParagraphs();
    for (var j = 0; j < ps.length; j++) if (hex(ps[j].GetParaId()) === a.pid) { var r = ps[j].GetRange(); if (a.sel) r.Select(); else r.MoveCursorToPos ? r.MoveCursorToPos(0) : ps[j].Select(); return true; }
    return false;
  };

  var PUTCARET = function () {
    var a = Asc.scope.a, d = Api.GetDocument(), hex = function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8).toUpperCase(); };
    if (!a.pid) return false;
    var ps = d.GetAllParagraphs();
    for (var j = 0; j < ps.length; j++) if (hex(ps[j].GetParaId()) === a.pid) {
      var t = ps[j].GetText({ Numbering: false }).replace(/[\r\n]+$/, ''), i = a.all ? t.indexOf(a.all) : -1, r = ps[j].GetRange();
      if (r.MoveCursorToPos) r.MoveCursorToPos(i < 0 ? Math.min(a.before.length, t.length) : i + a.before.length); else ps[j].Select();
      return true;
    }
    return false;
  };

  /* The line the reader is at: the cursor if it is in sight, otherwise the top of the page in sight. */
  var TOPLINE = function () {
    var d = Api.GetDocument(), v = d.GetCurrentVisiblePages ? d.GetCurrentVisiblePages() : [];
    if (v.length) d.GoToPage(v.length > 1 ? v[1] : v[0]);
    var p = d.GetCurrentParagraph(); return p ? ('00000000' + (p.GetParaId() >>> 0).toString(16)).slice(-8).toUpperCase() : null;
  };
  var bar = null;
  /* the page's own vertical scrollbar, moved by this many pixels */
  function scrollBy(px) {
    try {
      var a = ed.Asc.editor;
      if (!bar) for (var k in a) { var w = a[k]; if (!w || typeof w !== 'object') continue; for (var q in w) { var s = w[q]; if (s && typeof s === 'object' && typeof s.scrollBy === 'function' && s.canvas && s.canvas.parentNode && s.canvas.parentNode.id === 'id_vertical_scroll') bar = s; } if (bar) break; }
      if (bar) bar.scrollBy(0, Math.round(px));
    } catch (e) {}
  }
  /* how far down the document is scrolled. The editor has no call for it: the number that moves with the scrollbar is it */
  var yName = null;
  function scrollY() {
    try {
      scrollBy(0); if (!bar) return null;
      if (!yName) {
        var a = {}, k; for (k in bar) if (typeof bar[k] === 'number') a[k] = bar[k];
        bar.scrollBy(0, 3); var got = Object.keys(a).filter(function (q) { return Math.abs(bar[q] - a[q] - 3) < 0.6; }); bar.scrollBy(0, -3);
        if (!got.length) { bar.scrollBy(0, -3); got = Object.keys(a).filter(function (q) { return Math.abs(bar[q] - a[q] + 3) < 0.6; }); bar.scrollBy(0, 3); }
        if (!got.length) return null; yName = got[0];
      }
      return bar[yName];
    } catch (e) { return null; }
  }
  function cursorTop() { var c = ed.document.getElementById('id_target_cursor'); return c ? c.getBoundingClientRect().top : null; }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  // ---- watching ----
  var PLAIN = function () {
    var hex = function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8).toUpperCase(); }, d = Api.GetDocument();
    d.GetAllParagraphs().forEach(function (p) { if (Asc.scope.a.ids.indexOf(hex(p.GetParaId())) < 0) return; p.SetStyle(d.GetDefaultStyle('paragraph')); p.SetNumbering(null); p.SetIndLeft(851); p.SetIndFirstLine(0); });
    return true;
  };
  var kinds = {}, backAt = 0;
  var blank = 0, last = '', info = {}, menus = {}, watching = false, busy = false, pausedUntil = 0;
  function look(force) {
    if (busy) return Promise.resolve();
    busy = true;
    return run(SNAP).then(function (s) {
      busy = false;
      if (!s || s.error || !s.p) { if (++blank === 8) { blank = 0; post({ t: 'stuck' }); } return; }
      blank = 0;
      info = {}; s.c.forEach(function (c) { info[c[0]] = { tag: c[1], text: c[2], pid: c[3] }; });
      var j = JSON.stringify(s);
      // Backspace in front of a numbered line should take the number off, as in Word. This editor makes the line a main
      // heading instead, so put that right.
      var was = kinds, fix = []; kinds = {}; s.p.forEach(function (x) { var k = String(x[2]).split(' ')[0]; kinds[x[0]] = k; if (Date.now() - backAt < 3000 && was[x[0]] === 'n' && /^mk:\d+\.$/.test(k)) fix.push(x[0]); });
      if (fix.length) { backAt = 0; return run(PLAIN, { ids: fix }, true).then(function () { return look(true); }); }
      if (force || j !== last) { if (last && j !== last) save(); last = j; post({ t: 'doc', p: s.p, c: s.c }); }
    }, function () { busy = false; });
  }
  var ed = window.parent;
  /* where a control is, in the editor window's own pixels */
  function rectOf(id) {
    try {
      var r = ed.Asc.editor.asc_GetContentControlBoundingRect(id, false); if (!r) return null;
      if (r.X0 !== undefined) r = [r.X0, r.Y0, r.X1, r.Y1];
      var b = ed.document.getElementById('editor_sdk'); b = b ? b.getBoundingClientRect() : { left: 0, top: 0 };
      return { left: r[0] + b.left, top: r[1] + b.top, right: r[2] + b.left, bottom: r[3] + b.top };
    } catch (e) { return null; }
  }
  var caretAt = '';
  function caret() {
    var c = ed.document.getElementById('id_target_cursor'); if (!c) return;
    var b = c.getBoundingClientRect(), v = ed.document.getElementById('id_viewer'), vb = v && v.getBoundingClientRect(), k = [Math.round(b.left), Math.round(b.top)].join();
    if (k === caretAt) return; caretAt = k;
    var shown = vb && b.top >= vb.top - 4 && b.bottom <= vb.bottom + 4;
    if (!shown) { post({ t: 'caret', pid: null }); return; }
    run(CARET).then(function (pid) { post({ t: 'caret', pid: pid || null, top: b.top, bottom: b.bottom, left: b.left, view: vb && { left: vb.left, right: vb.right, top: vb.top, bottom: vb.bottom } }); });
  }
  var mouse = { x: 0, y: 0 }, fore = false; // fore: Word View is in front
  function watch() {
    if (watching) return; watching = true;
    setInterval(function () { if (Date.now() > pausedUntil) look(); }, 900);
    setInterval(caret, 220);
    // Underneath Simplified View nothing can be typed into the document: the key goes back to the page
    ['keydown', 'keypress', 'keyup', 'beforeinput', 'textInput', 'input', 'compositionstart', 'compositionupdate', 'compositionend', 'paste', 'cut', 'drop'].forEach(function (n) {
      ed.addEventListener(n, function (e) {
        if (fore) return; e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault();
        if (n === 'keydown' && e.key) post({ t: 'key', key: e.key, ctrl: e.ctrlKey || e.metaKey || e.altKey }); else if (n === 'compositionend' && e.data) Array.from(e.data).forEach(function (c) { post({ t: 'key', key: c, ctrl: false }); });
      }, true);
    });
    ed.document.addEventListener('mousemove', function (e) { mouse = { x: e.clientX, y: e.clientY }; point(); }, true);
    ed.document.addEventListener('mouseout', function (e) { if (!e.relatedTarget && over) { over = ''; mouse = { x: -99, y: -99 }; post({ t: 'unhover' }); } }, true);
    ed.document.addEventListener('keydown', function (e) { if (e.key === 'Backspace') backAt = Date.now(); }, true);
    ed.document.addEventListener('mousedown', function () { over = ''; post({ t: 'press' }); }, true);
    ed.document.addEventListener('wheel', function () { over = ''; mouse = { x: -99, y: -99 }; post({ t: 'scroll' }); }, { capture: true, passive: true });
  }
  /* The editor says which controls are active (under the mouse, or holding the cursor). A card opens only when the mouse
     really is over one of them. */
  var active = {}, over = '';
  P.event_onShowContentControlTrack = function (ids) { (ids || []).forEach(function (i) { active[i] = 1; }); setTimeout(point, 30); };
  P.event_onHideContentControlTrack = function (ids) { (ids || []).forEach(function (i) { delete active[i]; }); setTimeout(point, 30); };
  var hitBox = null;
  function under() {
    var hit = '', box = null;
    Object.keys(active).forEach(function (id) {
      if (!info[id]) return;
      var r = rectOf(id);
      if (r && mouse.x >= r.left - 3 && mouse.x <= r.right + 3 && mouse.y >= r.top - 3 && mouse.y <= r.bottom + 3 && (!box || (r.right - r.left) * (r.bottom - r.top) < (box.right - box.left) * (box.bottom - box.top))) { hit = id; box = r; }
    });
    hitBox = box; return hit;
  }
  function point() {
    var hit = under(), box = hitBox;
    if (hit === over) return;
    over = hit;
    if (hit) post({ t: 'hover', id: hit, tag: info[hit].tag, text: info[hit].text, pid: info[hit].pid, rect: box, x: mouse.x, y: mouse.y }); else post({ t: 'unhover' });
  }

  // ---- right-click: choices from the template ----
  var menuFor = {};
  P.event_onContextMenuShow = function () {
    var done = function (items) { method('AddContextMenuItem', [{ guid: P.guid || GUID, items: items }]); };
    var id = under();
    run(CARET).then(function (pid) {
      var i = id && info[id], list = (i && menus[i.pid + '|' + i.tag]) || (i && menus['|' + i.tag]) || menus[pid + '|'] || null;
      if (!list) { done([]); return; }
      menuFor = { pid: (i && i.pid) || pid, tag: i ? i.tag : '', id: id || '' };
      done([{ id: 'strata-top', text: list.title || 'Strata choices', separator: true, items: list.items.map(function (x, n) { return { id: 'strata-' + n, text: x.length > 90 ? x.slice(0, 88) + '…' : x }; }) }]);
    }, function () { done([]); });
  };
  P.event_onContextMenuClick = function (id) {
    var m = /^strata-(\d+)/.exec(String(id)); if (m) post({ t: 'choice', pid: menuFor.pid, tag: menuFor.tag, id: menuFor.id, n: +m[1] });
  };

  /* The editor keeps changes to itself for some seconds. Hand them to the server soon after they are made, so that closing
     the window does not lose them. */
  var saveT = 0;
  function hand() { clearTimeout(saveT); saveT = 0; try { ed.Asc.editor.asc_Save(true); } catch (e) {} }
  function save() { if (!saveT) saveT = setTimeout(hand, 350); }

  // ---- requests from the Strata page ----
  var DO = {
    look: function () { return look(true).then(function () { return true; }); },
    apply: function (a) { pausedUntil = Date.now() + 5000; return run(APPLY, { ops: a.ops, ms: a.ms }, true).then(function (r) { pausedUntil = 0; save(); return look(true).then(function () { return r; }); }); },
    pages: function (a) { return run(PAGES, { ids: a.ids }); },
    flush: function () { hand(); return true; },
    front: function (a) { fore = !!a.on; return true; },
    where: function (a) { return run(WHERE, { ids: a.ids }); },
    go: function (a) {
      return run(GOTO, { id: a.id, pid: a.pid, start: a.start }).then(function (r) {
        method('FocusEditor');
        if (a.start) return wait(60).then(function () { scrollBy(-1e6); return r; });
        if (a.top !== undefined && r) return wait(90).then(function () {
          var t = cursorTop(); if (t !== null) scrollBy(t - a.top);
          return wait(60).then(function () { t = cursorTop(); if (t !== null && Math.abs(t - a.top) > 3) scrollBy(t - a.top); return r; });
        });
        if (!a.sel) return r;
        // show where it is first, then select it so typing replaces it
        return new Promise(function (ok) { setTimeout(function () { caretAt = ''; caret(); setTimeout(function () { run(GOTO, { pid: a.pid, sel: true }).then(ok); }, 250); }, 120); });
      });
    },
    place: function () {
      var t = cursorTop(), v = ed.document.getElementById('id_viewer'), b = v && v.getBoundingClientRect();
      if (t !== null && b && t >= b.top && t <= b.bottom - 12) return run(CARET).then(function (p) { return { pid: p, top: t }; });
      return run(TOPLINE).then(function (p) { return { pid: p, top: null }; });
    },
    /* exactly where the reader is: how far down, which line, how many letters into it. A fresh copy opens at the same spot */
    here: function () {
      return Promise.all([run(CARET), method('GetCurrentSentence', ['beforeCursor']), method('GetCurrentSentence', ['entirely'])]).then(function (r) { return { y: scrollY(), pid: r[0], before: r[1] || '', all: r[2] || '' }; });
    },
    there: function (a) {
      return run(PUTCARET, a).then(function (r) { if (a.focus) method('FocusEditor'); // a long report is still being laid out just after it opens: try until it is long enough to scroll that far
        var n = 0, still = 0;
        return wait(60).then(function go() {
          if (a.y === null || a.y === undefined) return r;
          var y = scrollY(); if (y === null) return r;
          if (Math.abs(a.y - y) > 2) { scrollBy(a.y - y); still = 0; } else if (++still > 1) return r;
          return ++n > 40 ? r : wait(80).then(go);
        });
      });
    },
    undo: function () { return method('Undo').then(function () { return look(true); }); },
    redo: function () { return method('Redo').then(function () { return look(true); }); },
    menus: function (a) { menus = a.menus || {}; return true; }
  };
  window.addEventListener('message', function (e) {
    if (e.origin !== HOST || e.source !== host || !e.data || e.data.strataAsk !== 1 || !DO[e.data.do]) return;
    var id = e.data.id;
    Promise.resolve(DO[e.data.do](e.data.a || {})).then(function (r) { post({ t: 'reply', id: id, r: r === undefined ? null : r }); }, function (x) { post({ t: 'reply', id: id, error: String(x && x.message || x) }); });
  });

  P.init = function () { post({ t: 'hello' }); watch(); look(true); };
  P.event_onDocumentContentReady = function () { look(true); };
  P.button = function () {};
})();
