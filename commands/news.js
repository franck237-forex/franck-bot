'use strict';

const axios = require('axios');

module.exports = async function newsCommand(sock, chatId, message) {
  const apiKey = process.env.NEWS_API_KEY;
  if (!apiKey) {
    await sock.sendMessage(chatId, {
      text: '🔑 La commande .news nécessite NEWS_API_KEY dans .env.\n\nSans clé, utilise .technews ou .space.'
    }, message ? { quoted: message } : undefined);
    return;
  }

  try {
    const response = await axios.get('https://newsapi.org/v2/top-headlines', {
      params: { language: 'fr', pageSize: 5, apiKey },
      timeout: 15000,
    });
    const articles = response.data.articles || [];
    if (!articles.length) throw new Error('Aucun article disponible');
    const text = articles.slice(0, 5).map((article, index) =>
      `${index + 1}. *${article.title}*\n${article.description || ''}\n${article.url || ''}`
    ).join('\n\n');
    await sock.sendMessage(chatId, { text: `📰 *Actualités*\n\n${text}\n\n_Source : NewsAPI_` }, message ? { quoted: message } : undefined);
  } catch (error) {
    console.error('NewsAPI:', error.response?.data || error.message);
    await sock.sendMessage(chatId, { text: '❌ Impossible de récupérer les actualités NewsAPI.' }, message ? { quoted: message } : undefined);
  }
};
