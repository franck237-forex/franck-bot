'use strict';

const database = require('./database');
const runtime = require('./runtime');

const userCooldowns = new Map();
const burstWindows = new Map();
const globalEvents = [];

const HEAVY_COMMANDS = new Set([
  'imagine','flux','dalle','sora','remini','removebg','enhance','upscale','video','ytmp4','play','song','spotify',
  'instagram','facebook','tiktok','stickertelegram','tgsticker','ss','ssweb','screenshot','tts','emojimix'
]);
const OWNER_SAFE = new Set(['health','menu','help','apistatus','enablecmd','disablecmd']);

function extractCommand(text = '') {
  const match = String(text).trim().match(/^\.([^\s]+)/u);
  return match ? match[1].toLowerCase() : '';
}

function cooldownFor(command) {
  const configured = database.getSetting(`cooldown:${command}`, null);
  if (Number.isFinite(Number(configured)) && Number(configured) >= 0) return Number(configured);
  return HEAVY_COMMANDS.has(command) ? 15 : Number(database.getSetting('defaultCooldownSeconds', 2));
}

function cleanMaps(now) {
  if (userCooldowns.size > 5000) for (const [key, expires] of userCooldowns) if (expires <= now) userCooldowns.delete(key);
  while (globalEvents.length && globalEvents[0] < now - 60_000) globalEvents.shift();
}

function beforeCommand({ rawText, userId, chatId, isGroup, isOwner = false }) {
  const command = extractCommand(rawText);
  if (!command) return { allowed: false, silent: true, reason: 'Commande invalide' };
  const now = Date.now();
  cleanMaps(now);

  if (database.isCommandDisabled(command) && !(isOwner && OWNER_SAFE.has(command))) {
    return { allowed: false, reason: `⛔ La commande *.${command}* est temporairement désactivée.` };
  }

  if (String(rawText).length > 5000) {
    return { allowed: false, reason: '❌ Cette commande est trop longue (maximum 5 000 caractères).' };
  }

  if (!isOwner) {
    const globalLimit = Number(database.getSetting('globalCommandsPerMinute', 120));
    if (globalEvents.length >= globalLimit) {
      return { allowed: false, reason: '⏳ Le bot reçoit trop de commandes. Réessaie dans quelques secondes.' };
    }

    const burstKey = String(userId);
    const burst = (burstWindows.get(burstKey) || []).filter(ts => ts > now - 10_000);
    const burstLimit = Number(database.getSetting('userBurstLimit', 7));
    if (burst.length >= burstLimit) {
      burstWindows.set(burstKey, burst);
      return { allowed: false, reason: '🛑 Trop de commandes en peu de temps. Attends quelques secondes.' };
    }
    burst.push(now);
    burstWindows.set(burstKey, burst);

    const key = `${userId}:${command}`;
    const expires = userCooldowns.get(key) || 0;
    if (expires > now) {
      const seconds = Math.max(1, Math.ceil((expires - now) / 1000));
      return { allowed: false, reason: `⏳ Patiente encore ${seconds} seconde${seconds > 1 ? 's' : ''} avant de réutiliser *.${command}*.` };
    }
    userCooldowns.set(key, now + cooldownFor(command) * 1000);
    globalEvents.push(now);
  }

  return {
    allowed: true,
    context: { command, userId, chatId, isGroup: Boolean(isGroup), startedAt: now }
  };
}

function afterCommand(context, success = true, error = null) {
  if (!context) return;
  const durationMs = Date.now() - context.startedAt;
  try {
    database.recordCommand({ ...context, success, durationMs, error: error?.message || error || null });
  } catch (dbError) {
    runtime.recordError('command-stats', dbError);
  }
  runtime.markCommand(success);
}

function getPolicy() {
  return {
    defaultCooldownSeconds: Number(database.getSetting('defaultCooldownSeconds', 2)),
    globalCommandsPerMinute: Number(database.getSetting('globalCommandsPerMinute', 120)),
    userBurstLimit: Number(database.getSetting('userBurstLimit', 7)),
    heavyCommands: [...HEAVY_COMMANDS].sort(),
  };
}

module.exports = { extractCommand, beforeCommand, afterCommand, cooldownFor, getPolicy };
