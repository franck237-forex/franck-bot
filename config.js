'use strict';

require('dotenv').config();

// Central API configuration. Secrets come only from .env.
global.APIs = {
  openMeteo: 'https://api.open-meteo.com/v1',
  openMeteoGeocoding: 'https://geocoding-api.open-meteo.com/v1',
  exchangeRates: 'https://open.er-api.com/v6',
  jikan: 'https://api.jikan.moe/v4',
  pokeapi: 'https://pokeapi.co/api/v2',
  wikipedia: 'https://fr.wikipedia.org',
  openLibrary: 'https://openlibrary.org',
  coinPaprika: 'https://api.coinpaprika.com/v1',
};

global.APIKeys = {
  gemini: process.env.GEMINI_API_KEY || '',
  openRouter: process.env.OPENROUTER_API_KEY || '',
  pollinations: process.env.POLLINATIONS_API_KEY || '',
  removeBg: process.env.REMOVE_BG_API_KEY || '',
  news: process.env.NEWS_API_KEY || '',
  giphy: process.env.GIPHY_API_KEY || '',
  tenor: process.env.TENOR_API_KEY || '',
  telegram: process.env.TELEGRAM_BOT_TOKEN || '',
  nasa: process.env.NASA_API_KEY || 'DEMO_KEY',
};

module.exports = {
  WARN_COUNT: 3,
  APIs: global.APIs,
  APIKeys: global.APIKeys,
};
