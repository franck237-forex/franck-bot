'use strict';

const fetch = require('node-fetch');

async function memeCommand(sock, chatId, message) {
  try {
    let data;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await fetch('https://meme-api.com/gimme', { timeout: 15000 });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
      if (data.url && !data.nsfw) break;
      data = null;
    }
    if (!data) throw new Error('Aucun mème sûr disponible');
    await sock.sendMessage(chatId, {
      image: { url: data.url },
      caption: `😂 *${data.title || 'Mème'}*\n👍 ${data.ups || 0}\n_Source : r/${data.subreddit || 'memes'}_`
    }, { quoted: message });
  } catch (error) {
    console.error('Meme API:', error.message);
    await sock.sendMessage(chatId, { text: '❌ Impossible de récupérer un mème.' }, { quoted: message });
  }
}

module.exports = memeCommand;
