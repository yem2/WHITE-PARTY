'use strict';
/*
 * Notifications WhatsApp via Green API (même service que Location-Maison / OCTOPLUS).
 * Variables : GREEN_API_ID, GREEN_API_TOKEN, GREEN_API_URL (ou GREENAPI_*). Sans elles, rien n'est envoyé.
 * Règles : messages transactionnels uniquement (la personne vient de réserver), faible volume,
 * jamais de doublon (journal « notifications »), un échec n'empêche JAMAIS la réservation.
 */
const { sql, toInt } = require('./_db');
const { tokenFor, codeFor, refOf, enabled: ticketsEnabled } = require('./_ticket');

function cfg() {
  const id = process.env.GREEN_API_ID || process.env.GREENAPI_ID;
  const token = process.env.GREEN_API_TOKEN || process.env.GREENAPI_TOKEN;
  const url = process.env.GREEN_API_URL || process.env.GREENAPI_URL || 'https://api.green-api.com';
  if (!id || !token) return null;
  return { id: String(id).trim(), token: String(token).trim(), url: String(url).trim().replace(/\/+$/, '') };
}
const configured = () => !!cfg();

/* Numéro international sans « + » ; 9 chiffres commençant par 6 = format local camerounais */
function digitsFor(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 9 && d[0] === '6') d = '237' + d;
  return d.length >= 10 && d.length <= 15 ? d : '';
}
async function gcall(path, body, timeoutMs) {
  const c = cfg();
  if (!c) throw new Error('WA_CONFIG');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs || 4000);
  try {
    const r = await fetch(c.url + '/waInstance' + c.id + '/' + path + '/' + c.token, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('WA_HTTP_' + r.status);
    return j;
  } finally { clearTimeout(t); }
}
function errDetail(e) {
  const m = String(e && e.message || '');
  if (e && e.name === 'AbortError') return 'délai dépassé';
  if (m === 'WA_HTTP_401' || m === 'WA_HTTP_403') return 'identifiants Green API refusés';
  if (m === 'WA_HTTP_466' || m === 'WA_HTTP_429') return 'quota / limite Green API atteint';
  if (m.startsWith('WA_HTTP_')) return 'erreur Green API ' + m.slice(8);
  return 'envoi impossible';
}
async function status() {
  if (!configured()) return { configured: false, state: 'not_configured', number: '' };
  let st = 'error', number = '';
  try { st = String((await gcall('getStateInstance', null, 4000)).stateInstance || 'unknown'); } catch (e) { st = 'error'; }
  if (st === 'authorized') {
    try { const w = await gcall('getWaSettings', null, 4000); const wid = String(w.wid || '').replace(/@.*/, ''); number = wid.length > 6 ? '+' + wid.slice(0, wid.length - 4).replace(/\d/g, '•') + wid.slice(-4) : ''; } catch (e) { /* facultatif */ }
  }
  return { configured: true, state: st, number };
}
async function sendText(phone, text) {
  if (!configured()) return { ok: false, detail: 'WhatsApp non configuré' };
  const d = digitsFor(phone);
  if (!d) return { ok: false, detail: 'numéro invalide' };
  try {
    try {
      const ck = await gcall('checkWhatsapp', { phoneNumber: Number(d) }, 3000);
      if (ck && ck.existsWhatsapp === false) return { ok: false, detail: "ce numéro n'a pas WhatsApp" };
    } catch (e) { /* si la vérification échoue, on tente l'envoi */ }
    const j = await gcall('sendMessage', { chatId: d + '@c.us', message: text }, 4500);
    return j && j.idMessage ? { ok: true, detail: 'envoyé' } : { ok: false, detail: 'réponse inattendue' };
  } catch (e) { return { ok: false, detail: errDetail(e) }; }
}

/* ---------- textes ---------- */
const fcfa = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA';
const first = (n) => String(n || '').trim().split(/\s+/)[0] || '';
function when(d) {
  try { return new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return ''; }
}
function tickets(d) { const t = []; if (d.qf) t.push(d.qf + ' fille'); if (d.qg) t.push(d.qg + ' garçon'); return t.join(' + '); }
function payLines(d) {
  const p = d.pay || {}, o = [];
  if (p.orange) o.push('• Orange Money : *' + p.orange + '*' + (p.orange_name ? '\n   au nom de *' + p.orange_name + '*' : ''));
  if (p.mtn) o.push('• MTN MoMo : *' + p.mtn + '*' + (p.mtn_name ? '\n   au nom de *' + p.mtn_name + '*' : ''));
  if (!o.length) return '• (le numéro de paiement vous sera communiqué ici)';
  return o.join('\n') + '\n⚠️ Vérifiez que le nom du compte correspond avant d\'envoyer.';
}
function siteUrl(req) {
  if (process.env.SITE_URL) return String(process.env.SITE_URL).replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (req && req.headers && req.headers.host) return 'https://' + req.headers.host;
  return 'https://white-party-rsvp.vercel.app';
}
function link(d) { return ticketsEnabled() ? d.base + '/mon-ticket/?r=' + d.id + '&t=' + tokenFor(d.id, d.phone) : d.base + '/mon-ticket/'; }
function msgReceived(d) {
  return 'Bonjour ' + first(d.name) + ' 🤍\nVotre réservation *White Party* est enregistrée (réf. *' + refOf(d.id) + '*) :\n• ' + tickets(d) + '\n• Montant : *' + fcfa(d.total) + '*\n\n' +
    '⏳ Vous avez *24 h* pour payer' + (d.hold ? ' (avant ' + when(d.hold) + ')' : '') + ' :\n' + payLines(d) + '\n\n' +
    'Envoyez ensuite la capture du paiement ici, avec la référence ' + refOf(d.id) + '. Sans paiement, la réservation est annulée automatiquement.\n\n' +
    'Suivre mon ticket : ' + link(d);
}
function msgReminder(d) {
  return '⏰ Rappel White Party\nBonjour ' + first(d.name) + ', votre réservation *' + refOf(d.id) + '* (' + tickets(d) + ') expire' + (d.hold ? ' le ' + when(d.hold) : ' bientôt') + '.\n' +
    'Montant à payer : *' + fcfa(d.total) + '*\n' + payLines(d) + '\n\n' +
    'Envoyez la capture du paiement ici. Passé ce délai, elle sera annulée automatiquement.\n' + link(d);
}
function msgValidated(d) {
  return '✅ Paiement validé !\nBonjour ' + first(d.name) + ', votre ticket *White Party* ' + refOf(d.id) + ' (' + tickets(d) + ') est confirmé.\n' +
    'Code d\'entrée : *' + codeFor(d.id, d.phone) + '*\nDress code : tout en blanc 🤍\n\nVotre ticket : ' + link(d) + '\nÀ très vite !';
}
function msgExpired(d) {
  return 'Bonjour ' + first(d.name) + ', votre réservation White Party *' + refOf(d.id) + '* a été annulée faute de paiement dans les 24 h, et vos tickets ont été libérés.\n' +
    'S\'il reste des places, vous pouvez réserver à nouveau : ' + d.base + '/';
}

/* ---------- journal + envoi sans doublon ---------- */
async function claim(rsvpId, kind, key) {
  const r = await sql('INSERT INTO notifications (rsvp_id, kind, key) VALUES ($1::bigint, $2::text, $3::text) ON CONFLICT (rsvp_id, kind, key) DO NOTHING RETURNING id', [rsvpId, kind, key]);
  return r[0] ? toInt(r[0].id) : 0;
}
async function record(nid, res) {
  try { await sql('UPDATE notifications SET ok = $2::boolean, detail = $3::text WHERE id = $1::bigint', [nid, !!res.ok, String(res.detail || '').slice(0, 200)]); } catch (e) { /* journal facultatif */ }
}
/* Envoie une fois par (réservation, type, clé). Ne lève jamais d'exception. */
async function notify(kind, key, d, text) {
  if (!configured()) return { ok: false, skipped: true, detail: 'WhatsApp non configuré' };
  let nid = 0;
  try { nid = await claim(d.id, kind, key); } catch (e) { return { ok: false, detail: 'journal indisponible' }; }
  if (!nid) return { ok: true, skipped: true, detail: 'déjà envoyé' };
  const res = await sendText(d.phone, text);
  await record(nid, res);
  return res;
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

/* ---------- tâches planifiées : annulations + rappels (réservations en attente) ---------- */
const PICK = (kind, cond) => `
WITH picked AS (
  SELECT r.id, r.hold_until FROM rsvps r
  WHERE ${cond}
    AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.rsvp_id = r.id AND n.kind = '${kind}' AND n.key = r.hold_until::text)
  ORDER BY r.hold_until LIMIT $1::int
), ins AS (
  INSERT INTO notifications (rsvp_id, kind, key) SELECT id, '${kind}', hold_until::text FROM picked
  ON CONFLICT (rsvp_id, kind, key) DO NOTHING RETURNING id, rsvp_id
)
SELECT ins.id AS nid, r.id, r.name, r.phone, r.qty_fille, r.qty_garcon, r.hold_until FROM ins JOIN rsvps r ON r.id = ins.rsvp_id`;
const EXPIRED_SQL = PICK('expired', "r.status = 'cancelled' AND NOT r.paid AND r.hold_until IS NOT NULL AND r.hold_until <= now() AND r.hold_until > now() - interval '3 days'");
const REMINDER_SQL = PICK('reminder', "r.status = 'yes' AND NOT r.paid AND r.hold_until IS NOT NULL AND r.hold_until > now() AND r.hold_until <= now() + interval '6 hours'");

function parseTs(v) { return v ? new Date(String(v).replace(' ', 'T').replace(/\+00(:00)?$/, 'Z')) : null; }
async function runBatch(kind, query, max, info, base, gapMs) {
  const rows = await sql(query, [max]);
  const out = [];
  for (const r of rows) {
    const d = { id: toInt(r.id), name: String(r.name || ''), phone: String(r.phone || ''), qf: toInt(r.qty_fille), qg: toInt(r.qty_garcon), hold: parseTs(r.hold_until), pay: info.pay, base };
    d.total = d.qf * info.price_fille + d.qg * info.price_garcon;
    const res = await sendText(d.phone, kind === 'expired' ? msgExpired(d) : msgReminder(d));
    await record(toInt(r.nid), res);
    out.push({ id: d.id, ok: res.ok, detail: res.detail });
    if (gapMs) await new Promise((ok) => setTimeout(ok, gapMs));
  }
  return out;
}
async function runScheduled(info, base, opts) {
  const max = (opts && opts.max) || 5, gap = opts && opts.gap !== undefined ? opts.gap : 700;
  if (!configured()) return { configured: false, expired: [], reminders: [] };
  const expired = await runBatch('expired', EXPIRED_SQL, max, info, base, gap);
  const reminders = await runBatch('reminder', REMINDER_SQL, Math.max(0, max - expired.length), info, base, gap);
  return { configured: true, expired, reminders };
}

module.exports = { configured, status, sendText, notify, withTimeout, digitsFor, siteUrl, parseTs,
  msgReceived, msgReminder, msgValidated, msgExpired, runScheduled, EXPIRED_SQL, REMINDER_SQL };
