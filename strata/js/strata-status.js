/* Strata status: tells the person what is going on. One chip for the Word file behind the page, and a small panel for
   everything that takes a while (opening a job, a download, uploads). Nothing here holds anybody up. */
(function (global) {
  'use strict';
  global.StrataStatus = function (A) {
    var box = null, items = {}, chip = A.root.querySelector('#ws-wordst'), was = '', since = 0, textT = 0;

    // ---- the panel ----
    /* what: a name for this piece of work. t: what is happening. more: a second line */
    function work(what, t, more) {
      var w = items[what];
      if (!w || w.bad) {
        if (w) end(what);
        if (!box) { box = document.createElement('div'); box.id = 'st-work'; A.root.appendChild(box); }
        w = items[what] = { t0: Date.now(), n: document.createElement('div') }; w.n.className = 'wk'; w.n.setAttribute('role', 'status'); w.n.dataset.what = what;
        w.n.innerHTML = '<i class="ww-spin" aria-hidden="true"></i><b></b><span class="sec" aria-hidden="true"></span><small></small><div class="acts"></div>'; box.appendChild(w.n);
      }
      set(w.n.querySelector('b'), t); if (more !== undefined) set(w.n.querySelector('small'), more);
    }
    function set(n, t) { if (n.textContent !== t) n.textContent = t; }
    /* the next step of something that is still running. After it has ended this does nothing */
    function step(what, more) { var w = items[what]; if (w && !w.bad) set(w.n.querySelector('small'), more); }
    function end(what) { var w = items[what]; if (!w) return; w.n.remove(); delete items[what]; }
    /* it did not work: this stays until it is read */
    function bad(what, t, why, retry) {
      work(what, t, why); var w = items[what], acts = w.n.querySelector('.acts'); w.bad = true; w.n.classList.add('bad'); w.n.setAttribute('role', 'alert'); set(w.n.querySelector('.sec'), '');
      function b(l, fn) { var x = document.createElement('button'); x.type = 'button'; x.className = 'st-btn sm'; x.textContent = l; x.addEventListener('click', function () { end(what); if (fn) fn(); }); acts.appendChild(x); }
      if (retry) b('Try again', retry); b('Close');
    }

    // ---- the Word file ----
    function show(kind, cls, t, tip, count) {
      if (kind !== was) { was = kind; since = Date.now(); }
      var s = Math.round((Date.now() - since) / 1000);
      chip.hidden = !kind; if (!kind) return;
      if (chip.className !== 'ws-wordst ' + cls) chip.className = 'ws-wordst ' + cls;
      set(chip.querySelector('.t'), t); set(chip.querySelector('.s'), count && s >= 5 ? s + ' s' : ''); if (chip.title !== tip) chip.title = tip;
    }
    function word() {
      var p = A.word(); if (!p) { show(''); return; }
      if (p.k !== 'text') textT = 0;
      if (p.k === 'text') { // single words on their way take a moment: only worth a mention when it is longer
        textT = textT || Date.now(); if (Date.now() - textT < 1500) { if (was === 'ok') return; if (was !== 'late') { show('ok', 'ok', 'Word up to date', ''); return; } } p = { k: 'late' };
      }
      var n = A.photos(), go = 'You can go on working. ';
      if (p.k === 'away') show('away', '', 'Word: ' + (p.who || 'another window'), 'The Word file is open in ' + (p.who || 'another window') + '. One window at a time looks after it. It comes here when you open Word View or download the report.');
      else if (p.k === 'bad') show('bad', 'bad', 'Word: try again', 'Word did not open: ' + (p.t || '') + ' Click to try again.');
      else if (A.offline()) show('off', 'off', 'Word waits: offline', go + 'The Word file is brought up to date when the connection is back.');
      else if (p.k === 'make') show('make', 'busy', 'Making Word file', go + 'The Word file of this job is being made from the template. This happens once.', true);
      else if (p.k === 'open') show('open', 'busy', 'Opening Word', go + 'The Word file opens behind this page. Word View and downloads wait for it.', true);
      else if (p.k === 'late') show('late', 'busy', 'Word is syncing', go + 'Your last changes are on this page. The Word file behind it is loading them; a download waits until that is done.' + (n > 60 ? ' With ' + n + ' photographs this can take a minute or longer.' : ''), true);
      else show('ok', 'ok', 'Word up to date', 'Word View and a download show everything that is on this page.');
    }
    chip.addEventListener('click', function () { if (was === 'bad') A.retry(); });

    setInterval(function () {
      if (document.hidden) return;
      Object.keys(items).forEach(function (k) { var w = items[k], s = Math.round((Date.now() - w.t0) / 1000); if (!w.bad) set(w.n.querySelector('.sec'), s >= 5 ? s + ' s' : ''); });
      word(); A.tick();
    }, 700);
    return { work: work, step: step, end: end, bad: bad, busy: function (w) { return !!items[w] && !items[w].bad; } };
  };
})(window);
