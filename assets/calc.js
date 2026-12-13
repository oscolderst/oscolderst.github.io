/* Wagering calculator: how much has to be bet to clear a bonus, how many spins that is, and the average cost. */
(function(){
  var root = document.querySelector('[data-calc] .calc');
  if(!root) return;
  var st = {offer:'', deposit:100, pct:100, max:0, wager:35, on:'bonus', bet:1, rtp:96}, offers = [];
  function eur(n){ return '€' + (Math.round(n * 100) / 100).toLocaleString('en-US', {minimumFractionDigits:n % 1 ? 2 : 0, maximumFractionDigits:2}); }
  function num(v){ var n = Number(String(v).replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }

  root.innerHTML =
    '<div class="hub-card"><div class="calc-fields">' +
      '<label class="calc-field calc-full"><span>Casino (optional)</span><select data-k="offer"><option value="">My own numbers</option></select><small>Picks the wagering of one of our offers. Check the casino’s terms for the exact rules.</small></label>' +
      '<label class="calc-field"><span>Deposit (€)</span><input data-k="deposit" inputmode="decimal" value="100"></label>' +
      '<label class="calc-field"><span>Bonus (%)</span><input data-k="pct" inputmode="decimal" value="100"><small>100% doubles your deposit.</small></label>' +
      '<label class="calc-field"><span>Max bonus (€)</span><input data-k="max" inputmode="decimal" placeholder="no limit"></label>' +
      '<label class="calc-field"><span>Wagering (x)</span><input data-k="wager" inputmode="decimal" value="35"></label>' +
      '<div class="calc-field calc-full"><span>Wagering is on</span><div class="calc-seg" data-seg="on"><button type="button" data-v="bonus">Bonus only</button><button type="button" data-v="both">Deposit + bonus</button></div></div>' +
      '<label class="calc-field"><span>Average bet (€)</span><input data-k="bet" inputmode="decimal" value="1"><small>Mind the max bet with a bonus (often €5).</small></label>' +
      '<label class="calc-field"><span>Game RTP (%)</span><input data-k="rtp" inputmode="decimal" value="96"><small>Most slots are 94–97%.</small></label>' +
    '</div></div>' +
    '<div class="hub-card calc-res"><div class="calc-big"><span>You have to bet</span><b data-o="total">—</b></div><div class="calc-out">' +
      '<div><span>Bonus</span><b data-o="bonus">—</b></div><div><span>Balance to play</span><b data-o="balance">—</b></div>' +
      '<div><span>Spins at your bet</span><b data-o="spins">—</b></div><div><span>Average cost</span><b data-o="loss">—</b></div>' +
    '</div><p class="calc-note" data-o="note"></p></div>';

  var sel = root.querySelector('[data-k="offer"]');
  function set(k, v){ var i = root.querySelector('[data-k="' + k + '"]'); if(i) i.value = v; st[k] = k === 'offer' ? v : num(v); }
  function paint(){
    root.querySelectorAll('[data-seg="on"] button').forEach(function(b){ b.classList.toggle('is-on', b.dataset.v === st.on); });
    var bonus = st.deposit * st.pct / 100; if(st.max > 0) bonus = Math.min(bonus, st.max);
    var base = st.on === 'both' ? st.deposit + bonus : bonus, total = base * st.wager;
    var loss = total * Math.max(0, 100 - st.rtp) / 100, spins = st.bet > 0 ? Math.ceil(total / st.bet) : 0, ev = bonus - loss;
    var q = function(k){ return root.querySelector('[data-o="' + k + '"]'); };
    q('total').textContent = eur(total);
    q('bonus').textContent = eur(bonus);
    q('balance').textContent = eur(st.deposit + bonus);
    q('spins').textContent = spins ? spins.toLocaleString('en-US') : '—';
    q('loss').textContent = '≈ ' + eur(loss);
    var note = st.wager > 0 && bonus > 0
      ? 'You have to bet ' + eur(total) + ' (' + eur(base) + ' × ' + st.wager + ') before the bonus becomes withdrawable. At ' + st.rtp + '% RTP that costs about ' + eur(loss) + ' on average, ' +
        (ev >= 0 ? 'less than the ' + eur(bonus) + ' bonus: <b>on average the bonus is worth about ' + eur(ev) + '</b>.' : '<span class="calc-warn">more than the ' + eur(bonus) + ' bonus: <b>on average you’d lose about ' + eur(-ev) + ' more than the bonus gives you</b>.</span>') +
        ' Real results swing a lot either way.'
      : 'Fill in the deposit, the bonus and the wagering.';
    q('note').innerHTML = note;
  }
  root.addEventListener('input', function(e){ var k = e.target.dataset.k; if(k && k !== 'offer'){ st[k] = num(e.target.value); paint(); } });
  sel.addEventListener('change', function(){ pickOffer(sel.value); });
  root.querySelectorAll('[data-seg="on"] button').forEach(function(b){ b.addEventListener('click', function(){ st.on = b.dataset.v; paint(); }); });
  function pickOffer(id){
    st.offer = id;
    var o = offers.filter(function(x){ return x.id === id; })[0];
    if(!o) return paint();
    var rows = o.rows || [], find = function(re){ var r = rows.filter(function(x){ return re.test(x.label) || re.test(x.value); })[0]; return r ? r.value : ''; };
    var w = /(\d+(?:[.,]\d+)?)\s*x/i.exec(find(/wager/i)); if(w) set('wager', w[1].replace(',', '.'));
    var p = /(\d+)\s*%/.exec(o.big || '') || /(\d+)\s*%/.exec(o.tagline || ''); if(p) set('pct', p[1]);
    var m = /€\s?([\d,.]+)/.exec(find(/min/i)); if(m && num(m[1]) > st.deposit) set('deposit', num(m[1]));
    var mx = /up to €\s?([\d,.]+)/i.exec(o.tagline || '') || /€\s?([\d,.]+)/.exec(find(/package|bonus|max/i)); if(mx) set('max', num(mx[1].replace(/,/g, '')));
    paint();
  }
  fetch('/data/offers.json', {cache:'no-cache'}).then(function(r){ return r.json(); }).then(function(d){
    offers = ((d && d.offers) || []).filter(function(o){ return (o.rows || []).some(function(r){ return /wager/i.test(r.label); }); });
    sel.insertAdjacentHTML('beforeend', offers.map(function(o){ return '<option value="' + esc(o.id) + '">' + esc(o.name) + (o.tagline ? ' — ' + esc(o.tagline) : '') + '</option>'; }).join(''));
    var want = new URLSearchParams(location.search).get('offer');
    if(want && offers.some(function(o){ return o.id === want; })){ sel.value = want; pickOffer(want); }
  }).catch(function(){});
  paint();
})();
