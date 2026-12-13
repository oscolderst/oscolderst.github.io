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
  function btn(cls, html, label){ var b = el('button', cls); b.type = 'button'; b.innerHTML = html; if(label) b.setAttribute('aria-label', label); return b; }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function ago(ts){
    var s = (Date.now() - ts) / 1000;
    if(s < 60) return 'now';
    if(s < 3600) return Math.floor(s / 60) + 'm';
    if(s < 86400) return Math.floor(s / 3600) + 'h';
    return Math.floor(s / 86400) + 'd';
  }
  function reduceMotion(){ return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  var EDGE = 0;   // no house edge
  var GAME_NAMES = {coinflip:'Coinflip', dice:'Dice', plinko:'Plinko', mines:'Mines', blackjack:'Blackjack', crash:'Crash', prediction:'Prediction'};

  /* Same tables as the Worker (the Worker is the one that pays). */
  var PLINKO = {"8":{"low":[3.05,2.12,1.43,0.9,0.5,0.9,1.43,2.12,3.05],"medium":[4.45,2.64,1.51,0.82,0.4,0.82,1.51,2.64,4.45],"high":[7.79,3.67,1.65,0.67,0.2,0.67,1.65,3.67,7.79]},"12":{"low":[4.6,3.37,2.44,1.74,1.2,0.8,0.5,0.8,1.2,1.74,2.44,3.37,4.6],"medium":[8.7,5.33,3.26,1.98,1.18,0.7,0.4,0.7,1.18,1.98,3.26,5.33,8.7],"high":[21.4,10.3,5.02,2.4,1.12,0.5,0.2,0.5,1.12,2.4,5.02,10.3,21.4]},"16":{"low":[6.89,5.15,3.83,2.83,2.08,1.51,1.07,0.74,0.5,0.74,1.07,1.51,2.08,2.83,3.83,5.15,6.89],"medium":[17.6,10.8,6.73,4.16,2.58,1.6,1.0,0.62,0.4,0.62,1.0,1.6,2.58,4.16,6.73,10.8,17.6],"high":[62.2,30.3,14.8,7.22,3.52,1.71,0.83,0.4,0.2,0.4,0.83,1.71,3.52,7.22,14.8,30.3,62.2]}};
  // bet × multiplier in whole points, same rounding as the Worker
  function payFor(bet, mult){ return Math.floor(bet * mult + 1e-7); }
  function minesMult(mines, k){
    var m = 1; for(var i = 0; i < k; i++) m *= (25 - i) / (25 - mines - i);
    return k ? Math.floor(m * (1 - EDGE) * 10000) / 10000 : 0;
  }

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
    var dm = {balance:25000, history:[], wagered:0, limits:{min:10, max:5000, daily:0, maxWin:500000}, mines:null,
      pred:/gamesdemo=battle/.test(location.search)
        ? {id:2, kind:'battle', title:'Slot battle: which pays the most?', options:['Gates of Olympus 1000', 'Sweet Bonanza 1000', 'Wanted Dead or a Wild', 'Sugar Rush 1000'], status:'open', winner:null, pools:[22500, 18200, 9400, 12000], counts:[9, 7, 4, 6], mine:null}
        : {id:1, title:'Will tonight\u2019s bonus hunt finish above 100x?', options:['Above 100x', 'Below 100x'], status:/gamesdemo=locked/.test(location.search) ? 'locked' : 'open', winner:null, pools:[42500, 31200], counts:[18, 11], mine:null}};
    var demoPred = function(){ return /gamesdemo=nopred/.test(location.search) ? null : JSON.parse(JSON.stringify(dm.pred)); };
    var others = [
      {name:'LuckyLuke', game:'plinko', bet:500, payout:10350, mult:20.7, ts:Date.now() - 90000},
      {name:'spinqueen', game:'mines', bet:1000, payout:0, mult:0, ts:Date.now() - 300000},
      {name:'Taydodrill', game:'dice', bet:250, payout:4900, mult:19.6, ts:Date.now() - 3600000}
    ];
    var rnd = function(n){ return Math.floor(Math.random() * n); };
    var err = function(code){ var e = new Error(code); e.code = code; e.data = {}; return e; };
    var record = function(game, bet, payout, mult, detail){ dm.history.unshift({game:game, bet:bet, payout:payout, mult:mult, detail:JSON.stringify(detail), ts:Date.now()}); };
    var mview = function(g){ var k = g.revealed.length, m = minesMult(g.mines, k); return {bet:g.bet, mines:g.mines, revealed:g.revealed.slice(), mult:m, next:k < 25 - g.mines ? minesMult(g.mines, k + 1) : null, payoutNow:payFor(g.bet, m)}; };
    var bjPts = function(c){ var r = c % 13; return r === 0 ? 11 : r >= 9 ? 10 : r + 1; };
    var bjVal = function(cs){ var t = 0, a = 0; cs.forEach(function(c){ t += bjPts(c); if(c % 13 === 0) a++; }); while(t > 21 && a){ t -= 10; a--; } return {t:t, soft:a > 0}; };
    var bjNat = function(cs){ return cs.length === 2 && bjVal(cs).t === 21; };
    var bjv = function(G, reveal){ var p = bjVal(G.player); return {bet:G.bet * (G.doubled ? 2 : 1), baseBet:G.bet, doubled:G.doubled, player:G.player.slice(), playerTotal:p.t, playerSoft:p.soft, dealer:reveal ? G.dealer.slice() : [G.dealer[0]], dealerTotal:bjVal(reveal ? G.dealer : [G.dealer[0]]).t, canDouble:G.player.length === 2 && !G.doubled}; };
    var bjSettle = function(){
      var G = dm.bj, stake = G.bet * (G.doubled ? 2 : 1), pB = bjNat(G.player) && !G.doubled, dB = bjNat(G.dealer), p = bjVal(G.player).t, o;
      if(pB || dB) o = pB && dB ? 'push' : pB ? 'blackjack' : 'dealer_blackjack';
      else if(p > 21) o = 'bust';
      else { while(bjVal(G.dealer).t < 17) G.dealer.push(G.shoe.pop()); var d = bjVal(G.dealer).t; o = d > 21 ? 'dealer_bust' : p > d ? 'win' : p === d ? 'push' : 'lose'; }
      var m = {blackjack:2.5, win:2, dealer_bust:2, push:1}[o] || 0, pay = payFor(stake, m);
      dm.balance += pay; dm.bj = null;
      record('blackjack', stake, pay, m, {player:G.player, dealer:G.dealer, pt:bjVal(G.player).t, dt:bjVal(G.dealer).t, outcome:o, doubled:G.doubled});
      return {done:true, outcome:o, payout:pay, profit:pay - stake, mult:m, blackjack:null, final:bjv(G, true), balance:dm.balance};
    };
    if(!/gamesdemo=out/.test(location.search)) ls(STORE, {session:'demo', user:{name:'player123', login:'player123', avatar:''}});
    api = function(method, path, body){
      return new Promise(function(res, rej){
        setTimeout(function(){
          var mine = function(h){ return Object.assign({name:'player123'}, h); };
          if(path === '/feed') return res({recent:dm.history.map(mine).concat(others).slice(0, 12), top:others.concat(dm.history.map(mine)).filter(function(x){ return x.payout > x.bet; }).sort(function(a, b){ return (b.payout - b.bet) - (a.payout - a.bet); }).slice(0, 5), limits:dm.limits});
          if(path === '/me') return res({user:{name:'player123', login:'player123', avatar:''}, balance:dm.balance, limits:Object.assign({wageredToday:dm.wagered}, dm.limits), history:dm.history.slice(0, 15), mines:dm.mines ? mview(dm.mines) : null, blackjack:dm.bj ? bjv(dm.bj) : null});
          if(path === '/play'){
            if(body.bet > dm.balance) return rej(err('not_enough_points'));
            var win, mult, detail;
            if(body.game === 'coinflip'){ var side = rnd(2) ? 'tails' : 'heads'; win = side === body.side; mult = 2; detail = {side:side, pick:body.side}; }
            else if(body.game === 'dice'){ var roll = rnd(10000) / 100; win = roll < body.target; mult = Math.floor(100 / body.target * 10000) / 10000; detail = {roll:roll, target:body.target}; }
            else {
              var drop = function(){ var p = []; for(var i = 0; i < body.rows; i++) p.push(rnd(2)); var sl = p.reduce(function(a, b){ return a + b; }, 0); return {path:p, slot:sl, mult:PLINKO[body.rows][body.risk][sl]}; };
              var nb = body.balls || 1;
              if(nb > 1){
                var drops = []; for(var k = 0; k < nb; k++) drops.push(drop());
                var pay = drops.reduce(function(a, d){ return a + payFor(body.bet, d.mult); }, 0), st = body.bet * nb;
                if(st > dm.balance + 0) return rej(err('not_enough_points'));
                dm.balance += pay - st; dm.wagered += st;
                var det = {rows:body.rows, risk:body.risk, balls:nb, drops:drops}, mm = Math.floor(pay / st * 10000) / 10000;
                record('plinko', st, pay, mm, det);
                return res({win:pay > 0, mult:mm, payout:pay, profit:pay - st, stake:st, result:det, balance:dm.balance, wageredToday:dm.wagered});
              }
              var one = drop(); mult = one.mult; win = true; detail = {rows:body.rows, risk:body.risk, path:one.path, slot:one.slot};
            }
            var payout = win ? payFor(body.bet, mult) : 0;
            dm.balance += payout - body.bet; dm.wagered += body.bet;
            record(body.game, body.bet, payout, win ? mult : 0, detail);
            return res({win:win, mult:mult, payout:payout, profit:payout - body.bet, stake:body.bet, result:detail, balance:dm.balance, wageredToday:dm.wagered});
          }
          if(path === '/predictions') return res({prediction:demoPred(), limits:dm.limits});
          if(path === '/predictions/bet'){
            var P = dm.pred;
            if(P.status !== 'open') return rej(err('prediction_closed'));
            if(P.mine && P.mine.option !== body.option) return rej(err('other_side'));
            if(body.amount > dm.balance) return rej(err('not_enough_points'));
            dm.balance -= body.amount; P.pools[body.option] += body.amount; if(!P.mine){ P.counts[body.option]++; P.mine = {option:body.option, amount:0, payout:0}; } P.mine.amount += body.amount;
            return res({prediction:demoPred(), balance:dm.balance});
          }
          if(path === '/crash/start'){
            if(body.bet > dm.balance) return rej(err('not_enough_points'));
            var u = Math.random(); dm.balance -= body.bet;
            dm.crash = {bet:body.bet, auto:body.auto, crash:Math.min(1000, Math.max(1, Math.floor(100 / (1 - u)) / 100)), start:Date.now() + 1500};
            return res({crash:{bet:body.bet, auto:body.auto, startsIn:1500, elapsed:0, k:0.00006}, balance:dm.balance});
          }
          if(path === '/crash/state' || path === '/crash/cashout'){
            var C = dm.crash; if(!C) return rej(err('no_game'));
            var t = Date.now() - C.start, ct = Math.log(C.crash) / 0.00006;
            var fin = function(at){ var pay = at ? Math.floor(C.bet * at + 1e-7) : 0; dm.balance += pay; dm.crash = null; record('crash', C.bet, pay, at || 0, {crash:C.crash, cashout:at, auto:C.auto}); return res({done:true, crashPoint:C.crash, cashedAt:at, payout:pay, profit:pay - C.bet, bet:C.bet, balance:dm.balance}); };
            if(C.auto && C.auto <= C.crash && t >= Math.log(C.auto) / 0.00006) return fin(C.auto);
            if(t >= ct) return fin(null);
            if(path === '/crash/cashout'){ if(t < 0) return rej(err('not_started')); return fin(Math.floor(Math.exp(0.00006 * t) * 100) / 100); }
            return res({done:false, mult:Math.floor(Math.exp(0.00006 * Math.max(0, t)) * 100) / 100});
          }
          if(path.indexOf('/blackjack/') === 0){
            var act = path.slice(11), G = dm.bj;
            if(act === 'deal'){
              if(G) return rej(err('game_active'));
              if(body.bet > dm.balance) return rej(err('not_enough_points'));
              var shoe = []; for(var i = 0; i < 312; i++) shoe.push(i % 52);
              for(var j = shoe.length - 1; j > 0; j--){ var q = rnd(j + 1), tmp = shoe[j]; shoe[j] = shoe[q]; shoe[q] = tmp; }
              dm.balance -= body.bet; dm.wagered += body.bet;
              G = dm.bj = {bet:body.bet, doubled:false, shoe:shoe, player:[shoe.pop()], dealer:[shoe.pop()]};
              G.player.push(shoe.pop()); G.dealer.push(shoe.pop());
              if(bjNat(G.player) || bjNat(G.dealer)) return res(Object.assign(bjSettle(), {wageredToday:dm.wagered}));
              return res({blackjack:bjv(G), balance:dm.balance, wageredToday:dm.wagered});
            }
            if(!G) return rej(err('no_game'));
            if(act === 'hit'){ G.player.push(G.shoe.pop()); if(bjVal(G.player).t >= 21) return res(bjSettle()); return res({blackjack:bjv(G)}); }
            if(act === 'stand') return res(bjSettle());
            if(act === 'double'){
              if(G.player.length !== 2 || G.doubled) return rej(err('cannot_double'));
              if(G.bet > dm.balance) return rej(err('not_enough_points'));
              dm.balance -= G.bet; dm.wagered += G.bet; G.doubled = true; G.player.push(G.shoe.pop());
              return res(bjSettle());
            }
          }
          if(path === '/mines/start'){
            if(dm.mines) return rej(err('game_active'));
            if(body.bet > dm.balance) return rej(err('not_enough_points'));
            var lay = []; while(lay.length < body.mines){ var t = rnd(25); if(lay.indexOf(t) === -1) lay.push(t); }
            dm.balance -= body.bet; dm.wagered += body.bet;
            dm.mines = {bet:body.bet, mines:body.mines, layout:lay, revealed:[]};
            return res({mines:mview(dm.mines), balance:dm.balance, wageredToday:dm.wagered});
          }
          var g = dm.mines;
          if(!g) return rej(err('no_game'));
          var cash = function(){
            var m = minesMult(g.mines, g.revealed.length), pay = payFor(g.bet, m);
            dm.balance += pay; record('mines', g.bet, pay, m, {mines:g.mines, layout:g.layout, revealed:g.revealed}); dm.mines = null;
            return {cashout:true, payout:pay, mult:m, profit:pay - g.bet, layout:g.layout, revealed:g.revealed, balance:dm.balance, mines:null};
          };
          if(path === '/mines/reveal'){
            if(g.layout.indexOf(body.tile) > -1){ record('mines', g.bet, 0, 0, {mines:g.mines, layout:g.layout, revealed:g.revealed, hit:body.tile}); dm.mines = null; return res({bust:true, tile:body.tile, layout:g.layout, revealed:g.revealed, mines:null}); }
            if(g.revealed.indexOf(body.tile) === -1) g.revealed.push(body.tile);
            if(g.revealed.length === 25 - g.mines) return res(cash());
            return res({safe:true, tile:body.tile, mines:mview(g)});
          }
          if(path === '/mines/cashout') return res(cash());
          rej(err('not_found'));
        }, 300);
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
      notifyAuth(true);
      // logged in from the top bar on another page: go back there
      var back = ss('gm_return'); ss('gm_return', null);
      if(back && back !== location.pathname + location.search){ location.replace(back); return new Promise(function(){}); }
    }).catch(function(){ state.notice = 'Twitch login failed, please try again.'; });
  }
  function logout(){ ls(STORE, null); clearUser(); notifyAuth(false); }
  function clearUser(){ state.me = null; state.meError = ''; state.minesGame = null; state.bjGame = null; state.crashGame = null; render(); }
  function notifyAuth(on){ try{ window.dispatchEvent(new CustomEvent('oscolderst:auth', {detail:{loggedIn:on}})); }catch(e){} }
  function notifyPoints(v){ try{ window.dispatchEvent(new CustomEvent('oscolderst:points', {detail:{balance:v}})); }catch(e){} }
  // daily reward claimed from the top bar
  window.addEventListener('oscolderst:daily', function(e){ if(e.detail && e.detail.balance != null && state.me) setBalance(e.detail.balance, true); });
  // logged out from the top bar
  window.addEventListener('oscolderst:auth', function(e){ if(e.detail && !e.detail.loggedIn && state.me && !ls(STORE)) clearUser(); });

  /* ---------- state ---------- */
  var state = {
    me:null, meError:'',
    feed:{recent:[], top:[], limits:null},
    game:'coinflip',
    bet:100,
    side:'heads',
    target:50,
    rows:12, risk:'medium', balls:1,
    minesCount:3,
    minesGame:null,         // active Mines game from the server
    minesBoard:null,        // last finished board {layout, revealed, hit}
    bjGame:null,            // active Blackjack hand from the server
    bjFinal:null,           // last finished hand
    crashGame:null,         // running Crash round {bet, auto, localStart, k}
    crashLast:null,         // last finished round
    crashAuto:'',           // auto cash-out target the player typed
    prediction:null,        // current Bonus Hunt prediction
    predPick:null, predLoaded:false,
    busy:false,
    notice:'',
    pointsName:'points'
  };
  var saved = ls(STORE + '_prefs');
  if(saved){
    if(saved.game && GAME_NAMES[saved.game]) state.game = saved.game;
    if(saved.bet > 0) state.bet = saved.bet;
    if(saved.target) state.target = saved.target;
    if(PLINKO[saved.rows]) state.rows = saved.rows;
    if(saved.risk && PLINKO[12][saved.risk]) state.risk = saved.risk;
    if([1, 5, 10, 25].indexOf(saved.balls) > -1) state.balls = saved.balls;
    if(saved.minesCount >= 1 && saved.minesCount <= 24) state.minesCount = saved.minesCount;
    if(typeof saved.crashAuto === 'string') state.crashAuto = saved.crashAuto;
  }
  function savePrefs(){ ls(STORE + '_prefs', {game:state.game, bet:state.bet, target:state.target, rows:state.rows, risk:state.risk, balls:state.balls, minesCount:state.minesCount, crashAuto:state.crashAuto}); }

  function limits(){ return (state.me && state.me.limits) || state.feed.limits || {min:10, max:5000, daily:0}; }

  /* ---------- UI ---------- */
  var ICON = {
    twitch:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.3 3 3 6.4v13.3h4.6V22h2.6l2.4-2.3h3.7l5-4.9V3H4.3zm15.4 11-2.9 2.8h-4.6l-2.4 2.4v-2.4H6V4.8h13.7V14zM16.9 7.9v4.9h-1.7V7.9h1.7zm-4.6 0v4.9h-1.7V7.9h1.7z"/></svg>',
    coin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h3.75a1.75 1.75 0 0 1 0 3.5h-2.5a1.75 1.75 0 0 0 0 3.5H14.5"/></svg>',
    dice:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
    plinko:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.6"/><circle cx="8" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/><circle cx="4" cy="15" r="1.6"/><circle cx="12" cy="15" r="1.6"/><circle cx="20" cy="15" r="1.6"/><rect x="3" y="19" width="18" height="2" rx="1"/></svg>',
    mines:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="6"/><path d="M12 3v3M12 20v1M4 13H3M21 13h-1M6.3 7.3l-1.4-1.4M19.1 5.9l-1.4 1.4"/></svg>',
    rocket:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21l5-5"/><path d="M3 15l6 6"/><path d="M14.5 4.5C17 2 21 3 21 3s1 4-1.5 6.5L13 16l-5-5z"/><circle cx="15.5" cy="8.5" r="1.3"/></svg>',
    target:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
    cards:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="11" height="15" rx="2"/><path d="M10 4.4 11 3.6a2 2 0 0 1 2.8.3l6.3 8.1a2 2 0 0 1-.3 2.8l-4.4 3.5"/></svg>',
    gem:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12l4 6-10 12L2 9z" fill="#3ddc84"/><path d="M2 9h20M12 21 8 9l4-6 4 6z" fill="none" stroke="#1f8f52" stroke-width="1.2" stroke-linejoin="round"/><path d="M6 3 8 9M18 3l-2 6" stroke="#1f8f52" stroke-width="1.2"/></svg>',
    bomb:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="14" r="7" fill="#ff4d5e"/><path d="M15 8.5 17.5 6" stroke="#ff4d5e" stroke-width="2.2" stroke-linecap="round"/><path d="M18.5 5l1.5-1.5M19.5 7.5h2M17 3V1.5" stroke="#ffcf80" stroke-width="1.6" stroke-linecap="round"/><circle cx="8.5" cy="11.5" r="1.8" fill="#ffb3ba"/></svg>'
  };
  var TABS = [
    {id:'coinflip', label:'Coinflip', icon:ICON.coin},
    {id:'dice', label:'Dice', icon:ICON.dice},
    {id:'plinko', label:'Plinko', icon:ICON.plinko},
    {id:'mines', label:'Mines', icon:ICON.mines},
    {id:'blackjack', label:'Blackjack', icon:ICON.cards},
    {id:'crash', label:'Crash', icon:ICON.rocket},
    {id:'predict', label:'Predictions', icon:ICON.target}
  ];

  var coinTurns = 0;   // keeps the coin spinning forward between flips

  function render(){
    root.innerHTML = '';
    var acc = renderAccount();   // only shown for errors and notices: the top bar shows name and points
    if(acc) root.appendChild(acc);
    root.appendChild(renderTabs());
    root.appendChild(renderBoard());
    root.appendChild(renderLists());
  }

  function renderAccount(){
    var bar = el('div', 'gm-account');
    var me = state.me, auth = ls(STORE);
    if(auth && !me && state.meError){
      var et = el('div', 'gm-account-txt');
      et.appendChild(el('b', null, 'Couldn’t load your points'));
      et.appendChild(el('span', 'gm-err-detail', state.meError));
      bar.appendChild(et);
      var retry = btn('gm-twitch gm-retry', 'Try again');
      retry.addEventListener('click', function(){ state.meError = ''; loadMe(); });
      bar.appendChild(retry);
      var lo = btn('gm-logout', 'Log out'); lo.addEventListener('click', logout);
      bar.appendChild(lo);
      return bar;
    }
    if(me && me.banned){
      bar.appendChild(el('p', 'gm-notice', 'Your account can’t play right now. If you think this is a mistake, open a support ticket.'));
      return bar;
    }
    if(!me && state.notice){
      bar.appendChild(el('p', 'gm-notice', state.notice)); state.notice = '';
      return bar;
    }
    return null;
  }
  function setBalance(v, up){
    notifyPoints(v);
    if(!state.me) return;
    state.me.balance = v;
    var b = root.querySelector('.gm-balance-val');
    if(!b) return;
    b.textContent = fmt(v);
    if(up != null){ b.classList.remove('is-up', 'is-down'); void b.offsetWidth; b.classList.add(up ? 'is-up' : 'is-down'); }
  }

  // games turned off in the admin panel are hidden (one already running stays reachable to finish it)
  function visibleTabs(){
    var off = limits().disabled || [];
    return TABS.filter(function(t){ return off.indexOf(t.id) === -1 || (t.id === 'mines' && state.minesGame) || (t.id === 'blackjack' && state.bjGame) || (t.id === 'crash' && state.crashGame); });
  }
  function renderTabs(){
    var tabs = el('div', 'gm-tabs'); tabs.setAttribute('role', 'tablist');
    var shown = visibleTabs();
    if(!shown.some(function(t){ return t.id === state.game; }) && shown.length) state.game = shown[0].id;
    shown.forEach(function(t){
      var b = btn('gm-tab' + (state.game === t.id ? ' is-on' : '') + (t.soon ? ' is-soon' : ''), t.icon + '<span>' + t.label + '</span>' + (t.soon ? '<small>Soon</small>' : ((t.id === 'mines' && state.minesGame) || (t.id === 'blackjack' && state.bjGame) || (t.id === 'crash' && state.crashGame) ? '<i class="gm-tab-dot" title="Game in progress"></i>' : '')));
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(state.game === t.id));
      if(t.soon) b.disabled = true;
      else b.addEventListener('click', function(){ if(state.busy) return; state.game = t.id; savePrefs(); render(); onTabShown(); });
      tabs.appendChild(b);
    });
    return tabs;
  }

  /* ---------- board ---------- */
  function renderBoard(){
    if(state.game === 'predict') return renderPredictBoard();
    var board = el('div', 'gm-board');
    var stage = el('div', 'gm-stage gm-stage--' + state.game);
    var controls = el('div', 'gm-controls');
    var g = state.game;
    if(g === 'coinflip') renderCoinStage(stage);
    else if(g === 'dice') renderDiceStage(stage);
    else if(g === 'plinko') renderPlinkoStage(stage);
    else if(g === 'mines') renderMinesStage(stage);
    else if(g === 'crash') renderCrashStage(stage);
    else renderBJStage(stage);

    var activeMines = g === 'mines' && state.minesGame, activeBJ = g === 'blackjack' && state.bjGame, activeCrash = g === 'crash' && state.crashGame;
    controls.appendChild(betInput(activeMines ? state.minesGame.bet : activeBJ ? state.bjGame.bet : activeCrash ? state.crashGame.bet : null));
    if(g === 'crash'){
      controls.appendChild(el('label', 'gm-label', 'Auto cash out (optional)'));
      var autoRow = el('div', 'gm-bet');
      var auto = el('input', 'gm-bet-input gm-auto'); auto.type = 'number'; auto.min = '1.01'; auto.max = '1000'; auto.step = '0.01'; auto.inputMode = 'decimal';
      auto.placeholder = 'e.g. 2.00'; auto.value = activeCrash ? (state.crashGame.auto || '') : state.crashAuto; auto.disabled = !!activeCrash;
      auto.setAttribute('aria-label', 'Auto cash out multiplier');
      auto.addEventListener('input', function(){ state.crashAuto = auto.value; savePrefs(); updateSummary(); });
      autoRow.appendChild(auto);
      autoRow.appendChild(el('span', 'gm-auto-x', '×'));
      controls.appendChild(autoRow);
    }

    if(g === 'coinflip'){
      controls.appendChild(el('label', 'gm-label', 'Pick a side'));
      var sides = el('div', 'gm-seg gm-seg--2');
      ['heads', 'tails'].forEach(function(s){
        var b = btn('gm-seg-btn' + (state.side === s ? ' is-on' : ''), '<span class="gm-mini-coin gm-mini-coin--' + s + '">' + (s === 'heads' ? 'H' : 'T') + '</span>' + (s === 'heads' ? 'Heads' : 'Tails'));
        b.addEventListener('click', function(){ state.side = s; segOn(sides, b); });
        sides.appendChild(b);
      });
      controls.appendChild(sides);
    } else if(g === 'dice'){
      var lab = el('label', 'gm-label'); lab.appendChild(document.createTextNode('Roll under ')); var tv = el('b', 'gm-target-val', String(state.target)); lab.appendChild(tv);
      controls.appendChild(lab);
      var range = el('input', 'gm-range'); range.type = 'range'; range.min = 5; range.max = 95; range.step = 1; range.value = state.target;
      range.setAttribute('aria-label', 'Roll under');
      range.addEventListener('input', function(){ state.target = Number(range.value); tv.textContent = range.value; savePrefs(); updateSummary(); updateDiceZone(); });
      controls.appendChild(range);
    } else if(g === 'plinko'){
      controls.appendChild(el('label', 'gm-label', 'Risk'));
      var risks = el('div', 'gm-seg gm-seg--3');
      ['low', 'medium', 'high'].forEach(function(r){
        var b = btn('gm-seg-btn' + (state.risk === r ? ' is-on' : ''), r.charAt(0).toUpperCase() + r.slice(1));
        b.addEventListener('click', function(){ if(state.busy) return; state.risk = r; savePrefs(); segOn(risks, b); rebuildPlinko(); updateSummary(); });
        risks.appendChild(b);
      });
      controls.appendChild(risks);
      controls.appendChild(el('label', 'gm-label', 'Rows'));
      var rows = el('div', 'gm-seg gm-seg--3');
      [8, 12, 16].forEach(function(n){
        var b = btn('gm-seg-btn' + (state.rows === n ? ' is-on' : ''), String(n));
        b.addEventListener('click', function(){ if(state.busy) return; state.rows = n; savePrefs(); segOn(rows, b); rebuildPlinko(); updateSummary(); });
        rows.appendChild(b);
      });
      controls.appendChild(rows);
      controls.appendChild(el('label', 'gm-label', 'Balls'));
      var balls = el('div', 'gm-seg gm-seg--4');
      [1, 5, 10, 25].forEach(function(n){
        var b = btn('gm-seg-btn' + (state.balls === n ? ' is-on' : ''), String(n));
        b.addEventListener('click', function(){ if(state.busy) return; state.balls = n; savePrefs(); segOn(balls, b); updateSummary(); updatePlayButton(); });
        balls.appendChild(b);
      });
      controls.appendChild(balls);
    } else if(g === 'mines'){
      var ml = el('label', 'gm-label'); ml.appendChild(document.createTextNode('Mines ')); var mv = el('b', 'gm-target-val', String(activeMines ? state.minesGame.mines : state.minesCount)); ml.appendChild(mv);
      controls.appendChild(ml);
      var mr = el('input', 'gm-range'); mr.type = 'range'; mr.min = 1; mr.max = 24; mr.step = 1; mr.value = activeMines ? state.minesGame.mines : state.minesCount;
      mr.setAttribute('aria-label', 'Number of mines'); mr.disabled = !!activeMines;
      mr.addEventListener('input', function(){ state.minesCount = Number(mr.value); mv.textContent = mr.value; savePrefs(); updateSummary(); });
      controls.appendChild(mr);
    }

    var sum = el('div', 'gm-summary');
    sum.innerHTML = '<div><span data-l="a"></span><b data-k="a"></b></div><div><span data-l="b"></span><b data-k="b"></b></div><div><span data-l="c"></span><b data-k="c"></b></div>';
    controls.appendChild(sum);

    if(g === 'blackjack'){
      var acts = el('div', 'gm-seg gm-seg--3 gm-bj-actions');
      [['hit', 'Hit'], ['stand', 'Stand'], ['double', 'Double']].forEach(function(a){
        var b = btn('gm-seg-btn gm-bj-btn', a[1]); b.dataset.act = a[0];
        b.addEventListener('click', function(){ bjAction(a[0]); });
        acts.appendChild(b);
      });
      controls.appendChild(acts);
    }

    var play = el('button', 'gm-play'); play.type = 'button';
    if(!state.me){ play.textContent = 'Log in with Twitch to play'; play.addEventListener('click', login); }
    else if(g === 'mines'){ play.addEventListener('click', activeMines ? minesCashout : minesStart); }
    else if(g === 'blackjack'){ play.addEventListener('click', bjDeal); }
    else if(g === 'crash'){ play.addEventListener('click', function(){ if(state.crashGame) crashCashout(); else crashStart(); }); }
    else play.addEventListener('click', doPlay);
    controls.appendChild(play);
    var msg = el('p', 'gm-msg'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    controls.appendChild(msg);

    board.appendChild(stage);
    board.appendChild(controls);
    setTimeout(function(){ updateSummary(); updatePlayButton(); });
    return board;
  }
  function segOn(group, b){ group.querySelectorAll('.gm-seg-btn').forEach(function(x){ x.classList.toggle('is-on', x === b); }); }

  function betInput(lockedBet){
    var locked = lockedBet != null;
    var L = limits(), wrap = el('div', 'gm-field');
    wrap.appendChild(el('label', 'gm-label', 'Bet amount'));
    var row = el('div', 'gm-bet');
    var input = el('input', 'gm-bet-input'); input.type = 'number'; input.min = L.min; input.max = L.max; input.step = 1; input.inputMode = 'numeric';
    input.value = locked ? lockedBet : state.bet; input.setAttribute('aria-label', 'Bet amount'); input.disabled = locked;
    input.addEventListener('input', function(){ state.bet = Math.floor(Number(input.value) || 0); savePrefs(); updateSummary(); });
    row.appendChild(input);
    [['½', function(b){ return Math.floor(b / 2); }], ['2×', function(b){ return b * 2; }], ['Max', function(){ return Math.min(L.max, state.me ? state.me.balance : L.max); }]].forEach(function(x){
      var q = btn('gm-quick', x[0]); q.disabled = !!locked;
      q.addEventListener('click', function(){ state.bet = Math.max(L.min, Math.min(L.max, x[1](state.bet || L.min))); input.value = state.bet; savePrefs(); updateSummary(); });
      row.appendChild(q);
    });
    wrap.appendChild(row);
    return wrap;
  }

  function shortMult(m){ return m >= 10 ? String(Math.floor(m)) : m >= 1 ? String(Math.floor(m * 10) / 10) : String(Math.floor(m * 10) / 10).replace(/^0/, ''); }
  function multText(m){ return (m >= 100 ? Math.round(m) : m >= 10 ? m.toFixed(1) : m.toFixed(2)) + '×'; }
  function updateSummary(){
    var cell = function(k, label, val){ var l = root.querySelector('.gm-summary [data-l="' + k + '"]'), v = root.querySelector('.gm-summary [data-k="' + k + '"]'); if(l){ l.textContent = label; v.textContent = val; } };
    var b = state.bet || 0, g = state.game, maxWin = limits().maxWin || Infinity;
    if(g === 'coinflip' || g === 'dice'){
      var m = g === 'coinflip' ? 2 * (1 - EDGE) : Math.floor(100 * (1 - EDGE) / state.target * 10000) / 10000;
      cell('a', 'Win chance', (g === 'coinflip' ? 50 : state.target) + '%');
      cell('b', 'Multiplier', m.toFixed(2) + '×');
      cell('c', 'Win', fmt(Math.min(payFor(b, m), maxWin)));
    } else if(g === 'plinko'){
      var t = PLINKO[state.rows][state.risk], top = Math.max.apply(null, t);
      cell('a', 'Top', multText(top));
      if(state.balls > 1) cell('b', 'Total bet', fmt(b * state.balls));
      else cell('b', 'Lowest', multText(Math.min.apply(null, t)));
      cell('c', 'Max win', fmt(Math.min(payFor(b, top), maxWin) * state.balls));
    } else if(g === 'crash'){
      var a = parseFloat(state.crashAuto), cg = state.crashGame;
      if(cg){
        cell('a', 'Bet', fmt(cg.bet));
        cell('b', 'Auto cash out', cg.auto ? cg.auto.toFixed(2) + '×' : 'Off');
        cell('c', 'Cash out now', fmt(payFor(cg.bet, crashCurrent() || 1)));
      } else if(a >= 1.01){
        cell('a', 'Win chance', (Math.round(10000 / a) / 100) + '%');
        cell('b', 'Auto cash out', a.toFixed(2) + '×');
        cell('c', 'Win', fmt(Math.min(payFor(b, a), maxWin)));
      } else {
        cell('a', 'Auto cash out', 'Off');
        cell('b', 'Cash out', 'Any time');
        cell('c', 'Max multiplier', '1000×');
      }
    } else if(g === 'blackjack'){
      var bj = state.bjGame;
      if(bj){
        cell('a', 'Your hand', totalText(bj.playerTotal, bj.playerSoft));
        cell('b', 'Dealer shows', String(bj.dealerTotal));
        cell('c', 'Bet', fmt(bj.bet));
      } else {
        cell('a', 'Blackjack pays', '3:2');
        cell('b', 'Win pays', '1:1');
        cell('c', 'Dealer stands', 'on 17');
      }
    } else {
      var gm = state.minesGame;
      if(gm){
        cell('a', 'Gems found', gm.revealed.length + ' / ' + (25 - gm.mines));
        cell('b', 'Next tile', gm.next ? gm.next.toFixed(2) + '×' : '—');
        cell('c', 'Cash out', fmt(gm.payoutNow));
      } else {
        var first = minesMult(state.minesCount, 1);
        cell('a', 'Safe tiles', String(25 - state.minesCount));
        cell('b', 'First tile', first.toFixed(2) + '×');
        cell('c', 'Win (1 tile)', fmt(payFor(b, first)));
      }
    }
  }
  function updatePlayButton(){
    var p = root.querySelector('.gm-play');
    if(!p || !state.me) return;
    var g = state.game;
    if(g === 'crash'){
      var cg = state.crashGame;
      p.classList.toggle('is-cashout', !!cg);
      if(!cg){ p.textContent = 'Start'; p.disabled = state.busy; }
      else { var m = crashCurrent(); p.textContent = m ? 'Cash out ' + fmt(payFor(cg.bet, m)) : 'Starting…'; p.disabled = state.busy || !m; }
      return;
    }
    if(g === 'coinflip') p.textContent = 'Flip coin';
    else if(g === 'dice') p.textContent = 'Roll dice';
    else if(g === 'plinko') p.textContent = state.balls > 1 ? 'Drop ' + state.balls + ' balls' : 'Drop ball';
    else if(g === 'blackjack'){
      var live = !!state.bjGame, acts = root.querySelector('.gm-bj-actions');
      p.textContent = 'Deal'; p.hidden = live; p.disabled = state.busy;
      if(acts){
        acts.hidden = !live;
        acts.querySelectorAll('.gm-bj-btn').forEach(function(b){
          b.disabled = !live || state.busy || (b.dataset.act === 'double' && (!state.bjGame.canDouble || state.me.balance < state.bjGame.baseBet));
        });
      }
    }
    else if(state.minesGame){
      p.textContent = state.minesGame.revealed.length ? 'Cash out ' + fmt(state.minesGame.payoutNow) : 'Pick a tile';
      p.disabled = !state.minesGame.revealed.length || state.busy;
      p.classList.add('is-cashout');
    } else { p.textContent = 'Start game'; p.disabled = state.busy; p.classList.remove('is-cashout'); }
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
    coinTurns += 8 + ((side === 'tails') !== showingTails ? 1 : 0);
    if(!coin){ done(); return; }
    coin.classList.add('is-flipping');
    coin.style.transform = 'rotateY(' + (coinTurns * 180) + 'deg)';
    setTimeout(function(){ coin.classList.remove('is-flipping'); done(); }, reduceMotion() ? 50 : 1300);
  }

  /* --- dice stage --- */
  function renderDiceStage(stage){
    stage.appendChild(el('div', 'gm-roll', '—'));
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
    if(!marker){ done(); return; }
    marker.classList.remove('is-win', 'is-lose');
    marker.style.left = roll + '%';
    var t0 = performance.now(), dur = reduceMotion() ? 1 : 700;
    (function tick(now){
      var k = Math.min(1, (now - t0) / dur);
      num.textContent = (k < 1 ? Math.random() * 100 : roll).toFixed(2);
      if(k < 1) requestAnimationFrame(tick);
      else { marker.classList.add(win ? 'is-win' : 'is-lose'); num.className = 'gm-roll ' + (win ? 'is-win' : 'is-lose'); done(); }
    })(t0);
  }

  /* --- plinko stage --- */
  // Geometry in % of the board: n rows of pegs (row i has i+3 pegs), n+1 slots underneath.
  function plinkoGeo(n){ var w = 100 / (n + 1); return {w:w, top:5, h:(84 - 5) / (n - 1)}; }
  function renderPlinkoStage(stage){
    var board = el('div', 'gm-plinko');
    stage.appendChild(board);
    stage.appendChild(el('div', 'gm-result', ' '));
    buildPlinko(board);
  }
  function rebuildPlinko(){ var b = root.querySelector('.gm-plinko'); if(b) buildPlinko(b); }
  function buildPlinko(board){
    var n = state.rows, G = plinkoGeo(n), t = PLINKO[n][state.risk], top = Math.max.apply(null, t);
    board.innerHTML = '';
    board.style.setProperty('--peg', (n === 16 ? 7 : n === 12 ? 8 : 10) + 'px');
    for(var i = 0; i < n; i++){
      for(var j = 0; j < i + 3; j++){
        var p = el('span', 'gm-peg');
        p.style.left = (50 + (j - (i + 2) / 2) * G.w) + '%';
        p.style.top = (G.top + i * G.h) + '%';
        board.appendChild(p);
      }
    }
    var slots = el('div', 'gm-slots gm-slots--' + n);
    t.forEach(function(m, k){
      var s = el('span', 'gm-slot');
      s.appendChild(el('b', 'gm-slot-full', multText(m).replace('×', '')));
      s.appendChild(el('b', 'gm-slot-short', shortMult(m)));
      var heat = Math.min(1, Math.log(m + 1) / Math.log(top + 1));
      s.style.setProperty('--heat', heat.toFixed(3));
      s.title = m + '×';
      s.dataset.k = k;
      slots.appendChild(s);
    });
    slots.style.gridTemplateColumns = 'repeat(' + (n + 1) + ', minmax(0,1fr))';
    board.appendChild(slots);
  }
  function dropBall(path, slot, done){
    var board = root.querySelector('.gm-plinko');
    if(!board){ done(); return; }
    var n = path.length, G = plinkoGeo(n);
    var pts = [{x:50, y:G.top - G.h * 0.9}], r = 0;
    for(var i = 0; i < n; i++){
      pts.push({x:50 + (r - i / 2) * G.w, y:G.top + i * G.h - G.h * 0.32});
      r += path[i];
    }
    pts.push({x:50 + (r - n / 2) * G.w, y:93});
    var ball = el('span', 'gm-ball');
    board.appendChild(ball);
    var seg = reduceMotion() ? 0 : (n === 16 ? 95 : n === 12 ? 120 : 150), idx = 0, t0 = null;
    function place(x, y){ ball.style.left = x + '%'; ball.style.top = y + '%'; }
    place(pts[0].x, pts[0].y);
    if(!seg){ place(pts[pts.length - 1].x, pts[pts.length - 1].y); land(); return; }
    function step(now){
      if(t0 == null) t0 = now;
      var k = (now - t0) / seg;
      if(k >= 1){ idx++; t0 = now; k = 0; if(idx >= pts.length - 1){ place(pts[pts.length - 1].x, pts[pts.length - 1].y); land(); return; } }
      var a = pts[idx], b = pts[idx + 1];
      // x moves smoothly, y falls with a small hop off the peg
      var x = a.x + (b.x - a.x) * k;
      var y = a.y + (b.y - a.y) * (k * k) - Math.sin(Math.PI * k) * G.h * 0.25 * (idx > 0 ? 1 : 0);
      place(x, y);
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
    function land(){
      var s = board.querySelector('.gm-slot[data-k="' + slot + '"]');
      if(s){ s.classList.remove('is-hit'); void s.offsetWidth; s.classList.add('is-hit'); }
      setTimeout(function(){ ball.remove(); }, 450);
      done();
    }
  }

  /* --- mines stage --- */
  function renderMinesStage(stage){
    var grid = el('div', 'gm-mines');
    for(var t = 0; t < 25; t++){
      var b = btn('gm-tile', '', 'Tile ' + (t + 1));
      b.dataset.t = t;
      b.addEventListener('click', onTile);
      grid.appendChild(b);
    }
    stage.appendChild(grid);
    stage.appendChild(el('div', 'gm-result', ' '));
    setTimeout(paintMines);
  }
  function paintMines(){
    var grid = root.querySelector('.gm-mines');
    if(!grid) return;
    var gm = state.minesGame, fin = state.minesBoard;
    grid.classList.toggle('is-live', !!gm);
    grid.querySelectorAll('.gm-tile').forEach(function(b){
      var t = Number(b.dataset.t);
      b.className = 'gm-tile'; b.innerHTML = '';
      if(gm){
        if(gm.revealed.indexOf(t) > -1){ b.classList.add('is-gem'); b.innerHTML = ICON.gem; }
        b.disabled = gm.revealed.indexOf(t) > -1 || state.busy;
      } else if(fin){
        if(fin.layout.indexOf(t) > -1){ b.classList.add('is-mine'); b.innerHTML = ICON.bomb; if(t === fin.hit) b.classList.add('is-hit'); }
        else { b.classList.add('is-gem'); b.innerHTML = ICON.gem; }
        if(fin.revealed.indexOf(t) === -1 && t !== fin.hit) b.classList.add('is-dim');
        b.disabled = true;
      } else b.disabled = true;
    });
  }
  function onTile(e){
    var t = Number(e.currentTarget.dataset.t);
    if(!state.minesGame || state.busy) return;
    state.busy = true; setMsg('');
    e.currentTarget.classList.add('is-pending');
    api('POST', '/mines/reveal', {tile:t}).then(function(r){
      state.busy = false;
      if(r.bust){
        state.minesBoard = {layout:r.layout, revealed:r.revealed, hit:r.tile};
        var bet = state.minesGame.bet; state.minesGame = null;
        pushHistory('mines', bet, 0, 0, {mines:r.layout.length, layout:r.layout, revealed:r.revealed, hit:r.tile});
        setResult('Boom! You hit a mine and lost ' + fmt(bet), 'lose');
        afterMinesChange(false);
      } else if(r.cashout) finishCashout(r);
      else { state.minesGame = r.mines; afterMinesChange(); }
    }).catch(function(x){ state.busy = false; minesError(x); });
  }
  function minesStart(){
    if(state.busy || !state.me) return;
    var L = limits(), bet = Math.floor(state.bet);
    if(!(bet >= L.min && bet <= L.max)){ setMsg('Bets go from ' + fmt(L.min) + ' to ' + fmt(L.max) + ' ' + state.pointsName + '.', 'err'); return; }
    if(bet > state.me.balance){ setMsg(ERRORS.not_enough_points, 'err'); return; }
    state.busy = true; setMsg(''); setResult(' ');
    api('POST', '/mines/start', {bet:bet, mines:state.minesCount}).then(function(r){
      state.busy = false; state.minesGame = r.mines; state.minesBoard = null;
      setBalance(r.balance, false);
      if(state.me.limits) state.me.limits.wageredToday = r.wageredToday;
      setResult('Pick tiles to find gems — cash out any time.', '');
      afterMinesChange(); updateRulesInPlace();
    }).catch(function(x){ state.busy = false; minesError(x); });
  }
  function minesCashout(){
    if(state.busy || !state.minesGame || !state.minesGame.revealed.length) return;
    state.busy = true; setMsg(''); updatePlayButton();
    api('POST', '/mines/cashout', {}).then(function(r){ state.busy = false; finishCashout(r); })
      .catch(function(x){ state.busy = false; minesError(x); });
  }
  function finishCashout(r){
    var bet = state.minesGame ? state.minesGame.bet : 0;
    state.minesBoard = {layout:r.layout, revealed:r.revealed, hit:null};
    state.minesGame = null;
    setBalance(r.balance, true);
    pushHistory('mines', bet, r.payout, r.mult, {mines:r.layout.length, layout:r.layout, revealed:r.revealed});
    setResult('You cashed out ' + fmt(r.payout) + ' (' + r.mult.toFixed(2) + '×)', 'win');
    afterMinesChange(true);
  }
  function afterMinesChange(finished){
    var bet = root.querySelector('.gm-bet-input'), mr = root.querySelector('.gm-stage--mines + .gm-controls .gm-range');
    var live = !!state.minesGame;
    root.querySelectorAll('.gm-controls .gm-quick').forEach(function(q){ q.disabled = live; });
    if(bet){ bet.disabled = live; if(live) bet.value = state.minesGame.bet; else bet.value = state.bet; }
    if(mr) mr.disabled = live;
    var tab = root.querySelector('.gm-tab.is-on'); if(tab){ var d = tab.querySelector('.gm-tab-dot'); if(live && !d){ tab.insertAdjacentHTML('beforeend', '<i class="gm-tab-dot" title="Game in progress"></i>'); } else if(!live && d) d.remove(); }
    var p = root.querySelector('.gm-play');
    if(p){ var c = p.cloneNode(true); p.replaceWith(c); c.addEventListener('click', live ? minesCashout : minesStart); }
    paintMines(); updateSummary(); updatePlayButton();
    if(finished != null){ renderListsInPlace(); setTimeout(loadFeed, 800); }
  }
  function minesError(x){
    if(x.code === 'game_active' && x.data && x.data.mines){ state.minesGame = x.data.mines; afterMinesChange(); return; }
    if(x.code === 'no_game'){ state.minesGame = null; afterMinesChange(); }
    if(x.code === 'not_enough_points' && x.data && x.data.balance != null) setBalance(x.data.balance);
    paintMines(); updatePlayButton();
    setMsg(ERRORS[x.code] || 'Something went wrong. Try again.', 'err');
  }

  /* --- blackjack stage --- */
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SUITS = ['♠', '♥', '♦', '♣'];
  var bjShown = {p:0, d:0};   // cards already on the table (only new ones animate)
  function totalText(t, soft){ return soft && t < 21 ? (t - 10) + ' / ' + t : String(t); }
  function renderBJStage(stage){
    var t = el('div', 'gm-bj');
    t.innerHTML = '<div class="gm-bj-hand gm-bj-hand--dealer"><span class="gm-bj-label">Dealer <b></b></span><div class="gm-cards"></div></div>' +
      '<div class="gm-bj-hand gm-bj-hand--player"><span class="gm-bj-label">You <b></b></span><div class="gm-cards"></div></div>';
    stage.appendChild(t);
    stage.appendChild(el('div', 'gm-result', ' '));
    bjShown = {p:0, d:0};
    setTimeout(function(){
      var v = state.bjGame || (state.bjFinal && state.bjFinal.view);
      if(v) paintBJ(v, !!state.bjGame, true);
      if(!state.bjGame && state.bjFinal) setResult(state.bjFinal.text, state.bjFinal.kind);
    });
  }
  function cardEl(c, delay){
    var card = el('span', 'gm-card');
    if(c == null){ card.classList.add('is-back'); }
    else {
      var r = RANKS[c % 13], su = Math.floor(c / 13) % 4;
      if(su === 1 || su === 2) card.classList.add('is-red');
      card.innerHTML = '<b>' + r + '</b><i>' + SUITS[su] + '</i><em>' + SUITS[su] + '</em>';
      card.setAttribute('aria-label', r + ' of ' + ['spades', 'hearts', 'diamonds', 'clubs'][su]);
    }
    if(delay != null){ card.classList.add('is-new'); card.style.animationDelay = delay + 'ms'; }
    return card;
  }
  // Draws both hands; cards beyond what is already on the table slide in one after another.
  function paintBJ(v, live, instant){
    var dWrap = root.querySelector('.gm-bj-hand--dealer .gm-cards'), pWrap = root.querySelector('.gm-bj-hand--player .gm-cards');
    if(!dWrap) return 0;
    var step = reduceMotion() || instant ? 0 : 260, k = 0;
    var dealer = v.dealer.slice(); if(live) dealer.push(null);
    var newP = Math.max(0, v.player.length - bjShown.p), newD = Math.max(0, dealer.length - bjShown.d);
    pWrap.innerHTML = ''; dWrap.innerHTML = '';
    v.player.forEach(function(c, i){ pWrap.appendChild(cardEl(c, i >= bjShown.p && step ? (k++) * step : null)); });
    // when the hidden card is turned over it counts as new
    dealer.forEach(function(c, i){ var fresh = i >= bjShown.d || (i === 1 && !live && bjShown.d >= 2 && bjShown.dHidden); dWrap.appendChild(cardEl(c, fresh && step ? (k++) * step : null)); });
    bjShown = {p:v.player.length, d:dealer.length, dHidden:live};
    root.querySelector('.gm-bj-hand--player .gm-bj-label b').textContent = totalText(v.playerTotal, v.playerSoft);
    root.querySelector('.gm-bj-hand--dealer .gm-bj-label b').textContent = String(v.dealerTotal);
    return k * step;
  }
  function bjDeal(){
    if(state.busy || !state.me) return;
    var L = limits(), bet = Math.floor(state.bet);
    if(!(bet >= L.min && bet <= L.max)){ setMsg('Bets go from ' + fmt(L.min) + ' to ' + fmt(L.max) + ' ' + state.pointsName + '.', 'err'); return; }
    if(bet > state.me.balance){ setMsg(ERRORS.not_enough_points, 'err'); return; }
    state.busy = true; setMsg(''); setResult(' '); state.bjFinal = null; bjShown = {p:0, d:0};
    updatePlayButton();
    api('POST', '/blackjack/deal', {bet:bet}).then(function(r){
      state.busy = false;
      if(state.me.limits && r.wageredToday != null) state.me.limits.wageredToday = r.wageredToday;
      if(r.balance != null) setBalance(r.balance, r.done ? r.payout >= bet : false);
      if(r.done) bjFinish(r, bet);
      else { state.bjGame = r.blackjack; paintBJ(r.blackjack, true); afterBJChange(); }
    }).catch(function(x){ state.busy = false; bjError(x); });
  }
  function bjAction(act){
    if(state.busy || !state.bjGame) return;
    state.busy = true; setMsg(''); updatePlayButton();
    var stake = state.bjGame.bet;
    api('POST', '/blackjack/' + act, {}).then(function(r){
      state.busy = false;
      if(r.balance != null) setBalance(r.balance, r.done ? r.payout > 0 : false);
      if(r.done) bjFinish(r, r.final ? r.final.bet : stake);
      else { state.bjGame = r.blackjack; paintBJ(r.blackjack, true); afterBJChange(); }
    }).catch(function(x){ state.busy = false; bjError(x); });
  }
  var BJ_TEXT = {
    blackjack:['Blackjack! You won ', 'win'], win:['You win! You got ', 'win'], dealer_bust:['Dealer busts — you got ', 'win'],
    push:['Push — your bet is back (', 'push'], lose:['Dealer wins', 'lose'], bust:['Bust! You lost ', 'lose'], dealer_blackjack:['Dealer has blackjack', 'lose']
  };
  function bjFinish(r, stake){
    state.bjGame = null;
    var t = BJ_TEXT[r.outcome] || ['Hand over', ''];
    var text = r.outcome === 'push' ? t[0] + fmt(r.payout) + ')' : r.payout > 0 ? t[0] + fmt(r.payout) : r.outcome === 'bust' ? t[0] + fmt(stake) : t[0] + ' — you lost ' + fmt(stake);
    state.bjFinal = {view:r.final, text:text, kind:t[1] === 'push' ? '' : t[1]};
    var wait = paintBJ(r.final, false);
    state.busy = true; afterBJChange();
    setTimeout(function(){
      state.busy = false;
      setResult(text, state.bjFinal.kind);
      pushHistory('blackjack', stake, r.payout, r.mult, {player:r.final.player, dealer:r.final.dealer, pt:r.final.playerTotal, dt:r.final.dealerTotal, outcome:r.outcome, doubled:r.final.doubled});
      afterBJChange(); renderListsInPlace(); updateRulesInPlace();
      setTimeout(loadFeed, 800);
    }, wait + 250);
  }
  function afterBJChange(){
    var live = !!state.bjGame, bet = root.querySelector('.gm-bet-input');
    root.querySelectorAll('.gm-controls .gm-quick').forEach(function(q){ q.disabled = live; });
    if(bet){ bet.disabled = live; bet.value = live ? state.bjGame.bet : state.bet; }
    var tab = root.querySelector('.gm-tab.is-on'); if(tab){ var d = tab.querySelector('.gm-tab-dot'); if(live && !d) tab.insertAdjacentHTML('beforeend', '<i class="gm-tab-dot" title="Game in progress"></i>'); else if(!live && d) d.remove(); }
    updateSummary(); updatePlayButton();
  }
  function bjError(x){
    if(x.code === 'game_active' && x.data && x.data.blackjack){ state.bjGame = x.data.blackjack; paintBJ(state.bjGame, true, true); afterBJChange(); return; }
    if(x.code === 'no_game'){ state.bjGame = null; }
    if(x.code === 'not_enough_points' && x.data && x.data.balance != null) setBalance(x.data.balance);
    afterBJChange();
    setMsg(x.code === 'cannot_double' ? 'You can only double on your first two cards.' : ERRORS[x.code] || 'Something went wrong. Try again.', 'err');
  }

  /* --- crash --- */
  var crashRaf = null, crashPollTimer = null, crashLastPaint = 0;
  function crashLocal(v){ return {bet:v.bet, auto:v.auto, k:v.k, localStart:Date.now() + (v.startsIn || 0) - (v.elapsed || 0)}; }
  function crashCurrent(){
    var g = state.crashGame; if(!g) return 0;
    var t = Date.now() - g.localStart;
    return t < 0 ? 0 : Math.floor(Math.exp(g.k * t) * 100) / 100;
  }
  function renderCrashStage(stage){
    stage.innerHTML = '<div class="gm-crash"><svg class="gm-crash-graph" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><path class="gm-crash-fill"/><path class="gm-crash-line"/></svg><div class="gm-crash-plot"><i class="gm-crash-dot" hidden></i></div>' +
      '<div class="gm-crash-center"><div class="gm-crash-mult">1.00×</div><div class="gm-crash-sub">Place a bet to start</div></div></div><div class="gm-result"> </div>';
    setTimeout(function(){ if(state.crashGame) crashRun(); else paintCrashIdle(); });
  }
  function drawCrash(k, t, mult, cls){
    var line = root.querySelector('.gm-crash-line'), fill = root.querySelector('.gm-crash-fill'), wrap = root.querySelector('.gm-crash'), dot = root.querySelector('.gm-crash-dot');
    if(!line) return;
    var maxT = Math.max(t * 1.15, 4000), maxM = Math.max(1 + (mult - 1) * 1.2, 1.5), pts = [];
    for(var i = 0; i <= 40; i++){
      var tau = t * i / 40, y = Math.exp(k * tau);
      pts.push((tau / maxT * 100).toFixed(2) + ' ' + (58 - (y - 1) / (maxM - 1) * 52).toFixed(2));
    }
    var d = 'M' + pts.join(' L');
    line.setAttribute('d', d);
    if(dot){ var last = pts[pts.length - 1].split(' '); dot.style.left = last[0] + '%'; dot.style.top = (last[1] / 60 * 100) + '%'; dot.hidden = t <= 0; }
    fill.setAttribute('d', d + ' L' + (t / maxT * 100).toFixed(2) + ' 60 L0 60 Z');
    wrap.className = 'gm-crash' + (cls ? ' ' + cls : '');
  }
  function paintCrashIdle(){
    var m = root.querySelector('.gm-crash-mult'), sub = root.querySelector('.gm-crash-sub'), L = state.crashLast;
    if(!m) return;
    if(L){
      var k = 0.00006, end = Math.log(L.cashedAt || L.crashPoint) / k;
      drawCrash(k, end, L.cashedAt || L.crashPoint, L.cashedAt ? 'is-win' : 'is-crashed');
      m.textContent = (L.cashedAt || L.crashPoint).toFixed(2) + '×';
      sub.textContent = L.cashedAt ? 'Cashed out · crashed at ' + L.crashPoint.toFixed(2) + '×' : 'Crashed';
      setResult(L.cashedAt ? 'You cashed out at ' + L.cashedAt.toFixed(2) + '× and won ' + fmt(L.payout) : 'Crashed at ' + L.crashPoint.toFixed(2) + '× — you lost ' + fmt(L.bet), L.cashedAt ? 'win' : 'lose');
    } else { drawCrash(0.00006, 0, 1, ''); m.textContent = '1.00×'; sub.textContent = 'Place a bet to start'; }
  }
  function crashStop(){ if(crashRaf) cancelAnimationFrame(crashRaf); crashRaf = null; clearTimeout(crashPollTimer); crashPollTimer = null; }
  function crashRun(){
    crashStop();
    var g = state.crashGame;
    if(!g || state.game !== 'crash') return;
    var m = root.querySelector('.gm-crash-mult'), sub = root.querySelector('.gm-crash-sub');
    setResult(' ');
    (function frame(){
      if(!state.crashGame || state.game !== 'crash') return;
      var t = Date.now() - g.localStart;
      if(t < 0){ drawCrash(g.k, 0, 1, 'is-wait'); m.textContent = (Math.ceil(-t / 100) / 10).toFixed(1) + 's'; sub.textContent = 'Starting…'; }
      else {
        var mult = Math.floor(Math.exp(g.k * t) * 100) / 100;
        drawCrash(g.k, t, mult, 'is-live');
        m.textContent = mult.toFixed(2) + '×';
        sub.textContent = g.auto ? 'Auto cash out at ' + g.auto.toFixed(2) + '×' : 'Cash out before it crashes!';
      }
      if(Date.now() - crashLastPaint > 120){ crashLastPaint = Date.now(); updatePlayButton(); updateSummary(); }
      crashRaf = requestAnimationFrame(frame);
    })();
    (function poll(){
      crashPollTimer = setTimeout(function(){
        if(!state.crashGame || state.busy){ if(state.crashGame) poll(); return; }
        api('POST', '/crash/state', {}).then(function(r){ if(r.done) crashFinish(r); else poll(); })
          .catch(function(x){ if(x.code === 'no_game'){ crashStop(); state.crashGame = null; afterCrashChange(); } else poll(); });
      }, 700);
    })();
  }
  function crashStart(){
    if(state.busy || !state.me) return;
    var L = limits(), bet = Math.floor(state.bet), auto = state.crashAuto === '' ? null : parseFloat(state.crashAuto);
    if(!(bet >= L.min && bet <= L.max)){ setMsg('Bets go from ' + fmt(L.min) + ' to ' + fmt(L.max) + ' ' + state.pointsName + '.', 'err'); return; }
    if(auto != null && !(auto >= 1.01 && auto <= 1000)){ setMsg('Auto cash out must be between 1.01× and 1000×.', 'err'); return; }
    if(bet > state.me.balance){ setMsg(ERRORS.not_enough_points, 'err'); return; }
    state.busy = true; setMsg(''); updatePlayButton();
    api('POST', '/crash/start', {bet:bet, auto:auto}).then(function(r){
      state.busy = false; state.crashLast = null;
      state.crashGame = crashLocal(r.crash);
      setBalance(r.balance, false);
      if(state.me.limits && r.wageredToday != null) state.me.limits.wageredToday = r.wageredToday;
      afterCrashChange(); crashRun();
    }).catch(function(x){
      state.busy = false;
      if(x.code === 'game_active' && x.data && x.data.crash && x.data.crash.crash){ state.crashGame = crashLocal(x.data.crash.crash); afterCrashChange(); crashRun(); return; }
      if(x.code === 'not_enough_points' && x.data && x.data.balance != null) setBalance(x.data.balance);
      afterCrashChange(); setMsg(ERRORS[x.code] || 'Something went wrong. Try again.', 'err');
    });
  }
  function crashCashout(){
    if(state.busy || !state.crashGame || !crashCurrent()) return;
    state.busy = true; updatePlayButton();
    api('POST', '/crash/cashout', {}).then(function(r){ state.busy = false; if(r.done) crashFinish(r); })
      .catch(function(x){ state.busy = false; updatePlayButton(); if(x.code !== 'not_started') setMsg(ERRORS[x.code] || 'Something went wrong. Try again.', 'err'); });
  }
  function crashFinish(r){
    var g = state.crashGame;
    crashStop();
    state.crashGame = null; state.crashLast = r;
    if(r.error){ setMsg(ERRORS[r.error] || 'Something went wrong.', 'err'); afterCrashChange(); return; }
    if(r.balance != null) setBalance(r.balance, r.payout > 0);
    pushHistory('crash', r.bet, r.payout, r.cashedAt || 0, {crash:r.crashPoint, cashout:r.cashedAt, auto:g && g.auto});
    paintCrashIdle();
    afterCrashChange(); renderListsInPlace();
    setTimeout(loadFeed, 800);
  }
  function afterCrashChange(){
    var live = !!state.crashGame, bet = root.querySelector('.gm-bet-input:not(.gm-auto)'), auto = root.querySelector('.gm-auto');
    root.querySelectorAll('.gm-controls .gm-quick').forEach(function(q){ q.disabled = live; });
    if(bet){ bet.disabled = live; bet.value = live ? state.crashGame.bet : state.bet; }
    if(auto){ auto.disabled = live; auto.value = live ? (state.crashGame.auto || '') : state.crashAuto; }
    var tab = root.querySelector('.gm-tab.is-on'); if(tab && state.game === 'crash'){ var d = tab.querySelector('.gm-tab-dot'); if(live && !d) tab.insertAdjacentHTML('beforeend', '<i class="gm-tab-dot" title="Game in progress"></i>'); else if(!live && d) d.remove(); }
    updateSummary(); updatePlayButton();
  }

  /* --- predictions --- */
  var predTimer = null;
  function loadPrediction(){
    return api('GET', '/predictions').then(function(r){
      state.prediction = r.prediction; state.predLoaded = true;
      if(r.limits && !state.me) state.feed.limits = state.feed.limits || r.limits;
      if(state.game === 'predict') paintPredict();
    }).catch(function(){ state.predLoaded = true; if(state.game === 'predict') paintPredict(); });
  }
  function renderPredictBoard(){
    var board = el('div', 'gm-board');
    var stage = el('div', 'gm-stage gm-stage--predict');
    stage.appendChild(el('div', 'gm-pred'));
    var controls = el('div', 'gm-controls');
    controls.appendChild(betInput(null));
    controls.appendChild(el('label', 'gm-label', 'Your pick'));
    var pick = el('div', 'gm-seg gm-seg--2 gm-pred-pick');   // one button per option (2 for a prediction, up to 8 for a slot battle)
    controls.appendChild(pick);
    var sum = el('div', 'gm-summary');
    sum.innerHTML = '<div><span>Total pool</span><b data-p="pool">—</b></div><div><span>Players</span><b data-p="players">—</b></div><div><span>If you win</span><b data-p="win">—</b></div>';
    controls.appendChild(sum);
    var play = el('button', 'gm-play'); play.type = 'button';
    play.addEventListener('click', function(){ if(!state.me) login(); else predictBet(); });
    controls.appendChild(play);
    var msg = el('p', 'gm-msg'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    controls.appendChild(msg);
    controls.querySelector('.gm-bet-input').addEventListener('input', function(){ paintPredict(); });
    board.appendChild(stage); board.appendChild(controls);
    setTimeout(paintPredict);
    return board;
  }
  var PRED_STATUS = {open:['Open', 'open'], locked:['Locked — waiting for the result', 'locked'], resolved:['Result is in', 'resolved'], cancelled:['Cancelled — everyone was refunded', 'cancelled']};
  function paintPredict(){
    var box = root.querySelector('.gm-pred');
    if(!box) return;
    var P = state.prediction, play = root.querySelector('.gm-play'), pick = root.querySelector('.gm-pred-pick');
    var q = function(k){ return root.querySelector('[data-p="' + k + '"]'); };
    box.innerHTML = '';
    if(!state.predLoaded){ box.appendChild(el('p', 'gm-muted', 'Loading…')); return; }
    if(!P){
      box.innerHTML = '<div class="gm-pred-empty">' + ICON.target + '<h3>No prediction right now</h3><p>Predictions and slot battles open on stream during bonus hunts. Come back when the next one starts!</p></div>';
      pick.querySelectorAll('.gm-seg-btn').forEach(function(b){ b.textContent = '—'; b.disabled = true; b.classList.remove('is-on'); });
      q('pool').textContent = '—'; q('players').textContent = '—'; q('win').textContent = '—';
      if(play){ play.textContent = state.me ? 'Nothing to predict yet' : 'Log in with Twitch to play'; play.disabled = !!state.me; }
      return;
    }
    var n = P.options.length, sum = function(a){ return a.reduce(function(x, y){ return x + (y || 0); }, 0); };
    var total = sum(P.pools), st = PRED_STATUS[P.status] || ['', ''];
    var head = el('div', 'gm-pred-head');
    if(P.kind === 'battle') head.appendChild(el('span', 'gm-pill gm-pill--battle', '🎰 Slot battle'));
    head.appendChild(el('span', 'gm-pill gm-pill--' + st[1], st[0]));
    box.appendChild(head);
    box.appendChild(el('h3', 'gm-pred-title', P.title));
    var opts = el('div', 'gm-pred-opts' + (n > 2 ? ' gm-pred-opts--many' : ''));
    P.options.forEach(function(_, i){
      var share = total ? Math.round(P.pools[i] / total * 100) : Math.round(100 / n);
      var o = el('div', 'gm-pred-opt gm-pred-opt--' + i + (P.winner === i && P.status === 'resolved' ? ' is-winner' : '') + (P.mine && P.mine.option === i ? ' is-mine' : ''));
      o.appendChild(el('span', 'gm-pred-name', P.options[i]));
      o.appendChild(el('b', 'gm-pred-share', share + '%'));
      var bar = el('div', 'gm-pred-bar'); var fill = el('i'); fill.style.width = share + '%'; bar.appendChild(fill); o.appendChild(bar);
      o.appendChild(el('span', 'gm-pred-meta', fmt(P.pools[i]) + ' ' + state.pointsName + ' · ' + P.counts[i] + (P.counts[i] === 1 ? ' player' : ' players') + (P.pools[i] ? ' · pays ' + (total / P.pools[i]).toFixed(2) + '×' : '')));
      if(P.winner === i && P.status === 'resolved') o.appendChild(el('span', 'gm-pred-badge', 'Winner'));
      if(P.mine && P.mine.option === i) o.appendChild(el('span', 'gm-pred-badge gm-pred-badge--mine', 'Your pick'));
      opts.appendChild(o);
    });
    box.appendChild(opts);
    if(P.mine){
      var line = 'You put ' + fmt(P.mine.amount) + ' on ' + P.options[P.mine.option] + '.';
      if(P.status === 'resolved') line += P.mine.option === P.winner ? ' You won ' + fmt(P.mine.payout) + '!' : ' Better luck next time.';
      if(P.status === 'cancelled') line += ' Your points were refunded.';
      box.appendChild(el('p', 'gm-pred-mine', line));
    }
    var open = P.status === 'open', locked = P.mine ? P.mine.option : null;
    if(locked != null) state.predPick = locked;
    if(pick.children.length !== n){
      pick.innerHTML = '';
      P.options.forEach(function(_, i){
        var b = btn('gm-seg-btn', '—'); b.dataset.opt = i;
        b.addEventListener('click', function(){ state.predPick = i; paintPredict(); });
        pick.appendChild(b);
      });
    }
    pick.querySelectorAll('.gm-seg-btn').forEach(function(b){
      var i = Number(b.dataset.opt);
      b.textContent = P.options[i];
      b.classList.toggle('is-on', state.predPick === i);
      b.disabled = !open || (locked != null && locked !== i);
    });
    var amount = Math.floor(state.bet) || 0;
    q('pool').textContent = fmt(total);
    q('players').textContent = String(sum(P.counts));
    if(state.predPick != null && amount > 0){
      var mineAmt = (P.mine ? P.mine.amount : 0) + amount, side = P.pools[state.predPick] + amount;
      q('win').textContent = fmt(Math.floor(mineAmt * (total + amount) / side));
    } else q('win').textContent = '—';
    if(play){
      if(!state.me){ play.textContent = 'Log in with Twitch to play'; play.disabled = false; }
      else if(!open){ play.textContent = P.status === 'locked' ? 'Predictions are locked' : 'This prediction is over'; play.disabled = true; }
      else { play.textContent = state.predPick == null ? 'Pick an option' : (P.mine ? 'Add to my prediction' : 'Place prediction'); play.disabled = state.predPick == null || state.busy; }
    }
  }
  function predictBet(){
    var P = state.prediction;
    if(!P || state.busy || state.predPick == null) return;
    var L = limits(), amount = Math.floor(state.bet);
    if(!(amount >= L.min && amount <= L.max)){ setMsg('Predictions go from ' + fmt(L.min) + ' to ' + fmt(L.max) + ' ' + state.pointsName + '.', 'err'); return; }
    if(amount > state.me.balance){ setMsg(ERRORS.not_enough_points, 'err'); return; }
    state.busy = true; setMsg(''); paintPredict();
    api('POST', '/predictions/bet', {id:P.id, option:state.predPick, amount:amount}).then(function(r){
      state.busy = false; state.prediction = r.prediction;
      setBalance(r.balance, false);
      paintPredict(); setMsg('Prediction placed. Good luck!', '');
    }).catch(function(x){
      state.busy = false;
      var m = {prediction_closed:'This prediction is no longer open.', other_side:'You already picked another option. You can only add to your own pick.'}[x.code];
      if(x.code === 'not_enough_points' && x.data && x.data.balance != null) setBalance(x.data.balance);
      paintPredict(); setMsg(m || ERRORS[x.code] || 'Something went wrong. Try again.', 'err');
      if(x.code === 'prediction_closed') loadPrediction();
    });
  }

  /* runs when a tab is opened (and after the page loads) */
  function onTabShown(){
    if(state.game !== 'crash') crashStop();
    else if(state.crashGame) crashRun();
    clearInterval(predTimer);
    if(state.game === 'predict'){
      loadPrediction();
      predTimer = setInterval(function(){ if(!document.hidden && !state.busy) loadPrediction(); }, 10000);
    }
  }

  /* --- play (single-round games) --- */
  var ERRORS = {
    not_enough_points:'You don’t have enough points for this bet.',
    daily_limit:'You reached today’s betting limit. Come back tomorrow!',
    busy:'Your last bet is still being processed, try again in a second.',
    bad_bet:'Check the bet amount.',
    banned:'Your account can’t play right now. If you think this is a mistake, open a support ticket.',
    game_disabled:'This game is turned off for now.',
    points_error:'Couldn’t reach StreamElements, no points were taken. Try again.',
    payout_failed:'Your win could not be paid automatically. It was logged — please open a support ticket.'
  };
  function setMsg(text, kind){ var m = root.querySelector('.gm-msg'); if(m){ m.textContent = text || ''; m.className = 'gm-msg' + (kind ? ' is-' + kind : ''); } }
  function setResult(text, kind){ var r = root.querySelector('.gm-result'); if(r){ r.textContent = text; r.className = 'gm-result' + (kind ? ' is-' + kind : ''); } }
  function pushHistory(game, bet, payout, mult, detail){
    state.me.history.unshift({game:game, bet:bet, payout:payout, mult:mult, detail:JSON.stringify(detail), ts:Date.now()});
    state.me.history = state.me.history.slice(0, 15);
  }

  function doPlay(){
    if(state.busy || !state.me) return;
    var L = limits(), bet = Math.floor(state.bet);
    if(!(bet >= L.min && bet <= L.max)){ setMsg('Bets go from ' + fmt(L.min) + ' to ' + fmt(L.max) + ' ' + state.pointsName + '.', 'err'); return; }
    var count = state.game === 'plinko' ? state.balls : 1;
    if(bet * count > state.me.balance){ setMsg(count > 1 ? 'You need ' + fmt(bet * count) + ' ' + state.pointsName + ' for ' + count + ' balls.' : ERRORS.not_enough_points, 'err'); return; }
    state.busy = true; setMsg(''); setResult(' ');
    var playBtn = root.querySelector('.gm-play'); playBtn.disabled = true;
    root.classList.add('is-busy');
    var game = state.game, body = {game:game, bet:bet};
    if(game === 'coinflip') body.side = state.side;
    else if(game === 'dice') body.target = state.target;
    else { body.rows = state.rows; body.risk = state.risk; if(count > 1) body.balls = count; }
    api('POST', '/play', body).then(function(r){
      var finish = function(){
        state.busy = false; root.classList.remove('is-busy'); playBtn.disabled = false;
        if(state.me.limits) state.me.limits.wageredToday = r.wageredToday;
        var stake = r.stake || bet;
        pushHistory(game, stake, r.payout, r.win ? r.mult : 0, r.result);
        setBalance(r.balance, r.payout >= stake);
        if(game === 'plinko' && count > 1) setResult(count + ' balls: you got ' + fmt(r.payout) + ' back from ' + fmt(stake) + ' (' + r.mult.toFixed(2) + '×)', r.payout >= stake ? 'win' : 'lose');
        else if(game === 'plinko') setResult((r.payout >= bet ? 'You won ' : 'You got back ') + fmt(r.payout) + ' (' + r.mult + '×)', r.payout >= bet ? 'win' : 'lose');
        else if(r.win) setResult('You won ' + fmt(r.payout) + ' (' + r.mult.toFixed(2) + '×)', 'win');
        else setResult(game === 'coinflip' ? 'It was ' + r.result.side + ' — you lost ' + fmt(bet) : 'Rolled ' + r.result.roll.toFixed(2) + ' — you lost ' + fmt(bet), 'lose');
        renderListsInPlace(); updateRulesInPlace();
        setTimeout(loadFeed, 800);
      };
      if(game === 'coinflip') flipTo(r.result.side, finish);
      else if(game === 'dice') rollTo(r.result.roll, r.win, finish);
      else if(r.result.drops){
        // several balls: drop them one after another, finish when the last one lands
        var left = r.result.drops.length, gap = reduceMotion() ? 0 : 180;
        r.result.drops.forEach(function(d, i){ setTimeout(function(){ dropBall(d.path, d.slot, function(){ if(--left === 0) finish(); }); }, i * gap); });
      }
      else dropBall(r.result.path, r.result.slot, finish);
    }).catch(function(e){
      state.busy = false; root.classList.remove('is-busy'); playBtn.disabled = false;
      if(e.code === 'not_enough_points' && e.data && e.data.balance != null) setBalance(e.data.balance);
      setMsg(ERRORS[e.code] || 'Something went wrong, no result. Try again.', 'err');
    });
  }

  /* --- rules & lists --- */
  function renderRules(){ var r = el('div', 'gm-rules'); fillRules(r); return r; }
  function fillRules(r){
    var L = limits();
    r.innerHTML = '';
    var items = ['Min bet ' + fmt(L.min), 'Max bet ' + fmt(L.max)];
    if(L.daily) items.push('Daily limit ' + fmt(L.daily) + (state.me && L.wageredToday != null ? ' (' + fmt(L.wageredToday) + ' used today)' : ''));
    items.push('Points have no cash value');
    items.forEach(function(t){ r.appendChild(el('span', 'gm-chip', t)); });
  }
  function updateRulesInPlace(){ var r = root.querySelector('.gm-rules'); if(r) fillRules(r); }

  function renderLists(){ var wrap = el('div', 'gm-lists'); fillLists(wrap); return wrap; }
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
      var li = el('li'), up = x.payout >= x.bet && x.payout > 0;
      li.appendChild(el('span', 'gm-li-game', GAME_NAMES[x.game] || x.game));
      li.appendChild(el('span', 'gm-li-name', showName ? x.name : detailText(x)));
      li.appendChild(el('span', 'gm-li-res ' + (up ? 'is-win' : 'is-lose'), up ? '+' + fmt(x.payout - x.bet) : '−' + fmt(x.bet - x.payout)));
      li.appendChild(el('span', 'gm-li-meta', (x.mult > 0 ? Number(x.mult).toFixed(2) + '× · ' : '') + ago(x.ts)));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  function detailText(x){
    var d = {}; try{ d = JSON.parse(x.detail || '{}'); }catch(e){}
    if(x.game === 'coinflip') return 'Picked ' + (d.pick || '?') + ', got ' + (d.side || '?');
    if(x.game === 'dice') return 'Rolled ' + Number(d.roll).toFixed(2) + ' (under ' + d.target + ')';
    if(x.game === 'plinko') return (d.balls ? d.balls + ' balls · ' : '') + d.rows + ' rows · ' + d.risk + ' risk';
    if(x.game === 'crash') return (d.cashout ? 'Cashed out at ' + Number(d.cashout).toFixed(2) + '×' : 'Crashed at ' + Number(d.crash).toFixed(2) + '×') + (d.auto ? ' · auto ' + Number(d.auto).toFixed(2) + '×' : '');
    if(x.game === 'prediction') return (d.pick || '') + ' · ' + ({won:'won', lost:'lost', refund:'refunded'}[d.outcome] || '');
    if(x.game === 'blackjack') return d.pt + ' vs ' + d.dt + ({blackjack:' · blackjack', push:' · push', bust:' · bust', dealer_bust:' · dealer bust', dealer_blackjack:' · dealer blackjack'}[d.outcome] || '') + (d.doubled ? ' · doubled' : '');
    if(x.game === 'mines') return d.hit != null ? 'Hit a mine (' + d.mines + ' mines)' : (d.revealed ? d.revealed.length : 0) + ' gems · ' + d.mines + ' mines';
    return 'Bet ' + fmt(x.bet);
  }

  /* ---------- data ---------- */
  function loadMe(){
    if(!ls(STORE)){ render(); return Promise.resolve(); }
    render();
    return api('GET', '/me').then(function(r){
      state.me = r; state.meError = '';
      notifyPoints(r.balance);
      state.minesGame = r.mines || null;
      state.bjGame = r.blackjack || null;
      if(r.crash && !state.crashGame) state.crashGame = crashLocal(r.crash);
      render(); onTabShown();
    }).catch(function(e){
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
    .then(function(d){ var n = (d && d.loyalty && d.loyalty.name) || (d && d.name); if(n){ state.pointsName = n; var l = root.querySelector('.gm-balance-label'); if(l) l.textContent = 'Your ' + n; } })
    .catch(function(){});

  handleCallback().then(function(){
    loadMe();
    if(!ls(STORE)) onTabShown();
    loadFeed();
    setInterval(function(){ if(!document.hidden && !state.busy) loadFeed(); }, 15000);
  });
})();
