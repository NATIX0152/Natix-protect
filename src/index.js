const { Client, GatewayIntentBits, ActivityType, Events } = require('discord.js');

try { process.loadEnvFile(); } catch { /* pas de .env : variables de l'hébergeur */ }

if (!process.env.DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN manquant : ajoute-le dans le fichier .env ou chez ton hébergeur.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // privilégié
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privilégié
  ],
  allowedMentions: { parse: [] },
});

require('./setup').register(client);
require('./antiraid').register(client);
require('./antinuke').register(client);
require('./antispam').register(client);

client.once(Events.ClientReady, () => {
  client.user.setActivity('+setup', { type: ActivityType.Listening });
  console.log(`Connecté : ${client.user.tag}, ${client.guilds.cache.size} serveur(s)`);
  console.log(`Inviter le bot : https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot&permissions=8`);
});

client.on(Events.Error, (e) => console.error(e));
process.on('unhandledRejection', (e) => console.error('Erreur non gérée :', e));

client.login(process.env.DISCORD_TOKEN).catch((e) => {
  if (/disallowed intents/i.test(e.message)) {
    console.error('Active « Server Members Intent » et « Message Content Intent » sur https://discord.com/developers/applications (onglet Bot).');
  } else console.error('Connexion impossible :', e.message);
  process.exit(1);
});
