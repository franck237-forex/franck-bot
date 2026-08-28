'use strict';

const fetch = require('node-fetch');

module.exports = async function quoteCommand(sock, chatId, message) {
  try {
    const response = await fetch('https://zenquotes.io/api/random', { timeout: 15000 });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const [quote] = await response.json();
    if (!quote?.q) throw new Error('Réponse vide');
    await sock.sendMessage(chatId, {
      text: `💬 “${quote.q}”\n\n— *${quote.a || 'Anonyme'}*\n_Source : ZenQuotes_`
    }, { quoted: message });
  } catch (error) {
    console.error('ZenQuotes:', error.message);
    await sock.sendMessage(chatId, { text: '❌ Impossible de récupérer une citation.' }, { quoted: message });
  }
};
