# ISGE-BF Ressources — offert par ACTE

Site statique hébergé sur GitHub Pages.

- `index.html` : le site public (emploi du temps, nouveautés, anciens sujets, TD, conseils).
- `admin.html` : l'espace admin. On y dépose le PDF hebdomadaire de l'emploi du temps (lu automatiquement), les sujets/TD et les annonces.
- `data.json` : toutes les données du site, mises à jour par l'admin.
- `files/` : les PDF envoyés depuis l'admin.
- `edt-extract.js` + `vendor/` : lecture du PDF d'emploi du temps dans le navigateur (pdf.js, aucun service externe).

## Connexion à l'admin
Il faut un jeton GitHub « fine-grained » limité à ce dépôt, avec la permission **Contents : Read and write**.
Le jeton reste dans le navigateur de l'appareil utilisé ; chaque admin peut avoir le sien.
Après une publication, le site se met à jour en 1 à 2 minutes.
