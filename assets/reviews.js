/* Casino review pages (/reviews/<id>/) and the list of reviews (/reviews/). Everything comes from /data/offers.json:
 * the offer card data (bonus, wager, payments…) plus the optional "review" part written in the admin panel
 * (rating, summary, pros, cons, licence, payout speed, support). */
(function(){
  var one = document.querySelector('[data-review]'), list = document.querySelector('[data-reviews]');
  if(!one && !list) return;
  var O = window.OSC_OFFERS || {};
  var CLICK_API = 'https://oscolderst-games.oscolderst.workers.dev/click';
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function safeUrl(u){ u = String(u || ''); return /^(https?:\/\/|\/)/i.test(u) ? u : '#'; }
  function stars(r){
    if(!r) return '';
    var h = '<span class="rv-stars" aria-label="' + r + ' out of 5">';
    for(var i = 1; i <= 5; i++) h += '<i class="' + (r >= i ? 'is-full' : r >= i - .5 ? 'is-half' : '') + '">★</i>';
    return h + '<b>' + r.toFixed(1) + '</b></span>';
  }
  function row(o, label){
    var re = new RegExp(label, 'i');
    var r = (o.rows || []).filter(function(x){ return re.test(x.label); })[0];
    return r ? r.value : '';
  }
  function count(a){
    a.addEventListener('click', function(){
      var id = a.getAttribute('data-offer');
      if(!id || location.hostname !== 'oscolderst.com') return;
      var body = JSON.stringify({offer:id});
      try{ if(navigator.sendBeacon && navigator.sendBeacon(CLICK_API, body)) return; }catch(e){}
      try{ fetch(CLICK_API, {method:'POST', body:body, keepalive:true, mode:'no-cors'}); }catch(e){}
    });
  }

  fetch('/data/offers.json', {cache:'no-cache'}).then(function(r){ return r.json(); }).then(function(d){
    var offers = (d && d.offers) || [];
    if(list) drawList(offers.filter(function(o){ return !O.live || O.live(o); }));
    if(one) drawOne(offers, one.getAttribute('data-review'));
  }).catch(function(){
    (one || list).insertAdjacentHTML('beforeend', '<p class="hub-muted">Couldn’t load this page. Please refresh.</p>');
  });

  function drawList(offers){
    list.removeAttribute('aria-busy');
    list.querySelector('.rv-grid').innerHTML = offers.map(function(o){
      var rv = o.review || {};
      return '<article class="rv-tile"><a class="rv-tile-img" href="/reviews/' + esc(o.id) + '/"><img src="' + esc(safeUrl(o.image)) + '" alt="' + esc(o.name) + '" loading="lazy"></a>' +
        '<div class="rv-tile-body"><h2><a href="/reviews/' + esc(o.id) + '/">' + esc(o.name) + '</a></h2>' + stars(rv.rating) +
        (o.tagline ? '<p>' + esc(o.tagline) + '</p>' : '') +
        '<div class="rv-tile-facts">' + [['Wager', row(o, 'wager')], ['Min. deposit', row(o, 'min')]].filter(function(x){ return x[1]; }).map(function(x){ return '<span>' + x[0] + ' <b>' + esc(x[1]) + '</b></span>'; }).join('') + '</div>' +
        '<div class="rv-tile-actions"><a class="hub-btn hub-btn--ghost" href="/reviews/' + esc(o.id) + '/">Read review</a><a class="hub-btn" href="' + esc(safeUrl(o.link)) + '" target="_blank" rel="noopener sponsored" data-offer="' + esc(o.id) + '">Claim bonus</a></div></div></article>';
    }).join('') || '<p class="hub-muted">No reviews yet.</p>';
    list.querySelectorAll('[data-offer]').forEach(count);
  }

  function drawOne(offers, id){
    var o = offers.filter(function(x){ return x.id === id; })[0];
    one.removeAttribute('aria-busy');
    if(!o || (O.live && !O.live(o))){
      one.insertAdjacentHTML('beforeend', '<div class="hub-card"><h2>This offer isn’t available any more</h2><p class="hub-muted">See the <a href="/offers/">current offers</a> or the <a href="/reviews/">other reviews</a>.</p></div>');
      return;
    }
    var rv = o.review || {}, pays = (o.payments || []).filter(function(k){ return O.PAYMENTS && O.PAYMENTS[k]; });
    var facts = (o.rows || []).map(function(r){ return [r.label, r.value]; });
    if(o.code) facts.push(['Bonus code', o.code]);
    [['Licence', rv.licence], ['Withdrawal time', rv.payout], ['Support', rv.support]].forEach(function(x){ if(x[1]) facts.push(x); });
    var h = '';
    h += '<nav class="sub-nav"><a href="/offers/">Offers</a><a href="/reviews/" class="is-on">Reviews</a><a href="/wagering-calculator/">Wagering calculator</a></nav>';
    h += '<header class="rv-hero"><img src="' + esc(safeUrl(o.image)) + '" alt="' + esc(o.name) + '"><div class="rv-hero-text">' +
      '<span class="rv-kicker">Casino review</span>' + stars(rv.rating) +
      (o.tagline ? '<p class="rv-tagline">' + esc(o.tagline) + '</p>' : '') +
      '<div class="rv-cta"><a class="hub-btn" href="' + esc(safeUrl(o.link)) + '" target="_blank" rel="noopener sponsored" data-offer="' + esc(o.id) + '">Claim the ' + esc(o.name) + ' bonus</a>' +
      (o.code ? '<span class="rv-code">Code <b>' + esc(o.code) + '</b></span>' : '') + '</div>' +
      (o.fine ? '<p class="rv-fine">' + esc(o.fine) + '</p>' : '') + '</div></header>';
    if(rv.summary) h += '<section class="hub-card rv-sec"><h2>Our take</h2>' + rv.summary.split(/\n{2,}/).map(function(p){ return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join('') + '</section>';
    if((rv.pros && rv.pros.length) || (rv.cons && rv.cons.length)){
      h += '<section class="rv-pc">' +
        (rv.pros && rv.pros.length ? '<div class="hub-card rv-pros"><h2>Pros</h2><ul>' + rv.pros.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
        (rv.cons && rv.cons.length ? '<div class="hub-card rv-cons"><h2>Cons</h2><ul>' + rv.cons.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') + '</section>';
    }
    if(facts.length) h += '<section class="hub-card rv-sec"><h2>The bonus at a glance</h2><dl class="rv-facts">' + facts.map(function(f){ return '<div><dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd></div>'; }).join('') + '</dl></section>';
    if(o.extra && o.extra.items && o.extra.items.length) h += '<section class="hub-card rv-sec"><h2>' + esc(o.extra.title || 'Terms to know') + '</h2><ul class="rv-terms">' +
      o.extra.items.map(function(it){ return '<li>' + (it.b ? '<b>' + esc(it.b) + '</b> ' : '') + esc(it.t) + '</li>'; }).join('') + '</ul></section>';
    if(pays.length) h += '<section class="hub-card rv-sec"><h2>Deposits and withdrawals</h2><div class="deal-pay-list rv-pays">' + pays.map(function(k){ return O.PAYMENTS[k].html; }).join('') + '</div>' +
      '<p class="hub-muted rv-small">' + esc(pays.map(function(k){ return O.PAYMENTS[k].name; }).join(', ')) + '.</p></section>';
    var wager = row(o, 'wager');
    h += '<section class="hub-card rv-sec"><h2>Before you claim</h2><ul class="rv-terms">' +
      (wager ? '<li>The bonus has a <b>' + esc(wager) + '</b> wagering requirement. Work out how much you’d have to bet with our <a href="/wagering-calculator/?offer=' + esc(o.id) + '">wagering calculator</a>.</li>' : '<li>Check the wagering requirement before you play: our <a href="/wagering-calculator/">wagering calculator</a> shows how much you’d have to bet.</li>') +
      '<li>Read the casino’s full terms: bonus rules, max bet with a bonus, excluded games and withdrawal limits can change.</li>' +
      '<li>18+ only. Only gamble with money you can afford to lose. Help: <a href="https://www.begambleaware.org/" target="_blank" rel="noopener">BeGambleAware.org</a>.</li></ul></section>';
    var others = offers.filter(function(x){ return x.id !== o.id && (!O.live || O.live(x)); }).slice(0, 6);
    if(others.length) h += '<section class="rv-others"><h2>Other casinos</h2><div class="rv-others-list">' + others.map(function(x){ return '<a href="/reviews/' + esc(x.id) + '/"><img src="' + esc(safeUrl(x.image)) + '" alt="" loading="lazy"><span>' + esc(x.name) + '</span></a>'; }).join('') + '</div></section>';
    one.insertAdjacentHTML('beforeend', h);
    var title = one.querySelector('.rv-h1'); if(title) one.querySelector('.rv-hero-text').insertBefore(title, one.querySelector('.rv-hero-text').children[1]);
    one.querySelectorAll('[data-offer]').forEach(count);
  }
})();
