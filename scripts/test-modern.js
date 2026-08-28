'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'data', '.test-modern.db');
for (const suffix of ['', '-wal', '-shm']) try { fs.unlinkSync(dbPath + suffix); } catch {}
process.env.DATABASE_PATH = dbPath;

const database = require('../lib/database');
const { calculate } = require('../lib/calculator');
const { isPrivateIp } = require('../lib/urlSafety');
const registry = require('../lib/commandRegistry');
require('../commands/modern');
const catalog = require('../lib/commandCatalog');
const manager = require('../lib/commandManager');

async function run() {
  assert.strictEqual(calculate('2 + 3 * 4'), 14);
  assert.strictEqual(calculate('sqrt(81) + 2^3'), 17);
  assert.throws(() => calculate('process.exit()'));
  assert(isPrivateIp('127.0.0.1'));
  assert(isPrivateIp('192.168.1.2'));
  assert(!isPrivateIp('8.8.8.8'));

  database.setSetting('test', { ok: true });
  assert.deepStrictEqual(database.getSetting('test'), { ok: true });
  const note = database.addNote('user@test', 'Une note de test');
  assert.strictEqual(database.listNotes('user@test')[0].id, note);
  assert(database.deleteNote('user@test', note));
  const reminder = database.addReminder('user@test', 'chat@test', new Date(Date.now() + 60000), 'Test');
  assert.strictEqual(database.listReminders('user@test')[0].id, reminder);
  assert(database.cancelReminder('user@test', reminder));
  database.setCustomCommand('group@g.us', 'hello', 'Bonjour {user}', 'admin@test');
  assert.strictEqual(database.getCustomCommand('group@g.us', 'hello').response, 'Bonjour {user}');
  database.recordCommand({ command: 'health', userId: 'u', chatId: 'c', success: true, durationMs: 12 });
  assert.strictEqual(database.listCommandStats(1)[0].command, 'health');

  assert(registry.resolve('.health'));
  assert(registry.resolve('.rappel 10m test'));
  assert(registry.list().length >= 20);
  assert(catalog.listCommands({ refresh: true }).length >= 260);

  const gate = manager.beforeCommand({ rawText: '.health', userId: 'u1', chatId: 'c1', isGroup: false, isOwner: true });
  assert(gate.allowed);
  manager.afterCommand(gate.context, true);
  database.setCommandEnabled('imagine', false, 'test');
  assert(!manager.beforeCommand({ rawText: '.imagine chat', userId: 'u2', chatId: 'c2', isGroup: false }).allowed);
  database.setCommandEnabled('imagine', true);

  console.log(`Modern core tests OK — ${catalog.listCommands().length} alias catalogués, ${registry.list().length} commandes modernes`);
}

run().finally(() => {
  try { database.db.close(); } catch {}
  for (const suffix of ['', '-wal', '-shm']) try { fs.unlinkSync(dbPath + suffix); } catch {}
}).catch(error => { console.error(error); process.exit(1); });
