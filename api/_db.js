'use strict';
/* Accès Neon via l'API HTTP (aucune dépendance npm). Fichier partagé : le « _ » évite qu'il soit publié comme route. */
function conn() {
  const cs = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!cs) throw new Error('DB_ENV');
  return cs;
}
const norm = (ps) => (ps || []).map((v) => (v === null || v === undefined ? null : String(v)));
async function call(body) {
  const cs = conn();
  const r = await fetch('https://' + new URL(cs).hostname + '/sql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': cs,
      'Neon-Raw-Text-Output': 'true',
      'Neon-Array-Mode': 'true'
    },
    body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error('DB_HTTP_' + r.status + (j && j.message ? ':' + j.message : ''));
  return j;
}
function rowsOf(res) {
  const names = (res.fields || []).map((f) => f.name);
  return (res.rows || []).map((row) => (Array.isArray(row) ? Object.fromEntries(row.map((v, i) => [names[i], v])) : row));
}
/* Une requête */
async function sql(query, params) { return rowsOf(await call({ query, params: norm(params) })); }
/* Plusieurs requêtes dans UNE transaction : [[sql, params], ...] -> tableau de résultats */
async function tx(queries) {
  const j = await call({ queries: queries.map((q) => ({ query: q[0], params: norm(q[1]) })) });
  return (j.results || []).map(rowsOf);
}
const toBool = (v) => v === true || v === 't' || v === 'true';
const toInt = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };

/* Réglages + places restantes (calculées depuis les réservations « yes ») */
const HOLD_HOURS = 24;
/* Une réservation compte pour le stock si elle est payée, ou si son délai de 24 h n'est pas dépassé. */
const ACTIVE = "status = 'yes' AND (paid OR hold_until IS NULL OR hold_until > now())";
const INFO_SQL = `SELECT s.places_fille, s.places_garcon, s.capacity, s.open, s.price_fille, s.price_garcon,
  s.pay_orange, s.pay_mtn, s.wa_number, s.pay_orange_name, s.pay_mtn_name,
  COALESCE((SELECT SUM(qty_fille) FROM rsvps WHERE ${ACTIVE}), 0) AS sold_fille,
  COALESCE((SELECT SUM(qty_garcon) FROM rsvps WHERE ${ACTIVE}), 0) AS sold_garcon
  FROM event_settings s WHERE s.id = 1`;
/* Annule les réservations non payées dont le délai est dépassé (libère les tickets). */
async function expireHolds() {
  try {
    return await sql("UPDATE rsvps SET status = 'cancelled', updated_at = now() WHERE status = 'yes' AND NOT paid AND hold_until IS NOT NULL AND hold_until <= now() RETURNING id");
  } catch (e) { return []; }
}
function buildInfo(r) {
  if (!r) return { configured: false, open: false, left_fille: 0, left_garcon: 0, left_total: 0, price_fille: 5000, price_garcon: 10000, hold_hours: HOLD_HOURS, pay: { orange: '', mtn: '', whatsapp: '', orange_name: '', mtn_name: '' } };
  const pf = toInt(r.places_fille), pg = toInt(r.places_garcon), cap = toInt(r.capacity);
  const sf = toInt(r.sold_fille), sg = toInt(r.sold_garcon);
  const lf = Math.max(0, pf - sf), lg = Math.max(0, pg - sg);
  return {
    configured: pf + pg + cap > 0,
    open: toBool(r.open),
    left_fille: lf, left_garcon: lg,
    left_total: cap > 0 ? Math.max(0, cap - sf - sg) : lf + lg,
    price_fille: toInt(r.price_fille) || 5000, price_garcon: toInt(r.price_garcon) || 10000,
    hold_hours: HOLD_HOURS,
    pay: { orange: String(r.pay_orange || ''), mtn: String(r.pay_mtn || ''), whatsapp: String(r.wa_number || ''), orange_name: String(r.pay_orange_name || ''), mtn_name: String(r.pay_mtn_name || '') },
    places_fille: pf, places_garcon: pg, capacity: cap, sold_fille: sf, sold_garcon: sg
  };
}
async function readInfo() { await expireHolds(); return buildInfo((await sql(INFO_SQL))[0]); }

module.exports = { sql, tx, toBool, toInt, readInfo, buildInfo, expireHolds, INFO_SQL, HOLD_HOURS };
