'use strict';

const { downloadContentFromMessage, getContentType } = require('@whiskeysockets/baileys');
const settings = require('../settings');

function ownerJid(sock) {
  try {
    if (sock?.user?.id) return sock.user.id.split(':')[0] + '@s.whatsapp.net';
  } catch {}
  return settings.ownerNumber + '@s.whatsapp.net';
}

// Download a media message to a Buffer.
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

// Extract the media from a quoted message that may be wrapped in a view-once
// container. Returns { type, media, caption } or null.
function extractQuotedMedia(quoted) {
  if (!quoted) return null;

  // 1) View-once wrappers
  const wrapped = quoted.viewOnceMessageV2?.message
    || quoted.viewOnceMessage?.message
    || quoted.viewOnceMessageV2Extension?.message;
  if (wrapped) {
    if (wrapped.imageMessage) return { type: 'image', media: wrapped.imageMessage, caption: wrapped.imageMessage.caption || '' };
    if (wrapped.videoMessage) return { type: 'video', media: wrapped.videoMessage, caption: wrapped.videoMessage.caption || '' };
    if (wrapped.audioMessage) return { type: 'audio', media: wrapped.audioMessage, caption: '' };
  }

  // 2) Direct media with a viewOnce flag
  if (quoted.imageMessage && (quoted.imageMessage.viewOnce || quoted.imageMessage.viewOnceV2)) {
    return { type: 'image', media: quoted.imageMessage, caption: quoted.imageMessage.caption || '' };
  }
  if (quoted.videoMessage && (quoted.videoMessage.viewOnce || quoted.videoMessage.viewOnceV2)) {
    return { type: 'video', media: quoted.videoMessage, caption: quoted.videoMessage.caption || '' };
  }
  if (quoted.audioMessage && (quoted.audioMessage.viewOnce || quoted.audioMessage.viewOnceV2)) {
    return { type: 'audio', media: quoted.audioMessage, caption: '' };
  }

  // 3) Any regular media (allow .vv on normal media too, as a convenience)
  if (quoted.imageMessage) return { type: 'image', media: quoted.imageMessage, caption: quoted.imageMessage.caption || '' };
  if (quoted.videoMessage) return { type: 'video', media: quoted.videoMessage, caption: quoted.videoMessage.caption || '' };
  if (quoted.audioMessage) return { type: 'audio', media: quoted.audioMessage, caption: '' };
  if (quoted.stickerMessage) return { type: 'sticker', media: quoted.stickerMessage, caption: '' };

  return null;
}

async function viewonceCommand(sock, chatId, message) {
  const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage
    || message.message?.imageMessage?.contextInfo?.quotedMessage
    || message.message?.videoMessage?.contextInfo?.quotedMessage
    || message.message?.conversation; // fallback (never used, keeps type)

  const extracted = extractQuotedMedia(quoted);
  if (!extracted) {
    return sock.sendMessage(chatId, { text: '❌ Réponds à une image/vidéo (de préférence « vue unique ») avec .vv pour la recevoir dans ton DM.' }, { quoted: message });
  }

  const buffer = await downloadBuffer(extracted.media, extracted.type === 'sticker' ? 'sticker' : extracted.type);
  if (!buffer) {
    return sock.sendMessage(chatId, { text: '⚠️ Impossible de récupérer ce média (clé de déchiffrement absente ou média déjà consommé).' }, { quoted: message });
  }

  const sender = quoted?.key?.participant || message.key.participant || message.key.remoteJid;
  const from = (sender || '').split('@')[0].split(':')[0];
  const caption = `🔓 *Média récupéré*\n👤 De : @${from}\n${extracted.caption ? `💬 ${extracted.caption}\n` : ''}⏰ ${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Douala', hour12: false })}`;

  const to = ownerJid(sock);
  try {
    if (extracted.type === 'image') {
      await sock.sendMessage(to, { image: buffer, caption, mentions: [sender] });
    } else if (extracted.type === 'video') {
      await sock.sendMessage(to, { video: buffer, caption, mentions: [sender] });
    } else if (extracted.type === 'audio') {
      await sock.sendMessage(to, { audio: buffer, mimetype: extracted.media.mimetype || 'audio/ogg', ptt: true, mentions: [sender] });
    } else if (extracted.type === 'sticker') {
      await sock.sendMessage(to, { sticker: buffer, mentions: [sender] });
    }
    await sock.sendMessage(chatId, { text: '📩 Média envoyé dans ton DM. ✅' }, { quoted: message });
  } catch (e) {
    console.error('[vv] envoi DM échoué :', e.message || e);
    await sock.sendMessage(chatId, { text: `❌ Envoi échoué : ${e.message || e}` }, { quoted: message });
  }
}

module.exports = viewonceCommand;
