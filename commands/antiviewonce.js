'use strict';

/**
 * antiviewonce — forwards every "view once" (vue unique) media message to the
 * owner's DM, already decrypted (opened), as soon as the bot receives it.
 *
 * This runs INDEPENDENTLY of the antidelete feature, on every incoming
 * message. Enabled by default; toggle with `.antiviewonce on|off`.
 *
 * The owner DM is the bot's owner number (settings.ownerNumber).
 */

const fs = require('fs');
const path = require('path');
const { writeFile, unlink } = require('fs/promises');
const { downloadContentFromMessage, getContentType } = require('@whiskeysockets/baileys');
const settings = require('../settings');

const CONFIG_PATH = path.join(__dirname, '../data/antiviewonce.json');
const TEMP_DIR = path.join(__dirname, '../tmp', 'avw');
if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });

function loadConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return { enabled: true };
    const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return { enabled: cfg.enabled !== false };
  } catch {
    return { enabled: true };
  }
}

function saveConfig(cfg) {
  try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2)); } catch {}
}

function ownerJid(sock) {
  // sock.user.id looks like "237683399501:12@s.whatsapp.net"
  try {
    if (sock?.user?.id) return sock.user.id.split(':')[0] + '@s.whatsapp.net';
  } catch {}
  return settings.ownerNumber + '@s.whatsapp.net';
}

// Download a media message into a Buffer (returns null if no media key).
async function downloadBuffer(msg, type) {
  try {
    if (!msg || !msg.mediaKey) return null;
    const stream = await downloadContentFromMessage(msg, type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}

// Unwrap the view-once container and return { type, media, caption } or null.
function extractViewOnce(message) {
  const m = message?.message;
  if (!m) return null;

  // The top-level message type tells us it's a view-once message.
  let mtype = '';
  try { mtype = getContentType(m); } catch { mtype = ''; }

  const isViewOnceType = mtype === 'viewOnceMessage' || mtype === 'viewOnceMessageV2' || mtype === 'viewOnceMessageV2Extension';

  if (isViewOnceType) {
    const inner = m[mtype]?.message || m[mtype] || {};
    if (inner.imageMessage) return { type: 'image', media: inner.imageMessage, caption: inner.imageMessage.caption || '' };
    if (inner.videoMessage) return { type: 'video', media: inner.videoMessage, caption: inner.videoMessage.caption || '' };
    if (inner.audioMessage) return { type: 'audio', media: inner.audioMessage, caption: '' };
  }

  // Fallback: explicit viewOnce flag on a plain media message.
  if (m.imageMessage && (m.imageMessage.viewOnce || m.imageMessage.viewOnceV2)) {
    return { type: 'image', media: m.imageMessage, caption: m.imageMessage.caption || '' };
  }
  if (m.videoMessage && (m.videoMessage.viewOnce || m.videoMessage.viewOnceV2)) {
    return { type: 'video', media: m.videoMessage, caption: m.videoMessage.caption || '' };
  }
  if (m.audioMessage && (m.audioMessage.viewOnce || m.audioMessage.viewOnceV2)) {
    return { type: 'audio', media: m.audioMessage, caption: '' };
  }

  return null;
}

function senderName(sender) {
  return (sender || '').split('@')[0].split(':')[0];
}

async function handleViewOnce(sock, message) {
  const config = loadConfig();
  if (!config.enabled) return;

  const viewOnce = extractViewOnce(message);
  if (!viewOnce) return;

  const sender = message.key.participant || message.key.remoteJid;
  const isGroup = (message.key.remoteJid || '').endsWith('@g.us');
  let groupName = '';
  if (isGroup) {
    try {
      const md = await sock.groupMetadata(message.key.remoteJid);
      groupName = md.subject || '';
    } catch {}
  }

  const buffer = await downloadBuffer(viewOnce.media, viewOnce.type);
  if (!buffer) return;

  const from = senderName(sender);
  const where = groupName ? `dans le groupe *${groupName}*` : 'en privé';
  const caption = `🔓 *Vue unique capturée*\n\n` +
    `👤 De : @${from}\n` +
    `📍 ${where}\n` +
    (viewOnce.caption ? `\n💬 *Légende :* ${viewOnce.caption}\n` : '') +
    `⏰ ${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Douala', hour12: false })}`;

  const to = ownerJid(sock);
  try {
    if (viewOnce.type === 'image') {
      await sock.sendMessage(to, { image: buffer, caption, mentions: [sender] });
    } else if (viewOnce.type === 'video') {
      await sock.sendMessage(to, { video: buffer, caption, mentions: [sender] });
    } else if (viewOnce.type === 'audio') {
      const mime = viewOnce.media.mimetype || 'audio/ogg';
      await sock.sendMessage(to, { audio: buffer, mimetype: mime, ptt: true, mentions: [sender] });
    }
    console.log(`[antiviewonce] 📸 ${viewOnce.type} capturé de ${from} → envoyé au propriétaire`);
  } catch (e) {
    console.error('[antiviewonce] envoi échoué :', e.message || e);
  }
}

// Cleanup old temp files (safety, in case a send failed midway).
setInterval(() => {
  try {
    for (const f of fs.readdirSync(TEMP_DIR)) {
      const p = path.join(TEMP_DIR, f);
      if (Date.now() - fs.statSync(p).mtimeMs > 6 * 3600000) unlink(p).catch(() => {});
    }
  } catch {}
}, 3600000);

async function antiviewonceCommand(sock, chatId, message, arg) {
  const sub = String(arg || '').trim().toLowerCase();
  const cfg = loadConfig();
  if (!sub) {
    return sock.sendMessage(chatId, {
      text: `🔓 *Anti vue-unique*\n\nÉtat actuel : ${cfg.enabled ? '✅ Activé' : '❌ Désactivé'}\n\nUsage :\n*.antiviewonce on* — activer\n*.antiviewonce off* — désactiver\n\nQuand c'est activé, chaque photo/vidéo « vue unique » reçue est envoyée automatiquement dans ton DM, déjà ouverte.`,
    }, { quoted: message });
  }
  if (sub === 'on' || sub === 'off') {
    saveConfig({ enabled: sub === 'on' });
    return sock.sendMessage(chatId, { text: `🔓 Anti vue-unique ${sub === 'on' ? '✅ activé' : '❌ désactivé'}.` }, { quoted: message });
  }
  return sock.sendMessage(chatId, { text: 'Usage : .antiviewonce on|off' }, { quoted: message });
}

module.exports = { handleViewOnce, antiviewonceCommand };
