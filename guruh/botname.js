'use strict';
// ╭─────────────────────────────────────────────────────────────╮
//   franck-bot MD  ·  guruh/botname.js
//   Provides getBotName() helper used by plugins that need the
//   bot's display name without a circular import back into the
//   full config tree.
// └──𝐁𝐋𝐀𝐂𝐊 𝐏𝐀𝐍𝐓𝐇𝐄𝐑 ┃ ᴹᴰ────────────────────────────────────────────────╯

const config = require('../guru/config/settings');

/**
 * Returns the bot's current display name.
 * Falls back to 'franck-bot MD' if config hasn't loaded yet.
 */
function getBotName() {
    return (config && config.BOT_NAME) || process.env.BOT_NAME || 'franck-bot MD';
}

module.exports = { getBotName };
