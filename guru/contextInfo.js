const { getSetting } = require("./database/settings");

// Channel (newsletter) forwarding removed — replies are sent plain, without
// any "forwarded from channel" branding.
async function getContextInfo(mentionedJid = []) {
    return {
        mentionedJid,
        forwardingScore: 1,
        isForwarded: true,
    };
}

module.exports = { getContextInfo };
