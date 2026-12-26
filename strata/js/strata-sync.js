/* Strata: putting two versions of a job together, and keeping what is not saved yet.
   Three texts come in: what both had, what this window has, and what the server has. A line that only one side changed is
   taken from that side. Nothing older ever goes over something newer. */
(function (global) {
  'use strict';
  function norm(s) { return String(s || '').replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b\u00ad]/g, ''); }
  function box(html) { var t = document.createElement('template'); t.innerHTML = String(html || ''); return t.content; }

  /* what a line says and looks like, whatever way the browser or the server wrote it down */
  function face(n) {
    var o = '';
    (function walk(x, top) {
      if (x.nodeType === 3) { o += norm(x.nodeValue); return; }
      if (x.nodeType !== 1 || x.hasAttribute('data-gen')) return;
      var t = { STRONG: 'b', B: 'b', EM: 'i', I: 'i', U: 'u', MARK: 'm', BR: 'br', H3: 'h3', P: 'p', TABLE: 't', TR: 'tr', TD: 'td', TH: 'th', IMG: 'img' }[x.tagName] || '', a = '';
      if (x.dataset.f) a += ' f' + x.dataset.f; if (x.getAttribute('data-c')) a += ' c'; if (x.dataset.opt) a += ' o' + x.dataset.opt + x.dataset.v;
      if (top || /^(P|H3)$/.test(x.tagName) || x.classList.contains('v')) a += ' ' + Array.from(x.classList).filter(function (c) { return /^(n|n2|n3|u|bl|al|q|sb|li|c|cap|mk|v|g|o|r|cut)$/.test(c); }).sort().join('.');
      if (x.tagName === 'FONT') { t = 'font' + (x.getAttribute('color') || '') + (x.getAttribute('size') || ''); } if (x.tagName === 'IMG') a += x.getAttribute('src');
      if (t || a) o += '<' + t + a + '>'; Array.from(x.childNodes).forEach(function (c) { walk(c, false); }); if (t || a) o += '</>';
    })(n, true);
    return o.replace(/<b><\/>|<i><\/>|<u><\/>/g, '');
  }
  function lines(html) {
    var used = {}, out = [];
    Array.from(box(html).childNodes).forEach(function (n) {
      if (n.nodeType === 3 && !n.nodeValue.trim()) return; if (n.nodeType !== 1 && n.nodeType !== 3) return;
      var id = '';
      if (n.nodeType === 1) { id = n.dataset.tid || n.dataset.pid || (n.dataset.wp != null ? 'w' + n.dataset.wp : ''); if (!id) { var q = n.querySelector('[data-pid],[data-wp]'); if (q) id = 'in' + (q.dataset.pid || 'w' + q.dataset.wp); } }
      if (!id) id = '~' + face(n).slice(0, 200);
      while (used[id]) id += "'"; used[id] = 1; out.push({ id: id, n: n, f: n.nodeType === 1 ? face(n) : norm(n.nodeValue) });
    });
    return out;
  }
  /* A line without an id of its own here, or with a new one there, is still the same line when it stands in the same place */
  function link(B, X) {
    var b = byId(B), have = {}, k = 0; X.forEach(function (x) { if (b[x.id]) have[x.id] = 1; });
    var free = B.filter(function (y) { return !have[y.id]; }); if (!free.length) return;
    X.forEach(function (x) { if (b[x.id]) return; for (var j = k; j < free.length; j++) if (free[j] && free[j].f.replace(/^<[^>]*>/, '') === x.f.replace(/^<[^>]*>/, '')) { x.id = free[j].id; have[x.id] = 1; b[x.id] = b[x.id] || 1; k = j + 1; break; } });
    // what is left between two lines that are the same: pair them when there are as many here as there
    var xi = 0, bi = 0;
    while (xi <= X.length && bi <= B.length) {
      var x1 = xi; while (x1 < X.length && !(b[X[x1].id])) x1++;
      var b1 = bi; while (b1 < B.length && !have[B[b1].id]) b1++;
      if (x1 - xi === b1 - bi) for (var i = 0; i < x1 - xi; i++) if (B[bi + i].id[0] === '~' && B[bi + i].n.nodeName === X[xi + i].n.nodeName) X[xi + i].id = B[bi + i].id;
      if (x1 >= X.length || b1 >= B.length || X[x1].id !== B[b1].id) break;
      xi = x1 + 1; bi = b1 + 1;
    }
  }
  /* the id a line was given on the other side goes along */
  function named(x, t) { if (!t || t.n === x.n || x.n.nodeType !== 1 || t.n.nodeType !== 1) return x; ['pid', 'wp', 'tid'].forEach(function (k) { if (t.n.dataset[k] != null) x.n.dataset[k] = t.n.dataset[k]; else if (k !== 'tid' && (t.n.dataset.pid != null || t.n.dataset.wp != null)) delete x.n.dataset[k]; }); return x; }
  function html(n) { return n.nodeType === 1 ? n.outerHTML : n.nodeValue; }
  function byId(l) { var o = {}; l.forEach(function (x) { o[x.id] = x; }); return o; }

  /* one stretch of words changed on each side: both stay when they are apart. null when they lie over each other */
  function words(base, a, b) {
    if (a === b) return a; if (a === base) return b; if (b === base) return a;
    function hunk(x) { var i = 0, j = 0; while (i < base.length && i < x.length && base[i] === x[i]) i++; while (j < base.length - i && j < x.length - i && base[base.length - 1 - j] === x[x.length - 1 - j]) j++; return [i, base.length - j, x.slice(i, x.length - j)]; }
    var p = hunk(a), q = hunk(b);
    // both wrote at the very same place, and nothing was replaced: both stay, the one saved first in front. A sentence that is
    // still being written here goes on where it was: the other one comes behind it, never into the middle of a word
    if (p[0] === q[0] && p[1] === p[0] && q[1] === q[0]) { var m1 = p[2].join('\u0001'), t1 = q[2].join('\u0001'), mid = t1.indexOf(m1) === 0 ? q[2] : m1.indexOf(t1) === 0 ? p[2] : null;
      if (!mid) { var w0 = base.slice(0, p[0]).filter(function (x) { return x.length === 1; }).join(''), open = /[^\s.!?:]\s*$/.test(w0), on = function (x) { var t0 = x.filter(function (y) { return y.length === 1; }).join(''); return !open ? 0 : /^[^\s]/.test(t0) ? 0 : /^\s+[a-z]/.test(t0) ? 1 : 2; }; mid = on(p[2]) < on(q[2]) ? p[2].concat(q[2]) : q[2].concat(p[2]); } return base.slice(0, p[0]).concat(mid, base.slice(p[0]));
    }
    if (p[0] > q[0]) { var z = p; p = q; q = z; }
    // one side only wrote something in, and the other side's text has it already at that spot (it was saved, and kept here as well)
    var sj = function (x) { return x.join('\u0001'); }, ends = function (x, y) { return y.length <= x.length && sj(x.slice(x.length - y.length)) === sj(y); };
    if (q[0] === q[1] && q[2].length && p[1] === q[0]) for (var ov = q[2].length; ov >= Math.min(6, q[2].length); ov--) if (ends(p[2], q[2].slice(0, ov))) return base.slice(0, p[0]).concat(p[2], q[2].slice(ov), base.slice(p[1]));
    if (p[0] === p[1] && p[2].length && q[0] === p[0] && sj(q[2].slice(0, p[2].length)) === sj(p[2])) return base.slice(0, q[0]).concat(q[2], base.slice(q[1]));
    if (p[1] > q[0] || (p[0] === q[0] && p[1] === q[1])) return null;
    return base.slice(0, p[0]).concat(p[2], base.slice(p[1], q[0]), q[2], base.slice(q[1]));
  }
  function tokens(s) { return norm(String(s || '').replace(/&nbsp;/g, ' ')).match(/<[^>]+>|&[a-z#0-9]+;|[\s\S]/gi) || []; }
  /* a line changed on both sides */
  function line(b, m, t, lost) {
    if (m.tagName === 'TABLE' && t.tagName === 'TABLE' && b.tagName === 'TABLE') {
      var pick = function (x) { return Array.from(x.querySelectorAll('td p,th p')); }, B = pick(b), M = pick(m), T = pick(t);
      if (B.length === M.length && M.length === T.length) { var out = t.cloneNode(true); pick(out).forEach(function (p, i) { var fb = face(B[i]), fm = face(M[i]), ft = face(T[i]); if (fm === fb || fm === ft) return; if (ft === fb) p.replaceWith(M[i].cloneNode(true)); else p.replaceWith(line(B[i], M[i], T[i], lost)); }); return out; }
      if (B.length === M.length) { lost.push(m.textContent); return t; } if (B.length === T.length) { lost.push(''); return m; }
    }
    var w = m.tagName === t.tagName ? words(tokens(b.innerHTML), tokens(m.innerHTML), tokens(t.innerHTML)) : null;
    if (w) {
      var n = t.cloneNode(false), had = b.className, h; n.innerHTML = w.join(''); h = document.createElement('div'); h.innerHTML = w.join('');
      var want = w.filter(function (x) { return x.length === 1 || x[0] === '&'; }).join(''); h = document.createElement('textarea'); h.innerHTML = want.replace(/</g, '&lt;');
      if (norm(n.textContent) === norm(h.value)) { if (t.className === had) n.className = m.className; return n; }
    }
    if (norm(m.textContent) !== norm(t.textContent)) lost.push(m.textContent.replace(/\s+/g, ' ').trim());
    return t;
  }
  /* base, mine, theirs: the text of one section. lost: words of mine that could not be kept */
  function section(base, mine, theirs, lost) {
    lost = lost || []; if (base == null) base = theirs;
    var B = lines(base), M = lines(mine), T = lines(theirs); link(B, M); link(B, T); var b = byId(B), m = byId(M), t = byId(T), seq = function (l) { return l.map(function (x) { return x.id; }).join('|'); };
    if (M.length === B.length && M.every(function (x, i) { return B[i].id === x.id && B[i].f === x.f; })) return theirs;
    if (T.length === B.length && T.every(function (x, i) { return B[i].id === x.id && B[i].f === x.f; })) return mine;
    // the side that added, removed or moved lines gives the order; the other side's lines are worked into it
    var own = seq(T) === seq(B), S = own ? M : T, O = own ? T : M, o = own ? t : m, s = own ? m : t, out = [];
    S.forEach(function (x) {
      var y = o[x.id], z = b[x.id];
      if (!y) { if (!z || x.f !== z.f) out.push(x); return; }           // the other side took it out (kept when it was changed here)
      if (x.f === y.f) { out.push({ id: x.id, n: t[x.id].n }); return; }
      if (z && y.f === z.f) out.push(own ? named(x, t[x.id]) : x); else if (z && x.f === z.f) out.push(own ? y : named(y, t[x.id]));
      else { out.push({ id: x.id, n: z ? line(z.n, m[x.id].n, t[x.id].n, lost) : t[x.id].n }); if (!z && m[x.id].f !== t[x.id].f) lost.push(m[x.id].n.textContent); }
    });
    O.forEach(function (y, i) {
      if (s[y.id]) return; var z = b[y.id]; if (z && z.f === y.f) return;  // taken out by the side that gives the order
      var at = -1; for (var j = i - 1; j >= 0 && at < 0; j--) at = out.findIndex(function (q) { return q.id === O[j].id; });
      out.splice(at + 1, 0, y);
    });
    return out.map(function (x) { return html(x.n); }).join('');
  }

  /* the same for settings: lists of names, lists of things with an id, and maps. The server has the same rules (Together.php) */
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function thing(x) { return x && typeof x === 'object' && !Array.isArray(x) ? (x.id != null ? x.id : x.i != null ? x.i : null) : null; }
  /* notes a window keeps for itself (what stood in the report last, where it was found) are not a change by a person */
  function bare(x) { return JSON.stringify(x === undefined ? null : x, function (k, v) { return /^(was|in|ref|say|ok|use|same)$/.test(k) ? undefined : v; }); }
  function value(was, mine, now) {
    if (same(mine, was) || same(mine, now)) return now; if (same(now, was) || now == null) return mine;
    if (!mine || typeof mine !== 'object' || typeof now !== 'object') return now;
    var A = Array.isArray, empty = function (x) { return A(x) && !x.length; }, w = was && typeof was === 'object' ? was : A(mine) ? [] : {};
    var list = function (x) { return A(x) && x.every(function (y) { return !y || typeof y !== 'object'; }); }, things = function (x) { return A(x) && x.every(function (y) { return thing(y) !== null; }); };
    if (list(w) && list(mine) && list(now)) return now.filter(function (x) { return mine.indexOf(x) >= 0 || w.indexOf(x) < 0; }).concat(mine.filter(function (x) { return w.indexOf(x) < 0 && now.indexOf(x) < 0; }));
    if (things(w) && things(mine) && things(now)) {
      var by = function (l) { var o = new Map(); l.forEach(function (x) { o.set(String(thing(x)), x); }); return o; }, W = by(w), M = by(mine), N = by(now), out = new Map();
      var keys = function (m) { return Array.from(m.keys()); }, moved = same(keys(N).filter(function (k) { return W.has(k); }), keys(W).filter(function (k) { return N.has(k); })), a = moved ? M : N, z = moved ? N : M;
      var put = function (k) { if (M.has(k) && N.has(k)) out.set(k, value(W.get(k), M.get(k), N.get(k))); else { var v = M.has(k) ? M.get(k) : N.get(k); if (!W.has(k) || bare(v) !== bare(W.get(k))) out.set(k, v); } };
      keys(a).forEach(put); keys(z).forEach(function (k) { if (!out.has(k) && !a.has(k)) put(k); }); return Array.from(out.values());
    }
    if ((A(mine) && !empty(mine)) || (A(now) && !empty(now))) return now;
    var o = {}; if (A(mine)) mine = {}; if (A(now)) now = {}; if (A(w)) w = {};
    Object.keys(Object.assign({}, now, mine)).forEach(function (k) {
      if (mine[k] !== undefined && now[k] !== undefined) o[k] = value(w[k], mine[k], now[k]);
      else if (mine[k] !== undefined && (w[k] === undefined || !same(mine[k], w[k]))) o[k] = mine[k];
      else if (now[k] !== undefined && (w[k] === undefined || !same(now[k], w[k]))) o[k] = now[k];
    });
    return o;
  }

  // ---- what is not saved yet stays on this computer ----
  var K = 'strata:keep:';
  function keep(id, what) { try { localStorage.setItem(K + id, JSON.stringify(what)); return true; } catch (e) { try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(K) === 0 && k !== K + id) { var o = JSON.parse(localStorage.getItem(k) || '{}'); if (Date.now() - (o.t || 0) > 30 * 864e5) localStorage.removeItem(k); } }); localStorage.setItem(K + id, JSON.stringify(what)); return true; } catch (e2) { return false; } } }
  /* everything kept for a job by windows that are gone, oldest first */
  function kept(job, win) {
    var o = []; try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(K + job + ':') !== 0) return; var x = JSON.parse(localStorage.getItem(k) || 'null'); if (x && (k === K + job + ':' + win || Date.now() - x.t > 12000)) { x.key = k.slice(K.length); o.push(x); } }); } catch (e) {}
    return o.sort(function (a, b) { return a.t - b.t; });
  }
  function forget(id) { try { localStorage.removeItem(K + id); } catch (e) {} }

  global.StrataSync = { lines: function (h) { return lines(h).map(function (x) { return [x.id, x.f.slice(0, 90)]; }); }, section: section, value: value, words: words, face: face, keep: keep, kept: kept, forget: forget };
})(window);
