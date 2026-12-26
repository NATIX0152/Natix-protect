const { PermissionFlagsBits } = require('discord.js');
const store = require('./store');
const { LEVELS, FLOOD_WINDOW, DUPLICATE_WINDOW, SPAM_TIMEOUT, Recent, isTrusted, log } = require('./common');

const recent = new Recent(DUPLICATE_WINDOW);
const handling = new Set(); // membres en cours de sanction

function detect(list, msg, limits) {
  if (msg.mentions.users.size + msg.mentions.roles.size >= limits.mentions) return 'mentions en masse';
  if (list.filter((e) => e.t > Date.now() - FLOOD_WINDOW).length >= limits.messages) return 'trop de messages';
  const { text } = list.at(-1);
  if (text && list.filter((e) => e.text === text).length >= limits.duplicates) return 'message répété';
  return null;
}

async function onMessage(msg) {
  if (!msg.guild || msg.author.bot || msg.webhookId || !msg.member) return;
  const { guild, author, member } = msg;
  const cfg = store.get(guild.id);
  if (!cfg.antispam || isTrusted(guild, author.id)) return;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return;

  const key = `${guild.id}:${author.id}`;
  if (handling.has(key)) {
    await msg.delete().catch(() => {}); // envoyé avant que la sourdine prenne effet
    return;
  }

  const list = recent.add(key, { id: msg.id, channel: msg.channelId, text: msg.content.trim().toLowerCase() });
  const reason = detect(list, msg, LEVELS[cfg.level]);
  if (!reason) return;

  handling.add(key);
  recent.clear(key);
  try {
    const muted = member.timeout(SPAM_TIMEOUT, `Natix Protect : ${reason}`).then(() => true, () => false);
    const byChannel = group(list);
    await Promise.all([...byChannel].map(([id, entries]) =>
      guild.channels.cache.get(id)?.bulkDelete(entries.map((e) => e.id), true).catch(() => {})));
    await log(guild, 'Spam bloqué', `<@${author.id}> (\`${author.id}\`) : ${reason}. `
      + ((await muted) ? `En sourdine ${SPAM_TIMEOUT / 60_000} minutes.` : 'Sourdine impossible : place mon rôle plus haut.'));
  } finally {
    setTimeout(() => handling.delete(key), 3000).unref();
  }
}

// Regroupe les messages par salon (Map.groupBy demande Node 21).
function group(list) {
  const map = new Map();
  for (const e of list) map.set(e.channel, [...(map.get(e.channel) ?? []), e]);
  return map;
}

function register(client) {
  client.on('messageCreate', (m) => onMessage(m).catch(console.error));
}

module.exports = { register };
