'use strict';

const fetch = require('node-fetch');

const checks = [
  ['Open-Meteo', 'https://api.open-meteo.com/v1/forecast?latitude=3.87&longitude=11.52&current=temperature_2m'],
  ['Banque mondiale', 'https://api.worldbank.org/v2/country/CMR?format=json'],
  ['PokéAPI', 'https://pokeapi.co/api/v2/pokemon/1'],
  ['GitHub', 'https://api.github.com/rate_limit'],
  ['TimeAPI.io', 'https://timeapi.io/api/time/current/zone?timeZone=Africa%2FDouala'],
  ['Spaceflight News', 'https://api.spaceflightnewsapi.net/v4/articles/?limit=1'],
];
const statuses = new Map(checks.map(([name]) => [name, { name, status: 'pending', latencyMs: null, checkedAt: null, error: null }]));
let timer;
let running = false;

async function check(name, url) {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'franck-bot/3.1' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    statuses.set(name, { name, status: 'up', latencyMs: Date.now() - started, checkedAt: new Date().toISOString(), error: null });
  } catch (error) {
    statuses.set(name, { name, status: 'down', latencyMs: Date.now() - started, checkedAt: new Date().toISOString(), error: error.name === 'AbortError' ? 'timeout' : String(error.message).slice(0, 100) });
  } finally { clearTimeout(timeout); }
}

async function checkAll() {
  if (running) return getStatuses();
  running = true;
  try { await Promise.all(checks.map(([name, url]) => check(name, url))); }
  finally { running = false; }
  return getStatuses();
}

function getStatuses() { return [...statuses.values()]; }
function start() {
  if (timer) return;
  setTimeout(checkAll, 1000).unref?.();
  timer = setInterval(checkAll, 10 * 60 * 1000);
  timer.unref?.();
}
function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { start, stop, checkAll, getStatuses };
