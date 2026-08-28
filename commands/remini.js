'use strict';

const axios = require('axios');
const FormData = require('form-data');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

async function downloadImage(message) {
  const source = message.message?.imageMessage ||
    message.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
  if (!source) return null;
  const stream = await downloadContentFromMessage(source, 'image');
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function reminiCommand(sock, chatId, message) {
  const apiUrl = process.env.REMINI_API_URL;
  const apiKey = process.env.REMINI_API_KEY;
  if (!apiUrl) {
    await sock.sendMessage(chatId, {
      text: '🔑 Le service d’amélioration doit être configuré dans .env :\nREMINI_API_URL=...\nREMINI_API_KEY=... (si nécessaire)'
    }, { quoted: message });
    return;
  }

  try {
    const image = await downloadImage(message);
    if (!image) {
      await sock.sendMessage(chatId, { text: 'Réponds à une image avec .remini.' }, { quoted: message });
      return;
    }
    await sock.sendMessage(chatId, { text: '🔄 Amélioration de l’image…' }, { quoted: message });

    const form = new FormData();
    form.append('image', image, { filename: 'image.jpg', contentType: 'image/jpeg' });
    const headers = { ...form.getHeaders() };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
      headers['X-Api-Key'] = apiKey;
    }
    const response = await axios.post(apiUrl, form, {
      headers,
      responseType: 'arraybuffer',
      timeout: 120000,
      maxContentLength: 20 * 1024 * 1024,
    });

    const contentType = String(response.headers['content-type'] || '');
    let result = Buffer.from(response.data);
    if (!contentType.startsWith('image/')) {
      const parsed = JSON.parse(result.toString('utf8'));
      const outputUrl = parsed.url || parsed.image || parsed.output || parsed.result?.url;
      if (!outputUrl) throw new Error('Format de réponse du fournisseur non reconnu');
      const imageResponse = await axios.get(outputUrl, { responseType: 'arraybuffer', timeout: 60000 });
      result = Buffer.from(imageResponse.data);
    }

    await sock.sendMessage(chatId, {
      image: result,
      caption: '✨ *Image améliorée par franck-bot*'
    }, { quoted: message });
  } catch (error) {
    console.error('Remini provider:', error.response?.status, error.message);
    await sock.sendMessage(chatId, { text: '❌ Échec du fournisseur Remini. Vérifie REMINI_API_URL, la clé et le format attendu.' }, { quoted: message });
  }
}

module.exports = reminiCommand;
