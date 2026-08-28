'use strict';

const axios = require('axios');

function textOf(value) {
  return value?.simpleText || value?.runs?.map(item => item.text).join('') || '';
}

function extractJsonAfter(source, marker) {
  const startMarker = source.indexOf(marker);
  if (startMarker < 0) return null;
  const start = source.indexOf('{', startMarker + marker.length);
  if (start < 0) return null;
  let depth = 0; let inString = false; let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return JSON.parse(source.slice(start, index + 1));
  }
  return null;
}

function collectRenderers(value, output = []) {
  if (!value || output.length >= 30) return output;
  if (Array.isArray(value)) for (const item of value) collectRenderers(item, output);
  else if (typeof value === 'object') {
    if (value.videoRenderer) output.push(value.videoRenderer);
    else for (const item of Object.values(value)) collectRenderers(item, output);
  }
  return output;
}

function timestampSeconds(timestamp) {
  const parts = String(timestamp || '').split(':').map(Number);
  return parts.reduce((total, value) => total * 60 + value, 0);
}

function mapRenderer(video) {
  const videoId = video.videoId;
  const timestamp = textOf(video.lengthText) || '0:00';
  const thumbnails = video.thumbnail?.thumbnails || [];
  const channelRun = video.ownerText?.runs?.[0] || video.longBylineText?.runs?.[0] || {};
  return {
    type: 'video', videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: textOf(video.title) || 'Sans titre',
    description: textOf(video.detailedMetadataSnippets?.[0]?.snippetText),
    timestamp, seconds: timestampSeconds(timestamp), duration: { timestamp, seconds: timestampSeconds(timestamp) },
    views: Number(String(textOf(video.viewCountText)).replace(/\D/g, '')) || 0,
    thumbnail: thumbnails.at(-1)?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    image: thumbnails.at(-1)?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    author: { name: channelRun.text || 'YouTube', url: channelRun.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl ? `https://www.youtube.com${channelRun.navigationEndpoint.browseEndpoint.canonicalBaseUrl}` : '' },
  };
}

async function officialSearch(query) {
  const response = await axios.get('https://www.googleapis.com/youtube/v3/search', {
    params: { part: 'snippet', type: 'video', maxResults: 20, safeSearch: 'moderate', q: query, key: process.env.YOUTUBE_API_KEY },
    timeout: 20000, maxContentLength: 2 * 1024 * 1024,
  });
  return (response.data.items || []).map(item => ({
    type: 'video', videoId: item.id.videoId, url: `https://www.youtube.com/watch?v=${item.id.videoId}`,
    title: item.snippet.title, description: item.snippet.description || '', timestamp: '0:00', seconds: 0,
    duration: { timestamp: '0:00', seconds: 0 }, views: 0,
    thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
    image: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
    author: { name: item.snippet.channelTitle || 'YouTube', url: `https://www.youtube.com/channel/${item.snippet.channelId}` },
  }));
}

async function publicSearch(query) {
  const response = await axios.get('https://www.youtube.com/results', {
    params: { search_query: query, hl: 'fr' }, timeout: 20000, maxContentLength: 8 * 1024 * 1024,
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36', 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.7' },
  });
  const html = String(response.data);
  const initial = extractJsonAfter(html, 'var ytInitialData =') || extractJsonAfter(html, 'ytInitialData =') || extractJsonAfter(html, 'window["ytInitialData"] =');
  if (!initial) throw new Error('YouTube n’a pas fourni de résultats exploitables');
  return collectRenderers(initial).filter(item => item.videoId).map(mapRenderer);
}

async function youtubeSearch(query) {
  const text = String(query || '').trim();
  if (!text) return { all: [], videos: [], playlists: [], channels: [] };
  let videos;
  try { videos = process.env.YOUTUBE_API_KEY ? await officialSearch(text) : await publicSearch(text); }
  catch (error) {
    if (!process.env.YOUTUBE_API_KEY) throw error;
    console.warn('YouTube Data API indisponible, tentative publique :', error.message);
    videos = await publicSearch(text);
  }
  return { all: videos, videos, playlists: [], channels: [] };
}

module.exports = youtubeSearch;
