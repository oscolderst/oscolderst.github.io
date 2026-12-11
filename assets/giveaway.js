/* Giveaways on the site (started and drawn in the admin panel; viewers enter with their Twitch login,
 * free, one entry each). Loaded on every page by sidebar.js:
 *  - [data-giveaway]       the current giveaway card (top of the Home page)
 *  - [data-giveaway-page]  the Giveaways page: current giveaway + past winners
 *  - a pop-up on every page while a giveaway is open (once per visit, not for people already in it) */
(function(){
  if(window.OSC_GIVEAWAY) return;
  window.OSC_GIVEAWAY = true;
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var cards = document.querySelectorAll('[data-giveaway]'), page = document.querySelector('[data-giveaway-page]');
  var g = null, past = [], busy = false, msg = '', okMsg = '', timer = null, loaded = false, qty = 1;
  var onPage = !!page, isAdmin = /^\/admin\//.test(location.pathname);

  function session(){ try{ var a = JSON.parse(localStorage.getItem('oscolderst_games') || 'null'); return a && a.session; }catch(e){ return null; } }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function left(ms){
    var m = Math.max(1, Math.ceil(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + (m % 60) + 'm' : m + ' min';
  }
  function pname(){ return window.OSC_POINTS_NAME || 'points'; }
  function paid(){ return g && g.price > 0; }
  function day(ts){ var d = new Date(ts); return d.getDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()] + ' ' + d.getFullYear(); }
  function call(method, path, body){
    var s = session(), headers = {};
    if(s) headers.Authorization = 'Bearer ' + s;
    if(body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, {method:method, headers:headers, body:body ? JSON.stringify(body) : undefined}).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(d){ d._status = r.status; return d; });
    });
  }

  /* ---------- data ---------- */
  function load(){
    if(page) return call('GET', '/giveaways').then(function(d){ g = d.current || null; past = d.past || []; loaded = true; render(); return g; }).catch(function(){ loaded = true; render(); });
    return call('GET', '/giveaway').then(function(d){ g = d.giveaway || null; loaded = true; render(); return g; }).catch(function(){});
  }
  function enter(){
    if(busy) return;
    if(!session()){ if(window.OSC_LOGIN) window.OSC_LOGIN(); return; }
    busy = true; msg = ''; okMsg = ''; render();
    var n = qty;
    call('POST', '/giveaway/enter', paid() ? {tickets:n} : null).then(function(d){
      busy = false;
      if(d._status === 401){ try{ localStorage.removeItem('oscolderst_games'); }catch(e){} msg = 'Your login expired: log in again to enter.'; }
      else if(d.error === 'banned') msg = 'Your account can’t enter giveaways right now.';
      else if(d.error === 'giveaway_closed') msg = 'Entries just closed.';
      else if(d.error === 'not_enough_points') msg = 'Not enough ' + pname() + ': ' + fmt(n) + (n === 1 ? ' ticket costs ' : ' tickets cost ') + fmt(n * g.price) + ' and you have ' + fmt(d.balance) + '.';
      else if(d.error === 'busy') msg = 'Still processing your last purchase, try again in a second.';
      else if(d._status !== 200) msg = 'Something went wrong, try again.';
      if(d.giveaway) g = d.giveaway;
      if(d._status === 200 && d.bought){
        okMsg = '✓ +' + fmt(d.bought) + (d.bought === 1 ? ' ticket' : ' tickets') + ' for ' + fmt(d.cost) + ' ' + pname() + '. Good luck!';
        try{ window.dispatchEvent(new CustomEvent('oscolderst:points', {detail:{balance:d.balance}})); }catch(e){}
      }
      render();
    }).catch(function(){ busy = false; msg = 'Something went wrong, try again.'; render(); });
  }

  /* ---------- the card ---------- */
  function buyHtml(){
    if(!session()) return '<button class="gw-btn is-login" type="button" data-enter>Log in with Twitch to get tickets</button>';
    return '<div class="gw-buy">' +
      '<div class="gw-qty"><button type="button" data-q="-1" aria-label="One less">−</button>' +
        '<input type="number" inputmode="numeric" min="1" max="1000000" value="' + qty + '" data-qty aria-label="Tickets">' +
        '<button type="button" data-q="1" aria-label="One more">+</button></div>' +
      '<div class="gw-chips">' + [1, 5, 10, 25, 50].map(function(n){ return '<button type="button" data-set="' + n + '"' + (n === qty ? ' class="is-on"' : '') + '>' + n + '</button>'; }).join('') + '</div>' +
      '<button class="gw-btn" type="button" data-enter' + (busy ? ' disabled' : '') + '>' + buyLabel() + '</button>' +
    '</div>';
  }
  function buyLabel(){ return busy ? 'Buying…' : 'Get ' + fmt(qty) + (qty === 1 ? ' ticket' : ' tickets') + ' · ' + fmt(qty * g.price) + ' ' + pname(); }
  function actionHtml(){
    if(g.status === 'open' && paid()) return buyHtml();
    if(g.status === 'open'){
      if(g.entered) return '<button class="gw-btn is-in" type="button" disabled>✓ You’re in!</button>';
      if(session()) return '<button class="gw-btn" type="button" data-enter' + (busy ? ' disabled' : '') + '>' + (busy ? 'Entering…' : 'Enter giveaway') + '</button>';
      return '<button class="gw-btn is-login" type="button" data-enter>Log in with Twitch to enter</button>';
    }
    if(g.status === 'closed') return '<span class="gw-wait">Winner soon…' + (g.entered ? ' You’re in the draw!' : '') + '</span>';
    return '<div class="gw-winner"><small>Winner</small><b>🏆 ' + esc(g.winner) + '</b></div>';
  }
  function metaText(){
    var meta = paid() ? [fmt(g.entries) + (g.entries === 1 ? ' player' : ' players'), fmt(g.tickets) + (g.tickets === 1 ? ' ticket' : ' tickets')]
                      : [fmt(g.entries) + (g.entries === 1 ? ' entry' : ' entries')];
    if(g.status === 'open' && g.ends && g.ends > Date.now()) meta.push('closes in ' + left(g.ends - Date.now()));
    return meta.join(' · ');
  }
  function statusHtml(){
    if(g.status === 'open') return '<span class="gw-pill is-open"><i></i>Open</span>';
    if(g.status === 'closed') return '<span class="gw-pill">Entries closed</span>';
    return '<span class="gw-pill is-drawn">Winner drawn</span>';
  }
  function paidInfo(){
    if(!paid()) return '';
    var mine = g.myTickets ? '<p class="gw-mine">🎟️ You have <b>' + fmt(g.myTickets) + (g.myTickets === 1 ? ' ticket' : ' tickets') + '</b>' +
      (g.tickets ? ' · ' + chance(g.myTickets, g.tickets) + ' chance to win' : '') + '</p>' : '';
    return '<p class="gw-price">🎟️ <b>' + fmt(g.price) + ' ' + esc(pname()) + '</b> per ticket · buy as many as you want, every ticket is one more chance</p>' + mine;
  }
  function chance(a, b){ var p = a / b * 100; return (p >= 10 ? Math.round(p) : p >= 1 ? p.toFixed(1) : p.toFixed(2)) + '%'; }
  function cardHtml(){
    return '<div class="gw-card' + (g.won ? ' is-won' : '') + '">' +
      '<div class="gw-gift" aria-hidden="true">🎁</div>' +
      '<div class="gw-body">' +
        '<div class="gw-top"><span class="gw-tag">Giveaway</span>' + statusHtml() + '</div>' +
        '<h2 class="gw-title">' + esc(g.title) + '</h2>' +
        (g.prize ? '<p class="gw-prize">Prize: <b>' + esc(g.prize) + '</b></p>' : '') +
        '<p class="gw-meta">' + esc(metaText()) + '</p>' +
        paidInfo() +
        (okMsg ? '<p class="gw-ok">' + esc(okMsg) + '</p>' : '') +
        (g.won ? '<p class="gw-you">🎉 That’s you! Open a support ticket (chat button, bottom right) to claim your prize.</p>' : '') +
        (msg ? '<p class="gw-msg">' + esc(msg) + '</p>' : '') +
      '</div>' +
      '<div class="gw-action">' + actionHtml() + '</div>' +
    '</div>';
  }
  function wire(root){
    var b = root.querySelector('[data-enter]'); if(b) b.addEventListener('click', enter);
    var input = root.querySelector('[data-qty]');
    if(!input) return;
    var setQty = function(n, fromInput){
      qty = Math.max(1, Math.min(1000000, Math.floor(Number(n) || 1)));
      document.querySelectorAll('[data-qty]').forEach(function(i){ if(!(fromInput && i === input)) i.value = qty; });
      document.querySelectorAll('.gw-chips button').forEach(function(c){ c.classList.toggle('is-on', Number(c.getAttribute('data-set')) === qty); });
      document.querySelectorAll('.gw-buy [data-enter]').forEach(function(x){ x.textContent = buyLabel(); });
    };
    root.querySelectorAll('[data-q]').forEach(function(x){ x.addEventListener('click', function(){ setQty(qty + Number(x.getAttribute('data-q'))); }); });
    root.querySelectorAll('[data-set]').forEach(function(x){ x.addEventListener('click', function(){ setQty(x.getAttribute('data-set')); }); });
    input.addEventListener('input', function(){ if(input.value !== '') setQty(input.value, true); });
    input.addEventListener('blur', function(){ input.value = qty; });
    input.addEventListener('keydown', function(e){ if(e.key === 'Enter') enter(); });
  }

  function render(){
    clearTimeout(timer);
    if(g && g.status === 'open' && g.ends){
      var ms = g.ends - Date.now();
      timer = ms <= 0 ? setTimeout(load, 1500) : setTimeout(render, Math.min(ms + 500, 30000));
    }
    var typing = document.activeElement && document.activeElement.hasAttribute && document.activeElement.hasAttribute('data-qty');
    cards.forEach(function(box){
      if(!g){ box.hidden = true; box.innerHTML = ''; return; }
      if(typing && box.contains(document.activeElement)) return;   // don't redraw while someone types the number of tickets
      box.hidden = false; box.innerHTML = cardHtml(); wire(box);
    });
    if(page && loaded && !(typing && page.contains(document.activeElement))) renderPage();
    if(pop) paintPopup();
  }
  function renderPage(){
    var cur = page.querySelector('.gwp-current'), list = page.querySelector('.gwp-past');
    cur.innerHTML = g ? cardHtml() :
      '<div class="gwp-empty"><div class="gw-gift" aria-hidden="true">🎁</div><div><h2>No giveaway right now</h2>' +
      '<p>Giveaways are announced on stream and on Discord. Follow so you don’t miss the next one!</p>' +
      '<div class="gwp-links"><a href="https://www.twitch.tv/oscolderst" target="_blank" rel="noopener">Twitch</a><a href="https://discord.gg/PJyxGuTXU" target="_blank" rel="noopener">Discord</a></div></div></div>';
    if(g) wire(cur);
    list.innerHTML = past.length ? past.map(function(x){
      return '<div class="gwp-row"><span class="gwp-trophy" aria-hidden="true">🏆</span><div class="gwp-info"><b>' + esc(x.title) + '</b>' +
        (x.prize ? '<span>' + esc(x.prize) + '</span>' : '') + '</div><div class="gwp-win"><small>Winner</small><b>' + esc(x.winner) + '</b></div>' +
        '<div class="gwp-when">' + day(x.drawn) + '<small>' + (x.price ? fmt(x.entries) + ' players · ' + fmt(x.tickets) + ' tickets' : fmt(x.entries) + ' entries') + '</small></div></div>';
    }).join('') : '<p class="gwp-none">No winners yet — the first giveaway is coming soon.</p>';
  }

  /* ---------- pop-up while a giveaway is open ---------- */
  var pop = null;
  function seen(id){ try{ return sessionStorage.getItem('oscolderst_gw_popup') === String(id); }catch(e){ return false; } }
  function markSeen(id){ try{ sessionStorage.setItem('oscolderst_gw_popup', String(id)); }catch(e){} }
  function ageOk(){ try{ return localStorage.getItem('oscolderst_age_ok') === 'true'; }catch(e){ return true; } }
  function closePopup(){
    if(!pop) return;
    var el = pop; pop = null;
    el.classList.remove('is-open');
    setTimeout(function(){ el.remove(); }, 200);
    document.removeEventListener('keydown', popKey);
  }
  function popKey(e){ if(e.key === 'Escape') closePopup(); }
  function paintPopup(){
    if(!pop || !g) return;
    var c = pop.querySelector('.gwm-body');
    if(g.status !== 'open' && !g.entered){ closePopup(); return; }
    var focused = document.activeElement && document.activeElement.hasAttribute && document.activeElement.hasAttribute('data-qty') && pop.contains(document.activeElement);
    if(focused) return;   // don't redraw while someone is typing the number of tickets
    c.innerHTML =
      '<div class="gw-gift gwm-gift" aria-hidden="true">🎁</div>' +
      '<div class="gw-top gwm-top"><span class="gw-tag">Giveaway</span>' + statusHtml() + '</div>' +
      '<h2 class="gwm-title">' + esc(g.title) + '</h2>' +
      (g.prize ? '<p class="gwm-prize">Prize: <b>' + esc(g.prize) + '</b></p>' : '') +
      '<p class="gw-meta">' + esc(metaText()) + '</p>' +
      paidInfo() +
      (okMsg ? '<p class="gw-ok">' + esc(okMsg) + '</p>' : '') +
      (msg ? '<p class="gw-msg">' + esc(msg) + '</p>' : '') +
      '<div class="gwm-action">' + (g.entered && !paid() ? '<button class="gw-btn is-in" type="button" disabled>✓ You’re in! Good luck</button>' : actionHtml()) + '</div>' +
      '<a class="gwm-more" href="/giveaways/">See the giveaway page</a>';
    wire(c);
  }
  function openPopup(){
    if(pop || !g || g.status !== 'open' || g.entered) return;
    markSeen(g.id);
    pop = document.createElement('div');
    pop.className = 'gwm-modal';
    pop.innerHTML = '<div class="gwm-card" role="dialog" aria-modal="true" aria-label="Giveaway"><button type="button" class="gwm-x" aria-label="Close">&times;</button><div class="gwm-body"></div></div>';
    document.body.appendChild(pop);
    pop.addEventListener('click', function(e){ if(e.target === pop) closePopup(); });
    pop.querySelector('.gwm-x').addEventListener('click', closePopup);
    document.addEventListener('keydown', popKey);
    paintPopup();
    requestAnimationFrame(function(){ if(pop) pop.classList.add('is-open'); });
  }
  function maybePopup(site){
    if(onPage || isAdmin || !site || !site.giveaway || seen(site.giveaway.id)) return;
    var tries = 0;
    (function wait(){
      if(!ageOk()){ if(++tries < 300) setTimeout(wait, 1000); return; }   // after the 18+ check
      var go = function(){ if(g && g.id === site.giveaway.id) openPopup(); };
      if(g && g.id === site.giveaway.id) setTimeout(go, 800);
      else load().then(function(){ setTimeout(go, 800); });
    })();
  }

  window.addEventListener('oscolderst:site', function(e){ maybePopup(e.detail); });
  window.addEventListener('oscolderst:auth', function(){ if(cards.length || page || pop) load(); });
  document.addEventListener('visibilitychange', function(){ if(!document.hidden && (cards.length || page)) load(); });
  if(cards.length || page) load();
  if(window.OSC_SITE) maybePopup(window.OSC_SITE);
})();
