// Side Missions push server (Cloudflare Worker + one Durable Object).
// It keeps each phone's push subscription and, when a mission is sent, checks the
// mission really exists in Firestore and pushes a notification to the rest of the crew.
// Web Push encryption (RFC 8291) and VAPID (RFC 8292) are done with WebCrypto, no libraries.
import { DurableObject } from 'cloudflare:workers';

const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hmac = async (key, data) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data));
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))).slice(0, 22);

export async function encryptPayload(payload, p256dh, auth) {
  const uaPub = unb64u(p256dh), authSecret = unb64u(auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(authSecret, ecdh);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

export async function vapidHeader(endpoint, keys, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const priv = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.publicKey}`;
}

export class PushStore extends DurableObject {
  async vapid() {
    let keys = await this.ctx.storage.get('vapid');
    if (!keys) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      keys = { privateJwk: await crypto.subtle.exportKey('jwk', kp.privateKey), publicKey: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
      await this.ctx.storage.put('vapid', keys);
    }
    return keys;
  }
  async publicKey() { return (await this.vapid()).publicKey; }

  async subscribe(crew, name, sub) {
    await this.ctx.storage.put(`sub:${crew}:${await sha(sub.endpoint)}`, { name, sub, at: Date.now() });
  }
  async unsubscribe(crew, endpoint) {
    await this.ctx.storage.delete(`sub:${crew}:${await sha(endpoint)}`);
  }

  async firebaseToken() {
    const t = await this.ctx.storage.get('fbtok');
    if (t && t.exp > Date.now() + 60e3) return t.idToken;
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${this.env.FIREBASE_API_KEY}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
    });
    const j = await r.json();
    if (!j.idToken) throw new Error('Firebase sign-in failed');
    await this.ctx.storage.put('fbtok', { idToken: j.idToken, exp: Date.now() + Number(j.expiresIn) * 1000 });
    return j.idToken;
  }

  async log(crew, entry) {
    const k = `log:${crew}`, l = (await this.ctx.storage.get(k)) || [];
    l.unshift({ at: new Date().toISOString(), ...entry });
    await this.ctx.storage.put(k, l.slice(0, 15));
  }
  async status() {
    const subs = await this.ctx.storage.list({ prefix: 'sub:' });
    const crews = {};
    const tag = c => c.slice(0, 3) + '…';
    for (const [k, s] of subs) {
      const c = k.split(':')[1];
      (crews[tag(c)] ||= { subs: [], log: [] }).subs.push({ name: s.name, push: new URL(s.sub.endpoint).host, at: new Date(s.at).toISOString() });
    }
    for (const [k, l] of await this.ctx.storage.list({ prefix: 'log:' })) (crews[tag(k.slice(4))] ||= { subs: [], log: [] }).log = l;
    return crews;
  }

  async notify(crew, missionId) {
    const sentKey = `sent:${crew}:${missionId}`;
    if (await this.ctx.storage.get(sentKey)) return { sent: 0, reason: 'already sent' };
    const fail = async reason => { await this.log(crew, { missionId, reason }); return { sent: 0, reason }; };
    const url = `https://firestore.googleapis.com/v1/projects/${this.env.FIREBASE_PROJECT}/databases/(default)/documents/crews/${encodeURIComponent(crew)}/missions/${encodeURIComponent(missionId)}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${await this.firebaseToken()}` } });
    if (!r.ok) return fail('mission not found');
    const f = (await r.json()).fields || {};
    const val = k => f[k] ? (f[k].stringValue ?? f[k].integerValue ?? f[k].doubleValue ?? '') : '';
    const createdAt = Number(val('createdAt'));
    if (!createdAt || Date.now() - createdAt > 15 * 60e3) return fail('too old');
    await this.ctx.storage.put(sentKey, Date.now());

    const from = String(val('from')), hearts = Number(val('hearts')) || 1;
    const payload = JSON.stringify({
      title: `New mission: ${String(val('title')).slice(0, 60)}`,
      body: `+${hearts} ♥ · ${[val('note'), val('place')].filter(Boolean).join(' · ') || `${from} will appreciate this`}`.slice(0, 180),
      tag: missionId, url: this.env.APP_URL,
    });
    const keys = await this.vapid();
    const subs = await this.ctx.storage.list({ prefix: `sub:${crew}:` });
    let sent = 0;
    const results = [];
    for (const [k, s] of subs) {
      if (s.name === from) { results.push({ name: s.name, skipped: 'sender' }); continue; }
      try {
        const body = await encryptPayload(payload, s.sub.keys.p256dh, s.sub.keys.auth);
        const res = await fetch(s.sub.endpoint, {
          method: 'POST', body,
          headers: {
            Authorization: await vapidHeader(s.sub.endpoint, keys, this.env.VAPID_SUBJECT),
            'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high',
          },
        });
        results.push({ name: s.name, status: res.status, detail: res.ok ? '' : (await res.text()).slice(0, 200) });
        if (res.status === 404 || res.status === 410) await this.ctx.storage.delete(k);
        else if (res.ok) sent++;
      } catch (e) { results.push({ name: s.name, error: e.message }); }
    }
    await this.log(crew, { missionId, from, results });
    return { sent };
  }
}

const cors = env => ({
  'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
});
const json = (env, data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(env) } });
const validCrew = c => typeof c === 'string' && /^[A-Z0-9]{6,12}$/.test(c);

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const { pathname } = new URL(req.url);
    const store = env.STORE.get(env.STORE.idFromName('main'));
    try {
      if (req.method === 'GET' && pathname === '/status') return json(env, await store.status());
      if (req.method === 'GET' && pathname === '/vapid') return json(env, { publicKey: await store.publicKey() });
      if (req.method !== 'POST') return json(env, { error: 'not found' }, 404);
      const b = await req.json();
      if (!validCrew(b.crew)) return json(env, { error: 'bad crew' }, 400);
      if (pathname === '/subscribe') {
        const s = b.sub;
        if (!s || typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return json(env, { error: 'bad subscription' }, 400);
        await store.subscribe(b.crew, String(b.name || '').slice(0, 20), { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
        return json(env, { ok: true });
      }
      if (pathname === '/unsubscribe') { await store.unsubscribe(b.crew, String(b.endpoint || '')); return json(env, { ok: true }); }
      if (pathname === '/notify') {
        if (typeof b.missionId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(b.missionId)) return json(env, { error: 'bad mission' }, 400);
        return json(env, await store.notify(b.crew, b.missionId));
      }
      return json(env, { error: 'not found' }, 404);
    } catch (e) {
      return json(env, { error: e.message }, 500);
    }
  },
};
