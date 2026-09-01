// ════════════════════════════════════════════════════════════════════════════
//  GURU CONFIG — Environment Variable Loader (guru core)
//  String values — consumed by guru/database, guru/index, guru/messageHandler
//  and the entry point (index.js). Identity + connection mode (KnightBot).
// ════════════════════════════════════════════════════════════════════════════

"use strict";

const fs   = require("fs-extra");
const path = require("path");

// Load .env if present
const envPath = path.join(__dirname, "..", ".env");
if (fs.existsSync(envPath)) require("dotenv").config({ path: envPath, quiet: true });

// ─── Exported Config ──────────────────────────────────────────────────────────
module.exports = {
    // Identity
    BOT_NAME:        process.env.BOT_NAME     || "franck-bot",
    OWNER_NAME:      process.env.OWNER_NAME   || "Franck",
    OWNER_NUMBER:    process.env.OWNER_NUMBER || "237681158626",
    BOT_PREFIX:      process.env.BOT_PREFIX   || ".",
    PACK_NAME:       process.env.BOT_NAME     || "franck-bot",
    PACK_AUTHOR:     process.env.OWNER_NAME   || "Franck",

    // Connection (KnightBot mode: local ./session multi-file auth + pairing code)
    SESSION_DIR:     process.env.SESSION_DIR  || "./session",

    // Mode & behaviour
    MODE:            process.env.MODE         || "public",
    TIME_ZONE:       process.env.TIME_ZONE    || "Africa/Douala",

    // Auto features (strings, e.g. "true" / "false")
    AUTO_READ_STATUS: process.env.AUTO_READ_STATUS || "true",
    AUTO_LIKE_STATUS: process.env.AUTO_LIKE_STATUS || "true",

    // Database
    DATABASE_URL:    process.env.DATABASE_URL || null,

    // Server
    PORT:            parseInt(process.env.PORT) || 5000,
};

// ─── Hot Reload (dev convenience) ────────────────────────────────────────────
const self = require.resolve(__filename);
fs.watchFile(self, () => {
    fs.unwatchFile(self);
    delete require.cache[self];
    require(self);
});
