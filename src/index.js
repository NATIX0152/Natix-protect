require('dotenv').config();
const { Client, GatewayIntentBits, Partials, ActivityType, MessageFlags } = require('discord.js');
const commands = require('./commands');

if (!process.env.DISCORD_TOKEN) throw new Error('DISCORD_TOKEN manquant (voir .env.example)');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // intent privilégié : à activer dans le portail développeur
    GatewayIntentBits.GuildModeration, // bans
    GatewayIntentBits.GuildWebhooks,
    GatewayIntentBits.GuildMessages,
  ],
  partials: [Partials.Channel],
});

require('./modules/antinuke').register(client);
require('./modules/antiraid').register(client);

client.once('clientReady', async () => {
  client.user.setActivity('🛡️ vos serveurs', { type: ActivityType.Watching });
  console.log(`Connecté en tant que ${client.user.tag}`);
  // charge les membres pour la détection de vague de raid
  for (const g of client.guilds.cache.values()) g.members.fetch().catch(() => {});
});

client.on('interactionCreate', async (i) => {
  if (!i.isChatInputCommand() || i.commandName !== 'protect' || !i.guild) return;
  try {
    await commands.execute(client, i);
  } catch (err) {
    console.error(err);
    const msg = { content: '❌ Erreur interne.', flags: MessageFlags.Ephemeral };
    (i.deferred || i.replied ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
client.login(process.env.DISCORD_TOKEN);
