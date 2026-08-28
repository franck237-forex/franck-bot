'use strict';

const database = require('../lib/database');
const isAdmin = require('../lib/isAdmin');
const { isSudo } = require('../lib/index');

function targetFrom(message) {
  return message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
    message.message?.extendedTextMessage?.contextInfo?.participant || null;
}

async function banCommand(sock, chatId, message) {
  const isGroup = chatId.endsWith('@g.us');
  const senderId = message.key.participant || message.key.remoteJid;
  if (isGroup) {
    const status = await isAdmin(sock, chatId, senderId);
    if (!status.isBotAdmin) return sock.sendMessage(chatId, { text: '❌ Le bot doit être administrateur pour bannir.' }, { quoted: message });
    if (!status.isSenderAdmin && !message.key.fromMe) return sock.sendMessage(chatId, { text: '🔒 Seuls les administrateurs peuvent bannir.' }, { quoted: message });
  } else if (!message.key.fromMe && !(await isSudo(senderId))) {
    return sock.sendMessage(chatId, { text: '🔒 Commande réservée à Franck et aux sudo.' }, { quoted: message });
  }
  const target = targetFrom(message);
  if (!target) return sock.sendMessage(chatId, { text: 'Mentionne un utilisateur ou réponds à son message.' }, { quoted: message });
  const botNumber = String(sock.user?.id || '').split(':')[0];
  if (String(target).split('@')[0].split(':')[0] === botNumber) return sock.sendMessage(chatId, { text: '❌ Le bot ne peut pas se bannir lui-même.' }, { quoted: message });
  if (database.isBanned(target)) return sock.sendMessage(chatId, { text: `@${target.split('@')[0]} est déjà banni.`, mentions: [target] }, { quoted: message });
  database.banUser(target, `Banni depuis ${isGroup ? 'un groupe' : 'une discussion privée'}`, senderId);
  database.logModeration({ groupId: chatId, action: 'ban', targetId: target, actorId: senderId, details: 'Utilisateur banni du bot.' });
  await sock.sendMessage(chatId, { text: `✅ @${target.split('@')[0]} a été banni du bot.`, mentions: [target] }, { quoted: message });
}

module.exports = banCommand;
