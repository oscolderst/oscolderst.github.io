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
 * More optional settings for the site extras (LIVE badge, admin panel…) are listed further down.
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
      await setupExtras(env);
      applyGameSettings(limits, (await loadSettings(env)).games);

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

      const extra = await handleExtras(req, env, path, json, limits);
      if (extra) return extra;

      const user = await verify(env, req.headers.get('Authorization'));
      if (!user) return json({ error: 'unauthorized' }, 401);

      const gate = await playerGate(req, env, path, limits, user);
      if (gate) return json(gate, 403);

      const playerExtra = await handlePlayerExtras(req, env, path, json, limits, user);
      if (playerExtra) return playerExtra;

      /* ---- my balance, limits and history ---- */
      if (path === '/me' && req.method === 'GET') {
        const [balance, wagered, history] = await Promise.all([
          getPoints(env, user.login),
          wageredToday(env, user.login),
          env.DB.prepare("SELECT game, bet, payout, mult, detail, ts FROM bets WHERE user = ? AND status != 'active' ORDER BY id DESC LIMIT 15").bind(user.login).all()
        ]);
        await setupExtras(env);
        const [mg, bj, cr] = await Promise.all([getMines(env, user.login), getBJ(env, user.login), getCrash(env, user.login)]);
        const banned = !!(await env.DB.prepare('SELECT 1 FROM bans WHERE user = ?').bind(user.login).first());
        return json({ user: { name: user.name, avatar: user.avatar, login: user.login }, balance, banned, limits: { ...limits, wageredToday: wagered }, history: history.results,
          mines: mg ? minesView(mg, limits) : null, blackjack: bj ? bjView(bj) : null, crash: cr ? crashView(cr, Date.now()) : null });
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
async function verify(env, header, allowAdmin) {
  if (!header || !header.startsWith('Bearer ')) return null;
  const [data, sig] = header.slice(7).split('.');
  if (!data || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await key(env), unb64u(sig), enc.encode(data));
  if (!ok) return null;
  const p = JSON.parse(new TextDecoder().decode(unb64u(data)));
  if (p.type === 'admin' && !allowAdmin) return null;   // admin sessions can't play, player sessions can't admin
  return p.exp > Date.now() ? p : null;
}

/* =====================================================================================
 * Site extras: LIVE status, offer click counts, admin panel, Bonus Hunt predictions, Crash.
 * Extra settings (all optional; a feature stays off until its settings are there):
 *   TWITCH_LIVE_CLIENT_ID text    Client ID of a second, "Confidential" Twitch app used only for the LIVE check
 *                                 (the login app is "Public" and has no secret). Defaults to TWITCH_CLIENT_ID.
 *   TWITCH_CLIENT_SECRET  secret  that app's Client Secret, used to check if the stream is live
 *   TWITCH_CHANNEL        text    channel to check (default: oscolderst)
 *   DISCORD_CLIENT_ID     text    Discord application ID used for the admin login
 *   ADMIN_DISCORD_IDS     text    Discord user IDs allowed in the admin panel, comma separated
 *   GITHUB_TOKEN          secret  GitHub fine-grained token with "Contents: read and write" on the site repo
 *   GITHUB_REPO           text    default oscolderst/oscolderst.github.io (branch main)
 *   DAILY_BONUS           text    points given by the daily reward button on day 1 of a streak (default 100)
 *   DAILY_STREAK_STEP     text    extra points for every further day in a row (default 10: 100, 110, 120…)
 *   DAILY_MAX             text    most points the daily reward can reach (default 300, reached on day 21)
 * Most of these (daily reward, bet limits, games on/off, banner, theme) can also be changed from the admin panel;
 * the panel's values win over the ones set here.
 * ===================================================================================== */
const OFFERS_PATH = 'data/offers.json';
const OFFER_ICONS = ['gift', 'spins', 'ball', 'card', 'layers', 'repeat', 'slot', 'clock', 'calendar', 'users', 'percent', 'star', 'cash'];
const OFFER_PAYMENTS = ['visa', 'mastercard', 'applepay', 'googlepay', 'skrill', 'neteller', 'paysafecard', 'mbway', 'multibanco', 'bank', 'revolut', 'n26', 'wise', 'payshop', 'btc', 'eth', 'usdt', 'usdc', 'ltc', 'sol', 'bnb', 'trx', 'xrp', 'doge', 'bch', 'paypal'];
const CRASH_K = 0.00006;          // multiplier = e^(K × ms): 2× after ~11.6 s, 10× after ~38 s
const CRASH_COUNTDOWN = 1500;     // ms before the rocket starts
const CRASH_MAX = 1000;

let extrasReady = false;
async function setupExtras(env) {
  if (extrasReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS clicks (day TEXT, offer TEXT, n INTEGER, PRIMARY KEY (day, offer))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)'),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS predictions (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, opt_a TEXT, opt_b TEXT, status TEXT, winner INTEGER, created INTEGER, closed INTEGER)"),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS pred_entries (pred_id INTEGER, user TEXT, name TEXT, option INTEGER, amount INTEGER, payout INTEGER DEFAULT 0, paid INTEGER DEFAULT 0, ts INTEGER, PRIMARY KEY (pred_id, user))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS crash (user TEXT PRIMARY KEY, bet_id INTEGER, bet INTEGER, crash REAL, start INTEGER, auto REAL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS daily (user TEXT PRIMARY KEY, name TEXT, last_day TEXT, streak INTEGER, best INTEGER, total INTEGER, claims INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS daily_log (day TEXT, user TEXT, amount INTEGER, streak INTEGER, ts INTEGER, PRIMARY KEY (day, user))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT, ts INTEGER, by TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS bans (user TEXT PRIMARY KEY, reason TEXT, ts INTEGER, by TEXT)'),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS giveaways (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, prize TEXT, status TEXT, winner TEXT, winner_name TEXT, created INTEGER, ends INTEGER, closed INTEGER, drawn INTEGER)"),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS giveaway_entries (gid INTEGER, user TEXT, name TEXT, ts INTEGER, PRIMARY KEY (gid, user))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, admin TEXT, action TEXT, detail TEXT)')
  ]);
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS shop_redemptions (id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT UNIQUE, user TEXT, name TEXT, item_id TEXT, item TEXT, cost INTEGER, input TEXT, status TEXT, ts INTEGER, done_ts INTEGER, done_by TEXT)"),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, data TEXT, ts INTEGER)')
  ]);
  // added later: giveaways can be removed from the site (kept in the admin panel)
  await env.DB.prepare('ALTER TABLE giveaways ADD COLUMN hidden INTEGER DEFAULT 0').run().catch(() => {});
  // added later: paid giveaways (price in points per ticket; 0 = free, one entry each)
  for (const q of ['ALTER TABLE giveaways ADD COLUMN price INTEGER DEFAULT 0', 'ALTER TABLE giveaway_entries ADD COLUMN tickets INTEGER DEFAULT 1',
                   'ALTER TABLE giveaway_entries ADD COLUMN spent INTEGER DEFAULT 0', 'ALTER TABLE giveaway_entries ADD COLUMN refunded INTEGER DEFAULT 0'])
    await env.DB.prepare(q).run().catch(() => {});
  extrasReady = true;
}
async function kvGet(env, k) { const r = await env.DB.prepare('SELECT v, exp FROM kv WHERE k = ?').bind(k).first(); return r && r.exp > Date.now() ? JSON.parse(r.v) : null; }
function kvSet(env, k, v, ttlMs) { return env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp').bind(k, JSON.stringify(v), Date.now() + ttlMs).run(); }
const today = () => new Date().toISOString().slice(0, 10);

/* Routes handled before the player login check. Returns a Response or null. */
async function handleExtras(req, env, path, json, limits) {
  await setupExtras(env);
  const v18 = await handleV18Public(req, env, path, json, limits);
  if (v18) return v18;

  /* ---- is the stream live? (cached for a minute) ---- */
  if (path === '/live' && req.method === 'GET') {
    if (!env.TWITCH_CLIENT_SECRET) return json({ live: false, configured: false });
    let live = await kvGet(env, 'live');
    if (!live) {
      live = { live: false };
      const token = await twitchAppToken(env);
      if (token) {
        const ch = env.TWITCH_CHANNEL || 'oscolderst';
        const r = await fetch('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(ch), { headers: { 'Client-Id': liveClientId(env), Authorization: 'Bearer ' + token } });
        if (r.ok) { const s = ((await r.json()).data || [])[0]; if (s) live = { live: true, title: s.title, game: s.game_name, viewers: s.viewer_count, since: s.started_at }; }
        if (r.status === 401) await kvSet(env, 'twitch_token', null, 0);
      }
      live.channel = env.TWITCH_CHANNEL || 'oscolderst';
      await kvSet(env, 'live', live, 60000);
    }
    return json(live);
  }

  /* ---- count a click on an offer (anonymous, one number per offer per day) ---- */
  if (path === '/click' && req.method === 'POST') {
    const body = await req.text().then(t => { try { return JSON.parse(t); } catch (e) { return {}; } });
    const offer = typeof body.offer === 'string' ? body.offer : '';
    if (!/^[a-z0-9-]{1,40}$/.test(offer)) return json({ error: 'bad_request' }, 400);
    await env.DB.prepare('INSERT INTO clicks (day, offer, n) VALUES (?, ?, 1) ON CONFLICT(day, offer) DO UPDATE SET n = n + 1').bind(today(), offer).run();
    return json({ ok: true });
  }

  /* ---- site settings for every page: announcement banner and theme ---- */
  if (path === '/site' && req.method === 'GET') {
    const st = await loadSettings(env), b = st.banner;
    const g = await currentGiveaway(env, null);
    return json({ banner: b && b.on && b.text ? { id: b.id, text: b.text, link: b.link || '', linkText: b.linkText || '', style: b.style || 'gold' } : null,
                  theme: st.theme || 'auto', giveaway: g && g.status === 'open' ? { id: g.id, title: g.title, prize: g.prize, ends: g.ends, entries: g.entries, price: g.price } : null });
  }

  /* ---- giveaway: the current one (and whether I entered, when logged in) ---- */
  if (path === '/giveaway' && req.method === 'GET') {
    const user = await verify(env, req.headers.get('Authorization'));
    return json({ giveaway: await currentGiveaway(env, user) });
  }

  /* ---- site shop: the StreamElements store items, with stock left ---- */
  if (path === '/shop/items' && req.method === 'GET') {
    const items = await shopItems(env);
    for (const it of items) it.left = await itemLeft(env, it);
    return json({ items, points: await pointsName(env) });
  }

  /* ---- OBS overlay: new alerts (redemptions…) for the browser source; needs the overlay key ---- */
  if (path === '/overlay/events' && req.method === 'GET') {
    const q = new URL(req.url).searchParams, key = (SETTINGS.v.overlay || {}).key;
    if (!key || q.get('key') !== key) return json({ error: 'bad_key' }, 403);
    // first call (no "since"): start from now, don't replay old alerts. Then "since" = the last id seen (can be 0).
    // ("after" is what the first version of the overlay page sent; after=0 meant the first call.)
    const since = q.has('since') ? Number(q.get('since')) || 0 : null, after = since !== null ? since : Number(q.get('after')) || 0;
    const last = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM alerts').first();
    if (since === null && !after) return json({ last: last.m, events: [] });
    const rows = (await env.DB.prepare('SELECT id, type, data, ts FROM alerts WHERE id > ? ORDER BY id LIMIT 10').bind(after).all()).results;
    return json({ last: last.m, events: rows.map(r => ({ id: r.id, type: r.type, ts: r.ts, ...JSON.parse(r.data || '{}') })) });
  }

  /* ---- Giveaways page: the current one and past winners ---- */
  if (path === '/giveaways' && req.method === 'GET') {
    const user = await verify(env, req.headers.get('Authorization'));
    const current = await currentGiveaway(env, user);
    const past = (await env.DB.prepare("SELECT g.id, g.title, g.prize, g.winner_name AS winner, g.drawn, COALESCE(g.price, 0) AS price, (SELECT COUNT(*) FROM giveaway_entries e WHERE e.gid = g.id) AS entries, (SELECT COALESCE(SUM(COALESCE(e.tickets, 1)), 0) FROM giveaway_entries e WHERE e.gid = g.id) AS tickets FROM giveaways g WHERE g.status = 'drawn' AND g.drawn < ? AND COALESCE(g.hidden, 0) = 0 ORDER BY g.drawn DESC LIMIT 20").bind(Date.now() - WHEEL_REVEAL_MS).all()).results;
    return json({ current, past: past.filter(x => !current || x.id !== current.id) });
  }

  /* ---- predictions: the current one, with pools (and my entry when logged in) ---- */
  if (path === '/predictions' && req.method === 'GET') {
    const user = await verify(env, req.headers.get('Authorization'));
    return json({ prediction: await currentPrediction(env, user, limits), limits });
  }

  /* ---- admin login with Discord ---- */
  if (path === '/admin/session' && req.method === 'POST') {
    if (!env.DISCORD_CLIENT_ID || !env.ADMIN_DISCORD_IDS) return json({ error: 'admin_not_configured' }, 503);
    const body = await req.json().catch(() => ({}));
    if (typeof body.access_token !== 'string') return json({ error: 'bad_request' }, 400);
    const r = await fetch('https://discord.com/api/v10/oauth2/@me', { headers: { Authorization: 'Bearer ' + body.access_token } });
    if (!r.ok) return json({ error: 'discord_login_failed' }, 401);
    const d = await r.json();
    if (!d.application || d.application.id !== env.DISCORD_CLIENT_ID || !d.user) return json({ error: 'discord_login_failed' }, 401);
    if (!adminIds(env).includes(d.user.id)) return json({ error: 'not_admin', id: d.user.id }, 403);
    const session = await sign(env, { type: 'admin', id: d.user.id, name: d.user.global_name || d.user.username, exp: Date.now() + 12 * 3600e3 });
    return json({ session, name: d.user.global_name || d.user.username });
  }

  if (path.startsWith('/admin/')) {
    const admin = await verifyAdmin(env, req.headers.get('Authorization'));
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

    if (path === '/admin/me') return json({ name: admin.name, github: !!env.GITHUB_TOKEN, live: !!env.TWITCH_CLIENT_SECRET, discord: !!env.DISCORD_WEBHOOK, discordOffers: !!env.DISCORD_WEBHOOK_OFFERS });

    if (path === '/admin/offers' && req.method === 'GET') {
      const f = await gh(env, 'GET', OFFERS_PATH);
      if (!f.ok) return json({ error: 'github', status: f.status }, 502);
      const d = await f.json();
      return json({ sha: d.sha, data: JSON.parse(b64decode(d.content)) });
    }
    if (path === '/admin/offers/save' && req.method === 'POST') {
      const clean = cleanOffers(body.offers);
      if (clean.error) return json({ error: 'invalid', detail: clean.error }, 400);
      // offers that weren't in the file before are new: date them (for the "New" badge) and announce them
      let oldIds = null;
      const prev = await gh(env, 'GET', OFFERS_PATH);
      if (prev.ok) { try { oldIds = new Set((JSON.parse(b64decode((await prev.json()).content)).offers || []).map(o => o.id)); } catch (e) {} }
      const fresh = oldIds ? clean.offers.filter(o => !oldIds.has(o.id)) : [];
      for (const o of fresh) if (!o.added) o.added = lisbonDay(Date.now());
      const content = JSON.stringify({ offers: clean.offers }, null, 2) + '\n';
      const r = await gh(env, 'PUT', OFFERS_PATH, { message: 'Update offers (admin: ' + admin.name + ')', content: b64encode(content), sha: body.sha });
      if (r.status === 409 || r.status === 422) return json({ error: 'conflict' }, 409);
      if (!r.ok) return json({ error: 'github', status: r.status }, 502);
      await logAdmin(env, admin, 'offers.save', clean.offers.length + ' offers: ' + clean.offers.map(o => o.name).join(', '));
      const sha = (await r.json()).content.sha;
      for (const o of fresh) await discord(env, 'offers', { embeds: [{ title: '🆕 New offer: ' + o.name, description: (o.tagline || '') + '\n\n18+ · T&C apply', url: SITE_URL + '/offers/', color: 0xffb648, ...(absUrl(o.image) ? { thumbnail: { url: absUrl(o.image) } } : {}) }] });
      const pages = await ensureReviewPages(env, fresh, admin).catch(() => []);
      return json({ ok: true, sha, fresh: fresh.map(o => o.id), pages });
    }
    if (path === '/admin/image' && req.method === 'POST') {
      const data = typeof body.data === 'string' ? body.data.replace(/^data:[^,]+,/, '') : '';
      let bytes; try { bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0)); } catch (e) { return json({ error: 'bad_image' }, 400); }
      const ext = sniffImage(bytes);
      if (!ext) return json({ error: 'bad_image' }, 400);
      if (bytes.length > 1.5 * 1024 * 1024) return json({ error: 'too_big' }, 400);
      const slug = String(body.name || 'offer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'offer';
      const file = 'assets/img/offers/' + slug + '-' + Date.now().toString(36) + '.' + ext;
      const r = await gh(env, 'PUT', file, { message: 'Add offer image ' + slug + ' (admin: ' + admin.name + ')', content: data });
      if (!r.ok) return json({ error: 'github', status: r.status }, 502);
      await logAdmin(env, admin, 'offers.image', '/' + file);
      return json({ path: '/' + file });
    }
    if (path === '/admin/clicks' && req.method === 'GET') {
      const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), week = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
      const offer = new URL(req.url).searchParams.get('offer') || '';
      const rows = (await env.DB.prepare('SELECT offer, SUM(n) AS total, SUM(CASE WHEN day >= ? THEN n ELSE 0 END) AS d30, SUM(CASE WHEN day >= ? THEN n ELSE 0 END) AS d7, SUM(CASE WHEN day = ? THEN n ELSE 0 END) AS d1 FROM clicks GROUP BY offer ORDER BY d30 DESC')
        .bind(since, week, today()).all()).results;
      const daily = offer
        ? (await env.DB.prepare('SELECT day, SUM(n) AS n FROM clicks WHERE day >= ? AND offer = ? GROUP BY day ORDER BY day').bind(since, offer).all()).results
        : (await env.DB.prepare('SELECT day, SUM(n) AS n FROM clicks WHERE day >= ? GROUP BY day ORDER BY day').bind(since).all()).results;
      return json({ offers: rows, daily, offer });
    }
    if (path === '/admin/clicks/export' && req.method === 'GET') {
      return json({ rows: (await env.DB.prepare('SELECT day, offer, n FROM clicks ORDER BY day DESC, offer LIMIT 50000').all()).results });
    }

    const extra = await handleAdminExtras(req, env, path, json, limits, admin, body);
    if (extra) return extra;
    const extra18 = await handleV18Admin(req, env, path, json, limits, admin, body);
    if (extra18) return extra18;
    if (path === '/admin/predictions' && req.method === 'GET') {
      const list = (await env.DB.prepare('SELECT * FROM predictions ORDER BY id DESC LIMIT 10').all()).results;
      for (const p of list) {
        const s = await env.DB.prepare('SELECT option, COUNT(*) AS c, SUM(amount) AS a, SUM(CASE WHEN paid = 0 THEN 1 ELSE 0 END) AS unpaid FROM pred_entries WHERE pred_id = ? GROUP BY option').bind(p.id).all();
        p.options = predOptions(p); p.kind = p.kind || 'prediction';
        p.pools = p.options.map(() => 0); p.counts = p.options.map(() => 0); p.unpaid = 0;
        for (const r of s.results) { p.pools[r.option] = r.a; p.counts[r.option] = r.c; p.unpaid += r.unpaid; }
      }
      return json({ predictions: list });
    }
    if (path === '/admin/predictions/create' && req.method === 'POST') {
      // 2 options (a, b) or, for a slot battle, a list of 2 to 8 options
      const title = String(body.title || '').trim().slice(0, 120);
      const options = (Array.isArray(body.options) ? body.options : [body.a, body.b]).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean);
      if (!title || options.length < 2 || options.length > 8 || new Set(options.map(x => x.toLowerCase())).size !== options.length) return json({ error: 'bad_request' }, 400);
      const busy = await env.DB.prepare("SELECT id FROM predictions WHERE status IN ('open', 'locked') LIMIT 1").first();
      if (busy) return json({ error: 'one_at_a_time' }, 409);
      const kind = body.kind === 'battle' ? 'battle' : 'prediction';
      await env.DB.prepare("INSERT INTO predictions (title, opt_a, opt_b, opts, kind, status, created) VALUES (?, ?, ?, ?, ?, 'open', ?)").bind(title, options[0], options[1], JSON.stringify(options), kind, Date.now()).run();
      await logAdmin(env, admin, kind === 'battle' ? 'battle.create' : 'prediction.create', title + ' (' + options.join(' / ') + ')');
      return json({ ok: true });
    }
    const pid = Number(body.id);
    if (path.startsWith('/admin/predictions/') && req.method === 'POST') {
      const p = await env.DB.prepare('SELECT * FROM predictions WHERE id = ?').bind(pid).first();
      if (!p) return json({ error: 'not_found' }, 404);
      if (path === '/admin/predictions/lock') {
        if (p.status !== 'open') return json({ error: 'not_open' }, 409);
        await env.DB.prepare("UPDATE predictions SET status = 'locked', closed = ? WHERE id = ?").bind(Date.now(), pid).run();
        await logAdmin(env, admin, 'prediction.lock', p.title);
        return json({ ok: true });
      }
      if (path === '/admin/predictions/resolve' || path === '/admin/predictions/cancel') {
        if (p.status !== 'open' && p.status !== 'locked') return json({ error: 'already_closed' }, 409);
        const cancel = path.endsWith('cancel'), winner = Number(body.winner), opts = predOptions(p);
        if (!cancel && !(Number.isInteger(winner) && winner >= 0 && winner < opts.length)) return json({ error: 'bad_request' }, 400);
        await env.DB.prepare('UPDATE predictions SET status = ?, winner = ?, closed = COALESCE(closed, ?) WHERE id = ?').bind(cancel ? 'cancelled' : 'resolved', cancel ? null : winner, Date.now(), pid).run();
        await logAdmin(env, admin, cancel ? 'prediction.cancel' : 'prediction.resolve', p.title + (cancel ? ' (refunded)' : ': ' + opts[winner] + ' won'));
        return json(await payPrediction(env, pid));
      }
      if (path === '/admin/predictions/payout') return json(await payPrediction(env, pid));
    }
    return json({ error: 'not_found' }, 404);
  }
  return null;
}

/* Routes for logged-in players. Returns a Response or null. */
async function handlePlayerExtras(req, env, path, json, limits, user) {
  const v18 = await handleV18Player(req, env, path, json, limits, user);
  if (v18) return v18;
  /* ---- my StreamElements shop redemptions (for the "you redeemed…" pop-up and support tickets) ---- */
  if (path === '/shop/redemptions' && req.method === 'GET') {
    const shop = await shopRedemptions(env, 20000).catch(() => ({ ok: false, list: [] }));
    const since = Date.now() - 60 * 864e5;
    const onSE = shop.list.filter(x => x.u === user.login && (!x.t || x.t > since))
      .map(x => ({ id: x.id, ref: redemptionRef(x), item: x.n, cost: x.c, ts: x.t }));
    const all = new URL(req.url).searchParams.get('all') === '1';    // "My redemptions" on the Shop page: refunded ones too
    const onSite = (await env.DB.prepare("SELECT id, ref, item, cost, ts, status, done_ts FROM shop_redemptions WHERE user = ? AND ts > ?" + (all ? '' : " AND status != 'refunded'") + ' ORDER BY id DESC LIMIT ' + (all ? 50 : 20)).bind(user.login, since).all()).results
      .map(x => ({ id: 'site-' + x.id, ref: x.ref, item: x.item, cost: x.cost, ts: x.ts, site: true, status: x.status, done: x.done_ts || null }));
    return json({ ok: shop.ok, redemptions: onSite.concat(onSE).sort((a, b) => b.ts - a.ts).slice(0, all ? 50 : 20) });
  }

  /* ---- redeem a shop item on the site: points are taken through StreamElements, the team delivers it ---- */
  if (path === '/shop/redeem' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const it = (await shopItems(env)).find(x => x.id === String(body.item || ''));
    if (!it) return json({ error: 'item_not_found' }, 404);
    if (it.subs) return json({ error: 'subs_only' }, 403);
    const input = it.input.map((f, i) => String((Array.isArray(body.input) ? body.input[i] : '') || '').trim().slice(0, 300));
    if (input.some(v => !v)) return json({ error: 'input_required', fields: it.input }, 400);
    if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
    try {
      const left = await itemLeft(env, it);
      if (left !== null && left <= 0) return json({ error: 'sold_out' }, 409);
      const balance = await getPoints(env, user.login);
      if (balance < it.cost) return json({ error: 'not_enough_points', balance, cost: it.cost }, 403);
      const debit = await addPoints(env, user.login, -it.cost);
      if (!debit.ok) return json({ error: 'points_error' }, 502);
      let ref = '', now = Date.now();
      for (let i = 0; i < 5 && !ref; i++) {
        const r = newRef();
        const w = await env.DB.prepare("INSERT OR IGNORE INTO shop_redemptions (ref, user, name, item_id, item, cost, input, status, ts) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)")
          .bind(r, user.login, user.name, it.id, it.name, it.cost, it.input.length ? JSON.stringify(it.input.map((f, k) => ({ field: f, value: input[k] }))) : null, now).run();
        if (w.meta.changes === 1) ref = r;
      }
      const points = await pointsName(env);
      await env.DB.prepare('INSERT INTO alerts (type, data, ts) VALUES (?, ?, ?)').bind('redeem', JSON.stringify({ user: user.name, item: it.name, cost: it.cost, image: it.thumb, points }), now).run();
      await shopChat(env, user.name, it, points).catch(() => {});
      await discord(env, 'shop', { embeds: [{ title: '🛒 #' + ref + ' — ' + it.name, url: SITE_URL + '/admin/', color: 0x3ddc84,
        description: 'Redeemed by **' + user.name + '** (twitch.tv/' + user.login + ') for ' + it.cost.toLocaleString('en-US') + ' ' + points + '.',
        fields: it.input.map((f, k) => ({ name: f, value: input[k] || '—', inline: false })).slice(0, 5) }] });
      return json({ redemption: { ref, item: it.name, cost: it.cost, ts: now, site: true, status: 'pending' }, balance: debit.balance });
    } finally { await unlock(env, user.login); }
  }
  if (path === '/giveaway/enter' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const g = await currentGiveaway(env, user);
    if (!g || g.status !== 'open') return json({ error: 'giveaway_closed', giveaway: g }, 409);
    if (!g.price) {                                   // free: one entry each
      await env.DB.prepare('INSERT OR IGNORE INTO giveaway_entries (gid, user, name, ts, tickets, spent) VALUES (?, ?, ?, ?, 1, 0)').bind(g.id, user.login, user.name, Date.now()).run();
      return json({ giveaway: await currentGiveaway(env, user) });
    }
    // paid: buy as many tickets as you like, each one is one more chance in the draw
    const tickets = Number(body.tickets);
    if (!Number.isInteger(tickets) || tickets < 1 || tickets > 1000000) return json({ error: 'bad_tickets' }, 400);
    const cost = tickets * g.price;
    if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
    try {
      const balance = await getPoints(env, user.login);
      if (balance < cost) return json({ error: 'not_enough_points', balance, giveaway: g }, 403);
      const debit = await addPoints(env, user.login, -cost);
      if (!debit.ok) return json({ error: 'points_error' }, 502);
      await env.DB.prepare('INSERT INTO giveaway_entries (gid, user, name, ts, tickets, spent) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(gid, user) DO UPDATE SET tickets = COALESCE(tickets, 1) + excluded.tickets, spent = COALESCE(spent, 0) + excluded.spent, name = excluded.name')
        .bind(g.id, user.login, user.name, Date.now(), tickets, cost).run();
      return json({ giveaway: await currentGiveaway(env, user), balance: debit.balance, bought: tickets, cost });
    } finally { await unlock(env, user.login); }
  }
  /* ---- daily reward: once per day (Portugal time), with a streak of days in a row ---- */
  if (path === '/daily' && req.method === 'GET') {
    const row = await env.DB.prepare('SELECT * FROM daily WHERE user = ?').bind(user.login).first();
    return json(dailyView(env, row));
  }
  if (path === '/daily/claim' && req.method === 'POST') {
    if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
    try {
      const day = lisbonDay(Date.now());
      const row = await env.DB.prepare('SELECT * FROM daily WHERE user = ?').bind(user.login).first();
      if (row && row.last_day === day) return json({ error: 'already_claimed', ...dailyView(env, row) }, 409);
      const streak = row && row.last_day === shiftDay(day, -1) ? row.streak + 1 : 1;
      const amount = dailyAmount(env, streak);
      const next = { user: user.login, name: user.name, last_day: day, streak, best: Math.max(streak, row ? row.best : 0),
                     total: (row ? row.total : 0) + amount, claims: (row ? row.claims : 0) + 1 };
      // Mark the day as claimed first (only if nobody else did in the meantime), then pay.
      const w = row
        ? await env.DB.prepare('UPDATE daily SET name = ?, last_day = ?, streak = ?, best = ?, total = ?, claims = ? WHERE user = ? AND last_day IS ?')
            .bind(next.name, day, streak, next.best, next.total, next.claims, user.login, row.last_day).run()
        : await env.DB.prepare('INSERT OR IGNORE INTO daily (user, name, last_day, streak, best, total, claims) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .bind(user.login, next.name, day, streak, next.best, next.total, next.claims).run();
      if (w.meta.changes !== 1) return json({ error: 'busy' }, 429);
      const pay = await addPoints(env, user.login, amount);
      if (!pay.ok) {
        // Payment failed: give the day back so the player can try again.
        if (row) await env.DB.prepare('UPDATE daily SET name = ?, last_day = ?, streak = ?, best = ?, total = ?, claims = ? WHERE user = ?')
          .bind(row.name, row.last_day, row.streak, row.best, row.total, row.claims, user.login).run();
        else await env.DB.prepare('DELETE FROM daily WHERE user = ?').bind(user.login).run();
        return json({ error: 'points_error' }, 502);
      }
      await env.DB.prepare('INSERT OR REPLACE INTO daily_log (day, user, amount, streak, ts) VALUES (?, ?, ?, ?, ?)').bind(day, user.login, amount, streak, Date.now()).run();
      return json({ ...dailyView(env, next), claimed: amount, balance: pay.balance });
    } finally { await unlock(env, user.login); }
  }

  if (path === '/predictions/bet' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const id = Number(body.id), option = Number(body.option), amount = Number(body.amount);
    if (!Number.isInteger(option) || option < 0 || option > 7 || !Number.isInteger(amount) || amount < limits.min || amount > limits.max) return json({ error: 'bad_bet', limits }, 400);
    if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
    try {
      const p = await env.DB.prepare('SELECT * FROM predictions WHERE id = ?').bind(id).first();
      if (!p || p.status !== 'open') return json({ error: 'prediction_closed' }, 409);
      if (option >= predOptions(p).length) return json({ error: 'bad_bet', limits }, 400);
      const mine = await env.DB.prepare('SELECT * FROM pred_entries WHERE pred_id = ? AND user = ?').bind(id, user.login).first();
      if (mine && mine.option !== option) return json({ error: 'other_side' }, 409);
      if (mine && mine.amount + amount > limits.max) return json({ error: 'bad_bet', limits }, 400);
      const balance = await getPoints(env, user.login);
      if (balance < amount) return json({ error: 'not_enough_points', balance }, 403);
      const debit = await addPoints(env, user.login, -amount);
      if (!debit.ok) return json({ error: 'points_error' }, 502);
      await env.DB.prepare('INSERT INTO pred_entries (pred_id, user, name, option, amount, ts) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(pred_id, user) DO UPDATE SET amount = amount + excluded.amount')
        .bind(id, user.login, user.name, option, amount, Date.now()).run();
      return json({ prediction: await currentPrediction(env, user, limits), balance: debit.balance });
    } finally { await unlock(env, user.login); }
  }

  if (path.startsWith('/crash/') && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
    try {
      let g = await getCrash(env, user.login);
      if (path === '/crash/start') {
        if (g) { const r = await crashState(env, user, g, limits); if (!r.done) return json({ error: 'game_active', crash: r }, 409); }
        const bet = Number(body.bet), auto = body.auto == null || body.auto === '' ? null : Math.floor(Number(body.auto) * 100) / 100;
        if (!Number.isInteger(bet) || bet < limits.min || bet > limits.max) return json({ error: 'bad_bet', limits }, 400);
        if (auto != null && !(auto >= 1.01 && auto <= CRASH_MAX)) return json({ error: 'bad_params' }, 400);
        const wagered = await wageredToday(env, user.login);
        if (limits.daily && wagered + bet > limits.daily) return json({ error: 'daily_limit', limits: { ...limits, wageredToday: wagered } }, 403);
        const balance = await getPoints(env, user.login);
        if (balance < bet) return json({ error: 'not_enough_points', balance }, 403);
        const debit = await addPoints(env, user.login, -bet);
        if (!debit.ok) return json({ error: 'points_error' }, 502);
        // Fair crash point: P(crash ≥ x) = 1/x
        const u = (randInt(0x100000000) + 0.5) / 0x100000000;
        const crash = Math.min(CRASH_MAX, Math.max(1, Math.floor(100 / (1 - u)) / 100));
        const start = Date.now() + CRASH_COUNTDOWN;
        const row = await env.DB.prepare('INSERT INTO bets (user, name, game, bet, payout, mult, detail, status, ts) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)')
          .bind(user.login, user.name, 'crash', bet, JSON.stringify({ auto }), 'active', Date.now()).run();
        g = { user: user.login, bet_id: row.meta.last_row_id, bet, crash, start, auto };
        await env.DB.prepare('INSERT INTO crash (user, bet_id, bet, crash, start, auto) VALUES (?, ?, ?, ?, ?, ?)').bind(g.user, g.bet_id, bet, crash, start, auto).run();
        return json({ crash: crashView(g, Date.now()), balance: debit.balance, wageredToday: wagered + bet });
      }
      if (!g) return json({ error: 'no_game' }, 404);
      if (path === '/crash/state') return json(await crashState(env, user, g, limits));
      if (path === '/crash/cashout') {
        const now = Date.now();
        const r = await crashState(env, user, g, limits, now);
        if (r.done) return json(r);                       // already crashed (or auto cashed out)
        if (now < g.start) return json({ error: 'not_started' }, 400);
        return json(await settleCrash(env, user, g, limits, crashMultAt(now - g.start)));
      }
      return json({ error: 'not_found' }, 404);
    } finally { await unlock(env, user.login); }
  }
  return null;
}

/* ---------- settings saved from the admin panel (cached for 10 s per Worker instance) ---------- */
let SETTINGS = { v: {}, at: 0 };
async function loadSettings(env, force) {
  if (!force && Date.now() - SETTINGS.at < 10000) return SETTINGS.v;
  const v = {};
  for (const r of (await env.DB.prepare('SELECT k, v FROM settings').all()).results) { try { v[r.k] = JSON.parse(r.v); } catch (e) {} }
  SETTINGS = { v, at: Date.now() };
  return v;
}
async function saveSetting(env, k, v, admin) {
  await env.DB.prepare('INSERT INTO settings (k, v, ts, by) VALUES (?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, ts = excluded.ts, by = excluded.by')
    .bind(k, JSON.stringify(v), Date.now(), admin.name).run();
  await loadSettings(env, true);
}
function logAdmin(env, admin, action, detail) {
  return env.DB.prepare('INSERT INTO admin_log (ts, admin, action, detail) VALUES (?, ?, ?, ?)')
    .bind(Date.now(), admin.name, action, String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)).run();
}
const GAME_IDS = ['coinflip', 'dice', 'plinko', 'mines', 'blackjack', 'crash'];
function applyGameSettings(limits, g) {
  limits.disabled = [];
  if (!g) return;
  if (Number.isInteger(g.min) && g.min > 0) limits.min = g.min;
  if (Number.isInteger(g.max) && g.max >= limits.min) limits.max = g.max;
  if (Array.isArray(g.disabled)) limits.disabled = g.disabled.filter(x => GAME_IDS.includes(x));
}
/* Blocks banned players and games turned off in the admin panel, before any points move. */
const GATED = { '/play': 'body', '/blackjack/deal': 'blackjack', '/mines/start': 'mines', '/crash/start': 'crash', '/predictions/bet': null, '/daily/claim': null, '/giveaway/enter': null, '/shop/redeem': null, '/slots/request': null };
async function playerGate(req, env, path, limits, user) {
  if (req.method !== 'POST' || !(path in GATED)) return null;
  if (await env.DB.prepare('SELECT 1 FROM bans WHERE user = ?').bind(user.login).first()) return { error: 'banned' };
  let game = GATED[path];
  if (game === 'body') game = (await req.clone().json().catch(() => ({}))).game;
  if (game && limits.disabled.includes(game)) return { error: 'game_disabled', game };
  return null;
}

/* ---------- giveaways ---------- */
async function currentGiveaway(env, user) {
  let g = await env.DB.prepare("SELECT * FROM giveaways WHERE COALESCE(hidden, 0) = 0 AND (status IN ('open', 'closed') OR (status = 'drawn' AND drawn > ?)) ORDER BY id DESC LIMIT 1")
    .bind(Date.now() - 3 * 864e5).first();
  if (!g) return null;
  if (g.status === 'drawn' && g.drawn > Date.now() - WHEEL_REVEAL_MS) { g.status = 'closed'; g.winner = null; g.winner_name = null; }   // the wheel is still spinning on stream
  if (g.status === 'open' && g.ends && Date.now() > g.ends) {          // entries close by themselves at the end time
    await env.DB.prepare("UPDATE giveaways SET status = 'closed', closed = ? WHERE id = ? AND status = 'open'").bind(g.ends, g.id).run();
    g.status = 'closed'; g.closed = g.ends;
  }
  const n = await env.DB.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(COALESCE(tickets, 1)), 0) AS t FROM giveaway_entries WHERE gid = ?').bind(g.id).first();
  const mine = user ? await env.DB.prepare('SELECT COALESCE(tickets, 1) AS t, COALESCE(spent, 0) AS s FROM giveaway_entries WHERE gid = ? AND user = ?').bind(g.id, user.login).first() : null;
  return { id: g.id, title: g.title, prize: g.prize, status: g.status, ends: g.ends, price: g.price || 0, entries: n ? n.c : 0, tickets: n ? n.t : 0,
           entered: !!mine, myTickets: mine ? mine.t : 0, mySpent: mine ? mine.s : 0,
           winner: g.status === 'drawn' ? g.winner_name : null, won: !!(user && g.status === 'drawn' && g.winner === user.login) };
}

/* Where a player's points went: games, predictions, giveaways, the StreamElements shop, daily reward, admins. */
async function playerSpending(env, login) {
  const [games, pending, gw, won, daily, adminRows, shop] = await Promise.all([
    env.DB.prepare("SELECT game, COUNT(*) AS bets, SUM(bet) AS spent, SUM(payout) AS back FROM bets WHERE user = ? AND status = 'ok' GROUP BY game ORDER BY spent DESC").bind(login).all(),
    env.DB.prepare('SELECT COALESCE(SUM(amount), 0) AS a FROM pred_entries WHERE user = ? AND paid = 0').bind(login).first(),
    env.DB.prepare('SELECT COUNT(*) AS entered, COALESCE(SUM(COALESCE(tickets, 1)), 0) AS tickets, COALESCE(SUM(COALESCE(spent, 0)), 0) AS spent, COALESCE(SUM(CASE WHEN refunded = 1 THEN spent ELSE 0 END), 0) AS refunded FROM giveaway_entries WHERE user = ?').bind(login).first(),
    env.DB.prepare("SELECT COUNT(*) AS c FROM giveaways WHERE winner = ? AND status = 'drawn'").bind(login).first(),
    env.DB.prepare('SELECT claims, total FROM daily WHERE user = ?').bind(login).first(),
    env.DB.prepare("SELECT detail FROM admin_log WHERE action = 'player.points' AND detail LIKE ?").bind('% to ' + login + '%').all(),
    shopRedemptions(env).catch(() => ({ ok: false, list: [] }))
  ]);
  let given = 0, taken = 0, moves = 0;
  for (const r of adminRows.results) {
    const m = /^([+-]?\d+) to ([a-z0-9_]+)/.exec(r.detail || '');
    if (!m || m[2] !== login) continue;
    const n = Number(m[1]); moves++; if (n > 0) given += n; else taken -= n;
  }
  const site = (await env.DB.prepare("SELECT item AS n, cost AS c FROM shop_redemptions WHERE user = ? AND status != 'refunded'").bind(login).all()).results;
  const mine = shop.list.filter(x => x.u === login).concat(site), items = {};
  for (const x of mine) { const k = items[x.n] || (items[x.n] = { name: x.n, count: 0, spent: 0 }); k.count++; k.spent += x.c; }
  return {
    games: games.results, predictionsOpen: pending ? pending.a : 0,
    giveaways: { entered: gw ? gw.entered : 0, tickets: gw ? gw.tickets : 0, spent: gw ? gw.spent : 0, refunded: gw ? gw.refunded : 0, won: won ? won.c : 0 },
    daily: { claims: daily ? daily.claims : 0, got: daily ? daily.total : 0 },
    admin: { given, taken, moves },
    shop: { ok: shop.ok, count: mine.length, spent: mine.reduce((a, x) => a + x.c, 0), items: Object.values(items).sort((a, b) => b.spent - a.spent), checked: shop.list.length }
  };
}
/* The channel's StreamElements store redemptions (last 1,000), cached (5 minutes by default). */
async function shopRedemptions(env, maxAgeMs) {
  const cached = await kvGet(env, 'se_redemptions');
  if (cached && (!maxAgeMs || Date.now() - (cached.at || 0) < maxAgeMs)) return cached;
  const id = await seChannel(env), H = { Authorization: 'Bearer ' + env.SE_JWT, Accept: 'application/json' };
  const costs = {};
  try {
    const it = await fetch(`${SE}/store/${id}/items`);
    if (it.ok) { const j = await it.json(); for (const x of (Array.isArray(j) ? j : (j.items || j.docs || []))) if (x && x._id) costs[x._id] = { name: x.name, cost: x.cost }; }
  } catch (e) {}
  const list = []; let ok = false;
  for (let page = 0; page < 10; page++) {
    const r = await fetch(`${SE}/store/${id}/redemptions?limit=100&offset=${page * 100}`, { headers: H });
    if (!r.ok) break;
    ok = true;
    const j = await r.json(), docs = Array.isArray(j) ? j : (j.docs || j.redemptions || []);
    for (const d of docs) {
      const itemId = d.item && typeof d.item === 'object' ? d.item._id : (d.item || d.itemId), meta = costs[itemId] || {};
      const who = d.redeemer && typeof d.redeemer === 'object' ? (d.redeemer.username || d.redeemer.name) : (d.username || d.redeemer);
      const cost = d.item && typeof d.item === 'object' && d.item.cost != null ? d.item.cost : (d.cost != null ? d.cost : meta.cost);
      list.push({ id: String(d._id || ''), u: String(who || '').toLowerCase(), n: (d.item && d.item.name) || meta.name || 'Item', c: Number(cost) || 0, t: Date.parse(d.createdAt) || 0 });
    }
    if (docs.length < 100) break;
  }
  const res = { ok, list, at: Date.now() };
  if (ok) await kvSet(env, 'se_redemptions', res, 5 * 60000);
  return res;
}

/* ---------- site shop helpers ---------- */
async function shopItems(env) {
  const cached = await kvGet(env, 'se_items');
  if (cached) return cached;
  const id = await seChannel(env);
  const r = await fetch(`${SE}/store/${id}/items`);
  if (!r.ok) throw stepErr('streamelements', 'Could not read the store (HTTP ' + r.status + ')');
  const j = await r.json();
  const items = (Array.isArray(j) ? j : (j.items || j.docs || [])).filter(i => i && i._id && i.enabled !== false).map(i => {
    const g = i.alert && i.alert.graphics, q = i.quantity || {};
    return {
      id: String(i._id), name: String(i.name || 'Item'), description: String(i.description || ''), cost: Math.max(0, Math.floor(Number(i.cost) || 0)),
      subs: !!i.subscriberOnly, featured: !!i.featured,
      thumb: typeof i.thumbnail === 'string' && i.thumbnail ? i.thumbnail : (g && g.type !== 'video' && typeof g.src === 'string' ? g.src : ''),
      total: typeof q.total === 'number' ? q.total : -1, current: typeof q.current === 'number' ? q.current : null, updated: Date.parse(i.updatedAt) || 0,
      input: (Array.isArray(i.userInput) ? i.userInput : []).map(f => String(typeof f === 'object' && f ? (f.name || f.label || f.title || 'Info') : f)).filter(Boolean).slice(0, 3)
    };
  });
  await kvSet(env, 'se_items', items, 60000);
  return items;
}
/* Stock left for limited items: StreamElements' count, minus what was redeemed on the site since the item was last edited there. */
async function itemLeft(env, it) {
  if (!(it.total >= 0)) return null;
  const base = it.current != null ? it.current : it.total;
  const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM shop_redemptions WHERE item_id = ? AND status != 'refunded' AND ts > ?").bind(it.id, it.updated || 0).first();
  return Math.max(0, base - (used ? used.c : 0));
}
async function pointsName(env) {
  let n = await kvGet(env, 'se_points_name');
  if (n) return n;
  try { const r = await fetch(`${SE}/loyalty/${await seChannel(env)}`); if (r.ok) { const d = await r.json(); n = (d.loyalty && d.loyalty.name) || d.name; } } catch (e) {}
  n = n || 'points';
  await kvSet(env, 'se_points_name', n, 3600e3);
  return n;
}
function newRef() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return 'R-' + Array.from(b, x => abc[x % abc.length]).join('');
}
/* Giveaway wheel on the stream (OBS overlay): every player is a slice (bigger with more tickets) and it stops on the winner,
   who was already picked at random by the draw. The site waits WHEEL_REVEAL_MS before showing the winner, so it doesn't spoil the spin. */
const WHEEL_REVEAL_MS = 20000, WHEEL_MAX = 150;
async function wheelAlert(env, g, pool, w) {
  let list = pool.filter(x => x.user !== w.user);
  for (let i = list.length - 1; i > 0; i--) { const j = randInt(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  const total = list.length + 1;
  list = list.slice(0, WHEEL_MAX - 1).map(x => [x.name || x.user, x.tickets || 1]);
  list.push([w.name || w.user, w.tickets || 1]);
  await env.DB.prepare('INSERT INTO alerts (type, data, ts) VALUES (?, ?, ?)')
    .bind('wheel', JSON.stringify({ title: g.title, prize: g.prize || '', winner: w.name || w.user, names: list, total, paid: !!g.price }), Date.now()).run();
}
const WHEEL_TEST_NAMES = ['LuckyLuke', 'spinqueen', 'BonusBoy', 'reelmaster', 'gatesfan', 'mrwild', 'xTiago', 'RoozyTV', 'maxwin_pt', 'scatterking', 'barroteiro', 'NoLimitNuno', 'wildjoana', 'tumble_tom', 'megaways', 'ritaspins'];

const SHOP_CHAT_DEFAULT = '🎉 {user} redeemed {item} for {cost} {points}!';
/* "x redeemed y" in the Twitch chat, through the StreamElements bot (on unless turned off in the admin panel). */
async function shopChat(env, user, it, points) {
  const st = SETTINGS.v.shop || {};
  if (st.chat === false) return;
  const msg = String(st.chatText || SHOP_CHAT_DEFAULT).replace(/\{user\}/g, user).replace(/\{item\}/g, it.name).replace(/\{cost\}/g, it.cost.toLocaleString('en-US')).replace(/\{points\}/g, points).slice(0, 450);
  await fetch(`${SE}/bot/${await seChannel(env)}/say`, { method: 'POST', headers: { Authorization: 'Bearer ' + env.SE_JWT, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ message: msg }) });
}

/* Short number for a shop redemption, e.g. R-7F3A2C (from the StreamElements id). */
function redemptionRef(x) {
  const src = x.id ? x.id.replace(/[^a-z0-9]/gi, '') : (x.t || 0).toString(36);
  return 'R-' + src.slice(-6).toUpperCase();
}

/* Cancelled paid giveaway: give the points back, 20 players per call (the admin panel repeats until 0 are left). */
async function refundGiveaway(env, gid) {
  const rows = (await env.DB.prepare('SELECT user, spent FROM giveaway_entries WHERE gid = ? AND COALESCE(spent, 0) > 0 AND COALESCE(refunded, 0) = 0 LIMIT 20').bind(gid).all()).results;
  let paid = 0, failed = 0;
  for (const r of rows) {
    const ok = (await addPoints(env, r.user, r.spent)).ok;
    if (ok) { await env.DB.prepare('UPDATE giveaway_entries SET refunded = 1 WHERE gid = ? AND user = ?').bind(gid, r.user).run(); paid++; } else failed++;
  }
  const left = await env.DB.prepare('SELECT COUNT(*) AS c FROM giveaway_entries WHERE gid = ? AND COALESCE(spent, 0) > 0 AND COALESCE(refunded, 0) = 0').bind(gid).first();
  return { refunded: paid, failed, remaining: left ? left.c : 0 };
}

/* ---------- admin panel: daily reward, games, players, giveaways, site settings, log ---------- */
const SOCIALS_PATH = 'data/socials.json';
const SOCIAL_NETWORKS = ['twitch', 'youtube', 'instagram', 'discord', 'tiktok', 'x', 'telegram', 'kick'];
const BANNER_STYLES = ['gold', 'red', 'purple', 'green'];
const LOGIN_RE = /^[a-z0-9_]{2,25}$/;
function randomKey() { const b = new Uint8Array(12); crypto.getRandomValues(b); return Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); }
async function overlayKey(env, admin) {
  if (SETTINGS.v.overlay && SETTINGS.v.overlay.key) return SETTINGS.v.overlay.key;
  await saveSetting(env, 'overlay', { key: randomKey() }, admin);
  return SETTINGS.v.overlay.key;
}
const nInt = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
async function handleAdminExtras(req, env, path, json, limits, admin, body) {
  const q = new URL(req.url).searchParams;

  /* daily reward */
  if (path === '/admin/daily' && req.method === 'GET') {
    const day = lisbonDay(Date.now()), since = shiftDay(day, -29);
    const [series, streaks, best, totals] = await Promise.all([
      env.DB.prepare('SELECT day, COUNT(*) AS claims, SUM(amount) AS points FROM daily_log WHERE day >= ? GROUP BY day ORDER BY day').bind(since).all(),
      env.DB.prepare('SELECT user, name, streak, last_day FROM daily WHERE last_day >= ? ORDER BY streak DESC, last_day DESC LIMIT 10').bind(shiftDay(day, -1)).all(),
      env.DB.prepare('SELECT user, name, best, total FROM daily ORDER BY best DESC, total DESC LIMIT 10').all(),
      env.DB.prepare('SELECT COUNT(*) AS players, SUM(total) AS points, SUM(claims) AS claims FROM daily').first()
    ]);
    const step = parseInt(env.DAILY_STREAK_STEP, 10);
    return json({ rule: dailyRule(env), saved: SETTINGS.v.daily || null, defaults: { base: int(env.DAILY_BONUS, 100), step: Number.isFinite(step) && step >= 0 ? step : 10, max: int(env.DAILY_MAX, 300) },
                  today: day, series: series.results, streaks: streaks.results, best: best.results, totals: totals || {} });
  }
  if (path === '/admin/daily/save' && req.method === 'POST') {
    if (body.reset) { await env.DB.prepare("DELETE FROM settings WHERE k = 'daily'").run(); await loadSettings(env, true); await logAdmin(env, admin, 'daily.reset', 'back to the Worker defaults'); return json({ ok: true, rule: dailyRule(env) }); }
    const base = nInt(body.base, 1, 100000), step = nInt(body.step, 0, 100000), max = nInt(body.max, 0, 10000000);
    if (base == null || step == null || max == null || (max && max < base)) return json({ error: 'bad_request' }, 400);
    await saveSetting(env, 'daily', { base, step, max }, admin);
    await logAdmin(env, admin, 'daily.save', 'day 1: ' + base + ', +' + step + ' per day, max ' + (max || 'none'));
    return json({ ok: true, rule: dailyRule(env) });
  }

  /* games: stats and settings */
  if (path === '/admin/games' && req.method === 'GET') {
    const since30 = Date.now() - 30 * 864e5, since7 = Date.now() - 7 * 864e5;
    const [daily, by7, by30, wins, players, active] = await Promise.all([
      env.DB.prepare("SELECT date(ts / 1000, 'unixepoch') AS day, COUNT(*) AS bets, SUM(bet) AS wagered, SUM(payout) AS paid, COUNT(DISTINCT user) AS players FROM bets WHERE status = 'ok' AND ts > ? GROUP BY day ORDER BY day").bind(since30).all(),
      env.DB.prepare("SELECT game, COUNT(*) AS bets, SUM(bet) AS wagered, SUM(payout) AS paid FROM bets WHERE status = 'ok' AND ts > ? GROUP BY game ORDER BY wagered DESC").bind(since7).all(),
      env.DB.prepare("SELECT game, COUNT(*) AS bets, SUM(bet) AS wagered, SUM(payout) AS paid FROM bets WHERE status = 'ok' AND ts > ? GROUP BY game ORDER BY wagered DESC").bind(since30).all(),
      env.DB.prepare("SELECT user, name, game, bet, payout, mult, ts FROM bets WHERE status = 'ok' AND ts > ? AND payout > bet ORDER BY (payout - bet) DESC LIMIT 10").bind(since7).all(),
      env.DB.prepare("SELECT user, name, COUNT(*) AS bets, SUM(bet) AS wagered, SUM(payout) AS paid FROM bets WHERE status = 'ok' AND ts > ? GROUP BY user ORDER BY wagered DESC LIMIT 10").bind(since7).all(),
      env.DB.prepare("SELECT COUNT(*) AS c FROM bets WHERE status NOT IN ('ok', 'active')").first()
    ]);
    return json({ settings: SETTINGS.v.games || null, limits, games: GAME_IDS, defaults: { min: int(env.MIN_BET, 10), max: int(env.MAX_BET, 5000) },
                  daily: daily.results, by7: by7.results, by30: by30.results, wins: wins.results, players: players.results, problems: active ? active.c : 0 });
  }
  if (path === '/admin/games/save' && req.method === 'POST') {
    const min = nInt(body.min, 1, 10000000), max = nInt(body.max, 1, 10000000);
    const disabled = Array.isArray(body.disabled) ? body.disabled.filter(x => GAME_IDS.includes(x)) : [];
    if (min == null || max == null || max < min) return json({ error: 'bad_request' }, 400);
    await saveSetting(env, 'games', { min, max, disabled }, admin);
    await logAdmin(env, admin, 'games.save', 'bets ' + min + '–' + max + (disabled.length ? ', off: ' + disabled.join(', ') : ', all games on'));
    return json({ ok: true });
  }

  /* players */
  if (path === '/admin/players' && req.method === 'GET') {
    const term = String(q.get('q') || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 25);
    const rows = term
      ? (await env.DB.prepare("SELECT user, MAX(name) AS name, MAX(ts) AS last FROM (SELECT user, name, ts FROM bets WHERE user LIKE ? UNION ALL SELECT user, name, 0 AS ts FROM daily WHERE user LIKE ? UNION ALL SELECT user, user AS name, ts FROM bans WHERE user LIKE ?) GROUP BY user ORDER BY last DESC LIMIT 25")
          .bind(term + '%', term + '%', term + '%').all()).results
      : (await env.DB.prepare('SELECT user, MAX(name) AS name, MAX(ts) AS last, COUNT(*) AS bets FROM bets GROUP BY user ORDER BY last DESC LIMIT 25').all()).results;
    const bans = (await env.DB.prepare('SELECT user FROM bans').all()).results.map(r => r.user);
    return json({ players: rows.map(r => ({ ...r, banned: bans.includes(r.user) })), bans: bans.length });
  }
  if (path === '/admin/player' && req.method === 'GET') {
    const login = String(q.get('login') || '').toLowerCase();
    if (!LOGIN_RE.test(login)) return json({ error: 'bad_request' }, 400);
    const [points, ban, daily, totals, history, name] = await Promise.all([
      getPoints(env, login).catch(() => null),
      env.DB.prepare('SELECT reason, ts, by FROM bans WHERE user = ?').bind(login).first(),
      env.DB.prepare('SELECT streak, best, total, claims, last_day FROM daily WHERE user = ?').bind(login).first(),
      env.DB.prepare("SELECT COUNT(*) AS bets, SUM(bet) AS wagered, SUM(payout) AS paid FROM bets WHERE user = ? AND status = 'ok'").bind(login).first(),
      env.DB.prepare("SELECT game, bet, payout, mult, status, ts FROM bets WHERE user = ? ORDER BY id DESC LIMIT 30").bind(login).all(),
      env.DB.prepare('SELECT name FROM bets WHERE user = ? UNION SELECT name FROM daily WHERE user = ? LIMIT 1').bind(login, login).first()
    ]);
    return json({ login, name: name ? name.name : login, points, banned: ban || null, daily: daily || null, totals: totals || {}, history: history.results,
                  spending: await playerSpending(env, login) });
  }
  if (path === '/admin/player/points' && req.method === 'POST') {
    const login = String(body.login || '').toLowerCase(), amount = nInt(body.amount, -10000000, 10000000), reason = String(body.reason || '').trim().slice(0, 120);
    if (!LOGIN_RE.test(login) || !amount) return json({ error: 'bad_request' }, 400);
    if (amount < 0 && (await getPoints(env, login)) < -amount) return json({ error: 'not_enough_points' }, 409);
    const r = await addPoints(env, login, amount);
    if (!r.ok) return json({ error: 'points_error' }, 502);
    await logAdmin(env, admin, 'player.points', (amount > 0 ? '+' : '') + amount + ' to ' + login + (reason ? ' — ' + reason : ''));
    return json({ ok: true, balance: r.balance });
  }
  if ((path === '/admin/player/ban' || path === '/admin/player/unban') && req.method === 'POST') {
    const login = String(body.login || '').toLowerCase(), reason = String(body.reason || '').trim().slice(0, 120);
    if (!LOGIN_RE.test(login)) return json({ error: 'bad_request' }, 400);
    if (path.endsWith('/ban')) await env.DB.prepare('INSERT OR REPLACE INTO bans (user, reason, ts, by) VALUES (?, ?, ?, ?)').bind(login, reason, Date.now(), admin.name).run();
    else await env.DB.prepare('DELETE FROM bans WHERE user = ?').bind(login).run();
    await logAdmin(env, admin, path.endsWith('/ban') ? 'player.ban' : 'player.unban', login + (reason ? ' — ' + reason : ''));
    return json({ ok: true });
  }

  /* giveaways */
  if (path === '/admin/giveaways' && req.method === 'GET') {
    await currentGiveaway(env, null);            // closes one whose end time passed
    const list = (await env.DB.prepare('SELECT g.*, (SELECT COUNT(*) FROM giveaway_entries e WHERE e.gid = g.id) AS entries, (SELECT COALESCE(SUM(COALESCE(e.tickets, 1)), 0) FROM giveaway_entries e WHERE e.gid = g.id) AS tickets, (SELECT COALESCE(SUM(COALESCE(e.spent, 0)), 0) FROM giveaway_entries e WHERE e.gid = g.id) AS collected, (SELECT COUNT(*) FROM giveaway_entries e WHERE e.gid = g.id AND COALESCE(e.spent, 0) > 0 AND COALESCE(e.refunded, 0) = 0) AS unrefunded FROM giveaways g ORDER BY id DESC LIMIT 15').all()).results;
    return json({ giveaways: list });
  }
  if (path === '/admin/giveaways/entries' && req.method === 'GET') {
    const id = nInt(q.get('id'), 1, 1e12);
    return json({ entries: (await env.DB.prepare('SELECT user, name, ts, COALESCE(tickets, 1) AS tickets, COALESCE(spent, 0) AS spent FROM giveaway_entries WHERE gid = ? ORDER BY tickets DESC, ts LIMIT 2000').bind(id).all()).results });
  }
  if (path === '/admin/giveaways/create' && req.method === 'POST') {
    const title = String(body.title || '').trim().slice(0, 100), prize = String(body.prize || '').trim().slice(0, 100);
    const minutes = body.minutes ? nInt(body.minutes, 1, 60 * 24 * 60) : 0;
    const price = body.price ? nInt(body.price, 1, 10000000) : 0;
    if (!title || minutes == null || price == null) return json({ error: 'bad_request' }, 400);
    if (await env.DB.prepare("SELECT 1 FROM giveaways WHERE status IN ('open', 'closed') AND COALESCE(hidden, 0) = 0").first()) return json({ error: 'one_at_a_time' }, 409);
    await env.DB.prepare("INSERT INTO giveaways (title, prize, status, created, ends, price) VALUES (?, ?, 'open', ?, ?, ?)").bind(title, prize, Date.now(), minutes ? Date.now() + minutes * 60000 : null, price).run();
    await logAdmin(env, admin, 'giveaway.create', title + (prize ? ' — ' + prize : '') + (minutes ? ' (' + minutes + ' min)' : '') + (price ? ', ' + price + ' points per ticket' : ', free'));
    return json({ ok: true });
  }
  if (path.startsWith('/admin/giveaways/') && req.method === 'POST') {
    const g = await env.DB.prepare('SELECT * FROM giveaways WHERE id = ?').bind(nInt(body.id, 1, 1e12)).first();
    if (!g) return json({ error: 'not_found' }, 404);
    if (path === '/admin/giveaways/close') {
      if (g.status !== 'open') return json({ error: 'not_open' }, 409);
      await env.DB.prepare("UPDATE giveaways SET status = 'closed', closed = ? WHERE id = ?").bind(Date.now(), g.id).run();
      await logAdmin(env, admin, 'giveaway.close', g.title);
      return json({ ok: true });
    }
    if (path === '/admin/giveaways/draw') {
      if (g.status === 'cancelled') return json({ error: 'cancelled' }, 409);
      // banned players and the previous winner (on a re-draw) can't win
      const pool = (await env.DB.prepare('SELECT user, name, COALESCE(tickets, 1) AS tickets FROM giveaway_entries WHERE gid = ? AND user NOT IN (SELECT user FROM bans) AND user IS NOT ?').bind(g.id, g.winner).all()).results;
      if (!pool.length) return json({ error: 'no_entries' }, 409);
      // every ticket is one chance: pick a random ticket, its owner wins
      let r = randInt(pool.reduce((a, x) => a + x.tickets, 0)), w = pool[0];
      for (const x of pool) { if (r < x.tickets) { w = x; break; } r -= x.tickets; }
      await env.DB.prepare("UPDATE giveaways SET status = 'drawn', winner = ?, winner_name = ?, drawn = ?, closed = COALESCE(closed, ?) WHERE id = ?").bind(w.user, w.name, Date.now(), Date.now(), g.id).run();
      await logAdmin(env, admin, g.winner ? 'giveaway.redraw' : 'giveaway.draw', g.title + ': ' + w.name + ' won (' + pool.length + ' in the draw)');
      await wheelAlert(env, g, pool, w);
      await discord(env, 'giveaways', { embeds: [{ title: '🏆 ' + g.title + ': ' + w.name + ' won', description: (g.prize ? 'Prize: ' + g.prize + '\n' : '') + pool.length + ' players in the draw' + (g.winner ? ' (re-draw)' : '') + '. twitch.tv/' + w.user, color: 0xffb648 }] });
      return json({ ok: true, winner: w, pool: pool.length, reveal: WHEEL_REVEAL_MS });
    }
    if (path === '/admin/giveaways/wheel') {
      if (g.status !== 'drawn') return json({ error: 'not_drawn' }, 409);
      const pool = (await env.DB.prepare('SELECT user, name, COALESCE(tickets, 1) AS tickets FROM giveaway_entries WHERE gid = ? AND user NOT IN (SELECT user FROM bans)').bind(g.id).all()).results;
      await wheelAlert(env, g, pool, { user: g.winner, name: g.winner_name, tickets: 1 });
      return json({ ok: true });
    }
    if (path === '/admin/giveaways/hide') {
      const hidden = body.hidden === false ? 0 : 1;
      await env.DB.prepare('UPDATE giveaways SET hidden = ? WHERE id = ?').bind(hidden, g.id).run();
      await logAdmin(env, admin, hidden ? 'giveaway.hide' : 'giveaway.show', g.title);
      return json({ ok: true });
    }
    if (path === '/admin/giveaways/cancel') {
      if (g.status === 'drawn') return json({ error: 'already_drawn' }, 409);
      await env.DB.prepare("UPDATE giveaways SET status = 'cancelled', closed = COALESCE(closed, ?) WHERE id = ?").bind(Date.now(), g.id).run();
      await logAdmin(env, admin, 'giveaway.cancel', g.title + (g.price ? ' (points refunded)' : ''));
      return json({ ok: true, ...(await refundGiveaway(env, g.id)) });
    }
    if (path === '/admin/giveaways/refund') {
      if (g.status !== 'cancelled') return json({ error: 'not_cancelled' }, 409);
      return json({ ok: true, ...(await refundGiveaway(env, g.id)) });
    }
  }

  /* shop: redemptions made on the site, chat message, OBS overlay */
  if (path === '/admin/shop' && req.method === 'GET') {
    const status = q.get('status') || 'pending';
    const rows = (await (status === 'all'
      ? env.DB.prepare('SELECT * FROM shop_redemptions ORDER BY id DESC LIMIT 150')
      : env.DB.prepare('SELECT * FROM shop_redemptions WHERE status = ? ORDER BY id DESC LIMIT 150').bind(status)).all()).results;
    const counts = (await env.DB.prepare('SELECT status, COUNT(*) AS c FROM shop_redemptions GROUP BY status').all()).results;
    const st = SETTINGS.v.shop || {};
    return json({ redemptions: rows.map(r => ({ ...r, input: r.input ? JSON.parse(r.input) : null })), counts,
                  settings: { chat: st.chat !== false, chatText: st.chatText || SHOP_CHAT_DEFAULT, chatDefault: SHOP_CHAT_DEFAULT },
                  overlayKey: await overlayKey(env, admin), points: await pointsName(env) });
  }
  if ((path === '/admin/shop/done' || path === '/admin/shop/undo' || path === '/admin/shop/refund') && req.method === 'POST') {
    const r = await env.DB.prepare('SELECT * FROM shop_redemptions WHERE id = ?').bind(nInt(body.id, 1, 1e12)).first();
    if (!r) return json({ error: 'not_found' }, 404);
    if (r.status === 'refunded') return json({ error: 'already_refunded' }, 409);
    if (path.endsWith('/refund')) {
      const back = await addPoints(env, r.user, r.cost);
      if (!back.ok) return json({ error: 'points_error' }, 502);
      await env.DB.prepare("UPDATE shop_redemptions SET status = 'refunded', done_ts = ?, done_by = ? WHERE id = ?").bind(Date.now(), admin.name, r.id).run();
      await logAdmin(env, admin, 'shop.refund', r.ref + ' — ' + r.item + ' (' + r.cost + ' back to ' + r.user + ')');
    } else {
      const done = path.endsWith('/done');
      await env.DB.prepare('UPDATE shop_redemptions SET status = ?, done_ts = ?, done_by = ? WHERE id = ?').bind(done ? 'done' : 'pending', done ? Date.now() : null, done ? admin.name : null, r.id).run();
      await logAdmin(env, admin, done ? 'shop.done' : 'shop.undo', r.ref + ' — ' + r.item + ' for ' + r.user);
    }
    return json({ ok: true });
  }
  if (path === '/admin/shop/settings' && req.method === 'POST') {
    const chatText = String(body.chatText || '').trim().slice(0, 300) || SHOP_CHAT_DEFAULT;
    await saveSetting(env, 'shop', { chat: !!body.chat, chatText }, admin);
    await logAdmin(env, admin, 'shop.settings', (body.chat ? 'chat message on: ' : 'chat message off') + (body.chat ? chatText : ''));
    return json({ ok: true });
  }
  if (path === '/admin/overlay/test' && req.method === 'POST') {
    if (body.type === 'wheel') {
      const names = WHEEL_TEST_NAMES.map((n, i) => [n, 1 + (i % 4 === 0 ? 3 : 0)]), win = names[randInt(names.length)][0];
      await env.DB.prepare('INSERT INTO alerts (type, data, ts) VALUES (?, ?, ?)').bind('wheel', JSON.stringify({ title: 'Test giveaway', prize: 'Nothing, just a test', winner: win, names, total: names.length, test: true }), Date.now()).run();
      return json({ ok: true });
    }
    await env.DB.prepare('INSERT INTO alerts (type, data, ts) VALUES (?, ?, ?)').bind('redeem', JSON.stringify({ user: admin.name, item: 'Test alert', cost: 1000, image: '', points: await pointsName(env), test: true }), Date.now()).run();
    return json({ ok: true });
  }
  if (path === '/admin/overlay/newkey' && req.method === 'POST') {
    await saveSetting(env, 'overlay', { key: randomKey() }, admin);
    await logAdmin(env, admin, 'overlay.newkey', 'the old OBS link stops working');
    return json({ ok: true, key: SETTINGS.v.overlay.key });
  }

  /* site: banner, theme, socials */
  if (path === '/admin/site' && req.method === 'GET') {
    return json({ banner: SETTINGS.v.banner || { on: false, text: '', link: '', linkText: '', style: 'gold' }, theme: SETTINGS.v.theme || 'auto', styles: BANNER_STYLES });
  }
  if (path === '/admin/site/banner' && req.method === 'POST') {
    const text = String(body.text || '').trim().slice(0, 160), link = String(body.link || '').trim().slice(0, 300), linkText = String(body.linkText || '').trim().slice(0, 30);
    const style = BANNER_STYLES.includes(body.style) ? body.style : 'gold', on = !!body.on;
    if (on && !text) return json({ error: 'bad_request', detail: 'Write the banner text' }, 400);
    if (link && !/^(https:\/\/|\/)/.test(link)) return json({ error: 'bad_request', detail: 'The link must start with https:// or /' }, 400);
    await saveSetting(env, 'banner', { on, text, link, linkText, style, id: Date.now().toString(36) }, admin);
    await logAdmin(env, admin, on ? 'banner.on' : 'banner.off', text);
    return json({ ok: true });
  }
  if (path === '/admin/site/theme' && req.method === 'POST') {
    const theme = ['auto', 'xmas', 'normal'].includes(body.theme) ? body.theme : null;
    if (!theme) return json({ error: 'bad_request' }, 400);
    await saveSetting(env, 'theme', theme, admin);
    await logAdmin(env, admin, 'theme', theme);
    return json({ ok: true });
  }
  if (path === '/admin/socials' && req.method === 'GET') {
    const f = await gh(env, 'GET', SOCIALS_PATH);
    if (f.status === 404) return json({ sha: null, data: { socials: [] } });
    if (!f.ok) return json({ error: 'github', status: f.status }, 502);
    const d = await f.json();
    return json({ sha: d.sha, data: JSON.parse(b64decode(d.content)) });
  }
  if (path === '/admin/socials/save' && req.method === 'POST') {
    const list = Array.isArray(body.socials) ? body.socials.slice(0, 12) : [];
    const socials = [];
    for (const x of list) {
      const network = SOCIAL_NETWORKS.includes(x.network) ? x.network : null, url = String(x.url || '').trim();
      if (!network) return json({ error: 'invalid', detail: 'Unknown network' }, 400);
      if (!/^https:\/\/[^\s"'<>]+$/.test(url)) return json({ error: 'invalid', detail: network + ': the link must start with https://' }, 400);
      socials.push({ network, url, handle: String(x.handle || '').trim().slice(0, 60), desc: String(x.desc || '').trim().slice(0, 140), on: x.on !== false });
    }
    const r = await gh(env, 'PUT', SOCIALS_PATH, { message: 'Update socials (admin: ' + admin.name + ')', content: b64encode(JSON.stringify({ socials }, null, 2) + '\n'), ...(body.sha ? { sha: body.sha } : {}) });
    if (r.status === 409 || r.status === 422) return json({ error: 'conflict' }, 409);
    if (!r.ok) return json({ error: 'github', status: r.status }, 502);
    await logAdmin(env, admin, 'socials.save', socials.filter(x => x.on).map(x => x.network).join(', '));
    return json({ ok: true, sha: (await r.json()).content.sha });
  }

  /* log */
  if (path === '/admin/log' && req.method === 'GET') {
    return json({ log: (await env.DB.prepare('SELECT ts, admin, action, detail FROM admin_log ORDER BY id DESC LIMIT 200').all()).results });
  }
  return null;
}

/* ---------- daily reward helpers ---------- */
function dailyRule(env) {
  const step = parseInt(env.DAILY_STREAK_STEP, 10);
  const r = { base: int(env.DAILY_BONUS, 100), step: Number.isFinite(step) && step >= 0 ? step : 10, max: int(env.DAILY_MAX, 300) };
  const s = SETTINGS.v.daily;                      // values saved in the admin panel win
  if (s) { if (s.base > 0) r.base = s.base; if (s.step >= 0) r.step = s.step; if (s.max >= 0) r.max = s.max; }
  return r;
}
function dailyAmount(env, streak) {                 // day 1 = base, then +step for every day in a row
  const r = dailyRule(env), a = r.base + r.step * (Math.max(1, streak) - 1);
  return r.max ? Math.min(r.max, a) : a;
}
const lisbonFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' });
function lisbonDay(ms) { return lisbonFmt.format(new Date(ms)); }                       // "YYYY-MM-DD" in Portugal
function shiftDay(day, n) { return new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
function nextLisbonMidnight(now) {
  const tomorrow = shiftDay(lisbonDay(now), 1), base = Date.parse(tomorrow + 'T00:00:00Z');
  for (const off of [0, 36e5, 72e5]) { const t = base - off; if (lisbonDay(t) === tomorrow && lisbonDay(t - 1) !== tomorrow) return t; }
  return base;
}
function dailyView(env, row) {
  const now = Date.now(), day = lisbonDay(now);
  const claimedToday = !!row && row.last_day === day;
  const alive = !!row && (claimedToday || row.last_day === shiftDay(day, -1));   // streak still going?
  const streak = alive ? row.streak : 0;
  // amount of the next claim: today's if not claimed yet, otherwise tomorrow's (if the streak goes on)
  return { amount: dailyAmount(env, streak + 1), rule: dailyRule(env), available: !claimedToday, streak, best: row ? row.best : 0,
           nextAt: nextLisbonMidnight(now), now };
}

/* ---------- predictions ---------- */
async function currentPrediction(env, user, limits) {
  let p = await env.DB.prepare("SELECT * FROM predictions WHERE status IN ('open', 'locked') ORDER BY id DESC LIMIT 1").first();
  if (!p) p = await env.DB.prepare("SELECT * FROM predictions WHERE status IN ('resolved', 'cancelled') AND closed > ? ORDER BY id DESC LIMIT 1").bind(Date.now() - 3 * 864e5).first();
  if (!p) return null;
  const s = await env.DB.prepare('SELECT option, COUNT(*) AS c, SUM(amount) AS a FROM pred_entries WHERE pred_id = ? GROUP BY option').bind(p.id).all();
  const options = predOptions(p), pools = options.map(() => 0), counts = options.map(() => 0);
  for (const r of s.results) { pools[r.option] = r.a; counts[r.option] = r.c; }
  let mine = null;
  if (user && user.login && user.type !== 'admin') {
    const m = await env.DB.prepare('SELECT option, amount, payout, paid FROM pred_entries WHERE pred_id = ? AND user = ?').bind(p.id, user.login).first();
    if (m) mine = m;
  }
  return { id: p.id, title: p.title, options, kind: p.kind || 'prediction', status: p.status, winner: p.winner, pools, counts, mine, created: p.created };
}
/* Pays (or refunds) up to 20 entries per call; the admin panel calls again until none are left. */
async function payPrediction(env, pid) {
  const p = await env.DB.prepare('SELECT * FROM predictions WHERE id = ?').bind(pid).first();
  if (!p || (p.status !== 'resolved' && p.status !== 'cancelled')) return { error: 'not_closed' };
  const s = await env.DB.prepare('SELECT option, SUM(amount) AS a FROM pred_entries WHERE pred_id = ? GROUP BY option').bind(pid).all();
  const opts = predOptions(p), pools = opts.map(() => 0); for (const r of s.results) pools[r.option] = r.a;
  const total = pools.reduce((a, x) => a + x, 0), refund = p.status === 'cancelled' || !pools[p.winner];
  const batch = (await env.DB.prepare('SELECT * FROM pred_entries WHERE pred_id = ? AND paid = 0 LIMIT 20').bind(pid).all()).results;
  let failed = 0;
  for (const e of batch) {
    const payout = refund ? e.amount : e.option === p.winner ? payFor(e.amount, total / pools[p.winner]) : 0;
    if (payout > 0) { const c = await addPoints(env, e.user, payout); if (!c.ok) { failed++; continue; } }
    await env.DB.batch([
      env.DB.prepare('UPDATE pred_entries SET paid = 1, payout = ? WHERE pred_id = ? AND user = ?').bind(payout, pid, e.user),
      env.DB.prepare("INSERT INTO bets (user, name, game, bet, payout, mult, detail, status, ts) VALUES (?, ?, 'prediction', ?, ?, ?, ?, 'ok', ?)")
        .bind(e.user, e.name, e.amount, payout, round4(payout / e.amount), JSON.stringify({ title: p.title, pick: opts[e.option], outcome: refund ? 'refund' : e.option === p.winner ? 'won' : 'lost' }), Date.now())
    ]);
  }
  const left = await env.DB.prepare('SELECT COUNT(*) AS c FROM pred_entries WHERE pred_id = ? AND paid = 0').bind(pid).first();
  return { ok: true, paid: batch.length - failed, failed, remaining: left.c };
}

/* ---------- crash ---------- */
function crashMultAt(ms) { return ms <= 0 ? 1 : Math.floor(Math.exp(CRASH_K * ms) * 100) / 100; }
function crashTimeFor(mult) { return Math.log(mult) / CRASH_K; }
function crashView(g, now) { return { bet: g.bet, auto: g.auto, startsIn: Math.max(0, g.start - now), elapsed: Math.max(0, now - g.start), k: CRASH_K }; }
async function getCrash(env, login) {
  const r = await env.DB.prepare('SELECT * FROM crash WHERE user = ?').bind(login).first();
  return r ? { user: r.user, bet_id: r.bet_id, bet: r.bet, crash: r.crash, start: r.start, auto: r.auto } : null;
}
/* Works out where a round is now: still flying, auto-cashed or crashed (settling it when it ended). */
async function crashState(env, user, g, limits, now) {
  now = now || Date.now();
  const t = now - g.start;
  // Auto cash-out wins when the round reaches it (a tie with the crash point counts as reached, which keeps the odds exactly fair).
  if (g.auto && g.auto <= g.crash && t >= crashTimeFor(g.auto)) return settleCrash(env, user, g, limits, g.auto);
  if (t >= crashTimeFor(g.crash)) return settleCrash(env, user, g, limits, null);
  return { done: false, crash: crashView(g, now), mult: crashMultAt(t) };
}
async function settleCrash(env, user, g, limits, cashedAt) {
  const payout = cashedAt ? Math.min(payFor(g.bet, cashedAt), limits.maxWin) : 0;
  let status = 'ok', balance = null;
  if (payout > 0) {
    let c = await addPoints(env, user.login, payout);
    if (!c.ok) c = await addPoints(env, user.login, payout);
    if (c.ok) balance = c.balance; else status = 'payout_failed';
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE bets SET payout = ?, mult = ?, detail = ?, status = ?, ts = ? WHERE id = ?').bind(payout, cashedAt || 0, JSON.stringify({ crash: g.crash, cashout: cashedAt, auto: g.auto }), status, Date.now(), g.bet_id),
    env.DB.prepare('DELETE FROM crash WHERE user = ?').bind(g.user)
  ]);
  if (status !== 'ok') return { done: true, error: 'payout_failed', payout };
  return { done: true, crashPoint: g.crash, cashedAt, payout, profit: payout - g.bet, bet: g.bet, balance };
}

/* ---------- Twitch app token (for the LIVE check) ---------- */
function liveClientId(env) { return env.TWITCH_LIVE_CLIENT_ID || env.TWITCH_CLIENT_ID; }
async function twitchAppToken(env) {
  let t = await kvGet(env, 'twitch_token');
  if (t) return t;
  const r = await fetch('https://id.twitch.tv/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'client_id=' + encodeURIComponent(liveClientId(env)) + '&client_secret=' + encodeURIComponent(env.TWITCH_CLIENT_SECRET) + '&grant_type=client_credentials' });
  if (!r.ok) return null;
  const d = await r.json();
  await kvSet(env, 'twitch_token', d.access_token, Math.max(60, (d.expires_in || 3600) - 300) * 1000);
  return d.access_token;
}

/* ---------- admin helpers ---------- */
function adminIds(env) { return String(env.ADMIN_DISCORD_IDS || '').split(/[\s,]+/).filter(Boolean); }
async function verifyAdmin(env, header) {
  const p = await verify(env, header, true);
  return p && p.type === 'admin' && adminIds(env).includes(p.id) ? p : null;
}
function gh(env, method, file, body) {
  const repo = env.GITHUB_REPO || 'oscolderst/oscolderst.github.io';
  const url = 'https://api.github.com/repos/' + repo + '/contents/' + file + (method === 'GET' ? '?ref=main' : '');
  return fetch(url, { method, headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'oscolderst-admin', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify({ ...body, branch: 'main' }) : undefined });
}
function b64encode(str) { const bytes = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
function b64decode(b64) { return new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0))); }
function sniffImage(b) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}
/* Keeps only the fields the site understands, with sane lengths, so a bad save can't break the page. */
function cleanOffers(list) {
  if (!Array.isArray(list) || list.length > 30) return { error: 'offers must be a list of at most 30' };
  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  const ids = new Set(), out = [];
  for (const o of list) {
    const id = str(o.id, 40).toLowerCase();
    if (!/^[a-z0-9-]{1,40}$/.test(id)) return { error: 'offer id must be lowercase letters, numbers and dashes: ' + id };
    if (ids.has(id)) return { error: 'two offers have the id ' + id };
    ids.add(id);
    const link = str(o.link, 500), image = str(o.image, 300);
    if (!/^https:\/\//.test(link)) return { error: id + ': the link must start with https://' };
    if (!/^(\/assets\/img\/[\w\-/.]+|https:\/\/\S+)$/.test(image)) return { error: id + ': invalid image' };
    const glow = str(o.glow, 20);
    const rows = (Array.isArray(o.rows) ? o.rows : []).slice(0, 8).map(r => {
      const row = { icon: OFFER_ICONS.includes(r.icon) ? r.icon : 'gift', label: str(r.label, 40), value: str(r.value, 60) };
      if (r.free) row.free = true;
      return row;
    }).filter(r => r.label || r.value);
    let extra = null;
    if (o.extra && Array.isArray(o.extra.items)) {
      const items = o.extra.items.slice(0, 10).map(i => ({ b: str(i.b, 80), t: str(i.t, 300) })).filter(i => i.b || i.t);
      if (items.length) extra = { title: str(o.extra.title, 60), items };
    }
    const day = v => /^\d{4}-\d{2}-\d{2}$/.test(str(v, 10)) ? str(v, 10) : '';
    const rv = o.review && typeof o.review === 'object' ? o.review : {}, list = (v, n, max) => (Array.isArray(v) ? v : []).map(x => str(x, max)).filter(Boolean).slice(0, n);
    const rating = Math.round(Number(rv.rating) * 2) / 2;
    const review = { rating: rating >= 1 && rating <= 5 ? rating : 0, summary: str(rv.summary, 1200), pros: list(rv.pros, 6, 120), cons: list(rv.cons, 6, 120),
      licence: str(rv.licence, 80), payout: str(rv.payout, 80), support: str(rv.support, 80) };
    const item = { id, name: str(o.name, 40) || id, image, badge: str(o.badge, 12), glow: /^\d{1,3},\s*\d{1,3},\s*\d{1,3}$/.test(glow) ? glow : '',
      tagline: str(o.tagline, 80), bigLabel: str(o.bigLabel, 30), big: str(o.big, 16), code: str(o.code, 30), rows,
      payments: [...new Set((Array.isArray(o.payments) ? o.payments : []).filter(p => OFFER_PAYMENTS.includes(p)))], link, extra, fine: str(o.fine, 120) };
    if (day(o.added)) item.added = day(o.added);
    if (day(o.ends)) item.ends = day(o.ends);
    if (o.popup === true && !out.some(x => x.popup)) item.popup = true;      // shown as a pop-up when the site opens (one offer at most)
    if (review.rating || review.summary || review.pros.length || review.cons.length || review.licence || review.payout || review.support) item.review = review;
    out.push(item);
  }
  return { offers: out };
}

/* =====================================================================================
 * v18: leaderboards, slot requests, slot battles (predictions with more options), wheel of fortune,
 * Discord notifications, offer dates (New / Ends soon) and casino review pages.
 * Extra settings (optional, add them as secrets in Cloudflare):
 *   DISCORD_WEBHOOK         secret  webhook of a private team channel: new shop redemptions, slot requests, giveaway winners
 *   DISCORD_WEBHOOK_OFFERS  secret  webhook of a public channel: a post when a new offer is added in the admin panel
 * ===================================================================================== */
const SLOTS_DEFAULT = { on: false, price: 500, max: 1, note: '' };
const LB_HIDE = ['streamelements', 'nightbot', 'moobot', 'streamlabs', 'fossabot', 'wizebot', 'sery_bot', 'botrixoficial'];
const SITE_URL = 'https://oscolderst.com';

let v18Ready = false;
async function setupV18(env) {
  if (v18Ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS slot_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, name TEXT, slot TEXT, cost INTEGER, status TEXT, ts INTEGER, done_ts INTEGER, done_by TEXT)').run();
  for (const q of ['ALTER TABLE predictions ADD COLUMN opts TEXT', 'ALTER TABLE predictions ADD COLUMN kind TEXT'])
    await env.DB.prepare(q).run().catch(() => {});
  v18Ready = true;
}

/* ---------- Discord ---------- */
async function discord(env, which, payload) {
  const url = which === 'offers' ? env.DISCORD_WEBHOOK_OFFERS : env.DISCORD_WEBHOOK;
  if (!url || !/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//.test(url)) return false;
  const on = SETTINGS.v.discord || {};
  if (which !== 'offers' && which !== 'test' && on[which] === false) return false;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'OSCOLDERST', allowed_mentions: { parse: [] }, ...payload }) });
    return r.ok;
  } catch (e) { return false; }
}
const absUrl = u => /^https:\/\//.test(u || '') ? u : u ? SITE_URL + u : '';

/* ---------- predictions with 2 to 8 options (slot battles) ---------- */
function predOptions(p) {
  if (p.opts) { try { const o = JSON.parse(p.opts); if (Array.isArray(o) && o.length >= 2) return o.map(String); } catch (e) {} }
  return [p.opt_a, p.opt_b];
}

/* ---------- leaderboards ---------- */
function lisbonMonthStart(ym) {                       // ms of 00:00 in Portugal on the 1st of month "YYYY-MM"
  let t = Date.parse(ym + '-01T00:00:00Z');
  if (lisbonDay(t - 3600e3).slice(0, 7) === ym) t -= 3600e3;    // summer time: midnight is 23:00 UTC
  return t;
}
function monthShift(ym, n) { const d = new Date(Date.parse(ym + '-15T12:00:00Z')); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); }
async function monthBoard(env, ym, limit) {
  const from = lisbonMonthStart(ym), to = lisbonMonthStart(monthShift(ym, 1));
  return (await env.DB.prepare("SELECT user, MAX(name) AS name, SUM(payout - bet) AS net, SUM(bet) AS wagered, COUNT(*) AS bets FROM bets WHERE status = 'ok' AND ts >= ? AND ts < ? AND user NOT IN (SELECT user FROM bans) GROUP BY user HAVING SUM(payout - bet) > 0 ORDER BY net DESC LIMIT ?")
    .bind(from, to, limit).all()).results;
}
async function leaderboard(env, board, user) {
  const ym = lisbonDay(Date.now()).slice(0, 7), lb = SETTINGS.v.leaderboard || {};
  const out = { board, points: await pointsName(env), month: ym, resetsAt: lisbonMonthStart(monthShift(ym, 1)), prizes: (lb.prizes || []).filter(Boolean).length ? lb.prizes : null, note: lb.note || '' };
  if (board === 'points') {
    let top = await kvGet(env, 'lb_points');
    if (!top) {
      top = [];
      const r = await fetch(`${SE}/points/${await seChannel(env)}/top?limit=40&offset=0`, { headers: { Authorization: 'Bearer ' + env.SE_JWT, Accept: 'application/json' } }).catch(() => null);
      if (r && r.ok) { const j = await r.json(); top = (j.users || j.docs || []).map(u => ({ user: String(u.username || '').toLowerCase(), points: Number(u.points) || 0 })); }
      await kvSet(env, 'lb_points', top, top.length ? 5 * 60000 : 30000);
    }
    const banned = new Set((await env.DB.prepare('SELECT user FROM bans').all()).results.map(r => r.user));
    out.rows = top.filter(x => x.user && !LB_HIDE.includes(x.user) && !banned.has(x.user)).slice(0, 25);
    const names = {};
    if (out.rows.length) for (const r of (await env.DB.prepare(`SELECT user, name FROM daily WHERE user IN (${out.rows.map(() => '?').join(',')})`).bind(...out.rows.map(x => x.user)).all()).results) names[r.user] = r.name;
    out.rows.forEach(x => { x.name = names[x.user] || x.user; });
    if (user) { const i = out.rows.findIndex(x => x.user === user.login); out.me = i >= 0 ? { rank: i + 1 } : { points: await getPoints(env, user.login).catch(() => null) }; }
  } else if (board === 'wins') {
    out.rows = (await env.DB.prepare("SELECT user, name, game, bet, payout, mult, ts FROM bets WHERE status = 'ok' AND ts >= ? AND payout > bet AND user NOT IN (SELECT user FROM bans) ORDER BY (payout - bet) DESC LIMIT 25")
      .bind(lisbonMonthStart(ym)).all()).results;
  } else if (board === 'streaks') {
    out.rows = (await env.DB.prepare('SELECT user, name, streak, best, total FROM daily WHERE last_day >= ? AND user NOT IN (SELECT user FROM bans) ORDER BY streak DESC, best DESC LIMIT 25')
      .bind(shiftDay(lisbonDay(Date.now()), -1)).all()).results;
    if (user) { const m = await env.DB.prepare('SELECT streak, best, last_day FROM daily WHERE user = ?').bind(user.login).first(); out.me = m ? { streak: m.last_day >= shiftDay(lisbonDay(Date.now()), -1) ? m.streak : 0, best: m.best } : null; }
  } else {                                            // "month": most points won in the games this month
    out.board = 'month';
    out.rows = await monthBoard(env, ym, 25);
    let last = await kvGet(env, 'lb_last_' + monthShift(ym, -1));
    if (!last) { last = (await monthBoard(env, monthShift(ym, -1), 3)).map(x => ({ user: x.user, name: x.name, net: x.net })); await kvSet(env, 'lb_last_' + monthShift(ym, -1), last, 3600e3); }
    out.lastMonth = { month: monthShift(ym, -1), top: last };
    if (user) {
      const i = out.rows.findIndex(x => x.user === user.login);
      if (i >= 0) out.me = { rank: i + 1, net: out.rows[i].net };
      else {
        const m = await env.DB.prepare("SELECT SUM(payout - bet) AS net, COUNT(*) AS bets FROM bets WHERE status = 'ok' AND ts >= ? AND user = ?").bind(lisbonMonthStart(ym), user.login).first();
        out.me = { rank: null, net: m && m.bets ? m.net : 0 };
      }
    }
  }
  return out;
}

/* ---------- slot requests ---------- */
function slotSettings() { return { ...SLOTS_DEFAULT, ...(SETTINGS.v.slots || {}) }; }
async function slotsView(env, user) {
  const st = slotSettings();
  const queue = (await env.DB.prepare("SELECT id, name, slot, ts FROM slot_requests WHERE status = 'pending' ORDER BY id LIMIT 100").all()).results;
  const played = (await env.DB.prepare("SELECT id, name, slot, done_ts AS ts FROM slot_requests WHERE status = 'played' ORDER BY done_ts DESC LIMIT 10").all()).results;
  const out = { on: !!st.on, price: st.price, max: st.max, note: st.note, queue, played, points: await pointsName(env) };
  if (user) out.mine = (await env.DB.prepare('SELECT id, slot, cost, status, ts, done_ts FROM slot_requests WHERE user = ? ORDER BY id DESC LIMIT 10').bind(user.login).all()).results;
  return out;
}

/* ---------- casino review pages (one static page per offer, made when the offer is first saved) ---------- */
const escHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function reviewPageHtml(o) {
  const name = escHtml(o.name), id = escHtml(o.id);
  const title = `${name} review: bonus, wagering and payments | OSCOLDERST`;
  const desc = escHtml(`${o.name} casino review by OSCOLDERST: ${o.tagline ? o.tagline + ', ' : ''}wagering, minimum deposit and deposit and withdrawal methods. 18+, T&C apply.`.slice(0, 300));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${SITE_URL}/reviews/${id}/">
<meta name="theme-color" content="#0b0b0d">
<meta property="og:type" content="article">
<meta property="og:site_name" content="OSCOLDERST">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${SITE_URL}/reviews/${id}/">
<meta property="og:image" content="${escHtml(absUrl(o.image) || SITE_URL + '/assets/img/og-image.jpg')}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/img/favicon-32.png?v=3">
<link rel="icon" type="image/png" sizes="64x64" href="/assets/img/favicon-64.png?v=3">
<link rel="stylesheet" href="/assets/site.css?v=20261214a">
<link rel="stylesheet" href="/assets/sidebar.css?v=20261211j">
<link rel="stylesheet" href="/assets/support-chat.css?v=20261213n">
<link rel="stylesheet" href="/assets/pages.css?v=20261214a">
<link rel="stylesheet" href="/assets/reviews.css?v=20261214a">
</head>
<body class="has-sidebar">

<div class="age-gate" id="ageGate">
  <div class="age-gate-card">
    <div class="age-gate-logo">oscolderst</div>
    <div class="age-gate-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>
    </div>
    <div class="age-gate-eyebrow">18+ ONLY</div>
    <h2 class="age-gate-title">Confirm your age</h2>
    <p class="age-gate-text">This site contains gambling-related content intended for adults. Please confirm that you are at least 18 years old and legally allowed to view this content in your jurisdiction.</p>
    <button class="age-gate-btn enter" data-age="ok" type="button">I AM 18 OR OLDER &mdash; ENTER</button>
    <button class="age-gate-btn exit" data-age="no" type="button">I AM UNDER 18 &mdash; LEAVE</button>
    <p class="age-gate-fine">Gambling involves risk. Only bet what you can afford to lose. This site promotes responsible gambling and is not responsible for any financial losses. By entering, you confirm that you understand these risks and accept full responsibility for your decisions. The oscolderst team is not responsible for outcomes related to third-party gambling services linked on this site.</p>
  </div>
</div>

<main>
  <article class="rv" data-review="${id}" aria-busy="true">
    <h1 class="rv-h1">${name} review</h1>
    <noscript><p>Please enable JavaScript to see this review.</p></noscript>
  </article>
</main>

<footer>
  <div>Copyright &copy; 2026 OSCOLDERST &mdash; All rights reserved</div>
  <div class="fine">Responsible gaming. 18+ only. &middot; <a href="https://www.begambleaware.org/" target="_blank" rel="noopener">BeGambleAware.org</a></div>
  <div class="fine">Contact: <a href="mailto:oscolderst@gmail.com">oscolderst@gmail.com</a></div>
  <nav class="footer-legal" aria-label="Legal"><span>Legal</span><a href="/terms/">Terms</a><a href="/privacy/">Privacy</a><a href="/cookies/">Cookies</a></nav>
</footer>

<script src="/assets/age-gate.js?v=20261126"></script>
<script src="/assets/sidebar.js?v=20261214a"></script>
<script src="/assets/support-chat.js?v=20261213q"></script>
<script src="/assets/offers.js?v=20261214a"></script>
<script src="/assets/reviews.js?v=20261214a"></script>

</body>
</html>
`;
}
async function ensureReviewPages(env, offers, admin) {
  const made = [];
  for (const o of offers) {
    const file = 'reviews/' + o.id + '/index.html';
    const ex = await gh(env, 'GET', file);
    if (ex.ok) continue;
    if (ex.status !== 404) continue;
    const r = await gh(env, 'PUT', file, { message: 'Add review page for ' + o.name + ' (admin: ' + admin.name + ')', content: b64encode(reviewPageHtml(o)) });
    if (r.ok) made.push(o.id);
  }
  if (made.length) {                                  // add them to the sitemap
    const f = await gh(env, 'GET', 'sitemap.xml');
    if (f.ok) {
      const d = await f.json(); let xml = b64decode(d.content);
      for (const id of made) { const loc = `<url><loc>${SITE_URL}/reviews/${id}/</loc></url>`; if (!xml.includes(loc)) xml = xml.replace('</urlset>', '  ' + loc + '\n</urlset>'); }
      await gh(env, 'PUT', 'sitemap.xml', { message: 'Add review pages to the sitemap', content: b64encode(xml), sha: d.sha });
    }
  }
  return made;
}

/* ---------- routes ---------- */
async function handleV18Public(req, env, path, json, limits) {
  await setupV18(env);
  if (path === '/leaderboard' && req.method === 'GET') {
    const board = new URL(req.url).searchParams.get('board') || 'month';
    const user = await verify(env, req.headers.get('Authorization'));
    return json(await leaderboard(env, ['points', 'month', 'wins', 'streaks'].includes(board) ? board : 'month', user));
  }
  if (path === '/slots' && req.method === 'GET') {
    return json(await slotsView(env, await verify(env, req.headers.get('Authorization'))));
  }
  return null;
}

async function handleV18Player(req, env, path, json, limits, user) {
  await setupV18(env);
  if (path === '/slots/request' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const st = slotSettings();
    if (!st.on) return json({ error: 'requests_closed' }, 409);
    const slot = String(body.slot || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (slot.length < 2) return json({ error: 'bad_slot' }, 400);
    if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
    try {
      const pending = await env.DB.prepare("SELECT COUNT(*) AS c FROM slot_requests WHERE user = ? AND status = 'pending'").bind(user.login).first();
      if (pending.c >= st.max) return json({ error: 'too_many', max: st.max }, 409);
      let balance = null;
      if (st.price > 0) {
        balance = await getPoints(env, user.login);
        if (balance < st.price) return json({ error: 'not_enough_points', balance, price: st.price }, 403);
        const debit = await addPoints(env, user.login, -st.price);
        if (!debit.ok) return json({ error: 'points_error' }, 502);
        balance = debit.balance;
      }
      await env.DB.prepare("INSERT INTO slot_requests (user, name, slot, cost, status, ts) VALUES (?, ?, ?, ?, 'pending', ?)").bind(user.login, user.name, slot, st.price, Date.now()).run();
      await discord(env, 'slots', { embeds: [{ title: '🎰 Slot request: ' + slot, description: 'by **' + user.name + '**' + (st.price ? ' · ' + st.price.toLocaleString('en-US') + ' ' + (await pointsName(env)) : ''), color: 0xffb648, url: SITE_URL + '/admin/' }] });
      return json({ ok: true, balance, slots: await slotsView(env, user) });
    } finally { await unlock(env, user.login); }
  }
  return null;
}

async function handleV18Admin(req, env, path, json, limits, admin, body) {
  await setupV18(env);
  const q = new URL(req.url).searchParams;

  /* leaderboard prizes */
  if (path === '/admin/leaderboard' && req.method === 'GET') {
    const lb = SETTINGS.v.leaderboard || {};
    return json({ prizes: lb.prizes || ['', '', ''], note: lb.note || '', month: await leaderboard(env, 'month', null) });
  }
  if (path === '/admin/leaderboard/save' && req.method === 'POST') {
    const prizes = [0, 1, 2].map(i => String((body.prizes || [])[i] || '').trim().slice(0, 80));
    await saveSetting(env, 'leaderboard', { prizes, note: String(body.note || '').trim().slice(0, 200) }, admin);
    await logAdmin(env, admin, 'leaderboard.save', prizes.filter(Boolean).join(' / ') || 'no prizes');
    return json({ ok: true });
  }

  /* slot requests */
  if (path === '/admin/slots' && req.method === 'GET') {
    const status = q.get('status') || 'pending';
    const rows = (await (status === 'all' ? env.DB.prepare('SELECT * FROM slot_requests ORDER BY id DESC LIMIT 200')
      : env.DB.prepare('SELECT * FROM slot_requests WHERE status = ? ORDER BY ' + (status === 'pending' ? 'id' : 'id DESC') + ' LIMIT 200').bind(status)).all()).results;
    const counts = (await env.DB.prepare('SELECT status, COUNT(*) AS c FROM slot_requests GROUP BY status').all()).results;
    return json({ requests: rows, counts, settings: slotSettings(), points: await pointsName(env) });
  }
  if (path === '/admin/slots/settings' && req.method === 'POST') {
    const price = nInt(body.price, 0, 10000000), max = nInt(body.max, 1, 20);
    if (price == null || max == null) return json({ error: 'bad_request' }, 400);
    await saveSetting(env, 'slots', { on: !!body.on, price, max, note: String(body.note || '').trim().slice(0, 200) }, admin);
    await logAdmin(env, admin, 'slots.settings', (body.on ? 'open' : 'closed') + ', ' + price + ' points, ' + max + ' per viewer');
    return json({ ok: true });
  }
  if (['/admin/slots/played', '/admin/slots/skip', '/admin/slots/undo'].includes(path) && req.method === 'POST') {
    const r = await env.DB.prepare('SELECT * FROM slot_requests WHERE id = ?').bind(nInt(body.id, 1, 1e12)).first();
    if (!r) return json({ error: 'not_found' }, 404);
    if (path.endsWith('/skip')) {
      if (r.status !== 'pending') return json({ error: 'not_pending' }, 409);
      if (r.cost > 0 && !(await addPoints(env, r.user, r.cost)).ok) return json({ error: 'points_error' }, 502);
      await env.DB.prepare("UPDATE slot_requests SET status = 'skipped', done_ts = ?, done_by = ? WHERE id = ?").bind(Date.now(), admin.name, r.id).run();
      await logAdmin(env, admin, 'slots.skip', r.slot + ' (' + r.name + (r.cost ? ', ' + r.cost + ' refunded' : '') + ')');
    } else if (path.endsWith('/played')) {
      if (r.status !== 'pending') return json({ error: 'not_pending' }, 409);
      await env.DB.prepare("UPDATE slot_requests SET status = 'played', done_ts = ?, done_by = ? WHERE id = ?").bind(Date.now(), admin.name, r.id).run();
      await logAdmin(env, admin, 'slots.played', r.slot + ' (' + r.name + ')');
    } else {
      if (r.status !== 'played') return json({ error: 'not_played' }, 409);
      await env.DB.prepare("UPDATE slot_requests SET status = 'pending', done_ts = NULL, done_by = NULL WHERE id = ?").bind(r.id).run();
    }
    return json({ ok: true });
  }

  /* wheel of fortune on stream */
  if (path === '/admin/wheel' && req.method === 'GET') return json({ presets: (SETTINGS.v.wheel || {}).presets || [] });
  if (path === '/admin/wheel/save' && req.method === 'POST') {
    const presets = (Array.isArray(body.presets) ? body.presets : []).slice(0, 12).map(p => ({
      name: String(p.name || '').trim().slice(0, 40) || 'Wheel',
      items: (Array.isArray(p.items) ? p.items : []).map(i => String(i).trim().slice(0, 40)).filter(Boolean).slice(0, 60)
    })).filter(p => p.items.length);
    await saveSetting(env, 'wheel', { presets }, admin);
    await logAdmin(env, admin, 'wheel.save', presets.map(p => p.name).join(', ') || 'no wheels');
    return json({ ok: true, presets });
  }
  if (path === '/admin/wheel/spin' && req.method === 'POST') {
    const items = (Array.isArray(body.items) ? body.items : []).map(i => String(i).trim().slice(0, 40)).filter(Boolean).slice(0, 60);
    if (items.length < 2) return json({ error: 'need_two' }, 400);
    const title = String(body.title || '').trim().slice(0, 60) || 'Wheel of fortune', win = randInt(items.length);
    await env.DB.prepare('INSERT INTO alerts (type, data, ts) VALUES (?, ?, ?)').bind('wheel', JSON.stringify({ mode: 'fortune', title, names: items.map(i => [i, 1]), win, winner: items[win], total: items.length }), Date.now()).run();
    await logAdmin(env, admin, 'wheel.spin', title + ': ' + items[win]);
    return json({ ok: true, result: items[win], index: win, reveal: 10000 });
  }

  /* Discord */
  if (path === '/admin/discord' && req.method === 'GET') {
    const on = SETTINGS.v.discord || {};
    return json({ team: !!env.DISCORD_WEBHOOK, offers: !!env.DISCORD_WEBHOOK_OFFERS, shop: on.shop !== false, slots: on.slots !== false, giveaways: on.giveaways !== false });
  }
  if (path === '/admin/discord/save' && req.method === 'POST') {
    await saveSetting(env, 'discord', { shop: !!body.shop, slots: !!body.slots, giveaways: !!body.giveaways }, admin);
    return json({ ok: true });
  }
  if (path === '/admin/discord/test' && req.method === 'POST') {
    const which = body.which === 'offers' ? 'offers' : 'test';
    if (which === 'offers' ? !env.DISCORD_WEBHOOK_OFFERS : !env.DISCORD_WEBHOOK) return json({ error: 'not_configured' }, 409);
    const ok = await discord(env, which === 'offers' ? 'offers' : 'test', { content: '✅ Test from the OSCOLDERST admin panel (' + admin.name + ').' });
    return ok ? json({ ok: true }) : json({ error: 'discord_failed' }, 502);
  }
  return null;
}
