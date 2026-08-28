'use strict';

const isAdmin = require('./isAdmin');

const definitions = new Map();
const aliases = new Map();

function normalize(name) {
  return String(name || '').trim().replace(/^\./, '').toLowerCase();
}

function register(definition) {
  const name = normalize(definition.name);
  if (!/^[\p{L}0-9_-]{2,50}$/u.test(name)) throw new Error(`Nom de commande invalide : ${name}`);
  if (definitions.has(name)) throw new Error(`Commande déjà enregistrée : ${name}`);
  const def = {
    category: 'Autres',
    description: '',
    usage: `.${name}`,
    aliases: [],
    cooldown: null,
    ownerOnly: false,
    groupOnly: false,
    privateOnly: false,
    adminOnly: false,
    hidden: false,
    ...definition,
    name,
  };
  def.aliases = [...new Set([name, ...(definition.aliases || []).map(normalize)])];
  for (const alias of def.aliases) {
    if (aliases.has(alias)) throw new Error(`Alias déjà enregistré : ${alias}`);
    aliases.set(alias, name);
  }
  definitions.set(name, def);
  return def;
}

function resolve(rawText) {
  const match = String(rawText || '').trim().match(/^\.([^\s]+)/u);
  if (!match) return null;
  const name = aliases.get(normalize(match[1]));
  return name ? definitions.get(name) : null;
}

function parse(rawText) {
  const text = String(rawText || '').trim();
  const firstSpace = text.search(/\s/);
  return {
    invokedAs: normalize(firstSpace < 0 ? text : text.slice(0, firstSpace)),
    argsText: firstSpace < 0 ? '' : text.slice(firstSpace).trim(),
    args: firstSpace < 0 ? [] : text.slice(firstSpace).trim().split(/\s+/),
  };
}

async function execute(definition, context) {
  if (!definition) return false;
  const { sock, chatId, message, senderId, isGroup, isOwner } = context;
  if (definition.ownerOnly && !isOwner) {
    await sock.sendMessage(chatId, { text: '🔒 Cette commande est réservée à Franck.' }, { quoted: message });
    return true;
  }
  if (definition.groupOnly && !isGroup) {
    await sock.sendMessage(chatId, { text: '👥 Cette commande fonctionne uniquement dans un groupe.' }, { quoted: message });
    return true;
  }
  if (definition.privateOnly && isGroup) {
    await sock.sendMessage(chatId, { text: '🔐 Cette commande personnelle fonctionne uniquement en discussion privée avec le bot.' }, { quoted: message });
    return true;
  }
  if (definition.adminOnly) {
    if (!isGroup) {
      await sock.sendMessage(chatId, { text: '👥 Cette commande administrative fonctionne uniquement dans un groupe.' }, { quoted: message });
      return true;
    }
    const status = await isAdmin(sock, chatId, senderId);
    if (!status.isSenderAdmin && !message.key.fromMe && !isOwner) {
      await sock.sendMessage(chatId, { text: '🔒 Seuls les administrateurs du groupe peuvent utiliser cette commande.' }, { quoted: message });
      return true;
    }
  }
  const input = parse(context.rawText);
  await definition.execute({ ...context, ...input, definition });
  return true;
}

function list({ includeHidden = false } = {}) {
  return [...definitions.values()]
    .filter(def => includeHidden || !def.hidden)
    .sort((a, b) => a.category.localeCompare(b.category, 'fr') || a.name.localeCompare(b.name, 'fr'))
    .map(def => ({
      name: def.name,
      aliases: def.aliases,
      category: def.category,
      description: def.description,
      usage: def.usage,
      ownerOnly: def.ownerOnly,
      groupOnly: def.groupOnly,
      privateOnly: def.privateOnly,
      adminOnly: def.adminOnly,
      cooldown: def.cooldown,
    }));
}

function find(term) {
  const needle = normalize(term);
  if (!needle) return list();
  return list({ includeHidden: true }).filter(def =>
    def.name.includes(needle) || def.aliases.some(alias => alias.includes(needle)) ||
    def.description.toLowerCase().includes(needle) || def.category.toLowerCase().includes(needle)
  );
}

module.exports = { register, resolve, execute, list, find, normalize };
