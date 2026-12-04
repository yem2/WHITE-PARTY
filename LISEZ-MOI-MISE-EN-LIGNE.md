# White Party — pack à envoyer à la RACINE du dépôt GitHub

Fichiers à glisser à la racine de yem2/WHITE-PARTY (remplacer l'existant) :
- index.html, logo.png, logo.webp  → site
- mon-ticket/index.html            → espace invité   (/mon-ticket/)
- admin/index.html                 → tableau de bord (/admin/)
- api/ (rsvp, admin, cron, _db, _ticket, _wa)  → serveur
- vercel.json                      → durée max des fonctions + cron quotidien de secours
- .github/workflows/rappels.yml    → tâche toutes les 15 min (voir plus bas)
- db/*.sql                         → pour information : DÉJÀ appliqués à la base Neon
Le dossier staff/ est déjà à la racine. Supprimer le dossier src/ s'il existe encore.

## Variables Vercel (projet white-party-rsvp → Settings → Environment Variables)
- ADMIN_PASSWORD  (obligatoire)  mot de passe de l'admin
- ADMIN_SECRET    (recommandé)   texte aléatoire long, à ne plus changer (signe les liens des tickets)
- GREEN_API_ID, GREEN_API_TOKEN, GREEN_API_URL  → mêmes valeurs que dans Location-Maison / OCTOPLUS
  (console Green API → votre instance). Sans elles : aucune notification, tout le reste fonctionne.
- CRON_SECRET     texte aléatoire long (protège /api/cron)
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
