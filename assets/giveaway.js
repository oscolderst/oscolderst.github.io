/* Giveaway card on the Home page. Giveaways are started and drawn in the admin panel; viewers enter
 * here with their Twitch login (free, one entry each). The card only shows while there is a giveaway
 * (open, waiting for the draw, or with a winner from the last 3 days). */
(function(){
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var box = document.querySelector('[data-giveaway]');
  if(!box) return;
  var g = null, busy = false, msg = '', timer = null;

  function session(){ try{ var a = JSON.parse(localStorage.getItem('oscolderst_games') || 'null'); return a && a.session; }catch(e){ return null; } }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function left(ms){
    var m = Math.max(1, Math.ceil(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + (m % 60) + 'm' : m + ' min';
  }
  function call(method, path){
    var s = session(), headers = {};
    if(s) headers.Authorization = 'Bearer ' + s;
    return fetch(API + path, {method:method, headers:headers}).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(d){ d._status = r.status; return d; });
    });
  }
  function load(){
    call('GET', '/giveaway').then(function(d){ g = d.giveaway || null; render(); }).catch(function(){});
  }
  function enter(){
    if(busy) return;
    if(!session()){ if(window.OSC_LOGIN) window.OSC_LOGIN(); return; }
    busy = true; msg = ''; render();
    call('POST', '/giveaway/enter').then(function(d){
      busy = false;
      if(d._status === 401){ try{ localStorage.removeItem('oscolderst_games'); }catch(e){} msg = 'Your login expired: log in again to enter.'; }
      else if(d.error === 'banned') msg = 'Your account can’t enter giveaways right now.';
      else if(d.error === 'giveaway_closed') msg = 'Entries just closed.';
      else if(d._status !== 200) msg = 'Something went wrong, try again.';
      if(d.giveaway !== undefined) g = d.giveaway;
      render();
    }).catch(function(){ busy = false; msg = 'Something went wrong, try again.'; render(); });
  }
  function render(){
    clearTimeout(timer);
    if(!g){ box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var status, action = '', meta = [fmt(g.entries) + (g.entries === 1 ? ' entry' : ' entries')];
    if(g.status === 'open'){
      status = '<span class="gw-pill is-open"><i></i>Open</span>';
      if(g.ends){
        var ms = g.ends - Date.now();
        if(ms <= 0){ timer = setTimeout(load, 1500); }
        else { meta.push('closes in ' + left(ms)); timer = setTimeout(render, Math.min(ms + 500, 30000)); }
      }
      if(g.entered) action = '<button class="gw-btn is-in" type="button" disabled>✓ You’re in!</button>';
      else if(session()) action = '<button class="gw-btn" type="button" data-enter>' + (busy ? 'Entering…' : 'Enter giveaway') + '</button>';
      else action = '<button class="gw-btn is-login" type="button" data-enter>Log in with Twitch to enter</button>';
    } else if(g.status === 'closed'){
      status = '<span class="gw-pill">Entries closed</span>';
      action = '<span class="gw-wait">Winner soon…' + (g.entered ? ' You’re in the draw!' : '') + '</span>';
    } else {
      status = '<span class="gw-pill is-drawn">Winner drawn</span>';
      action = '<div class="gw-winner"><small>Winner</small><b>🏆 ' + esc(g.winner) + '</b></div>';
    }
    box.innerHTML =
      '<div class="gw-card' + (g.won ? ' is-won' : '') + '">' +
        '<div class="gw-gift" aria-hidden="true">🎁</div>' +
        '<div class="gw-body">' +
          '<div class="gw-top"><span class="gw-tag">Giveaway</span>' + status + '</div>' +
          '<h2 class="gw-title">' + esc(g.title) + '</h2>' +
          (g.prize ? '<p class="gw-prize">Prize: <b>' + esc(g.prize) + '</b></p>' : '') +
          '<p class="gw-meta">' + esc(meta.join(' · ')) + '</p>' +
          (g.won ? '<p class="gw-you">🎉 That’s you! Open a support ticket (chat button, bottom right) to claim your prize.</p>' : '') +
          (msg ? '<p class="gw-msg">' + esc(msg) + '</p>' : '') +
        '</div>' +
        '<div class="gw-action">' + action + '</div>' +
      '</div>';
    var b = box.querySelector('[data-enter]');
    if(b){ b.disabled = busy; b.addEventListener('click', enter); }
  }
  window.addEventListener('oscolderst:auth', load);
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) load(); });
  load();
})();
