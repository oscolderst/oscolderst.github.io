/* Featured offer pop-up: the offer marked "popup" in /data/offers.json (Admin → Offers → "Show as a pop-up")
 * opens once a day for each visitor, after the 18+ check. Not on the Offers page or in the admin panel.
 * When the giveaway pop-up is showing, it waits until that one is closed (two pop-ups never stack).
 * Add ?offerpopup=1 to any page to see it again straight away. */
(function(){
  if(/^\/(admin|overlay|offers)(\/|$)/.test(location.pathname)) return;
  var KEY = 'oscolderst_offer_popup', EVERY = 24 * 3600e3;
  var CLICK_API = 'https://oscolderst-games.oscolderst.workers.dev/click';
  function ls(k, v){ try{ if(v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); }catch(e){ return null; } }
  function ageOk(){ try{ return localStorage.getItem('oscolderst_age_ok') === 'true'; }catch(e){ return true; } }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function safeUrl(u){ u = String(u || ''); return /^(https?:\/\/|\/)/i.test(u) ? u : '#'; }
  function dayNum(d){ var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; }
  function live(o){ var t = new Date(), end = dayNum(o.ends); return end == null || end >= Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5; }
  function seenRecently(id){ var s = ls(KEY); return s && s.id === id && Date.now() - s.ts < EVERY; }
  var force = /[?&]offerpopup=1\b/.test(location.search);
  // a giveaway pop-up may still be on its way on this visit (a giveaway is open and wasn't shown in this tab yet)
  function giveawayMayCome(){
    var site = window.OSC_SITE;
    if(!site || !site.giveaway) return false;
    try{ return sessionStorage.getItem('oscolderst_gw_popup') !== String(site.giveaway.id); }catch(e){ return false; }
  }

  var pop = null;
  function close(){
    if(!pop) return;
    var el = pop; pop = null;
    el.classList.remove('is-open');
    setTimeout(function(){ el.remove(); }, 200);
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e){ if(e.key === 'Escape') close(); }
  function open(o){
    if(pop || document.querySelector('.gwm-modal')) return;
    ls(KEY, {id:o.id, ts:Date.now()});
    var glow = /^\d{1,3},\s*\d{1,3},\s*\d{1,3}$/.test(o.glow || '') ? o.glow : '255,182,72';
    // 3 boxes: the first two main rows (not the slot or "valid on") and always the minimum deposit when there is one
    var all = o.rows || [], minDep = all.filter(function(r){ return /min/i.test(r.label) && /dep/i.test(r.label); })[0];
    var main = all.filter(function(r){ return r !== minDep && !/^slot$/i.test(r.label) && !/valid/i.test(r.label); });
    var rows = minDep ? main.slice(0, 2).concat([minDep]) : main.slice(0, 3);
    pop = document.createElement('div');
    pop.className = 'gwm-modal ofp-modal';
    pop.innerHTML =
      '<div class="ofp-card" role="dialog" aria-modal="true" aria-label="' + esc(o.name) + ' offer" style="--glow:' + glow + '">' +
        '<button type="button" class="gwm-x ofp-x" aria-label="Close">&times;</button>' +
        '<div class="ofp-media"><img src="' + esc(safeUrl(o.image)) + '" alt="' + esc(o.name) + '"><span class="ofp-tag">🔥 Featured offer</span></div>' +
        '<div class="ofp-body">' +
          '<h2 class="ofp-name">' + esc(o.name) + '</h2>' +
          (o.tagline ? '<p class="ofp-tagline">' + esc(o.tagline) + '</p>' : '') +
          (rows.length ? '<div class="ofp-rows">' + rows.map(function(r){ return '<div><span>' + esc(r.label) + '</span><b>' + esc(r.value) + '</b></div>'; }).join('') + '</div>' : '') +
          (o.code ? '<p class="ofp-code">Code: <b>' + esc(o.code) + '</b></p>' : '') +
          '<a class="ofp-cta" href="' + esc(safeUrl(o.link)) + '" target="_blank" rel="noopener sponsored">CLAIM BONUS</a>' +
          '<div class="ofp-links"><a href="/reviews/' + esc(o.id) + '/">Read our review</a><a href="/offers/">All offers</a></div>' +
          '<p class="ofp-fine">' + esc(o.fine || '+18 · T&C Apply') + ' · Gamble responsibly</p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(pop);
    pop.addEventListener('click', function(e){ if(e.target === pop) close(); });
    pop.querySelector('.ofp-x').addEventListener('click', close);
    pop.querySelector('.ofp-cta').addEventListener('click', function(){
      if(location.hostname === 'oscolderst.com'){
        var body = JSON.stringify({offer:o.id});
        try{ if(!(navigator.sendBeacon && navigator.sendBeacon(CLICK_API, body))) fetch(CLICK_API, {method:'POST', body:body, keepalive:true, mode:'no-cors'}); }catch(e){}
      }
      setTimeout(close, 300);
    });
    pop.querySelectorAll('.ofp-links a').forEach(function(a){ a.addEventListener('click', close); });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(function(){ if(pop) pop.classList.add('is-open'); });
  }

  fetch('/data/offers.json', {cache:'no-cache'}).then(function(r){ return r.json(); }).then(function(d){
    var o = ((d && d.offers) || []).filter(function(x){ return x.popup && live(x); })[0];
    if(!o || (seenRecently(o.id) && !force)) return;
    if(new RegExp('^/reviews/' + o.id + '/?$').test(location.pathname)) return;     // already on its review page
    var tries = 0;
    (function wait(){
      if(!ageOk()){ if(++tries < 600) setTimeout(wait, 1000); return; }           // after the 18+ check
      // give the giveaway pop-up a few seconds to appear first, then show this one once no pop-up is open
      var started = Date.now(), quiet = 0;
      (function check(){
        if(pop) return;
        var other = document.querySelector('.gwm-modal');
        if(other){ quiet = 0; return setTimeout(check, 700); }                      // giveaway pop-up open: wait for it to close
        var waitedEnough = Date.now() - started > (giveawayMayCome() ? 6000 : 1200);
        if(waitedEnough && ++quiet >= 2) return open(o);
        setTimeout(check, 700);
      })();
    })();
  }).catch(function(){});
})();
