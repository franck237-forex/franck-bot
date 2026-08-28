'use strict';

const database = require('../lib/database');

async function warningsCommand(sock, chatId, mentionedJidList, message = null) {
  const target = mentionedJidList?.[0] || message?.message?.extendedTextMessage?.contextInfo?.participant;
  if (!target) {
    await sock.sendMessage(chatId, { text: 'Mentionne un utilisateur pour consulter ses avertissements.' }, message ? { quoted: message } : undefined);
    return;
  }
  const count = database.getWarning(chatId, target);
  await sock.sendMessage(chatId, { text: `⚠️ @${target.split('@')[0]} possède ${count} avertissement(s).`, mentions: [target] }, message ? { quoted: message } : undefined);
}

module.exports = warningsCommand;
