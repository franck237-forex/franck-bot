'use strict';

const fs = require('fs');
const path = require('path');
const registry = require('./commandRegistry');
const database = require('./database');
const { COMMANDS: FREE_API_COMMANDS } = require('../commands/freeapi');

let cache = null;

function extractLegacyAliases() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const commands = new Set();
  const patterns = [
    /userMessage\s*={2,3}\s*['"]\.([\p{L}0-9][\p{L}0-9_-]*)/gu,
    /userMessage\.startsWith\(\s*['"]\.([\p{L}0-9][\p{L}0-9_-]*)/gu,
    /buttonId\s*={2,3}\s*['"]\.([\p{L}0-9][\p{L}0-9_-]*)/gu,
    /buttonId:\s*['"]\.([\p{L}0-9][\p{L}0-9_-]*)/gu,
  ];
  for (const pattern of patterns) for (const match of source.matchAll(pattern)) commands.add(match[1].toLowerCase());
  for (const line of source.split('\n')) {
    if (!line.includes('case ')) continue;
    for (const match of line.matchAll(/['"]\.([\p{L}0-9][\p{L}0-9_-]*)/gu)) commands.add(match[1].toLowerCase());
  }
  return commands;
}

function build() {
  const map = new Map();
  for (const name of extractLegacyAliases()) map.set(name, {
    name, aliases: [name], category: 'Commandes historiques', description: 'Commande compatible du bot', usage: `.${name}`, source: 'legacy'
  });
  for (const name of FREE_API_COMMANDS) map.set(name, {
    name, aliases: [name], category: 'API gratuites', description: 'Commande utilisant une API publique', usage: `.${name}`, source: 'freeapi'
  });
  for (const def of registry.list({ includeHidden: true })) {
    for (const alias of def.aliases) map.set(alias, { ...def, name: alias, canonical: def.name, source: 'registry' });
  }
  cache = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return cache;
}

function listCommands({ refresh = false } = {}) {
  const list = refresh || !cache ? build() : cache;
  const disabled = new Set(database.listDisabledCommands().map(row => row.command));
  const stats = new Map(database.listCommandStats(500).map(row => [row.command, row]));
  return list.map(command => ({ ...command, enabled: !disabled.has(command.name), stats: stats.get(command.name) || null }));
}

function searchCommands(term, limit = 20) {
  const needle = String(term || '').replace(/^\./, '').toLowerCase().trim();
  return listCommands().filter(command => !needle ||
    command.name.includes(needle) || command.description.toLowerCase().includes(needle) || command.category.toLowerCase().includes(needle)
  ).slice(0, limit);
}

function distance(a, b) {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous.splice(0, previous.length, ...current);
  }
  return previous[b.length];
}

function suggestCommands(term, limit = 3) {
  const needle = String(term || '').replace(/^\./, '').toLowerCase().trim();
  if (!needle) return [];
  return listCommands().map(command => ({ command, score: distance(needle, command.name) }))
    .filter(item => item.score <= Math.max(2, Math.floor(needle.length / 3)))
    .sort((a, b) => a.score - b.score || a.command.name.localeCompare(b.command.name, 'fr'))
    .slice(0, limit).map(item => item.command);
}

module.exports = { listCommands, searchCommands, suggestCommands };
