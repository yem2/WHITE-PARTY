'use strict';
/*
 * White Party — API d'administration (fichier AUTONOME, ne modifie pas /api/rsvp).
 * Variables d'environnement Vercel :
 *   ADMIN_PASSWORD (obligatoire)  mot de passe de l'espace admin
 *   ADMIN_SECRET   (facultatif)   clé de signature des sessions (sinon dérivée du mot de passe)
 *   DATABASE_URL   (déjà présente) chaîne de connexion Neon
 * Aucune dépendance npm (voir _db.js).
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
const { sql, toBool, toInt, readInfo, expireHolds } = require('./_db');
const { tokenFor, codeFor } = require('./_ticket');
const wa = require('./_wa');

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
    updated_at: r.updated_at || null,
    ticket_path: '/mon-ticket/?r=' + toInt(r.id) + '&t=' + tokenFor(toInt(r.id), String(r.phone || '')),
    code: codeFor(toInt(r.id), String(r.phone || '')),
    entered: toInt(r.entered),
    wa: (() => { try { return r.wa ? JSON.parse(r.wa) : null; } catch (e) { return null; } })(),
    hold_until: r.hold_until ? new Date(String(r.hold_until).replace(' ', 'T').replace(/\+00(:00)?$/, 'Z')).toISOString() : null
  };
}
const COLS = 'id, name, phone, status, qty_fille, qty_garcon, paid, note, created_at, updated_at, hold_until, entered';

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
      await expireHolds();
      let raw;
      try {
        raw = await sql('SELECT ' + COLS.split(', ').map((c) => 'r.' + c).join(', ') + ", (SELECT row_to_json(n) FROM (SELECT kind, ok, detail, created_at FROM notifications WHERE rsvp_id = r.id ORDER BY id DESC LIMIT 1) n) AS wa FROM rsvps r ORDER BY r.created_at DESC LIMIT 2000");
      } catch (e) {
        raw = await sql('SELECT ' + COLS + ' FROM rsvps ORDER BY created_at DESC LIMIT 2000');
      }
      const rows = raw.map(cleanRow);
      const info = await readInfo();
      const settings = info.configured || info.places_fille !== undefined ? {
        places_fille: info.places_fille || 0, places_garcon: info.places_garcon || 0, capacity: info.capacity || 0,
        open: info.open, price_fille: info.price_fille, price_garcon: info.price_garcon,
        left_fille: info.left_fille, left_garcon: info.left_garcon, left_total: info.left_total,
        pay_orange: info.pay.orange, pay_mtn: info.pay.mtn, wa_number: info.pay.whatsapp,
        pay_orange_name: info.pay.orange_name, pay_mtn_name: info.pay.mtn_name
      } : null;
      return send(res, 200, { rows, settings });
    }

    /* ---- Réglages de l'événement (places, capacité, prix, ouverture) ---- */
    if (a === 'settings') {
      if (req.method !== 'POST' || req.headers['x-admin'] !== '1') return send(res, 400, { error: 'Requête invalide' });
      const b = readBody(req);
      const int = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : null; };
      const pf = int(b.places_fille, 100000), pg = int(b.places_garcon, 100000), cap = int(b.capacity, 100000);
      const prf = int(b.price_fille, 10000000), prg = int(b.price_garcon, 10000000);
      const phoneField = (v) => { const t = String(v == null ? '' : v).trim(); return /^[0-9+ ]{0,20}$/.test(t) ? t : null; };
      const payO = phoneField(b.pay_orange), payM = phoneField(b.pay_mtn), wa = phoneField(b.wa_number);
      const nameField = (v) => { const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return /^[\p{L}\p{M}0-9 .'’-]{0,60}$/u.test(t) ? t : null; };
      const nameO = nameField(b.pay_orange_name), nameM = nameField(b.pay_mtn_name);
      if ([pf, pg, cap, prf, prg].some((v) => v === null) || typeof b.open !== 'boolean' || [payO, payM, wa, nameO, nameM].some((v) => v === null)) {
        return send(res, 400, { error: 'Valeurs invalides : nombres positifs, numéros (chiffres, + et espaces) et noms de titulaires (lettres uniquement).' });
      }
      const out = await sql(
        'UPDATE event_settings SET places_fille = $1::int, places_garcon = $2::int, capacity = $3::int, open = $4::boolean, price_fille = $5::int, price_garcon = $6::int, pay_orange = $7::text, pay_mtn = $8::text, wa_number = $9::text, pay_orange_name = $10::text, pay_mtn_name = $11::text, updated_at = now() WHERE id = 1 RETURNING id',
        [pf, pg, cap, b.open, prf, prg, payO, payM, wa, nameO, nameM]);
      if (!out[0]) return send(res, 404, { error: 'Réglages introuvables.' });
      return send(res, 200, { info: await readInfo() });
    }

    /* ---- Modifications (POST + en-tête X-Admin : protection CSRF en plus de SameSite) ---- */
    if (a === 'paid' || a === 'status' || a === 'extend') {
      if (req.method !== 'POST' || req.headers['x-admin'] !== '1') return send(res, 400, { error: 'Requête invalide' });
      const b = readBody(req);
      const id = Number(b.id);
      if (!Number.isSafeInteger(id) || id < 1) return send(res, 400, { error: 'Identifiant invalide' });
      let out;
      if (a === 'paid') {
        if (typeof b.paid !== 'boolean') return send(res, 400, { error: 'Valeur invalide' });
        out = await sql("UPDATE rsvps SET paid = $2::boolean, hold_until = CASE WHEN $2::boolean THEN hold_until ELSE now() + interval '24 hours' END, updated_at = now() WHERE id = $1::bigint RETURNING " + COLS, [id, b.paid]);
      } else if (a === 'extend') {
        out = await sql("UPDATE rsvps SET hold_until = now() + interval '24 hours', updated_at = now() WHERE id = $1::bigint AND status = 'yes' AND NOT paid RETURNING " + COLS, [id]);
      } else {
        if (STATUSES.indexOf(b.status) < 0) return send(res, 400, { error: 'Statut invalide' });
        out = await sql("UPDATE rsvps SET status = $2::text, hold_until = CASE WHEN $2::text = 'yes' AND NOT paid THEN now() + interval '24 hours' ELSE hold_until END, updated_at = now() WHERE id = $1::bigint RETURNING " + COLS, [id, b.status]);
      }
      if (!out[0]) return send(res, 404, { error: 'Réservation introuvable' });
      const row = cleanRow(out[0]);
      let sent = null;
      if (a === 'paid' && b.paid === true) {
        const info = await readInfo();
        const d = { id: row.id, name: row.name, phone: row.phone, qf: row.qty_fille, qg: row.qty_garcon, pay: info.pay, base: wa.siteUrl(req) };
        d.total = d.qf * info.price_fille + d.qg * info.price_garcon;
        sent = await wa.withTimeout(wa.notify('validated', String(Date.now()), d, wa.msgValidated(d)), 6000);
      }
      return send(res, 200, { row, wa_result: sent ? { ok: !!sent.ok, detail: sent.detail } : null });
    }

    /* ---- WhatsApp : état de la connexion, message test, renvoi ---- */
    if (a === 'wa_status') return send(res, 200, await wa.status());
    if (a === 'wa_test' || a === 'wa_send') {
      if (req.method !== 'POST' || req.headers['x-admin'] !== '1') return send(res, 400, { error: 'Requête invalide' });
      const b = readBody(req);
      if (a === 'wa_test') {
        const r = await wa.sendText(String(b.phone || ''), '✅ Test White Party : les notifications WhatsApp fonctionnent.');
        return send(res, 200, { ok: r.ok, detail: r.detail });
      }
      const id = Number(b.id);
      if (!Number.isSafeInteger(id) || id < 1) return send(res, 400, { error: 'Identifiant invalide' });
      const got = await sql('SELECT ' + COLS + ' FROM rsvps WHERE id = $1::bigint', [id]);
      if (!got[0]) return send(res, 404, { error: 'Réservation introuvable' });
      const row = cleanRow(got[0]);
      if (row.status !== 'yes') return send(res, 400, { error: 'Seules les réservations actives peuvent être relancées.' });
      const info = await readInfo();
      const d = { id: row.id, name: row.name, phone: row.phone, qf: row.qty_fille, qg: row.qty_garcon, pay: info.pay, base: wa.siteUrl(req), hold: row.hold_until ? new Date(row.hold_until) : null };
      d.total = d.qf * info.price_fille + d.qg * info.price_garcon;
      const r = await wa.withTimeout(wa.notify('manual', String(Date.now()), d, row.paid ? wa.msgValidated(d) : wa.msgReminder(d)), 6000);
      return send(res, 200, { ok: !!(r && r.ok), detail: r ? r.detail : 'délai dépassé' });
    }

    return send(res, 404, { error: 'Action inconnue' });
  } catch (e) {
    const code = String(e && e.message || '');
    if (code === 'DB_ENV') return send(res, 500, { error: 'Base de données non configurée (DATABASE_URL).' });
    return send(res, 500, { error: 'Erreur serveur. Réessayez.' });
  }
};
