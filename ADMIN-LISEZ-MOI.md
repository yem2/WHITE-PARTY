# Espace admin White Party — mise en place

Ajout 100 % séparé : le formulaire, `/api/rsvp` et la base ne sont pas modifiés.

## Fichiers
- `api/admin.js`      → à copier dans le dossier `api/` du dépôt (à côté de ton API actuelle)
- `src/admin/index.html` → page admin, accessible sur `https://TON-SITE/admin/`
- `src/index.html`, `src/logo.png`, `src/logo.webp` → nouveau logo animé (déjà livré)

## Variables à ajouter dans Vercel (Settings → Environment Variables)
- `ADMIN_PASSWORD` : le mot de passe de l'espace admin (long, unique). OBLIGATOIRE.
- `ADMIN_SECRET`   : texte aléatoire long (facultatif, renforce les sessions).
- `DATABASE_URL`   : déjà présente normalement (base Neon `white-party-rsvp`).
Puis redéployer. Sans `ADMIN_PASSWORD`, l'admin reste fermé.

## Ce que fait l'admin
Liste des réponses, chiffres (réservations, tickets, encaissé, reste à encaisser), recherche,
filtres, marquer payé / en attente, annuler ou rétablir une réservation, lien WhatsApp, export CSV.
Aucune suppression définitive : annuler = statut `cancelled` (libère les tickets).
Les réglages (places, prix, ouverture) sont affichés en lecture seule.

## Vérification après déploiement
1. Ouvrir /admin/ → saisir le mot de passe → la liste s'affiche.
2. Le formulaire public fonctionne toujours comme avant.
3. Si l'admin répond « Erreur serveur » : vérifier `DATABASE_URL` dans Vercel.
4. Si /api/admin donne une erreur de module : le projet est en ESM ("type":"module"), me le dire.

## Nom du compte Orange Money / MTN MoMo
- Exécuter une fois `db/migration-noms-comptes.sql` dans Neon (SQL Editor) AVANT de déployer.
- Admin → Réglages : chaque numéro doit avoir le nom du titulaire (obligatoire). Il s'affiche après le numéro sur le site, dans « Mon ticket » et dans les messages de relance WhatsApp.

## Notifications WhatsApp automatiques (API Meta Cloud)
Variables Vercel : WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID (les mêmes que le compte WhatsApp Business déjà configuré),
WA_COUNTRY_CODE (indicatif pays pour les numéros locaux). Facultatif : WA_TPL_RESERVATION, WA_TPL_VALIDATED, WA_TPL_LANG (modèles approuvés Meta).
Envois : réservation enregistrée → invité + organisateurs ; paiement validé dans l'admin → invité (lien du ticket + code).
Sans ces variables, rien ne change.

## Contrôle d'entrée (/entree/)
Exécuter `db/migration-entree-rappel.sql` dans Neon AVANT de déployer. Page mobile : connexion avec le mot de passe admin, puis saisie du code à 6 caractères du ticket (ou WP-0022) → « Ticket valide », « Déjà utilisé » ou « Non payé ». Un groupe peut entrer en plusieurs fois (compteur par réservation).

## Rappel avant expiration
Variable Vercel : CRON_SECRET (texte aléatoire long). `vercel.json` lance /api/cron-reminders chaque heure : un WhatsApp unique aux non-payés dont il reste moins de 4 h.
Vercel Hobby n'autorise qu'un cron par jour : dans ce cas, appeler `https://TON-SITE/api/cron-reminders?key=CRON_SECRET` toutes les heures avec cron-job.org (gratuit).
Modèle Meta facultatif : WA_TPL_REMINDER (6 paramètres : prénom, heures, réf., montant, paiement, lien).
