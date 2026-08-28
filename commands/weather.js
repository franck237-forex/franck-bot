'use strict';

const { handleFreeApiCommand } = require('./freeapi');

// Compatibility wrapper: the dispatcher now routes .weather through Open-Meteo.
module.exports = async function weatherCommand(sock, chatId, message, city) {
  return handleFreeApiCommand(sock, chatId, message, `.meteo ${city || ''}`);
};
