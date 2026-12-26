const store = require('./store');

// Seuils selon la sensibilité. Si tu changes ces valeurs, mets aussi à jour docs/index.html.
const LEVELS = {
  low: { label: 'Faible', joins: 12, actions: 6, messages: 8, duplicates: 6, mentions: 10 },
  medium: { label: 'Moyenne', joins: 8, actions: 4, messages: 6, duplicates: 5, mentions: 6 },
  high: { label: 'Élevée', joins: 5, actions: 3, messages: 4, duplicates: 4, mentions: 4 },
};
const JOIN_WINDOW = 10_000;
const ACTION_WINDOW = 15_000;
const FLOOD_WINDOW = 5_000;
const DUPLICATE_WINDOW = 15_000;
const RAID_DURATION = 5 * 60_000;
const SPAM_TIMEOUT = 10 * 60_000;

const SANCTIONS = {
  standard: { label: 'Raid : expulser · Nuke : bannir', raid: 'kick', nuke: 'ban' },
  strict: { label: 'Raid : bannir · Nuke : bannir', raid: 'ban', nuke: 'ban' },
  soft: { label: 'Raid : expulser · Nuke : retirer les rôles', raid: 'kick', nuke: 'strip' },
};

/** Évènements récents par clé, sur une durée glissante. */
class Recent {
  constructor(ms) {
    this.ms = ms;
    this.map = new Map();
    setInterval(() => { for (const k of this.map.keys()) this.list(k); }, 60_000).unref();
  }

  list(key) {
    const min = Date.now() - this.ms;
    const kept = (this.map.get(key) ?? []).filter((e) => e.t > min);
    if (kept.length) this.map.set(key, kept);
    else this.map.delete(key);
    return kept;
  }

  add(key, value) {
    const list = [...this.list(key), { ...value, t: Date.now() }];
    this.map.set(key, list);
    return list;
  }

  clear(key) { this.map.delete(key); }
}

const isTrusted = (guild, userId) =>
  userId === guild.ownerId || userId === guild.client.user.id || store.get(guild.id).whitelist.includes(userId);

/** Écrit dans le salon de logs, ou en MP au propriétaire si ce salon n'est plus disponible. */
async function log(guild, title, text, color = 0xff5a36) {
  console.log(`[${guild.name}] ${title} : ${text}`);
  const message = { embeds: [{ title, description: text.slice(0, 4000), color, timestamp: new Date().toISOString() }] };
  try {
    const channel = guild.channels.cache.get(store.get(guild.id).logChannel);
    if (!channel) throw new Error('salon de logs absent');
    await channel.send(message);
  } catch {
    message.embeds[0].footer = { text: guild.name };
    await guild.client.users.send(guild.ownerId, message).catch(() => {});
  }
}

module.exports = {
  LEVELS, SANCTIONS, JOIN_WINDOW, ACTION_WINDOW, FLOOD_WINDOW, DUPLICATE_WINDOW, RAID_DURATION, SPAM_TIMEOUT,
  Recent, isTrusted, log,
};
