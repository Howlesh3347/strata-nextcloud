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
  var LAST_SNAP_T = 0;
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

  var toastT = 0;
  function toast(msg) {
    var el = $('#st-toast'); el.textContent = msg; el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, 2600);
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

  function copySectionRich(sec) {
    var cl = sec.cloneNode(true);
    cl.querySelectorAll('[data-gen],button,.stamp,.dw,.why,.bar').forEach(function (n) { n.remove(); });
    cl.querySelectorAll('.cut').forEach(function (n) { n.remove(); });
    var html = '<div style="font-family:Calibri,Segoe UI,Arial,sans-serif;font-size:11pt;color:#000;line-height:1.4">';
    cl.querySelectorAll('.hd,h3,p,table,blockquote').forEach(function (n) {
      if (n.closest('table') && n.tagName === 'P') return;
      if (n.classList.contains('hd')) html += '<h2 style="font-size:14pt;font-weight:bold;margin:12pt 0 6pt">' + esc(cleanText(n.textContent)) + '</h2>';
      else if (n.tagName === 'H3') html += '<h3 style="font-size:12pt;font-weight:bold;margin:10pt 0 4pt">' + esc(cleanText(n.textContent)) + '</h3>';
      else if (n.tagName === 'TABLE') {
        var tbl = '<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:10.5pt;margin:6pt 0 10pt">';
        n.querySelectorAll('tr').forEach(function (tr) {
          tbl += '<tr>';
          tr.querySelectorAll('th,td').forEach(function (c) {
            var tag = c.tagName.toLowerCase();
            tbl += '<' + tag + (tag === 'th' ? ' style="background:#f59e0b;font-weight:bold"' : '') + '>' + esc(cleanText(c.textContent)) + '</' + tag + '>';
          });
          tbl += '</tr>';
        });
        html += tbl + '</table>';
      } else {
        html += '<p style="margin:0 0 6pt">' + esc(cleanText(n.textContent)) + '</p>';
      }
    });
    html += '</div>';
    var plain = cleanText(cl.innerText || cl.textContent || '');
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

  function api(method, path, body, isRaw) {
    var headers = { 'requesttoken': reqToken(), 'Accept': 'application/json' };
    var opts = { method: method, headers: headers, credentials: 'same-origin' };
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(API_BASE + path, opts).then(function (r) {
      if (!r.ok) return r.text().then(function (t) {
        var msg = 'HTTP ' + r.status;
        try { var j = JSON.parse(t); if (j.error) msg = j.error; } catch (e) {}
        throw new Error(msg);
      });
      return isRaw ? r.arrayBuffer().then(function (b) { return new Uint8Array(b); }) : r.json();
    });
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
  function snapJob() {
    if (!CUR_JOB) return null;
    return JSON.stringify({ address: CUR_JOB.address || '', blocks: CUR_JOB.blocks || {}, state: CUR_JOB.state || {} });
  }
  function pushUndo(force) {
    if (!CUR_JOB) return;
    var now = Date.now();
    if (!force && now - LAST_SNAP_T < 900) return;
    var s = snapJob();
    if (!s || (UNDO_STACK.length && UNDO_STACK[UNDO_STACK.length - 1] === s)) return;
    UNDO_STACK.push(s);
    if (UNDO_STACK.length > 40) UNDO_STACK.shift();
    REDO_STACK = [];
    LAST_SNAP_T = now;
    updateUndoBtns();
  }
  function restoreSnap(s) {
    if (!CUR_JOB || !s) return;
    var d = JSON.parse(s);
    CUR_JOB.address = d.address;
    CUR_JOB.blocks = d.blocks;
    var now = CUR_JOB.state || {};
    CUR_JOB.state = d.state;
    // what is remembered about the Word layer is about now, not about then
    ['wb', 'wv', 'wl', 'wf', 'wkey', 'ai'].forEach(function (k) { if (now[k] !== undefined) CUR_JOB.state[k] = now[k]; });
    renderWorkspace(false);
    scheduleSave();
  }
  function doUndo() {
    if (WV && WV.active()) { WV.undo().catch(function () {}); return; }
    if (!UNDO_STACK.length || !CUR_JOB) return;
    REDO_STACK.push(snapJob());
    restoreSnap(UNDO_STACK.pop());
    updateUndoBtns();
    toast('Undone');
  }
  function doRedo() {
    if (WV && WV.active()) { WV.redo().catch(function () {}); return; }
    if (!REDO_STACK.length || !CUR_JOB) return;
    UNDO_STACK.push(snapJob());
    restoreSnap(REDO_STACK.pop());
    updateUndoBtns();
    toast('Redone');
  }
  $('#ws-undo').addEventListener('click', doUndo);
  $('#ws-redo').addEventListener('click', doRedo);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { $('#st-card').hidden = true; $('#st-menu').hidden = true; $('#st-fmtbar').hidden = true; }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !$('#tab-workspace').hidden) {
      if (!document.activeElement || !document.activeElement.closest('.ed[contenteditable="true"]')) { e.preventDefault(); doUndo(); }
    }
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !$('#tab-workspace').hidden) {
      if (!document.activeElement || !document.activeElement.closest('.ed[contenteditable="true"]')) { e.preventDefault(); doRedo(); }
    }
  });

  // ---- Tabs ----
  function showTab(name) {
    $$('.st-tab').forEach(function (t) { t.hidden = t.id !== 'tab-' + name; });
    $$('.st-nav-btn[data-tab]').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
    if (name !== 'workspace' && WV && WV.running()) { WV.sync(); saveNow(); setView(false); WV.stop(); }
    if (name !== 'workspace') { stopPoll(); $('#ws-docs-drawer').hidden = true; $('#st-fmtbar').hidden = true; }
    if (name !== 'tokens') { var to = $('#tok-once'); if (to) { to.hidden = true; to.innerHTML = ''; } }
    if (name === 'jobs') loadJobs();
    if (name === 'tokens') loadTokens();
    if (name === 'templates' && IS_ADMIN) loadAdminTemplates();
    if (name === 'downloads' && IS_ADMIN) loadAdminDownloads();
    if (name === 'settings' && IS_ADMIN) loadAdminSettings();
  }
  $$('.st-nav-btn[data-tab]').forEach(function (b) { b.addEventListener('click', function () { showTab(b.dataset.tab); }); });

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
      : '<p>No Step 1 Discussion structure drafted yet. Ask the Analysis Module to draft Step 1 Discussion, or type your structure notes here.</p>';
    ed.innerHTML = html;
    dr.hidden = false;
  }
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
  function loadJobs() {
    $('#jobs-list').innerHTML = 'Loading jobs…';
    api('GET', '/jobs').then(function (res) {
      var list = res.jobs || [];
      if (!list.length) { $('#jobs-list').innerHTML = '<p class="st-sub">No jobs yet. Click <strong>+ New Job</strong> to create one.</p>'; return; }
      var rows = list.map(function (j) {
        return '<tr>' +
          '<td><strong>' + esc(j.address || '(Draft — no address yet)') + '</strong></td>' +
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
      $('#jobs-list').innerHTML = '<table class="st-tbl"><thead><tr><th>Property Address</th><th>Job ID</th><th>Template</th><th>Created By</th><th>Uploads</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table>';
      $$('.js-copy-id', $('#jobs-list')).forEach(function (b) { b.addEventListener('click', function () { copyStr(b.dataset.id, 'Copied Job ID: ' + b.dataset.id); }); });
      $$('.js-open', $('#jobs-list')).forEach(function (b) { b.addEventListener('click', function () { openJob(b.dataset.id); }); });
      $$('.js-purge', $('#jobs-list')).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('Purge all raw uploaded files from ' + b.dataset.id + '? Report text and values stay intact.')) return;
          api('POST', '/jobs/' + encodeURIComponent(b.dataset.id) + '/purge', {}).then(function (r) { toast('Purged ' + r.purged_count + ' files (' + fmtBytes(r.freed_bytes) + ' freed)'); loadJobs(); }, function (e) { toast(e.message); });
        });
      });
      $$('.js-del', $('#jobs-list')).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('Delete job ' + b.dataset.id + ' permanently?')) return;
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
  function njConfirm(cardId) {
    return api('GET', '/deck/cards/' + encodeURIComponent(cardId)).then(function (c) {
      if (c.job_id) { njClose(); openJob(c.job_id); return; }
      var files = c.files.length
        ? '<ul class="nj-files">' + c.files.map(function (f) { return '<li><span>' + esc(f.name) + '</span><small>' + fmtBytes(f.size) + '</small></li>'; }).join('') + '</ul>'
        : '<p class="st-sub">No files on this card yet. Files added to it later will show up in the job.</p>';
      openModal('New job from card', '<p class="st-sub nj-from">' + esc(c.board) + ' · ' + esc(c.title) + '</p>' +
        '<form id="nj-form" class="nj-form">' +
        '<label>Address<input class="st-input" id="njc-addr" value="' + esc(c.address) + '"></label>' +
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
  $('#nj-find').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var f = $$('.nj-item', $('#nj-lists')); if (f.length === 1) f[0].click(); } });
  $('#nj-card-cancel').addEventListener('click', njClose);
  $('#nj-cancel').addEventListener('click', njClose);
  $('#nj-create').addEventListener('click', function () {
    api('POST', '/jobs', { address: $('#nj-addr').value.trim(), slot_id: $('#nj-slot').value }).then(function (job) {
      $('#nj-addr').value = ''; $('#new-job-bar').hidden = true; openJob(job.id);
    }, function (e) { toast(e.message); });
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
      cbox.title = 'Drag edges or corners to crop. Click to copy the cropped picture.';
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
        var put = function (make) { return function () { if (!img.naturalWidth) return; pushUndo(true); var c = st().crop, W = img.naturalWidth, H = img.naturalHeight, X = function (f) { return Math.round((c[0] + (c[2] - c[0]) * f) * W); }, Y = function (f) { return Math.round((c[1] + (c[3] - c[1]) * f) * H); }; own().push(make(X, Y, c, W, H)); pick(own().length - 1); scheduleSave(); }; };
        add('Add label', 'A label with an arrow. Double-click it to change the words.', put(function (X, Y) { return { t: 'tag', text: 'Subject Property', x: X(0.3), y: Y(0.2), ax: X(0.5), ay: Y(0.45) }; }));
        add('Add outline', 'A red outline to put around the building', put(function (X, Y, c, W, H) { return { t: 'box', cx: X(0.5), cy: Y(0.5), w: Math.round((c[2] - c[0]) * W * 0.2), h: Math.round((c[3] - c[1]) * H * 0.25), rot: 0 }; }));
        add('North mark', 'The template’s north mark', function () { var i = labs().findIndex(function (x) { return x.t === 'north'; }); if (i >= 0) { pick(i); return; } put(function (X, Y) { return { t: 'north', x: X(0.08), y: Y(0.88), s: 8 }; })(); });
        add('Remove', 'Remove the selected mark (or press Delete)', function () { me.remove(); }, 'ftb-rm');
        add('Reset marks', 'Back to the marks the AI placed', function () { pushUndo(true); delete st().labels; pick(-1); scheduleSave(); });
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
          function up() { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); if (moved) scheduleSave(); }
          document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
        });
        svg.addEventListener('dblclick', function (e) {
          var g = e.target.closest && e.target.closest('.gd'), L = g && labs()[+g.dataset.i]; if (!L || L.t !== 'tag') return;
          var t = prompt('Label text', L.text || ''); if (t === null || !t.trim()) return;
          pushUndo(true); own()[+g.dataset.i].text = t.trim(); draw(); scheduleSave();
        });
      }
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
          else copyCroppedFig(img, st().crop);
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
  function openJob(jobId) {
    if (WV) { setView(false); WV.stop(); }
    Promise.all([loadTemplates(true), loadUserPrefs()]).then(function () { return api('GET', '/jobs/' + encodeURIComponent(jobId)); }).then(jobTpl).then(function (job) {
      CUR_JOB = job; known(job, true);
      preloadJobImages(job);
      UNDO_STACK = []; REDO_STACK = []; updateUndoBtns();
      $('#nav-ws').hidden = false;
      showTab('workspace');
      renderWorkspace(false);
      // Word starts at once, underneath
      if (WV) requestAnimationFrame(function () { setTimeout(function () { if (CUR_JOB === job || (CUR_JOB && CUR_JOB.id === job.id)) WV.start(); }, 0); });
      startPoll();
      var pop = $('#btn-popout');
      if (pop) pop.href = (window.OC && OC.generateUrl) ? OC.generateUrl('/apps/strata/job/' + encodeURIComponent(job.id) + '?standalone=1') : ('?standalone=1');
    }, function (e) { toast('Could not open job: ' + e.message); });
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
    var g = q.getRangeAt(0), r = document.createRange(); r.selectNodeContents(ed); r.setEnd(g.startContainer, g.startOffset); var a = r.toString().length; r.setEnd(g.endContainer, g.endOffset);
    return [a, r.toString().length];
  }
  function putCaret(ed, c) {
    if (!ed) return;
    var w = document.createTreeWalker(ed, 4), n, at = 0, r = document.createRange(), done = 0;
    r.selectNodeContents(ed); r.collapse(false);
    while ((n = w.nextNode())) { var l = n.nodeValue.length; if (!done && c[0] <= at + l) { r.setStart(n, c[0] - at); r.collapse(true); done = 1; } if (done && c[1] <= at + l) { r.setEnd(n, c[1] - at); break; } at += l; }
    var top = $('.st-main').scrollTop; ed.focus({ preventScroll: true }); var q = window.getSelection(); q.removeAllRanges(); q.addRange(r); $('.st-main').scrollTop = top;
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
    $('#ws-status').textContent = 'Saved';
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

    Object.keys(blocks).forEach(function (k) {
      if (k === activeKey) return;
      var ed = $('.ed[data-k="' + k + '"]', page);
      if (ed && typeof blocks[k] === 'string') ed.innerHTML = blocks[k];
    });
    if (activeKey && savedActiveHtml !== null) {
      var edCur = $('.ed[data-k="' + activeKey + '"]', page);
      if (edCur) edCur.innerHTML = savedActiveHtml;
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
      s.className = 'v ' + (f ? (f.c || 'g') : 'r');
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
      if (f && f.v != null && String(f.v).trim() !== '' && (moved || s.classList.contains('r') || /^X[A-Za-z0-9]+X$/.test(s.textContent.trim()))) {
        s.textContent = String(f.v);
        s.className = 'v ' + (f.c || 'g');
      }
    });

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
  function setPart(id, mode) {
    if (!CUR_JOB || partMode(id) === mode) return;
    pushUndo(true);
    var st = CUR_JOB.state, set = function (k, on) { var l = Array.isArray(st[k]) ? st[k] : (st[k] = []), i = l.indexOf(id); if (on && i < 0) l.push(id); else if (!on && i >= 0) l.splice(i, 1); };
    set('off', mode !== 'on'); set('keep', mode === 'hide');
    showParts(); updateCounts(); scheduleSave();
  }
  function partBtns(id) {
    var w = document.createElement('span'); w.className = 'pt'; w.setAttribute('data-gen', '1'); w.contentEditable = 'false';
    w.innerHTML = '<button type="button" class="pt-eye"></button><button type="button" class="pt-bin"></button>'; w.dataset.part = id;
    $('.pt-eye', w).addEventListener('click', function (e) { e.stopPropagation(); setPart(id, partMode(id) === 'hide' ? 'on' : 'hide'); });
    $('.pt-bin', w).addEventListener('click', function (e) { e.stopPropagation(); var d = partMode(id) === 'del'; setPart(id, d ? 'on' : 'del'); toast(d ? 'Back in the report' : 'Taken out of the Word report. The same button puts it back.'); });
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
      var label = (hd.childNodes[0] ? hd.childNodes[0].textContent.trim() : sec.dataset.id).replace(/^APPENDIX\s+([A-Z])\s*([A-Z].*)$/i, function (_, a, b) { return 'Appendix ' + a + ' — ' + b.charAt(0) + b.slice(1).toLowerCase(); });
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
    var cg = $('#cnt-g span'), co = $('#cnt-o span'), cr = $('#cnt-r span');
    if (cg) cg.textContent = String(g);
    if (co) co.textContent = String(o);
    if (cr) cr.textContent = String(r);
  }
  var jumpIdx = { g: 0, o: 0, r: 0 };
  ['g', 'o', 'r'].forEach(function (col) {
    var btn = $('#cnt-' + col);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var list = $$('#page .v.' + col).filter(function (v) { return !v.closest('.sec.off, .blk.off, .pane-hidden'); });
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
  var pageEl = $('#page'), pbar = $('#pbar'), padd = $('#padd'), pdel = $('#pdel'), pcopy = $('#pcopy');
  var pcur = null, pHide = 0;

  function itemKind(p) {
    if (!p || p.closest('table.phtb')) return null;
    var tr = p.closest('tr');
    if (tr && tr.closest('table.tb') && !tr.closest('table.rev') && !tr.querySelector('th')) return { k: 'tr', el: tr };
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
    padd.hidden = !ik; pdel.hidden = !ik;
    var barW = ik ? 96 : 34;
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
    if (p && p !== pcur) { clearTimeout(pHide); pcur = p; placePcopy(p); }
    else if (p) clearTimeout(pHide);
    else if (pcur) { clearTimeout(pHide); pHide = setTimeout(function () { pbar.hidden = true; pcur = null; }, 650); }
  });
  pbar.addEventListener('mouseenter', function () { clearTimeout(pHide); });
  pbar.addEventListener('mouseleave', function () { if (WV && WV.active()) return; pHide = setTimeout(function () { pbar.hidden = true; pcur = null; }, 350); });
  pageEl.addEventListener('mouseleave', function () { if (WV && WV.active()) return; pHide = setTimeout(function () { pbar.hidden = true; pcur = null; }, 450); });
  pbar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  pcopy.addEventListener('click', function () { if (pcopy._p) copyStr(cleanText(pcopy._p.innerText || ''), 'Paragraph copied'); });
  padd.addEventListener('click', function () {
    var ik = pcopy._ik; if (!ik) return;
    var made = null;
    pushUndo(true);
    var ed = ik.el.closest('.ed[data-k]');
    if (ik.k === 'tr') {
      var ntr = ik.el.cloneNode(true);
      ntr.querySelectorAll('td').forEach(function (td) { td.innerHTML = '<p class="u"><br></p>'; });
      ntr.querySelectorAll('p').forEach(function (p) { p.innerHTML = '&nbsp;'; }); ntr.removeAttribute('data-sent');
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
  });
  pdel.addEventListener('click', function () {
    var ik = pcopy._ik; if (!ik) return;
    pushUndo(true);
    var ed = ik.el.closest('.ed[data-k]');
    if (ik.k === 'tr') {
      var rows = Array.from(ik.el.parentNode.children).filter(function (r) { return !r.querySelector('th'); });
      if (rows.length <= 1) { toast('Keep at least one row'); return; }
      if (WV && WV.running()) WV.noteRow(ik.el);
      ik.el.remove(); toast('Row removed');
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
    fmtBar.hidden = false;
    var bw = fmtBar.offsetWidth || 280;
    fmtBar.style.left = Math.min(window.innerWidth - bw - 10, Math.max(10, rect.left + rect.width / 2 - bw / 2)) + 'px';
    fmtBar.style.top = Math.max(58, rect.top - 42) + 'px';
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
      } else if (cmd === 'clear') {
        document.execCommand('removeFormat', false, null);
      } else if (cmd === 'bullet' || cmd === 'num' || cmd === 'point' || cmd === 'sub') {
        var rg = sel.getRangeAt(0), ps = $$('p', ed).filter(function (q) { return rg.intersectsNode(q) && !q.closest('table'); });
        var to = { bullet: 'bl', num: 'n', point: 'n2', sub: 'u' }[cmd];
        var bold = function (q) { return q.textContent.trim() && !textNodes(q).some(function (n) { return n.nodeValue.trim() && !n.parentElement.closest('b,strong'); }); };
        var off = ps.length && ps.every(function (q) { return q.classList.contains(to) && (cmd !== 'sub' || bold(q)); });
        ps.forEach(function (q) {
          q.classList.remove('n', 'n2', 'n3', 'bl', 'li', 'mk', 'u'); q.removeAttribute('data-mk'); q.classList.add(off ? 'u' : to);
          if (cmd === 'sub') { var r2 = document.createRange(); r2.selectNodeContents(q); sel.removeAllRanges(); sel.addRange(r2); if (bold(q) === off) document.execCommand('bold', false, null); }
        });
      }
      if (CUR_JOB) { CUR_JOB.blocks = CUR_JOB.blocks || {}; CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave(); }
      updateFmtBar();
    });
  });

  /* A triple click also takes in the start of the next line, and deleting then pulls that line up. Keep the selection to the line itself. */
  function trimSel() {
    var q = window.getSelection(); if (!q || !q.rangeCount || q.isCollapsed) return;
    var r = q.getRangeAt(0), up = function (n) { return n.nodeType === 1 ? n : n.parentElement; }, block = 'p,h3,blockquote,td,th';
    var a = up(r.startContainer).closest(block), b = up(r.endContainer).closest(block) || (r.endContainer.nodeType === 1 && r.endContainer.childNodes[r.endOffset] && r.endContainer.childNodes[r.endOffset].nodeType === 1 ? r.endContainer.childNodes[r.endOffset] : null); if (!a || !b || a === b || !a.closest('#page .ed')) return;
    if (b.contains(r.endContainer)) { var x = document.createRange(); x.selectNodeContents(b); x.setEnd(r.endContainer, r.endOffset); if (cleanText(x.toString())) return; }
    var all = $$(block, pageEl).filter(function (n) { return !n.querySelector(block); }), i = all.indexOf(b.querySelector(block) || b), z = i > 0 ? all[i - 1] : a; if (z !== a && !(a.compareDocumentPosition(z) & 4)) z = a;
    var g = r.cloneRange(); g.setEnd(z, z.childNodes.length); q.removeAllRanges(); q.addRange(g);
  }
  pageEl.addEventListener('mouseup', function (e) { if (e.detail >= 3) { trimSel(); setTimeout(trimSel, 0); } }); // at once: letters typed straight away can come before the timer
  /* Text pasted from Word, a PDF or an email comes in as words only, in the look of the line it lands in. Each line becomes a
     line of its own, without the numbers and dots Word puts in front. Inside a value or a table cell it stays one piece. */
  pageEl.addEventListener('paste', function (e) {
    var ed = e.target.closest && e.target.closest('.ed[contenteditable="true"]'), cd = e.clipboardData; if (!ed || !cd) return;
    var t = cd.getData('text/plain'); if (!t) return;
    if (/class="v [gor]"[^>]*data-f=|data-f="[^"]*"[^>]*class="v [gor]"/.test(cd.getData('text/html') || '')) return; // from this page: values stay values
    e.preventDefault(); e.stopPropagation(); pushUndo(true);
    var q = window.getSelection(); if (!q.rangeCount) return;
    trimSel(); var r = q.getRangeAt(0), up = function (n) { return n.nodeType === 1 ? n : n.parentElement; };
    t = t.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/^\n+|\n+$/g, '');
    function split() { return t.split(/\n+/).map(function (l) { return l.replace(/^\s*(?:[•·▪◦‣\uf0b7o]|\(?\d{1,3}[.)]|\(?[a-z][.)])\t+/i, '').replace(/\t+/g, ' ').trim(); }).filter(Boolean); }
    var v0 = up(r.startContainer).closest('.v,[data-c]'), v1 = up(r.endContainer).closest('.v,[data-c]');
    // the selection can start or end just outside the value it covers
    var v = v0 || v1 || $$('.v,[data-c]', ed).filter(function (x) { return r.toString() && x.textContent === r.toString() && r.intersectsNode(x); })[0];
    if (v && ed.contains(v) && (!v0 || !v1 || v0 === v1) && (v0 || v1 ? true : v.textContent === r.toString())) {
      var p = v.closest('p'), alone = p && !v.closest('table') && cleanText(p.textContent).replace(/\.$/, '') === cleanText(v.textContent).replace(/\.$/, ''), more = alone ? split() : [t], x = v.ownerDocument.createRange();
      x.selectNodeContents(v); if (v0 === v) x.setStart(r.startContainer, r.startOffset); if (v1 === v) x.setEnd(r.endContainer, r.endOffset);
      var nx = v.nextSibling, dot = nx && nx.nodeType === 3 && /^\s*\./.test(nx.nodeValue), one = more[0]; if (dot && more.length === 1) one = one.replace(/\.$/, '');
      if (dot && more.length > 1) { one = one.replace(/\.$/, ''); }
      x.deleteContents(); var fr = document.createDocumentFragment(), last = null;
      one.split('\n').forEach(function (l, i) { if (i) fr.appendChild(last = document.createElement('br')); if (l) fr.appendChild(last = document.createTextNode(l)); });
      x.insertNode(fr); var end = last;
      more.slice(1).reduce(function (after, l) { var n = document.createElement('p'); n.className = p.className; n.textContent = l; after.after(n); end = n.firstChild; return n; }, p);
      var c = document.createRange(); c.setStartAfter(end); c.collapse(true); q.removeAllRanges(); q.addRange(c);
      syncVal(v.closest('.v[data-f]')); ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
      return;
    }
    var whole = up(r.startContainer).closest('td,th,blockquote,h3') || ed.dataset.k === 'cover', ls = whole ? t.split('\n') : split();
    ls.forEach(function (l, i) {
      if (i) document.execCommand(whole ? 'insertLineBreak' : 'insertParagraph');
      if (l) document.execCommand('insertText', false, l);
    });
    // the browser sometimes copies the old look around the new words
    $$('font:not([size]),span:not([class]):not([data-f]):not([data-c])', ed).forEach(function (n) { while (n.firstChild) n.before(n.firstChild); n.remove(); });
    CUR_JOB.blocks = CUR_JOB.blocks || {}; if (ed.dataset.k) CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML; scheduleSave();
  });

  // ---- Editing, Click-to-Copy, Hover Cards, Right-Click Menus ----
  /* a value typed in one place shows in every place */
  function syncVal(fSpan) {
    if (fSpan && fSpan.dataset.f) {
      var fk = fSpan.dataset.f, newV = cleanText(window.StrataWord.pageText(fSpan));
      if (newV && !/^X[A-Za-z0-9]+X$/.test(newV)) {
        fSpan.className = 'v g';
        CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f || {};
        CUR_JOB.fill.f[fk] = Object.assign({}, CUR_JOB.fill.f[fk] || {}, { v: newV, c: 'g' });
        $$('.v[data-f="' + fk + '"]', pageEl).forEach(function (other) {
          if (other !== fSpan) { other.textContent = newV; other.className = 'v g'; }
        });
        NEW_F[fk] = CUR_JOB.fill.f[fk];
        if (fk === 'address') { CUR_JOB.address = newV; $('#ws-addr').value = newV; }
        updateCounts();
      }
    }
  }
  pageEl.addEventListener('input', function (e) {
    var ed = e.target.closest && e.target.closest('.ed[data-k]');
    if (!ed || !CUR_JOB) return;
    pushUndo(false);
    // Sync spanning fields (address, client, project_no, etc.) across all copies in the workspace
    var sel = window.getSelection();
    var aNode = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    var fSpan = aNode && aNode.closest && aNode.closest('.v[data-f]');
    syncVal(fSpan);
    CUR_JOB.blocks = CUR_JOB.blocks || {};
    CUR_JOB.blocks[ed.dataset.k] = ed.innerHTML;
    scheduleSave();
  });
  pageEl.addEventListener('click', function (e) {
    var v = e.target.closest && e.target.closest('.v[data-f]');
    if (!v) return;
    var sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    copyStr(v.textContent.trim(), 'Copied: ' + v.textContent.trim().slice(0, 40));
  });

  var hoverT = 0, cardHideT = 0, cardV = null, cardKeepUntil = 0, ptr = { x: 0, y: 0 };
  var cardEl = $('#st-card');
  document.addEventListener('pointermove', function (e) { ptr.x = e.clientX; ptr.y = e.clientY; });
  function keepCard() { cardKeepUntil = Date.now() + 900; }
  function isCardZooming() { return !!$('.vw.act', cardEl); }
  function closeCard() { cardEl.hidden = true; cardV = null; }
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
    if (below >= ch + 8) top = r.bottom + 8;
    else if (above >= ch + 8) top = r.top - ch - 8;
    else top = Math.max(pad, vh - ch - pad);
    cardEl.style.left = left + 'px';
    cardEl.style.top = top + 'px';
  }
  pageEl.addEventListener('mouseover', function (e) {
    var v = e.target.closest && e.target.closest('.v');
    if (!v || !CUR_JOB || isCardZooming()) return;
    clearTimeout(hoverT); clearTimeout(cardHideT);
    hoverT = setTimeout(function () { showHoverCard(v); }, 280);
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
    ch.innerHTML = '<span class="dot ' + col + '"></span><strong>' + esc(col === 'g' ? 'Sure' : col === 'o' ? 'Check' : 'Not found') + '</strong>' + (k ? ' <span class="st-sub">· ' + esc(k) + '</span>' : '');
    if (WV && WV.active()) {
      var cb = document.createElement('button'); cb.type = 'button'; cb.className = 'mini cpy'; cb.textContent = 'Copy'; cb.title = 'Copy this value';
      cb.addEventListener('click', function () { copyStr(v.textContent.trim(), 'Copied: ' + v.textContent.trim().slice(0, 40)); });
      ch.append(cb);
    }
    cardEl.append(ch);
    if (note) { var nd = document.createElement('div'); nd.className = 'note'; nd.textContent = note; cardEl.append(nd); }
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
    if (!$('#st-menu').contains(e.target) && e.target.id !== 'ws-export-btn') $('#st-menu').hidden = true;
    var dr = $('#ws-docs-drawer'), db = $('#ws-docs-btn');
    if (dr && !dr.hidden && !dr.contains(e.target) && !db.contains(e.target)) dr.hidden = true;
  });

  /* What can be picked for a value or an either/or line: used by right-click on the page and in Word. */
  function choicesFor(el) {
    var wmap = (CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.wordmap) || {};
    var v = el.closest('[data-c],.v[data-f]');
    if (v) {
      var sp = (v.dataset.f && (wmap.spanning || []).find(function (x) { return x.key === v.dataset.f; })) || null;
      var list = (v.getAttribute('data-c') || '').split('|').filter(function (x) { return x !== ''; });
      if (!sp && !list.length) return null;
      return {
        info: sp ? 'Export Word replaces <code>' + esc(sp.tok) + '</code> in: ' + esc(sp.where || 'whole document') + '.' : '',
        title: 'Choices from Word template',
        items: list.map(function (c) {
          return { label: c, run: function () {
            v.textContent = c; if (v.classList.contains('v')) v.className = 'v g';
            if (v.dataset.f) {
              $$('.v[data-f="' + v.dataset.f + '"]', pageEl).forEach(function (o) { o.textContent = c; o.className = 'v g'; });
              NEW_F[v.dataset.f] = Object.assign({}, (CUR_JOB.fill && CUR_JOB.fill.f && CUR_JOB.fill.f[v.dataset.f]) || {}, { v: c, c: 'g' });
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
  pageEl.addEventListener('contextmenu', function (e) {
    var c = e.target.closest && choicesFor(e.target); if (!c) return;
    e.preventDefault();
    var m = $('#st-menu');
    m.innerHTML = (c.info ? '<div class="mi">' + c.info + '</div>' : '') + (c.items.length ? '<div class="mh">' + esc(c.title) + '</div>' : '') +
      c.items.map(function (i) { return '<button type="button"' + (i.on ? ' class="on"' : '') + '>' + esc(i.label) + '</button>'; }).join('');
    $$('button', m).forEach(function (b, n) { b.addEventListener('click', function () { c.items[n].run(); m.hidden = true; }); });
    m.style.left = Math.min(window.innerWidth - 260, e.clientX) + 'px';
    m.style.top = Math.min(window.innerHeight - 260, e.clientY) + 'px';
    m.hidden = false;
  });

  function scheduleSave() {
    if (!CUR_JOB) return;
    EDITS++; $('#ws-status').textContent = 'Saving…'; clearTimeout(SAVE_TIMER); SAVE_FROM = SAVE_FROM || Date.now(); SAVE_TIMER = setTimeout(saveNow, Math.max(0, Math.min(700, SAVE_FROM + 2500 - Date.now())));
    if (WV && WV.running() && !FROM_WV) WV.local();
  }
  var FROM_WV = false, SAVING = null, SAVE_FROM = 0;
  var ME = root.dataset.uid || '';
  var KNOWN = { blocks: {}, state: {} };
  /* Wording that only came in from Word is an echo of what somebody else did. It never goes over what that person saved
     in the meantime: the server gets the text it was based on along with it, and leaves it out if that is no longer there. */
  var ECHO = {};
  function pristine(k) { return JSON.stringify((CUR_JOB.blocks || {})[k]) === KNOWN.blocks[k]; }
  function echo(ks) { ks.forEach(function (k) { ECHO[k] = JSON.stringify((CUR_JOB.blocks || {})[k]); }); }
  function body0() {
    var b = { address: $('#ws-addr').value.trim(), slot_id: $('#ws-slot').value, blocks: changedIn('blocks'), state: changedIn('state') }, was = {};
    Object.keys(b.blocks).forEach(function (k) { if (ECHO[k] && ECHO[k] === JSON.stringify(b.blocks[k]) && KNOWN.blocks[k]) was[k] = JSON.parse(KNOWN.blocks[k]); });
    if (Object.keys(was).length) b.was = was;
    return b;
  }
  function changedIn(part) {
    var now = CUR_JOB[part] || {}, out = {};
    Object.keys(now).forEach(function (k) { if (JSON.stringify(now[k]) !== KNOWN[part][k]) out[k] = now[k]; });
    // pictures go up one by one, so that two people adding pictures keep each other's
    if (part === 'state' && out.fig) {
      var was = figsKnown(), f = {}; now = Array.isArray(out.fig) ? {} : out.fig;
      Object.keys(now).forEach(function (k) { if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) f[k] = now[k]; });
      Object.keys(was).forEach(function (k) { if (now[k] === undefined) f[k] = null; });
      out.fig = f;
    }
    return out;
  }
  function figsKnown() { var f = KNOWN.state.fig ? JSON.parse(KNOWN.state.fig) : {}; return f && !Array.isArray(f) ? f : {}; }
  function known(from, fresh) {
    if (!fresh && from.state && from.state.fig) { var f = figsKnown(); Object.keys(from.state.fig).forEach(function (k) { if (from.state.fig[k] === null) delete f[k]; else f[k] = from.state.fig[k]; }); from = { blocks: from.blocks, state: Object.assign({}, from.state, { fig: f }) }; }
    ['blocks', 'state'].forEach(function (part) { if (fresh) KNOWN[part] = {}; Object.keys(from[part] || {}).forEach(function (k) { KNOWN[part][k] = JSON.stringify(from[part][k]); }); });
  }
  function unsaved() { return Object.keys(NEW_F).length > 0 || Object.keys(changedIn('blocks')).length > 0 || Object.keys(changedIn('state')).some(function (k) { return ['wb', 'wv', 'wl', 'wf', 'wkey'].indexOf(k) < 0; }); }
  function saveNow() {
    if (!CUR_JOB) return Promise.resolve();
    clearTimeout(SAVE_TIMER);
    if (IS_SAVING) return SAVING.then(saveNow);
    IS_SAVING = true; SAVE_FROM = 0;
    var at = EDITS, sent = NEW_F, id = CUR_JOB.id; NEW_F = {};
    // Only what changed here goes up, so a draft the AI or a colleague saved a moment ago is never written over.
    var body = body0(), had = CUR_JOB.version;
    if (Object.keys(sent).length) body.fill = { f: sent };
    body = JSON.parse(JSON.stringify(body)); // as it is now, whatever is typed while it travels
    SAVING = api('PATCH', '/jobs/' + encodeURIComponent(id), body).then(function (u) {
      IS_SAVING = false;
      if (!CUR_JOB || CUR_JOB.id !== id) return;
      // Keep working on the same job object: the buttons on the page hold on to it, and anything typed while this was
      // on its way stays and is saved next.
      known(body);
      if (u.version > had + 1 || (u.stale && u.stale.length)) { setTimeout(function () { checkRemoteUpdate(true, true); }, 0); return; }
      ['version', 'updated_by', 'updated_at', 'docs', 'template_ver'].forEach(function (k) { CUR_JOB[k] = u[k]; });
      if (at === EDITS) CUR_JOB.fill = u.fill;
      $('#ws-status').textContent = 'Saved';
    }, function (e) { NEW_F = Object.assign(sent, NEW_F); $('#ws-status').textContent = 'Save failed'; toast('Save error: ' + e.message); IS_SAVING = false; });
    return SAVING;
  }
  /* closing the window straight after typing: the last words still go up */
  window.addEventListener('pagehide', function () {
    if (!CUR_JOB || !unsaved()) return;
    var body = body0(); if (Object.keys(NEW_F).length) body.fill = { f: NEW_F };
    var t = JSON.stringify(body); if (t.length > 60000) { delete body.state; t = JSON.stringify(body); }
    try { fetch(API_BASE + '/jobs/' + encodeURIComponent(CUR_JOB.id), { method: 'PATCH', keepalive: true, credentials: 'same-origin', headers: { 'requesttoken': reqToken(), 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: t }); } catch (e) {}
  });
  window.addEventListener('beforeunload', function (e) { if (CUR_JOB && (IS_SAVING || unsaved())) { e.preventDefault(); e.returnValue = ''; } });
  $('#ws-addr').addEventListener('change', function () {
    if (!CUR_JOB) return;
    var val = this.value.trim();
    CUR_JOB.address = val;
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
    var done = function () { CUR_JOB.state.wb = {}; CUR_JOB.state.wv = {}; CUR_JOB.state.wl = {}; CUR_JOB.state.wkey = ''; jobTpl(CUR_JOB).then(function () { renderWorkspace(false); if (WV) WV.start(); }); };
    CUR_JOB.slot_id = $('#ws-slot').value; saveNow().then(done, done);
  });
  $('#ws-back').addEventListener('click', function () { showTab('jobs'); });
  $('#ws-copy-id').addEventListener('click', function () { if (CUR_JOB) copyStr(CUR_JOB.id, 'Copied Job ID: ' + CUR_JOB.id); });

  /* the section the cursor is in stays as it is here, so what is remembered about its lines has to stay too */
  function keepMine(mine, fresh) {
    var ed = document.activeElement && document.activeElement.closest && document.activeElement.closest('#page .ed[data-k]'), k = ed && ed.dataset.k, a = mine.state || {}, b = fresh.state = fresh.state || {};
    if (!k || !a.wb) return;
    b.wb = b.wb && !Array.isArray(b.wb) ? b.wb : {}; b.wl = b.wl && !Array.isArray(b.wl) ? b.wl : {};
    Object.keys(b.wb).forEach(function (id) { if (b.wb[id][2] === k) { delete b.wb[id]; delete b.wl[id]; } });
    Object.keys(a.wb).forEach(function (id) { if (a.wb[id][2] === k) { b.wb[id] = a.wb[id]; if (a.wl && a.wl[id]) b.wl[id] = a.wl[id]; } });
  }
  /* somebody typing is never interrupted: what others changed is shown at the next pause */
  var TYPED = 0, waitR = 0;
  pageEl.addEventListener('keydown', function () { TYPED = Date.now(); }, true);
  function checkRemoteUpdate(force, quiet) {
    if (!CUR_JOB || IS_SAVING || (PH && PH.busy())) return;
    if (Date.now() - TYPED < 1500) { if (force) { clearTimeout(waitR); waitR = setTimeout(function () { checkRemoteUpdate(true, quiet); }, 1600); } return; }
    var EDITS0 = EDITS;
    api('GET', '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/version').then(function (v) {
      if (force || (v && v.version > CUR_JOB.version)) {
        api('GET', '/jobs/' + encodeURIComponent(CUR_JOB.id)).then(function (fresh) {
          if (IS_SAVING || (EDITS !== EDITS0 && !force)) return;
          if (Date.now() - TYPED < 1200 || CUR_JOB.id !== fresh.id) { if (force) checkRemoteUpdate(true, quiet); return; }
          // something here is not saved yet: that goes up first, so that drawing the page again never takes it away
          if (unsaved()) { saveNow().then(function () { setTimeout(function () { checkRemoteUpdate(true, quiet); }, 300); }); return; }
          return jobTpl(fresh).then(function () { if (IS_SAVING || (EDITS !== EDITS0 && !force)) return; if (unsaved()) { checkRemoteUpdate(true, quiet); return; } PREV_F = (CUR_JOB.fill && CUR_JOB.fill.f) || null; keepMine(CUR_JOB, fresh); CUR_JOB = fresh; known(fresh, true); REMOTE = true; renderWorkspace(true); if (!quiet && fresh.updated_by !== ME) toast('Updated by ' + fresh.updated_by); });
        });
      }
    }, function () {});
  }
  function startPoll() { stopPoll(); POLL_TIMER = setInterval(function () { checkRemoteUpdate(false); }, 4000); }
  function stopPoll() { clearInterval(POLL_TIMER); POLL_TIMER = 0; }
  $('#ws-refresh').addEventListener('click', function () { checkRemoteUpdate(true); });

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
      fetch(url, { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (txt) {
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
    arr.reduce(function (p, f) {
      return p.then(function () {
        var fd = new FormData(); fd.append('file', f);
        return api('POST', '/jobs/' + encodeURIComponent(CUR_JOB.id) + '/docs', fd).then(function (doc) { CUR_JOB.docs = CUR_JOB.docs || []; CUR_JOB.docs.unshift(doc); });
      });
    }, Promise.resolve()).then(function () { renderJobDocs(); toast('Uploaded ' + arr.length + ' file(s)'); }, function (e) { toast('Upload failed: ' + e.message); });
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
    if (!drOpen) {
      var r = $('#ws-docs-btn').getBoundingClientRect();
      $('#ws-docs-drawer').style.top = (r.bottom + 8) + 'px';
      $('#ws-docs-drawer').style.right = Math.max(12, window.innerWidth - r.right) + 'px';
      $('#ws-docs-drawer').hidden = false;
    }
    toast('Uploading pasted file…');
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
    WV.finish(toCard).then(function (r) {
      if (toCard) toast('Saved on the Deck card: ' + r.name); else saveBlob(r, wordName());
      $('#ws-status').textContent = toCard ? 'On the card' : 'Word file downloaded';
      var l = WV.apart(); if (l.length) openModal('Check these lines in the Word file', '<p>' + (l.length === 1 ? 'One line' : l.length + ' lines') + ' could not be matched with the Word file. Compare them before you send it:</p><ul>' + l.slice(0, 20).map(function (t) { return '<li>' + esc(t.slice(0, 220)) + '</li>'; }).join('') + '</ul>');
    }, function (e) { $('#ws-status').textContent = 'Not finished'; toast(e.message); });
  }
  function showChanges() {
    openModal('Changes written to the Word file', '<p class="st-sub">Saving what was typed…</p>', true);
    WV.changes().then(function (r) { $('#st-modal-body').innerHTML = (r.ok ? '' : '<p class="st-sub">The editor is still saving. Open this again in a few seconds for the last lines.</p>') + r.html; }, function (e) { $('#st-modal-body').innerHTML = '<p class="st-sub">' + esc(e.message) + '</p>'; });
  }
  function runExportWord() {
    if (WV && CUR_JOB) {
      // the job has its own Word file: once it is in step with the page, hand that one over
      WV.start(); $('#ws-status').textContent = 'Getting the Word file…';
      var id = CUR_JOB.id, n = 0, t = setInterval(function () {
        if (!CUR_JOB || CUR_JOB.id !== id || !WV.running()) { clearInterval(t); return; }
        if (WV.isReady()) { clearInterval(t); WV.sync().then(function () { finishWord(false); }); }
        else if (++n > 240 || WV.failed()) { clearInterval(t); $('#ws-status').textContent = 'Not finished'; toast(WV.failed() || 'The Word layer did not open in time. Try again.'); }
      }, 250);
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
      (WV && WV.isReady() && CUR_JOB.card_id ? '<button type="button" id="m-exp-card">Save Word file to the Deck card</button>' : '') +
      (WV && WV.isReady() ? '<button type="button" id="m-exp-log">See every change</button><button type="button" id="m-exp-new">Start again from the template…</button>' : '') +
      '<div class="mh">Offline Save File</div>' +
      '<button type="button" id="m-exp-save">Export Save (.save.json)</button>' +
      '<button type="button" id="m-imp-save">Load Save (.save.json)</button>';
    var r = this.getBoundingClientRect();
    m.style.left = Math.max(12, r.right - 220) + 'px'; m.style.top = (r.bottom + 6) + 'px'; m.hidden = false;
    $('#m-exp-word', m).addEventListener('click', function () { m.hidden = true; runExportWord(); });
    if ($('#m-exp-card', m)) $('#m-exp-card', m).addEventListener('click', function () { m.hidden = true; finishWord(true); });
    if ($('#m-exp-log', m)) $('#m-exp-log', m).addEventListener('click', function () { m.hidden = true; showChanges(); });
    if ($('#m-exp-new', m)) $('#m-exp-new', m).addEventListener('click', function () {
      m.hidden = true;
      if (confirm('Make this job’s Word file again from the firm’s template? Wording, values, pictures and marks shown in Strata carry over. Formatting and anything else added only in Word do not.')) WV.reset().catch(function (e) { toast(e.message); });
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
            CUR_JOB = u; known(u, true); REMOTE = true; renderWorkspace(false); toast('Save File loaded');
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
        p.classList.add('v-here'); setTimeout(function () { p.classList.remove('v-here'); }, 1300);
      }
    });
  }
  if (WORD_ON && window.StrataWordView) {
    WV = window.StrataWordView({
      $: $, $$: $$, page: pageEl, esc: esc, api: api, toast: toast,
      job: function () { return CUR_JOB; }, tpl: function () { return CUR_TPL; },
      scheduleSave: function () { FROM_WV = true; try { scheduleSave(); } finally { FROM_WV = false; } }, saveNow: saveNow,
      status: function (t) { if (!IS_SAVING && !(/^(Synced|Saved)$/.test(t) && unsaved())) $('#ws-status').textContent = t; },
      showHoverCard: function (v) { if (!isCardZooming()) { clearTimeout(cardHideT); showHoverCard(v); } }, closeCard: closeCard, scheduleCardHide: scheduleCardHide,
      closeMenus: function () { $('#st-menu').hidden = true; $('#ws-docs-drawer').hidden = true; },
      pristine: pristine, echo: echo, updateCounts: updateCounts, choices: choicesFor, copySection: copySectionRich,
      setFill: function (k, f) { CUR_JOB.fill = CUR_JOB.fill || {}; CUR_JOB.fill.f = CUR_JOB.fill.f && !Array.isArray(CUR_JOB.fill.f) ? CUR_JOB.fill.f : {}; CUR_JOB.fill.f[k] = f; NEW_F[k] = f; },
      photoRows: function (idOf) { return PH ? PH.rows(idOf) : []; },
      setAddress: function (a) { CUR_JOB.address = a; $('#ws-addr').value = a; },
      barFor: function (p) {
        var ik = itemKind(p); if (!ik && !cleanText(p.textContent || '')) return false;
        padd.hidden = !ik; pdel.hidden = !ik; pcopy._p = p; pcopy._ik = ik; pbar.hidden = false; return true;
      }
    });
    WV.warm(root.dataset.wordUrl || '');
    peek.innerHTML = LAYERS + '<span>Word View</span>'; peek.hidden = false;
    peek.addEventListener('click', function () { setView(!WV.active()); });
    fitWord(); window.addEventListener('resize', fitWord);
    if (window.ResizeObserver) { var ro = new ResizeObserver(fitWord); ro.observe(mainEl); ro.observe($('.ws-bar')); }
    window.StrataDebug = function () { return WV.debug(); };
  }

  // how much of the top the bar takes: it wraps onto two lines in a narrow window
  function barHeight() { var b = $('.ws-bar').getBoundingClientRect(); if (b.height) root.style.setProperty('--barh', Math.round(b.bottom - $('.st-main').getBoundingClientRect().top) + 'px'); }
  if (window.ResizeObserver) new ResizeObserver(barHeight).observe($('.ws-bar'));
  if (window.StrataExtract) window.StrataExtract.setBase((window.OC && OC.filePath ? OC.filePath('strata', 'js', 'vendor/') : '/custom_apps/strata/js/vendor/'));
  window.StrataObsDebug = function () { return PH && PH.debug(); };
  if (window.StrataPhotos) PH = window.StrataPhotos({
    drawMark: function (L, W, k) { return drawMark(L, W, k, (CUR_TPL && CUR_TPL.processed && CUR_TPL.processed.wordmap && CUR_TPL.processed.wordmap.gshape) || {}); },
    $: $, $$: $$, page: pageEl, root: root, esc: esc, api: api, base: API_BASE, toast: toast, clean: cleanText, text: function (p) { return window.StrataWord.pageText(p); },
    job: function () { return CUR_JOB; }, pushUndo: pushUndo, save: scheduleSave, redraw: function () { initFigures(pageEl); PH.render(); }, forget: function (ps) { if (WV) WV.forget(ps); }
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
      api('POST', '/admin/templates', fd).then(function () { toast('Processed Template uploaded'); loadAdminTemplates(); }, function (e) { toast(e.message); });
    });
    $('#adm-src-in').addEventListener('change', function () {
      var f = this.files && this.files[0]; this.value = ''; if (!f || !uploadTargetSlot) return;
      var fd = new FormData(); fd.append('file', f);
      api('POST', '/admin/templates/' + encodeURIComponent(uploadTargetSlot) + '/source', fd).then(function () { toast('Source Template (.docx) uploaded'); loadAdminTemplates(); }, function (e) { toast(e.message); });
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
      arr.reduce(function (p, f) { return p.then(function () { var fd = new FormData(); fd.append('file', f); return api('POST', '/admin/downloads', fd); }); }, Promise.resolve())
        .then(function () { toast('Uploaded ' + arr.length + ' file(s)'); loadAdminDownloads(); }, function (e) { toast(e.message); });
    });
  }

  function drawWord(p) {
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
      $('#adm-allow-all').checked = !!cfg.allow_all;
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
