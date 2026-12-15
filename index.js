try { require('dotenv').config(); } catch { /* dotenv facultatif */ }
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const cfg = require('./src/config');
const protect = require('./src/protect');

if (!cfg.token) {
  console.error('DISCORD_TOKEN manquant : ajoute-le dans l\'onglet Environnement de ton hébergeur.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
  // Peu de cache = moins de RAM (l'hébergeur n'a que 256 Mo).
  sweepers: { messages: { interval: 300, lifetime: 300 } },
});

protect.register(client);
client.once('ready', () => console.log(`Natix Protect connecté en tant que ${client.user.tag}`));
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e));
client.login(cfg.token);
