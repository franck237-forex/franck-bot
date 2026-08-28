'use strict';

const axios = require('axios');
const { validatePublicUrl } = require('../lib/urlSafety');

async function normalizeUrl(value) {
  if (!String(value || '').trim()) throw new Error('Usage : .ss <URL>');
  return (await validatePublicUrl(value)).toString();
}

async function ssCommand(sock, chatId, url, device = 'desktop', message) {
  try {
    const targetUrl = await normalizeUrl(url);
    const mobile = String(device).toLowerCase() === 'phone' || String(device).toLowerCase() === 'mobile';
    await sock.sendMessage(chatId, { text: '📸 Capture du site…' }, message ? { quoted: message } : undefined);

    const headers = {};
    if (process.env.MICROLINK_API_KEY) headers['x-api-key'] = process.env.MICROLINK_API_KEY;
    const response = await axios.get('https://api.microlink.io', {
      params: {
        url: targetUrl,
        screenshot: true,
        'screenshot.type': 'png',
        'screenshot.fullPage': true,
        'screenshot.viewport.width': mobile ? 390 : 1440,
        'screenshot.viewport.height': mobile ? 844 : 900,
        embed: 'screenshot.url',
      },
      headers,
      responseType: 'arraybuffer',
      timeout: 90000,
      maxContentLength: 15 * 1024 * 1024,
    });

    await sock.sendMessage(chatId, {
      image: Buffer.from(response.data),
      caption: `📸 ${targetUrl}\nMode : ${mobile ? 'téléphone' : 'ordinateur'}\n_Source : Microlink_`
    }, message ? { quoted: message } : undefined);
  } catch (error) {
    console.error('Microlink screenshot:', error.response?.status, error.message);
    await sock.sendMessage(chatId, {
      text: `❌ ${error.message || 'Impossible de capturer ce site.'}`
    }, message ? { quoted: message } : undefined);
  }
}

async function handleSsCommand(sock, chatId, message, args = '') {
  const [url, device = 'desktop'] = String(args).trim().split(/\s+/);
  return ssCommand(sock, chatId, url, device, message);
}

module.exports = { handleSsCommand, ssCommand };
