const { AuditLogEvent: A, ChannelType } = require('discord.js');
const store = require('./store');
const { LEVELS, SANCTIONS, ACTION_WINDOW, Recent, isTrusted, log } = require('./common');

// Poids de chaque action dans le compteur commun d'un membre.
const WEIGHTS = {
  [A.ChannelDelete]: 1, [A.RoleDelete]: 1, [A.MemberBanAdd]: 1, [A.MemberKick]: 1,
  [A.ChannelCreate]: 1, [A.RoleCreate]: 1, [A.WebhookCreate]: 1,
  [A.ChannelUpdate]: 0.4, [A.RoleUpdate]: 0.4, // les modifications normales sont plus fréquentes
};

const actions = new Recent(ACTION_WINDOW);
const deleted = new Recent(120_000); // copies des salons et rôles supprimés, par serveur
const offenders = new Map(); // serveur:membre -> { entries, timer }

// ---------- Copies ----------
function onChannelDelete(ch) {
  if (!ch.guild || !store.get(ch.guild.id).antinuke) return;
  const category = ch.type === ChannelType.GuildCategory;
  deleted.add(ch.guild.id, {
    kind: 'channel', id: ch.id, category, parent: ch.parentId,
    children: category ? [...ch.children.cache.keys()] : [],
    overwrites: ch.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield })),
    data: {
      name: ch.name, type: ch.type, position: ch.rawPosition,
      ...(!category && {
        topic: ch.topic ?? undefined, nsfw: ch.nsfw, rateLimitPerUser: ch.rateLimitPerUser || undefined,
        bitrate: ch.bitrate, userLimit: ch.userLimit,
      }),
    },
  });
}

function onRoleDelete(role) {
  if (role.managed || !store.get(role.guild.id).antinuke) return;
  deleted.add(role.guild.id, {
    kind: 'role', id: role.id,
    data: {
      name: role.name, colors: role.colors, hoist: role.hoist, mentionable: role.mentionable,
      permissions: role.permissions.bitfield, position: role.rawPosition,
    },
  });
}

// ---------- Détection ----------
// Discord envoie chaque entrée du journal d'audit en direct, avec son auteur.
async function onAudit(entry, guild) {
  const cfg = store.get(guild.id);
  const userId = entry.executorId;
  if (!cfg.antinuke || !userId || isTrusted(guild, userId)) return;

  if (entry.action === A.BotAdd) {
    if (isTrusted(guild, entry.targetId)) return;
    const ok = await guild.members.kick(entry.targetId, 'Natix Protect : bot non autorisé').then(() => true, () => false);
    await log(guild, ok ? 'Bot refusé' : 'Bot non autorisé',
      `<@${entry.targetId}> a été ajouté par <@${userId}>, qui n'est pas dans la liste de confiance. `
      + (ok ? 'Le bot a été expulsé.' : 'Je n\'ai pas pu l\'expulser : place mon rôle plus haut.'));
    return;
  }

  // Une purge expulse beaucoup de membres en une seule action.
  const weight = entry.action === A.MemberPrune ? Number(entry.extra?.removed ?? 1) : WEIGHTS[entry.action];
  if (!weight) return;

  const key = `${guild.id}:${userId}`;
  const known = offenders.get(key);
  if (known) { // déjà repéré : on annule aussi ce qui arrive en retard
    known.entries.push(entry);
    known.timer.refresh();
    return;
  }

  const list = actions.add(key, { entry, weight });
  if (list.reduce((sum, e) => sum + e.weight, 0) < LEVELS[cfg.level].actions - 1e-9) return;

  actions.clear(key);
  const offender = { entries: list.map((e) => e.entry) };
  offender.timer = setTimeout(() => {
    offenders.delete(key);
    repair(guild, offender.entries).catch(console.error);
  }, 3000);
  offenders.set(key, offender);

  const result = await punish(guild, userId, SANCTIONS[cfg.sanction].nuke);
  await log(guild, 'Nuke détecté', `<@${userId}> (\`${userId}\`) : trop d'actions sensibles en moins de ${ACTION_WINDOW / 1000} s.\n${result}`);
}

async function punish(guild, userId, action) {
  const reason = 'Natix Protect : nuke';
  try {
    if (action === 'strip') {
      const member = await guild.members.fetch(userId);
      if (!member.user.bot) { // le rôle propre à un bot ne peut pas être retiré
        await member.roles.set(member.roles.cache.filter((r) => r.managed), reason);
        return 'Ses rôles ont été retirés.';
      }
    }
    await guild.members.ban(userId, { reason });
    return 'Compte banni.';
  } catch {
    return '**Sanction impossible.** Place mon rôle tout en haut de la liste et donne-moi la permission Administrateur.';
  }
}

// ---------- Réparation ----------
async function repair(guild, entries) {
  const reason = 'Natix Protect : réparation après un nuke';
  const targets = (type) => new Set(entries.filter((e) => e.action === type).map((e) => e.targetId));
  const madeChannels = targets(A.ChannelCreate);
  const madeRoles = targets(A.RoleCreate);
  const lostChannels = targets(A.ChannelDelete);
  const lostRoles = targets(A.RoleDelete);

  let removed = 0;
  for (const [ids, manager] of [[madeChannels, guild.channels], [madeRoles, guild.roles]]) {
    for (const id of ids) {
      if (manager.cache.has(id)) await manager.delete(id, reason).then(() => { removed++; }, () => {});
    }
  }

  const copies = deleted.list(guild.id);
  const roles = copies.filter((c) => c.kind === 'role' && lostRoles.has(c.id) && !madeRoles.has(c.id));
  const channels = copies.filter((c) => c.kind === 'channel' && lostChannels.has(c.id) && !madeChannels.has(c.id));
  const newIds = new Map(); // ancien id -> nouvel id
  const failed = [];

  for (const r of roles.sort((a, b) => a.data.position - b.data.position)) {
    await guild.roles.create({ ...r.data, reason }).then((n) => newIds.set(r.id, n.id), () => failed.push(`@${r.data.name}`));
  }

  // Les catégories d'abord, pour y remettre leurs salons.
  const parents = new Map(channels.flatMap((c) => (c.children ?? []).map((child) => [child, c.id])));
  channels.sort((a, b) => b.category - a.category || a.data.position - b.data.position);
  for (const c of channels) {
    const oldParent = c.parent ?? parents.get(c.id);
    const parent = newIds.get(oldParent) ?? oldParent;
    const overwrites = c.overwrites
      .map((o) => ({ ...o, id: newIds.get(o.id) ?? o.id }))
      .filter((o) => o.type === 1 || guild.roles.cache.has(o.id));
    try {
      const made = await guild.channels.create({
        ...c.data, reason, permissionOverwrites: overwrites,
        parent: guild.channels.cache.has(parent) ? parent : undefined,
      });
      newIds.set(c.id, made.id);
      if (store.get(guild.id).logChannel === c.id) store.set(guild.id, { logChannel: made.id });
      for (const child of c.children) {
        await guild.channels.cache.get(child)?.setParent(made.id, { lockPermissions: false, reason }).catch(() => {});
      }
    } catch { failed.push(`#${c.data.name}`); }
  }

  if (!removed && !newIds.size && !failed.length) return;
  await log(guild, 'Serveur réparé',
    `${newIds.size} salon(s) ou rôle(s) recréé(s), ${removed} création(s) du nuke supprimée(s).`
    + (failed.length ? `\nNon recréés : ${failed.join(', ')}` : '')
    + (roles.length ? '\nLes rôles recréés sont à redonner aux membres.' : ''), 0x3ba55d);
}

function register(client) {
  client.on('channelDelete', onChannelDelete);
  client.on('roleDelete', onRoleDelete);
  client.on('guildAuditLogEntryCreate', (e, g) => onAudit(e, g).catch(console.error));
}

module.exports = { register };
