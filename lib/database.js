'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(DATA_DIR, 'franck-bot.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
try { fs.chmodSync(DB_PATH, 0o600); } catch {}

db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS command_stats (
  command TEXT PRIMARY KEY,
  success_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  total_duration_ms INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS command_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  command TEXT NOT NULL,
  user_id TEXT,
  chat_id TEXT,
  is_group INTEGER NOT NULL DEFAULT 0,
  success INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_command_events_created ON command_events(created_at DESC);
CREATE TABLE IF NOT EXISTS api_cache (
  cache_key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_cache_expires ON api_cache(expires_at);
CREATE TABLE IF NOT EXISTS errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_errors_created ON errors(created_at DESC);
CREATE TABLE IF NOT EXISTS disabled_commands (
  command TEXT PRIMARY KEY,
  reason TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS banned_users (
  user_id TEXT PRIMARY KEY,
  reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS warnings (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  last_reason TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE IF NOT EXISTS sudo_users (
  user_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS message_counts (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE IF NOT EXISTS group_settings (
  group_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (group_id, key)
);
CREATE TABLE IF NOT EXISTS usage_counters (
  scope TEXT NOT NULL,
  identity TEXT NOT NULL,
  period TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, identity, period)
);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, id DESC);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, due_at);
CREATE TABLE IF NOT EXISTS custom_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_id TEXT NOT NULL,
  name TEXT NOT NULL,
  response TEXT NOT NULL,
  created_by TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(scope_id, name)
);
CREATE TABLE IF NOT EXISTS moderation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  actor_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mod_logs_created ON moderation_logs(created_at DESC);
`);

const now = () => new Date().toISOString();
const clean = (value, max = 1000) => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);

function parseJson(value, fallback = null) {
  if (value == null) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function readJson(filename, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), 'utf8')); }
  catch { return fallback; }
}

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? parseJson(row.value, fallback) : fallback;
}

function setSetting(key, value) {
  db.prepare(`INSERT INTO settings(key, value, updated_at) VALUES(?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .run(clean(key, 120), JSON.stringify(value), now());
  return value;
}

function getSettingBool(key, fallback = false) {
  return Boolean(getSetting(key, fallback));
}

function getApiCache(cacheKey) {
  const row = db.prepare('SELECT data,expires_at FROM api_cache WHERE cache_key=?').get(cacheKey);
  if (!row) return null;
  if (row.expires_at <= Date.now()) { db.prepare('DELETE FROM api_cache WHERE cache_key=?').run(cacheKey); return null; }
  return parseJson(row.data, null);
}
function setApiCache(cacheKey, data, ttlMs) {
  if (!ttlMs || ttlMs < 1000) return;
  db.prepare(`INSERT INTO api_cache(cache_key,data,expires_at) VALUES(?,?,?)
    ON CONFLICT(cache_key) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at`)
    .run(clean(cacheKey, 128), JSON.stringify(data), Date.now() + ttlMs);
  if (Math.random() < 0.03) db.prepare('DELETE FROM api_cache WHERE expires_at<=?').run(Date.now());
}

const recordCommandTx = db.transaction((event) => {
  db.prepare(`INSERT INTO command_events(command,user_id,chat_id,is_group,success,duration_ms,error,created_at)
    VALUES(@command,@userId,@chatId,@isGroup,@success,@durationMs,@error,@createdAt)`).run(event);
  db.prepare(`INSERT INTO command_stats(command,success_count,error_count,total_duration_ms,last_used_at)
    VALUES(@command,@success,@failure,@durationMs,@createdAt)
    ON CONFLICT(command) DO UPDATE SET
      success_count=success_count+excluded.success_count,
      error_count=error_count+excluded.error_count,
      total_duration_ms=total_duration_ms+excluded.total_duration_ms,
      last_used_at=excluded.last_used_at`).run({
        command: event.command,
        success: event.success,
        failure: event.success ? 0 : 1,
        durationMs: event.durationMs,
        createdAt: event.createdAt,
      });
});

function recordCommand({ command, userId, chatId, isGroup, success = true, durationMs = 0, error = null }) {
  const event = {
    command: clean(command, 80).toLowerCase(),
    userId: clean(userId, 160),
    chatId: clean(chatId, 160),
    isGroup: isGroup ? 1 : 0,
    success: success ? 1 : 0,
    durationMs: Math.max(0, Math.round(Number(durationMs) || 0)),
    error: error ? clean(error, 500) : null,
    createdAt: now(),
  };
  recordCommandTx(event);
  if (Math.random() < 0.02) db.prepare('DELETE FROM command_events WHERE id NOT IN (SELECT id FROM command_events ORDER BY id DESC LIMIT 5000)').run();
}

function listCommandStats(limit = 100) {
  return db.prepare(`SELECT command, success_count, error_count,
    success_count + error_count AS total_count,
    CASE WHEN success_count + error_count = 0 THEN 0 ELSE ROUND(total_duration_ms * 1.0 / (success_count + error_count)) END AS avg_duration_ms,
    last_used_at FROM command_stats ORDER BY total_count DESC, command ASC LIMIT ?`).all(Math.min(500, Math.max(1, Number(limit) || 100)));
}

function listCommandEvents(limit = 50) {
  return db.prepare('SELECT * FROM command_events ORDER BY id DESC LIMIT ?').all(Math.min(500, Math.max(1, Number(limit) || 50)));
}

function recordError(scope, error) {
  const message = clean(error?.message || error || 'Erreur inconnue', 1200);
  const stack = clean(error?.stack || '', 5000);
  db.prepare('INSERT INTO errors(scope,message,stack,created_at) VALUES(?,?,?,?)').run(clean(scope, 120), message, stack, now());
  if (Math.random() < 0.05) db.prepare('DELETE FROM errors WHERE id NOT IN (SELECT id FROM errors ORDER BY id DESC LIMIT 1000)').run();
}

function listErrors(limit = 50) {
  return db.prepare('SELECT id,scope,message,created_at FROM errors ORDER BY id DESC LIMIT ?').all(Math.min(500, Math.max(1, Number(limit) || 50)));
}

function clearErrors() { return db.prepare('DELETE FROM errors').run().changes; }

function setCommandEnabled(command, enabled, reason = '') {
  command = clean(command, 80).replace(/^\./, '').toLowerCase();
  if (!command) throw new Error('Commande invalide');
  if (enabled) db.prepare('DELETE FROM disabled_commands WHERE command=?').run(command);
  else db.prepare(`INSERT INTO disabled_commands(command,reason,updated_at) VALUES(?,?,?)
    ON CONFLICT(command) DO UPDATE SET reason=excluded.reason,updated_at=excluded.updated_at`).run(command, clean(reason, 250), now());
  return enabled;
}

function isCommandDisabled(command) {
  command = clean(command, 80).replace(/^\./, '').toLowerCase();
  return Boolean(db.prepare('SELECT 1 FROM disabled_commands WHERE command=?').get(command));
}

function listDisabledCommands() { return db.prepare('SELECT * FROM disabled_commands ORDER BY command').all(); }

function banUser(userId, reason = '', createdBy = '') {
  db.prepare(`INSERT INTO banned_users(user_id,reason,created_by,created_at) VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET reason=excluded.reason,created_by=excluded.created_by,created_at=excluded.created_at`)
    .run(clean(userId, 160), clean(reason, 300), clean(createdBy, 160), now());
}
function unbanUser(userId) { return db.prepare('DELETE FROM banned_users WHERE user_id=?').run(userId).changes > 0; }
function isBanned(userId) { return Boolean(db.prepare('SELECT 1 FROM banned_users WHERE user_id=?').get(userId)); }
function listBanned(limit = 200) { return db.prepare('SELECT * FROM banned_users ORDER BY created_at DESC LIMIT ?').all(limit); }

function incrementWarning(groupId, userId, reason = '') {
  db.prepare(`INSERT INTO warnings(group_id,user_id,count,last_reason,updated_at) VALUES(?,?,1,?,?)
    ON CONFLICT(group_id,user_id) DO UPDATE SET count=count+1,last_reason=excluded.last_reason,updated_at=excluded.updated_at`)
    .run(clean(groupId, 160), clean(userId, 160), clean(reason, 300), now());
  return getWarning(groupId, userId);
}
function getWarning(groupId, userId) { return db.prepare('SELECT count FROM warnings WHERE group_id=? AND user_id=?').get(groupId, userId)?.count || 0; }
function resetWarning(groupId, userId) { db.prepare('DELETE FROM warnings WHERE group_id=? AND user_id=?').run(groupId, userId); }
function listWarnings(groupId, limit = 100) { return db.prepare('SELECT * FROM warnings WHERE group_id=? ORDER BY count DESC LIMIT ?').all(groupId, limit); }
function listAllWarnings(limit = 200) { return db.prepare('SELECT * FROM warnings ORDER BY updated_at DESC LIMIT ?').all(limit); }

function addSudo(userId) { db.prepare('INSERT OR IGNORE INTO sudo_users(user_id,created_at) VALUES(?,?)').run(clean(userId, 160), now()); }
function removeSudo(userId) { return db.prepare('DELETE FROM sudo_users WHERE user_id=?').run(userId).changes > 0; }
function isSudo(userId) { return Boolean(db.prepare('SELECT 1 FROM sudo_users WHERE user_id=?').get(userId)); }
function getSudoList() { return db.prepare('SELECT user_id FROM sudo_users ORDER BY created_at').all().map(row => row.user_id); }

function incrementMessageCount(groupId, userId) {
  db.prepare(`INSERT INTO message_counts(group_id,user_id,count) VALUES(?,?,1)
    ON CONFLICT(group_id,user_id) DO UPDATE SET count=count+1`).run(clean(groupId, 160), clean(userId, 160));
}
function getTopMembers(groupId, limit = 5) { return db.prepare('SELECT user_id,count FROM message_counts WHERE group_id=? ORDER BY count DESC LIMIT ?').all(groupId, limit); }

function setGroupSetting(groupId, key, value) {
  db.prepare(`INSERT INTO group_settings(group_id,key,value,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(group_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
    .run(clean(groupId, 160), clean(key, 100), JSON.stringify(value), now());
  return value;
}
function getGroupSetting(groupId, key, fallback = null) {
  const row = db.prepare('SELECT value FROM group_settings WHERE group_id=? AND key=?').get(groupId, key);
  return row ? parseJson(row.value, fallback) : fallback;
}
function deleteGroupSetting(groupId, key) { return db.prepare('DELETE FROM group_settings WHERE group_id=? AND key=?').run(groupId, key).changes > 0; }
function listGroupSettings(limit = 500) {
  return db.prepare('SELECT group_id,key,value,updated_at FROM group_settings ORDER BY updated_at DESC LIMIT ?').all(limit).map(row => ({ ...row, value: parseJson(row.value, row.value) }));
}

const consumeQuotaTx = db.transaction((scope, identity, period, limit) => {
  const row = db.prepare('SELECT count FROM usage_counters WHERE scope=? AND identity=? AND period=?').get(scope, identity, period);
  const current = row?.count || 0;
  if (current >= limit) return { allowed: false, count: current, limit };
  db.prepare(`INSERT INTO usage_counters(scope,identity,period,count) VALUES(?,?,?,1)
    ON CONFLICT(scope,identity,period) DO UPDATE SET count=count+1`).run(scope, identity, period);
  return { allowed: true, count: current + 1, limit };
});
function consumeQuota(scope, identity, period, limit) {
  return consumeQuotaTx(clean(scope, 60), clean(identity, 160), clean(period, 40), Math.max(1, Number(limit) || 1));
}

function addNote(userId, content) {
  const value = clean(content, 2000).trim();
  if (!value) throw new Error('La note est vide');
  const info = db.prepare('INSERT INTO notes(user_id,content,created_at) VALUES(?,?,?)').run(clean(userId, 160), value, now());
  return Number(info.lastInsertRowid);
}
function listNotes(userId, limit = 20) { return db.prepare('SELECT id,content,created_at FROM notes WHERE user_id=? ORDER BY id DESC LIMIT ?').all(userId, limit); }
function deleteNote(userId, id) { return db.prepare('DELETE FROM notes WHERE user_id=? AND id=?').run(userId, Number(id)).changes > 0; }

function addReminder(userId, chatId, dueAt, message) {
  const due = new Date(dueAt);
  if (!Number.isFinite(due.getTime())) throw new Error('Date du rappel invalide');
  const info = db.prepare('INSERT INTO reminders(user_id,chat_id,message,due_at,status,created_at) VALUES(?,?,?,?,?,?)')
    .run(clean(userId, 160), clean(chatId, 160), clean(message, 1500), due.toISOString(), 'pending', now());
  return Number(info.lastInsertRowid);
}
function listReminders(userId, status = 'pending', limit = 30) { return db.prepare('SELECT * FROM reminders WHERE user_id=? AND status=? ORDER BY due_at LIMIT ?').all(userId, status, limit); }
function getDueReminders(limit = 20) { return db.prepare("SELECT * FROM reminders WHERE status='pending' AND due_at<=? ORDER BY due_at LIMIT ?").all(now(), limit); }
function markReminderSent(id) { db.prepare("UPDATE reminders SET status='sent',sent_at=? WHERE id=?").run(now(), id); }
function cancelReminder(userId, id) { return db.prepare("UPDATE reminders SET status='cancelled' WHERE user_id=? AND id=? AND status='pending'").run(userId, Number(id)).changes > 0; }

function setCustomCommand(scopeId, name, response, createdBy) {
  name = clean(name, 40).replace(/^\./, '').toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(name)) throw new Error('Nom de commande invalide');
  const builtIn = ['help','menu','owner','ban','unban','settings'];
  if (builtIn.includes(name)) throw new Error('Ce nom est réservé');
  db.prepare(`INSERT INTO custom_commands(scope_id,name,response,created_by,enabled,created_at) VALUES(?,?,?,?,1,?)
    ON CONFLICT(scope_id,name) DO UPDATE SET response=excluded.response,created_by=excluded.created_by,enabled=1`)
    .run(clean(scopeId, 160), name, clean(response, 3000), clean(createdBy, 160), now());
  return name;
}
function getCustomCommand(scopeId, name) { return db.prepare('SELECT * FROM custom_commands WHERE scope_id=? AND name=? AND enabled=1').get(scopeId, clean(name, 40).toLowerCase()); }
function listCustomCommands(scopeId, limit = 100) { return db.prepare('SELECT id,name,response,enabled,created_at FROM custom_commands WHERE scope_id=? ORDER BY name LIMIT ?').all(scopeId, limit); }
function deleteCustomCommand(scopeId, name) { return db.prepare('DELETE FROM custom_commands WHERE scope_id=? AND name=?').run(scopeId, clean(name, 40).toLowerCase()).changes > 0; }

function logModeration({ groupId, action, targetId = '', actorId = '', details = '' }) {
  db.prepare('INSERT INTO moderation_logs(group_id,action,target_id,actor_id,details,created_at) VALUES(?,?,?,?,?,?)')
    .run(clean(groupId, 160), clean(action, 80), clean(targetId, 160), clean(actorId, 160), clean(details, 1000), now());
}
function listModerationLogs(groupId = null, limit = 50) {
  return groupId
    ? db.prepare('SELECT * FROM moderation_logs WHERE group_id=? ORDER BY id DESC LIMIT ?').all(groupId, limit)
    : db.prepare('SELECT * FROM moderation_logs ORDER BY id DESC LIMIT ?').all(limit);
}

function getOverviewCounts() {
  const one = sql => db.prepare(sql).get().count;
  return {
    commandEvents: one('SELECT COUNT(*) AS count FROM command_events'),
    errors: one('SELECT COUNT(*) AS count FROM errors'),
    bannedUsers: one('SELECT COUNT(*) AS count FROM banned_users'),
    pendingReminders: one("SELECT COUNT(*) AS count FROM reminders WHERE status='pending'"),
    notes: one('SELECT COUNT(*) AS count FROM notes'),
    customCommands: one('SELECT COUNT(*) AS count FROM custom_commands WHERE enabled=1'),
    groups: one('SELECT COUNT(DISTINCT group_id) AS count FROM group_settings'),
  };
}

function migrateLegacyData() {
  if (getSettingBool('legacy_migration_v1', false)) return;
  const transaction = db.transaction(() => {
    for (const userId of readJson('banned.json', [])) if (typeof userId === 'string') banUser(userId, 'Migration JSON', 'system');

    const warningData = readJson('warnings.json', {});
    for (const [groupOrUser, value] of Object.entries(warningData)) {
      if (typeof value === 'number') {
        db.prepare('INSERT OR REPLACE INTO warnings(group_id,user_id,count,last_reason,updated_at) VALUES(?,?,?,?,?)').run('legacy', groupOrUser, value, 'Migration JSON', now());
      } else if (value && typeof value === 'object') {
        for (const [userId, count] of Object.entries(value)) {
          if (Number(count) > 0) db.prepare('INSERT OR REPLACE INTO warnings(group_id,user_id,count,last_reason,updated_at) VALUES(?,?,?,?,?)').run(groupOrUser, userId, Number(count), 'Migration JSON', now());
        }
      }
    }

    const counts = readJson('messageCount.json', {});
    setSetting('isPublic', counts.isPublic !== false);
    const sources = [counts.messageCount || {}, counts];
    for (const source of sources) for (const [groupId, members] of Object.entries(source)) {
      if (['isPublic', 'messageCount'].includes(groupId) || !members || typeof members !== 'object') continue;
      for (const [userId, count] of Object.entries(members)) if (Number(count) > 0) {
        db.prepare('INSERT OR REPLACE INTO message_counts(group_id,user_id,count) VALUES(?,?,?)').run(groupId, userId, Number(count));
      }
    }

    const groupData = readJson('userGroupData.json', {});
    for (const userId of groupData.sudo || []) addSudo(userId);
    for (const category of ['antilink','antitag','antibadword','welcome','goodbye','chatbot']) {
      for (const [groupId, value] of Object.entries(groupData[category] || {})) setGroupSetting(groupId, category, value);
    }
    setSetting('autoReaction', Boolean(groupData.autoReaction));
    setSetting('legacy_migration_v1', true);
  });
  transaction();
}

async function backup(destination = path.join(DATA_DIR, 'backups', `franck-bot-${new Date().toISOString().slice(0,10)}.db`)) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  await db.backup(destination);
  return destination;
}

migrateLegacyData();

module.exports = {
  db, DB_PATH, getSetting, setSetting, getSettingBool, getApiCache, setApiCache,
  recordCommand, listCommandStats, listCommandEvents,
  recordError, listErrors, clearErrors,
  setCommandEnabled, isCommandDisabled, listDisabledCommands,
  banUser, unbanUser, isBanned, listBanned,
  incrementWarning, getWarning, resetWarning, listWarnings, listAllWarnings,
  addSudo, removeSudo, isSudo, getSudoList,
  incrementMessageCount, getTopMembers,
  setGroupSetting, getGroupSetting, deleteGroupSetting, listGroupSettings,
  consumeQuota,
  addNote, listNotes, deleteNote,
  addReminder, listReminders, getDueReminders, markReminderSent, cancelReminder,
  setCustomCommand, getCustomCommand, listCustomCommands, deleteCustomCommand,
  logModeration, listModerationLogs, getOverviewCounts,
  migrateLegacyData, backup,
};
