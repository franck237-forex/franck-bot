'use strict';

const isAdmin = require('../lib/isAdmin');
const isOwnerOrSudo = require('../lib/isOwner');
const { setChatbot, getChatbot, removeChatbot } = require('../lib/index');
const aiService = require('../lib/aiService');

async function handleChatbotCommand(sock, chatId, message, match = '') {
  if (!chatId.endsWith('@g.us')) {
    await sock.sendMessage(chatId, { text: '👥 La commande .chatbot fonctionne uniquement dans un groupe.' }, { quoted: message });
    return;
  }
  const senderId = message.key.participant || message.key.remoteJid;
  const owner = message.key.fromMe || await isOwnerOrSudo(senderId, sock, chatId);
  const status = await isAdmin(sock, chatId, senderId);
  if (!owner && !status.isSenderAdmin) {
    await sock.sendMessage(chatId, { text: '🔒 Seuls les administrateurs peuvent configurer le chatbot.' }, { quoted: message });
    return;
  }
  const action = String(match || '').trim().toLowerCase();
  if (!action) {
    const config = await getChatbot(chatId);
    await sock.sendMessage(chatId, {
      text: `🤖 *Chatbot de groupe*\n\nÉtat : ${config?.enabled ? '✅ activé' : '⛔ désactivé'}\n\n.chatbot on\n.chatbot off\n\nLe bot répond lorsqu’il est mentionné ou lorsqu’on répond à l’un de ses messages.`
    }, { quoted: message });
    return;
  }
  if (action === 'on') {
    if (!aiService.configuredProviders().length) {
      await sock.sendMessage(chatId, { text: '🔑 Configure d’abord une API IA dans .env.' }, { quoted: message });
      return;
    }
    await setChatbot(chatId, true);
    await sock.sendMessage(chatId, { text: '✅ Chatbot activé pour ce groupe.' }, { quoted: message });
  } else if (action === 'off') {
    await removeChatbot(chatId);
    await sock.sendMessage(chatId, { text: '✅ Chatbot désactivé pour ce groupe.' }, { quoted: message });
  } else {
    await sock.sendMessage(chatId, { text: 'Usage : .chatbot on ou .chatbot off' }, { quoted: message });
  }
}

function botWasAddressed(sock, message, text) {
  const botNumber = String(sock.user?.id || '').split(':')[0].split('@')[0];
  const context = message.message?.extendedTextMessage?.contextInfo || {};
  const mentions = context.mentionedJid || [];
  const quoted = context.participant || '';
  const ids = [sock.user?.id, sock.user?.lid].filter(Boolean).map(id => String(id).split(':')[0].split('@')[0]);
  return mentions.some(id => ids.includes(String(id).split(':')[0].split('@')[0])) ||
    ids.includes(String(quoted).split(':')[0].split('@')[0]) ||
    (botNumber && String(text).includes(`@${botNumber}`));
}

async function handleChatbotResponse(sock, chatId, message, userMessage, senderId) {
  const config = await getChatbot(chatId);
  if (!config?.enabled || !botWasAddressed(sock, message, userMessage)) return;
  const botNumber = String(sock.user?.id || '').split(':')[0].split('@')[0];
  const cleaned = String(userMessage).replace(new RegExp(`@${botNumber}`, 'g'), '').trim();
  if (!cleaned) return;
  try {
    await sock.presenceSubscribe(chatId).catch(() => {});
    await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
    const result = await aiService.generate(cleaned, {
      userId: `${chatId}:${senderId}`,
      system: 'Tu es franck-bot dans un groupe WhatsApp. Réponds en français, brièvement, poliment et sans contenu haineux ou humiliant. Ne prétends pas être humain. Protège la vie privée.',
    });
    await sock.sendMessage(chatId, { text: result.text }, { quoted: message });
  } catch (error) {
    console.error('Chatbot AI:', error.message);
    await sock.sendMessage(chatId, { text: '🤖 Je ne peux pas répondre pour le moment. Vérifie l’API IA avec .apistatus.' }, { quoted: message }).catch(() => {});
  } finally {
    await sock.sendPresenceUpdate('paused', chatId).catch(() => {});
  }
}

module.exports = { handleChatbotCommand, handleChatbotResponse };
