# Natix-protect
🛡️ Natix Protect : Protège ton serveur contre les raids et les attaques nuke. 🚨 Détection automatique des arrivées massives, des spams et des suppressions de salons, rôles ou membres, avec réaction immédiate. 🔒 Sécurise ta communauté 24h/24 ! ✅

## Installation

1. Créer une application sur le [portail développeur Discord](https://discord.com/developers/applications), ajouter un bot et activer l'intent privilégié **Server Members**.
2. `cp .env.example .env` et renseigner `DISCORD_TOKEN`, `CLIENT_ID` (et `GUILD_ID` pour un déploiement instantané).
3. `npm install && npm run deploy && npm start`
4. Inviter le bot avec les permissions **Administrateur** (ou : Voir le journal d'audit, Gérer salons/rôles/serveur/webhooks, Bannir, Expulser, Modérer les membres, Gérer les messages), et **placer son rôle tout en haut** de la hiérarchie.

## Fonctionnalités

**Anti-nuke** (via le journal d'audit, seuils configurables) : suppression/création en masse de salons et de rôles, bans/kicks de masse, création de webhooks, ajout de bot non autorisé, octroi de la permission Administrateur à un rôle. Sanction : ban / kick / retrait des rôles. Les salons et rôles supprimés sont recréés.

**Anti-raid** : détection d'afflux massif (N arrivées en X secondes) → lockdown automatique (niveau de vérification max + invitations coupées) et sanction de la vague ; âge minimum des comptes ; anti mass-mention.

**Contrôle** : `/protect status | logchannel | whitelist | antinuke | antiraid | lockdown`. Seuls le propriétaire du serveur et la whitelist sont ignorés par la protection et peuvent configurer le bot.
