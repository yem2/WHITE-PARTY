'use strict';
/*
 * White Party — API publique des réservations (contrat attendu par index.html).
 *   GET  /api/rsvp?a=info  -> disponibilités (aucune donnée personnelle)
 *   POST /api/rsvp         -> enregistre / modifie une réponse (clé = numéro de téléphone)
 * Garde-fou anti-survente : verrou + contrôle des places dans la MÊME transaction.
 */
const { tx, toBool, toInt, readInfo, buildInfo } = require('./_db');

const hits = new Map(); // limitation au mieux, par instance
function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}
function samePhoneKey(raw) {
  const s = String(raw || '').trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return (s.startsWith('+') ? '+' : '') + digits;
}
function qty(v) { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 10 ? n : null; }

/* Verrou, puis écriture conditionnelle : n'écrit que si les places suffisent (ou si la réponse est « non »). */
const LOCK_SQL = 'SELECT pg_advisory_xact_lock(727001)';
const UPSERT_SQL = `
WITH s AS (SELECT places_fille, places_garcon, capacity, open, price_fille, price_garcon FROM event_settings WHERE id = 1),
sold AS (
  SELECT COALESCE(SUM(qty_fille), 0)::int AS f, COALESCE(SUM(qty_garcon), 0)::int AS g
  FROM rsvps WHERE status = 'yes' AND phone <> $1::text
),
chk AS (
  SELECT s.*, sold.f, sold.g,
    ($4::text = 'no') OR (
      s.open
      AND (s.places_fille + s.places_garcon + s.capacity) > 0
      AND $5::int <= s.places_fille - sold.f
      AND $6::int <= s.places_garcon - sold.g
      AND (s.capacity = 0 OR $5::int + $6::int <= s.capacity - sold.f - sold.g)
    ) AS ok
  FROM s, sold
),
up AS (
  INSERT INTO rsvps (name, phone, status, ticket, guests, note, qty_fille, qty_garcon, paid)
  SELECT $2::text, $1::text, $4::text, '', $5::int + $6::int, $3::text, $5::int, $6::int, false
  FROM chk WHERE chk.ok
  ON CONFLICT (phone) DO UPDATE SET
    name = EXCLUDED.name,
    status = EXCLUDED.status,
    guests = EXCLUDED.guests,
    note = EXCLUDED.note,
    qty_fille = EXCLUDED.qty_fille,
    qty_garcon = EXCLUDED.qty_garcon,
    paid = CASE
      WHEN EXCLUDED.status = 'yes' AND rsvps.status = 'yes'
           AND rsvps.qty_fille = EXCLUDED.qty_fille AND rsvps.qty_garcon = EXCLUDED.qty_garcon THEN rsvps.paid
      WHEN EXCLUDED.status = 'yes' THEN false
      ELSE rsvps.paid END,
    updated_at = now()
  RETURNING id, status, qty_fille, qty_garcon
)
SELECT up.id, up.status, up.qty_fille, up.qty_garcon, chk.ok, chk.open, chk.price_fille, chk.price_garcon
FROM chk LEFT JOIN up ON true`;

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      let a = '';
      try { a = String(new URL(req.url, 'http://x').searchParams.get('a') || ''); } catch (e) { /* ignore */ }
      if (a === 'info') return send(res, 200, await readInfo());
      return send(res, 404, { error: 'Introuvable' });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée' });

    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try { ok = new URL(origin).host === req.headers.host; } catch (e) { ok = false; }
      if (!ok) return send(res, 403, { error: 'Origine refusée' });
    }
    const who = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
    const now = Date.now();
    const h = (hits.get(who) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (h.length >= 25) return send(res, 429, { error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
    h.push(now); hits.set(who, h);

    const b = readBody(req);
    if (clean(b.website, 50)) return send(res, 200, { ok: true, total: 0, ref: 'WP-0000' }); // piège anti-robot

    const name = clean(b.name, 80);
    const phone = samePhoneKey(b.phone);
    const status = b.status === 'yes' || b.status === 'no' ? b.status : '';
    const note = clean(b.note, 300);
    let qf = qty(b.qty_fille), qg = qty(b.qty_garcon);
    if (name.length < 2) return send(res, 400, { error: 'Indiquez votre nom.' });
    if (!phone) return send(res, 400, { error: 'Indiquez un numéro de téléphone valide.' });
    if (!status) return send(res, 400, { error: 'Choisissez si vous venez ou non.' });
    if (qf === null || qg === null) return send(res, 400, { error: 'Quantité de tickets invalide.' });
    if (status === 'no') { qf = 0; qg = 0; }
    if (status === 'yes' && qf + qg < 1) return send(res, 400, { error: 'Choisissez au moins un ticket.' });

    const out = await tx([[LOCK_SQL, []], [UPSERT_SQL, [phone, name, note, status, qf, qg]]]);
    const row = (out[1] || [])[0];
    if (!row || !toBool(row.ok)) {
      const info = await readInfo();
      let msg = 'Plus assez de tickets disponibles. Vérifiez les places restantes.';
      if (!info.configured) msg = 'Les réservations ouvriront très bientôt.';
      else if (!info.open) msg = 'Les réservations sont fermées pour le moment.';
      return send(res, 409, { error: msg, info });
    }
    const id = toInt(row.id);
    const total = status === 'yes' ? qf * toInt(row.price_fille) + qg * toInt(row.price_garcon) : 0;
    return send(res, 200, { ok: true, total, ref: 'WP-' + String(id).padStart(4, '0') });
  } catch (e) {
    return send(res, 500, { error: 'Erreur serveur. Réessayez dans un instant.' });
  }
};
