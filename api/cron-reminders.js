'use strict';
/* Rappel WhatsApp aux réservations non payées dont le délai de 24 h se termine dans moins de 4 h (une seule fois chacune).
 * Appelé chaque heure par Vercel Cron (vercel.json) avec CRON_SECRET, ou par un service externe : /api/cron-reminders?key=CRON_SECRET */
const crypto = require('crypto');
const { sql, toInt, readInfo } = require('./_db');
const { tokenFor } = require('./_ticket');
const notify = require('./_notify');

const eq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }

module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return send(res, 503, { error: 'CRON_SECRET non configuré.' });
  let key = '';
  try { key = String(new URL(req.url, 'http://x').searchParams.get('key') || ''); } catch (e) { /* ignore */ }
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!(bearer && eq(bearer, secret)) && !(key && eq(key, secret))) return send(res, 401, { error: 'Non autorisé' });
  if (!notify.enabled()) return send(res, 200, { sent: 0, note: 'WhatsApp non configuré' });
  try {
    const info = await readInfo(); // annule d'abord les réservations déjà expirées
    const rows = await sql(
      "UPDATE rsvps SET reminded_at = now() WHERE id IN (SELECT id FROM rsvps WHERE status = 'yes' AND NOT paid AND hold_until IS NOT NULL " +
      "AND hold_until > now() AND hold_until <= now() + interval '4 hours' AND reminded_at IS NULL ORDER BY hold_until LIMIT 30) " +
      "RETURNING id, name, phone, qty_fille, qty_garcon, hold_until");
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    let sent = 0;
    await Promise.all(rows.map(async (r) => {
      const id = toInt(r.id), qf = toInt(r.qty_fille), qg = toInt(r.qty_garcon);
      const ms = new Date(String(r.hold_until).replace(' ', 'T').replace(/\+00(:00)?$/, 'Z')).getTime() - Date.now();
      const ok = await notify.reminder({
        name: String(r.name || ''), phone: String(r.phone || ''), ref: 'WP-' + String(id).padStart(4, '0'),
        hours: Math.max(1, Math.ceil(ms / 3600000)), total: qf * info.price_fille + qg * info.price_garcon, pay: info.pay,
        link: 'https://' + host + '/mon-ticket/?r=' + id + '&t=' + tokenFor(id, String(r.phone || ''))
      });
      if (ok) sent++;
    }));
    return send(res, 200, { found: rows.length, sent });
  } catch (e) { return send(res, 500, { error: 'Erreur serveur.' }); }
};
