// Twitch clips grid, used by the home page and /clips/. Clips are fetched in
// the visitor's browser from Twitch's public GraphQL endpoint, the same way the
// follower counter works. Every clip of the channel is loaded (100 per request),
// then shown as: Latest (newest first), Most Viewed (top 6) or All (newest first,
// 24 at a time with a "Show more" button).
(function(){
  var CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
  var LOGIN = 'oscolderst';
  var LATEST_COUNT = 6;
  var TOP_COUNT = 6;
  var PAGE_SIZE = 24;     // clips shown per "Show more" in the All tab
  var MAX_REQUESTS = 10;  // up to 1000 clips

  var grid = document.getElementById('clipsGrid');
  if(!grid) return;
  var empty = document.getElementById('clipsEmpty');
  var tabs = document.querySelectorAll('.filter-tab');
  var allCountEl = document.getElementById('allCount');

  var clips = [];      // every clip, newest first
  var byViews = [];    // every clip, most viewed first
  var shown = PAGE_SIZE;
  var current = (document.querySelector('.filter-tab.active') || {dataset:{}}).dataset.filter || 'latest';

  var more = document.createElement('button');
  more.type = 'button';
  more.className = 'clips-more';
  more.hidden = true;
  grid.parentNode.insertBefore(more, grid.nextSibling);
  more.addEventListener('click', function(){ shown += PAGE_SIZE; render(); });

  tabs.forEach(function(tab){
    tab.addEventListener('click', function(){
      tabs.forEach(function(t){ t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      current = tab.dataset.filter;
      shown = PAGE_SIZE;
      if(clips.length) render();
    });
  });

  function fmtDuration(sec){
    sec = Math.round(sec || 0);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtViews(n){
    n = n || 0;
    if(n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if(n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(n);
  }
  function fmtAgo(iso){
    var t = Date.parse(iso || '');
    if(!t) return '';
    var d = Math.floor((Date.now() - t) / 86400000);
    if(d < 1) return 'today';
    if(d === 1) return 'yesterday';
    if(d < 7) return d + ' days ago';
    if(d < 30) { var w = Math.floor(d / 7); return w + (w === 1 ? ' week ago' : ' weeks ago'); }
    if(d < 365) { var mo = Math.floor(d / 30); return mo + (mo === 1 ? ' month ago' : ' months ago'); }
    var y = Math.floor(d / 365);
    return y + (y === 1 ? ' year ago' : ' years ago');
  }

  function renderClip(node){
    var a = document.createElement('a');
    a.className = 'clip-card';
    a.href = 'https://www.twitch.tv/' + LOGIN + '/clip/' + encodeURIComponent(node.slug);
    a.target = '_blank';
    a.rel = 'noopener';
    a.innerHTML =
      '<div class="clip-thumb"><img src="" alt="" loading="lazy">' +
      '<span class="clip-duration"></span></div>' +
      '<div class="clip-info"><div class="clip-name"></div><div class="clip-meta"></div></div>';
    a.querySelector('.clip-thumb img').src = node.thumbnailURL || '';
    a.querySelector('.clip-duration').textContent = fmtDuration(node.durationSeconds);
    a.querySelector('.clip-name').textContent = node.title || '';
    a.querySelector('.clip-name').title = node.title || '';
    var ago = fmtAgo(node.createdAt);
    a.querySelector('.clip-meta').textContent = fmtViews(node.viewCount) + ' views' + (ago ? ' · ' + ago : '');
    return a;
  }

  function render(){
    var list;
    if(current === 'top') list = byViews.slice(0, TOP_COUNT);
    else if(current === 'all') list = clips.slice(0, shown);
    else list = clips.slice(0, LATEST_COUNT);
    var frag = document.createDocumentFragment();
    list.forEach(function(node){ frag.appendChild(renderClip(node)); });
    grid.innerHTML = '';
    grid.appendChild(frag);
    var left = clips.length - shown;
    more.hidden = !(current === 'all' && left > 0);
    if(!more.hidden) more.textContent = 'Show more (' + left + ' left)';
  }

  function fail(){
    if(empty) empty.hidden = false;
    if(allCountEl) allCountEl.textContent = '0';
  }

  function gql(query, variables){
    return fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: {'Client-ID': CLIENT_ID, 'Content-Type': 'text/plain;charset=UTF-8'},
      body: JSON.stringify({query: query, variables: variables || {}})
    }).then(function(r){ return r.json(); });
  }

  // Every clip, 100 per request, following the cursor.
  async function fetchAll(){
    var q = 'query($after: Cursor){ user(login:"' + LOGIN + '"){ clips(first:100, after:$after, criteria:{filter: ALL_TIME}){ ' +
            'pageInfo { hasNextPage } edges { cursor node { slug title viewCount durationSeconds thumbnailURL createdAt } } } } }';
    var out = [], seen = {}, after = null;
    for(var i = 0; i < MAX_REQUESTS; i++){
      var json = await gql(q, after ? {after: after} : {});
      var c = json && json.data && json.data.user && json.data.user.clips;
      if(!c) { if(i === 0) throw new Error('clips query failed'); break; }
      var edges = c.edges || [];
      edges.forEach(function(e){
        if(e && e.node && e.node.slug && !seen[e.node.slug]) { seen[e.node.slug] = 1; out.push(e.node); }
      });
      var last = edges[edges.length - 1];
      if(!(c.pageInfo && c.pageInfo.hasNextPage) || !last || !last.cursor) break;
      after = last.cursor;
    }
    return out;
  }

  // The old, simpler request: kept as a backup in case Twitch refuses the one above.
  async function fetchBasic(){
    var json = await gql('query { user(login:"' + LOGIN + '"){ clips(first:24, criteria:{filter: ALL_TIME}){ edges { node { slug title viewCount durationSeconds thumbnailURL } } } } }');
    var edges = json && json.data && json.data.user && json.data.user.clips && json.data.user.clips.edges;
    return (edges || []).map(function(e){ return e.node; }).filter(Boolean);
  }

  async function loadClips(){
    var nodes = [];
    try { nodes = await fetchAll(); } catch(e) { nodes = []; }
    if(!nodes.length) { try { nodes = await fetchBasic(); } catch(e) { nodes = []; } }
    if(!nodes.length) return fail();

    clips = nodes.slice().sort(function(a, b){ return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0); });
    byViews = nodes.slice().sort(function(a, b){ return (b.viewCount || 0) - (a.viewCount || 0); });
    if(empty) empty.hidden = true;
    if(allCountEl) allCountEl.textContent = clips.length;
    render();
  }

  loadClips();
})();
