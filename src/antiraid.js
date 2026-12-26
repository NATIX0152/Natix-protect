const store = require('./store');
const { LEVELS, SANCTIONS, JOIN_WINDOW, RAID_DURATION, Recent, isTrusted, log } = require('./common');

const joins = new Recent(JOIN_WINDOW);
const raids = new Map(); // serveur -> fin du mode raid

const inRaid = (guildId) => (raids.get(guildId) ?? 0) > Date.now();

async function sanction(member, action) {
  const reason = 'Natix Protect : raid';
  try {
    if (action === 'ban') await member.ban({ reason, deleteMessageSeconds: 3600 });
    else await member.kick(reason);
    return true;
  } catch { return false; }
}

async function onJoin(member) {
  const { guild } = member;
  const cfg = store.get(guild.id);
  // Les bots ajoutés sont gérés par l'anti-nuke.
  if (!cfg.antiraid || member.user.bot || isTrusted(guild, member.id)) return;
  const { raid: action } = SANCTIONS[cfg.sanction];

  if (inRaid(guild.id)) {
    await sanction(member, action);
    return;
  }

  const wave = joins.add(guild.id, { member });
  if (wave.length < LEVELS[cfg.level].joins) return;

  const end = Date.now() + RAID_DURATION;
  raids.set(guild.id, end); // avant tout await : les arrivées suivantes sont déjà bloquées
  joins.clear(guild.id);
  // Discord rouvre lui-même les invitations à l'échéance, même si le bot redémarre.
  const paused = guild.setIncidentActions({ invitesDisabledUntil: new Date(end) }).then(() => true, () => false);
  const results = await Promise.all(wave.map((e) => sanction(e.member, action)));
  const done = results.filter(Boolean).length;
  await log(guild, 'Raid bloqué',
    `${wave.length} arrivées en moins de ${JOIN_WINDOW / 1000} s, ${done} membre(s) ${action === 'ban' ? 'banni(s)' : 'expulsé(s)'}.\n`
    + `Les nouveaux arrivants sont refusés jusqu'à <t:${Math.floor(end / 1000)}:T>.`
    + ((await paused) ? ' Les invitations sont en pause.' : '')
    + '\nFausse alerte ? Fais `+setup` puis « Arrêter le mode raid ».');
}

async function stopRaid(guild) {
  raids.delete(guild.id);
  joins.clear(guild.id);
  await guild.setIncidentActions({ invitesDisabledUntil: null }).catch(() => {});
}

function register(client) {
  client.on('guildMemberAdd', (m) => onJoin(m).catch(console.error));
}

module.exports = { register, inRaid, stopRaid };
