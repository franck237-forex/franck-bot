'use strict';

const aiService = require('../lib/aiService');
const isOwnerOrSudo = require('../lib/isOwner');

function getPrompt(message) {
  const text = message.message?.conversation ||
    message.message?.extendedTextMessage?.text ||
    message.message?.imageMessage?.caption || '';
  return text.trim().split(/\s+/).slice(1).join(' ').trim();
}

async function aiCommand(sock, chatId, message) {
  const prompt = getPrompt(message);
  if (!prompt) {
    await sock.sendMessage(chatId, {
      text: 'Usage : .gpt <question> ou .gemini <question>\n\nConfigure GEMINI_API_KEY, OPENROUTER_API_KEY ou POLLINATIONS_API_KEY dans .env.'
    }, { quoted: message });
    return;
  }
  const senderId = message.key.participant || message.key.remoteJid;
  try {
    const owner = message.key.fromMe || await isOwnerOrSudo(senderId, sock, chatId);
    await sock.sendMessage(chatId, { react: { text: '🤖', key: message.key } });
    const result = await aiService.generate(prompt, { userId: senderId, owner });
    await sock.sendMessage(chatId, { text: `${result.text}\n\n_IA : ${result.provider}_` }, { quoted: message });
  } catch (error) {
    console.error('AI:', error.message);
    await sock.sendMessage(chatId, { text: `❌ ${String(error.message).slice(0, 700)}` }, { quoted: message });
  }
}

module.exports = aiCommand;
