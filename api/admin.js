'use strict';
/*
 * White Party — API d'administration (fichier AUTONOME, ne modifie pas /api/rsvp).
 * Variables d'environnement Vercel :
 *   ADMIN_PASSWORD (obligatoire)  mot de passe de l'espace admin
 *   ADMIN_SECRET   (facultatif)   clé de signature des sessions (sinon dérivée du mot de passe)
 *   DATABASE_URL   (déjà présente) chaîne de connexion Neon
 * Aucune dépendance npm : la base est jointe par l'API HTTP de Neon.
 */
const crypto = require('crypto');

const COOKIE = 'wp_admin';
const TTL = 12 * 3600; // 12 h
const fails = new Map(); // anti force-brute (au mieux, par instance)

const STATUSES = ['yes', 'no', 'cancelled'];

function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}
function secret() { return process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD || ''; }
function sign(s) { return crypto.createHmac('sha256', secret()).update(s).digest('base64url'); }
function makeToken() {
  const p = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + TTL })).toString('base64url');
  return p + '.' + sign(p);
}
function checkToken(t) {
  if (!t || typeof t !== 'string') return false;
  const i = t.indexOf('.');
  if (i < 1) return false;
  const p = t.slice(0, i), s = t.slice(i + 1);
  const a = Buffer.from(s), b = Buffer.from(sign(p));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { return JSON.parse(Buffer.from(p, 'base64url').toString()).exp > Date.now() / 1000; }
  catch (e) { return false; }
}
function getCookie(req, name) {
  const h = String(req.headers.cookie || '');
  for (const part of h.split(';')) {
    const k = part.slice(0, part.indexOf('=')).trim();
    if (k === name) return decodeURIComponent(part.slice(part.indexOf('=') + 1).trim());
  }
  return '';
}
function setSession(res, token, maxAge) {
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(token) +
    '; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAge);
}
function safeEq(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function ip(req) { return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x'; }
function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}
const toBool = (v) => v === true || v === 't' || v === 'true';
const toInt = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };

/* Requête SQL via l'API HTTP de Neon, sans dépendance. */
async function sql(query, params) {
  const cs = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!cs) throw new Error('DB_ENV');
  const host = new URL(cs).hostname;
  const r = await fetch('https://' + host + '/sql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': cs,
      'Neon-Raw-Text-Output': 'true',
      'Neon-Array-Mode': 'true'
    },
    body: JSON.stringify({ query, params: (params || []).map((v) => (v === null ? null : String(v))) })
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error('DB_HTTP_' + r.status);
  const names = (j.fields || []).map((f) => f.name);
  return (j.rows || []).map((row) =>
    Array.isArray(row) ? Object.fromEntries(row.map((v, i) => [names[i], v])) : row);
}

function cleanRow(r) {
  return {
    id: toInt(r.id),
    name: String(r.name || ''),
    phone: String(r.phone || ''),
    status: String(r.status || ''),
    qty_fille: toInt(r.qty_fille),
    qty_garcon: toInt(r.qty_garcon),
    paid: toBool(r.paid),
    note: String(r.note || ''),
    created_at: r.created_at || null,
    updated_at: r.updated_at || null
  };
}
const COLS = 'id, name, phone, status, qty_fille, qty_garcon, paid, note, created_at, updated_at';

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (!process.env.ADMIN_PASSWORD) {
    return send(res, 503, { error: "Espace admin non configuré : ajoutez ADMIN_PASSWORD dans Vercel." });
  }
  let a = '';
  try { a = String(new URL(req.url, 'http://x').searchParams.get('a') || ''); } catch (e) { /* ignore */ }

  try {
    /* ---- Connexion ---- */
    if (a === 'login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée' });
      const who = ip(req), now = Date.now();
      const f = (fails.get(who) || []).filter((t) => now - t < 10 * 60 * 1000);
      if (f.length >= 8) return send(res, 429, { error: 'Trop d’essais. Réessayez dans quelques minutes.' });
      const pw = String(readBody(req).password || '');
      await new Promise((ok) => setTimeout(ok, 450));
      if (!pw || !safeEq(pw, process.env.ADMIN_PASSWORD)) {
        f.push(now); fails.set(who, f);
        return send(res, 401, { error: 'Mot de passe incorrect.' });
      }
      fails.delete(who);
      setSession(res, makeToken(), TTL);
      return send(res, 200, { ok: true });
    }
    if (a === 'logout') {
      setSession(res, '', 0);
      return send(res, 200, { ok: true });
    }

    /* ---- Tout le reste exige une session valide ---- */
    if (!checkToken(getCookie(req, COOKIE))) return send(res, 401, { error: 'Session expirée.' });

    if (a === 'me') return send(res, 200, { ok: true });

    if (a === 'list') {
      if (req.method !== 'GET') return send(res, 405, { error: 'Méthode non autorisée' });
      const rows = (await sql('SELECT ' + COLS + ' FROM rsvps ORDER BY created_at DESC LIMIT 2000')).map(cleanRow);
      let settings = null, stock = [];
      try {
        const s = await sql('SELECT places_fille, places_garcon, capacity, open, price_fille, price_garcon FROM event_settings WHERE id = 1');
        if (s[0]) settings = {
          places_fille: toInt(s[0].places_fille), places_garcon: toInt(s[0].places_garcon),
          capacity: toInt(s[0].capacity), open: toBool(s[0].open),
          price_fille: toInt(s[0].price_fille), price_garcon: toInt(s[0].price_garcon)
        };
      } catch (e) { /* réglages facultatifs */ }
      try {
        stock = (await sql('SELECT ticket, price, total FROM ticket_stock ORDER BY ticket'))
          .map((r) => ({ ticket: String(r.ticket), price: toInt(r.price), total: r.total === null || r.total === undefined ? null : toInt(r.total) }));
      } catch (e) { /* facultatif */ }
      return send(res, 200, { rows, settings, stock });
    }

    /* ---- Modifications (POST + en-tête X-Admin : protection CSRF en plus de SameSite) ---- */
    if (a === 'paid' || a === 'status') {
      if (req.method !== 'POST' || req.headers['x-admin'] !== '1') return send(res, 400, { error: 'Requête invalide' });
      const b = readBody(req);
      const id = Number(b.id);
      if (!Number.isSafeInteger(id) || id < 1) return send(res, 400, { error: 'Identifiant invalide' });
      let out;
      if (a === 'paid') {
        if (typeof b.paid !== 'boolean') return send(res, 400, { error: 'Valeur invalide' });
        out = await sql('UPDATE rsvps SET paid = $2::boolean, updated_at = now() WHERE id = $1::bigint RETURNING ' + COLS, [id, b.paid]);
      } else {
        if (STATUSES.indexOf(b.status) < 0) return send(res, 400, { error: 'Statut invalide' });
        out = await sql('UPDATE rsvps SET status = $2::text, updated_at = now() WHERE id = $1::bigint RETURNING ' + COLS, [id, b.status]);
      }
      if (!out[0]) return send(res, 404, { error: 'Réservation introuvable' });
      return send(res, 200, { row: cleanRow(out[0]) });
    }

    return send(res, 404, { error: 'Action inconnue' });
  } catch (e) {
    const code = String(e && e.message || '');
    if (code === 'DB_ENV') return send(res, 500, { error: 'Base de données non configurée (DATABASE_URL).' });
    return send(res, 500, { error: 'Erreur serveur. Réessayez.' });
  }
};
