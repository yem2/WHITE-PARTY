'use strict';
/* Jetons de ticket : lien secret et infalsifiable par réservation (aucune colonne en base). */
const crypto = require('crypto');

function secret() {
  return process.env.TICKET_SECRET || process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD || '';
}
function enabled() { return !!secret(); }
function tokenFor(id, phone) {
  if (!enabled()) return '';
  return crypto.createHmac('sha256', secret()).update('ticket|' + id + '|' + phone).digest('base64url').slice(0, 24);
}
function checkToken(id, phone, token) {
  if (!enabled() || typeof token !== 'string' || token.length !== 24) return false;
  const a = Buffer.from(tokenFor(id, phone)), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/* Code court affiché sur le ticket validé (vérifiable par l'admin) */
function codeFor(id, phone) {
  if (!enabled()) return '';
  const h = crypto.createHmac('sha256', secret()).update('code|' + id + '|' + phone).digest();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[h[i] % alphabet.length];
  return out;
}
const refOf = (id) => 'WP-' + String(id).padStart(4, '0');
function maskPhone(p) {
  const d = String(p || '');
  return d.length > 6 ? d.slice(0, 4) + ' •• •• ' + d.slice(-2) : '••••';
}
module.exports = { enabled, tokenFor, checkToken, codeFor, refOf, maskPhone };
