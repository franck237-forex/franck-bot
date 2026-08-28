'use strict';

const axios = require('axios');

async function imagineCommand(sock, chatId, message) {
  const text = message.message?.conversation?.trim() ||
    message.message?.extendedTextMessage?.text?.trim() ||
    message.message?.imageMessage?.caption?.trim() || '';
  const prompt = text.replace(/^\.(imagine|flux|dalle)\s*/i, '').trim();
  if (!prompt) {
    await sock.sendMessage(chatId, { text: 'Usage : .imagine <description de l’image>' }, { quoted: message });
    return;
  }

  const key = process.env.POLLINATIONS_API_KEY;
  if (!key) {
    await sock.sendMessage(chatId, {
      text: '🔑 La génération d’image nécessite POLLINATIONS_API_KEY dans .env. Une clé gratuite peut être créée sur enter.pollinations.ai.'
    }, { quoted: message });
    return;
  }

  try {
    await sock.sendMessage(chatId, { text: '🎨 Génération de l’image…' }, { quoted: message });
    const model = process.env.POLLINATIONS_IMAGE_MODEL || 'flux';
    const response = await axios.get(`https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}`, {
      params: { model, key, width: 1024, height: 1024, safe: true },
      responseType: 'arraybuffer',
      timeout: 120000,
    });
    await sock.sendMessage(chatId, {
      image: Buffer.from(response.data),
      caption: `🎨 *franck-bot*\nPrompt : ${prompt}\nModèle : ${model}`
    }, { quoted: message });
  } catch (error) {
    console.error('Pollinations image:', error.response?.status, error.message);
    await sock.sendMessage(chatId, { text: '❌ Échec de Pollinations. Vérifie la clé, le modèle et le quota.' }, { quoted: message });
  }
}

module.exports = imagineCommand;
