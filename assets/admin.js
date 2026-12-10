/* Admin panel (/admin/): edit the offers, see offer clicks and run Bonus Hunt predictions.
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
  var demoData = null, demoPreds = [{id:1, title:'Will tonight’s bonus hunt finish above 100x?', opt_a:'Above 100x', opt_b:'Below 100x', status:'open', winner:null, pools:[42500, 31200], counts:[18, 11], unpaid:0}];
  function demoApi(method, path, body){
    return new Promise(function(res, rej){
      setTimeout(function(){
        if(path === '/admin/me') return res({name:'Demo admin', github:true, live:true});
        if(path === '/admin/offers'){
          if(demoData) return res({sha:'demo', data:clone(demoData)});
          return fetch('/data/offers.json').then(function(r){ return r.json(); }).then(function(d){ demoData = d; res({sha:'demo', data:clone(d)}); });
        }
        if(path === '/admin/offers/save'){ demoData = {offers:body.offers}; return res({ok:true, sha:'demo'}); }
        if(path === '/admin/image') return res({path:'/assets/img/offers/demo.webp'});
        if(path === '/admin/clicks') return res({offers:[{offer:'vira', total:812, d30:640, d7:201, d1:34}, {offer:'spartibet', total:530, d30:402, d7:120, d1:18}, {offer:'pubs', total:300, d30:210, d7:55, d1:6}],
          daily:Array.from({length:30}, function(_, i){ return {day:new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10), n:20 + Math.round(30 * Math.abs(Math.sin(i / 3)))}; })});
        if(path === '/admin/predictions') return res({predictions:clone(demoPreds)});
        if(path === '/admin/predictions/create'){ demoPreds.unshift({id:demoPreds.length + 1, title:body.title, opt_a:body.a, opt_b:body.b, status:'open', winner:null, pools:[0, 0], counts:[0, 0], unpaid:0}); return res({ok:true}); }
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

  /* ---------- state ---------- */
  var state = {name:null, tab:'offers', loginError:'', offers:null, sha:null, sel:0, dirty:false, saving:false, info:null};
  window.addEventListener('beforeunload', function(e){ if(state.dirty){ e.preventDefault(); e.returnValue = ''; } });

  function render(){
    root.innerHTML = '';
    if(!state.name){ renderLogin(); return; }
    var bar = h('div', {class:'adm-bar'}, [
      h('div', {class:'adm-title'}, [h('b', {text:'Admin panel'}), h('span', {text:'Logged in as ' + state.name})]),
      h('div', {class:'adm-tabs'}, [['offers', 'Offers'], ['clicks', 'Clicks'], ['predictions', 'Predictions']].map(function(t){
        return h('button', {type:'button', class:'adm-tab' + (state.tab === t[0] ? ' is-on' : ''), text:t[1], onclick:function(){ if(state.tab === 'offers' && state.dirty && t[0] !== 'offers' && !confirm('You have unsaved changes to the offers. Leave anyway?')) return; state.tab = t[0]; render(); }});
      })),
      h('button', {type:'button', class:'adm-link', text:'Log out', onclick:function(){ ls(STORE, null); state.name = null; render(); }})
    ]);
    root.appendChild(bar);
    var body = h('div', {class:'adm-body'});
    root.appendChild(body);
    if(state.tab === 'offers') renderOffers(body);
    else if(state.tab === 'clicks') renderClicks(body);
    else renderPredictions(body);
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
    O.render(box, [o]);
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
      state.info = 'Saved! The site updates in 1–2 minutes.'; render();
    }).catch(function(e){
      state.saving = false;
      state.info = e.code === 'conflict' ? 'Someone else saved the offers in the meantime. Reload the page to get the latest version.' :
        e.code === 'invalid' ? 'Not saved: ' + e.data.detail : 'Not saved (' + (e.code || 'error') + '). Try again.';
      render();
    });
  }

  /* ---------- clicks ---------- */
  function renderClicks(body){
    body.appendChild(h('p', {class:'adm-muted', text:'Loading clicks…'}));
    api('GET', '/admin/clicks').then(function(r){
      body.innerHTML = '';
      var names = {}; (state.offers || []).forEach(function(o){ names[o.id] = o.name; });
      var max = Math.max.apply(null, r.daily.map(function(d){ return d.n; }).concat([1]));
      body.appendChild(h('div', {class:'adm-card'}, [
        h('div', {class:'adm-label', text:'Clicks per day (last 30 days)'}),
        h('div', {class:'adm-chart'}, r.daily.map(function(d){ return h('i', {style:'height:' + Math.max(2, d.n / max * 100) + '%', title:d.day + ': ' + d.n}); }))
      ]));
      var t = h('table', {class:'adm-table'}, [h('thead', {}, [h('tr', {}, ['Offer', 'Today', '7 days', '30 days', 'All time'].map(function(x){ return h('th', {text:x}); }))])]);
      var tb = h('tbody');
      if(!r.offers.length) tb.appendChild(h('tr', {}, [h('td', {colspan:5, class:'adm-muted', text:'No clicks yet.'})]));
      r.offers.forEach(function(o){ tb.appendChild(h('tr', {}, [h('td', {text:names[o.offer] || o.offer}), h('td', {text:fmt(o.d1)}), h('td', {text:fmt(o.d7)}), h('td', {text:fmt(o.d30)}), h('td', {text:fmt(o.total)})])); });
      t.appendChild(tb);
      body.appendChild(h('div', {class:'adm-card'}, [t, h('p', {class:'adm-hint', text:'A click is counted each time someone presses "Claim bonus". No cookies, nothing personal.'})]));
    }).catch(function(){ body.innerHTML = ''; body.appendChild(h('p', {class:'adm-err', text:'Could not load the clicks.'})); });
  }

  /* ---------- predictions ---------- */
  function renderPredictions(body){
    var form = h('div', {class:'adm-card'});
    var title = h('input', {type:'text', placeholder:'Question, e.g. Will the bonus hunt finish above 100x?'}),
        a = h('input', {type:'text', placeholder:'Option A, e.g. Above 100x'}), b = h('input', {type:'text', placeholder:'Option B, e.g. Below 100x'});
    var msg = h('p', {class:'adm-hint'});
    form.appendChild(h('div', {class:'adm-label', text:'New prediction'}));
    form.appendChild(field('Question', title));
    form.appendChild(h('div', {class:'adm-grid2'}, [field('Option A', a), field('Option B', b)]));
    form.appendChild(h('button', {type:'button', class:'adm-btn', text:'Open prediction', onclick:function(){
      if(!title.value.trim() || !a.value.trim() || !b.value.trim()){ msg.textContent = 'Fill in the question and both options.'; msg.className = 'adm-hint adm-err'; return; }
      api('POST', '/admin/predictions/create', {title:title.value, a:a.value, b:b.value}).then(function(){ render(); })
        .catch(function(e){ msg.textContent = e.code === 'one_at_a_time' ? 'Close the current prediction first (resolve or cancel it).' : 'Could not create it.'; msg.className = 'adm-hint adm-err'; });
    }}));
    form.appendChild(msg);
    form.appendChild(h('p', {class:'adm-hint', text:'Players bet points on A or B. When you resolve it, the winners share the whole pool in proportion to their bets (no house cut). If nobody picked the winner, or you cancel it, everyone gets their points back.'}));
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
    var total = p.pools[0] + p.pools[1], info = h('p', {class:'adm-hint'});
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
      tools.push(h('button', {type:'button', class:'adm-btn', text:p.opt_a + ' won', onclick:function(){ act('/admin/predictions/resolve', {winner:0}, 'Resolve with "' + p.opt_a + '" as the winner? Points are paid out straight away.'); }}));
      tools.push(h('button', {type:'button', class:'adm-btn', text:p.opt_b + ' won', onclick:function(){ act('/admin/predictions/resolve', {winner:1}, 'Resolve with "' + p.opt_b + '" as the winner? Points are paid out straight away.'); }}));
      tools.push(h('button', {type:'button', class:'adm-btn adm-btn--danger', text:'Cancel & refund', onclick:function(){ act('/admin/predictions/cancel', null, 'Cancel this prediction and refund everyone?'); }}));
    }
    if((p.status === 'resolved' || p.status === 'cancelled') && p.unpaid > 0) tools.push(h('button', {type:'button', class:'adm-btn', text:'Finish payouts (' + p.unpaid + ' left)', onclick:function(){ act('/admin/predictions/payout'); }}));
    var label = {open:'Open', locked:'Locked', resolved:'Resolved', cancelled:'Cancelled'}[p.status] || p.status;
    return h('div', {class:'adm-card adm-pred'}, [
      h('div', {class:'adm-pred-top'}, [h('span', {class:'adm-pill adm-pill--' + p.status, text:label}), h('b', {text:p.title})]),
      h('div', {class:'adm-pred-opts'}, [0, 1].map(function(i){
        return h('div', {class:'adm-pred-opt' + (p.winner === i ? ' is-winner' : '')}, [h('b', {text:(i ? p.opt_b : p.opt_a) + (p.winner === i ? ' ✓' : '')}), h('span', {text:fmt(p.pools[i]) + ' points · ' + p.counts[i] + ' players' + (total ? ' · ' + Math.round(p.pools[i] / total * 100) + '%' : '')})]);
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

  /* ---------- start ---------- */
  handleCallback().then(function(){
    var auth = ls(STORE);
    if(demo && /admindemo=in/.test(location.search)) state.name = 'Demo admin';
    if(!auth || demo){ render(); return; }
    api('GET', '/admin/me').then(function(r){ state.name = r.name; render(); }).catch(function(){ ls(STORE, null); render(); });
  });
})();
