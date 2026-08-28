'use strict';

const fs = require('fs');
const database = require('../lib/database');
const runtime = require('../lib/runtime');
const isOwnerOrSudo = require('../lib/isOwner');

function readJson(filename, fallback) {
  try { return JSON.parse(fs.readFileSync(`./data/${filename}`, 'utf8')); } catch { return fallback; }
}

async function settingsCommand(sock, chatId, message) {
  const senderId = message.key.participant || message.key.remoteJid;
  if (!message.key.fromMe && !(await isOwnerOrSudo(senderId, sock, chatId))) {
    await sock.sendMessage(chatId, { text: '🔒 Cette commande est réservée à Franck.' }, { quoted: message });
    return;
  }
  const group = chatId.endsWith('@g.us');
  const lines = [
    '⚙️ *PARAMÈTRES DE FRANCK-BOT*', '',
    `• Mode : ${database.getSettingBool('isPublic', true) ? 'public' : 'privé'}`,
    `• WhatsApp : ${runtime.getPublicState().connection}`,
    `• Auto-status : ${readJson('autoStatus.json', {}).enabled ? 'ON' : 'OFF'}`,
    `• Lecture automatique : ${readJson('autoread.json', {}).enabled ? 'ON' : 'OFF'}`,
    `• Saisie automatique : ${readJson('autotyping.json', {}).enabled ? 'ON' : 'OFF'}`,
    `• Blocage MP : ${readJson('pmblocker.json', {}).enabled ? 'ON' : 'OFF'}`,
    `• Anti-appel : ${readJson('anticall.json', {}).enabled ? 'ON' : 'OFF'}`,
    `• Réaction automatique : ${database.getSettingBool('autoReaction', false) ? 'ON' : 'OFF'}`,
    `• Cooldown par défaut : ${database.getSetting('defaultCooldownSeconds', 2)} s`,
  ];
  if (group) {
    lines.push('', `👥 *Groupe : ${chatId}*`);
    for (const [key, label] of [['antilink','Anti-lien'],['antibadword','Anti-insultes'],['antitag','Anti-tag'],['welcome','Bienvenue'],['goodbye','Au revoir'],['chatbot','Chatbot']]) {
      const value = database.getGroupSetting(chatId, key, null);
      lines.push(`• ${label} : ${value?.enabled ? `ON${value.action ? ` (${value.action})` : ''}` : 'OFF'}`);
    }
    lines.push(`• Limite avertissements : ${database.getGroupSetting(chatId, 'warningLimit', database.getSetting('warningLimit', 3))}`);
  }
  await sock.sendMessage(chatId, { text: lines.join('\n') }, { quoted: message });
}

module.exports = settingsCommand;
