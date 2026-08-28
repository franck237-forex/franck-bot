'use strict';

const fs = require('fs');
const path = require('path');
const { sanitizeError } = require('./security');

const LOG_DIR = path.join(__dirname, '..', 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });

function write(level, scope, message, meta = {}) {
  const record = {
    timestamp: new Date().toISOString(),
    level,
    scope: String(scope || 'app').slice(0, 100),
    message: sanitizeError(message, 2000),
    meta,
  };
  const file = path.join(LOG_DIR, `bot-${record.timestamp.slice(0, 10)}.log`);
  fs.appendFile(file, `${JSON.stringify(record)}\n`, () => {});
}

function cleanup(days = 7) {
  const cutoff = Date.now() - days * 86400000;
  try {
    for (const name of fs.readdirSync(LOG_DIR)) {
      const file = path.join(LOG_DIR, name);
      if (name.endsWith('.log') && fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
    }
  } catch {}
}

module.exports = {
  info: (scope, message, meta) => write('info', scope, message, meta),
  warn: (scope, message, meta) => write('warn', scope, message, meta),
  error: (scope, error, meta) => write('error', scope, error?.stack || error, meta),
  cleanup,
};
