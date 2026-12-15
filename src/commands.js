const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const store = require('./store');
const { state, isTrusted } = require('./util');
const raid = require('./modules/antiraid');

const LIMITS = ['channelDelete', 'channelCreate', 'roleDelete', 'roleCreate', 'memberBan', 'memberKick', 'webhookCreate'];
const choices = (arr) => arr.map((v) => ({ name: v, value: v }));

const data = new SlashCommandBuilder()
  .setName('protect')
  .setDescription('Configuration de Natix Protect')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setDMPermission(false)
  .addSubcommand((s) => s.setName('status').setDescription('Affiche la configuration actuelle'))
  .addSubcommand((s) =>
    s.setName('logchannel').setDescription('Salon des logs de sécurité')
      .addChannelOption((o) => o.setName('salon').setDescription('Salon').addChannelTypes(ChannelType.GuildText).setRequired(true)))
  .addSubcommandGroup((g) =>
    g.setName('whitelist').setDescription('Utilisateurs de confiance (ignorés par la protection)')
      .addSubcommand((s) => s.setName('add').setDescription('Ajouter (propriétaire uniquement)')
        .addUserOption((o) => o.setName('user').setDescription('Utilisateur').setRequired(true)))
      .addSubcommand((s) => s.setName('remove').setDescription('Retirer (propriétaire uniquement)')
        .addUserOption((o) => o.setName('user').setDescription('Utilisateur').setRequired(true)))
      .addSubcommand((s) => s.setName('list').setDescription('Lister')))
  .addSubcommandGroup((g) =>
    g.setName('antinuke').setDescription('Réglages anti-nuke')
      .addSubcommand((s) => s.setName('toggle').setDescription('Activer/désactiver')
        .addBooleanOption((o) => o.setName('actif').setDescription('Actif ?').setRequired(true)))
      .addSubcommand((s) => s.setName('punishment').setDescription('Sanction appliquée au fautif')
        .addStringOption((o) => o.setName('type').setDescription('Sanction').setRequired(true)
          .addChoices({ name: 'Bannir', value: 'ban' }, { name: 'Expulser', value: 'kick' }, { name: 'Retirer tous les rôles', value: 'strip' })))
      .addSubcommand((s) => s.setName('limit').setDescription('Seuil d\'une action')
        .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true).addChoices(...choices(LIMITS)))
        .addIntegerOption((o) => o.setName('max').setDescription('Max autorisé').setMinValue(1).setMaxValue(50).setRequired(true))
        .addIntegerOption((o) => o.setName('secondes').setDescription('Sur combien de secondes').setMinValue(2).setMaxValue(300).setRequired(true)))
      .addSubcommand((s) => s.setName('restore').setDescription('Restaurer salons/rôles supprimés')
        .addBooleanOption((o) => o.setName('actif').setDescription('Actif ?').setRequired(true))))
  .addSubcommandGroup((g) =>
    g.setName('antiraid').setDescription('Réglages anti-raid')
      .addSubcommand((s) => s.setName('toggle').setDescription('Activer/désactiver')
        .addBooleanOption((o) => o.setName('actif').setDescription('Actif ?').setRequired(true)))
      .addSubcommand((s) => s.setName('threshold').setDescription('Seuil d\'arrivées massives')
        .addIntegerOption((o) => o.setName('membres').setDescription('Nombre d\'arrivées').setMinValue(2).setMaxValue(100).setRequired(true))
        .addIntegerOption((o) => o.setName('secondes').setDescription('Sur combien de secondes').setMinValue(2).setMaxValue(300).setRequired(true)))
      .addSubcommand((s) => s.setName('action').setDescription('Sanction des raiders')
        .addStringOption((o) => o.setName('type').setDescription('Sanction').setRequired(true)
          .addChoices({ name: 'Expulser', value: 'kick' }, { name: 'Bannir', value: 'ban' }, { name: 'Timeout 28j', value: 'timeout' })))
      .addSubcommand((s) => s.setName('accountage').setDescription('Âge minimum des comptes (0 = off)')
        .addIntegerOption((o) => o.setName('jours').setDescription('Jours').setMinValue(0).setMaxValue(365).setRequired(true)))
      .addSubcommand((s) => s.setName('massmention').setDescription('Anti mass-mention')
        .addBooleanOption((o) => o.setName('actif').setDescription('Actif ?').setRequired(true))
        .addIntegerOption((o) => o.setName('max').setDescription('Mentions max par message').setMinValue(2).setMaxValue(50))))
  .addSubcommandGroup((g) =>
    g.setName('lockdown').setDescription('Verrouillage d\'urgence')
      .addSubcommand((s) => s.setName('start').setDescription('Activer le lockdown')
        .addIntegerOption((o) => o.setName('secondes').setDescription('Durée (défaut : config)').setMinValue(30).setMaxValue(86400)))
      .addSubcommand((s) => s.setName('stop').setDescription('Désactiver le lockdown')));

async function execute(client, i) {
  const guild = i.guild;
  const cfg = store.get(guild.id);
  const reply = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });

  if (!isTrusted(guild, cfg, i.user.id, client)) return reply('⛔ Réservé au propriétaire et aux utilisateurs en whitelist.');

  const group = i.options.getSubcommandGroup(false);
  const sub = i.options.getSubcommand();
  const key = group ? `${group}.${sub}` : sub;

  switch (key) {
    case 'status': {
      const n = cfg.antinuke, r = cfg.antiraid;
      const e = new EmbedBuilder().setTitle('🛡️ Natix Protect').setColor(0x2b8cff).addFields(
        { name: `Anti-nuke ${n.enabled ? '✅' : '❌'}`, value:
          `Sanction : **${n.punishment}** · Restauration : **${n.restore ? 'oui' : 'non'}**\n` +
          LIMITS.map((k) => `\`${k}\` ${n.limits[k].max}/${n.limits[k].per}s`).join('\n') },
        { name: `Anti-raid ${r.enabled ? '✅' : '❌'}`, value:
          `Afflux : **${r.joinThreshold}** arrivées / **${r.joinWindow}s** → **${r.action}**\n` +
          `Âge min. compte : **${r.minAccountAgeDays}j** · Mass-mention : **${r.massMention.enabled ? r.massMention.max : 'off'}**\n` +
          `Lockdown : ${state.lockdown.get(guild.id) > Date.now() ? '🔒 **actif**' : 'inactif'}` },
        { name: 'Logs / Whitelist', value: `${cfg.logChannel ? `<#${cfg.logChannel}>` : 'aucun salon'} · ${cfg.whitelist.length} utilisateur(s)` },
      );
      return i.reply({ embeds: [e], flags: MessageFlags.Ephemeral });
    }
    case 'logchannel':
      cfg.logChannel = i.options.getChannel('salon').id;
      break;
    case 'whitelist.add':
    case 'whitelist.remove': {
      if (i.user.id !== guild.ownerId) return reply('⛔ Seul le propriétaire du serveur peut modifier la whitelist.');
      const u = i.options.getUser('user');
      cfg.whitelist = cfg.whitelist.filter((x) => x !== u.id);
      if (sub === 'add') cfg.whitelist.push(u.id);
      break;
    }
    case 'whitelist.list':
      return reply(cfg.whitelist.length ? cfg.whitelist.map((id) => `<@${id}>`).join('\n') : 'Whitelist vide (seul le propriétaire est de confiance).');
    case 'antinuke.toggle': cfg.antinuke.enabled = i.options.getBoolean('actif'); break;
    case 'antinuke.punishment': cfg.antinuke.punishment = i.options.getString('type'); break;
    case 'antinuke.restore': cfg.antinuke.restore = i.options.getBoolean('actif'); break;
    case 'antinuke.limit':
      cfg.antinuke.limits[i.options.getString('action')] = { max: i.options.getInteger('max'), per: i.options.getInteger('secondes') };
      break;
    case 'antiraid.toggle': cfg.antiraid.enabled = i.options.getBoolean('actif'); break;
    case 'antiraid.threshold':
      cfg.antiraid.joinThreshold = i.options.getInteger('membres');
      cfg.antiraid.joinWindow = i.options.getInteger('secondes');
      break;
    case 'antiraid.action': cfg.antiraid.action = i.options.getString('type'); break;
    case 'antiraid.accountage': cfg.antiraid.minAccountAgeDays = i.options.getInteger('jours'); break;
    case 'antiraid.massmention':
      cfg.antiraid.massMention.enabled = i.options.getBoolean('actif');
      cfg.antiraid.massMention.max = i.options.getInteger('max') ?? cfg.antiraid.massMention.max;
      break;
    case 'lockdown.start':
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await raid.startLockdown(guild, cfg, i.options.getInteger('secondes') ?? cfg.antiraid.lockdownSeconds, `manuel par ${i.user.tag}`);
      return i.editReply('🔒 Lockdown activé.');
    case 'lockdown.stop':
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await raid.endLockdown(guild, cfg, true);
      return i.editReply('🔓 Lockdown désactivé.');
    default:
      return reply('Commande inconnue.');
  }
  store.save();
  return reply('✅ Configuration mise à jour.');
}

module.exports = { data, execute };
