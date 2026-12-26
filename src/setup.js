const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, EmbedBuilder, MessageFlags,
  PermissionFlagsBits: P, StringSelectMenuBuilder, UserSelectMenuBuilder,
} = require('discord.js');
const store = require('./store');
const { LEVELS, SANCTIONS } = require('./common');
const { inRaid, stopRaid } = require('./antiraid');

const COMMAND = '+setup';
const MODULES = { antiraid: 'Anti-raid', antinuke: 'Anti-nuke', antispam: 'Anti-spam' };

function warnings(guild) {
  const me = guild.members.me;
  const out = [];
  if (!me.permissions.has(P.Administrator)) out.push('Donne-moi la permission **Administrateur**, sinon je ne peux pas tout bloquer ni tout réparer.');
  const above = guild.roles.cache.filter((r) => r.comparePositionTo(me.roles.highest) > 0).size;
  if (above) out.push(`**${above} rôle(s)** sont au-dessus du mien : je ne peux pas sanctionner leurs membres. Place mon rôle tout en haut (Paramètres du serveur > Rôles).`);
  return out;
}

function panel(guild) {
  const cfg = store.get(guild.id);
  const warn = warnings(guild);
  const limits = LEVELS[cfg.level];
  const embed = new EmbedBuilder()
    .setColor(warn.length ? 0xfaa61a : 0x3ba55d)
    .setTitle('Natix Protect')
    .setDescription('La protection est réglée. Change ce que tu veux ci-dessous, c\'est enregistré tout de suite.')
    .addFields(
      { name: `${cfg.antiraid ? '🟢' : '🔴'} Anti-raid`, value: `${limits.joins} arrivées en 10 s`, inline: true },
      { name: `${cfg.antinuke ? '🟢' : '🔴'} Anti-nuke`, value: `${limits.actions} actions en 15 s`, inline: true },
      { name: `${cfg.antispam ? '🟢' : '🔴'} Anti-spam`, value: `${limits.messages} messages en 5 s`, inline: true },
      { name: 'Sanctions', value: SANCTIONS[cfg.sanction].label },
      { name: 'Salon de logs', value: cfg.logChannel ? `<#${cfg.logChannel}>` : 'Aucun (alertes en MP au propriétaire)' },
      { name: 'Liste de confiance', value: cfg.whitelist.map((id) => `<@${id}>`).join(' ') || 'Personne, à part le propriétaire. Ajoutes-y tes autres bots de modération.' },
    );
  if (warn.length) embed.addFields({ name: '⚠️ À corriger', value: warn.join('\n') });

  const buttons = Object.entries(MODULES).map(([key, label]) => new ButtonBuilder()
    .setCustomId(`natix:toggle:${key}`)
    .setLabel(`${label} : ${cfg[key] ? 'activé' : 'désactivé'}`)
    .setStyle(cfg[key] ? ButtonStyle.Success : ButtonStyle.Danger));
  if (inRaid(guild.id)) {
    buttons.push(new ButtonBuilder().setCustomId('natix:stopraid').setLabel('Arrêter le mode raid').setStyle(ButtonStyle.Primary));
  }

  const choices = (id, options, current, prefix = '') => new StringSelectMenuBuilder().setCustomId(id)
    .addOptions(Object.entries(options).map(([value, o]) => ({ value, label: prefix + o.label, default: value === current })));
  const users = new UserSelectMenuBuilder().setCustomId('natix:whitelist')
    .setPlaceholder('Liste de confiance (jamais sanctionnés)').setMinValues(0).setMaxValues(25);
  if (cfg.whitelist.length) users.setDefaultUsers(cfg.whitelist);
  const logs = new ChannelSelectMenuBuilder().setCustomId('natix:logs')
    .setPlaceholder('Salon de logs').setChannelTypes(ChannelType.GuildText);
  if (guild.channels.cache.has(cfg.logChannel)) logs.setDefaultChannels(cfg.logChannel);

  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  return {
    embeds: [embed],
    components: [
      row(...buttons),
      row(choices('natix:level', LEVELS, cfg.level, 'Sensibilité : ')),
      row(choices('natix:sanction', SANCTIONS, cfg.sanction)),
      row(users),
      row(logs),
    ],
  };
}

async function onCommand(msg) {
  if (!msg.guild || msg.author.bot || msg.content.trim().toLowerCase() !== COMMAND) return;
  const { guild } = msg;
  // Un administrateur piraté ne doit pas pouvoir couper la protection.
  if (msg.author.id !== guild.ownerId) {
    await msg.reply('Seul le propriétaire du serveur peut utiliser `+setup`.');
    return;
  }
  const cfg = store.get(guild.id);
  const patch = cfg.ready ? {} : { ready: true, antiraid: true, antinuke: true, antispam: true };
  if (!guild.channels.cache.has(cfg.logChannel)) {
    const channel = await guild.channels.create({
      name: 'natix-logs', type: ChannelType.GuildText, reason: 'Natix Protect : +setup',
      permissionOverwrites: [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: guild.client.user.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks] },
      ],
    }).catch(() => null);
    patch.logChannel = channel?.id ?? null;
  }
  store.set(guild.id, patch);
  await msg.reply(panel(guild));
}

async function onInteraction(i) {
  if (!i.isMessageComponent() || !i.customId.startsWith('natix:') || !i.guild) return;
  const { guild } = i;
  if (i.user.id !== guild.ownerId) {
    await i.reply({ content: 'Seul le propriétaire du serveur peut changer ces réglages.', flags: MessageFlags.Ephemeral });
    return;
  }
  const [, action, key] = i.customId.split(':');
  if (action === 'toggle' && key in MODULES) store.set(guild.id, { [key]: !store.get(guild.id)[key] });
  if (action === 'level') store.set(guild.id, { level: i.values[0] });
  if (action === 'sanction') store.set(guild.id, { sanction: i.values[0] });
  if (action === 'whitelist') store.set(guild.id, { whitelist: i.values });
  if (action === 'logs') store.set(guild.id, { logChannel: i.values[0] });
  await i.deferUpdate();
  if (action === 'stopraid') await stopRaid(guild);
  await i.editReply(panel(guild));
}

function register(client) {
  client.on('messageCreate', (m) => onCommand(m).catch(console.error));
  client.on('interactionCreate', (i) => onInteraction(i).catch(console.error));
  client.on('guildCreate', (g) => {
    g.systemChannel?.send(`Merci de m'avoir ajouté ! <@${g.ownerId}>, écris \`${COMMAND}\` pour activer la protection.`).catch(() => {});
  });
}

module.exports = { register, panel };
