/* OSCOLDERST support chat — Cloudflare Worker.
 * Sits between the site's chat widget (assets/support-chat.js) and Discord:
 *  - checks the visitor's Discord login and gives the widget a signed session,
 *  - opens a private thread in the support channel for each ticket a visitor opens,
 *  - posts the visitor's messages there and returns the staff replies.
 *
 * Settings (Worker → Settings → Variables and Secrets):
 *   DISCORD_BOT_TOKEN   secret  the bot token (Developer Portal → Bot → Reset Token)
 *   SESSION_SECRET      secret  any long random text, used to sign sessions
 *   SUPPORT_CHANNEL_ID  text    ID of the #support channel
 *   STAFF_ROLE_ID       text    optional: role pinged when a new ticket opens
 *   ALLOWED_ORIGIN      text    https://oscolderst.com
 * Bindings: KV namespace bound as TICKETS (stores each visitor's list of ticket threads).
 *
 * Staff reply inside the thread on Discord. Messages starting with "//" are internal
 * notes and are not shown on the site. Close the thread on Discord to close the ticket.
 */
const API = 'https://discord.com/api/v10';
const SESSION_DAYS = 30;
const MAX_LEN = 1500;
const MAX_OPEN = 3;       // open tickets per visitor
const MAX_LISTED = 15;    // tickets shown in the list
const TOPICS = ['Bonus code', 'Shop / points', 'Bonus Hunt', 'Something else'];
const CLOSED_PREVIEW = 'This ticket has been resolved and closed.';
const MAX_FILE = 8 * 1024 * 1024; // Discord's upload limit for bots is 10 MB
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || 'https://oscolderst.com';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const path = new URL(req.url).pathname.replace(/\/+$/, '');

    try {
      /* ---- login ---- */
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

      if (!path.startsWith('/tickets')) return json({ error: 'not_found' }, 404);
      const user = await verify(env, req.headers.get('Authorization'));
      if (!user) return json({ error: 'unauthorized' }, 401);
      const list = await getList(env, user.id);
      const parts = path.split('/').filter(Boolean); // ['tickets', id?, 'messages'?]

      /* ---- list tickets ---- */
      if (parts.length === 1 && req.method === 'GET') {
        const shown = list.slice(-MAX_LISTED);
        const results = await Promise.all(shown.map(t => ticketSummary(env, t)));
        const gone = shown.filter((t, i) => results[i] === null).map(t => t.id);
        if (gone.length) await saveList(env, user.id, list.filter(t => !gone.includes(t.id)));
        const tickets = results.filter(Boolean).sort((a, b) =>
          (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1) || b.updated - a.updated);
        return json({ tickets });
      }

      /* ---- open a new ticket ---- */
      if (parts.length === 1 && req.method === 'POST') {
        const body = await readBody(req);
        if (body.error) return json({ error: body.error }, 400);
        const text = cleanText(body.text);
        if (!text) return json({ error: 'bad_request' }, 400);
        const title = TOPICS.includes(body.topic) ? body.topic : 'Support';
        const open = (await Promise.all(list.slice(-MAX_LISTED).map(t => ticketStatus(env, t.id)))).filter(s => s === 'open').length;
        if (open >= MAX_OPEN) return json({ error: 'too_many_open' }, 429);

        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const c = await discord(env, 'POST', `/channels/${env.SUPPORT_CHANNEL_ID}/threads`, {
          name: `${slug}-${user.username}`.slice(0, 90),
          type: 12, // private thread
          invitable: false,
          auto_archive_duration: 10080
        });
        if (!c.ok) return json({ error: 'discord' }, 502);
        const thread = await c.json();
        list.push({ id: thread.id, title, created: Date.now() });
        await saveList(env, user.id, list);
        await discord(env, 'POST', `/channels/${thread.id}/messages`, notice(env,
          `🎫 New **${title}** ticket from **${user.name}** (@${user.username}, id ${user.id}) via oscolderst.com.\n` +
          `Reply here and your messages appear in their chat. Start a message with \`//\` for an internal note. ` +
          `When it's solved, close the thread (thread menu → Close Thread).`, true));
        const p = await postMessage(env, thread.id, text, body.file);
        if (!p.ok) return json({ error: 'discord' }, 502);
        const sent = await p.json();
        return json({ ticket: { id: thread.id, title, status: 'open', created: Date.now(), updated: Date.parse(sent.timestamp), preview: 'You: ' + text, lastStaffId: null } });
      }

      /* ---- one ticket ---- */
      const ticket = list.find(t => t.id === parts[1]);
      if (!ticket) return json({ error: 'not_found' }, 404);

      if (parts.length === 2 && req.method === 'GET') {
        const status = await ticketStatus(env, ticket.id);
        if (!status) return json({ error: 'not_found' }, 404);
        const m = await discord(env, 'GET', `/channels/${ticket.id}/messages?limit=100`);
        if (!m.ok) return json({ error: 'discord' }, 502);
        const botId = await botUserId(env);
        const messages = (await m.json()).reverse().map(x => mapMessage(x, botId)).filter(Boolean);
        return json({ ticket: { id: ticket.id, title: ticket.title, status, created: ticket.created }, messages });
      }

      if (parts.length === 3 && parts[2] === 'messages' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.error) return json({ error: body.error }, 400);
        const text = cleanText(body.text);
        if (!text && !body.file) return json({ error: 'bad_request' }, 400);
        const status = await ticketStatus(env, ticket.id);
        if (status !== 'open') return json({ error: 'closed' }, 409);
        const p = await postMessage(env, ticket.id, text, body.file);
        if (!p.ok) return json({ error: 'discord' }, 502);
        const sent = await p.json();
        return json({ message: mapMessage(sent, sent.author.id) });
      }

      /* ---- remove a closed ticket from the visitor's list (the Discord thread stays) ---- */
      if (parts.length === 2 && req.method === 'DELETE') {
        const status = await ticketStatus(env, ticket.id);
        if (status === 'open') return json({ error: 'still_open' }, 409);
        await saveList(env, user.id, list.filter(t => t.id !== ticket.id));
        return json({ ok: true });
      }

      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server' }, 500);
    }
  }
};

function cleanText(t) {
  t = typeof t === 'string' ? t.trim() : '';
  return t && t.length <= MAX_LEN ? t : '';
}

/* JSON body, or multipart form with text / topic / file (one image). */
async function readBody(req) {
  const type = req.headers.get('Content-Type') || '';
  if (!type.includes('multipart/form-data')) return req.json().catch(() => ({}));
  const form = await req.formData().catch(() => null);
  if (!form) return { error: 'bad_request' };
  const out = { text: form.get('text') || '', topic: form.get('topic') || '' };
  const file = form.get('file');
  if (file && typeof file === 'object' && file.size) {
    if (!IMAGE_TYPES[file.type]) return { error: 'bad_file_type' };
    if (file.size > MAX_FILE) return { error: 'file_too_big' };
    out.file = file;
  }
  return out;
}

/* Post a visitor message (with an optional image) into a ticket thread. */
function postMessage(env, threadId, text, file) {
  const payload = { content: text || '', allowed_mentions: { parse: [] } };
  if (!file) return discord(env, 'POST', `/channels/${threadId}/messages`, payload);
  const name = 'screenshot-' + Date.now() + '.' + IMAGE_TYPES[file.type];
  payload.attachments = [{ id: 0, filename: name }];
  const form = new FormData();
  form.append('payload_json', JSON.stringify(payload));
  form.append('files[0]', file, name);
  return fetch(API + `/channels/${threadId}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN },
    body: form
  });
}

function mapFiles(x) {
  return (x.attachments || []).map(a => ({
    url: a.url,
    name: a.filename,
    image: /^image\//.test(a.content_type || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.filename || '')
  }));
}

/* KV holds u:<discord id> → JSON list of {id, title, created}. (Older single-thread values are a plain id.) */
async function getList(env, uid) {
  const raw = await env.TICKETS.get('u:' + uid);
  if (!raw) return [];
  if (/^\d+$/.test(raw)) return [{ id: raw, title: 'Support', created: 0 }];
  try { return JSON.parse(raw); } catch (e) { return []; }
}
function saveList(env, uid, list) {
  return list.length ? env.TICKETS.put('u:' + uid, JSON.stringify(list)) : env.TICKETS.delete('u:' + uid);
}

/* 'open' | 'closed' | null (thread gone) */
async function ticketStatus(env, id) {
  const t = await discord(env, 'GET', `/channels/${id}`);
  if (t.status === 404) return null;
  if (!t.ok) throw new Error('discord');
  const thread = await t.json();
  return thread.thread_metadata && thread.thread_metadata.archived ? 'closed' : 'open';
}

async function ticketSummary(env, t) {
  const status = await ticketStatus(env, t.id);
  if (!status) return null;
  const s = { id: t.id, title: t.title, status, created: t.created, updated: t.created, preview: '', lastStaffId: null };
  if (status === 'closed') { s.preview = CLOSED_PREVIEW; }
  const m = await discord(env, 'GET', `/channels/${t.id}/messages?limit=20`);
  if (m.ok) {
    const botId = await botUserId(env);
    const msgs = (await m.json()).map(x => mapMessage(x, botId)).filter(Boolean); // newest first
    if (msgs.length) {
      s.updated = msgs[0].ts;
      if (status === 'open') s.preview = (msgs[0].author === 'me' ? 'You: ' : '') + (msgs[0].text || '📎 Image');
      const staff = msgs.find(x => x.author === 'staff');
      s.lastStaffId = staff ? staff.id : null;
    }
  }
  return s;
}

/* The bot posts visitor messages as plain text and its own notices as embeds. */
function mapMessage(x, botId) {
  if (x.type !== 0 && x.type !== 19) return null;
  const files = mapFiles(x);
  if (x.author.id === botId) {
    if (x.embeds && x.embeds.length) return null;
    return { id: x.id, author: 'me', text: x.content, files, ts: Date.parse(x.timestamp) };
  }
  if (x.author.bot) return null;
  if ((!x.content && !files.length) || x.content.startsWith('//')) return null;
  return {
    id: x.id, author: 'staff', text: x.content, files, ts: Date.parse(x.timestamp),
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
