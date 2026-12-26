const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'natix-'));
const { AuditLogEvent: A, ChannelType, Collection, PermissionsBitField } = require('discord.js');
const store = require('../src/store');

const client = new EventEmitter();
client.user = { id: '999' };
client.users = { send: async () => {} };
for (const m of ['setup', 'antiraid', 'antinuke', 'antispam']) require(`../src/${m}`).register(client);

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let n = 100;
let guild;
let calls;

beforeEach(() => {
  calls = [];
  const id = String(++n);
  const channels = new Collection();
  const roles = new Collection([[id, { id, comparePositionTo: () => -1 }]]);
  guild = {
    id, name: 'Test', ownerId: '1', client,
    channels: {
      cache: channels,
      create: async (o) => {
        const c = {
          ...o, id: String(++n), sent: [],
          send: async (m) => c.sent.push(m),
          bulkDelete: async (ids) => calls.push(['bulkDelete', ids.length]),
          setParent: async (p) => calls.push(['setParent', c.id, p]),
        };
        channels.set(c.id, c);
        calls.push(['createChannel', c]);
        return c;
      },
      delete: async (cid) => { channels.delete(cid); calls.push(['deleteChannel', cid]); },
    },
    roles: {
      cache: roles,
      create: async (o) => { const r = { ...o, id: String(++n) }; roles.set(r.id, r); calls.push(['createRole', r]); return r; },
      delete: async () => {},
    },
    members: {
      me: { permissions: new PermissionsBitField(8n), roles: { highest: {} } },
      ban: async (u) => calls.push(['ban', u]),
      kick: async (u) => calls.push(['kick', u]),
    },
    setIncidentActions: async (o) => calls.push(['incident', o]),
  };
});

const did = (name) => calls.filter((c) => c[0] === name);
const enable = (o = {}) => store.set(guild.id, { ready: true, antiraid: true, antinuke: true, antispam: true, ...o });
function message(author, content, extra = {}) {
  const m = {
    guild, content, id: String(++n), channelId: 'c', author: { id: author, bot: false }, replies: [],
    member: { permissions: new PermissionsBitField(extra.perms ?? 0n), timeout: async () => calls.push(['timeout', author]) },
    mentions: { users: { size: extra.mentions ?? 0 }, roles: { size: 0 } },
    delete: async () => calls.push(['delete']),
    reply: async (r) => m.replies.push(r),
  };
  client.emit('messageCreate', m);
  return m;
}
function join(id, bot = false) {
  client.emit('guildMemberAdd', { id, guild, user: { bot }, kick: async () => calls.push(['kick', id]), ban: async () => calls.push(['ban', id]) });
}
const audit = (action, executorId, targetId, extra) => client.emit('guildAuditLogEntryCreate', { action, executorId, targetId, extra }, guild);

test('+setup du propriétaire active tout et affiche un panneau valide', async () => {
  const m = message('1', ' +SETUP ');
  await tick();
  const cfg = store.get(guild.id);
  assert.ok(cfg.antiraid && cfg.antinuke && cfg.antispam && guild.channels.cache.has(cfg.logChannel));
  assert.equal(m.replies[0].components.length, 5);
  m.replies[0].components.forEach((c) => c.toJSON()); // validation discord.js
  m.replies[0].embeds[0].toJSON();
  message('1', '+setup');
  await tick();
  assert.equal(did('createChannel').length, 1);
});

test('+setup est refusé aux autres', async () => {
  const m = message('2', '+setup', { perms: 8n });
  await tick();
  assert.match(m.replies[0], /propriétaire/);
  assert.equal(store.get(guild.id).ready, false);
});

test('le panneau change les réglages, pour le propriétaire seulement', async () => {
  enable();
  const click = (user, customId, values) => client.emit('interactionCreate', {
    isMessageComponent: () => true, customId, values, guild, user: { id: user },
    reply: async () => calls.push(['refus']), deferUpdate: async () => {},
    editReply: async (p) => { p.components.forEach((c) => c.toJSON()); calls.push(['edit']); },
  });
  click('2', 'natix:toggle:antispam');
  await tick();
  assert.equal(store.get(guild.id).antispam, true);
  assert.equal(did('refus').length, 1);
  click('1', 'natix:toggle:antispam');
  click('1', 'natix:level', ['high']);
  click('1', 'natix:sanction', ['strict']);
  click('1', 'natix:whitelist', ['123456789012345678']);
  await tick();
  assert.equal(did('edit').length, 4);
  const cfg = store.get(guild.id);
  assert.deepEqual([cfg.antispam, cfg.level, cfg.sanction, cfg.whitelist], [false, 'high', 'strict', ['123456789012345678']]);
});

test('rien ne se passe avant +setup', async () => {
  for (let i = 0; i < 20; i++) { join(`j${i}`); message('2', 'x'); audit(A.ChannelDelete, '2', `${i}`); }
  await tick();
  assert.equal(calls.length, 0);
});

test('raid : la vague et les arrivées suivantes sont expulsées, puis arrêt possible', async () => {
  enable();
  for (let i = 0; i < 7; i++) join(`j${i}`);
  await tick();
  assert.equal(did('kick').length, 0);
  join('j7'); join('j8');
  await tick();
  assert.equal(did('kick').length, 9);
  assert.equal(did('incident').length, 1);
  await require('../src/antiraid').stopRaid(guild);
  join('j9');
  await tick();
  assert.equal(did('kick').length, 9);
});

test('spam : flood, répétition et mentions ; les modérateurs sont ignorés', async () => {
  enable();
  await guild.channels.create({}).then((c) => guild.channels.cache.set('c', c));
  for (let i = 0; i < 6; i++) message('2', `m${i}`);
  message('2', 'en retard');
  await tick();
  assert.deepEqual([did('timeout').length, did('bulkDelete')[0][1], did('delete').length], [1, 6, 1]);
  for (let i = 0; i < 5; i++) message('3', 'pub');
  message('4', 'coucou', { mentions: 6 });
  for (let i = 0; i < 9; i++) message('5', 'pub', { perms: PermissionsBitField.Flags.ManageMessages });
  for (let i = 0; i < 4; i++) message('6', `m${i}`);
  await tick();
  assert.deepEqual(did('timeout').map((c) => c[1]), ['2', '3', '4']);
});

test('nuke : auteur banni une fois, salons et rôles recréés à leur place', async () => {
  enable({ logChannel: 'log' });
  const perm = (id) => new Collection([[id, { id, type: 0, allow: { bitfield: 1n }, deny: { bitfield: 0n } }]]);
  const base = { guild, permissionOverwrites: { cache: new Collection() } };
  client.emit('roleDelete', { id: 'r', guild, name: 'Membre', permissions: { bitfield: 0n }, rawPosition: 1 });
  client.emit('channelDelete', { ...base, id: 'cat', type: ChannelType.GuildCategory, name: 'Cat', rawPosition: 0, children: { cache: new Collection([['log', {}]]) } });
  client.emit('channelDelete', { ...base, id: 'log', type: ChannelType.GuildText, name: 'logs', parentId: null, rawPosition: 1, permissionOverwrites: { cache: perm('r') } });
  await guild.channels.create({ name: 'nuked' }).then((c) => audit(A.ChannelCreate, '2', c.id));
  audit(A.RoleDelete, '2', 'r');
  audit(A.ChannelDelete, '2', 'cat');
  await tick();
  assert.equal(did('ban').length, 0);
  audit(A.MemberKick, '2', 'x');
  audit(A.ChannelDelete, '2', 'log'); // arrive après la détection
  await tick(3200);
  assert.deepEqual(did('ban'), [['ban', '2']]);
  assert.equal(did('deleteChannel').length, 1);
  const role = did('createRole')[0][1];
  const [, cat, logs] = did('createChannel').map((c) => c[1]);
  assert.deepEqual([cat.name, logs.name, logs.parent, logs.permissionOverwrites[0].id], ['Cat', 'logs', cat.id, role.id]);
  assert.equal(store.get(guild.id).logChannel, logs.id);
});

test('nuke : confiance respectée, purge et bots non autorisés bloqués', async () => {
  enable({ whitelist: ['7'] });
  for (let i = 0; i < 9; i++) for (const who of ['1', '7', '999']) audit(A.MemberBanAdd, who, `${i}`);
  for (let i = 0; i < 9; i++) audit(A.ChannelUpdate, '3', `${i}`); // 9 x 0,4 = 3,6
  await tick();
  assert.equal(calls.length, 0);
  audit(A.MemberPrune, '2', null, { removed: 50 });
  audit(A.BotAdd, '3', 'b');
  audit(A.BotAdd, '7', 'b2');
  await tick();
  assert.deepEqual([did('ban'), did('kick')], [[['ban', '2']], [['kick', 'b']]]);
});
