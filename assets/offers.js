/* Offer cards. The cards are drawn from /data/offers.json (edited in the admin panel at /admin/).
 * The "+" button opens the extra terms, the code pill copies the code, and each "Claim" click
 * is counted (anonymously, no cookies) so we can see which offers people use. */
(function(){
  var CLICK_API = 'https://oscolderst-games.oscolderst.workers.dev/click';

  var ICONS = {
    gift:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M20 12v8H4v-8\"/><path d=\"M2 8h20v4H2z\"/><path d=\"M12 20V8\"/><path d=\"M12 8H8a2 2 0 1 1 2-3c1 1 2 3 2 3zM12 8h4a2 2 0 1 0-2-3c-1 1-2 3-2 3z\"/></svg>",
    spins:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M20 12a8 8 0 1 1-2.3-5.6\"/><path d=\"M20 4v4h-4\"/><circle cx=\"12\" cy=\"12\" r=\"2.5\"/></svg>",
    ball:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7l4 3-1.5 4.5h-5L8 10z\"/><path d=\"M12 3v4M21 10l-5 0M18 19l-3.5-4.5M6 19l3.5-4.5M3 10h5\"/></svg>",
    card:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M7 9v6M17 9v6\"/></svg>",
    repeat:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M17 2l3 3-3 3\"/><path d=\"M4 11V9a4 4 0 0 1 4-4h12\"/><path d=\"M7 22l-3-3 3-3\"/><path d=\"M20 13v2a4 4 0 0 1-4 4H4\"/></svg>",
    slot:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"2\" y=\"7\" width=\"20\" height=\"11\" rx=\"4\"/><path d=\"M7 11v3M5.5 12.5h3\"/><circle cx=\"16\" cy=\"11.5\" r=\".8\"/><circle cx=\"18\" cy=\"13.5\" r=\".8\"/></svg>",
    clock:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>",
    calendar:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M16 3v4M8 3v4M3 10h18\"/></svg>",
    layers:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3l9 5-9 5-9-5z\"/><path d=\"M3 13l9 5 9-5\"/></svg>",
    users:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M19 8v6M22 11h-6\"/></svg>",
    percent:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M19 5 5 19\"/><circle cx=\"6.5\" cy=\"6.5\" r=\"2.5\"/><circle cx=\"17.5\" cy=\"17.5\" r=\"2.5\"/></svg>",
    star:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 2l2.6 6.6L21 10l-5 4.4L17.4 21 12 17.6 6.6 21 8 14.4 3 10l6.4-1.4z\"/></svg>",
    cash:"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"2\" y=\"6\" width=\"20\" height=\"12\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"2.5\"/><path d=\"M6 12h.01M18 12h.01\"/></svg>"
  };
  var ICON_NAMES = {"gift": "Gift (bonus)", "spins": "Spins", "ball": "Ball (sports / free bets)", "card": "Card (deposit)", "layers": "Layers (several deposits)", "repeat": "Repeat (wager)", "slot": "Slot", "clock": "Clock", "calendar": "Calendar", "users": "Users", "percent": "Percent", "star": "Star", "cash": "Cash"};
  var PAYMENTS = {
    visa:{name:"Visa", html:"<span class=\"pm pm-visa\" title=\"Visa\">VISA</span>"},
    mastercard:{name:"Mastercard", html:"<span class=\"pm\" title=\"Mastercard\"><svg viewBox=\"0 0 30 18\" aria-hidden=\"true\"><circle cx=\"11\" cy=\"9\" r=\"7.5\" fill=\"#eb001b\"/><circle cx=\"19\" cy=\"9\" r=\"7.5\" fill=\"#f79e1b\" fill-opacity=\".9\"/></svg></span>"},
    applepay:{name:"Apple Pay", html:"<span class=\"pm\" title=\"Apple Pay\">Apple&nbsp;Pay</span>"},
    googlepay:{name:"Google Pay", html:"<span class=\"pm\" title=\"Google Pay\">G&nbsp;Pay</span>"},
    skrill:{name:"Skrill", html:"<span class=\"pm pm-skrill\" title=\"Skrill\">Skrill</span>"},
    neteller:{name:"Neteller", html:"<span class=\"pm pm-neteller\" title=\"Neteller\">NETELLER</span>"},
    paysafecard:{name:"Paysafecard", html:"<span class=\"pm\" title=\"Paysafecard\">paysafecard</span>"},
    mbway:{name:"MB WAY", html:"<span class=\"pm pm-mbway\" title=\"MB WAY\"><img src=\"/assets/img/mbway.webp\" alt=\"MB WAY\" width=\"125\" height=\"64\"></span>"},
    multibanco:{name:"Multibanco", html:"<span class=\"pm\" title=\"Multibanco\">Multibanco</span>"},
    bank:{name:"Bank transfer", html:"<span class=\"pm\" title=\"Bank transfer\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 10l9-6 9 6\"/><path d=\"M5 10v8M9.5 10v8M14.5 10v8M19 10v8\"/><path d=\"M3 20h18\"/></svg>Bank</span>"},
    revolut:{name:"Revolut", html:"<span class=\"pm\" title=\"Revolut\">Revolut</span>"},
    n26:{name:"N26", html:"<span class=\"pm\" title=\"N26\">N26</span>"},
    wise:{name:"Wise", html:"<span class=\"pm\" title=\"Wise\">Wise</span>"},
    payshop:{name:"Payshop", html:"<span class=\"pm\" title=\"Payshop\">Payshop</span>"},
    btc:{name:"Bitcoin", html:"<span class=\"pm pm-coin\" title=\"Bitcoin\"><i style=\"background:#f7931a\">&#8383;</i>BTC</span>"},
    eth:{name:"Ethereum", html:"<span class=\"pm pm-coin\" title=\"Ethereum\"><i style=\"background:#627eea\">&#926;</i>ETH</span>"},
    usdt:{name:"Tether (USDT)", html:"<span class=\"pm pm-coin\" title=\"Tether (USDT)\"><i style=\"background:#26a17b\">&#8366;</i>USDT</span>"},
    usdc:{name:"USD Coin (USDC)", html:"<span class=\"pm pm-coin\" title=\"USD Coin (USDC)\"><i style=\"background:#2775ca\">$</i>USDC</span>"},
    ltc:{name:"Litecoin", html:"<span class=\"pm pm-coin\" title=\"Litecoin\"><i style=\"background:#345d9d\">&#321;</i>LTC</span>"},
    sol:{name:"Solana", html:"<span class=\"pm pm-coin\" title=\"Solana\"><i style=\"background:#9945ff\">&#8801;</i>SOL</span>"},
    bnb:{name:"BNB", html:"<span class=\"pm pm-coin\" title=\"BNB\"><i style=\"background:#f3ba2f;color:#1a1206\">&#9670;</i>BNB</span>"},
    trx:{name:"TRON (TRX)", html:"<span class=\"pm pm-coin\" title=\"TRON (TRX)\"><i style=\"background:#ef0027\">&#9650;</i>TRX</span>"},
    xrp:{name:"XRP", html:"<span class=\"pm pm-coin\" title=\"XRP\"><i style=\"background:#2a2f35\">&#10005;</i>XRP</span>"},
    doge:{name:"Dogecoin", html:"<span class=\"pm pm-coin\" title=\"Dogecoin\"><i style=\"background:#c2a633\">&#208;</i>DOGE</span>"},
    bch:{name:"Bitcoin Cash", html:"<span class=\"pm pm-coin\" title=\"Bitcoin Cash\"><i style=\"background:#0ac18e\">&#8383;</i>BCH</span>"},
    paypal:{name:"PayPal", html:"<span class=\"pm pm-paypal\" title=\"PayPal\"><b>Pay</b>Pal</span>"}
  };
  var PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  var COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function safeUrl(u){ u = String(u || ''); return /^(https?:\/\/|\/)/i.test(u) ? u : '#'; }

  // Dates are "YYYY-MM-DD" (set in the admin panel). "added" puts a NEW badge for 14 days; "ends" is the last day
  // the offer is shown, with an "Ends in…" badge during its last 7 days.
  function dayNum(d){ var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; }
  function todayNum(){ var t = new Date(); return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5; }
  function badges(o){
    var t = todayNum(), out = [], add = dayNum(o.added), end = dayNum(o.ends);
    if(o.badge) out.push('<span class="deal-badge">' + esc(o.badge) + '</span>');
    else if(add != null && t - add >= 0 && t - add < 14) out.push('<span class="deal-badge">NEW</span>');
    if(end != null && end - t >= 0 && end - t < 7){
      var left = end - t;
      out.push('<span class="deal-badge deal-badge--ends">' + (left === 0 ? 'LAST DAY' : 'ENDS IN ' + left + (left === 1 ? ' DAY' : ' DAYS')) + '</span>');
    }
    return out.join('');
  }
  function live(o){ var end = dayNum(o.ends); return end == null || end >= todayNum(); }

  function cardHtml(o){
    var id = esc(o.id || 'offer');
    var glow = o.glow && /^\d{1,3},\s*\d{1,3},\s*\d{1,3}$/.test(o.glow);
    var h = '<article class="deal' + (glow ? ' deal--glow' : '') + '"' + (glow ? ' style="--glow:' + esc(o.glow) + '"' : '') + ' data-offer="' + id + '">';
    h += '<div class="deal-media"><img src="' + esc(safeUrl(o.image)) + '" alt="' + esc(o.name) + '" loading="lazy">' +
      '<div class="deal-badges">' + badges(o) + '</div>' +
      '<div class="deal-head"><h3 class="deal-name">' + esc(o.name) + '</h3>' + (o.tagline ? '<p class="deal-tagline">' + esc(o.tagline) + '</p>' : '') + '</div></div>';
    h += '<div class="deal-body"><div class="deal-top"><div><span class="deal-label">' + esc(o.bigLabel) + '</span><span class="deal-big">' + esc(o.big) + '</span></div>' +
      '<div class="deal-code"><span class="deal-label">Code</span>' +
      (o.code ? '<span class="deal-code-pill" data-copy="' + esc(o.code) + '" role="button" tabindex="0" title="Copy code">' + esc(o.code) + '</span>' : '<span class="deal-code-pill is-none">Not needed</span>') +
      '</div></div>';
    if(o.rows && o.rows.length){
      h += '<ul class="deal-rows">' + o.rows.map(function(r){
        return '<li>' + (ICONS[r.icon] || ICONS.gift) + '<span class="deal-row-label">' + esc(r.label) + '</span><span class="deal-row-line"></span><b' + (r.free ? ' class="is-free"' : '') + '>' + esc(r.value) + '</b></li>';
      }).join('') + '</ul>';
    }
    var pays = (o.payments || []).filter(function(k){ return PAYMENTS[k]; });
    if(pays.length){
      h += '<div class="deal-pay" aria-label="Deposit and withdrawal methods: ' + esc(pays.map(function(k){ return PAYMENTS[k].name; }).join(', ')) + '"><span class="deal-pay-label">Deposit &amp; withdrawal</span><div class="deal-pay-list">' +
        pays.map(function(k){ return PAYMENTS[k].html; }).join('') + '</div></div>';
    }
    var extra = o.extra && o.extra.items && o.extra.items.length;
    h += '<div class="deal-actions"><a class="deal-cta" href="' + esc(safeUrl(o.link)) + '" target="_blank" rel="noopener sponsored">CLAIM BONUS</a>' +
      (extra ? '<button class="deal-more" type="button" aria-expanded="false" aria-controls="deal-extra-' + id + '" aria-label="' + esc((o.extra.title || 'More') + ' details') + '">' + PLUS + '</button>' : '') + '</div>';
    if(extra){
      h += '<div class="deal-extra" id="deal-extra-' + id + '" hidden>' + (o.extra.title ? '<div class="deal-extra-title">' + esc(o.extra.title) + '</div>' : '') + '<ul>' +
        o.extra.items.map(function(it){ return '<li>' + (it.b ? '<b>' + esc(it.b) + '</b> ' : '') + esc(it.t) + '</li>'; }).join('') + '</ul></div>';
    }
    if(o.id) h += '<a class="deal-review" href="/reviews/' + id + '/">Read our ' + esc(o.name) + ' review →</a>';
    if(o.fine) h += '<p class="deal-fine">' + esc(o.fine) + '</p>';
    return h + '</div></article>';
  }

  function wire(root){
    root.querySelectorAll('.deal-more').forEach(function(btn){
      btn.addEventListener('click', function(){
        var panel = document.getElementById(btn.getAttribute('aria-controls'));
        var open = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.setAttribute('aria-label', open ? 'Fewer details' : 'More details');
        if(panel) panel.hidden = !open;
      });
    });
    root.querySelectorAll('.deal-code-pill[data-copy]').forEach(function(pill){
      var code = pill.getAttribute('data-copy');
      pill.innerHTML = '<span class="code-text"></span>' + COPY_ICON;
      var text = pill.querySelector('.code-text');
      text.textContent = code;
      function copy(){
        function done(){
          text.textContent = 'Copied!';
          pill.classList.add('is-copied');
          setTimeout(function(){ text.textContent = code; pill.classList.remove('is-copied'); }, 1500);
        }
        if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, function(){});
      }
      pill.addEventListener('click', copy);
      pill.addEventListener('keydown', function(e){ if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); copy(); } });
    });
    root.querySelectorAll('.deal-cta').forEach(function(a){
      a.addEventListener('click', function(){
        var card = a.closest('[data-offer]');
        if(!card || !CLICK_API || location.hostname !== 'oscolderst.com') return;
        var body = JSON.stringify({offer:card.getAttribute('data-offer')});
        try{ if(navigator.sendBeacon && navigator.sendBeacon(CLICK_API, body)) return; }catch(e){}
        try{ fetch(CLICK_API, {method:'POST', body:body, keepalive:true, mode:'no-cors'}); }catch(e){}
      });
    });
  }

  function render(target, offers, all){
    target.innerHTML = (all ? offers : offers.filter(live)).map(cardHtml).join('');
    target.removeAttribute('aria-busy');
    wire(target);
  }

  // Shared with the admin panel (live preview uses the exact same card markup).
  window.OSC_OFFERS = {ICONS:ICONS, ICON_NAMES:ICON_NAMES, PAYMENTS:PAYMENTS, cardHtml:cardHtml, render:render, live:live, wire:wire};

  var rows = document.querySelectorAll('[data-offers]');
  if(!rows.length) return;
  fetch('/data/offers.json', {cache:'no-cache'}).then(function(r){ if(!r.ok) throw new Error('http'); return r.json(); })
    .then(function(d){ rows.forEach(function(t){ render(t, (d && d.offers) || []); }); })
    .catch(function(){ rows.forEach(function(t){ t.removeAttribute('aria-busy'); t.innerHTML = '<p class="deal-error">Offers could not be loaded. Please refresh the page.</p>'; }); });
})();
