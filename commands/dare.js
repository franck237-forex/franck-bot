'use strict';

const fetch = require('node-fetch');

async function dareCommand(sock, chatId, message) {
  try {
    const response = await fetch('https://api.truthordarebot.xyz/v1/dare', { timeout: 15000 });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const text = data.translations?.fr || data.question;
    if (!text) throw new Error('Réponse vide');
    await sock.sendMessage(chatId, { text: `🎯 *Action*\n\n${text}` }, { quoted: message });
  } catch (error) {
    console.error('Dare API:', error.message);
    await sock.sendMessage(chatId, { text: '❌ Impossible de récupérer une action.' }, { quoted: message });
  }
}

module.exports = { dareCommand };
