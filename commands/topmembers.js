'use strict';

const database = require('../lib/database');

function incrementMessageCount(groupId, userId) {
  try { database.incrementMessageCount(groupId, userId); }
  catch (error) { console.error('Compteur messages:', error.message); }
}

async function topMembers(sock, chatId, isGroup) {
  if (!isGroup) return sock.sendMessage(chatId, { text: '👥 Cette commande fonctionne uniquement dans un groupe.' });
  const members = database.getTopMembers(chatId, 10);
  if (!members.length) return sock.sendMessage(chatId, { text: 'Aucune activité enregistrée pour le moment.' });
  const text = members.map((row, index) => `${index + 1}. @${row.user_id.split('@')[0]} — ${row.count} message(s)`).join('\n');
  await sock.sendMessage(chatId, { text: `🏆 *Membres les plus actifs*\n\n${text}`, mentions: members.map(row => row.user_id) });
}

module.exports = { incrementMessageCount, topMembers };
