'use strict';

require('dotenv').config();

const settings = {
  packname: 'franck-bot',
  author: 'Franck',
  botName: 'franck-bot',
  botOwner: 'Franck',
  ownerNumber: '237683399501',
  giphyApiKey: process.env.GIPHY_API_KEY || '',
  commandMode: 'public',
  maxStoreMessages: 20,
  storeWriteInterval: 10000,
  description: 'franck-bot — bot WhatsApp de Franck.',
  version: '3.1.0-franck-dashboard',
  // Disabled so an upstream reset cannot restore old owner/channel settings.
  updateZipUrl: '',
};

module.exports = settings;
