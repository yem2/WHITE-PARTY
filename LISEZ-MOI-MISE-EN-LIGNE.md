# White Party — pack à envoyer à la RACINE du dépôt GitHub

Contenu (à glisser à la racine de yem2/WHITE-PARTY, en remplaçant les fichiers existants) :
- index.html, logo.png, logo.webp   → site avec le nouveau logo animé
- api/rsvp.js, api/_db.js           → API des réservations (compatible avec le formulaire)
- api/admin.js                      → API de l'espace admin
- admin/index.html                  → espace admin (https://white-party-rsvp.vercel.app/admin/)
Le dossier staff/ est déjà à la racine : ne pas y toucher.

## Étapes
1. GitHub → Add file → Upload files : envoyer tout ce contenu (dossiers api/ et admin/ compris).
2. Supprimer le dossier src/ du dépôt (ancienne copie qui n'est pas publiée).
3. Vercel → Settings → Environment Variables : ajouter ADMIN_PASSWORD (mot de passe long).
   DATABASE_URL doit déjà exister. Puis attendre le déploiement (Ready).
4. Ouvrir /admin/ → se connecter → Réglages : indiquer les places, la capacité, les prix,
   cocher « Réservations ouvertes » → Enregistrer. Tant que ce n'est pas fait, le site affiche
   « Les réservations ouvriront très bientôt ».
5. Tester une réservation avec ton numéro, puis la retrouver dans /admin/.
