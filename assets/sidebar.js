// Builds the left sidebar on every page. Kept in one place on purpose: the old
// per-page copies drifted (one page once had the markup but not its script).
(function(){
  var ICON = {
    dice:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
    home:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>',
    gift:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12v9H4v-9"/><path d="M2 7h20v5H2z"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>',
    star:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.6 6.6L21 10l-5 4.4L17.4 21 12 17.6 6.6 21 8 14.4 3 10l6.4-1.4z"/></svg>',
    live:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="15" height="12" rx="2"/><path d="M17 11l5-3v10l-5-3z"/></svg>',
    clip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 9l5 3-5 3z"/></svg>',
    twitch:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 10l-4 4v-4H6V4h14v10l-3 3z"/></svg>',
    bag:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
    ext:'<svg class="ext" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>',
    users:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    trophy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>',
    chart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V10M12 21V4M20 21v-7"/><path d="M2 21h20"/></svg>',
    slot:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="16" height="14" rx="2"/><path d="M7 5v14M13 5v14"/><path d="M18 9h2a1 1 0 0 1 1 1v1"/><circle cx="21" cy="5" r="1.5"/><path d="M21 6.5V11"/></svg>',
    menu:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>'
  };

  var NAV = [
    { href:'/',             icon:'home', label:'Home' },
    { href:'/offers/',      icon:'gift', label:'Offers' },
    { href:'/live/',        icon:'live', label:'Live' },
    { href:'/clips/',       icon:'clip', label:'Clips' },
    { href:'/bonus-hunts/', icon:'star', label:'Bonus Hunts' },
    { href:'/shop/',        icon:'bag',  label:'Shop' },
    { href:'/games/',       icon:'dice', label:'Games' },
    { href:'/giveaways/',   icon:'trophy', label:'Giveaways' },
    // { href:'/leaderboard/', icon:'chart', label:'Leaderboard' },   // hidden for now (page removed); put it back with /leaderboard/index.html
    { href:'/slot-requests/', icon:'slot', label:'Slot requests' },
    { group:'Links' },
    { href:'https://www.twitch.tv/oscolderst', icon:'twitch', label:'Stream', ext:true },
    { href:'/community/', icon:'users', label:'Community' }
  ];

  function navHtml(){
    return NAV.map(function(i){
      if(i.group) return '<div class="side-group">' + i.group + '</div>';
      var attrs = i.ext ? ' target="_blank" rel="noopener"' : '';
      return '<a href="' + i.href + '"' + attrs + '>' + ICON[i.icon] + i.label + (i.ext ? ICON.ext : '') + '</a>';
    }).join('');
  }

  var markup =
    '<div class="mobile-bar">' +
      '<button class="side-toggle" id="sideToggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="sidebar">' + ICON.menu + '</button>' +
      '<a class="mobile-brand" href="/" aria-label="oscolderst home"><img src="/assets/img/logo.webp" alt="oscolderst" width="640" height="141"></a>' +
      '<a class="live-badge live-badge--mobile" hidden target="_blank" rel="noopener"><i></i>LIVE</a>' +
      '<div class="ub-slot"></div>' +
    '</div>' +
    '<div class="user-bar" id="userBar"><a class="live-badge" hidden target="_blank" rel="noopener"><i></i>LIVE</a><div class="ub-slot"></div></div>' +
    '<div class="side-backdrop" id="sideBackdrop"></div>' +
    '<aside class="sidebar" id="sidebar">' +
      '<a class="side-brand" href="/" aria-label="oscolderst home">' +
        '<img class="brand-logo" src="/assets/img/logo.webp" alt="oscolderst" width="640" height="141">' +
      '</a>' +
      '<div class="side-promos">' +
        '<a class="side-promo accent" href="/offers/">' +
          '<span class="promo-icon">' + ICON.gift + '</span>' +
          '<span><span class="promo-label">Claim</span><span class="promo-title">Offers</span></span>' +
        '</a>' +
        '<a class="side-promo ghost" href="/shop/">' +
          '<span class="promo-icon">' + ICON.bag + '</span>' +
          '<span><span class="promo-title">Shop</span></span>' +
        '</a>' +
      '</div>' +
      '<nav class="side-nav">' + navHtml() + '</nav>' +
    '</aside>';

  document.body.insertAdjacentHTML('afterbegin', markup);

  var sidebar = document.getElementById('sidebar');
  var toggle = document.getElementById('sideToggle');
  var backdrop = document.getElementById('sideBackdrop');

  function setOpen(open){
    sidebar.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.style.overflow = open ? 'hidden' : '';
  }

  toggle.addEventListener('click', function(){ setOpen(!sidebar.classList.contains('is-open')); });
  backdrop.addEventListener('click', function(){ setOpen(false); });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') setOpen(false); });
  sidebar.addEventListener('click', function(e){ if(e.target.closest('a')) setOpen(false); });
  window.addEventListener('resize', function(){ if(window.innerWidth > 1024) setOpen(false); });

  function normalise(p){ return p.replace(/index\.html$/, '').replace(/\/+$/, '') || '/'; }
  var here = normalise(location.pathname);
  sidebar.querySelectorAll('.side-nav a').forEach(function(a){
    if(a.target === '_blank') return;
    if(normalise(a.pathname) === here) a.classList.add('is-active');
  });

  /* ---------- user bar: Twitch name + channel points, on every page ----------
     Uses the Games login (signed by our games Worker) or, failing that, the Shop login.
     Points are read from the public StreamElements API. */
  var UB = {
    channel:'taydodrill',
    clientId:'oibkvy081u7ca43quphnn7cina3l0b',
    redirect:'https://oscolderst.com/games/',
    api:'https://api.streamelements.com/kappa/v2'
  };
  var ubIcons = {
    twitch:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.3 3 3 6.4v13.3h4.6V22h2.6l2.4-2.3h3.7l5-4.9V3H4.3zm15.4 11-2.9 2.8h-4.6l-2.4 2.4v-2.4H6V4.8h13.7V14zM16.9 7.9v4.9h-1.7V7.9h1.7zm-4.6 0v4.9h-1.7V7.9h1.7z"/></svg>',
    coin:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#ffb648"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="#a8650f" stroke-width="2"/></svg>',
    chev:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    gift:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
    fire:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c.6 3.2 2.6 4.9 4.3 6.7C18 10.5 19 12.4 19 15a7 7 0 0 1-14 0c0-2.3.9-4 2.2-5.4.2 1.6.9 2.8 2.2 3.4C9 9.4 10.3 5.3 12 2zm0 11.5c-.4 1.6-2.5 2.5-2.5 4.4a2.5 2.5 0 0 0 5 0c0-1.9-2.1-2.8-2.5-4.4z"/></svg>'
  };
  function ubRead(k, json){ try{ var v = localStorage.getItem(k); return json ? JSON.parse(v || 'null') : v; }catch(e){ return null; } }
  function ubUser(){
    var g = ubRead('oscolderst_games', true);
    if(g && g.user && g.user.login) return {login:g.user.login, name:g.user.name || g.user.login, avatar:g.user.avatar || ''};
    var shop = ubRead('oscolderst_twitch_user');
    if(shop) return {login:String(shop).toLowerCase(), name:String(shop), avatar:''};
    return null;
  }
  var ubState = {points:null, label:'points'};
  function ubFmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function ubShort(n){
    n = Number(n || 0);
    if(n < 10000) return ubFmt(n);
    if(n < 1e6) return Math.floor(n / 1000) + 'K';
    return (Math.floor(n / 1e4) / 100).toFixed(2).replace(/\.?0+$/, '') + 'M';
  }
  function ubRender(){
    var u = ubUser();
    document.querySelectorAll('.ub-slot').forEach(function(slot){
      slot.innerHTML = '';
      if(!u){
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'ub-login';
        b.innerHTML = ubIcons.twitch + '<span>Log in</span>';
        b.addEventListener('click', ubLogin);
        slot.appendChild(b);
        return;
      }
      var wrap = document.createElement('div'); wrap.className = 'ub-wrap';
      var pill = document.createElement('button');
      pill.type = 'button'; pill.className = 'ub-pill'; pill.setAttribute('aria-haspopup', 'true'); pill.setAttribute('aria-expanded', 'false');
      var av = document.createElement('span'); av.className = 'ub-avatar';
      if(u.avatar){ var img = document.createElement('img'); img.src = u.avatar; img.alt = ''; av.appendChild(img); } else av.textContent = u.name.charAt(0).toUpperCase();
      var nm = document.createElement('span'); nm.className = 'ub-name'; nm.textContent = u.name;
      var pts = document.createElement('span'); pts.className = 'ub-points';
      pts.innerHTML = ubIcons.coin;
      var val = document.createElement('b'); val.textContent = ubState.points == null ? '…' : (slot.closest('.mobile-bar') ? ubShort(ubState.points) : ubFmt(ubState.points)); pts.appendChild(val);
      var lab = document.createElement('small'); lab.textContent = ubState.label; pts.appendChild(lab);
      pill.appendChild(av); pill.appendChild(nm); pill.appendChild(pts);
      pill.insertAdjacentHTML('beforeend', '<span class="ub-chev">' + ubIcons.chev + '</span>');
      pill.title = u.name + ' — ' + (ubState.points == null ? '' : ubFmt(ubState.points) + ' ' + ubState.label);
      var menu = document.createElement('div'); menu.className = 'ub-menu'; menu.hidden = true;
      menu.innerHTML = '<a href="/games/">Games</a><a href="/shop/">Shop</a><a href="/shop/#my-redemptions">My redemptions</a>';
      var out = document.createElement('button'); out.type = 'button'; out.textContent = 'Log out';
      out.addEventListener('click', ubLogout);
      menu.appendChild(out);
      pill.addEventListener('click', function(e){
        e.stopPropagation();
        var open = menu.hidden;
        document.querySelectorAll('.ub-menu').forEach(function(m){ m.hidden = true; });
        document.querySelectorAll('.ub-pill').forEach(function(p){ p.setAttribute('aria-expanded', 'false'); });
        menu.hidden = !open; pill.setAttribute('aria-expanded', String(open));
      });
      wrap.appendChild(pill); wrap.appendChild(menu);
      slot.appendChild(drButton());
      slot.appendChild(wrap);
    });
  }
  document.addEventListener('click', function(){ document.querySelectorAll('.ub-menu').forEach(function(m){ m.hidden = true; }); });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') document.querySelectorAll('.ub-menu').forEach(function(m){ m.hidden = true; }); });

  function ubJSON(url){ return fetch(url).then(function(r){ if(r.status === 404) return null; if(!r.ok) throw new Error('http'); return r.json(); }); }
  var ubChannel = null;
  function ubChannelId(){
    if(ubChannel) return ubChannel;
    var cached = null; try{ cached = sessionStorage.getItem('oscolderst_se_channel'); }catch(e){}
    ubChannel = cached ? Promise.resolve(cached) : ubJSON(UB.api + '/channels/' + UB.channel).then(function(c){ try{ sessionStorage.setItem('oscolderst_se_channel', c._id); }catch(e){} return c._id; });
    ubChannel.then(function(id){ return ubJSON(UB.api + '/loyalty/' + id); }).then(function(d){
      var n = d && ((d.loyalty && d.loyalty.name) || d.name); if(n){ ubState.label = n; window.OSC_POINTS_NAME = n; ubRender(); }
    }).catch(function(){});
    return ubChannel;
  }
  function ubLoadPoints(){
    var u = ubUser();
    if(!u){ ubState.points = null; ubRender(); return; }
    ubChannelId().then(function(id){ return ubJSON(UB.api + '/points/' + id + '/' + encodeURIComponent(u.login)); })
      .then(function(d){ ubState.points = d ? Number(d.points) || 0 : 0; ubRender(); })
      .catch(function(){ ubRender(); });
  }
  // Same Twitch login as the Games page; after it, the Games page sends you back here.
  function ubLogin(){
    var st;
    try{ var bytes = new Uint8Array(16); crypto.getRandomValues(bytes); st = Array.prototype.map.call(bytes, function(b){ return ('0' + b.toString(16)).slice(-2); }).join(''); }
    catch(e){ st = String(Math.random()).slice(2) + Date.now(); }
    try{ sessionStorage.setItem('gm_state', st); sessionStorage.setItem('gm_return', location.pathname + location.search); }catch(e){}
    location.href = 'https://id.twitch.tv/oauth2/authorize?response_type=token&client_id=' + encodeURIComponent(UB.clientId) +
      '&redirect_uri=' + encodeURIComponent(UB.redirect) + '&scope=&state=' + encodeURIComponent(st);
  }
  function ubLogout(){
    try{ localStorage.removeItem('oscolderst_games'); localStorage.removeItem('oscolderst_twitch_user'); }catch(e){}
    ubState.points = null;
    ubRender();
    window.dispatchEvent(new CustomEvent('oscolderst:auth', {detail:{loggedIn:false}}));
  }
  /* ---------- daily reward: a button in the top bar, once a day (Portugal time), with a streak ---------- */
  var DR_API = 'https://oscolderst-games.oscolderst.workers.dev';
  var dr = {status:null, skew:0, busy:false, timer:null};
  function drSession(){ var g = ubRead('oscolderst_games', true); return g && g.session ? g.session : null; }
  function drLeft(){ return dr.status ? Math.max(0, dr.status.nextAt - (Date.now() + dr.skew)) : 0; }
  function drFmtLeft(ms){
    var m = Math.ceil(ms / 60000), h = Math.floor(m / 60); m = m % 60;
    return h ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m + 'm';
  }
  function drAmount(){ return dr.status ? dr.status.amount : 100; }
  function drRule(){ return (dr.status && dr.status.rule) || {base:100, step:10, max:0}; }
  function drAmountFor(day){ var r = drRule(), a = r.base + r.step * (Math.max(1, day) - 1); return r.max ? Math.min(r.max, a) : a; }
  function drButton(){
    var st = dr.status, ready = !st || st.available;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ub-daily' + (ready ? ' is-ready' : '');
    if(ready){
      b.innerHTML = ubIcons.gift + '<span class="ub-daily-txt">Daily <b>+' + ubFmt(drAmount()) + '</b></span>';
      b.title = 'Claim your daily ' + ubFmt(drAmount()) + ' ' + ubState.label;
      if(st && st.streak) b.insertAdjacentHTML('beforeend', '<span class="ub-daily-streak">' + ubIcons.fire + st.streak + '</span>');
    } else {
      b.innerHTML = '<span class="ub-daily-fire">' + ubIcons.fire + '</span><b class="ub-daily-n">' + st.streak + '</b><span class="ub-daily-txt">day' + (st.streak === 1 ? '' : 's') + '</span>';
      b.title = 'Daily reward claimed. Next one in ' + drFmtLeft(drLeft());
    }
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', function(e){ e.stopPropagation(); drClick(); });
    return b;
  }
  function drSetStatus(d){
    if(!d || d.nextAt == null) return;
    dr.status = d;
    dr.skew = d.now ? d.now - Date.now() : 0;
    clearTimeout(dr.timer);
    if(!d.available) dr.timer = setTimeout(drLoad, Math.min(drLeft() + 2000, 2147483000));
    ubRender();
  }
  function drFetch(path, method){
    var s = drSession();
    return fetch(DR_API + path, {method: method || 'GET', headers: {Authorization: 'Bearer ' + s}}).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(d){ d._status = r.status; return d; });
    });
  }
  function drExpired(){
    try{ localStorage.removeItem('oscolderst_games'); }catch(e){}
    dr.status = null;
    ubLoadPoints();
  }
  function drLoad(){
    if(!drSession()){ if(dr.status){ dr.status = null; ubRender(); } return; }
    drFetch('/daily').then(function(d){
      if(d._status === 401) return drExpired();
      if(d._status === 200) drSetStatus(d);
    }).catch(function(){});
  }
  function drClick(){
    if(!drSession()) return drModal('login');
    if(dr.status && !dr.status.available) return drModal('claimed');
    if(dr.busy) return;
    dr.busy = true;
    document.querySelectorAll('.ub-daily').forEach(function(b){ b.disabled = true; });
    drFetch('/daily/claim', 'POST').then(function(d){
      if(d._status === 401){ drExpired(); return drModal('login'); }
      if(d._status === 200){
        drSetStatus(d);
        if(typeof d.balance === 'number' && !isNaN(d.balance)){
          ubState.points = d.balance;
          try{ window.dispatchEvent(new CustomEvent('oscolderst:daily', {detail:{balance:d.balance}})); }catch(e){}
        } else ubLoadPoints();
        ubRender();
        return drModal('won', d);
      }
      if(d.error === 'already_claimed'){ drSetStatus(d); return drModal('claimed'); }
      drModal('error');
    }).catch(function(){ drModal('error'); }).then(function(){
      dr.busy = false;
      document.querySelectorAll('.ub-daily').forEach(function(b){ b.disabled = false; });
    });
  }
  function drWeek(streak){
    var filled = streak ? ((streak - 1) % 7) + 1 : 0, out = '';
    for(var i = 1; i <= 7; i++){
      var day = Math.floor(Math.max(streak - 1, 0) / 7) * 7 + i;
      out += '<span class="dr-day' + (i <= filled ? ' is-on' : '') + '"><i>' + (i <= filled ? ubIcons.fire : '') + '</i>Day ' + day + '<small>+' + ubFmt(drAmountFor(day)) + '</small></span>';
    }
    return '<div class="dr-week">' + out + '</div>';
  }
  var drEl = null, drTick = null;
  function drClose(){
    if(!drEl) return;
    clearInterval(drTick);
    drEl.classList.remove('is-open');
    var el = drEl; drEl = null;
    setTimeout(function(){ el.remove(); }, 200);
    document.removeEventListener('keydown', drKey);
  }
  function drKey(e){ if(e.key === 'Escape') drClose(); }
  function drModal(kind, d){
    if(drEl) drEl.remove();
    var st = dr.status || {}, label = ubState.label, html;
    if(kind === 'won'){
      html = '<div class="dr-burst">' + ubIcons.coin + '</div>' +
        '<h2 class="dr-title">You won <span>' + ubFmt(d.claimed) + ' ' + label + '</span>!</h2>' +
        '<p class="dr-sub">The ' + label + ' were added to your balance' + (ubState.points != null ? ': now <b>' + ubFmt(ubState.points) + '</b>.' : '.') + '</p>' +
        '<div class="dr-streak">' + ubIcons.fire + '<b>' + d.streak + '-day streak</b>' + (d.best > d.streak ? '<small>Best: ' + d.best + '</small>' : '') + '</div>' +
        drWeek(d.streak) +
        '<p class="dr-next">Come back tomorrow for <b>+' + ubFmt(d.amount) + '</b>.' + (drRule().max && d.claimed >= drRule().max ? ' You\'re at the max daily reward!' : drRule().step ? ' Every day in a row adds +' + ubFmt(drRule().step) + (drRule().max ? ', up to ' + ubFmt(drRule().max) : '') + '.' : '') + '</p>' +
        '<button type="button" class="dr-ok">Nice!</button>';
    } else if(kind === 'claimed'){
      html = '<div class="dr-burst is-done">' + ubIcons.fire + '</div>' +
        '<h2 class="dr-title">Already claimed today</h2>' +
        '<p class="dr-sub">Your next ' + ubFmt(drAmount()) + ' ' + label + ' are ready in <b class="dr-left">' + drFmtLeft(drLeft()) + '</b>.</p>' +
        '<div class="dr-streak">' + ubIcons.fire + '<b>' + (st.streak || 0) + '-day streak</b>' + (st.best > st.streak ? '<small>Best: ' + st.best + '</small>' : '') + '</div>' +
        drWeek(st.streak || 0) +
        '<button type="button" class="dr-ok">OK</button>';
    } else if(kind === 'login'){
      html = '<div class="dr-burst">' + ubIcons.gift + '</div>' +
        '<h2 class="dr-title">Free ' + label + ' every day</h2>' +
        '<p class="dr-sub">Log in with Twitch to claim <b>' + ubFmt(drRule().base) + ' ' + label + '</b> every day' + (drRule().step ? ', plus <b>+' + ubFmt(drRule().step) + '</b> more for every day in a row.' : ' and build your streak.') + '</p>' +
        '<button type="button" class="dr-ok dr-login">' + ubIcons.twitch + 'Log in with Twitch</button>';
    } else {
      html = '<div class="dr-burst is-done">' + ubIcons.gift + '</div>' +
        '<h2 class="dr-title">Something went wrong</h2>' +
        '<p class="dr-sub">We couldn\'t add your ' + label + ' right now. Please try again in a moment.</p>' +
        '<button type="button" class="dr-ok">OK</button>';
    }
    drEl = document.createElement('div');
    drEl.className = 'dr-modal' + (kind === 'won' ? ' is-won' : '');
    drEl.innerHTML = '<div class="dr-card" role="dialog" aria-modal="true" aria-label="Daily reward"><button type="button" class="dr-x" aria-label="Close">&times;</button>' + html + '</div>';
    document.body.appendChild(drEl);
    drEl.addEventListener('click', function(e){ if(e.target === drEl) drClose(); });
    drEl.querySelector('.dr-x').addEventListener('click', drClose);
    var ok = drEl.querySelector('.dr-ok');
    ok.addEventListener('click', kind === 'login' ? function(){ drClose(); ubLogin(); } : drClose);
    document.addEventListener('keydown', drKey);
    if(kind === 'claimed') drTick = setInterval(function(){ var l = drEl && drEl.querySelector('.dr-left'); if(l) l.textContent = drFmtLeft(drLeft()); }, 30000);
    requestAnimationFrame(function(){ if(drEl) drEl.classList.add('is-open'); });
    try{ ok.focus({focusVisible:false}); }catch(e){ ok.focus(); }
  }

  // Other scripts (Games) tell us about logins and new balances.
  window.addEventListener('oscolderst:points', function(e){ if(e.detail && e.detail.balance != null){ ubState.points = e.detail.balance; ubRender(); } });
  window.addEventListener('oscolderst:auth', function(e){ if(e.detail && e.detail.loggedIn){ ubLoadPoints(); drLoad(); } else { ubState.points = null; dr.status = null; ubRender(); } });
  window.addEventListener('storage', function(e){ if(e.key === 'oscolderst_games' || e.key === 'oscolderst_twitch_user'){ ubLoadPoints(); drLoad(); } });
  document.addEventListener('visibilitychange', function(){ if(!document.hidden){ ubLoadPoints(); drLoad(); } });
  ubRender();
  ubLoadPoints();
  drLoad();

  /* ---------- visit statistics: Cloudflare Web Analytics (no cookies, nothing personal) ----------
     Paste the token from Cloudflare → Analytics & Logs → Web Analytics → oscolderst.com. Empty = off. */
  var CF_ANALYTICS_TOKEN = '61996963232e45d2bac8b063fa1ee5d4';
  if(CF_ANALYTICS_TOKEN && location.hostname === 'oscolderst.com'){
    var cf = document.createElement('script');
    cf.defer = true;
    cf.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    cf.setAttribute('data-cf-beacon', JSON.stringify({token:CF_ANALYTICS_TOKEN}));
    document.head.appendChild(cf);
  }

  /* ---------- site settings from the admin panel: theme and announcement banner ----------
     Kept in localStorage so the theme is right straight away; refreshed from the Worker at most once a minute.
     Theme "auto" = Christmas from 1 December to 6 January (visitor's own date). Test with ?theme=xmas / ?theme=normal. */
  var SITE_API = 'https://oscolderst-games.oscolderst.workers.dev/site';
  var site = ubRead('oscolderst_site', true) || {};
  var themeLoaded = false;
  function applyTheme(){
    var mode = site.theme || 'auto', now = new Date(), m = now.getMonth(), d = now.getDate();
    var on = mode === 'xmas' || (mode === 'auto' && (m === 11 || (m === 0 && d <= 6)));
    var force = (location.search.match(/[?&]theme=(xmas|normal)\b/) || [])[1];
    if(force) on = force === 'xmas';
    if(/^\/admin(\/|$)/.test(location.pathname)) on = false;      // no decorations in the admin panel
    if(!on || themeLoaded) return;
    themeLoaded = true;
    var v = '20261211a';
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/assets/xmas.css?v=' + v;
    document.head.appendChild(css);
    var js = document.createElement('script');
    js.src = '/assets/xmas.js?v=' + v;
    document.head.appendChild(js);
  }
  function bannerClosed(id){ try{ return localStorage.getItem('oscolderst_banner_closed') === id; }catch(e){ return false; } }
  function showBanner(){
    var old = document.querySelector('.site-banner'); if(old) old.remove();
    var b = site.banner, main = document.querySelector('main');
    if(!b || !b.text || !main || bannerClosed(b.id)) return;
    var el = document.createElement('div');
    el.className = 'site-banner site-banner--' + (/^(gold|red|purple|green)$/.test(b.style) ? b.style : 'gold');
    el.setAttribute('role', 'status');
    var t = document.createElement('span'); t.className = 'site-banner-txt'; t.textContent = b.text; el.appendChild(t);
    if(b.link && /^(https:\/\/|\/)/.test(b.link)){
      var a = document.createElement('a'); a.className = 'site-banner-link'; a.href = b.link; a.textContent = (b.linkText || 'Open') + ' →';
      if(/^https:/.test(b.link)){ a.target = '_blank'; a.rel = 'noopener'; }
      el.appendChild(a);
    }
    var x = document.createElement('button'); x.type = 'button'; x.className = 'site-banner-x'; x.setAttribute('aria-label', 'Close'); x.innerHTML = '&times;';
    x.addEventListener('click', function(){ try{ localStorage.setItem('oscolderst_banner_closed', b.id); }catch(e){} el.remove(); });
    el.appendChild(x);
    main.insertBefore(el, main.firstChild);
  }
  function loadSite(){
    if(site.at && Date.now() - site.at < 60000) return;
    fetch(SITE_API).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
      if(!d) return;
      site = {theme:d.theme, banner:d.banner, giveaway:d.giveaway, at:Date.now()};
      try{ localStorage.setItem('oscolderst_site', JSON.stringify(site)); }catch(e){}
      window.OSC_SITE = site;
      applyTheme();
      showBanner();
      giveawayTag();
      window.dispatchEvent(new CustomEvent('oscolderst:site', {detail:site}));
    }).catch(function(){});
  }
  // "OPEN" tag next to Giveaways in the menu while a giveaway is running
  function giveawayTag(){
    document.querySelectorAll('.side-nav a[href="/giveaways/"]').forEach(function(a){
      var t = a.querySelector('.nav-gw');
      if(site.giveaway && !t){ t = document.createElement('span'); t.className = 'nav-gw'; t.textContent = 'OPEN'; a.appendChild(t); }
      else if(!site.giveaway && t) t.remove();
    });
  }
  window.OSC_SITE = site.at ? site : null;
  applyTheme();
  showBanner();
  giveawayTag();
  loadSite();
  // giveaway card / page / pop-up (not in the admin panel)
  if(!/^\/admin\//.test(location.pathname) && !window.OSC_GIVEAWAY){
    var gws = document.createElement('script');
    gws.src = '/assets/giveaway.js?v=20261211l';
    document.body.appendChild(gws);
    var rds = document.createElement('script');
    rds.src = '/assets/redeem.js?v=20261213p';
    document.body.appendChild(rds);
    var ofp = document.createElement('script');                // featured offer pop-up
    ofp.src = '/assets/featured-offer.js?v=20261217c';
    document.body.appendChild(ofp);
  }
  // other scripts (giveaway) can start the same Twitch login
  window.OSC_LOGIN = ubLogin;

  /* ---------- LIVE badge: shown in the top bar and next to "Stream" in the menu while the stream is on ---------- */
  var LIVE_API = 'https://oscolderst-games.oscolderst.workers.dev/live';
  function showLive(d){
    var url = 'https://www.twitch.tv/' + ((d && d.channel) || 'oscolderst');
    var on = !!(d && d.live);
    document.querySelectorAll('.live-badge').forEach(function(b){
      b.hidden = !on; b.href = url;
      b.title = on ? ((d.title || 'Live now') + (d.viewers != null ? ' — ' + d.viewers + ' watching' : '')) : '';
    });
    var stream = sidebar.querySelector('.side-nav a[href^="https://www.twitch.tv/"]');
    if(stream){
      var tag = stream.querySelector('.nav-live');
      if(on && !tag){ tag = document.createElement('span'); tag.className = 'nav-live'; tag.textContent = 'LIVE'; stream.insertBefore(tag, stream.querySelector('.ext')); }
      else if(!on && tag) tag.remove();
    }
  }
  function checkLive(){
    if(document.hidden) return;
    fetch(LIVE_API).then(function(r){ return r.ok ? r.json() : null; }).then(showLive).catch(function(){});
  }
  checkLive();
  setInterval(checkLive, 120000);
})();
