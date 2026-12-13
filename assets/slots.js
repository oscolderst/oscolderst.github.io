/* Slot requests page: request a slot for the stream with points; see the queue and what was played. */
(function(){
  var page = document.querySelector('[data-slot-requests]');
  if(!page) return;
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var body = page.querySelector('.sr-body'), data = null, busy = false, draft = '', msg = null, timer = null;

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function session(){ try{ var g = JSON.parse(localStorage.getItem('oscolderst_games') || 'null'); return g && g.session ? g : null; }catch(e){ return null; } }
  function ago(ts){ var s = Math.round((Date.now() - ts) / 1000); if(s < 60) return 'just now'; if(s < 3600) return Math.floor(s / 60) + ' min ago'; if(s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago'; }
  var STATUS = {pending:['In the queue', 'wait'], played:['Played', 'ok'], skipped:['Not played · refunded', 'off']};

  function load(){
    var s = session();
    return fetch(API + '/slots', {headers:s ? {Authorization:'Bearer ' + s.session} : {}}).then(function(r){ return r.json(); }).then(function(d){ data = d; draw(); })
      .catch(function(){ if(!data) body.innerHTML = '<p class="hub-muted">Couldn’t load the requests. Try again in a moment.</p>'; });
  }
  function draw(){
    var input = body.querySelector('.sr-form input');
    if(input){ draft = input.value; if(document.activeElement === input) return; }     // don't redraw while typing
    var d = data, s = session(), me = s && s.user ? s.user.login : '', pts = d.points || 'points', html = '';
    var pendingMine = (d.mine || []).filter(function(x){ return x.status === 'pending'; }).length;
    if(!d.on) html += '<div class="sr-closed">🕓 <span><b>Requests are closed right now.</b> They open during streams — follow the stream to know when.</span></div>';
    html += '<div class="sr-grid"><div>';
    html += '<div class="hub-card"><h2>Request a slot</h2><p class="hub-muted" style="margin:0">' + (d.price ? 'Costs <b>' + fmt(d.price) + ' ' + esc(pts) + '</b>.' : 'Free.') + ' Up to ' + d.max + ' request' + (d.max === 1 ? '' : 's') + ' in the queue at a time.</p>';
    if(!s) html += '<div class="sr-form"><button type="button" class="hub-btn hub-btn--twitch" data-login>Log in with Twitch to request</button></div>';
    else html += '<form class="sr-form"><input type="text" maxlength="60" placeholder="e.g. Gates of Olympus 1000" aria-label="Slot name" value="' + esc(draft) + '"' + (d.on ? '' : ' disabled') + '>' +
      '<button type="submit" class="hub-btn"' + (!d.on || busy || pendingMine >= d.max ? ' disabled' : '') + '>' + (busy ? 'Sending…' : d.price ? 'Request · ' + fmt(d.price) : 'Request') + '</button></form>';
    if(s && pendingMine >= d.max && d.on) html += '<p class="sr-note">You already have ' + (d.max === 1 ? 'a request' : d.max + ' requests') + ' in the queue. Wait until it’s played to ask for another one.</p>';
    if(msg) html += '<p class="hub-msg ' + (msg[1] ? 'is-' + msg[1] : '') + '">' + esc(msg[0]) + '</p>';
    if(d.note) html += '<p class="sr-note">' + esc(d.note) + '</p>';
    html += '<p class="sr-note">If your slot isn’t played (not available, already played that day…), the request is cancelled and you get your ' + esc(pts) + ' back.</p></div>';
    if(d.mine && d.mine.length){
      html += '<div class="hub-card sr-mine"><h3>My requests</h3><ul class="sr-list">' + d.mine.map(function(x){
        var st = STATUS[x.status] || [x.status, 'off'];
        return '<li class="sr-item"><span class="sr-n">🎰</span><span class="sr-slot"><b>' + esc(x.slot) + '</b><small>' + ago(x.ts) + (x.cost ? ' · ' + fmt(x.cost) + ' ' + esc(pts) : '') + '</small></span><span class="hub-chip hub-chip--' + st[1] + '">' + st[0] + '</span></li>';
      }).join('') + '</ul></div>';
    }
    html += '</div><div>';
    html += '<div class="hub-card"><h3>Up next · ' + d.queue.length + '</h3>' + (d.queue.length ? '<ul class="sr-list">' + d.queue.map(function(x, i){
      return '<li class="sr-item' + (x.name && me && x.name.toLowerCase() === me ? ' is-me' : '') + '"><span class="sr-n">' + (i + 1) + '</span><span class="sr-slot"><b>' + esc(x.slot) + '</b><small>by ' + esc(x.name) + '</small></span><span class="sr-when">' + ago(x.ts) + '</span></li>';
    }).join('') + '</ul>' : '<p class="hub-muted" style="margin:0">The queue is empty.' + (d.on ? ' Be the first!' : '') + '</p>') + '</div>';
    if(d.played && d.played.length) html += '<div class="hub-card"><h3>Played recently</h3><ul class="sr-list">' + d.played.map(function(x){
      return '<li class="sr-item"><span class="sr-n">✓</span><span class="sr-slot"><b>' + esc(x.slot) + '</b><small>by ' + esc(x.name) + '</small></span><span class="sr-when">' + ago(x.ts) + '</span></li>';
    }).join('') + '</ul></div>';
    html += '</div></div>';
    body.innerHTML = html;
    var lg = body.querySelector('[data-login]'); if(lg) lg.addEventListener('click', function(){ if(window.OSC_LOGIN) window.OSC_LOGIN(); });
    var form = body.querySelector('.sr-form'); if(form && form.tagName === 'FORM') form.addEventListener('submit', function(e){ e.preventDefault(); send(form.querySelector('input').value); });
  }
  var ERR = {requests_closed:'Requests are closed right now.', too_many:'You already have the most requests allowed in the queue.', bad_slot:'Write the name of the slot.', banned:'Your account can’t request slots.',
    busy:'Still sending your last request, try again in a second.', points_error:'Couldn’t reach StreamElements, no points were taken. Try again.'};
  function send(slot){
    var s = session();
    slot = String(slot || '').trim();
    if(slot.length < 2){ msg = ['Write the name of the slot.', 'err']; draw(); return; }
    busy = true; msg = null; var input = body.querySelector('.sr-form input'); if(input) input.blur(); draw();
    fetch(API + '/slots/request', {method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + s.session}, body:JSON.stringify({slot:slot})})
      .then(function(r){ return r.json().then(function(d){ d._s = r.status; return d; }); })
      .then(function(d){
        busy = false;
        if(d._s === 401){ try{ localStorage.removeItem('oscolderst_games'); }catch(e){} if(window.OSC_LOGIN) window.OSC_LOGIN(); return; }
        if(d.ok){ data = d.slots; draft = ''; var inp = body.querySelector('.sr-form input'); if(inp) inp.value = ''; msg = ['✅ ' + slot + ' is in the queue!', 'ok']; if(d.balance != null) try{ window.dispatchEvent(new CustomEvent('oscolderst:points', {detail:{balance:d.balance}})); }catch(e){} }
        else msg = [d.error === 'not_enough_points' ? 'Not enough ' + (data.points || 'points') + ': you need ' + fmt(d.price) + ' and you have ' + fmt(d.balance) + '.' : ERR[d.error] || 'Something went wrong, try again.', 'err'];
        draw(); if(!d.ok) load();
      }).catch(function(){ busy = false; msg = ['Something went wrong, try again.', 'err']; draw(); });
  }
  window.addEventListener('oscolderst:auth', function(){ load(); });
  load();
  timer = setInterval(function(){ if(!document.hidden && !busy) load(); }, 20000);
})();
