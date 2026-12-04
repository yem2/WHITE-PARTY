'use strict';
/*
 * Contrôle à l'entrée : vérification d'un ticket (QR / code / nom / téléphone) et enregistrement des entrées.
 * Accès : mot de passe « porte » (DOOR_PASSWORD) ou mot de passe admin. Aucune action d'administration ici.
 * Anti-fraude : une entrée n'est enregistrée que pour un ticket PAYÉ, en une seule requête atomique
 * (impossible de dépasser le nombre de tickets, même avec deux téléphones qui scannent en même temps).
 */
const crypto = require('crypto');
const { sql, toBool, toInt, readInfo } = require('./_db');
const { codeFor, refOf, maskPhone } = require('./_ticket');

const COOKIE = 'wp_door';
const TTL = 12 * 3600;
const fails = new Map();

const COLS = 'id, name, phone, status, qty_fille, qty_garcon, paid, hold_until, entered, last_entry_at';
const ENTER_SQL = `WITH up AS (
  UPDATE rsvps SET entered = entered + $2::int, last_entry_at = now(), updated_at = now()
  WHERE id = $1::bigint AND status = 'yes' AND paid AND $2::int >= 1 AND entered + $2::int <= qty_fille + qty_garcon
  RETURNING ${COLS}
), lg AS (INSERT INTO door_log (rsvp_id, delta) SELECT id, $2::int FROM up)
SELECT * FROM up`;
const UNDO_SQL = `WITH up AS (
  UPDATE rsvps SET entered = entered - $2::int, last_entry_at = now(), updated_at = now()
  WHERE id = $1::bigint AND $2::int >= 1 AND entered >= $2::int
  RETURNING ${COLS}
), lg AS (INSERT INTO door_log (rsvp_id, delta) SELECT id, -$2::int FROM up)
SELECT * FROM up`;
const STATS_SQL = "SELECT COALESCE(SUM(qty_fille + qty_garcon) FILTER (WHERE status = 'yes' AND paid), 0) AS expected, COALESCE(SUM(entered), 0) AS entered FROM rsvps";
const RECENT_SQL = 'SELECT l.delta, l.created_at, r.name, r.id FROM door_log l JOIN rsvps r ON r.id = l.rsvp_id ORDER BY l.id DESC LIMIT 6';

function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}
function secret() { return process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD || process.env.DOOR_PASSWORD || ''; }
function sign(s) { return crypto.createHmac('sha256', secret()).update('door|' + s).digest('base64url'); }
function makeToken() {
  const p = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + TTL, s: 'door' })).toString('base64url');
  return p + '.' + sign(p);
}
function checkToken(t) {
  if (!t || typeof t !== 'string') return false;
  const i = t.indexOf('.');
  if (i < 1) return false;
  const p = t.slice(0, i), s = t.slice(i + 1);
  const a = Buffer.from(s), b = Buffer.from(sign(p));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { const j = JSON.parse(Buffer.from(p, 'base64url').toString()); return j.s === 'door' && j.exp > Date.now() / 1000; } catch (e) { return false; }
}
function getCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const k = part.slice(0, part.indexOf('=')).trim();
    if (k === name) return decodeURIComponent(part.slice(part.indexOf('=') + 1).trim());
  }
  return '';
}
function setSession(res, token, maxAge) {
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(token) + '; Path=/api/door; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAge);
}
function safeEq(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}
function parseTs(v) { return v ? new Date(String(v).replace(' ', 'T').replace(/\+00(:00)?$/, 'Z')) : null; }

function view(r, info) {
  const qf = toInt(r.qty_fille), qg = toInt(r.qty_garcon), people = qf + qg, entered = toInt(r.entered), paid = toBool(r.paid);
  const status = String(r.status || ''), hold = parseTs(r.hold_until);
  let state;
  if (status === 'yes' && paid) state = entered >= people ? 'full' : 'valid';
  else if (status === 'yes' && (!hold || hold.getTime() > Date.now())) state = 'unpaid';
  else if (status === 'no') state = 'no';
  else state = 'cancelled';
  const last = parseTs(r.last_entry_at);
  return {
    id: toInt(r.id), ref: refOf(toInt(r.id)), name: String(r.name || ''), phone_masked: maskPhone(String(r.phone || '')),
    qty_fille: qf, qty_garcon: qg, people, entered, remaining: Math.max(0, people - entered), state,
    total: qf * info.price_fille + qg * info.price_garcon,
    last_entry_at: last && !isNaN(last) ? last.toISOString() : null
  };
}
const likeEsc = (s) => s.replace(/[\\%_]/g, '\\$&');

async function search(q, info) {
  q = String(q || '').trim().slice(0, 40);
  if (q.length < 2) return [];
  let rows;
  if (/^[A-Z2-9]{6}$/i.test(q) && !/^\d+$/.test(q)) {
    const up = q.toUpperCase();
    rows = (await sql("SELECT " + COLS + " FROM rsvps WHERE status = 'yes' AND paid LIMIT 3000")).filter((r) => codeFor(toInt(r.id), String(r.phone || '')) === up);
  } else if (/^(wp-?)?0*\d{1,6}$/i.test(q)) {
    const id = parseInt(q.replace(/\D/g, ''), 10);
    rows = id > 0 ? await sql('SELECT ' + COLS + ' FROM rsvps WHERE id = $1::bigint', [id]) : [];
  } else if (/^[+\d\s()-]{7,}$/.test(q)) {
    rows = await sql('SELECT ' + COLS + " FROM rsvps WHERE regexp_replace(phone, '\\D', '', 'g') LIKE '%' || $1::text || '%' ORDER BY name LIMIT 8", [q.replace(/\D/g, '')]);
  } else {
    rows = await sql('SELECT ' + COLS + " FROM rsvps WHERE name ILIKE '%' || $1::text || '%' ESCAPE '\\' ORDER BY name LIMIT 8", [likeEsc(q)]);
  }
  return rows.slice(0, 8).map((r) => view(r, info));
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const doorPw = process.env.DOOR_PASSWORD, adminPw = process.env.ADMIN_PASSWORD;
  if (!doorPw && !adminPw) return send(res, 503, { error: 'Contrôle d’entrée non configuré (DOOR_PASSWORD ou ADMIN_PASSWORD manquant).' });
  let a = '', u;
  try { u = new URL(req.url, 'http://x'); a = String(u.searchParams.get('a') || ''); } catch (e) { u = new URL('http://x/'); }

  try {
    if (a === 'login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée' });
      const who = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x', now = Date.now();
      const f = (fails.get(who) || []).filter((t) => now - t < 10 * 60 * 1000);
      if (f.length >= 8) return send(res, 429, { error: 'Trop d’essais. Réessayez dans quelques minutes.' });
      const pw = String(readBody(req).password || '');
      await new Promise((ok) => setTimeout(ok, 450));
      const good = pw && ((doorPw && safeEq(pw, doorPw)) || (adminPw && safeEq(pw, adminPw)));
      if (!good) { f.push(now); fails.set(who, f); return send(res, 401, { error: 'Mot de passe incorrect.' }); }
      fails.delete(who);
      setSession(res, makeToken(), TTL);
      return send(res, 200, { ok: true });
    }
    if (a === 'logout') { setSession(res, '', 0); return send(res, 200, { ok: true }); }
    if (!checkToken(getCookie(req, COOKIE))) return send(res, 401, { error: 'Session expirée.' });
    if (a === 'me') return send(res, 200, { ok: true });

    if (a === 'stats') {
      const s = (await sql(STATS_SQL))[0] || {};
      let recent = [];
      try { recent = (await sql(RECENT_SQL)).map((r) => ({ id: toInt(r.id), name: String(r.name || ''), delta: toInt(r.delta), at: (parseTs(r.created_at) || new Date()).toISOString() })); } catch (e) { /* facultatif */ }
      return send(res, 200, { expected: toInt(s.expected), entered: toInt(s.entered), recent });
    }

    if (a === 'lookup') {
      const info = await readInfo();
      const c = String(u.searchParams.get('c') || '').trim();
      if (c) {
        const m = /^(\d{1,9})\.([A-Z2-9]{6})$/i.exec(c);
        if (!m) return send(res, 404, { error: 'QR code invalide.' });
        const id = parseInt(m[1], 10);
        const row = (await sql('SELECT ' + COLS + ' FROM rsvps WHERE id = $1::bigint', [id]))[0];
        if (!row || codeFor(id, String(row.phone || '')) !== m[2].toUpperCase()) return send(res, 404, { error: 'QR code invalide ou falsifié.' });
        return send(res, 200, { results: [view(row, info)], exact: true });
      }
      return send(res, 200, { results: await search(u.searchParams.get('q'), info), exact: false });
    }

    if (a === 'enter' || a === 'undo') {
      if (req.method !== 'POST' || req.headers['x-door'] !== '1') return send(res, 400, { error: 'Requête invalide' });
      const b = readBody(req), id = Number(b.id), n = Number(b.n);
      if (!Number.isSafeInteger(id) || id < 1 || !Number.isInteger(n) || n < 1 || n > 50) return send(res, 400, { error: 'Valeurs invalides' });
      const info = await readInfo();
      const out = await sql(a === 'enter' ? ENTER_SQL : UNDO_SQL, [id, n]);
      if (out[0]) return send(res, 200, { ok: true, row: view(out[0], info) });
      const row = (await sql('SELECT ' + COLS + ' FROM rsvps WHERE id = $1::bigint', [id]))[0];
      if (!row) return send(res, 404, { error: 'Réservation introuvable' });
      const v = view(row, info);
      let msg = a === 'undo' ? 'Aucune entrée à annuler.' : 'Entrée refusée.';
      if (a === 'enter') {
        if (v.state === 'unpaid') msg = 'Paiement non validé : orientez vers la caisse.';
        else if (v.state === 'cancelled' || v.state === 'no') msg = 'Réservation annulée.';
        else if (v.state === 'full') msg = 'Tout le groupe est déjà entré (' + v.entered + '/' + v.people + ').';
        else msg = 'Seulement ' + v.remaining + ' personne(s) restante(s) sur ce ticket.';
      }
      return send(res, 409, { error: msg, row: v });
    }
    return send(res, 404, { error: 'Action inconnue' });
  } catch (e) {
    return send(res, 500, { error: 'Erreur serveur. Réessayez.' });
  }
};
