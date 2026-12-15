/* Support chat in the bottom-right corner.
 * Visitors log in with Discord and open tickets; each ticket is a private thread in our
 * Discord server and staff reply from Discord. The site has no server, so a small Cloudflare
 * Worker (support-worker/worker.js) checks the login and relays messages.
 * Until CONFIG is filled in, the widget stays hidden (add ?chatdemo=list to preview it). */
(function(){
  var CONFIG = {
    DISCORD_CLIENT_ID: '1580551964385607793',
    API: 'https://oscolderst-support.oscolderst.workers.dev',
    REDIRECT_URI: 'https://oscolderst.com/'
  };
  var STAFF_NAME = 'OSCOLDERST Support';
  var STORE = 'oscolderst_support', SEEN = 'oscolderst_support_seen';
  var POLL_TICKET = 5000, POLL_LIST = 10000, POLL_CLOSED = 60000;
  var TOPICS = ['Bonus code', 'Casino offer', 'Shop / points', 'Giveaway', 'Something else'];

  var demo = /[?&]chatdemo=/.test(location.search);
  if(!demo && (!CONFIG.DISCORD_CLIENT_ID || !CONFIG.API)) return;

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

  var I = {
    chat:'<svg class="sc-ic-chat" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>',
    close:'<svg class="sc-ic-close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    x:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    back:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
    trash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
    plus:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    clip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>',
    send:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>',
    discord:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.6 3a19.7 19.7 0 0 0-4.9 1.4C.6 9 -.3 13.6.2 18.1a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.1 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.9-9.8-3.6-13.7zM8.3 15.4c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm7.4 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z"/></svg>'
  };

  /* ---------- Discord login (implicit grant; the token is only sent to our Worker) ---------- */
  function startLogin(){
    var state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    ss('sc_state', state);
    ss('sc_return', location.pathname + location.search);
    location.href = 'https://discord.com/oauth2/authorize?client_id=' + encodeURIComponent(CONFIG.DISCORD_CLIENT_ID) +
      '&response_type=token&scope=identify&redirect_uri=' + encodeURIComponent(CONFIG.REDIRECT_URI) +
      '&state=' + encodeURIComponent(state);
  }

  function handleCallback(){
    if(location.hash.indexOf('access_token=') === -1 && location.hash.indexOf('error=') === -1) return Promise.resolve();
    var p = new URLSearchParams(location.hash.slice(1));
    var expected = ss('sc_state');
    // Only handle our own Discord login; other logins on the site (e.g. Twitch on the Shop) use the hash too.
    if(!expected || p.get('state') !== expected) return Promise.resolve();
    var back = ss('sc_return') || '/';
    ss('sc_state', null); ss('sc_return', null);
    history.replaceState(null, '', location.pathname + location.search);
    if(!p.get('access_token')){ ss('sc_autoopen', '1'); ss('sc_loginerr', '1'); return Promise.resolve(); }
    return api('POST', '/session', {access_token:p.get('access_token')}).then(function(r){
      ls(STORE, {session:r.session, user:r.user});
      ss('sc_autoopen', '1');
      if(back !== location.pathname + location.search){ location.replace(back); return new Promise(function(){}); }
    }).catch(function(){ ss('sc_autoopen', '1'); ss('sc_loginerr', '1'); });
  }

  function api(method, path, body){
    var auth = ls(STORE);
    var isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    var headers = isForm ? {} : {'Content-Type':'application/json'};
    if(auth && auth.session) headers.Authorization = 'Bearer ' + auth.session;
    return fetch(CONFIG.API + path, {method:method, headers:headers, body:body ? (isForm ? body : JSON.stringify(body)) : undefined})
      .then(function(r){
        if(r.status === 401 && path !== '/session'){ ls(STORE, null); view = 'list'; render(); throw new Error('auth'); }
        return r.json().catch(function(){ return {}; }).then(function(d){
          if(!r.ok){ var e = new Error(d.error || ('http ' + r.status)); e.code = d.error; throw e; }
          return d;
        });
      });
  }

  /* ---------- demo backend (preview only, nothing leaves the browser) ---------- */
  if(demo){
    var mode = (location.search.match(/chatdemo=([a-z]+)/) || [])[1];
    var now = Date.now(), D = 864e5, nid = 1000;
    var demoTickets = mode === 'empty' || mode === 'out' ? [] : [
      {id:'t1', title:'Bonus code', status:'open', created:now - 40*60000, msgs:[
        {id:'1', author:'me', text:'Hi! I used the PUBS code but the free spins didn\'t show up.', ts:now - 40*60000},
        {id:'2', author:'staff', name:'oscolderst', text:'Hey! Free spins are credited after the first deposit is confirmed. **How long ago did you deposit?** You can see the rules [here](/reviews/pubs/) or on the [PUBS website](https://example.com/terms).', ts:now - 30*60000}]},
      {id:'t2', title:'Shop / points', status:'closed', created:now - 13*D, msgs:[
        {id:'3', author:'me', text:'My points are not showing in the Shop.', ts:now - 13*D},
        {id:'4', author:'staff', name:'oscolderst', text:'Fixed, try again now!', ts:now - 13*D + 3600000}]},
      {id:'t3', title:'Giveaway', status:'closed', created:now - 17*D, msgs:[
        {id:'5', author:'me', text:'I won the giveaway, how do I get my prize?', ts:now - 17*D},
        {id:'6', author:'staff', name:'oscolderst', text:'Congrats! It was sent to your account 🎉', ts:now - 17*D + 7200000}]}
    ];
    var summary = function(t){
      var last = t.msgs[t.msgs.length - 1], staff = t.msgs.filter(function(m){ return m.author === 'staff'; }).pop();
      return {id:t.id, title:t.title, status:t.status, created:t.created, updated:last.ts, lastStaffId:staff ? staff.id : null,
        preview:t.status === 'closed' ? 'This ticket has been resolved and closed.' : (last.author === 'me' ? 'You: ' : '') + (last.text || '\ud83d\udcce Image')};
    };
    var find = function(id){ return demoTickets.filter(function(t){ return t.id === id; })[0]; };
    ls(STORE, mode === 'out' ? null : {session:'demo', user:{name:'player123', avatar:'/assets/img/favicon-64.png'}});
    if(mode !== 'out') ls(SEEN, {t2:'4', t3:'6'});
    api = function(method, path, body){
      if(typeof FormData !== 'undefined' && body instanceof FormData){
        var f = body.get('file');
        body = {text:body.get('text') || '', topic:body.get('topic'), files:f && f.size ? [{url:URL.createObjectURL(f), name:f.name, image:true}] : []};
      }
      return new Promise(function(res, rej){
        setTimeout(function(){
          var parts = path.split('/').filter(Boolean);
          if(path === '/tickets' && method === 'GET') return res({tickets:demoTickets.map(summary).sort(function(a, b){ return (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1) || b.updated - a.updated; })});
          if(path === '/tickets' && method === 'POST'){
            var t = {id:'t' + (nid++), title:body.topic, status:'open', created:Date.now(), msgs:[{id:String(nid++), author:'me', text:body.text, files:body.files, ts:Date.now()}]};
            demoTickets.unshift(t);
            setTimeout(function(){ t.msgs.push({id:String(nid++), author:'staff', name:'oscolderst', text:'Thanks! (demo reply) A team member will answer here soon.', ts:Date.now()}); }, 2500);
            return res({ticket:summary(t)});
          }
          var t2 = find(parts[1]);
          if(!t2) return rej(new Error('not_found'));
          if(method === 'GET') return res({ticket:{id:t2.id, title:t2.title, status:t2.status, created:t2.created}, messages:t2.msgs.slice()});
          if(method === 'POST'){ var m = {id:String(nid++), author:'me', text:body.text, files:body.files, ts:Date.now()}; t2.msgs.push(m); return res({message:m}); }
          if(method === 'DELETE'){ demoTickets.splice(demoTickets.indexOf(t2), 1); return res({ok:true}); }
        }, 200);
      });
    };
    startLogin = function(){ ls(STORE, {session:'demo', user:{name:'player123', avatar:'/assets/img/favicon-64.png'}}); render(); schedule(0); };
  }

  /* ---------- UI shell ---------- */
  var root = document.createElement('div');
  root.className = 'sc-root';
  root.innerHTML =
    '<div class="sc-panel" id="sc-panel" role="dialog" aria-label="Support" hidden>' +
      '<div class="sc-head">' +
        '<div class="sc-head-logo"><img src="/assets/img/favicon-64.png" alt=""></div>' +
        '<div class="sc-head-txt"><p class="sc-title">Support</p><p class="sc-sub">We usually reply within a few hours</p></div>' +
        '<button class="sc-icon-btn sc-x" type="button" aria-label="Close">' + I.x + '</button>' +
      '</div>' +
      '<div class="sc-content"></div>' +
    '</div>' +
    '<button class="sc-launcher" type="button" aria-controls="sc-panel" aria-expanded="false" aria-label="Open support">' +
      I.chat + I.close + '<span class="sc-dot" hidden></span>' +
    '</button>';
  document.body.appendChild(root);

  var panel = root.querySelector('.sc-panel');
  var content = root.querySelector('.sc-content');
  var launcher = root.querySelector('.sc-launcher');
  var dot = root.querySelector('.sc-dot');

  var view = 'list';            // 'list' | 'new' | 'ticket'
  var tickets = null;           // list from the API (null = not loaded yet)
  var current = null;           // {id, title, status}
  var messages = [];
  var pollTimer = null, sending = false, newTopic = null;
  /* Shop tickets: the viewer's StreamElements redemptions (read through the games Worker with their Twitch login),
     so the redemption number is added to the ticket automatically. */
  var SHOP_TOPIC = 'Shop / points', GAMES_API = 'https://oscolderst-games.oscolderst.workers.dev', PREFILL = 'oscolderst_ticket_prefill';
  var newRedemption = null, redemptions = null, redemptionsBusy = false, redemptionChosen = false;
  function twitchSession(){ var a = ls('oscolderst_games'); return a && a.session; }
  function pointsName(){ return window.OSC_POINTS_NAME || 'points'; }
  function redemptionLine(r){
    var d = r.ts ? new Date(r.ts) : null;
    return '🛒 Redemption #' + r.ref + ' — ' + r.item + (r.cost ? ' (' + Number(r.cost).toLocaleString('en-US') + ' ' + pointsName() + ')' : '') +
      (d ? ' · ' + d.getDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()] + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) : '');
  }
  var redemptionWaiters = [];
  function loadRedemptions(done){
    if(redemptions || !twitchSession()){ done(); return; }
    redemptionWaiters = [done];                    // only the latest form needs the answer
    if(redemptionsBusy) return;
    var finish = function(list){ redemptionsBusy = false; redemptions = list.filter(function(r){ return r.status !== 'done'; }); /* delivered ones need no ticket */ var w = redemptionWaiters; redemptionWaiters = []; w.forEach(function(f){ f(); }); };
    if(demo){ finish([{id:'d1', ref:'R-7F3A2C', item:'VIP 1 week', cost:5000, ts:Date.now() - 5 * 60000}, {id:'d2', ref:'R-1B9E40', item:'Song request', cost:300, ts:Date.now() - 6 * 864e5}]); return; }
    redemptionsBusy = true;
    fetch(GAMES_API + '/shop/redemptions', {headers:{Authorization:'Bearer ' + twitchSession()}}).then(function(r){ return r.ok ? r.json() : null; })
      .then(function(d){ finish(d && d.redemptions ? d.redemptions : []); })
      .catch(function(){ finish([]); });
  }
  // Opened from the "you redeemed…" pop-up: start a Shop ticket with that redemption already picked.
  window.OSC_SUPPORT = {
    newTicket: function(topic, redemption){
      if(redemption){ redemptions = null; }
      if(!ls(STORE)){ ss(PREFILL, JSON.stringify({topic:topic, redemption:redemption || null})); setOpen(true); return; }
      view = 'new'; newTopic = topic || null; newRedemption = redemption || null; redemptionChosen = !!redemption;
      if(isOpen()) render(); else setOpen(true);
    }
  };
  function applyPrefill(){
    var p = null; try{ p = JSON.parse(ss(PREFILL) || 'null'); }catch(e){}
    if(!p || !ls(STORE)) return;
    ss(PREFILL, null);
    view = 'new'; newTopic = p.topic || null; newRedemption = p.redemption || null; redemptionChosen = !!p.redemption;
  }

  function isOpen(){ return !panel.hidden; }
  function setOpen(open){
    panel.hidden = !open;
    root.classList.toggle('sc-open', open);
    document.documentElement.classList.toggle('sc-lock', open && window.innerWidth <= 560);
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Close support' : 'Open support');
    if(open) render();
    schedule(0);
  }
  launcher.addEventListener('click', function(){ setOpen(!isOpen()); });
  root.querySelector('.sc-x').addEventListener('click', function(){ setOpen(false); launcher.focus(); });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && isOpen()) setOpen(false); });

  function el(tag, cls, text){ var n = document.createElement(tag); if(cls) n.className = cls; if(text != null) n.textContent = text; return n; }

  /* Message text with links, written the Discord way: [word](https://link) makes "word" a link,
     a plain https://… link is clickable too, **bold** and *italic* work. Built as DOM nodes, never as HTML. */
  var RICH = /\[([^\]\n]{1,200})\]\(<?((?:https?:\/\/|\/(?!\/))[^\s<>()]+)>?\)|<(https?:\/\/[^\s<>]+)>|(https?:\/\/[^\s<>]+)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|(?:^|(?<=\s))_([^_\n]+)_(?=\s|$|[.,!?])/g;
  function linkNode(href, label){
    var a = el('a', 'sc-link', label);
    a.href = href;
    var own = /^\/(?!\/)/.test(href) || /^https:\/\/(www\.)?oscolderst\.com(\/|$)/i.test(href);
    if(!own){ a.target = '_blank'; a.rel = 'noopener nofollow'; }
    return a;
  }
  function richText(text){
    var frag = document.createDocumentFragment(), last = 0, m;
    RICH.lastIndex = 0;
    while((m = RICH.exec(text))){
      var raw = m[0], start = m.index, tail = '';
      if(m[4]){                                   // bare link: leave trailing punctuation outside it
        var t = /[.,!?;:'"]+$/.exec(raw); if(t){ tail = t[0]; raw = raw.slice(0, -tail.length); }
      }
      if(start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
      if(m[1]) frag.appendChild(linkNode(m[2], m[1]));
      else if(m[3]) frag.appendChild(linkNode(m[3], m[3]));
      else if(m[4]) frag.appendChild(linkNode(raw, raw));
      else if(m[5]) frag.appendChild(el('b', null, m[5]));
      else if(m[6]) frag.appendChild(el('i', null, m[6]));
      else if(m[7]) frag.appendChild(el('i', null, m[7]));
      if(tail) frag.appendChild(document.createTextNode(tail));
      last = start + m[0].length;
    }
    if(last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }
  function plainText(text){            // for the one-line preview in the ticket list
    return String(text || '').replace(/\[([^\]\n]+)\]\(<?[^)\s]+>?\)/g, '$1').replace(/<(https?:\/\/[^\s>]+)>/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1');
  }
  function btn(cls, html, label){ var b = el('button', cls); b.type = 'button'; b.innerHTML = html; if(label) b.setAttribute('aria-label', label); return b; }
  function time(ts){ return new Date(ts).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}); }
  function ago(ts){
    var s = (Date.now() - ts) / 1000;
    if(s < 60) return 'now';
    if(s < 3600) return Math.floor(s / 60) + 'm';
    if(s < 86400) return Math.floor(s / 3600) + 'h';
    return Math.floor(s / 86400) + 'd';
  }
  function seenMap(){ var m = ls(SEEN); return m && typeof m === 'object' ? m : {}; }
  function isUnread(t){ return t.lastStaffId && seenMap()[t.id] !== t.lastStaffId; }
  function markSeen(id, staffId){ if(!staffId) return; var m = seenMap(); m[id] = staffId; ls(SEEN, m); }
  function lastStaffId(){ for(var i = messages.length - 1; i >= 0; i--) if(messages[i].author === 'staff') return messages[i].id; return null; }
  function updateDot(){
    var n = (tickets || []).filter(function(t){ return isUnread(t) && !(isOpen() && view === 'ticket' && current && current.id === t.id); }).length;
    dot.textContent = n > 9 ? '9+' : String(n);
    dot.hidden = !n;
  }

  /* ---------- image attachments ---------- */
  var IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], MAX_FILE = 8 * 1024 * 1024;
  // Big photos/screenshots are scaled down to keep uploads small (GIFs are sent as they are).
  function prepareImage(file){
    return new Promise(function(res, rej){
      if(IMG_TYPES.indexOf(file.type) === -1) return rej(new Error('type'));
      if(file.type === 'image/gif' || file.size <= 2.5 * 1024 * 1024) return file.size <= MAX_FILE ? res(file) : rej(new Error('size'));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function(){
        var k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function(b){
          if(!b || b.size > MAX_FILE) return rej(new Error('size'));
          res(new File([b], (file.name || 'screenshot').replace(/\.[a-z0-9]+$/i, '') + '.jpg', {type:'image/jpeg'}));
        }, 'image/jpeg', 0.85);
      };
      img.onerror = function(){ URL.revokeObjectURL(url); rej(new Error('type')); };
      img.src = url;
    });
  }

  function attachPicker(onChange, onError){
    var file = null, url = null;
    var input = el('input'); input.type = 'file'; input.accept = IMG_TYPES.join(','); input.hidden = true;
    var prev = el('div', 'sc-attach-prev'); prev.hidden = true;
    function set(f){
      file = f; url = f ? URL.createObjectURL(f) : null;
      prev.innerHTML = ''; prev.hidden = !f;
      if(f){
        var im = document.createElement('img'); im.src = url; im.alt = '';
        prev.appendChild(im);
        prev.appendChild(el('span', 'sc-attach-name', f.name || 'Screenshot'));
        prev.appendChild(el('span', 'sc-attach-size', Math.max(1, Math.round(f.size / 1024)) + ' KB'));
        var rm = btn('sc-attach-rm', I.x, 'Remove attachment');
        rm.addEventListener('click', function(){ if(url) URL.revokeObjectURL(url); set(null); });
        prev.appendChild(rm);
      }
      onChange();
    }
    function take(f){ onError(''); prepareImage(f).then(set).catch(function(e){ onError(e.message === 'size' ? 'That image is too big (max 8 MB).' : 'Only PNG, JPG, WEBP or GIF images can be attached.'); }); }
    input.addEventListener('change', function(){ if(input.files && input.files[0]) take(input.files[0]); input.value = ''; });
    return {
      input:input, prev:prev, take:take,
      open:function(){ input.click(); },
      file:function(){ return file; },
      url:function(){ return url; },
      clear:function(){ file = null; url = null; prev.innerHTML = ''; prev.hidden = true; onChange(); } // url kept alive for the pending bubble
    };
  }
  // Paste a screenshot straight into a text box (Ctrl+V / Cmd+V).
  function onPasteImage(ta, picker){
    ta.addEventListener('paste', function(e){
      var items = (e.clipboardData && e.clipboardData.items) || [];
      for(var i = 0; i < items.length; i++){
        if(items[i].kind === 'file' && /^image\//.test(items[i].type)){ var f = items[i].getAsFile(); if(f){ e.preventDefault(); picker.take(f); return; } }
      }
    });
  }

  /* ---------- views ---------- */
  function render(){
    var auth = ls(STORE);
    content.innerHTML = '';
    if(!auth){ renderLogin(); updateDot(); return; }
    applyPrefill();
    if(view === 'new') renderNew();
    else if(view === 'ticket' && current) renderTicket();
    else { view = 'list'; renderList(); }
    updateDot();
  }

  function userStrip(){
    var auth = ls(STORE);
    var u = el('div', 'sc-user');
    var av = document.createElement('img'); av.alt = ''; av.src = auth.user.avatar || '/assets/img/favicon-64.png';
    u.appendChild(av);
    var who = el('span'); who.appendChild(document.createTextNode('Logged in as ')); who.appendChild(el('b', null, auth.user.name)); u.appendChild(who);
    var out = el('button', 'sc-logout', 'Log out'); out.type = 'button';
    out.addEventListener('click', function(){ ls(STORE, null); tickets = null; current = null; view = 'list'; render(); });
    u.appendChild(out);
    return u;
  }

  function bar(title, status){
    var b = el('div', 'sc-bar');
    var back = btn('sc-icon-btn sc-back', I.back, 'Back to tickets');
    back.addEventListener('click', function(){ view = 'list'; current = null; messages = []; render(); schedule(0); });
    b.appendChild(back);
    b.appendChild(el('span', 'sc-bar-title', title));
    if(status) b.appendChild(el('span', 'sc-pill sc-pill--' + status, status === 'open' ? 'Open' : 'Closed'));
    return b;
  }

  function renderLogin(){
    var body = el('div', 'sc-body');
    var w = el('div', 'sc-welcome');
    w.innerHTML =
      '<div class="sc-hello"><h3>Need help? 👋</h3><p>Questions about a bonus code, a casino offer, the Shop, points or a giveaway? Open a ticket and the team replies right here.</p></div>' +
      '<ol class="sc-steps">' +
        '<li><span>1</span>Log in with your Discord account</li>' +
        '<li><span>2</span>Open a ticket — only you and the team can see it</li>' +
        '<li><span>3</span>Come back anytime, your tickets are saved</li>' +
      '</ol>';
    var b = btn('sc-discord', I.discord + '<span>Log in with Discord</span>');
    b.addEventListener('click', startLogin);
    w.appendChild(b);
    var note = el('p', 'sc-note');
    note.innerHTML = 'We only see your Discord username and avatar. <a href="/privacy/">Privacy</a>';
    w.appendChild(note);
    if(ss('sc_loginerr')){ ss('sc_loginerr', null); var e = el('p', 'sc-note sc-note--err', 'Login failed, please try again.'); w.insertBefore(e, b); }
    body.appendChild(w);
    content.appendChild(body);
  }

  function renderList(){
    content.appendChild(userStrip());
    var body = el('div', 'sc-body sc-body--list');
    content.appendChild(body);
    fillList(body);
    var foot = el('div', 'sc-foot');
    var open = btn('sc-open-btn', I.plus + '<span>Open ticket</span>');
    open.addEventListener('click', function(){ view = 'new'; newTopic = null; newRedemption = null; redemptionChosen = false; render(); });
    foot.appendChild(open);
    content.appendChild(foot);
  }

  function fillList(body){
    body.innerHTML = '';
    if(tickets === null){ body.appendChild(el('div', 'sc-loading', 'Loading your tickets…')); return; }
    if(!tickets.length){
      var e = el('div', 'sc-empty');
      e.innerHTML = '<div class="sc-empty-ic">' + I.chat.replace('sc-ic-chat', '') + '</div><h3>No tickets yet</h3>Open a ticket and the team will reply here. You can follow all your tickets in this window.';
      body.appendChild(e);
      body.appendChild(casinoTip());
      return;
    }
    var list = el('div', 'sc-tickets');
    tickets.forEach(function(t){
      var row = el('div', 'sc-ticket' + (t.status === 'closed' ? ' is-closed' : '') + (isUnread(t) ? ' is-unread' : ''));
      var main = el('button', 'sc-ticket-main'); main.type = 'button';
      var top = el('span', 'sc-ticket-top');
      top.appendChild(el('span', 'sc-pill sc-pill--' + t.status, t.status === 'open' ? 'Open' : 'Closed'));
      top.appendChild(el('span', 'sc-ticket-title', t.title));
      top.appendChild(el('span', 'sc-ticket-ago', ago(t.updated || t.created)));
      main.appendChild(top);
      main.appendChild(el('span', 'sc-ticket-prev', plainText(t.preview)));
      main.addEventListener('click', function(){ openTicket(t); });
      row.appendChild(main);
      if(t.status === 'closed'){
        var del = btn('sc-trash', I.trash, 'Remove ticket ' + t.title);
        del.addEventListener('click', function(){
          if(!row.classList.contains('is-confirm')){ row.classList.add('is-confirm'); del.setAttribute('aria-label', 'Click again to remove'); setTimeout(function(){ row.classList.remove('is-confirm'); }, 3000); return; }
          row.style.opacity = '.4';
          api('DELETE', '/tickets/' + t.id).then(function(){
            tickets = tickets.filter(function(x){ return x.id !== t.id; }); fillList(body);
          }).catch(function(){ row.style.opacity = ''; });
        });
        row.appendChild(del);
      }
      list.appendChild(row);
    });
    body.appendChild(list);
  }

  function casinoTip(){
    return el('div', 'sc-tip', 'Deposit, withdrawal or casino account problems? Those are handled by each casino’s own live support — we can’t access casino accounts.');
  }

  function renderNew(){
    content.appendChild(bar('New ticket'));
    var body = el('div', 'sc-body');
    var f = el('form', 'sc-new');
    f.appendChild(el('p', 'sc-label', 'What is it about?'));
    var chips = el('div', 'sc-chips sc-chips--left');
    TOPICS.forEach(function(t){
      var c = el('button', 'sc-chip' + (newTopic === t ? ' is-on' : ''), t); c.type = 'button';
      c.setAttribute('aria-pressed', String(newTopic === t));
      c.addEventListener('click', function(){
        newTopic = t;
        chips.querySelectorAll('.sc-chip').forEach(function(x){ x.classList.toggle('is-on', x === c); x.setAttribute('aria-pressed', String(x === c)); });
        paintRedeem();
        check();
      });
      chips.appendChild(c);
    });
    f.appendChild(chips);
    // Shop tickets: pick the redemption, its number goes into the ticket
    var redeemBox = el('div', 'sc-redeem');
    f.appendChild(redeemBox);
    function paintRedeem(){
      redeemBox.innerHTML = '';
      redeemBox.hidden = newTopic !== SHOP_TOPIC;
      if(redeemBox.hidden) return;
      redeemBox.appendChild(el('p', 'sc-label', 'Which redemption is it about?'));
      if(!twitchSession()){ redeemBox.appendChild(el('p', 'sc-redeem-hint', 'Log in with Twitch on the site (top right) and your redemption number is added here automatically.')); return; }
      if(!redemptions){ redeemBox.appendChild(el('p', 'sc-redeem-hint', 'Loading your redemptions…')); loadRedemptions(function(){ paintRedeem(); check(); }); return; }
      if(!redemptionChosen && !newRedemption && redemptions[0] && Date.now() - redemptions[0].ts < 2 * 864e5) newRedemption = redemptions[0];
      var list = redemptions.slice(0, 6);
      if(newRedemption && !list.some(function(r){ return r.ref === newRedemption.ref; })) list.unshift(newRedemption);
      if(!list.length){ redeemBox.appendChild(el('p', 'sc-redeem-hint', 'No redemptions waiting to be delivered.')); return; }
      list.concat([null]).forEach(function(r){
        var on = r ? !!(newRedemption && newRedemption.ref === r.ref) : !newRedemption;
        var opt = el('button', 'sc-redeem-opt' + (on ? ' is-on' : '')); opt.type = 'button';
        opt.innerHTML = r ? '<b></b><span></span>' : '<span></span>';
        if(r){ opt.querySelector('b').textContent = '#' + r.ref; opt.querySelector('span').textContent = r.item + (r.cost ? ' · ' + Number(r.cost).toLocaleString('en-US') + ' ' + pointsName() : ''); }
        else opt.querySelector('span').textContent = 'Not about a redemption';
        opt.addEventListener('click', function(){ newRedemption = r; redemptionChosen = true; paintRedeem(); check(); });
        redeemBox.appendChild(opt);
      });
    }
    f.appendChild(el('p', 'sc-label', 'Your message'));
    var ta = el('textarea', 'sc-textarea'); ta.rows = 5; ta.maxLength = 1400; ta.placeholder = 'Tell us what happened…';
    f.appendChild(ta);
    var err = el('p', 'sc-err'); err.hidden = true;
    var pick = attachPicker(function(){ check(); }, function(msg){ err.textContent = msg; err.hidden = !msg; });
    var add = btn('sc-attach-add', I.clip + '<span>Add an attachment</span><small>PNG, JPG or GIF · max 8 MB</small>');
    add.addEventListener('click', pick.open);
    onPasteImage(ta, pick);
    f.appendChild(pick.input); f.appendChild(pick.prev); f.appendChild(add);
    f.appendChild(err);
    var submit = el('button', 'sc-open-btn', 'Send ticket'); submit.type = 'submit'; submit.disabled = true;
    f.appendChild(submit);
    f.appendChild(casinoTip());
    function shopPick(){ return newTopic === SHOP_TOPIC && newRedemption; }
    function check(){
      submit.disabled = !newTopic || (!ta.value.trim() && !shopPick()) || sending; add.hidden = !!pick.file();
      ta.placeholder = shopPick() ? 'Anything to add? (optional)' : 'Tell us what happened…';
    }
    paintRedeem();
    ta.addEventListener('input', check);
    f.addEventListener('submit', function(e){
      e.preventDefault();
      if(submit.disabled) return;
      sending = true; check(); err.hidden = true; submit.textContent = 'Sending…';
      var fd = new FormData();
      var text = ta.value.trim();
      if(shopPick()) text = redemptionLine(newRedemption) + (text ? '\n\n' + text : '');
      fd.append('topic', newTopic); fd.append('text', text);
      if(pick.file()) fd.append('file', pick.file());
      api('POST', '/tickets', fd).then(function(r){
        sending = false; newRedemption = null; redemptionChosen = false;
        tickets = [r.ticket].concat(tickets || []);
        openTicket(r.ticket);
      }).catch(function(x){
        sending = false; submit.textContent = 'Send ticket'; check();
        err.textContent = x.code === 'too_many_open' ? 'You already have 3 open tickets. Please wait for the team to reply to those first.' :
          x.code === 'file_too_big' ? 'That image is too big (max 8 MB).' : x.code === 'bad_file_type' ? 'Only PNG, JPG, WEBP or GIF images can be attached.' : 'Ticket not sent. Please try again.';
        err.hidden = false;
      });
    });
    body.appendChild(f);
    content.appendChild(body);
  }

  function openTicket(t){
    current = {id:t.id, title:t.title, status:t.status};
    messages = [];
    view = 'ticket';
    render();
    loadTicket(true);
  }

  function renderTicket(){
    content.appendChild(bar(current.title, current.status));
    var body = el('div', 'sc-body');
    content.appendChild(body);
    fillMessages(body);
    if(current.status === 'open') content.appendChild(composer(body));
  }

  function fillMessages(body){
    var atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
    body.innerHTML = '';
    if(!messages.length){ body.appendChild(el('div', 'sc-loading', 'Loading…')); return; }
    var stick = atBottom || messages[messages.length - 1].author === 'me' || current.status === 'closed';
    var list = el('div', 'sc-msgs');
    list.appendChild(el('div', 'sc-day', new Date(messages[0].ts).toLocaleDateString([], {day:'numeric', month:'short'})));
    messages.forEach(function(m){
      var row = el('div', 'sc-msg sc-msg--' + (m.author === 'me' ? 'me' : 'staff') + (m.pending ? ' sc-msg--pending' : ''));
      // Staff replies always show as the team, never as the person answering.
      if(m.author !== 'me'){ var a = document.createElement('img'); a.alt = ''; a.src = '/assets/img/favicon-64.png'; row.appendChild(a); }
      var bub = el('div', 'sc-bubble');
      if(m.author !== 'me') bub.appendChild(el('span', 'sc-name', STAFF_NAME));
      (m.files || []).forEach(function(f){
        var a = el('a', f.image ? 'sc-img' : 'sc-file'); a.href = f.url; a.target = '_blank'; a.rel = 'noopener';
        if(f.image){
          var im = document.createElement('img'); im.src = f.url; im.alt = f.name || 'Image';
          im.addEventListener('load', function(){ if(stick) body.scrollTop = body.scrollHeight; });
          a.appendChild(im);
        } else a.textContent = '\ud83d\udcce ' + (f.name || 'File');
        bub.appendChild(a);
      });
      if(m.text) bub.appendChild(richText(m.text));
      bub.appendChild(el('span', 'sc-meta', m.pending ? 'Sending…' : time(m.ts)));
      row.appendChild(bub);
      list.appendChild(row);
    });
    if(current.status === 'closed'){
      var c = el('div', 'sc-closed');
      c.appendChild(el('span', 'sc-pill sc-pill--closed', 'Closed'));
      c.appendChild(el('p', null, 'This ticket has been resolved and closed.'));
      var again = btn('sc-link-btn', 'Need more help? Open a new ticket');
      again.addEventListener('click', function(){ view = 'new'; newTopic = current.title !== 'Support' ? current.title : null; current = null; render(); });
      c.appendChild(again);
      list.appendChild(c);
    }
    body.appendChild(list);
    if(stick) body.scrollTop = body.scrollHeight;
  }

  function composer(body){
    var wrap = el('div', 'sc-compose-wrap');
    var err = el('div', 'sc-err'); err.hidden = true; wrap.appendChild(err);
    var form = el('form', 'sc-compose');
    form.innerHTML = '<button class="sc-clip" type="button" aria-label="Add an attachment" title="Add an attachment">' + I.clip + '</button>' +
      '<textarea rows="1" maxlength="1500" placeholder="Write a message…" aria-label="Message"></textarea>' +
      '<button class="sc-send" type="submit" aria-label="Send" disabled>' + I.send + '</button>';
    var ta = form.querySelector('textarea'), b = form.querySelector('.sc-send');
    var pick = attachPicker(function(){ b.disabled = (!ta.value.trim() && !pick.file()) || sending; }, function(msg){ err.textContent = msg; err.hidden = !msg; });
    form.querySelector('.sc-clip').addEventListener('click', pick.open);
    onPasteImage(ta, pick);
    wrap.appendChild(pick.prev); wrap.appendChild(pick.input);
    ta.addEventListener('input', function(){
      b.disabled = !ta.value.trim() && !pick.file();
      ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    });
    ta.addEventListener('keydown', function(e){ if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', function(e){
      e.preventDefault();
      var text = ta.value.trim(), file = pick.file();
      if((!text && !file) || sending) return;
      sending = true; b.disabled = true; err.hidden = true;
      var tmp = {id:'tmp' + Date.now(), author:'me', text:text, ts:Date.now(), pending:true, files:file ? [{url:pick.url(), name:file.name, image:true}] : []};
      var id = current.id;
      messages.push(tmp); fillMessages(body);
      ta.value = ''; ta.style.height = ''; pick.clear();
      var fd = new FormData(); fd.append('text', text); if(file) fd.append('file', file);
      api('POST', '/tickets/' + id + '/messages', fd).then(function(r){
        var i = messages.indexOf(tmp); if(i > -1) messages[i] = r.message;
        if(current && current.id === id) fillMessages(body);
        schedule(1500);
      }).catch(function(x){
        var i = messages.indexOf(tmp); if(i > -1) messages.splice(i, 1);
        if(current && current.id === id){
          if(x.code === 'closed'){ loadTicket(true); return; }
          fillMessages(body); ta.value = text; b.disabled = false;
          if(file) pick.take(file);
          err.textContent = x.code === 'file_too_big' ? 'That image is too big (max 8 MB).' : x.code === 'bad_file_type' ? 'Only PNG, JPG, WEBP or GIF images can be attached.' : 'Message not sent. Please try again.';
          err.hidden = false;
        }
      }).then(function(){ sending = false; });
    });
    wrap.appendChild(form);
    return wrap;
  }

  /* ---------- data ---------- */
  function loadList(){
    return api('GET', '/tickets').then(function(r){
      tickets = r.tickets || [];
      if(isOpen() && view === 'list'){ var body = content.querySelector('.sc-body--list'); if(body) fillList(body); }
      updateDot();
    });
  }
  function loadTicket(force){
    if(!current) return Promise.resolve();
    var id = current.id;
    return api('GET', '/tickets/' + id).then(function(r){
      if(!current || current.id !== id || sending) return;
      var fresh = r.messages || [];
      var changed = force || r.ticket.status !== current.status || JSON.stringify(fresh) !== JSON.stringify(messages);
      var statusChanged = r.ticket.status !== current.status;
      current.status = r.ticket.status; messages = fresh;
      markSeen(id, lastStaffId());
      (tickets || []).forEach(function(t){ if(t.id === id){ t.status = current.status; t.lastStaffId = lastStaffId(); } });
      if(changed && isOpen() && view === 'ticket'){
        if(statusChanged || force) render();
        else { var body = content.querySelector('.sc-body'); if(body) fillMessages(body); }
      }
      updateDot();
    }).catch(function(x){
      if(x.code === 'not_found' && current && current.id === id){ view = 'list'; current = null; render(); }
    });
  }

  function poll(){
    if(!ls(STORE) || document.hidden){ schedule(); return; }
    var job = isOpen() && view === 'ticket' ? loadTicket() : (isOpen() && view === 'new' ? Promise.resolve() : loadList());
    job.catch(function(){}).then(function(){ schedule(); });
  }
  function schedule(delay){
    clearTimeout(pollTimer);
    var d = delay != null ? delay : !isOpen() ? POLL_CLOSED : view === 'ticket' ? POLL_TICKET : POLL_LIST;
    pollTimer = setTimeout(poll, d);
  }
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) schedule(0); });

  handleCallback().then(function(){
    render();
    if(ss('sc_autoopen') || /chatopen/.test(location.search)){ ss('sc_autoopen', null); setOpen(true); }
    else schedule(0);
  });
})();
