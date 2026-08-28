'use strict';

const messages = [
  'Ton sourire a quelque chose de spécial : il améliore instantanément ma journée. 😊',
  'Si la beauté était une langue, tu serais le plus beau des poèmes. ✨',
  'Je cherchais une bonne raison de sourire… puis ton message est arrivé. 💫',
  'Même une conversation ordinaire devient intéressante quand elle est avec toi. 😉',
  'Tu dois être le soleil, parce que tu illumines tout autour de toi. ☀️',
];

async function flirtCommand(sock, chatId, message) {
  const text = messages[Math.floor(Math.random() * messages.length)];
  await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = { flirtCommand };
