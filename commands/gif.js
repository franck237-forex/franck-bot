'use strict';

const axios = require('axios');

async function gifCommand(sock, chatId, query, message) {
  const apiKey = process.env.GIPHY_API_KEY;
  if (!query) {
    await sock.sendMessage(chatId, { text: 'Usage : .gif <recherche>' }, message ? { quoted: message } : undefined);
    return;
  }
  if (!apiKey) {
    await sock.sendMessage(chatId, { text: '🔑 Ajoute GIPHY_API_KEY dans .env pour activer .gif.' }, message ? { quoted: message } : undefined);
    return;
  }
  try {
    const response = await axios.get('https://api.giphy.com/v1/gifs/search', {
      params: { api_key: apiKey, q: query, limit: 1, rating: 'g' },
      timeout: 15000,
    });
    const gifUrl = response.data.data?.[0]?.images?.downsized_medium?.url;
    if (!gifUrl) throw new Error('Aucun GIF trouvé');
    await sock.sendMessage(chatId, { video: { url: gifUrl }, caption: `GIF : ${query}`, gifPlayback: true }, message ? { quoted: message } : undefined);
  } catch (error) {
    console.error('Giphy:', error.response?.data || error.message);
    await sock.sendMessage(chatId, { text: `❌ ${error.message || 'Échec de Giphy'}` }, message ? { quoted: message } : undefined);
  }
}

module.exports = gifCommand;
