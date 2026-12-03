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
