'use strict';

const axios = require('axios');
const { validatePublicUrl } = require('./urlSafety');

function collectMedia(value, output = [], typeHint = '') {
  if (!value || output.length >= 20) return output;
  if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
    output.push({ url: value, type: typeHint });
  } else if (Array.isArray(value)) {
    for (const item of value) collectMedia(item, output, typeHint);
  } else if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const lower = key.toLowerCase();
      const hint = /audio|music|mp3/.test(lower) ? 'audio' : /image|photo|thumb|cover/.test(lower) ? 'image' : /video|mp4/.test(lower) ? 'video' : typeHint;
      if (/url|download|media|video|image|audio|src|result|data|items|files/i.test(key)) collectMedia(item, output, hint);
    }
  }
  return output;
}

async function resolveMedia(platform, sourceUrl) {
  const source = await validatePublicUrl(sourceUrl);
  const endpoint = process.env.MEDIA_DOWNLOADER_API_URL;
  if (!endpoint) throw new Error('Configure MEDIA_DOWNLOADER_API_URL dans .env pour activer ce téléchargement.');
  await validatePublicUrl(endpoint);
  const headers = { Accept: 'application/json', 'User-Agent': 'franck-bot/3.1' };
  const key = process.env.MEDIA_DOWNLOADER_API_KEY;
  if (key) { headers.Authorization = `Bearer ${key}`; headers['X-Api-Key'] = key; }
  const method = String(process.env.MEDIA_DOWNLOADER_METHOD || 'POST').toUpperCase();
  const options = { headers, timeout: 45000, maxContentLength: 2 * 1024 * 1024, maxBodyLength: 2 * 1024 * 1024 };
  const response = method === 'GET'
    ? await axios.get(endpoint, { ...options, params: { url: source.href, platform } })
    : await axios.post(endpoint, { url: source.href, platform }, options);
  const seen = new Set();
  const media = collectMedia(response.data).filter(item => {
    if (item.url === source.href || seen.has(item.url)) return false;
    seen.add(item.url); return true;
  });
  if (!media.length) throw new Error('Le fournisseur n’a retourné aucun média exploitable.');
  return media;
}

module.exports = { resolveMedia, collectMedia };
