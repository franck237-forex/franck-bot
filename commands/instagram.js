'use strict';

const { resolveMedia } = require('../lib/mediaProvider');

async function instagramCommand(sock, chatId, message) {
  const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
  const source = text.match(/https?:\/\/\S+/)?.[0];
  if (!source || !/^https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\//i.test(source)) {
    await sock.sendMessage(chatId, { text: 'Usage : .instagram <lien de publication ou reel Instagram>' }, { quoted: message });
    return;
  }
  try {
    await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } });
    const media = (await resolveMedia('instagram', source)).slice(0, 10);
    for (const [index, item] of media.entries()) {
      const video = item.type === 'video' || /\.(mp4|webm)(?:\?|$)/i.test(item.url) || /reel|video/i.test(item.url);
      await sock.sendMessage(chatId, video
        ? { video: { url: item.url }, mimetype: 'video/mp4', caption: '📥 Téléchargé par franck-bot' }
        : { image: { url: item.url }, caption: '📥 Téléchargé par franck-bot' }, { quoted: message });
      if (index < media.length - 1) await new Promise(resolve => setTimeout(resolve, 700));
    }
  } catch (error) {
    console.error('Instagram provider:', error.message);
    await sock.sendMessage(chatId, { text: `❌ ${String(error.message).slice(0, 500)}` }, { quoted: message });
  }
}

module.exports = instagramCommand;
