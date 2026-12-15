const { AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const cfg = require('./config');

// Fenêtres glissantes en mémoire : aucune base de données dans le chemin critique.
class Window {
  constructor(max, perMs) { this.max = max; this.perMs = perMs; this.map = new Map(); }
  // Ajoute un évènement ; renvoie la liste des entrées si le seuil est atteint.
  hit(key, value) {
    const now = Date.now();
    const arr = (this.map.get(key) || []).filter((e) => now - e.t < this.perMs);
    arr.push({ t: now, v: value });
    this.map.set(key, arr);
    return arr.length >= this.max ? arr : null;
  }
  reset(key) { this.map.delete(key); }
  sweep() {
    const now = Date.now();
    for (const [k, a] of this.map) {
      const f = a.filter((e) => now - e.t < this.perMs);
      if (f.length) this.map.set(k, f); else this.map.delete(k);
    }
  }
}

const spamWin = new Window(cfg.spam.messages, cfg.spam.perMs);
const joinWin = new Window(cfg.raid.joins, cfg.raid.perMs);
const nukeWin = new Window(cfg.nuke.actions, cfg.nuke.perMs);
const busy = new Set(); // verrou anti-doublon par utilisateur
setInterval(() => { spamWin.sweep(); joinWin.sweep(); nukeWin.sweep(); }, 60000).unref();

const trusted = (guild, id) =>
  id === guild.ownerId || id === guild.client.user.id || cfg.whitelist.has(id);

async function alert(guild, text) {
  console.log(`[${guild.name}] ${text}`);
  if (!cfg.logChannelId) return;
  const ch = guild.channels.cache.get(cfg.logChannelId);
  if (ch?.isTextBased()) ch.send(`🛡️ ${text}`).catch(() => {});
}

// ---------- Anti-spam ----------
async function onMessage(msg) {
  if (!msg.guild || msg.author.bot || !msg.member) return;
  if (trusted(msg.guild, msg.author.id)) return;

  const tooManyMentions = msg.mentions.users.size + msg.mentions.roles.size >= cfg.spam.mentions
    || msg.mentions.everyone && !msg.member.permissions.has(PermissionFlagsBits.MentionEveryone);
  const hits = spamWin.hit(`${msg.guild.id}:${msg.author.id}`, { c: msg.channelId, id: msg.id });
  if (!hits && !tooManyMentions) return;

  const key = `spam:${msg.author.id}`;
  if (busy.has(key)) return;
  busy.add(key);
  try {
    // 1) Sanction d'abord (rapide) ...
    const punish = msg.member.timeout(cfg.spam.timeoutMs, 'Natix Protect : spam').catch(() => {});
    // 2) ... puis nettoyage en lot, par salon.
    const byChannel = new Map();
    for (const { v } of hits || []) {
      if (!byChannel.has(v.c)) byChannel.set(v.c, []);
      byChannel.get(v.c).push(v.id);
    }
    byChannel.set(msg.channelId, [...(byChannel.get(msg.channelId) || []), msg.id]);
    await Promise.all([...byChannel].map(([cid, ids]) =>
      msg.guild.channels.cache.get(cid)?.bulkDelete([...new Set(ids)], true).catch(() => {})));
    await punish;
    spamWin.reset(`${msg.guild.id}:${msg.author.id}`);
    alert(msg.guild, `Spam : ${msg.author.tag} mis en sourdine.`);
  } finally { setTimeout(() => busy.delete(key), 3000); }
}

// ---------- Anti-raid ----------
async function onJoin(member) {
  const { guild } = member;
  if (member.user.bot || trusted(guild, member.id)) return;
  if (cfg.raid.minAccountAgeMs && Date.now() - member.user.createdTimestamp < cfg.raid.minAccountAgeMs) {
    return member.kick('Natix Protect : compte trop récent').catch(() => {});
  }
  const hits = joinWin.hit(guild.id, member.id);
  if (!hits) return;
  const ids = [...new Set(hits.map((h) => h.v))];
  joinWin.reset(guild.id);
  markRaid(guild.id);
  alert(guild, `RAID détecté : ${ids.length} arrivées en ${cfg.raid.perMs / 1000}s, bannissement.`);
  await Promise.all(ids.map((id) =>
    guild.members.ban(id, { reason: 'Natix Protect : raid', deleteMessageSeconds: 3600 }).catch(() => {})));
}

// Les arrivées suivantes pendant le raid sont aussi bannies (fenêtre de 60 s).
const raidUntil = new Map();
function markRaid(guildId) { raidUntil.set(guildId, Date.now() + 60000); }
function inRaid(guildId) { return (raidUntil.get(guildId) ?? 0) > Date.now(); }

// ---------- Anti-nuke ----------
async function executorOf(guild, type, targetId) {
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 3 });
    const e = logs.entries.find((x) => Date.now() - x.createdTimestamp < 8000 && (!targetId || x.targetId === targetId));
    return e?.executorId || null;
  } catch { return null; }
}

async function nukeCheck(guild, type, targetId, restore) {
  // Restauration lancée en parallèle de l'identification du coupable.
  const restoring = restore ? restore().catch(() => {}) : null;
  const uid = await executorOf(guild, type, targetId);
  if (!uid || trusted(guild, uid)) return restoring;
  const hits = nukeWin.hit(`${guild.id}:${uid}`, type);
  if (hits) {
    nukeWin.reset(`${guild.id}:${uid}`);
    const key = `nuke:${uid}`;
    if (!busy.has(key)) {
      busy.add(key);
      alert(guild, `NUKE détecté : <@${uid}> banni.`);
      await guild.members.ban(uid, { reason: 'Natix Protect : nuke' }).catch(() => {});
      setTimeout(() => busy.delete(key), 5000);
    }
  }
  return restoring;
}

const onChannelDelete = (ch) => {
  if (!ch.guild) return;
  const data = {
    name: ch.name, type: ch.type, parent: ch.parentId, position: ch.rawPosition,
    topic: ch.topic ?? undefined, nsfw: ch.nsfw, bitrate: ch.bitrate, userLimit: ch.userLimit,
    rateLimitPerUser: ch.rateLimitPerUser,
    permissionOverwrites: ch.permissionOverwrites?.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })),
  };
  return nukeCheck(ch.guild, AuditLogEvent.ChannelDelete, ch.id, async () => {
    if (data.parent && !ch.guild.channels.cache.has(data.parent)) data.parent = null;
    await ch.guild.channels.create({ ...data, reason: 'Natix Protect : restauration' });
  });
};

const onRoleDelete = (role) => {
  const data = { name: role.name, color: role.color, hoist: role.hoist, permissions: role.permissions, mentionable: role.mentionable };
  return nukeCheck(role.guild, AuditLogEvent.RoleDelete, role.id, async () => {
    await role.guild.roles.create({ ...data, reason: 'Natix Protect : restauration' });
  });
};

const onChannelCreate = (ch) => ch.guild && nukeCheck(ch.guild, AuditLogEvent.ChannelCreate, ch.id, null);
const onBan = (ban) => nukeCheck(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id, null);
const onMemberRemove = (m) => nukeCheck(m.guild, AuditLogEvent.MemberKick, m.id, null);

function register(client) {
  client.on('messageCreate', (m) => onMessage(m).catch(console.error));
  client.on('guildMemberAdd', (m) => {
    if (inRaid(m.guild.id) && !m.user.bot && !trusted(m.guild, m.id)) {
      return m.ban({ reason: 'Natix Protect : raid en cours' }).catch(() => {});
    }
    onJoin(m).catch(console.error);
  });
  client.on('channelDelete', (c) => onChannelDelete(c)?.catch?.(console.error));
  client.on('roleDelete', (r) => onRoleDelete(r).catch(console.error));
  client.on('channelCreate', (c) => onChannelCreate(c)?.catch?.(console.error));
  client.on('guildBanAdd', (b) => onBan(b).catch(console.error));
  client.on('guildMemberRemove', (m) => onMemberRemove(m).catch(console.error));
}

module.exports = { register, markRaid };
