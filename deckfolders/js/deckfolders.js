/* Deck Folders: adds a folder button to each Deck board and two entries to each card's menu. */
(function () {
  'use strict'
  var API = OC.generateUrl('/apps/deckfolders')
  var FOLDER = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z"/></svg>'
  var info = null, infoFor = null

  function call(method, url, body) {
    return fetch(API + url, {
      method: method,
      headers: { requesttoken: OC.requestToken, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {} }).then(function (j) {
        if (!r.ok) throw new Error(j.message || 'Something went wrong. Please try again.')
        return j
      })
    })
  }
  function say(text, bad) {
    var n = document.createElement('div')
    n.className = 'dkf-toast' + (bad ? ' dkf-bad' : '')
    n.setAttribute('role', 'status')
    n.textContent = text;
    (document.getElementById('dkf-dialog') || document.body).appendChild(n)
    setTimeout(function () { n.remove() }, bad ? 7000 : 3500)
  }
  function filesUrl(id) { return OC.generateUrl('/f/{id}', { id: id }) }
  function boardId() { var m = location.pathname.match(/\/apps\/deck\/board\/(\d+)/); return m ? m[1] : null }

  // ---- card menu ----
  function cardId(card) { return card && (card.id || (String(card.link || '').match(/card\/(\d+)/) || [])[1]) }
  function register() {
    if (!(window.OCA && OCA.Deck && OCA.Deck.registerCardAction)) return false
    OCA.Deck.registerCardAction({
      label: 'Download all attachments', icon: 'icon-download',
      callback: function (card) {
        var id = cardId(card)
        call('GET', '/card/' + id).then(function (c) {
          if (!c.attachments) return say('This card has no attachments.', true)
          var a = document.createElement('a')
          a.href = API + '/card/' + id + '/zip'; a.download = ''
          document.body.appendChild(a); a.click(); a.remove()
        }).catch(function (e) { say(e.message, true) })
      }
    })
    OCA.Deck.registerCardAction({
      label: 'Open card folder', icon: 'icon-folder',
      callback: function (card) {
        var w = window.open('', '_blank')
        call('GET', '/card/' + cardId(card)).then(function (c) {
          if (!c.folder) { if (w) w.close(); return say(c.folder_id ? 'This card\'s folder is not shared with you.' : 'This board has no folder yet. Use the folder button at the top of the board.', true) }
          if (w) w.location = filesUrl(c.folder_id); else location.href = filesUrl(c.folder_id)
        }).catch(function (e) { if (w) w.close(); say(e.message, true) })
      }
    })
    return true
  }
  var tries = 0
  var wait = setInterval(function () { if (register() || ++tries > 100) clearInterval(wait) }, 100)

  // ---- board button ----
  function place() {
    var id = boardId()
    var bar = document.querySelector('.board-actions')
    var btn = document.getElementById('dkf-btn')
    if (!id || !bar) { if (btn) btn.remove(); return }
    if (!btn || !bar.contains(btn)) {
      if (btn) btn.remove()
      btn = document.createElement('button')
      btn.id = 'dkf-btn'; btn.type = 'button'
      btn.innerHTML = FOLDER
      btn.addEventListener('click', open)
      bar.insertBefore(btn, bar.firstChild)
      paint()
    }
    if (infoFor !== id) {
      infoFor = id; info = null; paint()
      call('GET', '/board/' + id).then(function (r) { if (infoFor === id) { info = r; paint() } }).catch(function () {})
    }
  }
  function paint() {
    var btn = document.getElementById('dkf-btn')
    if (!btn) return
    var on = !!(info && info.connected)
    btn.classList.toggle('dkf-on', on)
    btn.title = on ? 'Board folder: ' + (info.folder || 'not shared with you') : 'Save this board to a folder'
    btn.setAttribute('aria-label', btn.title)
  }
  var queued = false
  new MutationObserver(function () {
    if (queued) return
    queued = true
    requestAnimationFrame(function () { queued = false; place() })
  }).observe(document.documentElement, { childList: true, subtree: true })
  place()

  // ---- dialog ----
  function close() { var d = document.getElementById('dkf-dialog'); if (d) d.remove() }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n }
  function button(text, cls, on) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', on); return b }

  function open() {
    var id = boardId()
    call('GET', '/board/' + id).then(function (r) { info = r; infoFor = id; paint(); draw(id) }).catch(function (e) { say(e.message, true) })
  }
  function draw(id, busy) {
    close()
    var d = el('dialog'); d.id = 'dkf-dialog'; d.setAttribute('aria-labelledby', 'dkf-title')
    var h = el('h2', null, 'Board folder'); h.id = 'dkf-title'; d.appendChild(h)
    if (info.connected) {
      d.appendChild(el('p', null, 'This board and its cards are saved in:'))
      d.appendChild(el('p', 'dkf-path', info.folder || 'A folder that is not shared with you'))
    } else {
      d.appendChild(el('p', null, 'Pick a folder. This board gets its own folder inside it, and every card gets a subfolder with its attachments and description.'))
    }
    if (busy) d.appendChild(el('p', 'dkf-busy', 'Saving the cards to the folder…'))
    if (info.connected && info.can_change && info.is_admin) {
      var l = el('label', 'dkf-check'), c = el('input'); c.type = 'checkbox'; c.checked = info.is_default
      c.addEventListener('change', function () {
        call('PUT', '/board/' + id, { forNewBoards: c.checked }).then(function (r) { info = r; say(c.checked ? 'New boards will be saved here too' : 'New boards will no longer be saved automatically') }).catch(function (e) { c.checked = !c.checked; say(e.message, true) })
      })
      l.appendChild(c); l.appendChild(document.createTextNode(' Also save every new board here')); d.appendChild(l)
    }
    var row = el('div', 'dkf-row')
    if (info.connected && info.can_change) {
      row.appendChild(button('Stop saving', 'dkf-quiet', function () { stop(id, d) }))
    }
    row.appendChild(el('span', 'dkf-gap'))
    row.appendChild(button('Close', null, close))
    if (info.connected && info.folder) row.appendChild(button('Open folder', null, function () { window.open(filesUrl(info.folder_id), '_blank') }))
    if (info.can_change) row.appendChild(button(info.connected ? 'Move to another folder' : 'Pick a folder', 'primary', function () { close(); pick(id) }))
    else if (!info.connected) d.appendChild(el('p', 'dkf-note', 'Ask someone who can manage this board to pick its folder.'))
    if (busy) Array.prototype.forEach.call(row.querySelectorAll('button'), function (b) { b.disabled = true })
    d.appendChild(row)
    d.addEventListener('close', close)
    d.addEventListener('click', function (e) { if (e.target === d) close() })
    document.body.appendChild(d); d.showModal()
  }
  function stop(id, d) {
    var row = d.querySelector('.dkf-row'); row.textContent = ''
    row.appendChild(el('span', 'dkf-ask', 'Stop saving this board? The folder and files stay where they are.'))
    row.appendChild(button('Cancel', null, function () { draw(id) }))
    row.appendChild(button('Stop saving', 'primary', function () {
      call('DELETE', '/board/' + id).then(function (r) { info = r; paint(); close(); say('Stopped. Your files are still in the folder.') }).catch(function (e) { say(e.message, true) })
    }))
  }
  function pick(id) {
    OC.dialogs.filepicker('Pick the folder for this board', function (path) {
      if (Array.isArray(path)) path = path[0]
      draw(id, true)
      call('PUT', '/board/' + id, { path: path || '/' }).then(function (r) {
        info = r; paint(); draw(id)
        var x = r.result || {}
        say(x.errors ? 'Saved, but ' + x.errors + ' card(s) had a problem. They will be tried again shortly.' : 'Saved ' + x.cards + ' card' + (x.cards === 1 ? '' : 's') + ' to the folder', !!x.errors)
      }).catch(function (e) { draw(id); say(e.message, true) })
    }, false, ['httpd/unix-directory'], true, OC.dialogs.FILEPICKER_TYPE_CHOOSE)
  }
})()
