const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  token: process.env.DISCORD_TOKEN,
  logChannelId: process.env.LOG_CHANNEL_ID || null,
  whitelist: new Set(list(process.env.WHITELIST)),

  spam: { messages: 5, perMs: 5000, mentions: 6, timeoutMs: 10 * 60 * 1000 },
  raid: { joins: 8, perMs: 10000, minAccountAgeMs: 0 },
  nuke: { actions: 3, perMs: 10000 },
};
