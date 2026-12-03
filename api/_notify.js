'use strict';
/* Notifications WhatsApp via l'API Meta Cloud (aucune dépendance npm).
 * Variables Vercel (les mêmes que celles du compte WhatsApp Business déjà utilisé) :
 *   WHATSAPP_TOKEN            jeton d'accès permanent Meta
 *   WHATSAPP_PHONE_NUMBER_ID  identifiant du numéro WhatsApp Business
 *   WHATSAPP_API_VERSION      facultatif (défaut v21.0)
 *   WA_COUNTRY_CODE           facultatif : indicatif pays ajouté aux numéros locaux (ex. 237, 225)
 *   WA_TPL_RESERVATION / WA_TPL_VALIDATED / WA_TPL_LANG   facultatif : noms des modèles approuvés
 * Sans WHATSAPP_TOKEN ou WHATSAPP_PHONE_NUMBER_ID, rien n'est envoyé (le site fonctionne comme avant).
 * Un échec d'envoi n'empêche jamais une réservation ni une validation. */
const enabled = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

function toIntl(raw) {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  const cc = String(process.env.WA_COUNTRY_CODE || '').replace(/\D/g, '');
  if (cc && !d.startsWith(cc)) return cc + d.replace(/^0+/, '');
  return d;
}

async function post(body) {
  const v = process.env.WHATSAPP_API_VERSION || 'v21.0';
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch('https://graph.facebook.com/' + v + '/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.WHATSAPP_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ messaging_product: 'whatsapp' }, body)),
      signal: ctl.signal
    });
    return r.ok;
  } catch (e) { return false; } finally { clearTimeout(t); }
}

/* Modèle approuvé si configuré (obligatoire hors fenêtre de 24 h), sinon texte simple. */
async function send(to, tplEnv, params, text) {
  if (!enabled()) return false;
  const num = toIntl(to);
  if (num.length < 8) return false;
  const tpl = process.env[tplEnv];
  if (tpl) {
    return post({
      to: num, type: 'template',
      template: { name: tpl, language: { code: process.env.WA_TPL_LANG || 'fr' },
        components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }] }
    });
  }
  return post({ to: num, type: 'text', text: { body: text, preview_url: true } });
}

const fcfa = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA';

/* Réservation enregistrée -> invité + organisateurs */
async function reservation(o) {
  try {
    const first = String(o.name).split(' ')[0];
    const pay = [];
    if (o.pay.orange) pay.push('Orange Money : ' + o.pay.orange + (o.pay.orange_name ? ' (au nom de ' + o.pay.orange_name + ')' : ''));
    if (o.pay.mtn) pay.push('MTN MoMo : ' + o.pay.mtn + (o.pay.mtn_name ? ' (au nom de ' + o.pay.mtn_name + ')' : ''));
    const text = 'Bonjour ' + first + ', votre réservation White Party ' + o.ref + ' est enregistrée : ' + fcfa(o.total) +
      '.\nPayez dans les 24 h :\n' + (pay.join('\n') || 'les organisateurs vous enverront le numéro') +
      '\nPuis envoyez la capture ici. Suivi : ' + o.link;
    await send(o.phone, 'WA_TPL_RESERVATION', [first, o.ref, fcfa(o.total), pay.join(' / ') || '-', o.link], text);
    if (o.pay.whatsapp) {
      await send(o.pay.whatsapp, 'WA_TPL_RESERVATION', [o.name, o.ref, fcfa(o.total), o.phone, o.link],
        'Nouvelle réservation ' + o.ref + ' : ' + o.name + ' (' + o.phone + ') — ' + fcfa(o.total));
    }
  } catch (e) { /* jamais bloquant */ }
}

/* Paiement validé -> invité */
async function validated(o) {
  try {
    const first = String(o.name).split(' ')[0];
    const text = 'Bonjour ' + first + ', votre paiement est bien reçu ✅ Ticket White Party ' + o.ref +
      ' validé. Votre ticket : ' + o.link + ' — Code d’entrée : ' + o.code + '. Dress code : tout en blanc.';
    await send(o.phone, 'WA_TPL_VALIDATED', [first, o.ref, o.code, o.link], text);
  } catch (e) { /* jamais bloquant */ }
}

/* Rappel avant expiration -> invité */
async function reminder(o) {
  try {
    const first = String(o.name).split(' ')[0];
    const pay = [];
    if (o.pay.orange) pay.push('Orange Money : ' + o.pay.orange + (o.pay.orange_name ? ' (au nom de ' + o.pay.orange_name + ')' : ''));
    if (o.pay.mtn) pay.push('MTN MoMo : ' + o.pay.mtn + (o.pay.mtn_name ? ' (au nom de ' + o.pay.mtn_name + ')' : ''));
    const text = 'Bonjour ' + first + ', il vous reste environ ' + o.hours + ' h pour payer votre réservation White Party ' + o.ref +
      ' (' + fcfa(o.total) + '). Sinon elle sera annulée.\n' + pay.join('\n') + '\nEnvoyez ensuite la capture ici. Suivi : ' + o.link;
    return await send(o.phone, 'WA_TPL_REMINDER', [first, String(o.hours), o.ref, fcfa(o.total), pay.join(' / ') || '-', o.link], text);
  } catch (e) { return false; }
}

module.exports = { enabled, reservation, validated, reminder };
