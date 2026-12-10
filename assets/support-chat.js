/* Support chat in the bottom-right corner.
 * Visitors log in with Discord; each person gets a private ticket thread in our Discord
 * server and staff reply from Discord. The site has no server, so a small Cloudflare
 * Worker (API below) checks the Discord login and relays messages to/from the thread.
 * Until CONFIG is filled in, the widget stays hidden (add ?chatdemo=1 to preview it). */
(function(){
  var CONFIG = {
    DISCORD_CLIENT_ID: '1580551964385607793',          // Discord application Client ID
    API: 'https://oscolderst-support.oscolderst.workers.dev',                        // Cloudflare Worker URL, e.g. https://support.example.workers.dev
    REDIRECT_URI: 'https://oscolderst.com/'
  };
  var STORE = 'oscolderst_support';
  var POLL_OPEN = 5000, POLL_CLOSED = 45000;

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
    var headers = {'Content-Type':'application/json'};
    if(auth && auth.session) headers.Authorization = 'Bearer ' + auth.session;
    return fetch(CONFIG.API + path, {method:method, headers:headers, body:body ? JSON.stringify(body) : undefined})
      .then(function(r){
        if(r.status === 401){ ls(STORE, null); render(); throw new Error('auth'); }
        if(!r.ok) throw new Error('http ' + r.status);
        return r.json();
      });
  }

  /* ---------- demo backend (preview only, nothing leaves the browser) ---------- */
  if(demo){
    var mode = (location.search.match(/chatdemo=([a-z]+)/) || [])[1];
    var demoMsgs = [];
    if(mode === 'chat'){
      var t = Date.now() - 6*60000;
      demoMsgs = [
        {id:'1', author:'me', text:'Hi! I used the PUBS code but the free spins didn\'t show up.', ts:t},
        {id:'2', author:'staff', name:'oscolderst', text:'Hey! Free spins are credited after the first deposit is confirmed. Can you tell me how long ago you deposited?', ts:t+2*60000},
        {id:'3', author:'me', text:'About 20 minutes ago', ts:t+3*60000},
        {id:'4', author:'staff', name:'oscolderst', text:'Thanks! Sometimes it takes up to 1 hour. If they\'re still missing after that, contact PUBS live support and mention the code — they can add them manually.', ts:t+5*60000}
      ];
    }
    ls(STORE, mode === 'out' ? null : {session:'demo', user:{name:'player123', avatar:'/assets/img/favicon-64.png'}});
    api = function(method, path, body){
      return new Promise(function(res){
        setTimeout(function(){
          if(path === '/messages' && method === 'GET') return res({status:'open', messages:demoMsgs.slice()});
          if(path === '/messages' && method === 'POST'){
            var m = {id:String(Date.now()), author:'me', text:body.text, ts:Date.now()};
            demoMsgs.push(m);
            setTimeout(function(){ demoMsgs.push({id:String(Date.now()+1), author:'staff', name:'oscolderst', text:'Thanks for your message! (demo reply) A team member will answer here soon.', ts:Date.now()}); }, 2500);
            return res({message:m});
          }
          res({});
        }, 250);
      });
    };
    startLogin = function(){ ls(STORE, {session:'demo', user:{name:'player123', avatar:'/assets/img/favicon-64.png'}}); render(); };
  }

  /* ---------- UI ---------- */
  var root = document.createElement('div');
  root.className = 'sc-root';
  root.innerHTML =
    '<div class="sc-panel" id="sc-panel" role="dialog" aria-label="Support chat" hidden>' +
      '<div class="sc-head">' +
        '<div class="sc-head-logo"><img src="/assets/img/favicon-64.png" alt=""></div>' +
        '<div class="sc-head-txt"><p class="sc-title">Support</p><p class="sc-sub">We usually reply within a few hours</p></div>' +
        '<button class="sc-icon-btn sc-x" type="button" aria-label="Close chat">' + I.x + '</button>' +
      '</div>' +
      '<div class="sc-content"></div>' +
    '</div>' +
    '<button class="sc-launcher" type="button" aria-controls="sc-panel" aria-expanded="false" aria-label="Open support chat">' +
      I.chat + I.close + '<span class="sc-dot" hidden></span>' +
    '</button>';
  document.body.appendChild(root);

  var panel = root.querySelector('.sc-panel');
  var content = root.querySelector('.sc-content');
  var launcher = root.querySelector('.sc-launcher');
  var dot = root.querySelector('.sc-dot');
  var messages = [], ticketStatus = 'none', pollTimer = null, sending = false;

  function isOpen(){ return !panel.hidden; }
  function setOpen(open){
    panel.hidden = !open;
    root.classList.toggle('sc-open', open);
    document.documentElement.classList.toggle('sc-lock', open && window.innerWidth <= 560);
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Close support chat' : 'Open support chat');
    if(open){ render(); markSeen(); var ta = content.querySelector('textarea'); if(ta && window.innerWidth > 560) ta.focus(); }
    schedule(0);
  }
  launcher.addEventListener('click', function(){ setOpen(!isOpen()); });
  root.querySelector('.sc-x').addEventListener('click', function(){ setOpen(false); launcher.focus(); });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && isOpen()) setOpen(false); });

  function el(tag, cls, text){ var n = document.createElement(tag); if(cls) n.className = cls; if(text != null) n.textContent = text; return n; }
  function time(ts){ var d = new Date(ts); return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}); }

  function render(){
    var auth = ls(STORE);
    content.innerHTML = '';
    content.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0;';
    if(!auth){ renderLogin(); return; }

    var u = el('div', 'sc-user');
    var av = document.createElement('img'); av.alt = ''; av.src = auth.user.avatar || '/assets/img/favicon-64.png';
    u.appendChild(av);
    var who = el('span'); who.appendChild(document.createTextNode('Logged in as ')); who.appendChild(el('b', null, auth.user.name)); u.appendChild(who);
    var out = el('button', 'sc-logout', 'Log out'); out.type = 'button';
    out.addEventListener('click', function(){ ls(STORE, null); messages = []; render(); });
    u.appendChild(out);
    content.appendChild(u);

    var body = el('div', 'sc-body');
    content.appendChild(body);
    renderMessages(body);

    var err = el('div', 'sc-err'); err.hidden = true; content.appendChild(err);
    var form = el('form', 'sc-compose');
    form.innerHTML = '<textarea rows="1" maxlength="1500" placeholder="Write a message…" aria-label="Message"></textarea>' +
      '<button class="sc-send" type="submit" aria-label="Send" disabled>' + I.send + '</button>';
    var ta = form.querySelector('textarea'), btn = form.querySelector('.sc-send');
    ta.addEventListener('input', function(){
      btn.disabled = !ta.value.trim();
      ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    });
    ta.addEventListener('keydown', function(e){ if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', function(e){
      e.preventDefault();
      var text = ta.value.trim();
      if(!text || sending) return;
      sending = true; btn.disabled = true; err.hidden = true;
      var tmp = {id:'tmp' + Date.now(), author:'me', text:text, ts:Date.now(), pending:true};
      messages.push(tmp); renderMessages(body);
      ta.value = ''; ta.style.height = '';
      api('POST', '/messages', {text:text}).then(function(r){
        var i = messages.indexOf(tmp); if(i > -1) messages[i] = r.message;
        ticketStatus = 'open'; renderMessages(body); schedule(1500);
      }).catch(function(){
        messages.splice(messages.indexOf(tmp), 1); renderMessages(body);
        ta.value = text; btn.disabled = false;
        err.textContent = 'Message not sent. Please try again.'; err.hidden = false;
      }).then(function(){ sending = false; });
    });
    content.appendChild(form);
  }

  function renderLogin(){
    var body = el('div', 'sc-body');
    var w = el('div', 'sc-welcome');
    w.innerHTML =
      '<div class="sc-hello"><h3>Need help? 👋</h3><p>Questions about a bonus code, the Shop, points or a Bonus Hunt? Send us a message and the team replies right here.</p></div>' +
      '<ol class="sc-steps">' +
        '<li><span>1</span>Log in with your Discord account</li>' +
        '<li><span>2</span>Tell us what you need — your chat is private</li>' +
        '<li><span>3</span>Come back anytime, your conversation is saved</li>' +
      '</ol>';
    var b = el('button', 'sc-discord'); b.type = 'button';
    b.innerHTML = I.discord + '<span>Log in with Discord</span>';
    b.addEventListener('click', startLogin);
    w.appendChild(b);
    var note = el('p', 'sc-note');
    note.innerHTML = 'We only see your Discord username and avatar. <a href="/privacy/">Privacy</a>';
    w.appendChild(note);
    if(ss('sc_loginerr')){ ss('sc_loginerr', null); var e = el('p', 'sc-note', 'Login failed, please try again.'); e.style.color = '#ff8a8a'; w.insertBefore(e, b); }
    body.appendChild(w);
    content.appendChild(body);
  }

  var TOPICS = ['Bonus code', 'Shop / points', 'Bonus Hunt', 'Something else'];
  function renderMessages(body){
    var atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
    body.innerHTML = '';
    if(!messages.length){
      var e = el('div', 'sc-empty');
      e.innerHTML = '<h3>How can we help?</h3>Pick a topic or just type your question below.';
      var chips = el('div', 'sc-chips');
      TOPICS.forEach(function(t){
        var c = el('button', 'sc-chip', t); c.type = 'button';
        c.addEventListener('click', function(){
          var ta = content.querySelector('textarea');
          ta.value = t + ': '; ta.dispatchEvent(new Event('input')); ta.focus();
        });
        chips.appendChild(c);
      });
      e.appendChild(chips);
      var tip = el('div', 'sc-tip', 'Deposit, withdrawal or casino account problems? Those are handled by each casino’s own live support — we can’t access casino accounts.');
      e.appendChild(tip);
      body.appendChild(e);
      return;
    }
    var list = el('div', 'sc-msgs');
    list.appendChild(el('div', 'sc-day', new Date(messages[0].ts).toLocaleDateString([], {day:'numeric', month:'short'})));
    messages.forEach(function(m){
      var row = el('div', 'sc-msg sc-msg--' + (m.author === 'me' ? 'me' : 'staff') + (m.pending ? ' sc-msg--pending' : ''));
      if(m.author !== 'me'){
        var a = document.createElement('img'); a.alt = ''; a.src = m.avatar || '/assets/img/favicon-64.png'; row.appendChild(a);
      }
      var bub = el('div', 'sc-bubble');
      if(m.author !== 'me') bub.appendChild(el('span', 'sc-name', m.name || 'Support'));
      bub.appendChild(document.createTextNode(m.text));
      bub.appendChild(el('span', 'sc-meta', m.pending ? 'Sending…' : time(m.ts)));
      row.appendChild(bub);
      list.appendChild(row);
    });
    if(ticketStatus === 'closed'){
      list.appendChild(el('div', 'sc-sys', 'This ticket was closed. Send a new message if you need anything else.'));
    }
    body.appendChild(list);
    if(atBottom || messages[messages.length - 1].author === 'me') body.scrollTop = body.scrollHeight;
  }

  /* ---------- polling + unread badge ---------- */
  function lastStaffId(){
    for(var i = messages.length - 1; i >= 0; i--) if(messages[i].author !== 'me') return messages[i].id;
    return null;
  }
  function markSeen(){ var id = lastStaffId(); if(id) ls(STORE + '_seen', id); dot.hidden = true; }
  function updateDot(){
    if(isOpen()){ markSeen(); return; }
    var id = lastStaffId(), seen = ls(STORE + '_seen');
    if(!id || id === seen){ dot.hidden = true; return; }
    var n = 0;
    for(var i = messages.length - 1; i >= 0 && messages[i].id !== seen; i--) if(messages[i].author !== 'me') n++;
    dot.textContent = n > 9 ? '9+' : String(n || 1); dot.hidden = false;
  }

  function poll(){
    if(!ls(STORE) || document.hidden){ schedule(); return; }
    api('GET', '/messages').then(function(r){
      var changed = JSON.stringify(r.messages) !== JSON.stringify(messages.filter(function(m){ return !m.pending; })) || r.status !== ticketStatus;
      if(changed && !sending){
        messages = r.messages || []; ticketStatus = r.status || 'none';
        var body = content.querySelector('.sc-body');
        if(isOpen() && body && content.querySelector('.sc-compose')) renderMessages(body);
      }
      updateDot();
    }).catch(function(){}).then(function(){ schedule(); });
  }
  function schedule(delay){
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, delay != null ? delay : (isOpen() ? POLL_OPEN : POLL_CLOSED));
  }
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) schedule(0); });

  handleCallback().then(function(){
    render();
    if(ss('sc_autoopen') || /chatdemo=(out|in|chat)/.test(location.search) && /chatopen/.test(location.search)){ ss('sc_autoopen', null); setOpen(true); }
    else schedule(0);
  });
})();
