'use strict';

const database = require('./database');

function isBanned(userId) {
  try { return database.isBanned(userId); }
  catch (error) { console.error('Vérification bannissement:', error.message); return false; }
}

module.exports = { isBanned };
