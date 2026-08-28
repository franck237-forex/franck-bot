'use strict';

const messages = [
  '🌹 Une rose pour te rappeler que tu es une personne précieuse.',
  '🌹 Comme une rose embellit le jardin, ta présence embellit la vie de ceux qui t’entourent.',
  '🌹 Cette rose virtuelle porte un message simple : tu mérites de belles choses.',
  '🌹 Que cette rose ajoute un peu de couleur, de douceur et de joie à ta journée.',
  '🌹 Une fleur se fane, mais un beau souvenir reste longtemps dans le cœur.',
];

async function rosedayCommand(sock, chatId, message) {
  const text = messages[Math.floor(Math.random() * messages.length)];
  await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = { rosedayCommand };
