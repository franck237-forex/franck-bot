'use strict';

const messages = [
  'Dans le silence de la nuit, les rêves parlent au cœur ; chaque étoile rappelle qu’après l’ombre revient la lumière. ✨',
  'Le temps passe, les visages changent, mais les souvenirs sincères gardent toujours la même couleur. 🌙',
  'N’attends pas que l’orage disparaisse : apprends à trouver ton rythme même sous la pluie. 🌧️',
  'Les plus belles routes ne sont pas toujours faciles, mais chaque pas courageux rapproche de l’horizon. 🌅',
  'Un mot doux peut sembler petit, pourtant il suffit parfois à réparer une journée entière. 💫',
];

async function shayariCommand(sock, chatId, message) {
  const text = messages[Math.floor(Math.random() * messages.length)];
  await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = { shayariCommand };
