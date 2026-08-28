'use strict';

const fetch = require('node-fetch');

async function truthCommand(sock, chatId, message) {
  try {
    const response = await fetch('https://api.truthordarebot.xyz/v1/truth', { timeout: 15000 });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const text = data.translations?.fr || data.question;
    if (!text) throw new Error('Réponse vide');
    await sock.sendMessage(chatId, { text: `🤔 *Vérité*\n\n${text}` }, { quoted: message });
  } catch (error) {
    console.error('Truth API:', error.message);
    await sock.sendMessage(chatId, { text: '❌ Impossible de récupérer une question vérité.' }, { quoted: message });
  }
}

module.exports = { truthCommand };
