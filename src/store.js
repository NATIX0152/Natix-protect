const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'data', 'config.json');

const DEFAULTS = () => ({
  logChannel: null,
  whitelist: [],
  antinuke: {
    enabled: true,
    punishment: 'ban', // ban | kick | strip
    restore: true,
    // max actions autorisées en `per` secondes
    limits: {
      channelDelete: { max: 2, per: 15 },
      channelCreate: { max: 4, per: 15 },
      roleDelete: { max: 2, per: 15 },
      roleCreate: { max: 4, per: 15 },
      memberBan: { max: 3, per: 15 },
      memberKick: { max: 3, per: 15 },
      webhookCreate: { max: 2, per: 15 },
    },
    kickUnauthorizedBots: true,
    revertAdminGrant: true,
  },
  antiraid: {
    enabled: true,
    joinThreshold: 6, // nombre d'arrivées…
    joinWindow: 10, // …en N secondes
    action: 'kick', // kick | ban | timeout
    lockdownSeconds: 300,
    minAccountAgeDays: 0, // 0 = désactivé
    massMention: { enabled: true, max: 8 },
  },
});

let db = {};
try {
  db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  db = {};
}

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
  }, 200);
}

function merge(base, over) {
  for (const k of Object.keys(base)) {
    if (over?.[k] === undefined) continue;
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], over[k]);
    else base[k] = over[k];
  }
  return base;
}

function get(guildId) {
  return (db[guildId] = merge(DEFAULTS(), db[guildId]));
}

module.exports = { get, save };
