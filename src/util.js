const { AuditLogEvent, PermissionFlagsBits } = require('discord.js');

const state = {
  lockdown: new Map(), // guildId -> timestamp de fin
};

/** Fenêtre glissante : renvoie true si la limite est dépassée. */
const hits = new Map();
function rateExceeded(key, max, perSeconds) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < perSeconds * 1000);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > max;
}
function resetRate(key) {
  hits.delete(key);
}

/** Retrouve l'auteur d'une action via le journal d'audit. */
async function findExecutor(guild, type, targetId) {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;
  try {
    // petite attente : le journal d'audit peut avoir quelques ms de retard
    await new Promise((r) => setTimeout(r, 700));
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    const entry = logs.entries.find(
      (e) => Date.now() - e.createdTimestamp < 15000 && (!targetId || e.target?.id === targetId),
    );
    return entry?.executor ?? null;
  } catch {
    return null;
  }
}

function isTrusted(guild, cfg, userId, client) {
  return (
    userId === guild.ownerId || userId === client.user.id || cfg.whitelist.includes(userId)
  );
}

async function log(guild, cfg, text) {
  console.log(`[${guild.name}] ${text}`);
  if (!cfg.logChannel) return;
  const ch = guild.channels.cache.get(cfg.logChannel);
  if (ch?.isTextBased()) ch.send({ content: text.slice(0, 1900), allowedMentions: { parse: [] } }).catch(() => {});
}

module.exports = { state, rateExceeded, resetRate, findExecutor, isTrusted, log, AuditLogEvent };
