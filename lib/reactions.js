'use strict';

const database = require('./database');

let isAutoReactionEnabled = database.getSettingBool('autoReaction', false);

async function addCommandReaction(sock, message) {
  try {
    if (!isAutoReactionEnabled || !message?.key?.id) return;
    await sock.sendMessage(message.key.remoteJid, { react: { text: '⏳', key: message.key } });
  } catch (error) {
    console.error('Auto-réaction:', error.message);
  }
}

async function handleAreactCommand(sock, chatId, message, isOwner) {
  if (!isOwner) {
    await sock.sendMessage(chatId, { text: '🔒 Cette commande est réservée au propriétaire.' }, { quoted: message });
    return;
  }
  const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
  const action = text.trim().split(/\s+/)[1]?.toLowerCase();
  if (action === 'on' || action === 'off') {
    isAutoReactionEnabled = action === 'on';
    database.setSetting('autoReaction', isAutoReactionEnabled);
    await sock.sendMessage(chatId, { text: `✅ Réactions automatiques ${isAutoReactionEnabled ? 'activées' : 'désactivées'}.` }, { quoted: message });
    return;
  }
  await sock.sendMessage(chatId, { text: `Réactions automatiques : ${isAutoReactionEnabled ? 'ON' : 'OFF'}\nUsage : .areact on|off` }, { quoted: message });
}

module.exports = { addCommandReaction, handleAreactCommand };
