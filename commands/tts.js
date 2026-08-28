'use strict';

const axios = require('axios');

function splitText(text, max = 180) {
  const words = String(text).trim().split(/\s+/);
  const chunks = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > max && current) { chunks.push(current); current = word; }
    else current = (current + ' ' + word).trim();
  }
  if (current) chunks.push(current);
  return chunks;
}

async function ttsCommand(sock, chatId, text, message, language = 'fr') {
  let input = String(text || '').trim();
  const languagePrefix = input.match(/^([a-z]{2})\s+(.+)$/i);
  if (languagePrefix) { language = languagePrefix[1].toLowerCase(); input = languagePrefix[2]; }
  if (!input) return sock.sendMessage(chatId, { text: 'Usage : .tts <texte> ou .tts en <texte>' }, { quoted: message });
  if (input.length > 1000) return sock.sendMessage(chatId, { text: '❌ Texte trop long : 1 000 caractères maximum.' }, { quoted: message });
  try {
    const buffers = [];
    for (const chunk of splitText(input)) {
      const response = await axios.get('https://translate.google.com/translate_tts', {
        params: { ie: 'UTF-8', q: chunk, tl: language, client: 'tw-ob' },
        responseType: 'arraybuffer', timeout: 20000, maxContentLength: 2 * 1024 * 1024,
        headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://translate.google.com/' },
      });
      buffers.push(Buffer.from(response.data));
    }
    await sock.sendMessage(chatId, { audio: Buffer.concat(buffers), mimetype: 'audio/mpeg', ptt: false }, { quoted: message });
  } catch (error) {
    console.error('TTS:', error.message);
    await sock.sendMessage(chatId, { text: '❌ Impossible de générer l’audio pour le moment.' }, { quoted: message });
  }
}

module.exports = ttsCommand;
