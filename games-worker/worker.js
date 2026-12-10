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
 *   MIN_BET / MAX_BET / DAILY_LIMIT   text, optional (defaults 10 / 5000 / 50000)
 * Bindings: D1 database bound as DB (tables are created automatically).
 */
const SE = 'https://api.streamelements.com/kappa/v2';
const EDGE = 0.02;              // 2% house edge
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
      daily: int(env.DAILY_LIMIT, 50000)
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
          env.DB.prepare('SELECT game, bet, payout, mult, detail, ts FROM bets WHERE user = ? ORDER BY id DESC LIMIT 15').bind(user.login).all()
        ]);
        return json({ user: { name: user.name, avatar: user.avatar, login: user.login }, balance, limits: { ...limits, wageredToday: wagered }, history: history.results });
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

        if (!(await lock(env, user.login))) return json({ error: 'busy' }, 429);
        try {
          const wagered = await wageredToday(env, user.login);
          if (wagered + bet > limits.daily) return json({ error: 'daily_limit', limits: { ...limits, wageredToday: wagered } }, 403);
          const balance = await getPoints(env, user.login);
          if (balance < bet) return json({ error: 'not_enough_points', balance }, 403);

          const debit = await addPoints(env, user.login, -bet);
          if (!debit.ok) return json({ error: 'points_error' }, 502);

          const result = game.play(params);
          const payout = result.win ? Math.floor(bet * result.mult) : 0;
          let status = 'ok', newBalance = debit.balance;
          if (payout > 0) {
            let credit = await addPoints(env, user.login, payout);
            if (!credit.ok) credit = await addPoints(env, user.login, payout);
            if (credit.ok) newBalance = credit.balance; else status = 'payout_failed';
          }
          await env.DB.prepare('INSERT INTO bets (user, name, game, bet, payout, mult, detail, status, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(user.login, user.name, body.game, bet, payout, result.win ? result.mult : 0, JSON.stringify(result.detail), status, Date.now()).run();
          if (status !== 'ok') return json({ error: 'payout_failed', result: result.detail, payout }, 502);
          return json({ win: result.win, mult: result.mult, payout, profit: payout - bet, result: result.detail, balance: newBalance, wageredToday: wagered + bet });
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
    env.DB.prepare('CREATE TABLE IF NOT EXISTS locks (user TEXT PRIMARY KEY, until INTEGER)')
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
