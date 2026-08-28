'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbPath = path.join(__dirname, '..', 'data', '.test-dashboard.db');
for (const suffix of ['', '-wal', '-shm']) try { fs.unlinkSync(dbPath + suffix); } catch {}
process.env.DATABASE_PATH = dbPath;
process.env.DASHBOARD_ENABLED = 'true';
process.env.DASHBOARD_HOST = '127.0.0.1';
process.env.DASHBOARD_PORT = '0';
process.env.DASHBOARD_USERNAME = 'Franck';
process.env.DASHBOARD_PASSWORD = 'Test-Dashboard-2026!';
process.env.DASHBOARD_SECURE_COOKIE = 'false';

const database = require('../lib/database');
require('../commands/modern');
const { startDashboard, stopDashboard, assets } = require('../dashboard/server');
const vm = require('vm');

function request(port, options = {}, body = '') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, ...options }, res => {
      let data = ''; res.setEncoding('utf8'); res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject); if (body) req.write(body); req.end();
  });
}

async function run() {
  new vm.Script(assets.APP_JS, { filename: 'dashboard/app.js' });
  assert(assets.CSS.includes('.sidebar'));
  const server = startDashboard();
  assert(server);
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const port = server.address().port;

  const health = await request(port, { path: '/healthz' });
  assert.strictEqual(health.status, 200);
  assert.strictEqual(JSON.parse(health.body).ok, true);

  const redirect = await request(port, { path: '/' });
  assert.strictEqual(redirect.status, 303);

  const loginBody = 'username=Franck&password=Test-Dashboard-2026%21';
  const login = await request(port, { path: '/login', method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(loginBody) } }, loginBody);
  assert.strictEqual(login.status, 303);
  const cookie = login.headers['set-cookie'][0].split(';')[0];

  const page = await request(port, { path: '/', headers: { Cookie: cookie } });
  assert.strictEqual(page.status, 200);
  assert(page.body.includes('CENTRE DE CONTRÔLE'));
  const csrf = page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  assert(csrf);

  const overview = await request(port, { path: '/api/overview', headers: { Cookie: cookie } });
  assert.strictEqual(overview.status, 200);
  assert.strictEqual(JSON.parse(overview.body).runtime.botName, 'franck-bot');

  const payload = JSON.stringify({ defaultCooldownSeconds: 3, globalCommandsPerMinute: 150, userBurstLimit: 8, aiDailyLimit: 25 });
  const update = await request(port, { path: '/api/settings', method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }, payload);
  assert.strictEqual(update.status, 200);
  assert.strictEqual(database.getSetting('defaultCooldownSeconds'), 3);

  console.log(`Dashboard tests OK — HTTP, authentification, session, CSRF et API sur port ${port}`);
}

run().then(stopDashboard).finally(() => {
  try { database.db.close(); } catch {}
  for (const suffix of ['', '-wal', '-shm']) try { fs.unlinkSync(dbPath + suffix); } catch {}
}).catch(async error => { console.error(error); await stopDashboard(); process.exit(1); });
