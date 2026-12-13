/* "You redeemed…" pop-up. Redeeming happens on the StreamElements store (it opens in a new tab from our
 * Shop page). The Shop remembers the click; for the next 2 hours, while the visitor is on the site and logged
 * in with Twitch, this checks their redemptions and congratulates them with the redemption number, plus a
 * button that opens a Shop support ticket with that number already filled in. Loaded on every page by sidebar.js. */
(function(){
  if(window.OSC_REDEEM) return;
  window.OSC_REDEEM = true;
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var PENDING = 'oscolderst_shop_pending', SEEN = 'oscolderst_shop_seen', WATCH_MS = 2 * 3600e3, EVERY = 15000;
  var timer = null, busy = false, pop = null;

  function get(k){ try{ return JSON.parse(localStorage.getItem(k) || 'null'); }catch(e){ return null; } }
  function set(k, v){ try{ if(v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
  function session(){ var a = get('oscolderst_games'); return a && a.session; }
  function pending(){ var t = Number(get(PENDING)) || 0; return t && Date.now() - t < WATCH_MS ? t : 0; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function pname(){ return window.OSC_POINTS_NAME || 'points'; }

  function check(){
    clearTimeout(timer);
    var since = pending();
    if(!since){ set(PENDING, null); return; }
    if(!session() || document.hidden || busy || pop){ timer = setTimeout(check, EVERY); return; }
    busy = true;
    fetch(API + '/shop/redemptions', {headers:{Authorization:'Bearer ' + session()}}).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
      busy = false;
      var seen = get(SEEN) || [];
      var fresh = ((d && d.redemptions) || []).filter(function(x){ return x.ts >= since - 120000 && seen.indexOf(x.ref) === -1; });
      if(fresh.length){
        set(SEEN, fresh.map(function(x){ return x.ref; }).concat(seen).slice(0, 50));
        set(PENDING, null);
        show(fresh);
        return;
      }
      timer = setTimeout(check, EVERY);
    }).catch(function(){ busy = false; timer = setTimeout(check, EVERY); });
  }

  function close(){
    if(!pop) return;
    var el = pop; pop = null;
    el.classList.remove('is-open');
    setTimeout(function(){ el.remove(); }, 200);
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e){ if(e.key === 'Escape') close(); }
  function openTicket(r){
    close();
    if(window.OSC_SUPPORT) window.OSC_SUPPORT.newTicket('Shop / points', r);
  }
  function show(list){
    var r = list[0];
    pop = document.createElement('div');
    pop.className = 'gwm-modal rd-modal';
    pop.innerHTML =
      '<div class="gwm-card rd-card" role="dialog" aria-modal="true" aria-label="Shop redemption">' +
        '<button type="button" class="gwm-x" aria-label="Close">&times;</button>' +
        '<div class="gw-gift gwm-gift" aria-hidden="true">🛍️</div>' +
        '<h2 class="gwm-title">Congratulations!</h2>' +
        '<p class="rd-text">You redeemed <b>' + esc(r.item) + '</b>' + (r.cost ? ' for ' + fmt(r.cost) + ' ' + esc(pname()) : '') + '.</p>' +
        '<div class="rd-ref"><small>Redemption number</small><b>#' + esc(r.ref) + '</b></div>' +
        (list.length > 1 ? '<p class="rd-more">Also redeemed: ' + list.slice(1).map(function(x){ return esc(x.item) + ' (#' + esc(x.ref) + ')'; }).join(', ') + '</p>' : '') +
        '<p class="rd-text">To receive it, open a support ticket. The number is added to the ticket for you.</p>' +
        '<div class="gwm-action"><button type="button" class="gw-btn" data-ticket>Open a ticket</button></div>' +
        '<button type="button" class="rd-later">Later</button>' +
      '</div>';
    document.body.appendChild(pop);
    pop.addEventListener('click', function(e){ if(e.target === pop) close(); });
    pop.querySelector('.gwm-x').addEventListener('click', close);
    pop.querySelector('.rd-later').addEventListener('click', close);
    pop.querySelector('[data-ticket]').addEventListener('click', function(){ openTicket(r); });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(function(){ if(pop) pop.classList.add('is-open'); });
  }

  // the Shop page calls this right after a redemption made on the site
  window.OSC_REDEEM_SHOW = function(list){
    var seen = get(SEEN) || [];
    set(SEEN, list.map(function(x){ return x.ref; }).concat(seen).slice(0, 50));
    if(pop) close();
    show(list);
  };
  window.addEventListener('oscolderst:shop-pending', function(){ setTimeout(check, 4000); });
  document.addEventListener('visibilitychange', function(){ if(!document.hidden && pending()) check(); });
  window.addEventListener('focus', function(){ if(pending()) check(); });
  if(pending()) setTimeout(check, 1500);
})();
