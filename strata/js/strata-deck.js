/* "Open in Strata" in Deck's card menu. */
(function () {
  'use strict';
  var tries = 0, wait = setInterval(function () {
    if (!(window.OCA && OCA.Deck && OCA.Deck.registerCardAction)) { if (++tries > 100) clearInterval(wait); return; }
    clearInterval(wait);
    OCA.Deck.registerCardAction({
      label: 'Open in Strata', icon: 'icon-external',
      callback: function (card) {
        var id = card.id || (String(card.link || '').match(/card\/(\d+)/) || [])[1];
        window.open(OC.generateUrl('/apps/strata/') + '?card=' + encodeURIComponent(id), '_blank');
      }
    });
  }, 100);
})();
