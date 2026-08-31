'use strict';

const fetch = require('node-fetch');
const nodeCrypto = require('crypto');
const database = require('../lib/database');
const { validatePublicUrl } = require('../lib/urlSafety');
const apiHealth = require('../lib/apiHealth');

const USER_AGENT = 'franck-bot/3.1 (WhatsApp bot; owner: Franck)';
const cache = new Map();
const circuitBreakers = new Map();

function circuitFailure(host) {
  const current = circuitBreakers.get(host) || { failures: 0, openUntil: 0 };
  current.failures += 1;
  if (current.failures >= 3) current.openUntil = Date.now() + 60_000;
  circuitBreakers.set(host, current);
}
function circuitSuccess(host) { circuitBreakers.delete(host); }

const COMMANDS = new Set([
  'apihelp', 'apis', 'apistatus',
  'weather', 'meteo', 'météo', 'air', 'airquality',
  'convert', 'currency', 'devise', 'country', 'pays',
  'wiki', 'wikipedia', 'define', 'definition', 'dico',
  'animeinfo', 'manga', 'pokemon', 'book', 'livre',
  'advice', 'conseil', 'catfact', 'dog', 'chien',
  'ip', 'ipinfo', 'crypto', 'prayer', 'priere', 'prière',
  'quran', 'coran', 'space', 'spacenews', 'apod',
  'shorturl', 'short', 'qr', 'githubuser', 'ghuser',
  'technews', 'hn', 'randomuser', 'time', 'heure',
  'holidays', 'feries', 'fériés', 'earthquake', 'seisme', 'séisme',
  'issnow', 'issposition', 'sun', 'soleil',
  'chuck', 'chucknorris', 'dadjoke', 'blague', 'zipcode', 'codepostal',
  'uni', 'universite', 'fox', 'renard', 'cat', 'chat', 'age', 'gender', 'genre',
  'nation', 'nationality', 'urban', 'funfact', 'fait'
]);

const WEATHER_CODES = {
  0: 'ciel dégagé', 1: 'plutôt dégagé', 2: 'partiellement nuageux', 3: 'couvert',
  45: 'brouillard', 48: 'brouillard givrant', 51: 'bruine faible', 53: 'bruine',
  55: 'bruine forte', 56: 'bruine verglaçante faible', 57: 'bruine verglaçante forte',
  61: 'pluie faible', 63: 'pluie', 65: 'forte pluie', 66: 'pluie verglaçante faible',
  67: 'forte pluie verglaçante', 71: 'neige faible', 73: 'neige', 75: 'forte neige',
  77: 'grains de neige', 80: 'averses faibles', 81: 'averses', 82: 'fortes averses',
  85: 'averses de neige faibles', 86: 'fortes averses de neige',
  95: 'orage', 96: 'orage avec grêle', 99: 'fort orage avec grêle'
};

function firstCommand(text = '') {
  return text.trim().split(/\s+/)[0].replace(/^\./, '').toLowerCase();
}

function isFreeApiCommand(text = '') {
  return COMMANDS.has(firstCommand(text));
}

function parseInput(rawText = '') {
  const trimmed = rawText.trim();
  const firstSpace = trimmed.search(/\s/);
  const head = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
  return {
    command: head.replace(/^\./, '').toLowerCase(),
    query: firstSpace === -1 ? '' : trimmed.slice(firstSpace).trim()
  };
}

function decodeHtml(value = '') {
  return String(value)
    .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function stripHtml(value = '') {
  return decodeHtml(String(value).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

function truncate(value, max = 1000) {
  const text = String(value || '').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function maskSecrets(value) {
  let text = String(value || '');
  const names = ['NASA_API_KEY', 'GITHUB_TOKEN', 'MICROLINK_API_KEY'];
  for (const name of names) {
    const secret = process.env[name];
    if (secret && secret.length >= 4) text = text.split(secret).join('[CLÉ MASQUÉE]');
  }
  return text;
}

function number(value) {
  return Number(value || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
}

async function requestJson(url, { ttl = 300_000, timeout = 18_000, headers = {}, retries = 2 } = {}) {
  const now = Date.now();
  const host = new URL(url).host;
  const circuit = circuitBreakers.get(host);
  if (circuit?.openUntil > now) throw new Error(`API ${host} temporairement suspendue après plusieurs échecs.`);
  const cacheKey = nodeCrypto.createHash('sha256').update(url).digest('hex');
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > now) return hit.data;
  if (ttl >= 60_000) {
    const persisted = database.getApiCache(cacheKey);
    if (persisted != null) {
      cache.set(cacheKey, { data: persisted, expires: now + Math.min(ttl, 300_000) });
      return persisted;
    }
  }

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...headers },
        signal: controller.signal
      });
      const body = await response.text();
      if (!response.ok) {
        const error = new Error(`API HTTP ${response.status}: ${truncate(body, 160)}`);
        if (![429, 500, 502, 503, 504].includes(response.status) || attempt === retries) throw error;
        lastError = error;
      } else {
        let data;
        try { data = JSON.parse(body); }
        catch { throw new Error('Réponse API non JSON'); }
        if (ttl > 0) cache.set(cacheKey, { data, expires: now + ttl });
        if (ttl >= 60_000) database.setApiCache(cacheKey, data, ttl);
        circuitSuccess(host);
        return data;
      }
    } catch (error) {
      lastError = error;
      const retryable = error.name === 'AbortError' || /API HTTP (429|500|502|503|504)/.test(error.message);
      if (!retryable || attempt === retries) {
        circuitFailure(host);
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
  }
  throw lastError || new Error('API indisponible');
}

async function reply(sock, chatId, message, text) {
  return sock.sendMessage(chatId, { text: truncate(text, 3900) }, { quoted: message });
}

async function sendImage(sock, chatId, message, imageUrl, caption) {
  if (!imageUrl) return reply(sock, chatId, message, caption);
  return sock.sendMessage(chatId, {
    image: { url: imageUrl },
    caption: truncate(caption, 3000)
  }, { quoted: message });
}

function requireQuery(query, example) {
  if (!query) throw new Error(`Paramètre manquant. Exemple : ${example}`);
}

async function geocodeCity(city) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr&format=json`;
  const data = await requestJson(url, { ttl: 86_400_000 });
  const place = data.results?.[0];
  if (!place) throw new Error(`Ville introuvable : ${city}`);
  return place;
}

async function weather(sock, chatId, message, query) {
  requireQuery(query, '.meteo Yaoundé');
  const place = await geocodeCity(query);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto`;
  const data = await requestJson(url, { ttl: 600_000 });
  const c = data.current || {};
  const d = data.daily || {};
  const label = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
  return reply(sock, chatId, message,
    `🌤️ *Météo — ${label}*\n` +
    `État : ${WEATHER_CODES[c.weather_code] || `code ${c.weather_code}`}\n` +
    `Température : ${c.temperature_2m} °C (ressenti ${c.apparent_temperature} °C)\n` +
    `Min / Max : ${d.temperature_2m_min?.[0]} / ${d.temperature_2m_max?.[0]} °C\n` +
    `Humidité : ${c.relative_humidity_2m} %\nVent : ${c.wind_speed_10m} km/h\n` +
    `Précipitations : ${c.precipitation} mm — risque max ${d.precipitation_probability_max?.[0]} %\n\n_Source : Open-Meteo_`);
}

async function airQuality(sock, chatId, message, query) {
  requireQuery(query, '.air Yaoundé');
  const place = await geocodeCity(query);
  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${place.latitude}&longitude=${place.longitude}&current=european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone&timezone=auto`;
  const data = await requestJson(url, { ttl: 900_000 });
  const c = data.current || {};
  const aqi = Number(c.european_aqi);
  const level = aqi <= 20 ? 'bonne' : aqi <= 40 ? 'acceptable' : aqi <= 60 ? 'moyenne' : aqi <= 80 ? 'mauvaise' : aqi <= 100 ? 'très mauvaise' : 'extrêmement mauvaise';
  return reply(sock, chatId, message,
    `🌬️ *Qualité de l’air — ${place.name}, ${place.country}*\n` +
    `Indice européen : ${c.european_aqi} (${level})\nPM2.5 : ${c.pm2_5} µg/m³\n` +
    `PM10 : ${c.pm10} µg/m³\nNO₂ : ${c.nitrogen_dioxide} µg/m³\n` +
    `Ozone : ${c.ozone} µg/m³\nCO : ${c.carbon_monoxide} µg/m³\n\n_Source : Open-Meteo Air Quality_`);
}

async function currency(sock, chatId, message, query) {
  requireQuery(query, '.convert 100 EUR XAF');
  const parts = query.replace(/,/g, '.').trim().split(/\s+/);
  if (parts.length < 3) throw new Error('Format : .convert <montant> <devise départ> <devise arrivée>');
  const amount = Number(parts[0]);
  const from = parts[1].toUpperCase();
  const to = parts[2].toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new Error('Montant ou codes de devises invalides. Exemple : .convert 100 EUR XAF');
  }
  if (from === to) return reply(sock, chatId, message, `💱 ${number(amount)} ${from} = ${number(amount)} ${to}`);
  const data = await requestJson(`https://open.er-api.com/v6/latest/${from}`, { ttl: 3_600_000 });
  const rate = data.rates?.[to];
  if (data.result !== 'success' || !rate) throw new Error(`Conversion indisponible pour ${from}/${to}`);
  const updated = data.time_last_update_utc ? new Date(data.time_last_update_utc).toLocaleString('fr-FR', { timeZone: 'UTC' }) : 'N/D';
  return reply(sock, chatId, message,
    `💱 *Conversion*\n${number(amount)} ${from} = *${number(amount * rate)} ${to}*\n` +
    `Taux : 1 ${from} = ${number(rate)} ${to}\nMise à jour UTC : ${updated}\n\n_Source : ExchangeRate-API (données ouvertes)_`);
}

function normalize(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function country(sock, chatId, message, query) {
  requireQuery(query, '.pays Cameroun');
  const all = await requestJson('https://api.worldbank.org/v2/country?format=json&per_page=400', { ttl: 86_400_000 });
  const countries = all?.[1] || [];
  const needle = normalize(query);
  const frenchNames = new Intl.DisplayNames(['fr'], { type: 'region' });
  const searchableName = c => {
    let french = '';
    try { french = frenchNames.of(c.iso2Code) || ''; } catch {}
    return `${normalize(c.name)} ${normalize(french)}`;
  };
  const item = countries.find(c => normalize(c.iso2Code) === needle || normalize(c.id) === needle || searchableName(c).split(' ').includes(needle))
    || countries.find(c => searchableName(c).includes(needle));
  if (!item || item.region?.id === 'NA') throw new Error(`Pays introuvable : ${query}`);
  let population = null;
  try {
    const pop = await requestJson(`https://api.worldbank.org/v2/country/${item.id}/indicator/SP.POP.TOTL?format=json&per_page=1&mrnev=1`, { ttl: 86_400_000 });
    population = pop?.[1]?.[0];
  } catch {}
  return reply(sock, chatId, message,
    `🌍 *${item.name} (${item.iso2Code}/${item.id})*\n` +
    `Capitale : ${item.capitalCity || 'N/D'}\nRégion : ${item.region?.value || 'N/D'}\n` +
    `Niveau de revenu : ${item.incomeLevel?.value || 'N/D'}\n` +
    `Population : ${population?.value ? `${number(population.value)} (${population.date})` : 'N/D'}\n` +
    `Coordonnées : ${item.latitude || '?'}, ${item.longitude || '?'}\n\n_Source : Banque mondiale_`);
}

async function wikipedia(sock, chatId, message, query) {
  requireQuery(query, '.wiki Cameroun');
  const searchUrl = `https://fr.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&utf8=1&origin=*&srsearch=${encodeURIComponent(query)}`;
  const found = await requestJson(searchUrl, { ttl: 86_400_000 });
  const title = found.query?.search?.[0]?.title;
  if (!title) throw new Error(`Aucun article Wikipédia pour : ${query}`);
  const summary = await requestJson(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { ttl: 86_400_000 });
  const text = `📚 *${stripHtml(summary.displaytitle || summary.title)}*\n${truncate(summary.extract, 2400)}\n\n${summary.content_urls?.desktop?.page || ''}\n_Source : Wikipédia_`;
  return summary.thumbnail?.source
    ? sendImage(sock, chatId, message, summary.thumbnail.source, text)
    : reply(sock, chatId, message, text);
}

async function dictionary(sock, chatId, message, query) {
  requireQuery(query, '.define hello');
  const pieces = query.split(/\s+/);
  const lang = pieces[0]?.length === 2 && pieces.length > 1 ? pieces.shift().toLowerCase() : 'en';
  const word = pieces.join(' ');
  const data = await requestJson(`https://api.dictionaryapi.dev/api/v2/entries/${encodeURIComponent(lang)}/${encodeURIComponent(word)}`, { ttl: 86_400_000 });
  const entry = data?.[0];
  if (!entry) throw new Error(`Définition introuvable : ${word}`);
  const definitions = (entry.meanings || []).slice(0, 3).map(m => {
    const d = m.definitions?.[0];
    return `• *${m.partOfSpeech || 'définition'}* : ${d?.definition || 'N/D'}${d?.example ? `\n  Exemple : ${d.example}` : ''}`;
  }).join('\n');
  return reply(sock, chatId, message,
    `📖 *${entry.word}* ${entry.phonetic || ''}\n${definitions}\n\n_Source : Free Dictionary API_`);
}

async function anilistMedia(search, type) {
  const cacheKey = `anilist:${type}:${normalize(search)}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) return hit.data;
  const graph = `query($search:String,$type:MediaType){Media(search:$search,type:$type){title{romaji english native}type status averageScore episodes chapters genres description(asHtml:false)siteUrl coverImage{large}}}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);
  try {
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify({ query: graph, variables: { search, type: type.toUpperCase() } }),
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok || data.errors) throw new Error(data.errors?.[0]?.message || `AniList HTTP ${response.status}`);
    const item = data.data?.Media;
    if (item) cache.set(cacheKey, { data: item, expires: Date.now() + 3_600_000 });
    return item;
  } finally {
    clearTimeout(timer);
  }
}

async function jikan(sock, chatId, message, query, type) {
  requireQuery(query, `.${type === 'anime' ? 'animeinfo' : 'manga'} Naruto`);
  let item;
  try {
    const data = await requestJson(`https://api.jikan.moe/v4/${type}?q=${encodeURIComponent(query)}&limit=1`, { ttl: 3_600_000, retries: 0 });
    const result = data.data?.[0];
    if (result) item = {
      title: result.title,
      english: result.title_english,
      type: result.type,
      status: result.status,
      score: result.score,
      count: result.episodes || result.chapters,
      genres: (result.genres || []).map(g => g.name),
      description: result.synopsis,
      url: result.url,
      image: result.images?.jpg?.large_image_url || result.images?.jpg?.image_url,
      source: 'Jikan / MyAnimeList',
    };
  } catch (error) {
    console.warn(`Jikan indisponible, repli AniList : ${error.message}`);
  }
  if (!item) {
    const result = await anilistMedia(query, type);
    if (result) item = {
      title: result.title?.romaji || result.title?.native,
      english: result.title?.english,
      type: result.type,
      status: result.status,
      score: result.averageScore,
      count: result.episodes || result.chapters,
      genres: result.genres || [],
      description: stripHtml(result.description),
      url: result.siteUrl,
      image: result.coverImage?.large,
      source: 'AniList',
    };
  }
  if (!item) throw new Error(`Aucun ${type} trouvé : ${query}`);
  const caption =
    `🎌 *${item.title}*${item.english && item.english !== item.title ? ` / ${item.english}` : ''}\n` +
    `Type : ${item.type || 'N/D'} — Statut : ${item.status || 'N/D'}\n` +
    `Score : ${item.score || 'N/D'} — Épisodes/chapitres : ${item.count || 'N/D'}\n` +
    `Genres : ${(item.genres || []).join(', ') || 'N/D'}\n\n` +
    `${truncate(item.description, 1500)}\n\n${item.url || ''}\n_Source : ${item.source}_`;
  return sendImage(sock, chatId, message, item.image, caption);
}

async function pokemon(sock, chatId, message, query) {
  requireQuery(query, '.pokemon pikachu');
  const data = await requestJson(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(query.toLowerCase())}`, { ttl: 86_400_000 });
  const stats = Object.fromEntries((data.stats || []).map(s => [s.stat.name, s.base_stat]));
  const caption =
    `⚡ *${data.name.toUpperCase()} — #${data.id}*\n` +
    `Types : ${(data.types || []).map(t => t.type.name).join(', ')}\n` +
    `Taille : ${number(data.height / 10)} m — Poids : ${number(data.weight / 10)} kg\n` +
    `Capacités : ${(data.abilities || []).map(a => a.ability.name).join(', ')}\n` +
    `PV ${stats.hp || '?'} | Attaque ${stats.attack || '?'} | Défense ${stats.defense || '?'} | Vitesse ${stats.speed || '?'}\n\n_Source : PokéAPI_`;
  return sendImage(sock, chatId, message, data.sprites?.other?.['official-artwork']?.front_default || data.sprites?.front_default, caption);
}

async function book(sock, chatId, message, query) {
  requireQuery(query, '.livre Le Petit Prince');
  const data = await requestJson(`https://openlibrary.org/search.json?title=${encodeURIComponent(query)}&limit=1`, { ttl: 86_400_000 });
  const item = data.docs?.[0];
  if (!item) throw new Error(`Livre introuvable : ${query}`);
  const caption =
    `📕 *${item.title}*\nAuteur(s) : ${(item.author_name || []).join(', ') || 'N/D'}\n` +
    `Première publication : ${item.first_publish_year || 'N/D'}\n` +
    `Éditions : ${item.edition_count || 'N/D'}\nLangues : ${(item.language || []).slice(0, 8).join(', ') || 'N/D'}\n` +
    `Lien : https://openlibrary.org${item.key || ''}\n\n_Source : Open Library_`;
  const cover = item.cover_i ? `https://covers.openlibrary.org/b/id/${item.cover_i}-L.jpg` : null;
  return sendImage(sock, chatId, message, cover, caption);
}

async function advice(sock, chatId, message) {
  const data = await requestJson(`https://api.adviceslip.com/advice?ts=${Date.now()}`, { ttl: 0 });
  return reply(sock, chatId, message, `💡 *Conseil*\n${data.slip?.advice || 'Aucun conseil disponible.'}\n\n_Source : Advice Slip_`);
}

async function catFact(sock, chatId, message) {
  const data = await requestJson(`https://catfact.ninja/fact?ts=${Date.now()}`, { ttl: 0 });
  return reply(sock, chatId, message, `🐈 *Fait sur les chats*\n${data.fact}\n\n_Source : Cat Facts_`);
}

async function dog(sock, chatId, message) {
  const data = await requestJson(`https://dog.ceo/api/breeds/image/random?ts=${Date.now()}`, { ttl: 0 });
  return sendImage(sock, chatId, message, data.message, '🐕 Chien aléatoire\n\n_Source : Dog CEO API_');
}

async function ipInfo(sock, chatId, message, query) {
  requireQuery(query, '.ip 8.8.8.8');
  if (!/^[0-9a-f:.]{3,45}$/i.test(query)) throw new Error('Adresse IP invalide. Les noms de domaine ne sont pas acceptés.');
  const data = await requestJson(`https://ipwho.is/${encodeURIComponent(query)}`, { ttl: 3_600_000 });
  if (!data.success) throw new Error(data.message || 'IP introuvable');
  return reply(sock, chatId, message,
    `🌐 *Informations IP*\nIP : ${data.ip}\nPays : ${data.country} (${data.country_code})\n` +
    `Région : ${data.region}\nVille : ${data.city}\nFAI : ${data.connection?.isp || 'N/D'}\n` +
    `ASN : ${data.connection?.asn || 'N/D'}\nFuseau : ${data.timezone?.id || 'N/D'}\n` +
    `Coordonnées : ${data.latitude}, ${data.longitude}\n\n_Source : ipwho.is_`);
}

async function crypto(sock, chatId, message, query) {
  requireQuery(query, '.crypto BTC');
  const search = await requestJson(`https://api.coinpaprika.com/v1/search?q=${encodeURIComponent(query)}&c=currencies&limit=1`, { ttl: 3_600_000 });
  const coin = search.currencies?.[0];
  if (!coin) throw new Error(`Cryptomonnaie introuvable : ${query}`);
  const data = await requestJson(`https://api.coinpaprika.com/v1/tickers/${coin.id}`, { ttl: 120_000 });
  const usd = data.quotes?.USD || {};
  return reply(sock, chatId, message,
    `🪙 *${data.name} (${data.symbol})*\nRang : #${data.rank}\nPrix : $${number(usd.price)}\n` +
    `24 h : ${number(usd.percent_change_24h)} %\n7 j : ${number(usd.percent_change_7d)} %\n` +
    `Capitalisation : $${number(usd.market_cap)}\nVolume 24 h : $${number(usd.volume_24h)}\n\n_Source : CoinPaprika_`);
}

async function prayer(sock, chatId, message, query) {
  requireQuery(query, '.priere Yaoundé, Cameroun');
  const [cityPart, countryPart] = query.split(',').map(s => s.trim());
  const city = cityPart;
  const country = countryPart || 'Cameroon';
  const data = await requestJson(`https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=3`, { ttl: 3_600_000 });
  if (data.code !== 200) throw new Error(data.status || 'Horaires indisponibles');
  const t = data.data.timings;
  const date = data.data.date;
  return reply(sock, chatId, message,
    `🕌 *Prières — ${city}, ${country}*\nFajr : ${t.Fajr}\nLever : ${t.Sunrise}\n` +
    `Dhuhr : ${t.Dhuhr}\nAsr : ${t.Asr}\nMaghrib : ${t.Maghrib}\nIsha : ${t.Isha}\n` +
    `Date : ${date.readable} / ${date.hijri?.date}\n\n_Source : AlAdhan_`);
}

async function quran(sock, chatId, message, query) {
  requireQuery(query, '.coran 2:255');
  if (!/^\d{1,3}:\d{1,3}$/.test(query)) throw new Error('Format attendu : sourate:verset, par exemple .coran 2:255');
  const data = await requestJson(`https://api.alquran.cloud/v1/ayah/${query}/fr.hamidullah`, { ttl: 86_400_000 });
  if (data.code !== 200) throw new Error(data.status || 'Verset introuvable');
  const a = data.data;
  return reply(sock, chatId, message,
    `📖 *${a.surah?.englishName} — ${a.surah?.name} (${a.surah?.number}:${a.numberInSurah})*\n` +
    `${a.text}\n\nPage ${a.page} — Juz ${a.juz}\n_Source : Al Quran Cloud / traduction Hamidullah_`);
}

async function space(sock, chatId, message) {
  const data = await requestJson('https://api.spaceflightnewsapi.net/v4/articles/?limit=3', { ttl: 900_000 });
  const items = data.results || [];
  if (!items.length) throw new Error('Aucune actualité spatiale disponible');
  const text = items.map((a, i) => `${i + 1}. *${a.title}*\n${truncate(a.summary, 280)}\n${a.url}`).join('\n\n');
  return reply(sock, chatId, message, `🚀 *Actualités spatiales*\n\n${text}\n\n_Source : Spaceflight News API_`);
}

async function apod(sock, chatId, message) {
  const key = process.env.NASA_API_KEY || 'DEMO_KEY';
  const data = await requestJson(`https://api.nasa.gov/planetary/apod?api_key=${encodeURIComponent(key)}`, { ttl: 21_600_000 });
  const caption = `🌌 *NASA — ${data.title}*\nDate : ${data.date}\n\n${truncate(data.explanation, 1800)}\n\n${data.hdurl || data.url || ''}`;
  if (data.media_type === 'image') return sendImage(sock, chatId, message, data.url, caption);
  return reply(sock, chatId, message, caption);
}

async function shortUrl(sock, chatId, message, query) {
  requireQuery(query, '.shorturl https://example.com');
  const parsed = await validatePublicUrl(query);
  const data = await requestJson(`https://is.gd/create.php?format=json&url=${encodeURIComponent(parsed.href)}`, { ttl: 0 });
  if (!data.shorturl) throw new Error(data.errormessage || 'Raccourcissement impossible');
  return reply(sock, chatId, message, `🔗 *URL raccourcie*\n${data.shorturl}\n\n_Source : is.gd_`);
}

async function qr(sock, chatId, message, query) {
  requireQuery(query, '.qr texte ou URL');
  if (query.length > 1000) throw new Error('Texte trop long (maximum 1000 caractères)');
  const url = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(query)}`;
  return sendImage(sock, chatId, message, url, `▦ QR code pour : ${truncate(query, 300)}\n\n_Source : goQR_`);
}

async function githubUser(sock, chatId, message, query) {
  requireQuery(query, '.githubuser torvalds');
  if (!/^[a-z0-9-]{1,39}$/i.test(query)) throw new Error('Nom GitHub invalide');
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const data = await requestJson(`https://api.github.com/users/${encodeURIComponent(query)}`, { ttl: 900_000, headers });
  const caption =
    `🐙 *${data.name || data.login} (@${data.login})*\n${data.bio || ''}\n` +
    `Dépôts : ${data.public_repos} — Abonnés : ${data.followers} — Abonnements : ${data.following}\n` +
    `Localisation : ${data.location || 'N/D'}\nCompte créé : ${String(data.created_at).slice(0, 10)}\n${data.html_url}`;
  return sendImage(sock, chatId, message, data.avatar_url, caption);
}

async function techNews(sock, chatId, message) {
  const data = await requestJson('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=5', { ttl: 600_000 });
  const items = data.hits || [];
  const text = items.map((a, i) => `${i + 1}. *${decodeHtml(a.title || a.story_title)}*\n${a.url || `https://news.ycombinator.com/item?id=${a.objectID}`}`).join('\n\n');
  return reply(sock, chatId, message, `💻 *Actualités tech*\n\n${text}\n\n_Source : Hacker News / Algolia_`);
}

async function randomUser(sock, chatId, message) {
  const data = await requestJson(`https://randomuser.me/api/?noinfo&ts=${Date.now()}`, { ttl: 0 });
  const u = data.results?.[0];
  if (!u) throw new Error('Profil indisponible');
  const caption =
    `👤 *Profil aléatoire fictif*\n${u.name?.first} ${u.name?.last}\n` +
    `Pays : ${u.location?.country}\nVille : ${u.location?.city}\nÂge : ${u.dob?.age}\n` +
    `Email : ${u.email}\nTéléphone : ${u.phone}\n\n_Source : RandomUser_`;
  return sendImage(sock, chatId, message, u.picture?.large, caption);
}

async function currentTime(sock, chatId, message, query) {
  const zone = query || 'Africa/Douala';
  if (!/^[A-Za-z_+-]+\/[A-Za-z0-9_+\-/]+$/.test(zone)) throw new Error('Fuseau invalide. Exemple : .heure Africa/Douala');
  const data = await requestJson(`https://timeapi.io/api/time/current/zone?timeZone=${encodeURIComponent(zone)}`, { ttl: 30_000 });
  return reply(sock, chatId, message,
    `🕒 *Heure — ${data.timeZone || zone}*\n${String(data.day).padStart(2, '0')}/${String(data.month).padStart(2, '0')}/${data.year} à ${String(data.hour).padStart(2, '0')}:${String(data.minute).padStart(2, '0')}:${String(data.seconds).padStart(2, '0')}\nJour : ${data.dayOfWeek || 'N/D'}\nDST : ${data.dstActive ? 'oui' : 'non'}\n\n_Source : TimeAPI.io_`);
}

async function holidays(sock, chatId, message, query) {
  requireQuery(query, '.feries CM 2026');
  const [codeRaw, yearRaw] = query.split(/\s+/);
  const code = String(codeRaw).toUpperCase();
  const year = Number(yearRaw || new Date().getUTCFullYear());
  if (!/^[A-Z]{2}$/.test(code) || year < 2000 || year > 2100) throw new Error('Format : .feries <code pays ISO2> [année], exemple .feries CM 2026');
  const data = await requestJson(`https://date.nager.at/api/v3/PublicHolidays/${year}/${code}`, { ttl: 86_400_000 });
  const upcoming = data.filter(h => new Date(`${h.date}T23:59:59Z`) >= new Date()).slice(0, 10);
  const chosen = upcoming.length ? upcoming : data.slice(0, 10);
  if (!chosen.length) throw new Error(`Aucun jour férié trouvé pour ${code} en ${year}`);
  return reply(sock, chatId, message,
    `📅 *Jours fériés ${code} — ${year}*\n` + chosen.map(h => `• ${h.date} — ${h.localName || h.name}`).join('\n') + `\n\n_Source : Nager.Date_`);
}

async function earthquake(sock, chatId, message) {
  const data = await requestJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson', { ttl: 120_000 });
  const items = (data.features || []).slice(0, 5);
  if (!items.length) return reply(sock, chatId, message, '🌍 Aucun séisme de magnitude 4,5+ enregistré durant les dernières 24 heures.');
  const text = items.map((f, i) => {
    const [lon, lat, depth] = f.geometry?.coordinates || [];
    return `${i + 1}. *M${f.properties?.mag} — ${f.properties?.place}*\n${new Date(f.properties?.time).toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC | profondeur ${depth} km\n${f.properties?.url}`;
  }).join('\n\n');
  return reply(sock, chatId, message, `🌍 *Séismes M4,5+ — dernières 24 h*\n\n${text}\n\n_Source : USGS_`);
}

async function iss(sock, chatId, message) {
  const data = await requestJson(`https://api.wheretheiss.at/v1/satellites/25544?ts=${Date.now()}`, { ttl: 0 });
  const map = `https://www.openstreetmap.org/?mlat=${data.latitude}&mlon=${data.longitude}#map=3/${data.latitude}/${data.longitude}`;
  return reply(sock, chatId, message,
    `🛰️ *Position actuelle de l’ISS*\nLatitude : ${number(data.latitude)}\nLongitude : ${number(data.longitude)}\n` +
    `Altitude : ${number(data.altitude)} km\nVitesse : ${number(data.velocity)} km/h\nVisibilité : ${data.visibility}\nCarte : ${map}\n\n_Source : Where the ISS at?_`);
}

async function sun(sock, chatId, message, query) {
  requireQuery(query, '.soleil Yaoundé');
  const place = await geocodeCity(query);
  const data = await requestJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&daily=sunrise,sunset,daylight_duration&forecast_days=1&timezone=auto`, { ttl: 3_600_000 });
  return reply(sock, chatId, message,
    `☀️ *Soleil — ${place.name}, ${place.country}*\nLever : ${data.daily?.sunrise?.[0]?.split('T')[1] || 'N/D'}\n` +
    `Coucher : ${data.daily?.sunset?.[0]?.split('T')[1] || 'N/D'}\nDurée du jour : ${number((data.daily?.daylight_duration?.[0] || 0) / 3600)} h\n\n_Source : Open-Meteo_`);
}

async function chuckNorris(sock, chatId, message) {
  const data = await requestJson('https://api.chucknorris.io/jokes/random', { ttl: 60_000 });
  return reply(sock, chatId, message, `🥋 *Chuck Norris*\n${data.value || 'Aucune blague trouvée.'}`);
}

async function dadJoke(sock, chatId, message) {
  const data = await requestJson('https://icanhazdadjoke.com/', { ttl: 60_000, headers: { Accept: 'application/json' } });
  return reply(sock, chatId, message, `😂 *Dad Joke*\n${data.joke || 'Aucune blague trouvée.'}`);
}

async function zipCode(sock, chatId, message, query) {
  requireQuery(query, '.zipcode 90210');
  const data = await requestJson(`https://api.zippopotam.us/us/${encodeURIComponent(query)}`, { ttl: 86400_000 });
  const place = data.places?.[0];
  if (!place) return reply(sock, chatId, message, `📍 Code postal ${query} introuvable (États-Unis uniquement).`);
  return reply(sock, chatId, message,
    `📍 *Code postal ${data['post code']}* (${data.country})\n` +
    `Ville : ${place['place name']}\nÉtat : ${place.state} (${place['state abbreviation']})\n` +
    `Coordonnées : ${number(place.latitude)}, ${number(place.longitude)}\n\n_Source : Zippopotam_`);
}

async function universities(sock, chatId, message, query) {
  requireQuery(query, '.uni cambridge');
  const data = await requestJson(`https://universities.hipolabs.com/search?name=${encodeURIComponent(query)}`, { ttl: 86400_000 });
  if (!Array.isArray(data) || data.length === 0) return reply(sock, chatId, message, `🎓 Aucune université trouvée pour « ${query} ».`);
  const list = data.slice(0, 8).map((u, i) => `${i + 1}. ${u.name} — ${u.country}`).join('\n');
  return reply(sock, chatId, message, `🎓 *Universités — « ${query} »*\n${list}\n\n_Source : Hipolabs_`);
}

async function foxImage(sock, chatId, message) {
  const data = await requestJson('https://randomfox.ca/floof/', { ttl: 0 });
  return sendImage(sock, chatId, message, data.image, '🦊 *Renard aléatoire*');
}

async function catImage(sock, chatId, message) {
  const data = await requestJson('https://cataas.com/cat?json=true', { ttl: 0 });
  const url = data.url || `https://cataas.com/cat/${data.id}`;
  return sendImage(sock, chatId, message, url, '🐱 *Chat aléatoire*');
}

async function ageGuess(sock, chatId, message, query) {
  requireQuery(query, '.age michel');
  const data = await requestJson(`https://api.agify.io?name=${encodeURIComponent(query)}`, { ttl: 86400_000 });
  const age = data.age ?? null;
  if (age == null) return reply(sock, chatId, message, `❓ Aucune donnée pour le prénom « ${query} ».`);
  return reply(sock, chatId, message, `🎂 *Prénom :* ${data.name}\n*Âge estimé :* ${age} ans\n_(basé sur ${data.count || 0} occurrences)_\n\n_Source : Agify_`);
}

async function genderGuess(sock, chatId, message, query) {
  requireQuery(query, '.gender michel');
  const data = await requestJson(`https://api.genderize.io?name=${encodeURIComponent(query)}`, { ttl: 86400_000 });
  if (!data.gender) return reply(sock, chatId, message, `❓ Aucune donnée pour le prénom « ${query} ».`);
  const genre = data.gender === 'male' ? '♂️ masculin' : '♀️ féminin';
  return reply(sock, chatId, message, `👤 *Prénom :* ${data.name}\n*Genre :* ${genre}\n*Probabilité :* ${Math.round((data.probability || 0) * 100)}%\n\n_Source : Genderize_`);
}

async function nationGuess(sock, chatId, message, query) {
  requireQuery(query, '.nation michel');
  const data = await requestJson(`https://api.nationalize.io?name=${encodeURIComponent(query)}`, { ttl: 86400_000 });
  const countries = data.country || [];
  if (countries.length === 0) return reply(sock, chatId, message, `❓ Aucune donnée pour le prénom « ${query} ».`);
  const list = countries.slice(0, 5).map((c) => `${c.country_id} (${Math.round(c.probability * 100)}%)`).join(', ');
  return reply(sock, chatId, message, `🌍 *Prénom :* ${data.name}\n*Origines probables :* ${list}\n\n_Source : Nationalize_`);
}

async function urbanDictionary(sock, chatId, message, query) {
  if (query) {
    const data = await requestJson(`https://api.urbandictionary.com/v0/define?term=${encodeURIComponent(query)}`, { ttl: 86400_000 });
    const entry = data.list?.[0];
    if (!entry) return reply(sock, chatId, message, `📖 Aucune définition pour « ${query} ».`);
    return reply(sock, chatId, message,
      `📖 *${entry.word}*\n\n${truncate(String(entry.definition).replace(/\[|\]/g, ''), 900)}\n\n` +
      `📝 _Exemple :_ ${truncate(String(entry.example || '—').replace(/\[|\]/g, ''), 400)}\n` +
      `👍 ${entry.thumbs_up} 👎 ${entry.thumbs_down}\n\n_Source : Urban Dictionary_`);
  }
  const data = await requestJson('https://api.urbandictionary.com/v0/random', { ttl: 60_000 });
  const entry = data.list?.[0];
  if (!entry) return reply(sock, chatId, message, '📖 Aucune définition aléatoire trouvée.');
  return reply(sock, chatId, message,
    `📖 *${entry.word}* (aléatoire)\n\n${truncate(String(entry.definition).replace(/\[|\]/g, ''), 900)}\n\n` +
    `👍 ${entry.thumbs_up} 👎 ${entry.thumbs_down}\n\n_Source : Urban Dictionary_`);
}

async function uselessFact(sock, chatId, message) {
  const data = await requestJson('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en', { ttl: 60_000 });
  return reply(sock, chatId, message, `🤯 *Fait insolite*\n${data.text || 'Aucun fait trouvé.'}\n\n_Source : Useless Facts_`);
}

function apiStatusText() {
  const services = [
    ['Gemini', 'GEMINI_API_KEY'],
    ['OpenRouter', 'OPENROUTER_API_KEY'],
    ['Pollinations', 'POLLINATIONS_API_KEY'],
    ['remove.bg', 'REMOVE_BG_API_KEY'],
    ['NewsAPI', 'NEWS_API_KEY'],
    ['Giphy', 'GIPHY_API_KEY'],
    ['Tenor', 'TENOR_API_KEY'],
    ['Telegram Bot', 'TELEGRAM_BOT_TOKEN'],
    ['NASA personnelle', 'NASA_API_KEY'],
    ['Microlink Pro', 'MICROLINK_API_KEY'],
    ['Remini compatible', 'REMINI_API_URL'],
    ['Téléchargements média', 'MEDIA_DOWNLOADER_API_URL'],
    ['GitHub (quota supérieur)', 'GITHUB_TOKEN'],
    ['TMDB', 'TMDB_API_KEY'],
    ['YouTube Data', 'YOUTUBE_API_KEY'],
    ['Spotify', 'SPOTIFY_CLIENT_ID'],
    ['RapidAPI', 'RAPIDAPI_KEY'],
    ['Shizo (commande .pies)', 'SHIZO_API_KEY'],
  ];
  const lines = services.map(([name, key]) => `${process.env[key] ? '✅' : '⬜'} ${name} — ${key}`);
  const publicHealth = apiHealth.getStatuses().map(item => `${item.status === 'up' ? '✅' : item.status === 'down' ? '❌' : '⏳'} ${item.name}${item.latencyMs ? ` — ${item.latencyMs} ms` : ''}`);
  return `🌐 *Santé des API publiques*\n\n${publicHealth.join('\n')}\n\n🔑 *API avec clé*\n\n${lines.join('\n')}\n\n` +
    `Les valeurs secrètes se placent uniquement dans *.env*.`;
}

function apiHelp() {
  return `🧩 *Commandes API gratuites de franck-bot*\n\n` +
    `🌤️ .meteo <ville> | .air <ville> | .soleil <ville>\n` +
    `💱 .convert 100 EUR XAF | .pays <nom> | .heure Africa/Douala\n` +
    `📚 .wiki <sujet> | .define [lang] <mot> | .livre <titre>\n` +
    `🎌 .animeinfo <titre> | .manga <titre> | .pokemon <nom>\n` +
    `🌐 .ip <adresse> | .githubuser <nom> | .shorturl <url> | .qr <texte>\n` +
    `🪙 .crypto BTC | .technews | .space | .apod\n` +
    `🕌 .priere ville,pays | .coran 2:255\n` +
    `📅 .feries CM 2026 | .seisme | .issnow\n` +
    `🎲 .conseil | .catfact | .dog | .randomuser\n` +
    `😂 .chuck | .dadjoke | .funfact | .urban [mot]\n` +
    `📍 .zipcode <code> | .uni <nom> | .age <prénom> | .gender <prénom> | .nation <prénom>\n` +
    `🖼️ .fox | .cat\n\n` +
    `Ces commandes utilisent des API sans clé. Tape *.apis* pour revoir cette liste.`;
}

async function handleFreeApiCommand(sock, chatId, message, rawText) {
  const { command, query } = parseInput(rawText);
  try {
    switch (command) {
      case 'apihelp': case 'apis': return await reply(sock, chatId, message, apiHelp());
      case 'apistatus': return await reply(sock, chatId, message, apiStatusText());
      case 'weather': case 'meteo': case 'météo': return await weather(sock, chatId, message, query);
      case 'air': case 'airquality': return await airQuality(sock, chatId, message, query);
      case 'convert': case 'currency': case 'devise': return await currency(sock, chatId, message, query);
      case 'country': case 'pays': return await country(sock, chatId, message, query);
      case 'wiki': case 'wikipedia': return await wikipedia(sock, chatId, message, query);
      case 'define': case 'definition': case 'dico': return await dictionary(sock, chatId, message, query);
      case 'animeinfo': return await jikan(sock, chatId, message, query, 'anime');
      case 'manga': return await jikan(sock, chatId, message, query, 'manga');
      case 'pokemon': return await pokemon(sock, chatId, message, query);
      case 'book': case 'livre': return await book(sock, chatId, message, query);
      case 'advice': case 'conseil': return await advice(sock, chatId, message);
      case 'catfact': return await catFact(sock, chatId, message);
      case 'dog': case 'chien': return await dog(sock, chatId, message);
      case 'ip': case 'ipinfo': return await ipInfo(sock, chatId, message, query);
      case 'crypto': return await crypto(sock, chatId, message, query);
      case 'prayer': case 'priere': case 'prière': return await prayer(sock, chatId, message, query);
      case 'quran': case 'coran': return await quran(sock, chatId, message, query);
      case 'space': case 'spacenews': return await space(sock, chatId, message);
      case 'apod': return await apod(sock, chatId, message);
      case 'shorturl': case 'short': return await shortUrl(sock, chatId, message, query);
      case 'qr': return await qr(sock, chatId, message, query);
      case 'githubuser': case 'ghuser': return await githubUser(sock, chatId, message, query);
      case 'technews': case 'hn': return await techNews(sock, chatId, message);
      case 'randomuser': return await randomUser(sock, chatId, message);
      case 'time': case 'heure': return await currentTime(sock, chatId, message, query);
      case 'holidays': case 'feries': case 'fériés': return await holidays(sock, chatId, message, query);
      case 'earthquake': case 'seisme': case 'séisme': return await earthquake(sock, chatId, message);
      case 'issnow': case 'issposition': return await iss(sock, chatId, message);
      case 'sun': case 'soleil': return await sun(sock, chatId, message, query);
      case 'chuck': case 'chucknorris': return await chuckNorris(sock, chatId, message);
      case 'dadjoke': case 'blague': return await dadJoke(sock, chatId, message);
      case 'zipcode': case 'codepostal': return await zipCode(sock, chatId, message, query);
      case 'uni': case 'universite': return await universities(sock, chatId, message, query);
      case 'fox': case 'renard': return await foxImage(sock, chatId, message);
      case 'cat': case 'chat': return await catImage(sock, chatId, message);
      case 'age': return await ageGuess(sock, chatId, message, query);
      case 'gender': case 'genre': return await genderGuess(sock, chatId, message, query);
      case 'nation': case 'nationality': return await nationGuess(sock, chatId, message, query);
      case 'urban': return await urbanDictionary(sock, chatId, message, query);
      case 'funfact': case 'fait': return await uselessFact(sock, chatId, message);
      default: return false;
    }
  } catch (error) {
    console.error(`[freeapi:${command}]`, maskSecrets(error.message || error));
    const messageText = error.name === 'AbortError'
      ? 'L’API a mis trop de temps à répondre.'
      : truncate(maskSecrets(error.message || 'Erreur API inconnue'), 500);
    await reply(sock, chatId, message, `❌ *Commande API impossible*\n${messageText}`);
    return true;
  }
}

module.exports = { COMMANDS, isFreeApiCommand, handleFreeApiCommand };
