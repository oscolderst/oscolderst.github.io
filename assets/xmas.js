// Christmas theme: snow, Santa hat on the logo, lights and a greeting. sidebar.js loads this only from 1 December to 6 January.
(function(){
  var root = document.documentElement;
  root.classList.add('xmas');

  function decorate(){
    document.querySelectorAll('.side-brand, .mobile-brand').forEach(function(a){
      if(a.querySelector('.xmas-hat')) return;
      var hat = document.createElement('span');
      hat.className = 'xmas-hat';
      hat.setAttribute('aria-hidden', 'true');
      a.appendChild(hat);
    });
    var bar = document.getElementById('userBar');
    if(bar && !bar.querySelector('.xmas-greet')){
      var g = document.createElement('div');
      g.className = 'xmas-greet';
      g.innerHTML = '<span aria-hidden="true">🎄</span><span><b>Merry Christmas</b> from OSCOLDERST</span>';
      bar.insertBefore(g, bar.firstChild);
    }
  }

  function snow(){
    if(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = document.createElement('canvas');
    c.className = 'xmas-snow';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    var ctx = c.getContext('2d'), w, h, dpr, flakes = [];
    function size(){
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = innerWidth; h = innerHeight;
      c.width = w * dpr; c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var want = Math.round(Math.min(110, w * h / 14000));
      while(flakes.length < want) flakes.push(make(true));
      flakes.length = want;
    }
    function make(anywhere){
      var r = 0.8 + Math.random() * 2.4;
      return {x: Math.random() * w, y: anywhere ? Math.random() * h : -6, r: r,
              vy: 0.25 + r * 0.22 + Math.random() * 0.2, sway: Math.random() * 6.28,
              sw: 0.004 + Math.random() * 0.01, a: 0.35 + Math.random() * 0.5};
    }
    var last = 0;
    function tick(t){
      var dt = Math.min(3, (t - last) / 16.7 || 1); last = t;
      ctx.clearRect(0, 0, w, h);
      for(var i = 0; i < flakes.length; i++){
        var f = flakes[i];
        f.sway += f.sw * dt;
        f.y += f.vy * dt;
        f.x += Math.sin(f.sway) * 0.35 * dt;
        if(f.y > h + 6){ flakes[i] = make(false); continue; }
        ctx.beginPath();
        ctx.fillStyle = 'rgba(244,248,255,' + f.a + ')';
        ctx.arc(f.x, f.y, f.r, 0, 6.2832);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    size();
    addEventListener('resize', size);
    requestAnimationFrame(tick);
  }

  function start(){ decorate(); snow(); }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
