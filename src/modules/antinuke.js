const { PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../store');
const { rateExceeded, resetRate, findExecutor, isTrusted, log, AuditLogEvent } = require('../util');

const punished = new Set(); // évite de punir 2 fois pendant le même nuke

async function punish(guild, cfg, executor, reason) {
  const key = `${guild.id}:${executor.id}`;
  if (punished.has(key)) return;
  punished.add(key);
  setTimeout(() => punished.delete(key), 60_000);

  const member = await guild.members.fetch(executor.id).catch(() => null);
  let result = 'échec (permissions / hiérarchie insuffisantes)';
  try {
    if (cfg.antinuke.punishment === 'ban') {
      await guild.members.ban(executor.id, { reason: `[Natix Protect] ${reason}`, deleteMessageSeconds: 0 });
      result = 'banni';
    } else if (cfg.antinuke.punishment === 'kick' && member) {
      await member.kick(`[Natix Protect] ${reason}`);
      result = 'expulsé';
    } else if (member) {
      await member.roles.set([], `[Natix Protect] ${reason}`);
      result = 'tous ses rôles retirés';
    }
  } catch {
    // repli : retirer au moins les rôles
    try {
      if (member) {
        await member.roles.set([], `[Natix Protect] ${reason}`);
        result = 'rôles retirés (sanction principale impossible)';
      }
    } catch {}
  }
  await log(guild, cfg, `🚨 **Anti-nuke** — ${executor.tag} (\`${executor.id}\`) : ${reason} → ${result}`);
}

/** Compte l'action et punit si le seuil est dépassé. Renvoie true si puni. */
async function track(client, guild, action, auditType, targetId) {
  const cfg = store.get(guild.id);
  if (!cfg.antinuke.enabled) return { punished: false };
  const executor = await findExecutor(guild, auditType, targetId);
  if (!executor || isTrusted(guild, cfg, executor.id, client)) return { punished: false, executor };
  const lim = cfg.antinuke.limits[action];
  if (rateExceeded(`${guild.id}:${executor.id}:${action}`, lim.max, lim.per)) {
    resetRate(`${guild.id}:${executor.id}:${action}`);
    await punish(guild, cfg, executor, `${action} en masse (> ${lim.max}/${lim.per}s)`);
    return { punished: true, executor };
  }
  return { punished: false, executor };
}

function register(client) {
  client.on('channelDelete', async (channel) => {
    if (!channel.guild) return;
    const { guild } = channel;
    const cfg = store.get(guild.id);
    const res = await track(client, guild, 'channelDelete', AuditLogEvent.ChannelDelete, channel.id);
    // restauration des salons supprimés par un non-autorisé
    if (cfg.antinuke.restore && cfg.antinuke.enabled && res.executor && !isTrusted(guild, cfg, res.executor.id, client)) {
      try {
        const opts = {
          name: channel.name,
          type: channel.type,
          parent: channel.parentId,
          position: channel.rawPosition,
          permissionOverwrites: channel.permissionOverwrites.cache.map((o) => ({
            id: o.id, type: o.type, allow: o.allow, deny: o.deny,
          })),
          reason: '[Natix Protect] Restauration après suppression non autorisée',
        };
        if (channel.type !== ChannelType.GuildCategory) {
          opts.topic = channel.topic ?? undefined;
          opts.nsfw = channel.nsfw;
          opts.rateLimitPerUser = channel.rateLimitPerUser;
        }
        await guild.channels.create(opts);
        await log(guild, cfg, `♻️ Salon **#${channel.name}** restauré.`);
      } catch {}
    }
  });

  client.on('channelCreate', (channel) => {
    if (channel.guild) track(client, channel.guild, 'channelCreate', AuditLogEvent.ChannelCreate, channel.id);
  });

  client.on('roleDelete', async (role) => {
    const { guild } = role;
    const cfg = store.get(guild.id);
    const res = await track(client, guild, 'roleDelete', AuditLogEvent.RoleDelete, role.id);
    if (cfg.antinuke.restore && cfg.antinuke.enabled && res.executor && !isTrusted(guild, cfg, res.executor.id, client)) {
      try {
        await guild.roles.create({
          name: role.name, color: role.color, hoist: role.hoist, mentionable: role.mentionable,
          permissions: role.permissions, reason: '[Natix Protect] Restauration après suppression non autorisée',
        });
        await log(guild, cfg, `♻️ Rôle **${role.name}** recréé (les membres devront le récupérer).`);
      } catch {}
    }
  });

  client.on('roleCreate', (role) => track(client, role.guild, 'roleCreate', AuditLogEvent.RoleCreate, role.id));

  client.on('guildBanAdd', (ban) => track(client, ban.guild, 'memberBan', AuditLogEvent.MemberBanAdd, ban.user.id));

  client.on('guildMemberRemove', (member) => {
    if (member.id === client.user.id) return;
    track(client, member.guild, 'memberKick', AuditLogEvent.MemberKick, member.id);
  });

  client.on('webhooksUpdate', async (channel) => {
    if (channel.guild) track(client, channel.guild, 'webhookCreate', AuditLogEvent.WebhookCreate);
  });

  // Bot ajouté par quelqu'un de non autorisé
  client.on('guildMemberAdd', async (member) => {
    if (!member.user.bot) return;
    const { guild } = member;
    const cfg = store.get(guild.id);
    if (!cfg.antinuke.enabled || !cfg.antinuke.kickUnauthorizedBots) return;
    if (isTrusted(guild, cfg, member.id, client)) return;
    const executor = await findExecutor(guild, AuditLogEvent.BotAdd, member.id);
    if (executor && isTrusted(guild, cfg, executor.id, client)) return;
    await member.kick('[Natix Protect] Bot ajouté par un utilisateur non autorisé').catch(() => {});
    await log(guild, cfg, `🤖 Bot **${member.user.tag}** expulsé (ajouté par ${executor?.tag ?? 'inconnu'}).`);
    if (executor) await punish(guild, cfg, executor, 'ajout de bot non autorisé');
  });

  // Octroi de la permission Administrateur à un rôle
  client.on('roleUpdate', async (oldRole, newRole) => {
    const { guild } = newRole;
    const cfg = store.get(guild.id);
    if (!cfg.antinuke.enabled || !cfg.antinuke.revertAdminGrant) return;
    const gained = !oldRole.permissions.has(PermissionFlagsBits.Administrator) &&
      newRole.permissions.has(PermissionFlagsBits.Administrator);
    if (!gained) return;
    const executor = await findExecutor(guild, AuditLogEvent.RoleUpdate, newRole.id);
    if (!executor || isTrusted(guild, cfg, executor.id, client)) return;
    await newRole.setPermissions(oldRole.permissions, '[Natix Protect] Admin non autorisé').catch(() => {});
    await log(guild, cfg, `🛑 ${executor.tag} a donné **Administrateur** au rôle **${newRole.name}** → annulé.`);
    await punish(guild, cfg, executor, 'octroi non autorisé de la permission Administrateur');
  });
}

module.exports = { register };
