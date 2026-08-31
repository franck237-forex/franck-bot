'use strict';

require('dotenv').config();

// The owner number can be overridden per-session via OWNER_NUMBER env var.
// The main (Franck) bot keeps the default; child sessions get their own owner.
const ownerNumber = (process.env.OWNER_NUMBER || '237683399501').replace(/[^0-9]/g, '');
const botName = process.env.BOT_NAME || 'franck-bot';

const settings = {
  packname: botName,
  author: 'Franck',
  botName,
  botOwner: 'Franck',
  ownerNumber,
  giphyApiKey: process.env.GIPHY_API_KEY || '',
  commandMode: 'public',
  maxStoreMessages: 20,
  storeWriteInterval: 10000,
  description: `${botName} — bot WhatsApp de Franck.`,
  version: '3.1.0-franck-dashboard',
  // Disabled so an upstream reset cannot restore old owner/channel settings.
  updateZipUrl: '',
};

module.exports = settings;
