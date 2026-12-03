# White Party — pack à envoyer à la RACINE du dépôt GitHub

À glisser à la racine de yem2/WHITE-PARTY, en remplaçant les fichiers existants :
- index.html, logo.png, logo.webp   → site (logo animé, consignes de paiement, lien « Mon ticket »)
- mon-ticket/index.html             → ESPACE INVITÉ  (https://white-party-rsvp.vercel.app/mon-ticket/)
- admin/index.html                  → TABLEAU DE BORD ADMIN (https://white-party-rsvp.vercel.app/admin/)
- api/rsvp.js, api/admin.js, api/_db.js, api/_ticket.js → serveur
- db/migration-reservation-24h.sql  → pour information (déjà appliqué à la base Neon)
Le dossier staff/ est déjà à la racine : ne pas y toucher. Supprimer le dossier src/.

## Vercel → Settings → Environment Variables
- ADMIN_PASSWORD : mot de passe de l'admin (obligatoire).
- ADMIN_SECRET   : texte aléatoire LONG, à ne plus jamais changer (recommandé) : il signe les liens
  « Mon ticket ». S'il change, les anciens liens ne marchent plus (les invités peuvent les retrouver
  avec leur téléphone + référence).
Puis Deployments → Redeploy, attendre « Ready ».

## Espace invité (/mon-ticket/)
- Après sa réservation, l'invité reçoit un lien personnel (mémorisé sur son téléphone) et un bouton « Suivre mon ticket ».
- En attente : compte à rebours de 24 h, montant, numéros Orange / MTN, bouton WhatsApp pour la preuve.
- Quand l'admin valide : la page se met à jour toute seule (toutes les 20 s), affiche « Paiement validé »,
  vibre / notifie si l'invité a activé les notifications, et montre le TICKET avec un code d'entrée à 6 caractères.
- Annulé ou expiré : message clair et bouton « Réserver à nouveau ».
- Perdu son lien : téléphone + référence (WP-0022) sur la même page.

## Tableau de bord admin (/admin/)
- Chiffres clés, barres de progression des places, onglets Réservations / Réglages.
- Recherche par nom, numéro, référence ou code d'entrée. Actualisation automatique toutes les 30 s.
- « Marquer payé » (après vérification dans l'historique Orange Money / MTN MoMo), puis
  « ✉ Prévenir : ticket validé » = message WhatsApp prêt avec le lien du ticket et le code d'entrée.
- « Relancer sur WhatsApp », « Prolonger de 24 h », « Annuler », « Rétablir », export CSV.
