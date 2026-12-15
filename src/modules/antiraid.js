const { PermissionFlagsBits, GuildVerificationLevel } = require('discord.js');
const store = require('../store');
const { state, rateExceeded, resetRate, isTrusted, log } = require('../util');

const savedLevel = new Map(); // guildId -> niveau de vérification d'origine

async function startLockdown(guild, cfg, seconds, why) {
  const until = Date.now() + seconds * 1000;
  const already = state.lockdown.get(guild.id) > Date.now();
  state.lockdown.set(guild.id, until);
  if (already) return;
  savedLevel.set(guild.id, guild.verificationLevel);
  await guild.setVerificationLevel(GuildVerificationLevel.VeryHigh, '[Natix Protect] Lockdown').catch(() => {});
  await guild.disableInvites?.(true).catch(() => {});
  await log(guild, cfg, `🔒 **Lockdown activé** (${seconds}s) — ${why}`);
  setTimeout(() => endLockdown(guild, cfg), seconds * 1000 + 500).unref?.();
}

async function endLockdown(guild, cfg, force = false) {
  const until = state.lockdown.get(guild.id);
  if (!until || (!force && until > Date.now())) return;
  state.lockdown.delete(guild.id);
  const lvl = savedLevel.get(guild.id);
  if (lvl !== undefined) await guild.setVerificationLevel(lvl, '[Natix Protect] Fin du lockdown').catch(() => {});
  savedLevel.delete(guild.id);
  await guild.disableInvites?.(false).catch(() => {});
  await log(guild, cfg, '🔓 **Lockdown terminé.**');
}

async function sanction(member, cfg, reason) {
  const act = cfg.antiraid.action;
  try {
    if (act === 'ban') await member.ban({ reason: `[Natix Protect] ${reason}`, deleteMessageSeconds: 0 });
    else if (act === 'timeout') await member.timeout(28 * 24 * 3600 * 1000, `[Natix Protect] ${reason}`);
    else await member.kick(`[Natix Protect] ${reason}`);
    return true;
  } catch {
    return false;
  }
}

function register(client) {
  client.on('guildMemberAdd', async (member) => {
    const { guild } = member;
    const cfg = store.get(guild.id);
    const ar = cfg.antiraid;
    if (!ar.enabled || isTrusted(guild, cfg, member.id, client)) return;
    if (member.user.bot) return; // géré par l'anti-nuke

    // 1. Lockdown en cours : on sanctionne les nouveaux arrivants
    if (state.lockdown.get(guild.id) > Date.now()) {
      if (await sanction(member, cfg, 'Lockdown anti-raid')) {
        await log(guild, cfg, `🚫 ${member.user.tag} refusé (lockdown).`);
      }
      return;
    }

    // 2. Âge minimum du compte
    if (ar.minAccountAgeDays > 0) {
      const ageDays = (Date.now() - member.user.createdTimestamp) / 86_400_000;
      if (ageDays < ar.minAccountAgeDays) {
        if (await sanction(member, cfg, `Compte trop récent (${ageDays.toFixed(1)}j)`)) {
          await log(guild, cfg, `🚫 ${member.user.tag} : compte trop récent (${ageDays.toFixed(1)}j).`);
        }
        return;
      }
    }

    // 3. Détection d'afflux massif
    const key = `join:${guild.id}`;
    if (rateExceeded(key, ar.joinThreshold, ar.joinWindow)) {
      resetRate(key);
      await startLockdown(guild, cfg, ar.lockdownSeconds, `${ar.joinThreshold}+ arrivées en ${ar.joinWindow}s`);
      // sanctionne les arrivées récentes de la vague
      const wave = guild.members.cache.filter(
        (m) => !m.user.bot && m.joinedTimestamp > Date.now() - ar.joinWindow * 1000 && !isTrusted(guild, cfg, m.id, client),
      );
      let n = 0;
      for (const m of wave.values()) if (await sanction(m, cfg, 'Raid détecté')) n++;
      await log(guild, cfg, `⚔️ Raid détecté : ${n} membre(s) sanctionné(s) (${ar.action}).`);
    }
  });

  // Mass mention
  client.on('messageCreate', async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const cfg = store.get(msg.guild.id);
    const mm = cfg.antiraid.massMention;
    if (!cfg.antiraid.enabled || !mm.enabled) return;
    if (isTrusted(msg.guild, cfg, msg.author.id, client)) return;
    if (msg.member?.permissions.has(PermissionFlagsBits.ManageMessages)) return;
    const count = msg.mentions.users.size + msg.mentions.roles.size + (msg.mentions.everyone ? 10 : 0);
    if (count < mm.max) return;
    await msg.delete().catch(() => {});
    await msg.member?.timeout(3_600_000, '[Natix Protect] Mass mention').catch(() => {});
    await log(msg.guild, cfg, `📢 ${msg.author.tag} : mass mention (${count}) → message supprimé, timeout 1h.`);
  });
}

module.exports = { register, startLockdown, endLockdown };
