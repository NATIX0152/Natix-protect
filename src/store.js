// Réglages par serveur, gardés dans un fichier JSON.
const fs = require('node:fs');
const path = require('node:path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'config.json');

const DEFAULTS = {
  ready: false, // devient true au premier +setup ; rien n'est actif avant
  antiraid: false,
  antinuke: false,
  antispam: false,
  level: 'medium',
  sanction: 'standard',
  logChannel: null,
  whitelist: [],
};

let db = {};
if (fs.existsSync(FILE)) {
  // Un fichier abîmé doit arrêter le bot, pas effacer tous les réglages en silence.
  db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
}

const get = (guildId) => ({ ...DEFAULTS, ...db[guildId] });

function set(guildId, patch) {
  db[guildId] = { ...get(guildId), ...patch };
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db, null, 2));
  fs.renameSync(`${FILE}.tmp`, FILE);
  return db[guildId];
}

module.exports = { get, set };
