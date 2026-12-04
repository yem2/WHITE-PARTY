'use strict';
/* Tâche planifiée : annule les réservations non payées après 24 h et envoie les rappels / avis WhatsApp.
   Appelée par GitHub Actions (toutes les 15 min) et par le cron quotidien Vercel — protégée par CRON_SECRET. */
const crypto = require('crypto');
const { readInfo, expireHolds } = require('./_db');
const { runScheduled, siteUrl } = require('./_wa');

function safeEq(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return send(res, 503, { error: 'CRON_SECRET manquant' });
  if (!safeEq(String(req.headers.authorization || ''), 'Bearer ' + secret)) return send(res, 401, { error: 'Non autorisé' });
  try {
    await expireHolds();
    const info = await readInfo();
    const out = await runScheduled(info, siteUrl(req));
    return send(res, 200, { ok: true, configured: out.configured, expired: out.expired.length, reminders: out.reminders.length, failures: out.expired.concat(out.reminders).filter((x) => !x.ok).length });
  } catch (e) {
    return send(res, 500, { error: 'Erreur serveur' });
  }
};
