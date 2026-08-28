'use strict';

const isOwnerOrSudo = require('../lib/isOwner');

async function updateCommand(sock, chatId, message) {
  const senderId = message.key.participant || message.key.remoteJid;
  const allowed = message.key.fromMe || await isOwnerOrSudo(senderId, sock, chatId);
  if (!allowed) {
    await sock.sendMessage(chatId, { text: '❌ Commande réservée au propriétaire.' }, { quoted: message });
    return;
  }
  await sock.sendMessage(chatId, {
    text: '🔒 Mise à jour distante désactivée pour protéger la configuration de franck-bot.'
  }, { quoted: message });
}

module.exports = updateCommand;
