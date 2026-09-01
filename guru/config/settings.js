'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

// ── Helper: env bool with explicit default ─────────────────────
const bool = (key, def = true) => {
    const v = process.env[key];
    if (v === undefined || v === '') return def;   // use default when not set
    return v.toLowerCase() === 'true';
};

const config = {
    // ── Bot Identity ──────────────────────────────────
    BOT_NAME:       process.env.BOT_NAME     || 'franck-bot',
    OWNER_NAME:     process.env.OWNER_NAME   || 'Franck',
    OWNER_NUMBER:   process.env.OWNER_NUMBER || '237681158626',
    BOT_PREFIX:     process.env.BOT_PREFIX   || '.',
    BOT_VERSION:    '1.0.0',
    PACK_NAME:      process.env.BOT_NAME     || 'franck-bot',
    PACK_AUTHOR:    process.env.OWNER_NAME   || 'Franck',

    // ── Connection ────────────────────────────────────
    // franck-bot uses KnightBot's connection mode: a local multi-file auth
    // state (./session/) + pairing code. No SESSION_ID required.
    SESSION_DIR:    process.env.SESSION_DIR   || './session',

    // ── Mode & Behaviour ──────────────────────────────
    MODE:       process.env.MODE      || 'public',
    TIME_ZONE:  process.env.TIME_ZONE || 'Africa/Douala',

    // ── Auto Features (all ON by default) ────────────
    AUTO_READ_STATUS:  bool('AUTO_READ_STATUS',  true),
    AUTO_LIKE_STATUS:  bool('AUTO_LIKE_STATUS',  true),
    AUTO_REACT:        bool('AUTO_REACT',        false),
    AUTO_BIO:          bool('AUTO_BIO',          true),   // ← ON by default
    AUTO_TYPING:       bool('AUTO_TYPING',       false),
    AUTO_RECORDING:    bool('AUTO_RECORDING',    false),
    GHOST_MODE:        bool('GHOST_MODE',        false),
    FREEZE_LAST_SEEN:  bool('FREEZE_LAST_SEEN',  false),
    AUTO_STICKER:      bool('AUTO_STICKER',      false),

    // ── Status Manager (statusManager.js) ────────────
    AUTO_STATUS_SEEN:   process.env.AUTO_STATUS_SEEN  || String(bool('AUTO_READ_STATUS', true)),
    AUTO_STATUS_REACT:  process.env.AUTO_STATUS_REACT || String(bool('AUTO_LIKE_STATUS', true)),
    AUTO_STATUS_MSG:    process.env.AUTO_STATUS_MSG   || '',

    // Status Saver — set Status_Saver=true to enable
    Status_Saver:               process.env.Status_Saver               || 'false',
    Status_Saver_Owner_Notify:  process.env.Status_Saver_Owner_Notify  || 'false',
    STATUS_REPLY:               process.env.STATUS_REPLY               || 'false',
    STATUS_MSG:                 process.env.STATUS_MSG                 || '',

    // Custom react emojis (comma-separated)
    CUSTOM_REACT_EMOJIS: process.env.CUSTOM_REACT_EMOJIS || '🪾,🌴,🪻,🌿,🌲,🌵,🍂,☄️,🪽,🪶,🚀,🍖',

    // ── Database ──────────────────────────────────────
    DATABASE_URL:   process.env.DATABASE_URL || null,

    // ── Server ────────────────────────────────────────
    PORT:   parseInt(process.env.PORT) || 5000,

    // ── Anti ViewOnce ─────────────────────────────────
    // Automatically forward view-once media to owner DM
    ANTI_VV: bool('ANTI_VV', true),

    // ── Auto Join Groups ─────────────────────────────
    // Comma-separated invite codes (not full links) e.g. "ABC123,XYZ456"
    AUTO_JOIN_GROUPS: process.env.AUTO_JOIN_GROUPS || '',

    // ── Auto Update ──────────────────────────────────
    // Pull latest commits from GitHub on every restart
    AUTO_UPDATE: bool('AUTO_UPDATE', false),

    // ── Licence Expiry ────────────────────────────────
    // Set EXPIRY_DATE in your .env as: YYYY-MM-DD (leave empty for no expiry)
    EXPIRY_DATE: process.env.EXPIRY_DATE || '',
};

module.exports = config;
