/* OSCOLDERST support chat — Cloudflare Worker.
 * Sits between the site's chat widget (assets/support-chat.js) and Discord:
 *  - checks the visitor's Discord login and gives the widget a signed session,
 *  - opens one private thread per visitor in the support channel,
 *  - posts the visitor's messages there and returns the staff replies.
 *
 * Settings (Worker → Settings → Variables and Secrets):
 *   DISCORD_BOT_TOKEN   secret  the bot token (Developer Portal → Bot → Reset Token)
 *   SESSION_SECRET      secret  any long random text, used to sign sessions
 *   SUPPORT_CHANNEL_ID  text    ID of the #support channel
 *   STAFF_ROLE_ID       text    optional: role pinged when a new ticket opens
 *   ALLOWED_ORIGIN      text    https://oscolderst.com
 * Bindings: KV namespace bound as TICKETS (stores visitor id → thread id).
 *
 * Staff reply inside the thread on Discord. Messages starting with "//" are
 * internal notes and are not shown on the site. Archive the thread to close the ticket.
 */
const API = 'https://discord.com/api/v10';
const SESSION_DAYS = 30;
const MAX_LEN = 1500;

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
    const path = new URL(req.url).pathname.replace(/\/+$/, '');

    try {
      if (path === '/session' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        if (!body.access_token || typeof body.access_token !== 'string') return json({ error: 'bad_request' }, 400);
        const r = await fetch(API + '/users/@me', { headers: { Authorization: 'Bearer ' + body.access_token } });
        if (!r.ok) return json({ error: 'discord_login_failed' }, 401);
        const u = await r.json();
        const user = {
          id: u.id,
          name: u.global_name || u.username,
          username: u.username,
          avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(u.id) >> 22n) % 6}.png`
        };
        const session = await sign(env, { ...user, exp: Date.now() + SESSION_DAYS * 864e5 });
        return json({ session, user: { name: user.name, avatar: user.avatar } });
      }

      if (path === '/messages') {
        const user = await verify(env, req.headers.get('Authorization'));
        if (!user) return json({ error: 'unauthorized' }, 401);

        if (req.method === 'GET') {
          const threadId = await env.TICKETS.get('u:' + user.id);
          if (!threadId) return json({ status: 'none', messages: [] });
          const t = await discord(env, 'GET', `/channels/${threadId}`);
          if (t.status === 404) { await env.TICKETS.delete('u:' + user.id); return json({ status: 'none', messages: [] }); }
          if (!t.ok) return json({ error: 'discord' }, 502);
          const thread = await t.json();
          const m = await discord(env, 'GET', `/channels/${threadId}/messages?limit=100`);
          if (!m.ok) return json({ error: 'discord' }, 502);
          const botId = await botUserId(env);
          const messages = (await m.json()).reverse().map(x => mapMessage(x, botId)).filter(Boolean);
          return json({ status: thread.thread_metadata && thread.thread_metadata.archived ? 'closed' : 'open', messages });
        }

        if (req.method === 'POST') {
          const body = await req.json().catch(() => ({}));
          const text = typeof body.text === 'string' ? body.text.trim() : '';
          if (!text || text.length > MAX_LEN) return json({ error: 'bad_request' }, 400);

          let threadId = await env.TICKETS.get('u:' + user.id);
          if (threadId) {
            const t = await discord(env, 'GET', `/channels/${threadId}`);
            if (t.status === 404) threadId = null;
            else if (t.ok) {
              const thread = await t.json();
              if (thread.thread_metadata && thread.thread_metadata.archived) {
                await discord(env, 'PATCH', `/channels/${threadId}`, { archived: false, locked: false });
                await discord(env, 'POST', `/channels/${threadId}/messages`, notice(env, `🔄 **${user.name}** reopened the ticket.`));
              }
            }
          }
          if (!threadId) {
            const c = await discord(env, 'POST', `/channels/${env.SUPPORT_CHANNEL_ID}/threads`, {
              name: ('ticket-' + user.username).slice(0, 90),
              type: 12, // private thread
              invitable: false,
              auto_archive_duration: 10080
            });
            if (!c.ok) return json({ error: 'discord' }, 502);
            threadId = (await c.json()).id;
            await env.TICKETS.put('u:' + user.id, threadId);
            await discord(env, 'POST', `/channels/${threadId}/messages`,
              notice(env, `🎫 New ticket from **${user.name}** (@${user.username}, id ${user.id}) via oscolderst.com.\nReply here — your messages appear in their chat. Start a message with \`//\` for an internal note. Archive the thread to close the ticket.`, true));
          }

          const p = await discord(env, 'POST', `/channels/${threadId}/messages`, { content: text, allowed_mentions: { parse: [] } });
          if (!p.ok) return json({ error: 'discord' }, 502);
          const sent = await p.json();
          return json({ message: { id: sent.id, author: 'me', text, ts: Date.parse(sent.timestamp) } });
        }
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server' }, 500);
    }
  }
};

/* The bot posts visitor messages as plain text and its own notices as embeds. */
function mapMessage(x, botId) {
  if (x.type !== 0 && x.type !== 19) return null;
  if (x.author.id === botId) {
    if (x.embeds && x.embeds.length) return null;
    return { id: x.id, author: 'me', text: x.content, ts: Date.parse(x.timestamp) };
  }
  if (x.author.bot) return null;
  const files = (x.attachments || []).map(a => a.url);
  const text = [x.content, ...files].filter(Boolean).join('\n');
  if (!text || x.content.startsWith('//')) return null;
  return {
    id: x.id, author: 'staff', text, ts: Date.parse(x.timestamp),
    name: x.author.global_name || x.author.username,
    avatar: x.author.avatar ? `https://cdn.discordapp.com/avatars/${x.author.id}/${x.author.avatar}.png?size=64` : null
  };
}

function notice(env, text, pingStaff) {
  const role = pingStaff && env.STAFF_ROLE_ID ? env.STAFF_ROLE_ID : null;
  return {
    content: role ? `<@&${role}>` : '',
    embeds: [{ description: text, color: 0xffb648 }],
    allowed_mentions: { parse: [], roles: role ? [role] : [] }
  };
}

let cachedBotId = null;
async function botUserId(env) {
  if (cachedBotId) return cachedBotId;
  const r = await discord(env, 'GET', '/users/@me');
  if (r.ok) cachedBotId = (await r.json()).id;
  return cachedBotId;
}

function discord(env, method, path, body) {
  return fetch(API + path, {
    method,
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
}

/* ---- signed session tokens (HMAC-SHA256) ---- */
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
