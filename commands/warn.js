'use strict';

const isAdmin = require('../lib/isAdmin');
const database = require('../lib/database');

async function warnCommand(sock, chatId, senderId, mentionedJids, message) {
  if (!chatId.endsWith('@g.us')) return sock.sendMessage(chatId, { text: '👥 Cette commande fonctionne uniquement dans un groupe.' }, { quoted: message });
  const status = await isAdmin(sock, chatId, senderId);
  if (!status.isBotAdmin) return sock.sendMessage(chatId, { text: '❌ Le bot doit être administrateur.' }, { quoted: message });
  if (!status.isSenderAdmin && !message.key.fromMe) return sock.sendMessage(chatId, { text: '🔒 Seuls les administrateurs peuvent avertir.' }, { quoted: message });
  const target = mentionedJids?.[0] || message.message?.extendedTextMessage?.contextInfo?.participant;
  if (!target) return sock.sendMessage(chatId, { text: 'Mentionne un utilisateur ou réponds à son message.' }, { quoted: message });
  const limit = Number(database.getGroupSetting(chatId, 'warningLimit', database.getSetting('warningLimit', 3)));
  const count = database.incrementWarning(chatId, target, 'Avertissement manuel');
  database.logModeration({ groupId: chatId, action: 'warn', targetId: target, actorId: senderId, details: `Avertissement ${count}/${limit}` });
  await sock.sendMessage(chatId, {
    text: `⚠️ *@${target.split('@')[0]} averti*\nAvertissement : ${count}/${limit}\nPar : @${senderId.split('@')[0]}`,
    mentions: [target, senderId]
  }, { quoted: message });
  if (count >= limit) {
    try {
      await sock.groupParticipantsUpdate(chatId, [target], 'remove');
      database.resetWarning(chatId, target);
      database.logModeration({ groupId: chatId, action: 'auto-kick', targetId: target, actorId: 'franck-bot', details: `${limit} avertissements atteints.` });
      await sock.sendMessage(chatId, { text: `🚫 @${target.split('@')[0]} a été exclu après ${limit} avertissements.`, mentions: [target] });
    } catch (error) {
      database.recordError('warn-auto-kick', error);
      await sock.sendMessage(chatId, { text: '❌ Impossible d’exclure cet utilisateur.' });
    }
  }
}

module.exports = warnCommand;
