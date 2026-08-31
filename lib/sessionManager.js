'use strict';

/**
 * sessionManager — multi-session orchestration for franck-bot.
 *
 * Each "user bot" runs as an independent child process (fork of index.js) with:
 *   - its own auth folder   : ./sessions/<number>/
 *   - its own owner number  : OWNER_NUMBER=<number>
 *   - CHILD_SESSION=1       : skip dashboard/background services (RAM saving)
 *
 * This keeps process isolation: one session crashing never takes down the
 * main bot or the other sessions. Metadata is persisted to data/sessions.json.
 */

const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SESSIONS_DIR = path.join(ROOT, 'sessions');
const META_PATH = path.join(ROOT, 'data', 'sessions.json');
const LOGS_DIR = path.join(ROOT, 'sessions', '_logs');

const MAX_SESSIONS = parseInt(process.env.MAX_SESSIONS || '300', 10);
const RESTART_DELAY_MS = parseInt(process.env.SESSION_RESTART_DELAY || '5000', 10);
const MAX_RESTARTS = parseInt(process.env.SESSION_MAX_RESTARTS || '10', 10);

/** @type {Map<string, {child: import('child_process').ChildProcess, restarts: number, startedAt: number}>} */
const children = new Map();

function ensureDirs() {
  if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
}

function loadMeta() {
  try {
    if (!fs.existsSync(META_PATH)) return {};
    return JSON.parse(fs.readFileSync(META_PATH, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveMeta(meta) {
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 2));
}

function sanitizeNumber(raw) {
  return String(raw || '').replace(/[^0-9]/g, '');
}

function sessionDir(number) {
  return path.join(SESSIONS_DIR, sanitizeNumber(number));
}

function logPath(number) {
  return path.join(LOGS_DIR, `${sanitizeNumber(number)}.log`);
}

function list() {
  const meta = loadMeta();
  return Object.keys(meta).map((n) => ({ number: n, ...meta[n], running: children.has(n) }));
}

function get(number) {
  const meta = loadMeta();
  return meta[sanitizeNumber(number)] || null;
}

function exists(number) {
  return !!get(number) || children.has(sanitizeNumber(number));
}

function add(number, extra = {}) {
  ensureDirs();
  const meta = loadMeta();
  const n = sanitizeNumber(number);
  if (!n) throw new Error('Numéro invalide');
  meta[n] = {
    number: n,
    active: true,
    status: 'pending',
    createdAt: new Date().toISOString(),
    lastStart: null,
    ...extra,
  };
  saveMeta(meta);
  return meta[n];
}

function update(number, patch) {
  const meta = loadMeta();
  const n = sanitizeNumber(number);
  if (!meta[n]) return null;
  meta[n] = { ...meta[n], ...patch, updatedAt: new Date().toISOString() };
  saveMeta(meta);
  return meta[n];
}

function remove(number) {
  const n = sanitizeNumber(number);
  stop(n);
  const meta = loadMeta();
  delete meta[n];
  saveMeta(meta);
  // Delete the auth folder so a future .pair starts clean.
  try { fs.rmSync(sessionDir(n), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(logPath(n), { force: true }); } catch {}
}

function canAdd() {
  return children.size < MAX_SESSIONS;
}

function runningCount() {
  return children.size;
}

function isRunning(number) {
  return children.has(sanitizeNumber(number));
}

function capacity() {
  return { running: children.size, max: MAX_SESSIONS, available: Math.max(0, MAX_SESSIONS - children.size) };
}

/**
 * Spawn a child bot for `number`.
 * @returns {{spawned:boolean, already:boolean, pid?:number}}
 */
function spawn(number) {
  ensureDirs();
  const n = sanitizeNumber(number);
  if (children.has(n)) return { spawned: false, already: true, pid: children.get(n).child.pid };
  if (!canAdd()) throw new Error(`Limite de ${MAX_SESSIONS} sessions atteinte.`);

  const logFd = fs.openSync(logPath(n), 'a');
  const child = fork(path.join(ROOT, 'index.js'), [], {
    cwd: ROOT,
    env: {
      ...process.env,
      SESSION_DIR: sessionDir(n),
      OWNER_NUMBER: n,
      BOT_NAME: `franck-bot-${n}`,
      CHILD_SESSION: '1',
    },
    stdio: ['ignore', logFd, logFd, 'ipc'],
    detached: false,
  });

  children.set(n, { child, restarts: 0, startedAt: Date.now() });
  update(n, { running: true, pid: child.pid, status: 'running', lastStart: new Date().toISOString() });

  child.on('exit', (code) => {
    try { fs.closeSync(logFd); } catch {}
    const rec = children.get(n);
    children.delete(n);
    const meta = get(n);
    update(n, { running: false, pid: null, status: 'stopped', lastExit: new Date().toISOString(), exitCode: code });
    // Auto-restart only if still marked active and restart budget remains.
    if (meta && meta.active && rec && rec.restarts < MAX_RESTARTS) {
      setTimeout(() => {
        const r = children.get(n);
        if (!r) {
          const again = spawn(n);
          if (again && again.spawned && again.pid) {
            const cur = children.get(n);
            if (cur) cur.restarts = (rec.restarts || 0) + 1;
          }
        }
      }, RESTART_DELAY_MS);
    }
  });

  child.on('error', (err) => {
    update(n, { status: 'error', error: String(err.message || err) });
  });

  return { spawned: true, pid: child.pid };
}

function stop(number) {
  const n = sanitizeNumber(number);
  const rec = children.get(n);
  if (rec) {
    rec.child.kill('SIGTERM');
    children.delete(n);
  }
  update(n, { running: false, status: 'stopped', pid: null, lastExit: new Date().toISOString() });
}

function stopAll() {
  for (const n of [...children.keys()]) stop(n);
}

function removeAll() {
  for (const n of [...children.keys()]) stop(n);
  const meta = loadMeta();
  for (const n of Object.keys(meta)) {
    try { fs.rmSync(sessionDir(n), { recursive: true, force: true }); } catch {}
    try { fs.rmSync(logPath(n), { force: true }); } catch {}
  }
  saveMeta({});
}

module.exports = {
  list, get, exists, add, update, remove,
  canAdd, runningCount, isRunning, capacity,
  spawn, stop, stopAll, removeAll,
  sessionDir, logPath,
  MAX_SESSIONS,
};
