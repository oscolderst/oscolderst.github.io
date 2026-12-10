/* Games page: mini games played with the channel's StreamElements points.
 * The browser only shows the games: every result is decided by our Cloudflare Worker
 * (games-worker/worker.js), which also takes and pays the points on StreamElements.
 * Login is with Twitch (same app as the Shop); the Worker checks the token and cancels it.
 * Until CONFIG.API is set the page shows "coming soon" (add ?gamesdemo=1 to preview it). */
(function(){
  var CONFIG = {
    API: 'https://oscolderst-games.oscolderst.workers.dev',
    TWITCH_CLIENT_ID: 'oibkvy081u7ca43quphnn7cina3l0b',
    REDIRECT_URI: 'https://oscolderst.com/games/',
    SE_CHANNEL: 'taydodrill'
  };
  var STORE = 'oscolderst_games';
  var root = document.getElementById('gamesApp');
  if(!root) return;

  var demo = /[?&]gamesdemo=/.test(location.search);
  if(!demo && !CONFIG.API){
    root.innerHTML = '<div class="gm-soon"><h3>Coming soon</h3><p>The games are almost ready. Check back soon!</p></div>';
    return;
  }

  function ls(k, v){
    try{
      if(v === undefined) return JSON.parse(localStorage.getItem(k) || 'null');
      if(v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
    }catch(e){ return null; }
  }
  function ss(k, v){
    try{
      if(v === undefined) return sessionStorage.getItem(k);
      if(v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v);
    }catch(e){ return null; }
  }
  function el(tag, cls, text){ var n = document.createElement(tag); if(cls) n.className = cls; if(text != null) n.textContent = text; return n; }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function ago(ts){
    var s = (Date.now() - ts) / 1000;
    if(s < 60) return 'now';
    if(s < 3600) return Math.floor(s / 60) + 'm';
    if(s < 86400) return Math.floor(s / 3600) + 'h';
    return Math.floor(s / 86400) + 'd';
  }
  var EDGE = 0.02;
  var GAME_NAMES = {coinflip:'Coinflip', dice:'Dice'};

  /* ---------- API ---------- */
  function api(method, path, body){
    var auth = ls(STORE), headers = {'Content-Type':'application/json'};
    if(auth && auth.session) headers.Authorization = 'Bearer ' + auth.session;
    return fetch(CONFIG.API + path, {method:method, headers:headers, body:body ? JSON.stringify(body) : undefined}).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(d){
        if(r.status === 401 && path !== '/session'){ ls(STORE, null); state.me = null; render(); }
        if(!r.ok){ var e = new Error(d.error || ('http ' + r.status)); e.code = d.error; e.data = d; throw e; }
        return d;
      });
    });
  }

  /* ---------- demo backend (preview only, nothing leaves the browser) ---------- */
  if(demo){
    var dm = {balance:25000, history:[], wagered:0, limits:{min:10, max:5000, daily:50000}};
    var others = [
      {name:'LuckyLuke', game:'dice', bet:500, payout:1960, mult:3.92, ts:Date.now() - 90000},
      {name:'spinqueen', game:'coinflip', bet:1000, payout:0, mult:0, ts:Date.now() - 300000},
      {name:'Taydodrill', game:'dice', bet:250, payout:4900, mult:19.6, ts:Date.now() - 3600000}
    ];
    if(!/gamesdemo=out/.test(location.search)) ls(STORE, {session:'demo', user:{name:'player123', login:'player123', avatar:''}});
    api = function(method, path, body){
      return new Promise(function(res, rej){
        setTimeout(function(){
          if(path === '/feed') return res({recent:dm.history.map(function(h){ return Object.assign({name:'player123'}, h); }).concat(others).slice(0, 12), top:others.concat(dm.history.map(function(h){ return Object.assign({name:'player123'}, h); })).filter(function(x){ return x.payout > x.bet; }).sort(function(a, b){ return (b.payout - b.bet) - (a.payout - a.bet); }).slice(0, 5), limits:dm.limits});
          if(path === '/me') return res({user:{name:'player123', login:'player123', avatar:''}, balance:dm.balance, limits:Object.assign({wageredToday:dm.wagered}, dm.limits), history:dm.history.slice(0, 15)});
          if(path === '/play'){
            if(body.bet > dm.balance){ var e = new Error('not_enough_points'); e.code = 'not_enough_points'; return rej(e); }
            var win, mult, detail;
            if(body.game === 'coinflip'){ var side = Math.random() < .5 ? 'heads' : 'tails'; win = side === body.side; mult = 1.96; detail = {side:side, pick:body.side}; }
            else { var roll = Math.floor(Math.random() * 10000) / 100; win = roll < body.target; mult = Math.floor(98 / body.target * 10000) / 10000; detail = {roll:roll, target:body.target}; }
            var payout = win ? Math.floor(body.bet * mult) : 0;
            dm.balance += payout - body.bet; dm.wagered += body.bet;
            dm.history.unshift({game:body.game, bet:body.bet, payout:payout, mult:win ? mult : 0, detail:JSON.stringify(detail), ts:Date.now()});
            return res({win:win, mult:mult, payout:payout, profit:payout - body.bet, result:detail, balance:dm.balance, wageredToday:dm.wagered});
          }
          rej(new Error('not_found'));
        }, 350);
      });
    };
  }

  /* ---------- Twitch login (the token is only sent to our Worker, which cancels it) ---------- */
  function login(){
    if(demo){ ls(STORE, {session:'demo', user:{name:'player123', login:'player123', avatar:''}}); loadMe(); return; }
    var bytes = new Uint8Array(16), st;
    try{ crypto.getRandomValues(bytes); st = Array.prototype.map.call(bytes, function(b){ return ('0' + b.toString(16)).slice(-2); }).join(''); }
    catch(e){ st = String(Math.random()).slice(2) + Date.now(); }
    ss('gm_state', st);
    location.href = 'https://id.twitch.tv/oauth2/authorize?response_type=token&client_id=' + encodeURIComponent(CONFIG.TWITCH_CLIENT_ID) +
      '&redirect_uri=' + encodeURIComponent(CONFIG.REDIRECT_URI) + '&scope=&state=' + encodeURIComponent(st);
  }
  function handleCallback(){
    if(location.hash.indexOf('access_token=') === -1 && location.hash.indexOf('error=') === -1) return Promise.resolve();
    var p = new URLSearchParams(location.hash.slice(1)), expected = ss('gm_state');
    if(!expected || p.get('state') !== expected) return Promise.resolve();
    ss('gm_state', null);
    history.replaceState(null, '', location.pathname + location.search);
    if(!p.get('access_token')){ state.notice = 'Twitch login was cancelled.'; return Promise.resolve(); }
    return api('POST', '/session', {access_token:p.get('access_token')}).then(function(r){
      ls(STORE, {session:r.session, user:r.user});
    }).catch(function(){ state.notice = 'Twitch login failed, please try again.'; });
  }
  function logout(){ ls(STORE, null); state.me = null; state.meError = ''; render(); }

  /* ---------- state ---------- */
  var state = {
    me:null,               // {user, balance, limits, history}
    feed:{recent:[], top:[], limits:null},
    game:'coinflip',
    bet:100,
    side:'heads',
    target:50,
    busy:false,
    notice:'',
    pointsName:'points'
  };
  var saved = ls(STORE + '_prefs');
  if(saved){ if(saved.game && GAME_NAMES[saved.game]) state.game = saved.game; if(saved.bet > 0) state.bet = saved.bet; if(saved.target) state.target = saved.target; }
  function savePrefs(){ ls(STORE + '_prefs', {game:state.game, bet:state.bet, target:state.target}); }

  function limits(){ return (state.me && state.me.limits) || state.feed.limits || {min:10, max:5000, daily:50000}; }
  function mult(){ return state.game === 'coinflip' ? 2 * (1 - EDGE) : Math.floor(100 * (1 - EDGE) / state.target * 10000) / 10000; }
  function chance(){ return state.game === 'coinflip' ? 50 : state.target; }

  /* ---------- UI ---------- */
  var ICON = {
    twitch:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.3 3 3 6.4v13.3h4.6V22h2.6l2.4-2.3h3.7l5-4.9V3H4.3zm15.4 11-2.9 2.8h-4.6l-2.4 2.4v-2.4H6V4.8h13.7V14zM16.9 7.9v4.9h-1.7V7.9h1.7zm-4.6 0v4.9h-1.7V7.9h1.7z"/></svg>',
    coin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h3.75a1.75 1.75 0 0 1 0 3.5h-2.5a1.75 1.75 0 0 0 0 3.5H14.5"/></svg>',
    dice:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
    plinko:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.6"/><circle cx="8" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/><circle cx="4" cy="15" r="1.6"/><circle cx="12" cy="15" r="1.6"/><circle cx="20" cy="15" r="1.6"/><rect x="3" y="19" width="18" height="2" rx="1"/></svg>',
    mines:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="6"/><path d="M12 3v3M12 20v1M4 13H3M21 13h-1M6.3 7.3l-1.4-1.4M19.1 5.9l-1.4 1.4"/></svg>',
    cards:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="11" height="15" rx="2"/><path d="M10 4.4 11 3.6a2 2 0 0 1 2.8.3l6.3 8.1a2 2 0 0 1-.3 2.8l-4.4 3.5"/></svg>'
  };
  var TABS = [
    {id:'coinflip', label:'Coinflip', icon:ICON.coin},
    {id:'dice', label:'Dice', icon:ICON.dice},
    {id:'plinko', label:'Plinko', icon:ICON.plinko, soon:true},
    {id:'mines', label:'Mines', icon:ICON.mines, soon:true},
    {id:'blackjack', label:'Blackjack', icon:ICON.cards, soon:true}
  ];

  var coinTurns = 0;   // keeps the coin spinning forward between flips

  function render(){
    root.innerHTML = '';
    root.appendChild(renderAccount());
    root.appendChild(renderTabs());
    root.appendChild(renderBoard());
    root.appendChild(renderRules());
    root.appendChild(renderLists());
  }

  function renderAccount(){
    var bar = el('div', 'gm-account');
    var me = state.me, auth = ls(STORE);
    if(auth && !me && state.meError){
      var et = el('div', 'gm-account-txt');
      et.appendChild(el('b', null, 'Couldn\u2019t load your points'));
      et.appendChild(el('span', 'gm-err-detail', state.meError));
      bar.appendChild(et);
      var retry = el('button', 'gm-twitch gm-retry', 'Try again'); retry.type = 'button';
      retry.addEventListener('click', function(){ state.meError = ''; loadMe(); });
      bar.appendChild(retry);
      var lo = el('button', 'gm-logout', 'Log out'); lo.type = 'button'; lo.addEventListener('click', logout);
      bar.appendChild(lo);
      return bar;
    }
    if(auth && !me){ bar.appendChild(el('span', 'gm-muted', 'Loading your points…')); return bar; }
    if(!me){
      var t = el('div', 'gm-account-txt');
      t.appendChild(el('b', null, 'Log in to play'));
      t.appendChild(el('span', null, 'Your points are linked to your Twitch account.'));
      bar.appendChild(t);
      var b = el('button', 'gm-twitch'); b.type = 'button';
      b.innerHTML = ICON.twitch + '<span>Log in with Twitch</span>';
      b.addEventListener('click', login);
      bar.appendChild(b);
      if(state.notice){ bar.appendChild(el('p', 'gm-notice', state.notice)); state.notice = ''; }
      return bar;
    }
    var who = el('div', 'gm-who');
    var av = el('span', 'gm-avatar');
    if(me.user.avatar){ var img = document.createElement('img'); img.src = me.user.avatar; img.alt = ''; av.appendChild(img); }
    else av.textContent = (me.user.name || '?').charAt(0).toUpperCase();
    who.appendChild(av);
    var nm = el('div', 'gm-account-txt');
    nm.appendChild(el('b', null, me.user.name));
    var out = el('button', 'gm-logout', 'Log out'); out.type = 'button'; out.addEventListener('click', logout);
    nm.appendChild(out);
    who.appendChild(nm);
    bar.appendChild(who);
    var bal = el('div', 'gm-balance');
    bal.appendChild(el('span', 'gm-balance-label', 'Your ' + state.pointsName));
    bal.appendChild(el('b', 'gm-balance-val', fmt(me.balance)));
    bar.appendChild(bal);
    return bar;
  }

  function renderTabs(){
    var tabs = el('div', 'gm-tabs'); tabs.setAttribute('role', 'tablist');
    TABS.forEach(function(t){
      var b = el('button', 'gm-tab' + (state.game === t.id ? ' is-on' : '') + (t.soon ? ' is-soon' : '')); b.type = 'button';
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(state.game === t.id));
      b.innerHTML = t.icon + '<span>' + t.label + '</span>' + (t.soon ? '<small>Soon</small>' : '');
      if(t.soon) b.disabled = true;
      else b.addEventListener('click', function(){ if(state.busy) return; state.game = t.id; savePrefs(); render(); });
      tabs.appendChild(b);
    });
    return tabs;
  }

  function renderBoard(){
    var board = el('div', 'gm-board');
    var stage = el('div', 'gm-stage gm-stage--' + state.game);
    var controls = el('div', 'gm-controls');
    if(state.game === 'coinflip') renderCoinStage(stage); else renderDiceStage(stage);

    /* bet amount */
    var L = limits();
    controls.appendChild(el('label', 'gm-label', 'Bet amount'));
    var betRow = el('div', 'gm-bet');
    var input = el('input', 'gm-bet-input'); input.type = 'number'; input.min = L.min; input.max = L.max; input.step = 1; input.inputMode = 'numeric';
    input.value = state.bet; input.setAttribute('aria-label', 'Bet amount');
    input.addEventListener('input', function(){ state.bet = Math.floor(Number(input.value) || 0); savePrefs(); updateSummary(); });
    betRow.appendChild(input);
    [['½', function(b){ return Math.floor(b / 2); }], ['2×', function(b){ return b * 2; }], ['Max', function(){ return Math.min(L.max, state.me ? state.me.balance : L.max); }]].forEach(function(x){
      var q = el('button', 'gm-quick', x[0]); q.type = 'button';
      q.addEventListener('click', function(){ state.bet = Math.max(L.min, Math.min(L.max, x[1](state.bet || L.min))); input.value = state.bet; savePrefs(); updateSummary(); });
      betRow.appendChild(q);
    });
    controls.appendChild(betRow);

    /* game options */
    if(state.game === 'coinflip'){
      controls.appendChild(el('label', 'gm-label', 'Pick a side'));
      var sides = el('div', 'gm-sides');
      ['heads', 'tails'].forEach(function(s){
        var b = el('button', 'gm-side' + (state.side === s ? ' is-on' : '')); b.type = 'button';
        b.innerHTML = '<span class="gm-mini-coin gm-mini-coin--' + s + '">' + (s === 'heads' ? 'H' : 'T') + '</span>' + (s === 'heads' ? 'Heads' : 'Tails');
        b.addEventListener('click', function(){ state.side = s; sides.querySelectorAll('.gm-side').forEach(function(x){ x.classList.toggle('is-on', x === b); }); });
        sides.appendChild(b);
      });
      controls.appendChild(sides);
    } else {
      var lab = el('label', 'gm-label'); lab.appendChild(document.createTextNode('Roll under ')); var tv = el('b', 'gm-target-val', String(state.target)); lab.appendChild(tv);
      controls.appendChild(lab);
      var range = el('input', 'gm-range'); range.type = 'range'; range.min = 5; range.max = 95; range.step = 1; range.value = state.target;
      range.setAttribute('aria-label', 'Roll under');
      range.addEventListener('input', function(){ state.target = Number(range.value); tv.textContent = range.value; savePrefs(); updateSummary(); updateDiceZone(); });
      controls.appendChild(range);
    }

    /* summary */
    var sum = el('div', 'gm-summary');
    sum.innerHTML = '<div><span>Win chance</span><b data-k="chance"></b></div><div><span>Multiplier</span><b data-k="mult"></b></div><div><span>Win</span><b data-k="win"></b></div>';
    controls.appendChild(sum);

    var play = el('button', 'gm-play'); play.type = 'button';
    play.textContent = state.game === 'coinflip' ? 'Flip coin' : 'Roll dice';
    if(!state.me){ play.textContent = 'Log in with Twitch to play'; play.addEventListener('click', login); }
    else play.addEventListener('click', doPlay);
    controls.appendChild(play);
    var msg = el('p', 'gm-msg'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    controls.appendChild(msg);

    board.appendChild(stage);
    board.appendChild(controls);
    setTimeout(updateSummary);
    return board;
  }

  function updateSummary(){
    var m = mult(), b = state.bet || 0;
    var q = function(k){ return root.querySelector('.gm-summary [data-k="' + k + '"]'); };
    if(!q('chance')) return;
    q('chance').textContent = chance() + '%';
    q('mult').textContent = m.toFixed(2) + '×';
    q('win').textContent = fmt(Math.floor(b * m));
  }

  /* --- coinflip stage --- */
  function renderCoinStage(stage){
    var wrap = el('div', 'gm-coin-wrap');
    var coin = el('div', 'gm-coin');
    coin.style.transform = 'rotateY(' + (coinTurns * 180) + 'deg)';
    coin.innerHTML = '<div class="gm-coin-face gm-coin-face--heads"><span>H</span></div><div class="gm-coin-face gm-coin-face--tails"><span>T</span></div>';
    wrap.appendChild(coin);
    stage.appendChild(wrap);
    stage.appendChild(el('div', 'gm-result', ' '));
  }
  function flipTo(side, done){
    var coin = root.querySelector('.gm-coin');
    var showingTails = coinTurns % 2 === 1;
    var turns = 8 + ((side === 'tails') !== showingTails ? 1 : 0);
    coinTurns += turns;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!coin){ done(); return; }
    coin.classList.add('is-flipping');
    coin.style.transform = 'rotateY(' + (coinTurns * 180) + 'deg)';
    setTimeout(function(){ coin.classList.remove('is-flipping'); done(); }, reduce ? 50 : 1300);
  }

  /* --- dice stage --- */
  function renderDiceStage(stage){
    var num = el('div', 'gm-roll', '—');
    stage.appendChild(num);
    var track = el('div', 'gm-track');
    track.innerHTML = '<div class="gm-zone gm-zone--win"></div><div class="gm-zone gm-zone--lose"></div><div class="gm-marker"><span></span></div>' +
      '<div class="gm-ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>';
    stage.appendChild(track);
    stage.appendChild(el('div', 'gm-result', ' '));
    setTimeout(updateDiceZone);
  }
  function updateDiceZone(){
    var w = root.querySelector('.gm-zone--win'), l = root.querySelector('.gm-zone--lose');
    if(!w) return;
    w.style.width = state.target + '%'; l.style.left = state.target + '%'; l.style.width = (100 - state.target) + '%';
  }
  function rollTo(roll, win, done){
    var marker = root.querySelector('.gm-marker'), num = root.querySelector('.gm-roll');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!marker){ done(); return; }
    marker.classList.remove('is-win', 'is-lose');
    marker.style.left = roll + '%';
    var t0 = performance.now(), dur = reduce ? 1 : 700;
    (function tick(now){
      var k = Math.min(1, (now - t0) / dur);
      num.textContent = (k < 1 ? Math.random() * 100 : roll).toFixed(2);
      if(k < 1) requestAnimationFrame(tick);
      else { marker.classList.add(win ? 'is-win' : 'is-lose'); num.className = 'gm-roll ' + (win ? 'is-win' : 'is-lose'); done(); }
    })(t0);
  }

  /* --- play --- */
  var ERRORS = {
    not_enough_points:'You don’t have enough points for this bet.',
    daily_limit:'You reached today’s betting limit. Come back tomorrow!',
    busy:'Your last bet is still being processed, try again in a second.',
    bad_bet:'Check the bet amount.',
    points_error:'Couldn’t reach StreamElements, no points were taken. Try again.',
    payout_failed:'Your win could not be paid automatically. It was logged — please open a support ticket.'
  };
  function setMsg(text, kind){ var m = root.querySelector('.gm-msg'); if(m){ m.textContent = text || ''; m.className = 'gm-msg' + (kind ? ' is-' + kind : ''); } }
  function setResult(text, kind){ var r = root.querySelector('.gm-result'); if(r){ r.textContent = text; r.className = 'gm-result' + (kind ? ' is-' + kind : ''); } }

  function doPlay(){
    if(state.busy || !state.me) return;
    var L = limits(), bet = Math.floor(state.bet);
    if(!(bet >= L.min && bet <= L.max)){ setMsg('Bets go from ' + fmt(L.min) + ' to ' + fmt(L.max) + ' ' + state.pointsName + '.', 'err'); return; }
    if(bet > state.me.balance){ setMsg(ERRORS.not_enough_points, 'err'); return; }
    state.busy = true; setMsg(''); setResult(' ');
    var btn = root.querySelector('.gm-play'); btn.disabled = true;
    root.classList.add('is-busy');
    var body = {game:state.game, bet:bet};
    if(state.game === 'coinflip') body.side = state.side; else body.target = state.target;
    var game = state.game;
    api('POST', '/play', body).then(function(r){
      var finish = function(){
        state.busy = false; root.classList.remove('is-busy'); btn.disabled = false;
        state.me.balance = r.balance;
        if(state.me.limits) state.me.limits.wageredToday = r.wageredToday;
        state.me.history.unshift({game:game, bet:bet, payout:r.payout, mult:r.win ? r.mult : 0, detail:JSON.stringify(r.result), ts:Date.now()});
        state.me.history = state.me.history.slice(0, 15);
        var balEl = root.querySelector('.gm-balance-val'); if(balEl){ balEl.textContent = fmt(r.balance); balEl.classList.remove('is-up', 'is-down'); void balEl.offsetWidth; balEl.classList.add(r.win ? 'is-up' : 'is-down'); }
        if(r.win) setResult('You won ' + fmt(r.payout) + ' (' + r.mult.toFixed(2) + '×)', 'win');
        else setResult(game === 'coinflip' ? 'It was ' + r.result.side + ' — you lost ' + fmt(bet) : 'Rolled ' + r.result.roll.toFixed(2) + ' — you lost ' + fmt(bet), 'lose');
        renderListsInPlace(); updateRulesInPlace();
        setTimeout(loadFeed, 800);
      };
      if(game === 'coinflip') flipTo(r.result.side, finish); else rollTo(r.result.roll, r.win, finish);
    }).catch(function(e){
      state.busy = false; root.classList.remove('is-busy'); btn.disabled = false;
      if(e.code === 'not_enough_points' && e.data && e.data.balance != null){ state.me.balance = e.data.balance; var b = root.querySelector('.gm-balance-val'); if(b) b.textContent = fmt(e.data.balance); }
      setMsg(ERRORS[e.code] || 'Something went wrong, no result. Try again.', 'err');
    });
  }

  /* --- rules & lists --- */
  function renderRules(){
    var r = el('div', 'gm-rules');
    fillRules(r);
    return r;
  }
  function fillRules(r){
    var L = limits();
    r.innerHTML = '';
    var items = ['Min bet ' + fmt(L.min), 'Max bet ' + fmt(L.max), 'Daily limit ' + fmt(L.daily) + (state.me && L.wageredToday != null ? ' (' + fmt(L.wageredToday) + ' used today)' : ''), '2% house edge', 'Points have no cash value'];
    items.forEach(function(t){ r.appendChild(el('span', 'gm-chip', t)); });
  }
  function updateRulesInPlace(){ var r = root.querySelector('.gm-rules'); if(r) fillRules(r); }

  function renderLists(){
    var wrap = el('div', 'gm-lists');
    fillLists(wrap);
    return wrap;
  }
  function renderListsInPlace(){ var w = root.querySelector('.gm-lists'); if(w) fillLists(w); }
  function fillLists(wrap){
    wrap.innerHTML = '';
    if(state.me) wrap.appendChild(list('Your bets', state.me.history, false, 'Your bets will show up here.'));
    wrap.appendChild(list('Recent bets', state.feed.recent, true, 'No bets yet — be the first!'));
    wrap.appendChild(list('Top wins this week', state.feed.top, true, 'No big wins yet this week.'));
  }
  function list(title, rows, showName, empty){
    var box = el('div', 'gm-list');
    box.appendChild(el('h3', null, title));
    if(!rows || !rows.length){ box.appendChild(el('p', 'gm-empty', empty)); return box; }
    var ul = el('ul');
    rows.forEach(function(x){
      var li = el('li');
      var g = el('span', 'gm-li-game', GAME_NAMES[x.game] || x.game);
      var who = showName ? el('span', 'gm-li-name', x.name) : el('span', 'gm-li-name', detailText(x));
      var res = el('span', 'gm-li-res ' + (x.payout > 0 ? 'is-win' : 'is-lose'), x.payout > 0 ? '+' + fmt(x.payout - x.bet) : '−' + fmt(x.bet));
      var meta = el('span', 'gm-li-meta', (x.payout > 0 ? Number(x.mult).toFixed(2) + '× · ' : '') + ago(x.ts));
      li.appendChild(g); li.appendChild(who); li.appendChild(res); li.appendChild(meta);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  function detailText(x){
    var d = {}; try{ d = JSON.parse(x.detail || '{}'); }catch(e){}
    if(x.game === 'coinflip') return 'Picked ' + (d.pick || '?') + ', got ' + (d.side || '?');
    if(x.game === 'dice') return 'Rolled ' + Number(d.roll).toFixed(2) + ' (under ' + d.target + ')';
    return 'Bet ' + fmt(x.bet);
  }

  /* ---------- data ---------- */
  function loadMe(){
    if(!ls(STORE)){ render(); return Promise.resolve(); }
    render();
    return api('GET', '/me').then(function(r){ state.me = r; state.meError = ''; render(); }).catch(function(e){
      if(e.code === 'unauthorized'){ render(); return; }
      var d = e.data || {};
      state.meError = d.detail ? d.detail : d.missing ? 'Games setup incomplete (' + d.missing.join(', ') + ')' : e.code === 'server' || e.code === 'setup' ? 'Server error' : 'Could not reach the games server. Check your connection and try again.';
      render();
    });
  }
  function loadFeed(){
    return api('GET', '/feed').then(function(r){
      state.feed = r;
      if(!state.busy){ renderListsInPlace(); if(!state.me) updateRulesInPlace(); }
    }).catch(function(){});
  }
  // Name of the channel's points ("points" by default), from the public StreamElements API.
  fetch('https://api.streamelements.com/kappa/v2/channels/' + CONFIG.SE_CHANNEL).then(function(r){ return r.json(); })
    .then(function(c){ return fetch('https://api.streamelements.com/kappa/v2/loyalty/' + c._id).then(function(r){ return r.json(); }); })
    .then(function(d){ var n = (d && d.loyalty && d.loyalty.name) || (d && d.name); if(n && !state.busy){ state.pointsName = n; var l = root.querySelector('.gm-balance-label'); if(l) l.textContent = 'Your ' + n; } })
    .catch(function(){});

  handleCallback().then(function(){
    loadMe();
    loadFeed();
    setInterval(function(){ if(!document.hidden && !state.busy) loadFeed(); }, 15000);
  });
})();
