'use strict';

require('dotenv').config();
const runtime = require('../lib/runtime');
const { startDashboard, stopDashboard } = require('./server');
const { startServices, stopServices } = require('../lib/services');

runtime.setConnection('offline');
startServices();
const server = startDashboard();
if (!server) {
  console.error('Le dashboard n’a pas démarré. Vérifie DASHBOARD_PASSWORD et DASHBOARD_ENABLED.');
  process.exitCode = 1;
}

async function shutdown() {
  stopServices();
  await stopDashboard();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
