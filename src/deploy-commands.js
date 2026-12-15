require('dotenv').config();
const { REST, Routes } = require('discord.js');
const { data } = require('./commands');

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID) throw new Error('DISCORD_TOKEN et CLIENT_ID requis dans .env');

const rest = new REST().setToken(DISCORD_TOKEN);
const route = GUILD_ID
  ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)
  : Routes.applicationCommands(CLIENT_ID);

rest.put(route, { body: [data.toJSON()] })
  .then(() => console.log(`Commandes déployées ${GUILD_ID ? '(serveur)' : '(globales)'}.`))
  .catch(console.error);
