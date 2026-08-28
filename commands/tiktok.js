'use strict';

const axios = require('axios');
const { resolveMedia, collectMedia } = require('../lib/mediaProvider');
const { validatePublicUrl } = require('../lib/urlSafety');

async function siputzxFallback(url) {
  const response = await axios.get('https://api.siputzx.my.id/api/d/tiktok', {
    params: { url }, timeout: 20000, maxContentLength: 2 * 1024 * 1024,
    headers: { Accept: 'application/json', 'User-Agent': 'franck-bot/3.1' },
  });
  return collectMedia(response.data).filter(item => item.url !== url);
}

async function tiktokCommand(sock, chatId, message) {
  const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
  const source = text.match(/https?:\/\/\S+/)?.[0];
  if (!source) return sock.sendMessage(chatId, { text: 'Usage : .tiktok <lien TikTok>' }, { quoted: message });
  try {
    const parsed = await validatePublicUrl(source);
    if (!/(^|\.)tiktok\.com$/i.test(parsed.hostname)) throw new Error('Lien TikTok invalide');
    await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } });
    let media = [];
    if (process.env.MEDIA_DOWNLOADER_API_URL) {
      try { media = await resolveMedia('tiktok', parsed.href); }
      catch (error) { console.warn('Fournisseur média TikTok indisponible, repli public :', error.message); }
    }
    if (!media.length) media = await siputzxFallback(parsed.href);
    const video = media.find(item => item.type === 'video' || /\.mp4(?:\?|$)/i.test(item.url)) || media[0];
    if (!video?.url) throw new Error('Aucune vidéo trouvée');
    await sock.sendMessage(chatId, {
      video: { url: video.url }, mimetype: 'video/mp4', caption: '🎬 TikTok téléchargé par franck-bot'
    }, { quoted: message });
  } catch (error) {
    console.error('TikTok:', error.message);
    await sock.sendMessage(chatId, { text: '❌ Téléchargement TikTok impossible. Configure MEDIA_DOWNLOADER_API_URL pour un fournisseur privé plus fiable.' }, { quoted: message });
  }
}

module.exports = tiktokCommand;
