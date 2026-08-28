'use strict';

const database = require('./database');

async function setFeature(groupId, key, type, action = 'delete') {
  return Boolean(database.setGroupSetting(groupId, key, { enabled: type === 'on' || type === true, action: action || 'delete' }));
}
async function getFeature(groupId, key, type = 'on') {
  const config = database.getGroupSetting(groupId, key, null);
  return config && config.enabled && (type === 'on' || type === true) ? config : null;
}
async function removeFeature(groupId, key) { database.deleteGroupSetting(groupId, key); return true; }

const setAntilink = (groupId, type, action) => setFeature(groupId, 'antilink', type, action);
const getAntilink = (groupId, type) => getFeature(groupId, 'antilink', type);
const removeAntilink = (groupId) => removeFeature(groupId, 'antilink');
const setAntitag = (groupId, type, action) => setFeature(groupId, 'antitag', type, action);
const getAntitag = (groupId, type) => getFeature(groupId, 'antitag', type);
const removeAntitag = (groupId) => removeFeature(groupId, 'antitag');
const setAntiBadword = (groupId, type, action) => setFeature(groupId, 'antibadword', type, action);
const getAntiBadword = (groupId, type) => getFeature(groupId, 'antibadword', type);
const removeAntiBadword = (groupId) => removeFeature(groupId, 'antibadword');

async function incrementWarningCount(groupId, userId) { return database.incrementWarning(groupId, userId); }
async function resetWarningCount(groupId, userId) { database.resetWarning(groupId, userId); return true; }
async function isSudo(userId) { return database.isSudo(userId); }
async function addSudo(userId) { database.addSudo(userId); return true; }
async function removeSudo(userId) { database.removeSudo(userId); return true; }
async function getSudoList() { return database.getSudoList(); }

async function addWelcome(groupId, enabled, message) {
  database.setGroupSetting(groupId, 'welcome', {
    enabled: Boolean(enabled),
    message: message || 'Bienvenue {user} dans {group} ! 🎉\n{description}',
  });
  return true;
}
async function delWelcome(groupId) { database.deleteGroupSetting(groupId, 'welcome'); return true; }
async function isWelcomeOn(groupId) { return Boolean(database.getGroupSetting(groupId, 'welcome', null)?.enabled); }
async function getWelcome(groupId) { return database.getGroupSetting(groupId, 'welcome', null)?.message || null; }

async function addGoodbye(groupId, enabled, message) {
  database.setGroupSetting(groupId, 'goodbye', {
    enabled: Boolean(enabled),
    message: message || 'Au revoir {user} 👋',
  });
  return true;
}
async function delGoodBye(groupId) { database.deleteGroupSetting(groupId, 'goodbye'); return true; }
async function isGoodByeOn(groupId) { return Boolean(database.getGroupSetting(groupId, 'goodbye', null)?.enabled); }
async function getGoodbye(groupId) { return database.getGroupSetting(groupId, 'goodbye', null)?.message || null; }

async function setChatbot(groupId, enabled) { database.setGroupSetting(groupId, 'chatbot', { enabled: Boolean(enabled) }); return true; }
async function getChatbot(groupId) { return database.getGroupSetting(groupId, 'chatbot', null); }
async function removeChatbot(groupId) { database.deleteGroupSetting(groupId, 'chatbot'); return true; }

module.exports = {
  setAntilink, getAntilink, removeAntilink,
  setAntitag, getAntitag, removeAntitag,
  incrementWarningCount, resetWarningCount,
  isSudo, addSudo, removeSudo, getSudoList,
  addWelcome, delWelcome, isWelcomeOn, getWelcome,
  addGoodbye, delGoodBye, isGoodByeOn, getGoodbye,
  setAntiBadword, getAntiBadword, removeAntiBadword,
  setChatbot, getChatbot, removeChatbot,
};
