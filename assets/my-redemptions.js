/* Shop page: "My redemptions" — what you redeemed and whether the team delivered it. */
(function(){
  var box = document.getElementById('my-redemptions');
  if(!box) return;
  var API = 'https://oscolderst-games.oscolderst.workers.dev';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var STATUS = {pending:['To deliver', 'wait'], done:['Delivered', 'ok'], refunded:['Refunded', 'bad']};
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function date(ts){ if(!ts) return ''; var d = new Date(ts); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function session(){ try{ var g = JSON.parse(localStorage.getItem('oscolderst_games') || 'null'); return g && g.session ? g.session : null; }catch(e){ return null; } }
  var scrolled = false;
  function load(){
    var s = session();
    if(!s){ box.hidden = true; return; }
    fetch(API + '/shop/redemptions?all=1', {headers:{Authorization:'Bearer ' + s}}).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
      if(!d) return;
      laterName();
      var list = d.redemptions || [], pts = window.OSC_POINTS_NAME || 'points';
      box.hidden = false;
      box.innerHTML = '<div class="myr-head"><h2>My redemptions</h2></div>' + (list.length ? '<div class="myr-list">' + list.map(function(r, i){
        var st = r.site ? STATUS[r.status] || [r.status, 'off'] : ['On StreamElements', 'off'];
        var when = r.site && r.status === 'done' && r.done ? 'delivered ' + date(r.done) : date(r.ts);
        return '<div class="myr-row"><span class="myr-ref">#' + esc(r.ref) + '</span><span class="myr-item"><b>' + esc(r.item) + '</b><small>' + (r.cost ? fmt(r.cost) + ' ' + esc(pts) + ' · ' : '') + when + '</small></span>' +
          '<span class="hub-chip hub-chip--' + st[1] + '">' + st[0] + '</span>' +
          (r.status === 'done' || r.status === 'refunded' ? '<span></span>' : '<button type="button" class="myr-ticket" data-i="' + i + '">Open a ticket</button>') + '</div>';
      }).join('') + '</div>' : '<p class="myr-empty">You haven’t redeemed anything yet in the last 60 days.</p>');
      box.querySelectorAll('[data-i]').forEach(function(b){ b.addEventListener('click', function(){ var r = list[Number(b.dataset.i)]; if(window.OSC_SUPPORT) window.OSC_SUPPORT.newTicket('Shop / points', r); }); });
      if(!scrolled && location.hash === '#my-redemptions'){ scrolled = true; setTimeout(function(){ box.scrollIntoView({behavior:'smooth', block:'start'}); }, 300); }
    }).catch(function(){});
  }
  var named = false;
  function laterName(){ if(!named && !window.OSC_POINTS_NAME){ named = true; setTimeout(load, 2500); } }   // the points name arrives a bit later
  window.addEventListener('oscolderst:auth', load);
  window.addEventListener('oscolderst:points', function(){ setTimeout(load, 500); });
  window.addEventListener('hashchange', function(){ if(location.hash === '#my-redemptions' && !box.hidden) box.scrollIntoView({behavior:'smooth', block:'start'}); });
  load();
})();
