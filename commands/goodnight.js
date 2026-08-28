'use strict';

const messages = [
  'Bonne nuit 🌙 Que ton sommeil soit paisible et tes rêves magnifiques.',
  'Repose-toi bien. Demain est une nouvelle occasion de briller. ✨',
  'Que cette nuit t’apporte calme, repos et de beaux rêves. 😴',
  'Ferme les yeux, oublie les soucis et laisse la nuit prendre soin de toi. 🌌',
  'Douce nuit à toi. Que demain commence avec un grand sourire. 💫',
];

async function goodnightCommand(sock, chatId, message) {
  const text = messages[Math.floor(Math.random() * messages.length)];
  await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = { goodnightCommand };
