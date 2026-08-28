'use strict';

const axios = require('axios');
const database = require('./database');

const conversations = new Map();
const MAX_HISTORY = 10;
const MAX_CONTEXT_CHARS = 12000;

function checkQuota(userId, owner = false) {
  if (owner) return;
  const limit = Number(database.getSetting('aiDailyLimit', 30));
  const result = database.consumeQuota('ai', userId, new Date().toISOString().slice(0, 10), limit);
  if (!result.allowed) throw new Error(`Quota IA quotidien atteint (${limit}). Réessaie demain.`);
}

function configuredProviders() {
  return [
    process.env.GEMINI_API_KEY && 'gemini',
    process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_MODEL && 'openrouter',
    process.env.POLLINATIONS_API_KEY && 'pollinations',
  ].filter(Boolean);
}

async function gemini(messages, system) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const contents = messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
    { system_instruction: { parts: [{ text: system }] }, contents, generationConfig: { maxOutputTokens: 1200, temperature: 0.7 } },
    { timeout: 60000 }
  );
  return response.data?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('\n') || null;
}

async function openRouter(messages, system) {
  const key = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!key || !model) return null;
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model,
    messages: [{ role: 'system', content: system }, ...messages],
    max_tokens: 1200,
    temperature: 0.7,
  }, {
    timeout: 60000,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'franck-bot' }
  });
  return response.data?.choices?.[0]?.message?.content || null;
}

async function pollinations(messages, system) {
  const key = process.env.POLLINATIONS_API_KEY;
  if (!key) return null;
  const model = process.env.POLLINATIONS_TEXT_MODEL || 'openai';
  const prompt = `${system}\n\nConversation :\n${messages.map(m => `${m.role}: ${m.content}`).join('\n')}\nassistant:`;
  const response = await axios.get(`https://gen.pollinations.ai/text/${encodeURIComponent(prompt)}`, {
    params: { model, key }, timeout: 60000, responseType: 'text'
  });
  return typeof response.data === 'string' ? response.data : response.data?.text || null;
}

const PROVIDERS = { gemini, openrouter: openRouter, pollinations };

function contextFor(userId) {
  const item = conversations.get(userId);
  if (!item || item.expiresAt < Date.now()) {
    conversations.set(userId, { messages: [], expiresAt: Date.now() + 6 * 3600000 });
    return conversations.get(userId);
  }
  return item;
}

async function generate(prompt, options = {}) {
  const userId = options.userId || 'anonymous';
  const text = String(prompt || '').trim().slice(0, 6000);
  if (!text) throw new Error('Question vide');
  const providers = configuredProviders();
  if (!providers.length) throw new Error('Aucune API IA configurée. Utilise .apistatus.');
  checkQuota(userId, options.owner);

  const context = contextFor(userId);
  if (options.noHistory) context.messages = [];
  const messages = [...context.messages, { role: 'user', content: text }];
  while (messages.length > MAX_HISTORY || messages.reduce((n, m) => n + m.content.length, 0) > MAX_CONTEXT_CHARS) messages.shift();
  const system = options.system || 'Tu es franck-bot, un assistant WhatsApp utile, poli et concis. Réponds en français sauf demande contraire. N’invente pas de faits et protège les données privées.';
  const requested = String(database.getSetting('aiProvider', process.env.AI_PROVIDER || '') || '').toLowerCase();
  const order = requested && providers.includes(requested) ? [requested, ...providers.filter(p => p !== requested)] : providers;
  const failures = [];
  for (const name of order) {
    try {
      const answer = await PROVIDERS[name](messages, system);
      if (answer) {
        const output = String(answer).trim().slice(0, 3900);
        context.messages = [...messages, { role: 'assistant', content: output }].slice(-MAX_HISTORY);
        context.expiresAt = Date.now() + 6 * 3600000;
        conversations.set(userId, context);
        return { text: output, provider: name };
      }
    } catch (error) {
      failures.push(`${name}: ${error.response?.data?.error?.message || error.message}`);
    }
  }
  throw new Error(`Les fournisseurs IA n’ont pas répondu. ${failures.join(' | ').slice(0, 500)}`);
}

function reset(userId) { return conversations.delete(userId); }
function status() { return { configured: configuredProviders(), active: database.getSetting('aiProvider', process.env.AI_PROVIDER || '') || configuredProviders()[0] || null, conversations: conversations.size }; }

module.exports = { generate, reset, status, configuredProviders };
