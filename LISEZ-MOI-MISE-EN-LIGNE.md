# White Party — pack à envoyer à la RACINE du dépôt GitHub

Fichiers à glisser à la racine de yem2/WHITE-PARTY (remplacer l'existant) :
- index.html, logo.png, logo.webp  → site
- mon-ticket/index.html            → espace invité   (/mon-ticket/)
- porte/index.html                 → CONTRÔLE À L'ENTRÉE (/porte/)
- qr.js                            → générateur de QR code (sans dépendance)
- admin/index.html                 → tableau de bord (/admin/)
- api/ (rsvp, admin, door, cron, _db, _ticket, _wa)  → serveur
- vercel.json                      → durée max des fonctions + cron quotidien de secours
- .github/workflows/rappels.yml    → tâche toutes les 15 min (voir plus bas)
- db/*.sql                         → pour information : DÉJÀ appliqués à la base Neon

⚠️ Envoyer TOUS les fichiers (surtout qr.js, le dossier porte/ et api/door.js) : sans eux, le ticket n'affiche
que le code à 6 caractères, sans QR code.
Vérification après déploiement : ouvrir /qr.js (doit afficher du code) et /porte/ (doit afficher la connexion).
Le dossier staff/ est déjà à la racine. Supprimer le dossier src/ s'il existe encore.

## Variables Vercel (projet white-party-rsvp → Settings → Environment Variables)
- ADMIN_PASSWORD  (obligatoire)  mot de passe de l'admin
- ADMIN_SECRET    (recommandé)   texte aléatoire long, à ne plus changer (signe les liens des tickets)
- GREEN_API_ID, GREEN_API_TOKEN, GREEN_API_URL  → mêmes valeurs que dans Location-Maison / OCTOPLUS
  (console Green API → votre instance). Sans elles : aucune notification, tout le reste fonctionne.
- CRON_SECRET     texte aléatoire long (protège /api/cron)
- DOOR_PASSWORD   (recommandé) mot de passe donné aux personnes de l'accueil : il ne donne accès QU'AU contrôle d'entrée
  (le mot de passe admin fonctionne aussi à la porte)
Puis Redeploy.

## Rappels automatiques toutes les 15 minutes (GitHub Actions)
1. GitHub → dépôt → Settings → Secrets and variables → Actions → New repository secret :
   nom CRON_SECRET, valeur = la MÊME que dans Vercel.
2. Le fichier .github/workflows/rappels.yml s'exécute tout seul (onglet Actions pour vérifier).
Sans cela, les annulations et rappels ne partent que lors d'une visite de l'admin / d'une réservation,
et au plus une fois par jour grâce au cron Vercel.

## Messages WhatsApp envoyés automatiquement
1. Réservation enregistrée : récapitulatif, montant, numéros Orange / MTN, délai 24 h, lien « Mon ticket ».
2. 6 h avant la fin du délai, sans paiement : rappel.
3. Paiement validé par l'admin : « ticket validé » + code d'entrée + lien.
4. Délai dépassé : annulation + invitation à réserver à nouveau.
Jamais de doublon (journal « notifications »). Un échec WhatsApp n'empêche JAMAIS la réservation :
il apparaît dans l'admin (⚠) avec un bouton pour renvoyer ou un lien WhatsApp manuel.
Admin → Réglages → « Notifications WhatsApp » : état de la connexion + message test.

## Bonnes pratiques WhatsApp (important)
Green API passe par un numéro WhatsApp ordinaire : à utiliser uniquement pour ces messages transactionnels
(personnes qui viennent de réserver), jamais en envoi de masse, pour ne pas risquer le blocage du numéro.
Vérifier dans la console Green API que votre formule autorise assez de contacts.

## Contrôle à l'entrée (/porte/)
- Le ticket validé affiche un QR code (et un code à 6 caractères). Le QR contient le lien /porte/?c=...
- L'accueil se connecte avec DOOR_PASSWORD, puis : scanner avec l'appareil photo du téléphone (la page s'ouvre
  toute seule sur la fiche), ou bouton « Scanner » (Chrome Android), ou recherche par nom / téléphone / WP-0022 / code.
- Écrans : ✅ valide (choisir combien de personnes entrent), ⛔ déjà entré, 💰 paiement non validé (vers la caisse),
  ❌ annulé, ❌ QR faux. Un ticket de 3 personnes peut entrer en plusieurs fois ; jamais plus que le nombre de tickets,
  même si deux téléphones scannent en même temps. « Annuler 1 entrée » corrige une erreur. Historique conservé.
- Admin : compteur « Entrés à la porte » et nombre d'entrés par réservation.

## Numéros de dépôt avec nom du titulaire
Admin → Réglages : pour Orange Money et MTN MoMo, saisir le numéro ET le nom du titulaire du compte.
Ils s'affichent ensemble sur l'écran de réservation, sur « Mon ticket » et dans les messages WhatsApp,
avec le rappel « Vérifiez que le nom du compte correspond avant d'envoyer ».
