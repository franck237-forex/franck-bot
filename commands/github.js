'use strict';

const settings = require('../settings');

async function githubCommand(sock, chatId, message) {
  await sock.sendMessage(chatId, {
    text: `💻 *${settings.botName}*\n\nPropriétaire : ${settings.botOwner}\nVersion : ${settings.version}\nBranche personnalisée : franck-owner\n\nCe déploiement personnel est maintenu pour Franck. Le dépôt source amont reste conservé uniquement dans la configuration Git du projet.`
  }, message ? { quoted: message } : undefined);
}

module.exports = githubCommand;
