# Natix Protect

Bot Discord anti-raid, anti-nuke et anti-spam. Une seule commande : `+setup`.

## Ce que fait le bot

| Protection | Détecte | Réagit |
|---|---|---|
| Anti-raid | beaucoup d'arrivées en 10 s | expulse ou bannit la vague, met les invitations en pause et refuse les arrivées pendant 5 min |
| Anti-nuke | suppressions, créations, bans, expulsions ou webhooks en série, purge, bot ajouté sans autorisation | bannit l'auteur (ou retire ses rôles), supprime ses créations, recrée les salons et les rôles |
| Anti-spam | flood, messages répétés, mentions en masse | efface les messages, sourdine de 10 min |

Le premier `+setup` active tout, crée un salon privé `natix-logs` et affiche un panneau pour régler les protections, la sensibilité, les sanctions, la liste de confiance et le salon de logs. Seul le **propriétaire du serveur** peut l'utiliser.

**Limites :** les messages des salons supprimés sont perdus, et les rôles recréés doivent être redonnés aux membres. L'anti-spam ignore les membres qui ont la permission « Gérer les messages ».

## Installation

Il faut Node.js 20.12 ou plus.

1. Crée une application sur <https://discord.com/developers/applications>. Dans l'onglet **Bot**, copie le token et active **Server Members Intent** et **Message Content Intent**.
2. Copie `.env.example` en `.env` et colle le token après `DISCORD_TOKEN=`.
3. Lance `npm install`, puis `npm start`.
4. Ouvre le lien d'invitation affiché dans la console.
5. Sur ton serveur, place le rôle du bot **tout en haut** de la liste des rôles.
6. Écris `+setup`, puis ajoute tes autres bots de modération à la liste de confiance.

Le bot doit tourner en permanence. Les réglages sont dans `data/config.json` : si ton hébergeur efface les fichiers à chaque redémarrage, mets `DATA_DIR` sur un dossier permanent.

## Site

Le site est le fichier `docs/index.html`. Colle l'Application ID du bot dans `CLIENT_ID`, en bas du fichier, pour que le bouton « Ajouter à Discord » marche.

Pour le mettre en ligne avec GitHub Pages : **Settings > Pages > Deploy from a branch**, puis choisis la branche et le dossier `/docs`.

## Tests

`npm test`
