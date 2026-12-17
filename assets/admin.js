/* Admin panel (/admin/): offers, clicks, predictions, giveaways, daily reward, games, players,
 * site settings (banner, theme, socials) and a log of every change.
 * Login is with Discord; only the Discord IDs listed in the games Worker (ADMIN_DISCORD_IDS) get in.
 * Saving the offers commits data/offers.json to the site repo through the Worker, and GitHub Pages
 * publishes it in a minute or two. Add ?admindemo=1 to try the panel without logging in. */
(function(){
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var DISCORD_CLIENT_ID = '1580551964385607793';
  var REDIRECT_URI = 'https://oscolderst.com/admin/';
  var STORE = 'oscolderst_admin';
  var GLOWS = [['', 'None'], ['61,220,132', 'Green'], ['255,182,72', 'Gold'], ['255,77,94', 'Red'], ['88,140,255', 'Blue'], ['170,110,255', 'Purple']];
  var root = document.getElementById('adminApp');
  if(!root || !window.OSC_OFFERS) return;
  var O = window.OSC_OFFERS;
  var demo = /[?&]admindemo=/.test(location.search);

  /* ---------- small helpers ---------- */
  function ls(k, v){ try{ if(v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); if(v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }catch(e){ return null; } }
  function ss(k, v){ try{ if(v === undefined) return sessionStorage.getItem(k); if(v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); }catch(e){ return null; } }
  function h(tag, attrs, kids){
    var n = document.createElement(tag);
    for(var k in (attrs || {})){
      var v = attrs[k];
      if(v == null || v === false) continue;
      if(k === 'class') n.className = v;
      else if(k === 'text') n.textContent = v;
      else if(k === 'html') n.innerHTML = v;
      else if(k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if(k === 'value') n.value = v;
      else if(k === 'checked') n.checked = !!v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    (kids || []).forEach(function(c){ if(c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function slug(s){ return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); }
  function clone(o){ return JSON.parse(JSON.stringify(o)); }

  function api(method, path, body){
    if(demo) return demoApi(method, path, body);
    var auth = ls(STORE), headers = {'Content-Type':'application/json'};
    if(auth && auth.session) headers.Authorization = 'Bearer ' + auth.session;
    return fetch(API + path, {method:method, headers:headers, body:body ? JSON.stringify(body) : undefined}).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(d){
        if(r.status === 401 && path !== '/admin/session'){ ls(STORE, null); state.name = null; render(); }
        if(!r.ok){ var e = new Error(d.error || ('http ' + r.status)); e.code = d.error; e.data = d; throw e; }
        return d;
      });
    });
  }

  /* ---------- demo mode (nothing is saved) ---------- */
  var demoDaily = {base:100, step:10, max:300}, demoOff = ['dice'], demoTheme = 'auto', demoBanner = {on:true, text:'🔴 Stream tonight at 21h — bonus hunt with 50 bonuses!', link:'https://www.twitch.tv/oscolderst', linkText:'Watch', style:'red'};
  var demoGives = [{id:2, title:'Christmas giveaway', prize:'€50 Amazon gift card', status:'open', price:100, entries:84, tickets:1260, collected:126000, created:Date.now() - 3600e3, ends:Date.now() + 5 * 3600e3},
                   {id:1, title:'1K followers giveaway', prize:'10,000 barrotes', status:'drawn', entries:132, created:Date.now() - 9 * 864e5, winner:'luckyluke', winner_name:'LuckyLuke', drawn:Date.now() - 8 * 864e5}];
  var demoShopSet = {chat:true, chatText:'🎉 {user} redeemed {item} for {cost} {points}!', chatDefault:'🎉 {user} redeemed {item} for {cost} {points}!'}, demoKey = 'k7f2q9x4m1zt';
  var demoShop = [
    {id:4, ref:'R-7KQ2MX', user:'luckyluke', name:'LuckyLuke', item:'VIP 1 week', cost:5000, input:null, status:'pending', ts:Date.now() - 12 * 60e3},
    {id:3, ref:'R-H4ZP9C', user:'spinqueen', name:'spinqueen', item:'Song request', cost:1300, input:[{field:'Song (YouTube link)', value:'https://youtu.be/dQw4w9WgXcQ'}], status:'pending', ts:Date.now() - 50 * 60e3},
    {id:2, ref:'R-B8WN3T', user:'bonusboy', name:'BonusBoy', item:'€10 casino balance', cost:20000, input:[{field:'Casino username', value:'bonusboy_88'}], status:'done', ts:Date.now() - 26 * 3600e3, done_ts:Date.now() - 20 * 3600e3, done_by:'godtigas'},
    {id:1, ref:'R-D2YV6R', user:'mrwild', name:'mrwild', item:'VIP 1 week', cost:5000, input:null, status:'refunded', ts:Date.now() - 3 * 864e5, done_ts:Date.now() - 3 * 864e5 + 3600e3, done_by:'godtigas'}];
  var demoSlotSet = {on:true, price:500, max:1, note:'No bonus buys over €100.'}, demoLb = {prizes:['10,000 barrotes', '5,000 barrotes', '2,500 barrotes'], note:''};
  var demoWheels = [{name:'Slot picker', items:['Gates of Olympus 1000', 'Sweet Bonanza 1000', 'Sugar Rush 1000', 'Wanted Dead or a Wild', 'Le Bandit', 'Big Bass Splash', 'Starlight Princess', 'Fruit Party']}, {name:'Bonus buy size', items:['€20', '€50', '€100', '€200', 'No buy']}];
  var demoSlots = [
    {id:5, user:'luckyluke', name:'LuckyLuke', slot:'Gates of Olympus 1000', cost:500, status:'pending', ts:Date.now() - 25 * 60e3},
    {id:6, user:'spinqueen', name:'spinqueen', slot:'Sweet Bonanza 1000', cost:500, status:'pending', ts:Date.now() - 18 * 60e3},
    {id:7, user:'bonusboy', name:'BonusBoy', slot:'Wanted Dead or a Wild', cost:500, status:'pending', ts:Date.now() - 6 * 60e3},
    {id:3, user:'reelmaster', name:'reelmaster', slot:'Le Bandit', cost:500, status:'played', ts:Date.now() - 3 * 3600e3, done_ts:Date.now() - 2 * 3600e3, done_by:'godtigas'},
    {id:2, user:'mrwild', name:'mrwild', slot:'Some slot that does not exist', cost:500, status:'skipped', ts:Date.now() - 5 * 3600e3, done_ts:Date.now() - 4 * 3600e3, done_by:'godtigas'}];
  var demoData = null, demoPreds = [{id:1, title:'Will tonight’s bonus hunt finish above 100x?', opt_a:'Above 100x', opt_b:'Below 100x', status:'open', winner:null, pools:[42500, 31200], counts:[18, 11], unpaid:0}];
  function demoApi(method, path, body){
    return new Promise(function(res, rej){
      setTimeout(function(){
        if(path === '/admin/me') return res({name:'Demo admin', github:true, live:true});
        if(path === '/admin/offers'){
          if(demoData) return res({sha:'demo', data:clone(demoData)});
          return fetch('/data/offers.json').then(function(r){ return r.json(); }).then(function(d){ demoData = d; res({sha:'demo', data:clone(d)}); });
        }
        if(path === '/admin/offers/save'){ demoData = {offers:body.offers}; return res({ok:true, sha:'demo', fresh:[], pages:[]}); }
        if(path === '/admin/image') return res({path:'/assets/img/offers/demo.webp'});
        if(path === '/admin/clicks') return res({offers:[{offer:'vira', total:812, d30:640, d7:201, d1:34}, {offer:'spartibet', total:530, d30:402, d7:120, d1:18}, {offer:'pubs', total:300, d30:210, d7:55, d1:6}],
          daily:Array.from({length:30}, function(_, i){ return {day:new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10), n:20 + Math.round(30 * Math.abs(Math.sin(i / 3)))}; })});
        var dd = function(i){ return new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); }, rnd = function(i, k){ return Math.round(k * (0.5 + 0.5 * Math.abs(Math.sin(i * 1.7)))); };
        var demoNames = ['LuckyLuke', 'spinqueen', 'Taydodrill', 'BonusBoy', 'reelmaster', 'xTiago', 'gatesfan', 'mrwild'];
        if(path.indexOf('/admin/clicks/export') === 0) return res({rows:[{day:dd(0), offer:'vira', n:34}, {day:dd(0), offer:'pubs', n:6}, {day:dd(1), offer:'vira', n:40}]});
        if(path.indexOf('/admin/clicks') === 0) return res({offers:[{offer:'vira', total:812, d30:640, d7:201, d1:34}, {offer:'spartibet', total:530, d30:402, d7:120, d1:18}, {offer:'pubs', total:300, d30:210, d7:55, d1:6}],
          daily:Array.from({length:30}, function(_, i){ return {day:dd(29 - i), n:(/offer=/.test(path) ? 8 : 20) + Math.round(30 * Math.abs(Math.sin(i / 3)))}; })});
        if(path === '/admin/daily') return res({rule:demoDaily, defaults:{base:100, step:10, max:300}, today:dd(0),
          series:Array.from({length:12}, function(_, i){ var c = rnd(i, 40); return {day:dd(11 - i), claims:c, points:c * 140}; }),
          streaks:demoNames.slice(0, 6).map(function(n, i){ return {user:n.toLowerCase(), name:n, streak:24 - i * 4, last_day:i % 2 ? dd(1) : dd(0)}; }),
          best:demoNames.slice(0, 6).map(function(n, i){ return {user:n.toLowerCase(), name:n, best:31 - i * 3, total:6200 - i * 700}; }), totals:{players:146, points:182450, claims:1320}});
        if(path === '/admin/daily/save'){ if(body.reset) demoDaily = {base:100, step:10, max:300}; else demoDaily = {base:body.base, step:body.step, max:body.max}; return res({ok:true, rule:demoDaily}); }
        if(path === '/admin/games') return res({limits:{min:10, max:500, disabled:demoOff.slice()}, games:['coinflip', 'dice', 'plinko', 'mines', 'blackjack', 'crash'], defaults:{min:10, max:5000}, problems:0,
          daily:Array.from({length:30}, function(_, i){ var w = rnd(i, 60000) + 5000; return {day:dd(29 - i), bets:Math.round(w / 180), wagered:w, paid:Math.round(w * (0.9 + 0.2 * Math.abs(Math.cos(i)))), players:rnd(i, 40)}; }),
          by7:[{game:'plinko', bets:820, wagered:96000, paid:94100}, {game:'crash', bets:610, wagered:71000, paid:73500}, {game:'blackjack', bets:300, wagered:52000, paid:50100}, {game:'mines', bets:240, wagered:30100, paid:29000}, {game:'coinflip', bets:150, wagered:18000, paid:18200}, {game:'dice', bets:90, wagered:9000, paid:8700}],
          by30:[{game:'plinko', wagered:410000}, {game:'crash', wagered:300000}, {game:'blackjack', wagered:215000}, {game:'mines', wagered:120000}, {game:'coinflip', wagered:80000}, {game:'dice', wagered:41000}],
          wins:demoNames.slice(0, 6).map(function(n, i){ return {user:n.toLowerCase(), name:n, game:['plinko', 'crash', 'mines', 'dice', 'crash', 'blackjack'][i], bet:500 - i * 50, payout:(500 - i * 50) * (40 - i * 6), mult:40 - i * 6, ts:Date.now() - i * 3600e3}; }),
          players:demoNames.slice(0, 6).map(function(n, i){ return {user:n.toLowerCase(), name:n, bets:300 - i * 40, wagered:60000 - i * 8000, paid:60000 - i * 8000 + (i % 2 ? -1 : 1) * 2500 * (i + 1)}; })});
        if(path === '/admin/games/save'){ demoOff = body.disabled; return res({ok:true}); }
        if(path.indexOf('/admin/players') === 0) return res({players:demoNames.map(function(n, i){ return {user:n.toLowerCase(), name:n, last:Date.now() - i * 5400e3, bets:120 - i * 10, banned:i === 6}; })});
        if(path.indexOf('/admin/player?') === 0){ var lg = decodeURIComponent(path.split('login=')[1]), nm = demoNames.filter(function(n){ return n.toLowerCase() === lg; })[0] || lg;
          return res({login:lg, name:nm, points:24350, banned:lg === 'gatesfan' ? {reason:'multi-accounting', ts:Date.now() - 2 * 864e5, by:'Demo admin'} : null, daily:{streak:12, best:20, total:2980, claims:40, last_day:dd(0)},
            totals:{bets:412, wagered:61200, paid:63950},
            spending:{games:[{game:'plinko', bets:180, spent:28400, back:30100}, {game:'crash', bets:120, spent:19800, back:21650}, {game:'blackjack', bets:70, spent:9000, back:8300}, {game:'prediction', bets:6, spent:4000, back:3900}],
              predictionsOpen:500, giveaways:{entered:3, tickets:42, spent:4200, refunded:0, won:1}, daily:{claims:40, got:2980}, admin:{given:500, taken:0, moves:1},
              shop:{ok:true, count:3, spent:11300, items:[{name:'VIP 1 week', count:2, spent:10000}, {name:'Song request', count:1, spent:1300}], checked:1000}},
            history:Array.from({length:12}, function(_, i){ var b = 100 + i * 25; return {game:['plinko', 'crash', 'mines', 'blackjack'][i % 4], bet:b, payout:i % 3 ? 0 : b * 3, mult:i % 3 ? 0 : 3, status:'ok', ts:Date.now() - i * 900e3}; })}); }
        if(path.indexOf('/admin/player/') === 0) return res({ok:true, balance:24850});
        if(path === '/admin/giveaways') return res({giveaways:clone(demoGives)});
        if(path.indexOf('/admin/giveaways/entries') === 0) return res({entries:demoNames.map(function(n, i){ return {user:n.toLowerCase(), name:n, ts:Date.now(), tickets:50 - i * 6, spent:(50 - i * 6) * 100}; })});
        if(path === '/admin/giveaways/create'){ demoGives.unshift({id:demoGives.length + 1, title:body.title, prize:body.prize, price:body.price || 0, status:'open', entries:0, tickets:0, collected:0, created:Date.now(), ends:body.minutes ? Date.now() + body.minutes * 60000 : null}); return res({ok:true}); }
        if(path.indexOf('/admin/giveaways/') === 0){ var gv = demoGives.filter(function(x){ return x.id === body.id; })[0];
          if(path.slice(-5) === 'close') gv.status = 'closed';
          if(path.slice(-4) === 'draw'){ gv.status = 'drawn'; gv.winner = 'spinqueen'; gv.winner_name = 'spinqueen'; gv.drawn = Date.now(); return res({ok:true, winner:{user:'spinqueen', name:'spinqueen'}, pool:gv.entries, reveal:20000}); }
          if(path.slice(-6) === 'cancel'){ gv.status = 'cancelled'; return res({ok:true, refunded:gv.entries, remaining:0}); }
          if(path.slice(-4) === 'hide') gv.hidden = body.hidden === false ? 0 : 1;
          return res({ok:true}); }
        if(path.indexOf('/admin/shop?') === 0){ var stq = path.split('status=')[1];
          var cnt = {}; demoShop.forEach(function(x){ cnt[x.status] = (cnt[x.status] || 0) + 1; });
          return res({redemptions:clone(demoShop.filter(function(x){ return stq === 'all' || x.status === stq; })), counts:Object.keys(cnt).map(function(k){ return {status:k, c:cnt[k]}; }),
            settings:clone(demoShopSet), overlayKey:demoKey, points:'barrotes'}); }
        if(/^\/admin\/shop\/(done|undo|refund)$/.test(path)){ var sr = demoShop.filter(function(x){ return x.id === body.id; })[0];
          sr.status = path.slice(-6) === 'refund' ? 'refunded' : path.slice(-4) === 'done' ? 'done' : 'pending'; sr.done_ts = sr.status === 'pending' ? null : Date.now(); sr.done_by = sr.status === 'pending' ? null : 'Demo admin'; return res({ok:true}); }
        if(path === '/admin/shop/settings'){ demoShopSet.chat = body.chat; demoShopSet.chatText = body.chatText || demoShopSet.chatDefault; return res({ok:true}); }
        if(path === '/admin/overlay/test') return res({ok:true});
        if(path === '/admin/overlay/newkey'){ demoKey = Math.random().toString(36).slice(2, 14); return res({ok:true, key:demoKey}); }
        if(path.indexOf('/admin/slots?') === 0){ var sq = path.split('status=')[1], sc = {};
          demoSlots.forEach(function(x){ sc[x.status] = (sc[x.status] || 0) + 1; });
          return res({requests:clone(demoSlots.filter(function(x){ return sq === 'all' || x.status === sq; })), counts:Object.keys(sc).map(function(k){ return {status:k, c:sc[k]}; }), settings:clone(demoSlotSet), points:'barrotes'}); }
        if(path === '/admin/slots/settings'){ demoSlotSet = {on:body.on, price:body.price, max:body.max, note:body.note}; return res({ok:true}); }
        if(/^\/admin\/slots\/(played|skip|undo)$/.test(path)){ var sl = demoSlots.filter(function(x){ return x.id === body.id; })[0];
          sl.status = /played$/.test(path) ? 'played' : /skip$/.test(path) ? 'skipped' : 'pending'; sl.done_ts = sl.status === 'pending' ? null : Date.now(); sl.done_by = 'Demo admin'; return res({ok:true}); }
        if(path === '/admin/wheel') return res({presets:clone(demoWheels)});
        if(path === '/admin/wheel/save'){ demoWheels = body.presets; return res({ok:true, presets:clone(demoWheels)}); }
        if(path === '/admin/wheel/spin'){ var wi = Math.floor(Math.random() * body.items.length); return res({ok:true, result:body.items[wi], index:wi}); }
        if(path === '/admin/leaderboard') return res({prizes:clone(demoLb.prizes), note:demoLb.note, month:{rows:demoNames.slice(0, 5).map(function(n, i){ return {user:n.toLowerCase(), name:n, net:42000 - i * 7300, bets:300 - i * 40}; }),
          lastMonth:{month:'2026-11', top:[{name:'spinqueen', net:51200}, {name:'BonusBoy', net:33800}, {name:'LuckyLuke', net:20150}]}}});
        if(path === '/admin/leaderboard/save'){ demoLb = {prizes:body.prizes, note:body.note}; return res({ok:true}); }
        if(path === '/admin/discord') return res({team:true, offers:false, shop:true, slots:true, giveaways:true});
        if(path === '/admin/discord/save') return res({ok:true});
        if(path === '/admin/discord/test') return body.which === 'offers' ? rej(Object.assign(new Error('x'), {code:'not_configured'})) : res({ok:true});
        if(path === '/admin/site') return res({banner:clone(demoBanner), theme:demoTheme, styles:['gold', 'red', 'purple', 'green']});
        if(path === '/admin/site/banner'){ demoBanner = clone(body); return res({ok:true}); }
        if(path === '/admin/site/theme'){ demoTheme = body.theme; return res({ok:true}); }
        if(path === '/admin/socials') return res({sha:null, data:{socials:[]}});
        if(path === '/admin/socials/save') return res({ok:true, sha:'demo'});
        if(path === '/admin/log') return res({log:[['giveaway.draw', 'Christmas giveaway: spinqueen won (84 in the draw)'], ['banner.on', '🔴 Stream tonight at 21h!'], ['player.points', '+500 to luckyluke — giveaway prize'],
          ['daily.save', 'day 1: 100, +10 per day, max 300'], ['offers.save', '5 offers: VIRA, SPARTIBET, PUBS, PalmSlots, DB.bet'], ['player.ban', 'gatesfan — multi-accounting'], ['prediction.resolve', 'Bonus hunt above 100x?: Above 100x won']]
          .map(function(x, i){ return {ts:Date.now() - i * 5000e3, admin:i % 3 ? 'godtigas' : 'Demo admin', action:x[0], detail:x[1]}; })});
        if(path === '/admin/predictions') return res({predictions:clone(demoPreds)});
        if(path === '/admin/predictions/create'){ demoPreds.unshift({id:demoPreds.length + 1, title:body.title, kind:body.kind, options:body.options, opt_a:body.options[0], opt_b:body.options[1], status:'open', winner:null, pools:body.options.map(function(){ return 0; }), counts:body.options.map(function(){ return 0; }), unpaid:0}); return res({ok:true}); }
        var p = demoPreds.filter(function(x){ return x.id === body.id; })[0];
        if(path === '/admin/predictions/lock'){ p.status = 'locked'; return res({ok:true}); }
        if(path === '/admin/predictions/resolve'){ p.status = 'resolved'; p.winner = body.winner; return res({ok:true, paid:29, remaining:0}); }
        if(path === '/admin/predictions/cancel'){ p.status = 'cancelled'; return res({ok:true, paid:29, remaining:0}); }
        rej(new Error('not_found'));
      }, 250);
    });
  }

  /* ---------- Discord login ---------- */
  function login(){
    var st = Math.random().toString(36).slice(2) + Date.now().toString(36);
    ss('adm_state', st);
    location.href = 'https://discord.com/oauth2/authorize?client_id=' + DISCORD_CLIENT_ID + '&response_type=token&scope=identify&redirect_uri=' + encodeURIComponent(REDIRECT_URI) + '&state=' + st;
  }
  function handleCallback(){
    if(location.hash.indexOf('access_token=') === -1 && location.hash.indexOf('error=') === -1) return Promise.resolve();
    var p = new URLSearchParams(location.hash.slice(1)), expected = ss('adm_state');
    if(!expected || p.get('state') !== expected) return Promise.resolve();
    ss('adm_state', null);
    history.replaceState(null, '', location.pathname + location.search);
    if(!p.get('access_token')) return Promise.resolve();
    return api('POST', '/admin/session', {access_token:p.get('access_token')}).then(function(r){
      ls(STORE, {session:r.session, name:r.name});
    }).catch(function(e){
      state.loginError = e.code === 'not_admin' ? 'This Discord account is not an admin. Add its ID (' + e.data.id + ') to ADMIN_DISCORD_IDS in the games Worker.' :
        e.code === 'admin_not_configured' ? 'The admin panel is not set up yet: add DISCORD_CLIENT_ID and ADMIN_DISCORD_IDS to the games Worker.' : 'Discord login failed. Try again.';
    });
  }

  var TABS = [['offers', 'Offers'], ['clicks', 'Clicks'], ['predictions', 'Predictions'], ['giveaways', 'Giveaways'], ['shop', 'Shop'], ['requests', 'Slot requests'], ['stream', 'Stream'], ['daily', 'Daily reward'],
              ['games', 'Games'], ['players', 'Players'], ['site', 'Site'], ['log', 'Log']];

  /* ---------- state ---------- */
  var state = {name:null, tab:'offers', loginError:'', offers:null, sha:null, sel:0, dirty:false, saving:false, info:null};
  window.addEventListener('beforeunload', function(e){ if(state.dirty){ e.preventDefault(); e.returnValue = ''; } });

  function render(){
    root.innerHTML = '';
    if(!state.name){ renderLogin(); return; }
    var bar = h('div', {class:'adm-bar'}, [
      h('div', {class:'adm-title'}, [h('b', {text:'Admin panel'}), h('span', {text:'Logged in as ' + state.name})]),
      h('div', {class:'adm-tabs'}, TABS.map(function(t){
        return h('button', {type:'button', class:'adm-tab' + (state.tab === t[0] ? ' is-on' : ''), text:t[1], onclick:function(){ if(state.tab === 'offers' && state.dirty && t[0] !== 'offers' && !confirm('You have unsaved changes to the offers. Leave anyway?')) return; state.tab = t[0]; render(); }});
      })),
      h('button', {type:'button', class:'adm-link', text:'Log out', onclick:function(){ ls(STORE, null); state.name = null; render(); }})
    ]);
    root.appendChild(bar);
    var body = h('div', {class:'adm-body'});
    root.appendChild(body);
    ({offers:renderOffers, clicks:renderClicks, predictions:renderPredictions, giveaways:renderGiveaways, shop:renderShop, requests:renderSlots, stream:renderStream, daily:renderDaily,
      games:renderGames, players:renderPlayers, site:renderSite, log:renderLog}[state.tab] || renderOffers)(body);
  }

  function renderLogin(){
    root.appendChild(h('div', {class:'adm-login'}, [
      h('h2', {text:'Admin panel'}),
      h('p', {text:'Log in with the Discord account of an admin to edit the offers, see clicks and run predictions.'}),
      state.loginError ? h('p', {class:'adm-err', text:state.loginError}) : null,
      h('button', {type:'button', class:'adm-discord', text:'Log in with Discord', onclick:demo ? function(){ state.name = 'Demo admin'; render(); } : login})
    ]));
  }

  /* ---------- offers editor ---------- */
  function renderOffers(body){
    if(!state.offers){
      body.appendChild(h('p', {class:'adm-muted', text:'Loading offers…'}));
      api('GET', '/admin/offers').then(function(r){ state.offers = r.data.offers || []; state.sha = r.sha; state.sel = 0; render(); })
        .catch(function(e){ body.innerHTML = ''; body.appendChild(h('p', {class:'adm-err', text:e.code === 'github' ? 'Could not read the offers from GitHub (status ' + (e.data.status || '?') + '). Check GITHUB_TOKEN in the games Worker.' : 'Could not load the offers.'})); });
      return;
    }
    var list = h('div', {class:'adm-list'});
    state.offers.forEach(function(o, i){
      list.appendChild(h('div', {class:'adm-item' + (i === state.sel ? ' is-on' : '')}, [
        h('button', {type:'button', class:'adm-item-main', onclick:function(){ state.sel = i; render(); }}, [
          h('img', {src:o.image, alt:''}), h('span', {}, [h('b', {text:o.name || '(no name)'}), h('small', {text:o.tagline || ''})])
        ]),
        h('div', {class:'adm-item-tools'}, [
          h('button', {type:'button', title:'Move up', 'aria-label':'Move up', text:'↑', disabled:i === 0, onclick:function(){ move(i, -1); }}),
          h('button', {type:'button', title:'Move down', 'aria-label':'Move down', text:'↓', disabled:i === state.offers.length - 1, onclick:function(){ move(i, 1); }})
        ])
      ]));
    });
    list.appendChild(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'+ Add offer', onclick:addOffer}));

    var saveBar = h('div', {class:'adm-save'}, [
      h('span', {class:'adm-save-txt' + (state.dirty ? ' is-dirty' : ''), text:state.info || (state.dirty ? 'Unsaved changes' : 'All changes saved')}),
      h('button', {type:'button', class:'adm-btn', text:state.saving ? 'Saving…' : 'Save & publish', disabled:!state.dirty || state.saving, onclick:save})
    ]);
    var side = h('div', {class:'adm-side'}, [saveBar, list]);
    var o = state.offers[state.sel];
    var editor = h('div', {class:'adm-editor'});
    if(o){ editor.appendChild(offerForm(o)); }
    else editor.appendChild(h('p', {class:'adm-muted', text:'No offers yet. Add one.'}));
    var preview = h('div', {class:'adm-preview'}, [h('div', {class:'adm-label', text:'Preview'}), h('div', {class:'deal-row adm-preview-card'})]);
    body.appendChild(h('div', {class:'adm-offers'}, [side, editor, preview]));
    updatePreview();
  }
  function changed(){
    var cur = state.offers && state.offers[state.sel], item = root.querySelector('.adm-item.is-on');
    if(cur && item){ item.querySelector('b').textContent = cur.name || '(no name)'; item.querySelector('small').textContent = cur.tagline || ''; item.querySelector('img').src = cur.image; }
    state.dirty = true; state.info = null; var t = root.querySelector('.adm-save-txt'); if(t){ t.textContent = 'Unsaved changes'; t.classList.add('is-dirty'); } var b = root.querySelector('.adm-save .adm-btn'); if(b) b.disabled = state.saving; updatePreview(); }
  function updatePreview(){
    var box = root.querySelector('.adm-preview-card'), o = state.offers && state.offers[state.sel];
    if(!box || !o) return;
    O.render(box, [o], true);
    box.querySelectorAll('a').forEach(function(a){ a.addEventListener('click', function(e){ e.preventDefault(); }); });
  }
  function move(i, d){ var a = state.offers, t = a[i]; a[i] = a[i + d]; a[i + d] = t; if(state.sel === i) state.sel = i + d; else if(state.sel === i + d) state.sel = i; state.dirty = true; render(); }
  function addOffer(){
    state.offers.unshift({id:'new-offer-' + Date.now().toString(36).slice(-4), name:'New casino', image:'/assets/img/og-image.jpg', badge:'NEW', glow:'', tagline:'100% up to €500 + 100 FS', bigLabel:'Bonus value', big:'100%', code:'',
      rows:[{icon:'gift', label:'Max. bonus', value:'€500'}, {icon:'spins', label:'Free spins', value:'100'}, {icon:'card', label:'Min. deposit', value:'€20'}], payments:['visa', 'mastercard'], link:'https://', extra:null, fine:'+18 · T&C Apply · New Users Only'});
    state.sel = 0; state.dirty = true; render();
  }

  function field(label, input, hint){ return h('label', {class:'adm-field'}, [h('span', {class:'adm-label', text:label}), input, hint ? h('small', {class:'adm-hint', text:hint}) : null]); }
  function text(o, key, ph, onInput){ return h('input', {type:'text', value:o[key] || '', placeholder:ph || '', oninput:function(e){ o[key] = e.target.value; if(onInput) onInput(e); changed(); }}); }

  function offerForm(o){
    var f = h('div', {class:'adm-form'});
    var idInput = h('input', {type:'text', value:o.id, oninput:function(e){ o.id = slug(e.target.value); changed(); }, onblur:function(e){ e.target.value = o.id; }});
    f.appendChild(h('div', {class:'adm-grid2'}, [
      field('Name', text(o, 'name', 'VIRA', function(){ if(/^new-offer-/.test(o.id)){ o.id = slug(o.name); idInput.value = o.id; } })),
      field('ID', idInput, 'Used for click stats. Lowercase, no spaces.')
    ]));
    // image
    var file = h('input', {type:'file', accept:'image/webp,image/png,image/jpeg', class:'adm-file', onchange:function(e){ upload(o, e.target.files[0], imgInput, upInfo); e.target.value = ''; }});
    var imgInput = text(o, 'image', '/assets/img/…');
    var upInfo = h('small', {class:'adm-hint', text:'Banner 1672×941 (16:9), WEBP/PNG/JPG up to 1.5 MB.'});
    f.appendChild(field('Image', h('div', {class:'adm-row'}, [imgInput, h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Upload', onclick:function(){ file.click(); }}), file]), null));
    f.appendChild(upInfo);
    var glow = h('select', {onchange:function(e){ o.glow = e.target.value; changed(); }}, GLOWS.map(function(g){ return h('option', {value:g[0], text:g[1], selected:(o.glow || '') === g[0] ? 'selected' : null}); }));
    f.appendChild(h('div', {class:'adm-grid3'}, [field('Badge', text(o, 'badge', 'NEW'), 'Empty = no badge'), field('Glow', glow), field('Code', text(o, 'code', ''), 'Empty = "Not needed"')]));
    f.appendChild(field('Tagline', text(o, 'tagline', '100% up to €500 + 100 FS')));
    f.appendChild(h('div', {class:'adm-grid2'}, [field('Big label', text(o, 'bigLabel', 'Bonus value')), field('Big value', text(o, 'big', '100%'))]));
    f.appendChild(field('Link (affiliate)', text(o, 'link', 'https://')));

    // rows
    var rowsBox = h('div', {class:'adm-rows'});
    function drawRows(){
      rowsBox.innerHTML = '';
      (o.rows || []).forEach(function(r, i){
        var sel = h('select', {onchange:function(e){ r.icon = e.target.value; changed(); }}, Object.keys(O.ICONS).map(function(k){ return h('option', {value:k, text:O.ICON_NAMES[k] || k, selected:r.icon === k ? 'selected' : null}); }));
        rowsBox.appendChild(h('div', {class:'adm-rowline'}, [
          sel,
          h('input', {type:'text', value:r.label, placeholder:'Label', oninput:function(e){ r.label = e.target.value; changed(); }}),
          h('input', {type:'text', value:r.value, placeholder:'Value', oninput:function(e){ r.value = e.target.value; changed(); }}),
          h('label', {class:'adm-check', title:'Show the value in green'}, [h('input', {type:'checkbox', checked:r.free, onchange:function(e){ if(e.target.checked) r.free = true; else delete r.free; changed(); }}), 'green']),
          h('button', {type:'button', class:'adm-x', 'aria-label':'Remove row', text:'×', onclick:function(){ o.rows.splice(i, 1); drawRows(); changed(); }})
        ]));
      });
      if((o.rows || []).length < 8) rowsBox.appendChild(h('button', {type:'button', class:'adm-btn adm-btn--ghost adm-btn--sm', text:'+ Add row', onclick:function(){ (o.rows = o.rows || []).push({icon:'gift', label:'', value:''}); drawRows(); changed(); }}));
    }
    drawRows();
    f.appendChild(h('div', {class:'adm-field'}, [h('span', {class:'adm-label', text:'Rows'}), rowsBox]));

    // payments
    var pays = h('div', {class:'adm-pays'});
    Object.keys(O.PAYMENTS).forEach(function(k){
      pays.appendChild(h('label', {class:'adm-check'}, [h('input', {type:'checkbox', checked:(o.payments || []).indexOf(k) > -1, onchange:function(e){
        o.payments = o.payments || [];
        if(e.target.checked){ o.payments = Object.keys(O.PAYMENTS).filter(function(x){ return x === k || o.payments.indexOf(x) > -1; }); }
        else o.payments = o.payments.filter(function(x){ return x !== k; });
        changed();
      }}), O.PAYMENTS[k].name]));
    });
    f.appendChild(h('div', {class:'adm-field'}, [h('span', {class:'adm-label', text:'Deposit & withdrawal'}), pays]));

    // extra panel
    var exBox = h('div', {class:'adm-rows'});
    function drawExtra(){
      exBox.innerHTML = '';
      if(!o.extra){ exBox.appendChild(h('button', {type:'button', class:'adm-btn adm-btn--ghost adm-btn--sm', text:'+ Add a "+" details panel', onclick:function(){ o.extra = {title:'', items:[{b:'', t:''}]}; drawExtra(); changed(); }})); return; }
      exBox.appendChild(h('input', {type:'text', value:o.extra.title, placeholder:'Panel title, e.g. Deposit by deposit', oninput:function(e){ o.extra.title = e.target.value; changed(); }}));
      o.extra.items.forEach(function(it, i){
        exBox.appendChild(h('div', {class:'adm-rowline adm-rowline--extra'}, [
          h('input', {type:'text', value:it.b, placeholder:'Bold start (optional)', oninput:function(e){ it.b = e.target.value; changed(); }}),
          h('input', {type:'text', value:it.t, placeholder:'Text', oninput:function(e){ it.t = e.target.value; changed(); }}),
          h('button', {type:'button', class:'adm-x', 'aria-label':'Remove line', text:'×', onclick:function(){ o.extra.items.splice(i, 1); if(!o.extra.items.length) o.extra = null; drawExtra(); changed(); }})
        ]));
      });
      exBox.appendChild(h('div', {class:'adm-row'}, [
        o.extra.items.length < 10 ? h('button', {type:'button', class:'adm-btn adm-btn--ghost adm-btn--sm', text:'+ Add line', onclick:function(){ o.extra.items.push({b:'', t:''}); drawExtra(); changed(); }}) : null,
        h('button', {type:'button', class:'adm-btn adm-btn--ghost adm-btn--sm', text:'Remove panel', onclick:function(){ o.extra = null; drawExtra(); changed(); }})
      ]));
    }
    drawExtra();
    f.appendChild(h('div', {class:'adm-field'}, [h('span', {class:'adm-label', text:'"+" details panel'}), exBox]));
    f.appendChild(field('Fine print', text(o, 'fine', '+18 · T&C Apply · New Users Only')));

    // dates: NEW badge for 14 days after "added" (when the badge field is empty); "ends" = last day shown on the site
    var dateIn = function(key){ return h('input', {type:'date', value:o[key] || '', onchange:function(e){ if(e.target.value) o[key] = e.target.value; else delete o[key]; changed(); }}); };
    f.appendChild(h('label', {class:'adm-toggle adm-toggle--big', style:'margin:4px 0 12px'}, [h('input', {type:'checkbox', checked:!!o.popup, onchange:function(e){
      state.offers.forEach(function(x){ delete x.popup; });          // only one offer can be the pop-up
      if(e.target.checked) o.popup = true;
      changed();
    }}), h('span', {text:'Show this offer as a pop-up when someone opens the site (once a day per visitor; only one offer at a time)'})]));
    f.appendChild(h('div', {class:'adm-grid2'}, [
      field('Added on', dateIn('added'), 'Set by itself for new offers. With the Badge empty, it shows NEW for 14 days.'),
      field('Ends on (optional)', dateIn('ends'), 'Last day on the site. Shows "Ends in X days" in the last week, then hides the offer by itself.')
    ]));

    // review page (/reviews/<id>/)
    var rv = o.review = o.review || {};
    var rvSet = function(k, v){ rv[k] = v; changed(); };
    var lines = function(k, ph){ return h('textarea', {rows:4, placeholder:ph, oninput:function(e){ rvSet(k, e.target.value.split('\n').map(function(x){ return x.trim(); }).filter(Boolean)); }}, [(rv[k] || []).join('\n')]); };
    var rating = h('select', {onchange:function(e){ rvSet('rating', Number(e.target.value)); }}, [['0', 'No rating']].concat([5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1].map(function(x){ return [String(x), '★ ' + x.toFixed(1)]; })).map(function(x){
      return h('option', {value:x[0], text:x[1], selected:Number(rv.rating || 0) === Number(x[0]) ? 'selected' : null}); }));
    var rvText = function(k, ph){ return h('input', {type:'text', value:rv[k] || '', placeholder:ph, oninput:function(e){ rvSet(k, e.target.value); }}); };
    f.appendChild(h('details', {class:'adm-review'}, [
      h('summary', {text:'Review page (' + (o.id ? '/reviews/' + o.id + '/' : 'save first') + ')'}),
      h('p', {class:'adm-hint', text:'Every offer has a review page made from the card above (bonus, wager, payments). Everything here is optional and is added to that page. New offers get their page by themselves when you save.'}),
      h('div', {class:'adm-grid2'}, [field('Rating', rating), field('Licence', rvText('licence', 'e.g. Curaçao'))]),
      h('div', {class:'adm-grid2'}, [field('Withdrawal time', rvText('payout', 'e.g. 24–48 h')), field('Support', rvText('support', 'e.g. 24/7 live chat in Portuguese'))]),
      field('Our take', h('textarea', {rows:5, placeholder:'A few lines about the casino: what it’s good for, the bonus, what to watch out for.', oninput:function(e){ rvSet('summary', e.target.value); }}, [rv.summary || ''])),
      h('div', {class:'adm-grid2'}, [field('Pros (one per line)', lines('pros', 'MB WAY deposits\nFast withdrawals')), field('Cons (one per line)', lines('cons', '35x wagering'))]),
      o.id ? h('a', {class:'adm-link', href:'/reviews/' + o.id + '/', target:'_blank', rel:'noopener', text:'Open the review page ↗'}) : null
    ]));
    f.appendChild(h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Delete this offer', onclick:function(){
      if(!confirm('Delete ' + (o.name || 'this offer') + '? It disappears from the site when you save.')) return;
      state.offers.splice(state.sel, 1); state.sel = Math.max(0, state.sel - 1); state.dirty = true; render();
    }}));
    return f;
  }

  function upload(o, file, input, info){
    if(!file) return;
    if(file.size > 1.5 * 1024 * 1024){ info.textContent = 'That image is bigger than 1.5 MB. Make it smaller (e.g. save as WEBP) and try again.'; info.className = 'adm-hint adm-err'; return; }
    info.textContent = 'Uploading…'; info.className = 'adm-hint';
    var reader = new FileReader();
    reader.onload = function(){
      api('POST', '/admin/image', {name:o.name, data:reader.result}).then(function(r){
        o.image = r.path; input.value = r.path; changed();
        // the new file goes live with the next publish; show the local copy in the preview meanwhile
        var img = root.querySelector('.adm-preview-card .deal-media img'); if(img) img.src = reader.result;
        info.textContent = 'Uploaded. It shows on the site after you save (1–2 minutes).'; info.className = 'adm-hint adm-ok';
      }).catch(function(e){ info.textContent = e.code === 'bad_image' ? 'Only WEBP, PNG or JPG images.' : e.code === 'too_big' ? 'Image too big (max 1.5 MB).' : 'Upload failed (' + (e.code || 'error') + ').'; info.className = 'adm-hint adm-err'; });
    };
    reader.readAsDataURL(file);
  }

  function save(){
    var ids = {}, bad = null;
    state.offers.forEach(function(o){
      if(!o.id) bad = 'Every offer needs an ID.';
      else if(ids[o.id]) bad = 'Two offers have the ID "' + o.id + '".';
      ids[o.id] = 1;
      if(!/^https:\/\//.test(o.link || '')) bad = bad || (o.name + ': the link must start with https://');
    });
    if(bad){ state.info = bad; render(); return; }
    state.saving = true; render();
    api('POST', '/admin/offers/save', {offers:state.offers, sha:state.sha}).then(function(r){
      state.saving = false; state.dirty = false; state.sha = r.sha;
      state.info = 'Saved! The site updates in 1–2 minutes.' + (r.pages && r.pages.length ? ' Review page made for: ' + r.pages.join(', ') + '.' : '') + (r.fresh && r.fresh.length ? ' New offer' + (r.fresh.length > 1 ? 's' : '') + ' posted on Discord (if set up).' : ''); render();
    }).catch(function(e){
      state.saving = false;
      state.info = e.code === 'conflict' ? 'Someone else saved the offers in the meantime. Reload the page to get the latest version.' :
        e.code === 'invalid' ? 'Not saved: ' + e.data.detail : 'Not saved (' + (e.code || 'error') + '). Try again.';
      render();
    });
  }

  /* ---------- shared: 30-day bar chart, stat tiles, dates ---------- */
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  // byDay: {'YYYY-MM-DD': number}. Always shows the last 30 days, oldest on the left.
  function last30(byDay){
    var days = [];
    for(var i = 29; i >= 0; i--){
      var dt = new Date(Date.now() - i * 864e5), key = dt.toISOString().slice(0, 10);
      days.push({key:key, n:Number(byDay[key]) || 0, back:i, label:dt.getUTCDate() + ' ' + MONTHS[dt.getUTCMonth()], wd:WD[dt.getUTCDay()],
                 num:dt.getUTCDate(), mon:(i === 29 || dt.getUTCDate() === 1) ? MONTHS[dt.getUTCMonth()] : ''});
    }
    return days;
  }
  function chart30(days, unit){
    var max = Math.max.apply(null, days.map(function(d){ return d.n; }).concat([1]));
    return h('div', {class:'adm-chart'}, days.map(function(d){
      var cls = 'adm-col' + (d.back === 0 ? ' is-today' : '') + (d.back % 3 === 0 ? ' lbl-3' : '') + (d.back % 5 === 0 ? ' lbl-5' : '') + (d.n ? '' : ' is-zero');
      return h('div', {class:cls, title:d.wd + ' ' + d.label + ': ' + fmt(d.n) + ' ' + unit}, [
        h('span', {class:'adm-col-n', text:d.n ? short(d.n) : ''}),
        h('div', {class:'adm-col-bar'}, [h('i', {style:'height:' + (d.n ? Math.max(3, d.n / max * 100) : 0) + '%'})]),
        h('span', {class:'adm-col-d'}, [h('small', {text:d.wd}), h('b', {text:String(d.num)}), h('em', {text:d.mon || ' '})])
      ]);
    }));
  }
  function stat(label, value, sub, cls){ return h('div', {class:'adm-stat' + (cls ? ' ' + cls : '')}, [h('span', {text:label}), h('b', {text:value}), sub ? h('small', {text:sub}) : null]); }
  function short(n){ n = Number(n) || 0; return n >= 1e6 ? (Math.round(n / 1e5) / 10) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'K' : fmt(n); }
  function sum(list, k){ return list.reduce(function(a, x){ return a + (Number(k ? x[k] : x.n) || 0); }, 0); }
  function when(ts){ if(!ts) return '—'; var d = new Date(ts); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function ago(ts){
    if(!ts) return '—';
    var s = Math.round((Date.now() - ts) / 1000);
    if(s < 60) return 'just now'; if(s < 3600) return Math.floor(s / 60) + ' min ago'; if(s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' days ago';
  }
  function table(cols, rows, empty){
    var t = h('table', {class:'adm-table'}, [h('thead', {}, [h('tr', {}, cols.map(function(c){ return h('th', {text:c}); }))])]);
    var tb = h('tbody');
    if(!rows.length) tb.appendChild(h('tr', {}, [h('td', {colspan:cols.length, class:'adm-muted', text:empty || 'Nothing yet.'})]));
    rows.forEach(function(r){ tb.appendChild(h('tr', {}, r.map(function(c){ return c && c.nodeType ? h('td', {}, [c]) : h('td', {text:c == null ? '—' : String(c)}); }))); });
    t.appendChild(tb);
    return h('div', {class:'adm-table-wrap'}, [t]);
  }
  function loading(body, what, fn){
    var p = h('p', {class:'adm-muted', text:'Loading ' + what + '…'});
    body.appendChild(p);
    return fn().then(function(){ p.remove(); }).catch(function(e){ p.textContent = 'Could not load ' + what + (e && e.code ? ' (' + e.code + ')' : '') + '.'; p.className = 'adm-err'; });
  }
  function note(el, txt, kind){ el.textContent = txt; el.className = 'adm-hint' + (kind ? ' adm-' + kind : ''); }
  function num(v){ var n = Number(String(v).replace(/[\s,]/g, '')); return Number.isFinite(n) ? Math.round(n) : NaN; }
  function goPlayer(login){ state.player = login; state.tab = 'players'; render(); window.scrollTo(0, 0); }
  function nameLink(login, name){ return h('button', {type:'button', class:'adm-namelink', text:name || login, onclick:function(){ goPlayer(login); }}); }

  /* ---------- clicks ---------- */
  function renderClicks(body){
    var offer = state.clickOffer || '';
    loading(body, 'clicks', function(){ return api('GET', '/admin/clicks' + (offer ? '?offer=' + encodeURIComponent(offer) : '')).then(function(r){
      var names = {}; (state.offers || []).forEach(function(o){ names[o.id] = o.name; });
      var byDay = {}; r.daily.forEach(function(d){ byDay[d.day] = d.n; });
      var days = last30(byDay), total = sum(days);
      var best = days.reduce(function(a, d){ return d.n > a.n ? d : a; }, days[0]);
      var pick = h('select', {onchange:function(e){ state.clickOffer = e.target.value; render(); }}, [h('option', {value:'', text:'All offers'})].concat(r.offers.map(function(o){
        var opt = h('option', {value:o.offer, text:names[o.offer] || o.offer}); if(o.offer === offer) opt.selected = true; return opt;
      })));
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-cardhead'}, [
          h('div', {class:'adm-label', text:'Clicks per day (last 30 days)' + (offer ? ' — ' + (names[offer] || offer) : '')}),
          h('div', {class:'adm-row'}, [pick, h('button', {type:'button', class:'adm-btn adm-btn--ghost adm-btn--sm', text:'Export CSV', onclick:exportClicks})])
        ]),
        h('div', {class:'adm-stats'}, [
          stat('Today', fmt(days[29].n)), stat('Yesterday', fmt(days[28].n)), stat('Last 7 days', fmt(sum(days.slice(23)))),
          stat('Last 30 days', fmt(total), 'avg ' + fmt(Math.round(total / 30)) + ' / day'),
          stat('Best day', best.n ? fmt(best.n) : '—', best.n ? best.wd + ' ' + best.label : '')
        ]),
        chart30(days, 'clicks')
      ]));
      body.appendChild(h('div', {class:'adm-card'}, [
        table(['Offer', 'Today', '7 days', '30 days', 'All time'], r.offers.map(function(o){ return [names[o.offer] || o.offer, fmt(o.d1), fmt(o.d7), fmt(o.d30), fmt(o.total)]; }), 'No clicks yet.'),
        h('p', {class:'adm-hint', text:'A click is counted each time someone presses "Claim bonus". No cookies, nothing personal.'})
      ]));
    }); });
  }
  function exportClicks(){
    api('GET', '/admin/clicks/export').then(function(r){
      var csv = 'day,offer,clicks\n' + r.rows.map(function(x){ return x.day + ',' + x.offer + ',' + x.n; }).join('\n') + '\n';
      var a = h('a', {href:URL.createObjectURL(new Blob([csv], {type:'text/csv'})), download:'oscolderst-clicks-' + new Date().toISOString().slice(0, 10) + '.csv'});
      document.body.appendChild(a); a.click(); a.remove();
    }).catch(function(){ alert('Could not export the clicks.'); });
  }

  /* ---------- predictions ---------- */
  function renderPredictions(body){
    var form = h('div', {class:'adm-card'});
    var kind = state.predKind || 'prediction';
    var title = h('input', {type:'text', value:kind === 'battle' ? 'Slot battle: which slot pays the most?' : '', placeholder:kind === 'battle' ? 'e.g. Slot battle: which slot pays the most?' : 'Question, e.g. Will the bonus hunt finish above 100x?'});
    var opts = kind === 'battle' ? ['', '', '', ''] : ['', ''], optBox = h('div', {class:'adm-grid2'});
    var drawOpts = function(){
      optBox.innerHTML = '';
      opts.forEach(function(v, i){
        var inp = h('input', {type:'text', value:v, placeholder:kind === 'battle' ? 'Slot ' + (i + 1) + ', e.g. ' + ['Gates of Olympus', 'Sweet Bonanza', 'Wanted Dead or a Wild', 'Sugar Rush', 'Le Bandit', 'Big Bass', 'Starlight Princess', 'Fruit Party'][i] : (i ? 'Option B, e.g. Below 100x' : 'Option A, e.g. Above 100x'), oninput:function(e){ opts[i] = e.target.value; }});
        optBox.appendChild(field(kind === 'battle' ? 'Slot ' + (i + 1) : 'Option ' + 'AB'[i], kind === 'battle' && opts.length > 2 ? h('div', {class:'adm-row adm-row--tight'}, [inp, h('button', {type:'button', class:'adm-x', text:'×', title:'Remove', onclick:function(){ opts.splice(i, 1); drawOpts(); }})]) : inp));
      });
      if(kind === 'battle' && opts.length < 8) optBox.appendChild(h('div', {class:'adm-field'}, [h('span', {class:'adm-label', text:' '}), h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'+ Add a slot', onclick:function(){ opts.push(''); drawOpts(); }})]));
    };
    drawOpts();
    var msg = h('p', {class:'adm-hint'});
    form.appendChild(h('div', {class:'adm-label', text:'New prediction or slot battle'}));
    form.appendChild(h('div', {class:'adm-row'}, [['prediction', 'Prediction (2 options)'], ['battle', '🎰 Slot battle (2 to 8 slots)']].map(function(k){
      return h('button', {type:'button', class:'adm-btn' + (kind === k[0] ? '' : ' adm-btn--ghost'), text:k[1], onclick:function(){ state.predKind = k[0]; render(); }}); })));
    form.appendChild(field(kind === 'battle' ? 'Title' : 'Question', title));
    form.appendChild(optBox);
    form.appendChild(h('button', {type:'button', class:'adm-btn', text:kind === 'battle' ? 'Open slot battle' : 'Open prediction', onclick:function(){
      var list = opts.map(function(x){ return x.trim(); }).filter(Boolean);
      if(!title.value.trim() || list.length < 2 || (kind !== 'battle' && list.length !== 2)){ msg.textContent = kind === 'battle' ? 'Write a title and at least 2 slots.' : 'Fill in the question and both options.'; msg.className = 'adm-hint adm-err'; return; }
      api('POST', '/admin/predictions/create', {title:title.value, options:list, kind:kind}).then(function(){ render(); })
        .catch(function(e){ msg.textContent = e.code === 'one_at_a_time' ? 'Close the current prediction or battle first (resolve or cancel it).' : e.code === 'bad_request' ? 'Check the options: 2 to 8, all different.' : 'Could not create it.'; msg.className = 'adm-hint adm-err'; });
    }}));
    form.appendChild(msg);
    form.appendChild(h('p', {class:'adm-hint', text:kind === 'battle'
      ? 'Viewers put points on the slot they think pays the most (Games page → Predictions). Play the slots on stream, then press “… won” on the winner: the players who picked it share the whole pool in proportion to their bets (no house cut). If nobody picked it, or you cancel, everyone gets their points back.'
      : 'Players bet points on A or B. When you resolve it, the winners share the whole pool in proportion to their bets (no house cut). If nobody picked the winner, or you cancel it, everyone gets their points back.'}));
    body.appendChild(form);
    var list = h('div', {class:'adm-preds'}, [h('p', {class:'adm-muted', text:'Loading…'})]);
    body.appendChild(list);
    api('GET', '/admin/predictions').then(function(r){
      list.innerHTML = '';
      if(!r.predictions.length) list.appendChild(h('p', {class:'adm-muted', text:'No predictions yet.'}));
      r.predictions.forEach(function(p){ list.appendChild(predCard(p)); });
    }).catch(function(){ list.innerHTML = ''; list.appendChild(h('p', {class:'adm-err', text:'Could not load the predictions.'})); });
  }
  function predCard(p){
    var options = p.options || [p.opt_a, p.opt_b], total = p.pools.reduce(function(a, x){ return a + (x || 0); }, 0), info = h('p', {class:'adm-hint'});
    var act = function(path, body, ask){
      if(ask && !confirm(ask)) return;
      info.textContent = 'Working…'; info.className = 'adm-hint';
      api('POST', path, Object.assign({id:p.id}, body || {})).then(function(r){
        if(r && r.remaining > 0){ info.textContent = 'Paid ' + r.paid + ', ' + r.remaining + ' left…'; return payRest(p.id, info); }
      }).then(function(){ render(); }).catch(function(e){ info.textContent = 'Failed (' + (e.code || 'error') + ').'; info.className = 'adm-hint adm-err'; });
    };
    var tools = [];
    if(p.status === 'open') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Lock (stop bets)', onclick:function(){ act('/admin/predictions/lock'); }}));
    if(p.status === 'open' || p.status === 'locked'){
      options.forEach(function(name, i){
        tools.push(h('button', {type:'button', class:'adm-btn', text:name + ' won', onclick:function(){ act('/admin/predictions/resolve', {winner:i}, 'Resolve with "' + name + '" as the winner? Points are paid out straight away.'); }}));
      });
      tools.push(h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Cancel & refund', onclick:function(){ act('/admin/predictions/cancel', null, 'Cancel this prediction and refund everyone?'); }}));
    }
    if((p.status === 'resolved' || p.status === 'cancelled') && p.unpaid > 0) tools.push(h('button', {type:'button', class:'adm-btn', text:'Finish payouts (' + p.unpaid + ' left)', onclick:function(){ act('/admin/predictions/payout'); }}));
    var label = {open:'Open', locked:'Locked', resolved:'Resolved', cancelled:'Cancelled'}[p.status] || p.status;
    return h('div', {class:'adm-card adm-pred'}, [
      h('div', {class:'adm-pred-top'}, [h('span', {class:'adm-pill adm-pill--' + p.status, text:label}), p.kind === 'battle' ? h('span', {class:'adm-pill', text:'🎰 Slot battle'}) : null, h('b', {text:p.title})]),
      h('div', {class:'adm-pred-opts'}, options.map(function(name, i){
        return h('div', {class:'adm-pred-opt' + (p.winner === i ? ' is-winner' : '')}, [h('b', {text:name + (p.winner === i ? ' ✓' : '')}), h('span', {text:fmt(p.pools[i]) + ' points · ' + p.counts[i] + ' players' + (total ? ' · ' + Math.round(p.pools[i] / total * 100) + '%' : '')})]);
      })),
      tools.length ? h('div', {class:'adm-row'}, tools) : null,
      info
    ]);
  }
  function payRest(id, info){
    return api('POST', '/admin/predictions/payout', {id:id}).then(function(r){
      if(r.remaining > 0){ info.textContent = r.remaining + ' payouts left…'; return payRest(id, info); }
    });
  }

  /* ---------- giveaways ---------- */
  var DURATIONS = [[0, 'No end time (close it yourself)'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [360, '6 hours'], [1440, '24 hours'], [4320, '3 days'], [10080, '7 days']];
  function renderGiveaways(body){
    var title = h('input', {type:'text', placeholder:'e.g. Christmas giveaway'}), prize = h('input', {type:'text', placeholder:'e.g. €50 Amazon gift card'});
    var dur = h('select', {}, DURATIONS.map(function(d){ return h('option', {value:d[0], text:d[1]}); }));
    var price = h('input', {type:'text', inputmode:'numeric', placeholder:'e.g. 100'});
    var priceField = field('Points per ticket', price, 'Viewers buy as many tickets as they want; each ticket is one more chance.');
    priceField.style.display = 'none';
    var kind = h('select', {onchange:function(){ priceField.style.display = kind.value === 'paid' ? '' : 'none'; }}, [
      h('option', {value:'free', text:'Free — one entry per viewer'}), h('option', {value:'paid', text:'Points — viewers buy tickets'})]);
    var msg = h('p', {class:'adm-hint'});
    body.appendChild(h('div', {class:'adm-card'}, [
      h('div', {class:'adm-label', text:'New giveaway'}),
      h('div', {class:'adm-grid3'}, [field('Title', title), field('Prize', prize), field('Entries close', dur)]),
      h('div', {class:'adm-grid3', style:'margin-top:12px'}, [field('Entry', kind), priceField]),
      h('div', {class:'adm-row', style:'margin-top:12px'}, [h('button', {type:'button', class:'adm-btn', text:'Start giveaway', onclick:function(){
        if(!title.value.trim()) return note(msg, 'Write a title.', 'err');
        var p = kind.value === 'paid' ? num(price.value) : 0;
        if(kind.value === 'paid' && !(p > 0)) return note(msg, 'Write how many points one ticket costs.', 'err');
        api('POST', '/admin/giveaways/create', {title:title.value, prize:prize.value, minutes:Number(dur.value), price:p}).then(function(){ render(); })
          .catch(function(e){ note(msg, e.code === 'one_at_a_time' ? 'Draw or cancel the current giveaway first.' : 'Could not start it.', 'err'); });
      }})]),
      msg,
      h('p', {class:'adm-hint', text:'Viewers enter on the Home page, the Giveaways page or the pop-up with their Twitch login (free: one entry each; points: as many tickets as they want, more tickets = more chances). Cancelling a points giveaway gives everyone their points back. Banned players can’t enter or win. When you draw, a winner is picked at random, a wheel with every player spins on the stream and stops on them (OBS alert, link in the Shop tab), and the site shows the winner for 3 days (and on the Giveaways page) once the wheel has stopped. “Remove from the site” hides a giveaway everywhere.'})
    ]));
    var list = h('div');
    body.appendChild(list);
    loading(list, 'giveaways', function(){ return api('GET', '/admin/giveaways').then(function(r){
      if(!r.giveaways.length) list.appendChild(h('p', {class:'adm-muted', text:'No giveaways yet.'}));
      r.giveaways.forEach(function(g){ list.appendChild(giveawayCard(g)); });
    }); });
  }
  function refundRest(id, info, r){
    note(info, 'Refunding… ' + r.remaining + ' players left');
    if(r.refunded === 0 && r.failed > 0){ note(info, r.failed + ' refund(s) failed (StreamElements). Use “Finish refunds” to try again.', 'err'); return; }
    return api('POST', '/admin/giveaways/refund', {id:id}).then(function(n){ if(n.remaining > 0) return refundRest(id, info, n); });
  }
  function giveawayCard(g){
    var info = h('p', {class:'adm-hint'}), entriesBox = h('div');
    var act = function(path, ask){
      if(ask && !confirm(ask)) return;
      note(info, 'Working…');
      api('POST', path, {id:g.id}).then(function(r){
        if(r.winner){ alert('🎉 Winner: ' + r.winner.name + '\n(' + r.pool + ' players in the draw)\n\nThe wheel is spinning on the stream now (if the OBS alert is set up). The site shows the winner in ' + Math.round((r.reveal || 20000) / 1000) + ' seconds, after the wheel stops.'); }
        if(r.remaining > 0) return refundRest(g.id, info, r);
      }).then(function(){ render(); }).catch(function(e){ note(info, e.code === 'no_entries' ? 'Nobody (else) can win: no entries left in the draw.' : 'Failed (' + (e.code || 'error') + ').', 'err'); });
    };
    var tools = [];
    if(g.status === 'open') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Close entries', onclick:function(){ act('/admin/giveaways/close'); }}));
    if(g.status === 'open' || g.status === 'closed') tools.push(h('button', {type:'button', class:'adm-btn', text:'Draw winner', onclick:function(){ act('/admin/giveaways/draw', 'Draw a random winner now? Entries close.'); }}));
    if(g.status === 'drawn') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Re-draw', onclick:function(){ act('/admin/giveaways/draw', 'Pick a different winner? A new wheel spins on the stream.'); }}));
    if(g.status === 'drawn') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'🎡 Spin the wheel on stream again', onclick:function(){
      api('POST', '/admin/giveaways/wheel', {id:g.id}).then(function(){ note(info, 'Sent. The wheel stops on ' + g.winner_name + ' again (same winner).', 'ok'); }).catch(function(){ note(info, 'Could not send it.', 'err'); }); }}));
    if(g.status !== 'cancelled' && g.status !== 'drawn') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--danger', text:g.price ? 'Cancel & refund' : 'Cancel', onclick:function(){
      act('/admin/giveaways/cancel', g.price ? 'Cancel this giveaway and give everyone their points back (' + fmt(g.collected) + ' points)?' : 'Cancel this giveaway?'); }}));
    if(g.status === 'cancelled' && g.unrefunded > 0) tools.push(h('button', {type:'button', class:'adm-btn', text:'Finish refunds (' + g.unrefunded + ' left)', onclick:function(){ act('/admin/giveaways/refund'); }}));
    tools.push(g.hidden
      ? h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Show on the site again', onclick:function(){ api('POST', '/admin/giveaways/hide', {id:g.id, hidden:false}).then(function(){ render(); }); }})
      : h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Remove from the site', onclick:function(){
          if(!confirm('Remove "' + g.title + '" from the site? It disappears from the Home page, the Giveaways page and the pop-up' + (g.status === 'open' ? ', and nobody else can enter' : '') + '. You can show it again later.')) return;
          api('POST', '/admin/giveaways/hide', {id:g.id, hidden:true}).then(function(){ render(); });
        }}));
    tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'See entries (' + fmt(g.entries) + ')', onclick:function(){
      entriesBox.innerHTML = '';
      api('GET', '/admin/giveaways/entries?id=' + g.id).then(function(r){
        entriesBox.appendChild(h('div', {class:'adm-chips'}, r.entries.length ? r.entries.map(function(e){
          return g.price ? h('span', {class:'adm-chip'}, [nameLink(e.user, e.name), h('small', {text:' ×' + fmt(e.tickets)})]) : nameLink(e.user, e.name);
        }) : [h('span', {class:'adm-muted', text:'No entries yet.'})]));
      });
    }}));
    var label = {open:'Open', closed:'Entries closed', drawn:'Winner drawn', cancelled:'Cancelled'}[g.status] || g.status;
    var meta = g.price ? ['🎟️ ' + fmt(g.price) + ' points per ticket', fmt(g.entries) + ' players', fmt(g.tickets) + ' tickets', fmt(g.collected) + ' points spent', 'started ' + when(g.created)]
                       : ['Free', fmt(g.entries) + ' entries', 'started ' + when(g.created)];
    if(g.status === 'open' && g.ends) meta.push('closes ' + when(g.ends));
    return h('div', {class:'adm-card adm-pred'}, [
      h('div', {class:'adm-pred-top'}, [h('span', {class:'adm-pill adm-pill--' + (g.status === 'drawn' ? 'resolved' : g.status === 'closed' ? 'locked' : g.status), text:label}), g.hidden ? h('span', {class:'adm-pill', text:'Removed from site'}) : null, h('b', {text:g.title}), g.prize ? h('span', {class:'adm-muted', text:'— ' + g.prize}) : null]),
      h('p', {class:'adm-muted', style:'margin:0', text:meta.join(' · ')}),
      g.winner_name ? h('div', {class:'adm-winner'}, ['🏆 Winner: ', nameLink(g.winner, g.winner_name), ' · ' + when(g.drawn)]) : null,
      h('div', {class:'adm-row'}, tools), info, entriesBox
    ]);
  }

  /* ---------- shop (redemptions made on the site) ---------- */
  var SHOP_FILTERS = [['pending', 'To deliver'], ['done', 'Delivered'], ['refunded', 'Refunded'], ['all', 'All']];
  function renderShop(body){
    var filter = state.shopFilter || 'pending';
    loading(body, 'the shop', function(){ return api('GET', '/admin/shop?status=' + filter).then(function(r){
      var counts = {}; (r.counts || []).forEach(function(c){ counts[c.status] = c.c; });
      counts.all = (counts.pending || 0) + (counts.done || 0) + (counts.refunded || 0);
      var list = h('div');
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Redemptions made on the site'}),
        h('div', {class:'adm-row'}, SHOP_FILTERS.map(function(f){
          return h('button', {type:'button', class:'adm-btn ' + (filter === f[0] ? '' : 'adm-btn--ghost'), text:f[1] + ' (' + fmt(counts[f[0]] || 0) + ')', onclick:function(){ state.shopFilter = f[0]; render(); }});
        })),
        list,
        h('p', {class:'adm-hint', text:'The points are taken when the viewer redeems. “Delivered” only marks it as done for you (the viewer sees it in their ticket). “Refund” gives the ' + r.points + ' back. Subscriber-only items are still redeemed on StreamElements and don’t show here.'})
      ]));
      if(!r.redemptions.length) list.appendChild(h('p', {class:'adm-muted', text:filter === 'pending' ? 'Nothing to deliver. 🎉' : 'Nothing here yet.'}));
      r.redemptions.forEach(function(x){ list.appendChild(shopRow(x, r.points)); });
      body.appendChild(shopChatCard(r.settings));
      body.appendChild(h('div', {class:'adm-card adm-muted'}, ['The OBS alert link (shop alerts and wheels on stream) is in the ', h('button', {type:'button', class:'adm-namelink', text:'Stream tab', onclick:function(){ state.tab = 'stream'; render(); }}), '.']));
    }); });
  }
  function shopRow(x, points){
    var info = h('p', {class:'adm-hint'});
    var act = function(path, ask){
      if(ask && !confirm(ask)) return;
      note(info, 'Working…');
      api('POST', path, {id:x.id}).then(function(){ render(); }).catch(function(e){ note(info, e.code === 'already_refunded' ? 'Already refunded.' : e.code === 'points_error' ? 'StreamElements did not take the points back. Try again.' : 'Failed (' + (e.code || 'error') + ').', 'err'); });
    };
    var tools = [];
    if(x.status === 'pending') tools.push(h('button', {type:'button', class:'adm-btn', text:'Mark delivered', onclick:function(){ act('/admin/shop/done'); }}));
    if(x.status === 'done') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Back to “to deliver”', onclick:function(){ act('/admin/shop/undo'); }}));
    if(x.status !== 'refunded') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Refund', onclick:function(){
      act('/admin/shop/refund', 'Give ' + fmt(x.cost) + ' ' + points + ' back to ' + (x.name || x.user) + ' and cancel ' + x.ref + ' (' + x.item + ')?'); }}));
    var label = {pending:'To deliver', done:'Delivered', refunded:'Refunded'}[x.status] || x.status;
    var pill = {pending:'locked', done:'open', refunded:'cancelled'}[x.status] || '';
    var meta = [fmt(x.cost) + ' ' + points, 'redeemed ' + when(x.ts) + ' (' + ago(x.ts) + ')'];
    if(x.done_ts && x.status !== 'pending') meta.push((x.status === 'refunded' ? 'refunded ' : 'delivered ') + when(x.done_ts) + (x.done_by ? ' by ' + x.done_by : ''));
    return h('div', {class:'adm-card adm-pred adm-shoprow'}, [
      h('div', {class:'adm-pred-top'}, [h('span', {class:'adm-pill adm-pill--' + pill, text:label}), h('code', {class:'adm-ref', text:'#' + x.ref}), h('b', {text:x.item}), h('span', {class:'adm-muted', text:'—'}), nameLink(x.user, x.name)]),
      h('p', {class:'adm-muted', style:'margin:0', text:meta.join(' · ')}),
      x.input && x.input.length ? h('div', {class:'adm-shopinput'}, x.input.map(function(f){ return h('div', {}, [h('span', {text:f.field + ': '}), h('b', {text:f.value})]); })) : null,
      h('div', {class:'adm-row'}, tools), info
    ]);
  }
  function shopChatCard(st){
    var on = h('input', {type:'checkbox', checked:st.chat}), text = h('input', {type:'text', value:st.chatText, maxlength:300});
    var prev = h('p', {class:'adm-preview-line'}), msg = h('p', {class:'adm-hint'});
    var upd = function(){ prev.textContent = 'Preview: ' + (text.value.trim() || st.chatDefault).replace(/\{user\}/g, 'LuckyLuke').replace(/\{item\}/g, 'VIP 1 week').replace(/\{cost\}/g, '5,000').replace(/\{points\}/g, 'barrotes'); };
    text.addEventListener('input', upd); upd();
    return h('div', {class:'adm-card'}, [
      h('div', {class:'adm-label', text:'Twitch chat message'}),
      h('label', {class:'adm-toggle adm-toggle--big'}, [on, h('span', {text:'Post in the Twitch chat (StreamElements bot) when someone redeems on the site'})]),
      field('Message', text, 'Use {user}, {item}, {cost} and {points}. Leave it empty for the default.'),
      prev,
      h('div', {class:'adm-row'}, [
        h('button', {type:'button', class:'adm-btn', text:'Save', onclick:function(){
          api('POST', '/admin/shop/settings', {chat:on.checked, chatText:text.value}).then(function(){ note(msg, 'Saved.', 'ok'); }).catch(function(){ note(msg, 'Could not save.', 'err'); });
        }}),
        h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Use the default text', onclick:function(){ text.value = st.chatDefault; upd(); }})
      ]),
      msg
    ]);
  }
  function overlayCard(key){
    var url = 'https://oscolderst.com/overlay/?key=' + key;
    var link = h('input', {type:'text', value:url, readonly:true, class:'adm-mono', onfocus:function(e){ e.target.select(); }}), msg = h('p', {class:'adm-hint'});
    return h('div', {class:'adm-card'}, [
      h('div', {class:'adm-label', text:'Stream alerts (OBS)'}),
      h('p', {class:'adm-muted', style:'margin:0 0 10px', text:'One link for both: an alert with a sound when someone redeems on the site, and the giveaway wheel when you draw a winner.'}),
      h('div', {class:'adm-row adm-copyrow'}, [link, h('button', {type:'button', class:'adm-btn', text:'Copy link', onclick:function(){
        (navigator.clipboard ? navigator.clipboard.writeText(link.value) : Promise.reject()).then(function(){ note(msg, 'Copied. Paste it in OBS.', 'ok'); }, function(){ link.select(); note(msg, 'Press Ctrl+C to copy.'); });
      }})]),
      h('ol', {class:'adm-steps'}, [
        h('li', {text:'In OBS: Sources → + → Browser.'}),
        h('li', {text:'Paste the link in URL. Width 1920, height 1080, and let it cover the whole screen (it’s transparent): shop alerts show at the top, the wheel in the middle.'}),
        h('li', {text:'Tick “Control audio via OBS” if you want the sound in the stream mix.'}),
        h('li', {text:'Press the test buttons below to check it.'})
      ]),
      h('p', {class:'adm-hint', text:'Optional: add &duration=10 to the link to keep each alert on screen longer (seconds), or &sound=0 to mute it. Keep the link private: anyone with it can see the alerts.'}),
      h('div', {class:'adm-row'}, [
        h('button', {type:'button', class:'adm-btn', text:'Send a test alert', onclick:function(){
          api('POST', '/admin/overlay/test', {type:'redeem'}).then(function(){ note(msg, 'Sent. It shows up in OBS within a few seconds.', 'ok'); }).catch(function(){ note(msg, 'Could not send it.', 'err'); });
        }}),
        h('button', {type:'button', class:'adm-btn', text:'🎡 Test the giveaway wheel', onclick:function(){
          api('POST', '/admin/overlay/test', {type:'wheel'}).then(function(){ note(msg, 'Sent. The wheel spins in OBS within a few seconds (with test names).', 'ok'); }).catch(function(){ note(msg, 'Could not send it.', 'err'); });
        }}),
        h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Make a new link', onclick:function(){
          if(!confirm('Make a new link? The old one stops working, so you have to paste the new one in OBS.')) return;
          api('POST', '/admin/overlay/newkey').then(function(r){ link.value = 'https://oscolderst.com/overlay/?key=' + r.key; note(msg, 'New link ready. Update it in OBS.', 'ok'); }).catch(function(){ note(msg, 'Could not make a new link.', 'err'); });
        }})
      ]),
      msg
    ]);
  }

  /* ---------- slot requests ---------- */
  var SLOT_FILTERS = [['pending', 'Queue'], ['played', 'Played'], ['skipped', 'Skipped'], ['all', 'All']];
  function renderSlots(body){
    var filter = state.slotFilter || 'pending';
    loading(body, 'the slot requests', function(){ return api('GET', '/admin/slots?status=' + filter).then(function(r){
      var st = r.settings, counts = {}; (r.counts || []).forEach(function(c){ counts[c.status] = c.c; });
      counts.all = (counts.pending || 0) + (counts.played || 0) + (counts.skipped || 0);
      var on = h('input', {type:'checkbox', checked:st.on}), price = h('input', {type:'text', inputmode:'numeric', value:st.price}), max = h('input', {type:'text', inputmode:'numeric', value:st.max});
      var noteIn = h('input', {type:'text', value:st.note || '', maxlength:200, placeholder:'e.g. Only slots from Pragmatic Play, no bonus buys'}), msg = h('p', {class:'adm-hint'});
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Requests'}),
        h('label', {class:'adm-toggle adm-toggle--big'}, [on, h('span', {text:'Open: viewers can request slots on the site (/slot-requests/)'})]),
        h('div', {class:'adm-grid3'}, [field('Price (' + r.points + ', 0 = free)', price), field('Requests in the queue per viewer', max), field('Note for viewers (optional)', noteIn)]),
        h('div', {class:'adm-row', style:'margin-top:12px'}, [h('button', {type:'button', class:'adm-btn', text:'Save', onclick:function(){
          api('POST', '/admin/slots/settings', {on:on.checked, price:num(price.value), max:num(max.value), note:noteIn.value}).then(function(){ note(msg, on.checked ? 'Saved. Requests are open.' : 'Saved. Requests are closed.', 'ok'); })
            .catch(function(){ note(msg, 'Check the numbers (max 20 per viewer).', 'err'); });
        }})]), msg
      ]));
      var list = h('div');
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Requests'}),
        h('div', {class:'adm-row'}, SLOT_FILTERS.map(function(f){
          return h('button', {type:'button', class:'adm-btn ' + (filter === f[0] ? '' : 'adm-btn--ghost'), text:f[1] + ' (' + fmt(counts[f[0]] || 0) + ')', onclick:function(){ state.slotFilter = f[0]; render(); }});
        })), list,
        h('p', {class:'adm-hint', text:'“Played” moves it to the played list on the site. “Skip & refund” gives the viewer their points back (e.g. the slot isn’t available). The queue is shown in order, oldest first.'})
      ]));
      if(!r.requests.length) list.appendChild(h('p', {class:'adm-muted', text:filter === 'pending' ? 'The queue is empty.' : 'Nothing here yet.'}));
      r.requests.forEach(function(x, i){
        var info = h('p', {class:'adm-hint'});
        var act = function(path, ask){ if(ask && !confirm(ask)) return; api('POST', path, {id:x.id}).then(function(){ render(); }).catch(function(e){ note(info, 'Failed (' + (e.code || 'error') + ').', 'err'); }); };
        var tools = [];
        if(x.status === 'pending'){
          tools.push(h('button', {type:'button', class:'adm-btn', text:'✓ Played', onclick:function(){ act('/admin/slots/played'); }}));
          tools.push(h('button', {type:'button', class:'adm-btn adm-btn--danger', text:x.cost ? 'Skip & refund' : 'Skip', onclick:function(){ act('/admin/slots/skip', 'Skip "' + x.slot + '"' + (x.cost ? ' and give ' + fmt(x.cost) + ' ' + r.points + ' back to ' + x.name : '') + '?'); }}));
        }
        if(x.status === 'played') tools.push(h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Back to the queue', onclick:function(){ act('/admin/slots/undo'); }}));
        var pill = {pending:['In queue', 'locked'], played:['Played', 'open'], skipped:['Skipped', 'cancelled']}[x.status] || [x.status, ''];
        list.appendChild(h('div', {class:'adm-card adm-pred adm-shoprow'}, [
          h('div', {class:'adm-pred-top'}, [h('span', {class:'adm-pill adm-pill--' + pill[1], text:filter === 'pending' ? '#' + (i + 1) : pill[0]}), h('b', {text:x.slot}), h('span', {class:'adm-muted', text:'—'}), nameLink(x.user, x.name)]),
          h('p', {class:'adm-muted', style:'margin:0', text:(x.cost ? fmt(x.cost) + ' ' + r.points + ' · ' : 'free · ') + 'asked ' + when(x.ts) + ' (' + ago(x.ts) + ')' + (x.done_ts ? ' · ' + (x.status === 'played' ? 'played ' : 'skipped ') + when(x.done_ts) + (x.done_by ? ' by ' + x.done_by : '') : '')}),
          tools.length ? h('div', {class:'adm-row'}, tools) : null, info
        ]));
      });
    }); });
  }

  /* ---------- stream: wheel of fortune + OBS link ---------- */
  function renderStream(body){
    loading(body, 'the stream tools', function(){ return Promise.all([api('GET', '/admin/wheel'), api('GET', '/admin/shop?status=pending')]).then(function(rr){
      var presets = rr[0].presets || [], cur = state.wheel || (presets[0] ? clone(presets[0]) : {name:'Wheel of fortune', items:['Gates of Olympus', 'Sweet Bonanza', 'Sugar Rush', 'Wanted Dead or a Wild', 'Le Bandit', 'Big Bass Splash']});
      state.wheel = cur;
      var name = h('input', {type:'text', value:cur.name, maxlength:60, oninput:function(e){ cur.name = e.target.value; }});
      var items = h('textarea', {rows:8, placeholder:'One option per line', oninput:function(e){ cur.items = e.target.value.split('\n').map(function(x){ return x.trim(); }).filter(Boolean); count.textContent = cur.items.length + ' options'; }}, [cur.items.join('\n')]);
      var count = h('small', {class:'adm-hint', text:cur.items.length + ' options'}), msg = h('p', {class:'adm-hint'}), result = h('div', {class:'adm-wheel-result'});
      var pick = h('select', {onchange:function(e){ var p = presets[Number(e.target.value)]; if(p){ state.wheel = clone(p); render(); } }},
        [h('option', {value:'', text:presets.length ? 'Load a saved wheel…' : 'No saved wheels yet'})].concat(presets.map(function(p, i){ return h('option', {value:i, text:p.name + ' (' + p.items.length + ')'}); })));
      var savePresets = function(list, okText){ return api('POST', '/admin/wheel/save', {presets:list}).then(function(r){ presets = r.presets; note(msg, okText, 'ok'); setTimeout(render, 600); }).catch(function(){ note(msg, 'Could not save.', 'err'); }); };
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'🎡 Wheel of fortune'}),
        h('p', {class:'adm-muted', style:'margin:0 0 10px', text:'Spins a wheel on the stream (OBS alert below) with your options and stops on a random one, picked by the server. Use it for slot picks, bonus buys, punishments, anything.'}),
        h('div', {class:'adm-grid2'}, [field('Saved wheels', pick), field('Title (shown on stream)', name)]),
        field('Options (one per line, 2 to 60; write one twice to make it twice as likely)', items), count,
        h('div', {class:'adm-row', style:'margin-top:12px'}, [
          h('button', {type:'button', class:'adm-btn', text:'🎡 Spin on stream', onclick:function(){
            if(cur.items.length < 2) return note(msg, 'Write at least 2 options.', 'err');
            note(msg, 'Spinning…');
            api('POST', '/admin/wheel/spin', {title:cur.name, items:cur.items}).then(function(r){
              note(msg, 'Sent to OBS. The wheel stops in about 10 seconds.', 'ok');
              result.innerHTML = ''; result.appendChild(h('span', {text:'Result: '})); result.appendChild(h('b', {text:r.result}));
            }).catch(function(e){ note(msg, e.code === 'need_two' ? 'Write at least 2 options.' : 'Could not spin.', 'err'); });
          }}),
          h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Save this wheel', onclick:function(){
            if(cur.items.length < 2) return note(msg, 'Write at least 2 options.', 'err');
            var list = presets.filter(function(p){ return p.name !== cur.name; }).concat([{name:cur.name, items:cur.items}]);
            savePresets(list, 'Saved as "' + cur.name + '".');
          }}),
          presets.some(function(p){ return p.name === cur.name; }) ? h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Delete saved wheel', onclick:function(){
            if(!confirm('Delete the saved wheel "' + cur.name + '"?')) return;
            savePresets(presets.filter(function(p){ return p.name !== cur.name; }), 'Deleted.');
          }}) : null
        ]), msg, result
      ]));
      body.appendChild(overlayCard(rr[1].overlayKey));
    }); });
  }

  /* ---------- daily reward ---------- */
  function renderDaily(body){
    loading(body, 'the daily reward', function(){ return api('GET', '/admin/daily').then(function(r){
      var rule = r.rule, base = h('input', {type:'text', inputmode:'numeric', value:rule.base}), step = h('input', {type:'text', inputmode:'numeric', value:rule.step}), max = h('input', {type:'text', inputmode:'numeric', value:rule.max});
      var prev = h('p', {class:'adm-preview-line'}), msg = h('p', {class:'adm-hint'});
      var upd = function(){
        var b = num(base.value), st = num(step.value), m = num(max.value);
        if(!(b > 0) || !(st >= 0) || !(m >= 0)){ prev.textContent = 'Use whole numbers (max 0 = no limit).'; return; }
        var seq = [1, 2, 3, 7, 14, 30].map(function(d){ var a = b + st * (d - 1); return 'day ' + d + ': ' + fmt(m ? Math.min(m, a) : a); });
        var capDay = m && st ? Math.ceil((m - b) / st) + 1 : 0;
        prev.textContent = seq.join(' · ') + (capDay > 1 ? ' — reaches the max on day ' + capDay : '');
      };
      [base, step, max].forEach(function(i){ i.addEventListener('input', upd); }); upd();
      var byDay = {}; r.series.forEach(function(d){ byDay[d.day] = d.claims; });
      var days = last30(byDay), todayRow = r.series.filter(function(d){ return d.day === r.today; })[0] || {claims:0, points:0};
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Reward'}),
        h('div', {class:'adm-grid3'}, [field('Day 1 points', base), field('Extra per day in a row', step), field('Max per day (0 = no max)', max)]),
        prev,
        h('div', {class:'adm-row'}, [
          h('button', {type:'button', class:'adm-btn', text:'Save', onclick:function(){
            api('POST', '/admin/daily/save', {base:num(base.value), step:num(step.value), max:num(max.value)}).then(function(){ note(msg, 'Saved. The site uses the new values straight away.', 'ok'); })
              .catch(function(){ note(msg, 'Check the numbers (the max can’t be lower than day 1).', 'err'); });
          }}),
          h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Back to defaults (' + r.defaults.base + ' / +' + r.defaults.step + ' / max ' + r.defaults.max + ')', onclick:function(){
            api('POST', '/admin/daily/save', {reset:true}).then(function(){ render(); });
          }})
        ]),
        msg
      ]));
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Claims per day (last 30 days)'}),
        h('div', {class:'adm-stats'}, [
          stat('Claims today', fmt(todayRow.claims)), stat('Points today', fmt(todayRow.points)),
          stat('Claims, 30 days', fmt(sum(r.series, 'claims')), fmt(sum(r.series, 'points')) + ' points'),
          stat('Players ever', fmt(r.totals.players)), stat('Points given ever', fmt(r.totals.points))
        ]),
        chart30(days, 'claims')
      ]));
      body.appendChild(h('div', {class:'adm-grid2'}, [
        h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Current streaks'}), table(['Player', 'Streak', 'Last claim'], r.streaks.map(function(x){ return [nameLink(x.user, x.name), '🔥 ' + x.streak, x.last_day === r.today ? 'today' : 'yesterday']; }), 'No streaks yet.')]),
        h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Best streaks ever'}), table(['Player', 'Best', 'Points won'], r.best.map(function(x){ return [nameLink(x.user, x.name), fmt(x.best) + ' days', fmt(x.total)]; }), 'No claims yet.')])
      ]));
    }); });
  }

  /* ---------- games: settings and stats ---------- */
  var GAME_NAMES = {coinflip:'Coinflip', dice:'Dice', plinko:'Plinko', mines:'Mines', blackjack:'Blackjack', crash:'Crash', prediction:'Predictions'};
  function renderGames(body){
    loading(body, 'the games', function(){ return api('GET', '/admin/games').then(function(r){
      var L = r.limits, min = h('input', {type:'text', inputmode:'numeric', value:L.min}), max = h('input', {type:'text', inputmode:'numeric', value:L.max});
      var off = {}; (L.disabled || []).forEach(function(g){ off[g] = true; });
      var msg = h('p', {class:'adm-hint'});
      var toggles = r.games.map(function(g){
        return h('label', {class:'adm-toggle'}, [h('input', {type:'checkbox', checked:!off[g], onchange:function(e){ off[g] = !e.target.checked; }}), h('span', {text:GAME_NAMES[g] || g})]);
      });
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Settings'}),
        h('div', {class:'adm-grid2'}, [field('Min bet', min), field('Max bet', max)]),
        h('span', {class:'adm-label', style:'margin-top:12px', text:'Games on the site'}),
        h('div', {class:'adm-toggles'}, toggles),
        h('div', {class:'adm-row', style:'margin-top:12px'}, [h('button', {type:'button', class:'adm-btn', text:'Save', onclick:function(){
          api('POST', '/admin/games/save', {min:num(min.value), max:num(max.value), disabled:r.games.filter(function(g){ return off[g]; })})
            .then(function(){ note(msg, 'Saved. Turned-off games disappear from the Games page; games already running can still finish.', 'ok'); })
            .catch(function(){ note(msg, 'Check the numbers (max must be at least the min).', 'err'); });
        }})]),
        msg,
        r.problems ? h('p', {class:'adm-err', text:'⚠ ' + r.problems + ' bet(s) had a payout problem with StreamElements. Check those players in the Players tab.'}) : null
      ]));
      var byDay = {}; r.daily.forEach(function(d){ byDay[d.day] = d.wagered; });
      var w30 = sum(r.daily, 'wagered'), p30 = sum(r.daily, 'paid');
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Points bet per day (last 30 days)'}),
        h('div', {class:'adm-stats'}, [
          stat('Bets, 30 days', fmt(sum(r.daily, 'bets'))), stat('Points bet', fmt(w30)), stat('Points paid out', fmt(p30)),
          stat('Players’ result', (p30 - w30 >= 0 ? '+' : '') + fmt(p30 - w30), w30 ? 'return ' + (p30 / w30 * 100).toFixed(1) + '%' : '', p30 - w30 >= 0 ? 'is-up' : 'is-down')
        ]),
        chart30(last30(byDay), 'points bet')
      ]));
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'By game'}),
        table(['Game', 'Bets (7d)', 'Bet (7d)', 'Paid (7d)', 'Return (7d)', 'Bet (30d)'], r.by30.map(function(g30){
          var g7 = r.by7.filter(function(x){ return x.game === g30.game; })[0] || {bets:0, wagered:0, paid:0};
          return [GAME_NAMES[g30.game] || g30.game, fmt(g7.bets), fmt(g7.wagered), fmt(g7.paid), g7.wagered ? (g7.paid / g7.wagered * 100).toFixed(1) + '%' : '—', fmt(g30.wagered)];
        }), 'No bets yet.')
      ]));
      body.appendChild(h('div', {class:'adm-grid2'}, [
        h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Biggest wins (7 days)'}), table(['Player', 'Game', 'Bet', 'Won'], r.wins.map(function(x){ return [nameLink(x.user, x.name), GAME_NAMES[x.game] || x.game, fmt(x.bet), '+' + fmt(x.payout - x.bet)]; }), 'No wins yet.')]),
        h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Top players (7 days)'}), table(['Player', 'Bets', 'Bet', 'Result'], r.players.map(function(x){ var n = x.paid - x.wagered; return [nameLink(x.user, x.name), fmt(x.bets), fmt(x.wagered), (n >= 0 ? '+' : '') + fmt(n)]; }), 'No players yet.')])
      ]));
    }); });
  }

  /* ---------- players ---------- */
  function renderPlayers(body){
    var q = h('input', {type:'text', placeholder:'Search a Twitch name…', value:state.playerQ || ''});
    var results = h('div', {class:'adm-plist'}), detail = h('div');
    var search = function(){
      state.playerQ = q.value.trim();
      results.innerHTML = '';
      api('GET', '/admin/players' + (state.playerQ ? '?q=' + encodeURIComponent(state.playerQ) : '')).then(function(r){
        if(!r.players.length) results.appendChild(h('p', {class:'adm-muted', text:'No players found. Only players who played, claimed the daily reward or were banned show up.'}));
        r.players.forEach(function(p){
          results.appendChild(h('button', {type:'button', class:'adm-pitem' + (state.player === p.user ? ' is-on' : ''), onclick:function(){ state.player = p.user; render(); }}, [
            h('b', {text:p.name || p.user}), p.banned ? h('span', {class:'adm-pill adm-pill--cancelled', text:'Banned'}) : null, h('small', {text:p.last ? 'active ' + ago(p.last) : 'daily reward only'})
          ]));
        });
      }).catch(function(){ results.appendChild(h('p', {class:'adm-err', text:'Could not search.'})); });
    };
    q.addEventListener('keydown', function(e){ if(e.key === 'Enter') search(); });
    body.appendChild(h('div', {class:'adm-players'}, [
      h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:state.playerQ ? 'Search' : 'Recently active'}),
        h('div', {class:'adm-row'}, [q, h('button', {type:'button', class:'adm-btn', text:'Search', onclick:search})]),
        results
      ]),
      detail
    ]));
    search();
    if(state.player) playerDetail(detail, state.player);
    else detail.appendChild(h('div', {class:'adm-card adm-muted', text:'Pick a player to see their points, history and streak, give or take points, or ban them from the games.'}));
  }
  function playerDetail(box, login){
    loading(box, login, function(){ return api('GET', '/admin/player?login=' + encodeURIComponent(login)).then(function(p){
      var t = p.totals || {}, net = (t.paid || 0) - (t.wagered || 0);
      var amount = h('input', {type:'text', inputmode:'numeric', placeholder:'Amount, e.g. 500'}), reason = h('input', {type:'text', placeholder:'Reason (optional), e.g. giveaway prize'});
      var msg = h('p', {class:'adm-hint'}), banReason = h('input', {type:'text', placeholder:'Reason (optional)'});
      var move = function(sign){
        var n = num(amount.value);
        if(!(n > 0)) return note(msg, 'Write an amount.', 'err');
        if(!confirm((sign > 0 ? 'Give ' : 'Take ') + fmt(n) + ' points ' + (sign > 0 ? 'to ' : 'from ') + p.name + '?')) return;
        api('POST', '/admin/player/points', {login:login, amount:sign * n, reason:reason.value}).then(function(r){ note(msg, 'Done. New balance: ' + fmt(r.balance) + '.', 'ok'); amount.value = ''; reason.value = ''; })
          .catch(function(e){ note(msg, e.code === 'not_enough_points' ? p.name + ' doesn’t have that many points.' : 'Failed (' + (e.code || 'error') + ').', 'err'); });
      };
      box.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-pred-top'}, [h('b', {class:'adm-pname', text:p.name}), h('span', {class:'adm-muted', text:'twitch.tv/' + p.login}), p.banned ? h('span', {class:'adm-pill adm-pill--cancelled', text:'Banned'}) : null]),
        h('div', {class:'adm-stats'}, [
          stat('Points now', p.points == null ? '?' : fmt(p.points)), stat('Bets', fmt(t.bets)), stat('Points bet', fmt(t.wagered)),
          stat('Result', (net >= 0 ? '+' : '') + fmt(net), null, net >= 0 ? 'is-up' : 'is-down'),
          stat('Daily streak', p.daily ? '🔥 ' + p.daily.streak : '—', p.daily ? 'best ' + p.daily.best + ' · ' + fmt(p.daily.total) + ' points won' : 'never claimed')
        ]),
        h('span', {class:'adm-label', text:'Give or take points'}),
        h('div', {class:'adm-row'}, [amount, reason, h('button', {type:'button', class:'adm-btn', text:'Give', onclick:function(){ move(1); }}), h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Take', onclick:function(){ move(-1); }})]),
        msg,
        h('span', {class:'adm-label', style:'margin-top:14px', text:'Games access'}),
        p.banned
          ? h('div', {class:'adm-row'}, [h('span', {class:'adm-muted', text:'Banned ' + when(p.banned.ts) + ' by ' + p.banned.by + (p.banned.reason ? ' — ' + p.banned.reason : '')}),
              h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'Unban', onclick:function(){ api('POST', '/admin/player/unban', {login:login}).then(function(){ render(); }); }})])
          : h('div', {class:'adm-row'}, [banReason, h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Ban from games', onclick:function(){
              if(!confirm('Ban ' + p.name + '? They can’t play, bet on predictions, claim the daily reward or enter giveaways.')) return;
              api('POST', '/admin/player/ban', {login:login, reason:banReason.value}).then(function(){ render(); });
            }})])
      ]));
      if(p.spending) box.appendChild(spendingCard(p.spending));
      box.appendChild(h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Last 30 bets'}),
        table(['When', 'Game', 'Bet', 'Paid', 'Result'], p.history.map(function(b){
          var res = b.status === 'active' ? 'playing' : b.status !== 'ok' ? '⚠ ' + b.status : (b.payout - b.bet >= 0 ? '+' : '') + fmt(b.payout - b.bet);
          return [when(b.ts), GAME_NAMES[b.game] || b.game, fmt(b.bet), fmt(b.payout), res];
        }), 'No bets yet.')]));
    }); });
  }

  /* where a player's points went */
  var SPEND_COLORS = {games:'#ffb648', predictions:'#a78bfa', giveaways:'#3ddc84', shop:'#5ab4ff', admin:'#ff8a8a'};
  function spendingCard(sp){
    var rows = [], parts = {games:0, predictions:0, giveaways:0, shop:0, admin:0}, out = 0, back = 0;
    var signed = function(n){ return (n > 0 ? '+' : '') + fmt(n); };
    var add = function(kind, where, spent, got, details){
      parts[kind] += spent; out += spent; back += got;
      rows.push([h('span', {class:'adm-where'}, [h('i', {style:'background:' + SPEND_COLORS[kind]}), where]), spent ? fmt(spent) : '—', got ? fmt(got) : '—',
                 h('span', {class:got - spent > 0 ? 'adm-up' : got - spent < 0 ? 'adm-down' : 'adm-muted', text:got || spent ? signed(got - spent) : '—'}), details || '']);
    };
    sp.games.forEach(function(g){
      add(g.game === 'prediction' ? 'predictions' : 'games', GAME_NAMES[g.game] || g.game, g.spent || 0, g.back || 0, fmt(g.bets) + (g.game === 'prediction' ? ' predictions' : ' bets'));
    });
    if(sp.predictionsOpen) add('predictions', 'Predictions (open)', sp.predictionsOpen, 0, 'waiting for the result');
    var gw = sp.giveaways;
    if(gw.entered) add('giveaways', 'Giveaways', gw.spent, gw.refunded, fmt(gw.entered) + ' giveaway' + (gw.entered === 1 ? '' : 's') + (gw.tickets && gw.spent ? ' · ' + fmt(gw.tickets) + ' tickets' : '') +
      (gw.refunded ? ' · ' + fmt(gw.refunded) + ' refunded' : '') + (gw.won ? ' · 🏆 won ' + gw.won : ''));
    if(!sp.shop.ok) rows.push([h('span', {class:'adm-where'}, [h('i', {style:'background:' + SPEND_COLORS.shop}), 'Shop']), '?', '—', '—', 'Couldn’t read the StreamElements store right now']);
    else if(sp.shop.count) add('shop', 'Shop', sp.shop.spent, 0, sp.shop.items.map(function(i){ return i.name + ' ×' + i.count; }).join(', '));
    if(sp.daily.claims) add('admin', 'Daily reward', 0, sp.daily.got, fmt(sp.daily.claims) + ' claims');
    if(sp.admin.moves) add('admin', 'Admins', sp.admin.taken, sp.admin.given, fmt(sp.admin.moves) + ' change' + (sp.admin.moves === 1 ? '' : 's') + ' in the Players tab');
    var net = back - out;
    var bar = h('div', {class:'adm-spendbar'}), legend = h('div', {class:'adm-legend'});
    [['games', 'Games'], ['predictions', 'Predictions'], ['giveaways', 'Giveaways'], ['shop', 'Shop'], ['admin', 'Taken by admins']].forEach(function(k){
      if(!parts[k[0]]) return;
      var pct = parts[k[0]] / out * 100;
      bar.appendChild(h('i', {style:'width:' + pct + '%;background:' + SPEND_COLORS[k[0]], title:k[1] + ': ' + fmt(parts[k[0]]) + ' (' + Math.round(pct) + '%)'}));
      legend.appendChild(h('span', {}, [h('i', {style:'background:' + SPEND_COLORS[k[0]]}), k[1] + ' ' + Math.round(pct) + '%']));
    });
    return h('div', {class:'adm-card'}, [
      h('div', {class:'adm-label', text:'Where the points go'}),
      h('div', {class:'adm-stats'}, [
        stat('Points spent', fmt(out)), stat('Points received', fmt(back), 'wins, refunds, daily reward, admins'),
        stat('Overall', signed(net), null, net >= 0 ? 'is-up' : 'is-down')
      ]),
      out ? bar : null, out ? legend : null,
      table(['Where', 'Spent', 'Got back', 'Result', 'Details'], rows, 'No points spent on the site or in the shop yet.'),
      h('p', {class:'adm-hint', text:'Counts the games, predictions, giveaways, the daily reward and admin changes on this site, plus the StreamElements shop (last ' + fmt(sp.shop.checked || 0) + ' redemptions). Points earned by watching the stream or used in other chat commands aren’t included.'})
    ]);
  }

  /* ---------- site: banner, theme, socials ---------- */
  var STYLE_NAMES = {gold:'Gold', red:'Red', purple:'Purple', green:'Green'};
  var NETS = {twitch:'Twitch', youtube:'YouTube', instagram:'Instagram', discord:'Discord', tiktok:'TikTok', x:'X (Twitter)', telegram:'Telegram', kick:'Kick'};
  function renderSite(body){
    loading(body, 'the site settings', function(){ return api('GET', '/admin/site').then(function(r){
      var b = clone(r.banner), msg = h('p', {class:'adm-hint'});
      var prev = h('div', {class:'adm-banner-prev'});
      var paint = function(){
        prev.innerHTML = '';
        if(!b.text){ prev.appendChild(h('span', {class:'adm-muted', text:'Write a message to see the banner.'})); return; }
        prev.appendChild(h('div', {class:'site-banner site-banner--' + (b.style || 'gold')}, [h('span', {class:'site-banner-txt', text:b.text}), b.link ? h('span', {class:'site-banner-link', text:(b.linkText || 'Open') + ' →'}) : null]));
      };
      var inp = function(k, ph){ return h('input', {type:'text', value:b[k] || '', placeholder:ph, oninput:function(e){ b[k] = e.target.value; paint(); }}); };
      var styles = h('div', {class:'adm-row'}, r.styles.map(function(st){
        return h('label', {class:'adm-swatch adm-swatch--' + st}, [h('input', {type:'radio', name:'bstyle', checked:b.style === st, onchange:function(){ b.style = st; paint(); }}), h('span', {text:STYLE_NAMES[st] || st})]);
      }));
      paint();
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Announcement banner'}),
        h('label', {class:'adm-toggle adm-toggle--big'}, [h('input', {type:'checkbox', checked:b.on, onchange:function(e){ b.on = e.target.checked; }}), h('span', {text:'Show the banner on every page'})]),
        field('Message', inp('text', 'e.g. 🔴 Stream tonight at 21h — bonus hunt with 50 bonuses!')),
        h('div', {class:'adm-grid2'}, [field('Link (optional)', inp('link', 'https://… or /offers/')), field('Button text', inp('linkText', 'e.g. Watch'))]),
        h('span', {class:'adm-label', style:'margin-top:12px', text:'Colour'}), styles,
        h('span', {class:'adm-label', style:'margin-top:12px', text:'Preview'}), prev,
        h('div', {class:'adm-row', style:'margin-top:12px'}, [h('button', {type:'button', class:'adm-btn', text:'Save banner', onclick:function(){
          api('POST', '/admin/site/banner', b).then(function(){ note(msg, b.on ? 'Saved. The banner shows up on the site within a minute.' : 'Saved. The banner is hidden.', 'ok'); })
            .catch(function(e){ note(msg, (e.data && e.data.detail) || 'Could not save.', 'err'); });
        }})]),
        msg
      ]));
      var theme = r.theme, tmsg = h('p', {class:'adm-hint'});
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Theme'}),
        h('div', {class:'adm-radios'}, [['auto', 'Automatic — Christmas from 1 December to 6 January'], ['xmas', 'Always Christmas'], ['normal', 'Always normal']].map(function(t){
          return h('label', {class:'adm-toggle'}, [h('input', {type:'radio', name:'theme', checked:theme === t[0], onchange:function(){ theme = t[0]; }}), h('span', {text:t[1]})]);
        })),
        h('div', {class:'adm-row', style:'margin-top:12px'}, [h('button', {type:'button', class:'adm-btn', text:'Save theme', onclick:function(){
          api('POST', '/admin/site/theme', {theme:theme}).then(function(){ note(tmsg, 'Saved. Visitors see it on their next page load.', 'ok'); }).catch(function(){ note(tmsg, 'Could not save.', 'err'); });
        }})]),
        tmsg
      ]));
      var socialsBox = h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Social links (Home and Community page)'})]);
      body.appendChild(socialsBox);
      var lbBox = h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Leaderboard prizes (this month)'})]);
      if(SHOW_LEADERBOARD) body.appendChild(lbBox);
      if(SHOW_LEADERBOARD) loading(lbBox, 'the leaderboard', function(){ return api('GET', '/admin/leaderboard').then(function(lr){ leaderboardEditor(lbBox, lr); }); });
      var dcBox = h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Discord notifications'})]);
      body.appendChild(dcBox);
      loading(dcBox, 'Discord', function(){ return api('GET', '/admin/discord').then(function(dr){ discordEditor(dcBox, dr); }); });
      loading(socialsBox, 'the social links', function(){ return api('GET', '/admin/socials').then(function(sr){ socialsEditor(socialsBox, sr); }); });
    }); });
  }
  var SHOW_LEADERBOARD = false;   // the /leaderboard/ page is off for now
  function leaderboardEditor(box, lr){
    var inputs = [0, 1, 2].map(function(i){ return h('input', {type:'text', value:lr.prizes[i] || '', maxlength:80, placeholder:['e.g. 10,000 barrotes', 'e.g. 5,000 barrotes', 'e.g. 2,500 barrotes'][i]}); });
    var noteIn = h('input', {type:'text', value:lr.note || '', maxlength:200, placeholder:'e.g. Prizes are paid in the first stream of the month.'}), msg = h('p', {class:'adm-hint'});
    var top = (lr.month.rows || []).slice(0, 5);
    box.appendChild(h('p', {class:'adm-muted', style:'margin:0 0 10px', text:'The “This month” board on /leaderboard/ ranks the players by points won in the games and predictions this month. It starts again on the 1st. Prizes are optional and shown on top of the board; you pay them yourself (Players tab → give points).'}));
    box.appendChild(h('div', {class:'adm-grid3'}, [field('🥇 1st', inputs[0]), field('🥈 2nd', inputs[1]), field('🥉 3rd', inputs[2])]));
    box.appendChild(field('Note (optional)', noteIn));
    box.appendChild(h('div', {class:'adm-row', style:'margin-top:12px'}, [h('button', {type:'button', class:'adm-btn', text:'Save prizes', onclick:function(){
      api('POST', '/admin/leaderboard/save', {prizes:inputs.map(function(i){ return i.value; }), note:noteIn.value}).then(function(){ note(msg, 'Saved.', 'ok'); }).catch(function(){ note(msg, 'Could not save.', 'err'); });
    }}), h('a', {class:'adm-link', href:'/leaderboard/', target:'_blank', rel:'noopener', text:'Open the leaderboard ↗'})]));
    box.appendChild(msg);
    box.appendChild(h('span', {class:'adm-label', style:'margin-top:14px', text:'Top 5 right now'}));
    box.appendChild(table(['#', 'Player', 'Points won', 'Bets'], top.map(function(x, i){ return [String(i + 1), nameLink(x.user, x.name), '+' + fmt(x.net), fmt(x.bets)]; }), 'Nobody is up this month yet.'));
    if(lr.month.lastMonth && lr.month.lastMonth.top.length) box.appendChild(h('p', {class:'adm-hint', text:'Last month: ' + lr.month.lastMonth.top.map(function(x, i){ return (i + 1) + '. ' + x.name + ' (+' + fmt(x.net) + ')'; }).join(' · ')}));
  }
  function discordEditor(box, dr){
    var msg = h('p', {class:'adm-hint'});
    var tog = function(k, label){ return h('label', {class:'adm-toggle'}, [h('input', {type:'checkbox', checked:dr[k], disabled:!dr.team, onchange:function(e){ dr[k] = e.target.checked; api('POST', '/admin/discord/save', {shop:dr.shop, slots:dr.slots, giveaways:dr.giveaways}).then(function(){ note(msg, 'Saved.', 'ok'); }); }}), h('span', {text:label})]); };
    var test = function(which){ note(msg, 'Sending…'); api('POST', '/admin/discord/test', {which:which}).then(function(){ note(msg, 'Sent. Check the channel.', 'ok'); })
      .catch(function(e){ note(msg, e.code === 'not_configured' ? 'That webhook isn’t set up yet (see below).' : 'Discord didn’t accept it. Check the webhook link.', 'err'); }); };
    box.appendChild(h('div', {class:'adm-grid2'}, [
      h('div', {}, [h('b', {text:(dr.team ? '✅' : '⚪') + ' Team channel (private)'}), h('p', {class:'adm-hint', text:dr.team ? 'Posts when:' : 'Not set up: add DISCORD_WEBHOOK to the games Worker.'}),
        h('div', {class:'adm-radios'}, [tog('shop', 'someone redeems a shop item on the site'), tog('slots', 'someone requests a slot'), tog('giveaways', 'a giveaway winner is drawn')]),
        h('button', {type:'button', class:'adm-btn adm-btn--ghost', style:'margin-top:10px', text:'Send a test', disabled:!dr.team, onclick:function(){ test('team'); }})]),
      h('div', {}, [h('b', {text:(dr.offers ? '✅' : '⚪') + ' Offers channel (public)'}), h('p', {class:'adm-hint', text:dr.offers ? 'Posts a card when you add a new offer in the Offers tab.' : 'Not set up: add DISCORD_WEBHOOK_OFFERS to the games Worker.'}),
        h('button', {type:'button', class:'adm-btn adm-btn--ghost', style:'margin-top:10px', text:'Send a test', disabled:!dr.offers, onclick:function(){ test('offers'); }})])
    ]));
    box.appendChild(msg);
    box.appendChild(h('p', {class:'adm-hint', text:'How to set it up: in Discord, open the channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL. In Cloudflare, open the oscolderst-games Worker → Settings → Variables and Secrets → Add → type Secret, name DISCORD_WEBHOOK (or DISCORD_WEBHOOK_OFFERS), paste the link → Deploy. Treat the link like a password.'}));
  }
  var DEFAULT_SOCIALS = [
    {network:'twitch', url:'https://www.twitch.tv/oscolderst', handle:'twitch.tv/oscolderst', desc:'Live slots and bonus hunt streams.', on:true},
    {network:'youtube', url:'https://www.youtube.com/@oscolderstclips', handle:'@oscolderstclips', desc:'Clips and stream highlights.', on:true},
    {network:'instagram', url:'https://www.instagram.com/oscolderst.clipes/', handle:'@oscolderst.clipes', desc:'The best clips and moments from the stream.', on:true},
    {network:'discord', url:'https://discord.gg/PJyxGuTXU', handle:'discord.gg/PJyxGuTXU', desc:'Join the server and chat with the community.', on:true}
  ];
  function socialsEditor(box, sr){
    var list = (sr.data && sr.data.socials && sr.data.socials.length) ? sr.data.socials : clone(DEFAULT_SOCIALS), sha = sr.sha;
    var rows = h('div', {class:'adm-rows'}), msg = h('p', {class:'adm-hint'});
    var draw = function(){
      rows.innerHTML = '';
      list.forEach(function(x, i){
        var sel = h('select', {onchange:function(e){ x.network = e.target.value; }}, Object.keys(NETS).map(function(k){ var o = h('option', {value:k, text:NETS[k]}); if(k === x.network) o.selected = true; return o; }));
        var t = function(k, ph){ return h('input', {type:'text', value:x[k] || '', placeholder:ph, oninput:function(e){ x[k] = e.target.value; }}); };
        rows.appendChild(h('div', {class:'adm-social'}, [
          h('div', {class:'adm-row'}, [
            h('label', {class:'adm-check'}, [h('input', {type:'checkbox', checked:x.on !== false, onchange:function(e){ x.on = e.target.checked; }}), 'Show']),
            sel,
            h('button', {type:'button', class:'adm-x', text:'↑', disabled:i === 0, onclick:function(){ list.splice(i - 1, 0, list.splice(i, 1)[0]); draw(); }}),
            h('button', {type:'button', class:'adm-x', text:'↓', disabled:i === list.length - 1, onclick:function(){ list.splice(i + 1, 0, list.splice(i, 1)[0]); draw(); }}),
            h('button', {type:'button', class:'adm-x', text:'×', title:'Remove', onclick:function(){ list.splice(i, 1); draw(); }})
          ]),
          h('div', {class:'adm-grid3'}, [t('url', 'https://…'), t('handle', '@handle'), t('desc', 'Short description (Community page)')])
        ]));
      });
    };
    draw();
    box.appendChild(rows);
    box.appendChild(h('div', {class:'adm-row', style:'margin-top:12px'}, [
      h('button', {type:'button', class:'adm-btn adm-btn--ghost', text:'+ Add a network', onclick:function(){ list.push({network:'tiktok', url:'', handle:'', desc:'', on:true}); draw(); }}),
      h('button', {type:'button', class:'adm-btn', text:'Save social links', onclick:function(){
        note(msg, 'Saving…');
        api('POST', '/admin/socials/save', {socials:list, sha:sha}).then(function(r){ sha = r.sha; note(msg, 'Saved. The site updates in a minute or two.', 'ok'); })
          .catch(function(e){ note(msg, e.code === 'conflict' ? 'Someone else changed them meanwhile: reload the page.' : (e.data && e.data.detail) || 'Could not save (' + (e.code || 'error') + ').', 'err'); });
      }})
    ]));
    box.appendChild(msg);
  }

  /* ---------- log ---------- */
  var LOG_NAMES = {'offers.save':'Saved offers', 'offers.image':'Uploaded image', 'prediction.create':'Opened prediction', 'prediction.lock':'Locked prediction', 'prediction.resolve':'Resolved prediction',
    'prediction.cancel':'Cancelled prediction', 'giveaway.create':'Started giveaway', 'giveaway.close':'Closed giveaway', 'giveaway.draw':'Drew winner', 'giveaway.redraw':'Re-drew winner', 'giveaway.cancel':'Cancelled giveaway', 'giveaway.hide':'Removed giveaway from site', 'giveaway.show':'Showed giveaway again',
    'daily.save':'Changed daily reward', 'daily.reset':'Reset daily reward', 'games.save':'Changed games', 'player.points':'Moved points', 'player.ban':'Banned player', 'player.unban':'Unbanned player',
    'banner.on':'Banner on', 'banner.off':'Banner off', 'theme':'Changed theme', 'socials.save':'Saved social links',
    'battle.create':'Opened slot battle', 'leaderboard.save':'Changed leaderboard prizes', 'slots.settings':'Changed slot requests', 'slots.played':'Played requested slot', 'slots.skip':'Skipped requested slot',
    'wheel.save':'Saved wheels', 'wheel.spin':'Spun the wheel', 'shop.done':'Delivered shop item', 'shop.undo':'Shop item back to pending', 'shop.refund':'Refunded shop item', 'shop.settings':'Changed shop chat message', 'overlay.newkey':'New OBS alert link'};
  function renderLog(body){
    loading(body, 'the log', function(){ return api('GET', '/admin/log').then(function(r){
      body.appendChild(h('div', {class:'adm-card'}, [h('div', {class:'adm-label', text:'Last 200 changes'}),
        table(['When', 'Admin', 'What', 'Details'], r.log.map(function(l){ return [when(l.ts), l.admin, LOG_NAMES[l.action] || l.action, l.detail]; }), 'Nothing changed yet.')]));
    }); });
  }

  /* ---------- start ---------- */
  handleCallback().then(function(){
    var auth = ls(STORE);
    if(demo && /admindemo=in/.test(location.search)) state.name = 'Demo admin';
    if(!auth || demo){ render(); return; }
    api('GET', '/admin/me').then(function(r){ state.name = r.name; render(); }).catch(function(){ ls(STORE, null); render(); });
  });
})();
