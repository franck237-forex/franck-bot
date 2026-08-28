'use strict';

const database = require('../lib/database');
const isAdmin = require('../lib/isAdmin');
const { isSudo } = require('../lib/index');

async function unbanCommand(sock, chatId, message) {
  const senderId = message.key.participant || message.key.remoteJid;
  if (chatId.endsWith('@g.us')) {
    const status = await isAdmin(sock, chatId, senderId);
    if (!status.isSenderAdmin && !message.key.fromMe) return sock.sendMessage(chatId, { text: '🔒 Seuls les administrateurs peuvent débannir.' }, { quoted: message });
  } else if (!message.key.fromMe && !(await isSudo(senderId))) {
    return sock.sendMessage(chatId, { text: '🔒 Commande réservée à Franck et aux sudo.' }, { quoted: message });
  }
  const target = message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
    message.message?.extendedTextMessage?.contextInfo?.participant;
  if (!target) return sock.sendMessage(chatId, { text: 'Mentionne un utilisateur ou réponds à son message.' }, { quoted: message });
  const removed = database.unbanUser(target);
  if (removed) database.logModeration({ groupId: chatId, action: 'unban', targetId: target, actorId: senderId, details: 'Utilisateur débanni du bot.' });
  await sock.sendMessage(chatId, { text: removed ? `✅ @${target.split('@')[0]} a été débanni.` : `ℹ️ @${target.split('@')[0]} n’était pas banni.`, mentions: [target] }, { quoted: message });
}

module.exports = unbanCommand;
