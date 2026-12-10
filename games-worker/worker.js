/* OSCOLDERST games — Cloudflare Worker.
 * Mini games played with the channel's StreamElements loyalty points.
 *  - Visitors log in with Twitch; this Worker checks the login and gives a signed session.
 *  - Every result is decided HERE, never in the browser, so nobody can cheat.
 *  - Points are taken and paid through the StreamElements API with the channel's JWT token.
 *  - A D1 database keeps the bet history and a per-player lock (one bet at a time).
 *
 * Settings (Worker → Settings → Variables and Secrets):
 *   SE_JWT            secret  StreamElements JWT token (streamelements.com → Account → Channels → Show secrets)
 *   SESSION_SECRET    secret  any long random text, used to sign sessions
 *   TWITCH_CLIENT_ID  text    the Twitch app's Client ID (same app as the Shop login)
 *   SE_CHANNEL        text    StreamElements channel name, e.g. taydodrill
 *   ALLOWED_ORIGIN    text    https://oscolderst.com
 *   MIN_BET / MAX_BET / MAX_WIN   text, optional (defaults 10 / 5000 / 500000)
 *   DAILY_LIMIT       text, optional: most points a player can bet per day (not set = no limit)
 * Bindings: D1 database bound as DB (tables are created automatically).
 */
const SE = 'https://api.streamelements.com/kappa/v2';
const EDGE = 0;                 // no house edge: every game pays the fair odds
const SESSION_DAYS = 7;
const LOCK_MS = 15000;

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || 'https://oscolderst.com';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    const limits = {
      min: int(env.MIN_BET, 10),
      max: int(env.MAX_BET, 5000),
      daily: int(env.DAILY_LIMIT, 0),   // 0 = no daily limit
      maxWin: int(env.MAX_WIN, 500000)
    };

    // Setup check: tells which setting is missing instead of a generic error.
    const missing = ['DB', 'SE_JWT', 'SESSION_SECRET', 'TWITCH_CLIENT_ID', 'SE_CHANNEL'].filter(k => !env[k]);
    if (path === '/' && req.method === 'GET') {
      if (missing.length) return json({ ok: false, missing });
      const se = await checkStreamElements(env).catch(e => 'error: ' + e.message);
      return json({ ok: se === 'ok', missing, streamelements: se });
    }
    if (missing.length) return json({ error: 'setup', missing }, 500);

    try {
      await setup(env);

      /* ---- login with Twitch ---- */
      if (path === '/session' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const token = typeof body.access_token === 'string' ? body.access_token : '';
        if (!token) return json({ error: 'bad_request' }, 400);
        const v = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: 'OAuth ' + token } });
        if (!v.ok) return json({ error: 'twitch_login_failed' }, 401);
        const info = await v.json();
        if (info.client_id !== env.TWITCH_CLIENT_ID || !info.login) return json({ error: 'twitch_login_failed' }, 401);
        let name = info.login, avatar = '';
        const u = await fetch('https://api.twitch.tv/helix/users', { headers: { Authorization: 'Bearer ' + token, 'Client-Id': env.TWITCH_CLIENT_ID } });
        if (u.ok) { const d = (await u.json()).data; if (d && d[0]) { name = d[0].display_name || name; avatar = d[0].profile_image_url || ''; } }
        // We only needed the token to learn who this is: cancel it straight away.
        await fetch('https://id.twitch.tv/oauth2/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'client_id=' + encodeURIComponent(env.TWITCH_CLIENT_ID) + '&token=' + encodeURIComponent(token)
        }).catch(() => {});
        const user = { id: info.user_id, login: info.login.toLowerCase(), name, avatar };
        const session = await sign(env, { ...user, exp: Date.now() + SESSION_DAYS * 864e5 });
        return json({ session, user: { name, avatar, login: user.login } });
      }

      /* ---- public: recent bets and biggest wins ---- */
      if (path === '/feed' && req.method === 'GET') {
        const recent = await env.DB.prepare('SELECT name, game, bet, payout, mult, ts FROM bets WHERE status = ? ORDER BY id DESC LIMIT 12').bind('ok').all();
        const top = await env.DB.prepare('SELECT name, game, bet, payout, mult, ts FROM bets WHERE status = ? AND ts > ? AND payout > bet ORDER BY (payout - bet) DESC LIMIT 5').bind('ok', Date.now() - 7 * 864e5).all();
        return json({ recent: recent.results, top: top.results, limits });
      }

      const user = await verify(env, req.headers.get('Authorization'));
      if (!user) return json({ error: 'unauthorized' }, 401);

      /* ---- my balance, limits and history ---- */
      if (path === '/me' && req.method === 'GET') {
        const [balance, wagered, history] = await Promise.all([
          getPoints(env, user.login),
          wageredToday(env, user.login),
          env.DB.prepare("SELECT game, bet, payout, mult, detail, ts FROM bets WHERE user = ? AND status != 'active' ORDER BY id DESC LIMIT 15").bind(user.login).all()
        ]);
        const [mg, bj] = await Promise.all([getMines(env, user.login), getBJ(env, user.login)]);
        return json({ user: { name: user.name, avatar: user.avatar, login: user.login }, balance, limits: { ...limits, wageredToday: wagered }, history: history.results,
          mines: mg ? minesView(mg, limits) : null, blackjack: bj ? bjView(bj) : null });
      }

      /* ---- play ---- */
      if (path === '/play' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const game = GAMES[body.game];
        if (!game) return json({ error: 'unknown_game' }, 400);
        const bet = Number(body.bet);
        if (!Number.isInteger(bet) || bet < limits.min || bet > limits.max) return json({ error: 'bad_bet', limits }, 400);
        const params = game.check(body);
        if (!params) return json({ error: 'bad_params' }, 400);

        // Plinko can drop several balls at once: the bet is per ball, all balls are settled together.
        const count = params.balls || 1, stake = bet * count;
        if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
        try {
          const wagered = await wageredToday(env, user.login);
          if (limits.daily && wagered + stake > limits.daily) return json({ error: 'daily_limit', limits: { ...limits, wageredToday: wagered } }, 403);
          const balance = await getPoints(env, user.login);
          if (balance < stake) return json({ error: 'not_enough_points', balance }, 403);

          const debit = await addPoints(env, user.login, -stake);
          if (!debit.ok) return json({ error: 'points_error' }, 502);

          let result, payout;
          if (count > 1) {
            const drops = Array.from({ length: count }, () => game.play(params));
            payout = drops.reduce((sum, d) => sum + (d.win ? Math.min(payFor(bet, d.mult), limits.maxWin) : 0), 0);
            result = { win: payout > 0, mult: round4(payout / stake),
              detail: { rows: params.rows, risk: params.risk, balls: count, drops: drops.map(d => ({ path: d.detail.path, slot: d.detail.slot, mult: d.mult })) } };
          } else {
            result = game.play(params);
            payout = result.win ? Math.min(payFor(bet, result.mult), limits.maxWin) : 0;
          }
          let status = 'ok', newBalance = debit.balance;
          if (payout > 0) {
            let credit = await addPoints(env, user.login, payout);
            if (!credit.ok) credit = await addPoints(env, user.login, payout);
            if (credit.ok) newBalance = credit.balance; else status = 'payout_failed';
          }
          await env.DB.prepare('INSERT INTO bets (user, name, game, bet, payout, mult, detail, status, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(user.login, user.name, body.game, stake, payout, result.win ? result.mult : 0, JSON.stringify(result.detail), status, Date.now()).run();
          if (status !== 'ok') return json({ error: 'payout_failed', result: result.detail, payout }, 502);
          return json({ win: result.win, mult: result.mult, payout, profit: payout - stake, stake, result: result.detail, balance: newBalance, wageredToday: wagered + stake });
        } finally {
          await unlock(env, user.login);
        }
      }

      /* ---- Blackjack: deal, hit, stand, double ---- */
      if (path.startsWith('/blackjack/') && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
        try {
          let g = await getBJ(env, user.login);

          if (path === '/blackjack/deal') {
            if (g) return json({ error: 'game_active', blackjack: bjView(g) }, 409);
            const bet = Number(body.bet);
            if (!Number.isInteger(bet) || bet < limits.min || bet > limits.max) return json({ error: 'bad_bet', limits }, 400);
            const wagered = await wageredToday(env, user.login);
            if (limits.daily && wagered + bet > limits.daily) return json({ error: 'daily_limit', limits: { ...limits, wageredToday: wagered } }, 403);
            const balance = await getPoints(env, user.login);
            if (balance < bet) return json({ error: 'not_enough_points', balance }, 403);
            const debit = await addPoints(env, user.login, -bet);
            if (!debit.ok) return json({ error: 'points_error' }, 502);
            const shoe = shuffle([...Array(52 * 6).keys()].map(c => c % 52));
            g = { user: user.login, bet, doubled: 0, shoe, player: [], dealer: [] };
            g.player.push(shoe.pop()); g.dealer.push(shoe.pop()); g.player.push(shoe.pop()); g.dealer.push(shoe.pop());
            const row = await env.DB.prepare('INSERT INTO bets (user, name, game, bet, payout, mult, detail, status, ts) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)')
              .bind(user.login, user.name, 'blackjack', bet, '{}', 'active', Date.now()).run();
            g.bet_id = row.meta.last_row_id;
            // Naturals are settled straight away (the dealer peeks for blackjack).
            if (isBJ(g.player) || isBJ(g.dealer)) {
              const r = await settleBJ(env, user, g, limits);
              return json({ ...r, balance: r.balance != null ? r.balance : debit.balance, wageredToday: wagered + bet }, r.error ? 502 : 200);
            }
            await saveBJ(env, g, true);
            return json({ blackjack: bjView(g), balance: debit.balance, wageredToday: wagered + bet });
          }

          if (!g) return json({ error: 'no_game' }, 404);

          if (path === '/blackjack/hit') {
            g.player.push(g.shoe.pop());
            const v = handValue(g.player).total;
            if (v >= 21) { const r = await settleBJ(env, user, g, limits); return json(r, r.error ? 502 : 200); }
            await saveBJ(env, g);
            return json({ blackjack: bjView(g) });
          }
          if (path === '/blackjack/stand') {
            const r = await settleBJ(env, user, g, limits);
            return json(r, r.error ? 502 : 200);
          }
          if (path === '/blackjack/double') {
            if (g.player.length !== 2 || g.doubled) return json({ error: 'cannot_double' }, 400);
            const wagered = await wageredToday(env, user.login);
            if (limits.daily && wagered + g.bet > limits.daily) return json({ error: 'daily_limit', limits: { ...limits, wageredToday: wagered } }, 403);
            const balance = await getPoints(env, user.login);
            if (balance < g.bet) return json({ error: 'not_enough_points', balance }, 403);
            const debit = await addPoints(env, user.login, -g.bet);
            if (!debit.ok) return json({ error: 'points_error' }, 502);
            g.doubled = 1;
            await env.DB.prepare('UPDATE bets SET bet = ? WHERE id = ?').bind(g.bet * 2, g.bet_id).run();
            g.player.push(g.shoe.pop());
            const r = await settleBJ(env, user, g, limits);
            return json({ ...r, balance: r.balance != null ? r.balance : debit.balance }, r.error ? 502 : 200);
          }
          return json({ error: 'not_found' }, 404);
        } finally {
          await unlock(env, user.login);
        }
      }

      /* ---- Mines: start, reveal tiles, cash out ---- */
      if (path.startsWith('/mines/') && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
        try {
          const game = await getMines(env, user.login);

          if (path === '/mines/start') {
            if (game) return json({ error: 'game_active', mines: minesView(game, limits) }, 409);
            const bet = Number(body.bet), count = Number(body.mines);
            if (!Number.isInteger(bet) || bet < limits.min || bet > limits.max) return json({ error: 'bad_bet', limits }, 400);
            if (!Number.isInteger(count) || count < 1 || count > 24) return json({ error: 'bad_params' }, 400);
            const wagered = await wageredToday(env, user.login);
            if (limits.daily && wagered + bet > limits.daily) return json({ error: 'daily_limit', limits: { ...limits, wageredToday: wagered } }, 403);
            const balance = await getPoints(env, user.login);
            if (balance < bet) return json({ error: 'not_enough_points', balance }, 403);
            const debit = await addPoints(env, user.login, -bet);
            if (!debit.ok) return json({ error: 'points_error' }, 502);
            const layout = shuffle([...Array(25).keys()]).slice(0, count).sort((a, b) => a - b);
            const row = await env.DB.prepare('INSERT INTO bets (user, name, game, bet, payout, mult, detail, status, ts) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)')
              .bind(user.login, user.name, 'mines', bet, JSON.stringify({ mines: count }), 'active', Date.now()).run();
            const g = { user: user.login, bet_id: row.meta.last_row_id, bet, mines: count, layout, revealed: [] };
            await env.DB.prepare('INSERT INTO mines (user, bet_id, bet, mines, layout, revealed, ts) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .bind(user.login, g.bet_id, bet, count, JSON.stringify(layout), '[]', Date.now()).run();
            return json({ mines: minesView(g, limits), balance: debit.balance, wageredToday: wagered + bet });
          }

          if (!game) return json({ error: 'no_game' }, 404);

          if (path === '/mines/reveal') {
            const tile = Number(body.tile);
            if (!Number.isInteger(tile) || tile < 0 || tile > 24) return json({ error: 'bad_params' }, 400);
            if (game.revealed.includes(tile)) return json({ mines: minesView(game, limits) });
            if (game.layout.includes(tile)) {
              await finishMines(env, game, 0, 'ok', tile);
              return json({ bust: true, tile, layout: game.layout, revealed: game.revealed, mines: null });
            }
            game.revealed.push(tile);
            if (game.revealed.length === 25 - game.mines) return json(await cashOut(env, user, game, limits));
            await env.DB.prepare('UPDATE mines SET revealed = ? WHERE user = ?').bind(JSON.stringify(game.revealed), user.login).run();
            return json({ safe: true, tile, mines: minesView(game, limits) });
          }

          if (path === '/mines/cashout') {
            if (!game.revealed.length) return json({ error: 'nothing_revealed' }, 400);
            const r = await cashOut(env, user, game, limits);
            return json(r, r.error ? 502 : 200);
          }
          return json({ error: 'not_found' }, 404);
        } finally {
          await unlock(env, user.login);
        }
      }

      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server', step: e && e.step || 'unknown', detail: String(e && e.message || e).slice(0, 200) }, 500);
    }
  }
};

/* ---------- games: each one checks its input and decides the result ---------- */
const round4 = x => Math.floor(x * 10000) / 10000;
/* bet × multiplier in whole points (the tiny nudge stops 100 × 8.7 = 869.999… becoming 869) */
const payFor = (bet, mult) => Math.floor(bet * mult + 1e-7);
const GAMES = {
  coinflip: {
    check: b => (b.side === 'heads' || b.side === 'tails') ? { side: b.side } : null,
    play: p => {
      const side = randInt(2) === 0 ? 'heads' : 'tails';
      return { win: side === p.side, mult: round4(2 * (1 - EDGE)), detail: { side, pick: p.side } };
    }
  },
  dice: {
    // Roll 0.00–99.99; win when the roll is under the target (5–95).
    check: b => { const t = Number(b.target); return Number.isInteger(t) && t >= 5 && t <= 95 ? { target: t } : null; },
    play: p => {
      const roll = randInt(10000) / 100;
      return { win: roll < p.target, mult: round4((100 * (1 - EDGE)) / p.target), detail: { roll, target: p.target } };
    }
  }
};

/* Plinko: the ball goes left or right at every row; the slot it lands in sets the multiplier.
   Tables give a 99.75–99.99% return (as close to 100% as two-decimal multipliers allow). */
const PLINKO = {"8":{"low":[3.05,2.12,1.43,0.9,0.5,0.9,1.43,2.12,3.05],"medium":[4.45,2.64,1.51,0.82,0.4,0.82,1.51,2.64,4.45],"high":[7.79,3.67,1.65,0.67,0.2,0.67,1.65,3.67,7.79]},"12":{"low":[4.6,3.37,2.44,1.74,1.2,0.8,0.5,0.8,1.2,1.74,2.44,3.37,4.6],"medium":[8.7,5.33,3.26,1.98,1.18,0.7,0.4,0.7,1.18,1.98,3.26,5.33,8.7],"high":[21.4,10.3,5.02,2.4,1.12,0.5,0.2,0.5,1.12,2.4,5.02,10.3,21.4]},"16":{"low":[6.89,5.15,3.83,2.83,2.08,1.51,1.07,0.74,0.5,0.74,1.07,1.51,2.08,2.83,3.83,5.15,6.89],"medium":[17.6,10.8,6.73,4.16,2.58,1.6,1.0,0.62,0.4,0.62,1.0,1.6,2.58,4.16,6.73,10.8,17.6],"high":[62.2,30.3,14.8,7.22,3.52,1.71,0.83,0.4,0.2,0.4,0.83,1.71,3.52,7.22,14.8,30.3,62.2]}};
const PLINKO_BALLS = [1, 5, 10, 25];
GAMES.plinko = {
  check: b => {
    const balls = b.balls == null ? 1 : Number(b.balls);
    if (!PLINKO[String(b.rows)] || !PLINKO[String(b.rows)][b.risk] || !PLINKO_BALLS.includes(balls)) return null;
    return { rows: Number(b.rows), risk: b.risk, balls };
  },
  play: p => {
    const path = Array.from({ length: p.rows }, () => randInt(2));
    const slot = path.reduce((a, b) => a + b, 0);
    const mult = PLINKO[p.rows][p.risk][slot];
    return { win: mult > 0, mult, detail: { rows: p.rows, risk: p.risk, path, slot } };
  }
};

/* Mines: 5×5 grid. Fair multiplier after k safe tiles is C(25,k)/C(25-mines,k), paid in full. */
function minesMult(mines, k) {
  let m = 1;
  for (let i = 0; i < k; i++) m *= (25 - i) / (25 - mines - i);
  return k ? round4(m * (1 - EDGE)) : 0;
}
function minesView(g, limits) {
  const k = g.revealed.length, mult = minesMult(g.mines, k);
  return { bet: g.bet, mines: g.mines, revealed: g.revealed, mult, next: k < 25 - g.mines ? minesMult(g.mines, k + 1) : null,
    payoutNow: k ? Math.min(payFor(g.bet, mult), limits.maxWin) : 0 };
}
async function getMines(env, login) {
  const r = await env.DB.prepare('SELECT * FROM mines WHERE user = ?').bind(login).first();
  if (!r) return null;
  return { user: r.user, bet_id: r.bet_id, bet: r.bet, mines: r.mines, layout: JSON.parse(r.layout), revealed: JSON.parse(r.revealed) };
}
async function finishMines(env, g, payout, status, hit) {
  const mult = payout ? minesMult(g.mines, g.revealed.length) : 0;
  const detail = { mines: g.mines, layout: g.layout, revealed: g.revealed };
  if (hit != null) detail.hit = hit;
  await env.DB.batch([
    env.DB.prepare('UPDATE bets SET payout = ?, mult = ?, detail = ?, status = ?, ts = ? WHERE id = ?').bind(payout, mult, JSON.stringify(detail), status, Date.now(), g.bet_id),
    env.DB.prepare('DELETE FROM mines WHERE user = ?').bind(g.user)
  ]);
}
async function cashOut(env, user, g, limits) {
  const mult = minesMult(g.mines, g.revealed.length);
  const payout = Math.min(payFor(g.bet, mult), limits.maxWin);
  let credit = await addPoints(env, user.login, payout);
  if (!credit.ok) credit = await addPoints(env, user.login, payout);
  await finishMines(env, g, payout, credit.ok ? 'ok' : 'payout_failed');
  if (!credit.ok) return { error: 'payout_failed', payout };
  return { cashout: true, payout, mult, profit: payout - g.bet, layout: g.layout, revealed: g.revealed, balance: credit.balance, mines: null };
}

/* Blackjack: 6 decks, dealer stands on all 17s, blackjack pays 3:2, double on the first two cards.
   Cards are 0–51: rank = c % 13 (0 = ace … 12 = king), suit = floor(c / 13). */
function cardPoints(c) { const r = c % 13; return r === 0 ? 11 : r >= 9 ? 10 : r + 1; }
function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { total += cardPoints(c); if (c % 13 === 0) aces++; }
  while (total > 21 && aces) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}
function isBJ(cards) { return cards.length === 2 && handValue(cards).total === 21; }
function bjView(g, reveal) {
  const p = handValue(g.player);
  return { bet: g.bet * (g.doubled ? 2 : 1), baseBet: g.bet, doubled: !!g.doubled, player: g.player, playerTotal: p.total, playerSoft: p.soft,
    dealer: reveal ? g.dealer : [g.dealer[0]], dealerTotal: reveal ? handValue(g.dealer).total : handValue([g.dealer[0]]).total,
    canDouble: g.player.length === 2 && !g.doubled };
}
async function getBJ(env, login) {
  const r = await env.DB.prepare('SELECT * FROM blackjack WHERE user = ?').bind(login).first();
  if (!r) return null;
  return { user: r.user, bet_id: r.bet_id, bet: r.bet, doubled: r.doubled, shoe: JSON.parse(r.shoe), player: JSON.parse(r.player), dealer: JSON.parse(r.dealer) };
}
function saveBJ(env, g, isNew) {
  return isNew
    ? env.DB.prepare('INSERT INTO blackjack (user, bet_id, bet, doubled, shoe, player, dealer, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(g.user, g.bet_id, g.bet, g.doubled, JSON.stringify(g.shoe), JSON.stringify(g.player), JSON.stringify(g.dealer), Date.now()).run()
    : env.DB.prepare('UPDATE blackjack SET doubled = ?, shoe = ?, player = ? WHERE user = ?')
        .bind(g.doubled, JSON.stringify(g.shoe), JSON.stringify(g.player), g.user).run();
}
/* Dealer plays (unless the player is bust or has a natural), then the hand is paid and closed. */
async function settleBJ(env, user, g, limits) {
  const stake = g.bet * (g.doubled ? 2 : 1);
  const pBJ = isBJ(g.player) && !g.doubled, dBJ = isBJ(g.dealer);
  let p = handValue(g.player).total, outcome, mult;
  if (pBJ || dBJ) { outcome = pBJ && dBJ ? 'push' : pBJ ? 'blackjack' : 'dealer_blackjack'; }
  else if (p > 21) outcome = 'bust';
  else {
    while (handValue(g.dealer).total < 17) g.dealer.push(g.shoe.pop());
    const d = handValue(g.dealer).total;
    outcome = d > 21 ? 'dealer_bust' : p > d ? 'win' : p === d ? 'push' : 'lose';
  }
  mult = { blackjack: 2.5, win: 2, dealer_bust: 2, push: 1 }[outcome] || 0;
  const payout = Math.min(payFor(stake, mult), limits.maxWin);
  let status = 'ok', balance = null;
  if (payout > 0) {
    let credit = await addPoints(env, user.login, payout);
    if (!credit.ok) credit = await addPoints(env, user.login, payout);
    if (credit.ok) balance = credit.balance; else status = 'payout_failed';
  }
  const detail = { player: g.player, dealer: g.dealer, pt: handValue(g.player).total, dt: handValue(g.dealer).total, outcome, doubled: !!g.doubled };
  await env.DB.batch([
    env.DB.prepare('UPDATE bets SET bet = ?, payout = ?, mult = ?, detail = ?, status = ?, ts = ? WHERE id = ?').bind(stake, payout, mult, JSON.stringify(detail), status, Date.now(), g.bet_id),
    env.DB.prepare('DELETE FROM blackjack WHERE user = ?').bind(g.user)
  ]);
  if (status !== 'ok') return { error: 'payout_failed', payout };
  return { done: true, outcome, payout, profit: payout - stake, mult, blackjack: null, final: bjView(g, true), balance };
}

/* Random order (Fisher–Yates) using the secure random source. */
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* Uniform random integer in [0, n) from the platform's secure random source. */
function randInt(n) {
  const max = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= max);
  return buf[0] % n;
}

/* ---------- StreamElements points ---------- */
let channelId = null;
async function seChannel(env) {
  if (channelId) return channelId;
  const r = await fetch(`${SE}/channels/${encodeURIComponent(env.SE_CHANNEL)}`);
  if (!r.ok) throw stepErr('streamelements', 'Channel "' + env.SE_CHANNEL + '" not found on StreamElements (HTTP ' + r.status + ')');
  channelId = (await r.json())._id;
  return channelId;
}
async function getPoints(env, login) {
  // Reading points is public on StreamElements; only changing them needs the JWT.
  const r = await fetch(`${SE}/points/${await seChannel(env)}/${encodeURIComponent(login)}`);
  if (r.status === 404) return 0;
  if (!r.ok) throw stepErr('streamelements', 'Could not read points (HTTP ' + r.status + ')');
  return Number((await r.json()).points) || 0;
}
/* Setup check: is SE_JWT valid, and is it the token of the SE_CHANNEL channel? */
async function checkStreamElements(env) {
  const id = await seChannel(env);
  const r = await fetch(`${SE}/channels/me`, { headers: { Authorization: 'Bearer ' + env.SE_JWT, Accept: 'application/json' } });
  if (r.status === 401 || r.status === 403) return 'SE_JWT is not valid (HTTP ' + r.status + '): copy the JWT Token again from StreamElements';
  if (!r.ok) return 'could not check SE_JWT (HTTP ' + r.status + ')';
  const me = await r.json();
  if (me._id !== id) return 'SE_JWT belongs to the channel "' + (me.username || me._id) + '", not "' + env.SE_CHANNEL + '"';
  return 'ok';
}
async function addPoints(env, login, amount) {
  const r = await fetch(`${SE}/points/${await seChannel(env)}/${encodeURIComponent(login)}/${amount}`, {
    method: 'PUT', headers: { Authorization: 'Bearer ' + env.SE_JWT, Accept: 'application/json' }
  });
  if (!r.ok) return { ok: false };
  const d = await r.json().catch(() => ({}));
  return { ok: true, balance: Number(d.newAmount) };
}

/* ---------- database ---------- */
let ready = false;
async function setup(env) {
  if (ready) return;
  if (typeof env.DB.batch !== 'function') { const e = new Error('The DB binding is not a D1 database'); e.step = 'database'; throw e; }
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS bets (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, name TEXT, game TEXT, bet INTEGER, payout INTEGER, mult REAL, detail TEXT, status TEXT, ts INTEGER)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS bets_user ON bets (user, ts)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS bets_ts ON bets (ts)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS locks (user TEXT PRIMARY KEY, until INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS mines (user TEXT PRIMARY KEY, bet_id INTEGER, bet INTEGER, mines INTEGER, layout TEXT, revealed TEXT, ts INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS blackjack (user TEXT PRIMARY KEY, bet_id INTEGER, bet INTEGER, doubled INTEGER, shoe TEXT, player TEXT, dealer TEXT, ts INTEGER)')
  ]);
  ready = true;
}
async function wageredToday(env, login) {
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  const r = await env.DB.prepare('SELECT COALESCE(SUM(bet), 0) AS s FROM bets WHERE user = ? AND ts >= ?').bind(login, day.getTime()).first();
  return Number(r.s) || 0;
}
/* One bet at a time per player, so parallel requests can't spend the same points twice. */
async function lock(env, login) {
  const now = Date.now();
  const r = await env.DB.prepare('INSERT INTO locks (user, until) VALUES (?, ?) ON CONFLICT(user) DO UPDATE SET until = excluded.until WHERE locks.until < ?')
    .bind(login, now + LOCK_MS, now).run();
  return r.meta.changes === 1;
}
function unlock(env, login) {
  return env.DB.prepare('UPDATE locks SET until = 0 WHERE user = ?').bind(login).run();
}

function stepErr(step, msg) { const e = new Error(msg); e.step = step; return e; }
function int(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; }

/* ---------- signed session tokens (HMAC-SHA256) ---------- */
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function key(env) {
  return crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function sign(env, payload) {
  const data = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await key(env), enc.encode(data));
  return data + '.' + b64u(sig);
}
async function verify(env, header) {
  if (!header || !header.startsWith('Bearer ')) return null;
  const [data, sig] = header.slice(7).split('.');
  if (!data || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await key(env), unb64u(sig), enc.encode(data));
  if (!ok) return null;
  const p = JSON.parse(new TextDecoder().decode(unb64u(data)));
  return p.exp > Date.now() ? p : null;
}
