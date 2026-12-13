/* Leaderboard page: this month (most points won in the games), biggest wins, daily streaks, most points. */
(function(){
  var page = document.querySelector('[data-leaderboard]');
  if(!page) return;
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var TABS = [['month', 'This month'], ['wins', 'Biggest wins'], ['streaks', 'Daily streaks'], ['points', 'Most points']];
  var GAMES = {coinflip:'Coinflip', dice:'Dice', plinko:'Plinko', mines:'Mines', blackjack:'Blackjack', crash:'Crash', prediction:'Prediction'};
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var tabs = page.querySelector('.hub-tabs'), body = page.querySelector('.lb-body');
  var board = (location.hash.slice(1) in {month:1, wins:1, streaks:1, points:1}) ? location.hash.slice(1) : 'month';
  var cache = {}, loading = null;

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function session(){ try{ var g = JSON.parse(localStorage.getItem('oscolderst_games') || 'null'); return g && g.session ? g : null; }catch(e){ return null; } }
  function monthName(ym){ var p = String(ym || '').split('-'); return MONTHS[Number(p[1]) - 1] || ym; }
  function inDays(ts){ var d = Math.max(0, Math.ceil((ts - Date.now()) / 864e5)); return d <= 1 ? 'tomorrow' : 'in ' + d + ' days'; }
  function date(ts){ var d = new Date(ts); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3); }

  function drawTabs(){
    tabs.innerHTML = '';
    TABS.forEach(function(t){
      var b = document.createElement('button'); b.type = 'button'; b.className = 'hub-tab' + (board === t[0] ? ' is-on' : ''); b.textContent = t[1];
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(board === t[0]));
      b.addEventListener('click', function(){ board = t[0]; try{ history.replaceState(null, '', '#' + t[0]); }catch(e){} drawTabs(); load(); });
      tabs.appendChild(b);
    });
  }
  function load(){
    if(cache[board] && Date.now() - cache[board].at < 60000){ draw(cache[board].d); return; }
    body.innerHTML = '<p class="hub-muted">Loading…</p>';
    var want = board, s = session();
    fetch(API + '/leaderboard?board=' + want, {headers:s ? {Authorization:'Bearer ' + s.session} : {}}).then(function(r){ return r.json(); }).then(function(d){
      cache[want] = {d:d, at:Date.now()};
      if(want === board) draw(d);
    }).catch(function(){ if(want === board) body.innerHTML = '<p class="hub-muted">Couldn’t load the leaderboard. Try again in a moment.</p>'; });
  }

  function value(d, x){
    if(d.board === 'month') return {v:'+' + fmt(x.net), sub:fmt(x.bets) + ' bets', up:true};
    if(d.board === 'wins') return {v:'+' + fmt(x.payout - x.bet), sub:(GAMES[x.game] || x.game) + ' · ' + fmt(x.bet) + ' → ' + fmt(x.payout) + (x.mult ? ' (' + x.mult + '×)' : '') + ' · ' + date(x.ts), up:true};
    if(d.board === 'streaks') return {v:'🔥 ' + fmt(x.streak) + (x.streak === 1 ? ' day' : ' days'), sub:'best ' + fmt(x.best) + ' · ' + fmt(x.total) + ' ' + d.points + ' claimed'};
    return {v:fmt(x.points), sub:d.points};
  }
  function draw(d){
    var me = session(), meLogin = me && me.user ? me.user.login : '', html = '';
    if(d.board === 'month' && d.prizes){
      var medals = ['🥇', '🥈', '🥉'];
      html += '<div class="lb-prize"><b>🏆 Prizes for ' + esc(monthName(d.month)) + '</b>' +
        d.prizes.map(function(p, i){ return p ? '<span>' + medals[i] + ' ' + esc(p) + '</span>' : ''; }).join('') +
        '<small>Resets ' + inDays(d.resetsAt) + '</small>' + (d.note ? '<p>' + esc(d.note) + '</p>' : '') + '</div>';
    } else if(d.board === 'month'){
      html += '<div class="lb-prize"><b>' + esc(monthName(d.month)) + '</b><span>Most ' + esc(d.points) + ' won in the games and predictions</span><small>Resets ' + inDays(d.resetsAt) + '</small></div>';
    }
    var rows = d.rows || [];
    if(!rows.length){
      html += '<div class="lb-empty">' + ({month:'Nobody is up in the games this month yet. Be the first!', wins:'No wins this month yet.', streaks:'No streaks yet. Claim your daily reward to start one!', points:'Couldn’t load the points right now.'}[d.board]) + '</div>';
    } else {
      var top = rows.slice(0, 3), order = [1, 0, 2];
      if(rows.length >= 3){
        html += '<div class="lb-podium">' + order.map(function(i){
          var x = top[i], v = value(d, x);
          return '<div class="lb-pod lb-pod--' + (i + 1) + '"><span class="lb-medal">' + ['🥇', '🥈', '🥉'][i] + '</span><b>' + esc(x.name || x.user) + '</b><span class="lb-val">' + esc(v.v) + '</span><small>' + esc(v.sub) + '</small></div>';
        }).join('') + '</div>';
      }
      html += '<div class="lb-list">' + rows.slice(rows.length >= 3 ? 3 : 0).map(function(x, k){
        var i = k + (rows.length >= 3 ? 3 : 0), v = value(d, x);
        return '<div class="lb-row' + (x.user === meLogin ? ' is-me' : '') + '"><span class="lb-rank">#' + (i + 1) + '</span><span class="lb-who"><b>' + esc(x.name || x.user) + '</b><small>' + esc(v.sub) + '</small></span><span class="lb-val' + (v.up ? ' is-up' : '') + '">' + esc(v.v) + '</span></div>';
      }).join('') + '</div>';
    }
    // where am I?
    if(!me) html += '<p class="lb-me"><button type="button" data-login>Log in with Twitch</button> to see your own place.</p>';
    else if(d.me && d.board === 'month') html += '<p class="lb-me">' + (d.me.rank ? 'You’re <b>#' + d.me.rank + '</b> this month with <b>+' + fmt(d.me.net) + '</b> ' + esc(d.points) + '.' : d.me.net > 0 ? 'You’re up <b>+' + fmt(d.me.net) + '</b> ' + esc(d.points) + ' this month, not in the top 25 yet.' : 'You’re not up in the games this month yet (' + fmt(d.me.net) + ').') + '</p>';
    else if(d.me && d.board === 'streaks') html += '<p class="lb-me">Your streak: <b>🔥 ' + fmt(d.me.streak) + '</b> (best ' + fmt(d.me.best) + '). Claim the daily reward every day to keep it going.</p>';
    else if(d.board === 'streaks' && !d.me) html += '<p class="lb-me">Claim the daily reward (top of the page) to start your streak.</p>';
    else if(d.me && d.board === 'points') html += '<p class="lb-me">' + (d.me.rank ? 'You’re <b>#' + d.me.rank + '</b>.' : 'You have <b>' + fmt(d.me.points) + '</b> ' + esc(d.points) + '.') + '</p>';
    if(d.board === 'month' && d.lastMonth && d.lastMonth.top && d.lastMonth.top.length){
      html += '<div class="hub-card lb-last"><h3>' + esc(monthName(d.lastMonth.month)) + '’s top 3</h3><ol>' + d.lastMonth.top.map(function(x){ return '<li><b>' + esc(x.name) + '</b> <span>+' + fmt(x.net) + '</span></li>'; }).join('') + '</ol></div>';
    }
    body.innerHTML = html;
    var lg = body.querySelector('[data-login]'); if(lg) lg.addEventListener('click', function(){ if(window.OSC_LOGIN) window.OSC_LOGIN(); });
  }
  window.addEventListener('oscolderst:auth', function(){ cache = {}; load(); });
  drawTabs(); load();
})();
