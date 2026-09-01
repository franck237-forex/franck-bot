// ════════════════════════════════════════════════════════════════════════════
//  franck-bot MD — Bot Entry Point
//  by Koyoteh | github.com/koyoteh
// ════════════════════════════════════════════════════════════════════════════

"use strict";

// ─── Polyfills (must be first) ───────────────────────────────────────────────
require("events").EventEmitter.defaultMaxListeners = 960;
if (!globalThis.crypto) globalThis.crypto = require("crypto").webcrypto;
try { if (typeof File === "undefined") globalThis.File = require("buffer").File; } catch (_) {}

// ─── Node & Third-Party ──────────────────────────────────────────────────────
const path    = require("path");
const http    = require("http");
const express = require("express");

const {
    default: makeWASocket,
    jidNormalizedUser,
    fetchLatestWaWebVersion,
    useMultiFileAuthState,
} = require("@whiskeysockets/baileys");

// ─── Guru Core ───────────────────────────────────────────────────────────────
require("./guru/gmdHelpers");

const {
    logger, commands, config,
    setupConnectionHandler, setupGroupEventsListeners,
    initializeLidStore, getAllSettings, DEFAULT_SETTINGS,
    createSocketConfig, createContext,
    syncDatabase, initializeSettings, initializeGroupSettings,
    loadPlugins,
} = require("./guru");

const { startCleanup, SQLiteStore }      = require("./guru/database/messageStore");
const { setupCommandHandler }            = require("./guru/messageHandler");
const { setupAntiFlood }                 = require("./guru/antiFlood");
const {
    setupAutoReact, setupAntiDelete, setupAutoBio,
    setupAntiCall, setupPresence, setupChatBotAndAntiLink,
    setupAntiEdit, setupStatusHandlers,
} = require("./guru/eventHandlers");

// ─── Constants ───────────────────────────────────────────────────────────────
const PORT            = process.env.PORT || 5000;
// Instances lancées via pair-run.js : pas de serveur web, pas d'auto-restart,
// pas de watchdog licence (chaque user gère son bot librement sur le serveur).
const IS_INSTANCE     = process.env.IS_INSTANCE === "true";
// KnightBot-style local multi-file auth state (no SESSION_ID needed).
const SESSION_DIR     = process.env.SESSION_DIR || path.join(__dirname, "session");
const PLUGINS_DIR     = path.join(__dirname, "guruh");
const MEMORY_LIMIT    = 400 * 1024 * 1024; // 400 MB
const AUTO_RESTART_MS = 24 * 60 * 60 * 1000; // 24 hours

logger.level = "silent";

// ─── Mutable State ───────────────────────────────────────────────────────────
let GuruSocket = null;
let store      = null;
let botSettings = {};

// ════════════════════════════════════════════════════════════════════════════
//  WEB SERVER
// ════════════════════════════════════════════════════════════════════════════

function startWebServer() {
    const app = express();

    app.use(express.json());
    app.use(express.static("guru"));
    app.get("/",       (_req, res) => res.sendFile(path.join(__dirname, "guru", "guru.html")));
    app.get("/health", (_req, res) => res.status(200).json({ status: "alive", uptime: process.uptime() }));

    const server = app.listen(PORT, "0.0.0.0", () =>
        console.log(`✅ Server Running on Port: ${PORT}`)
    );

    server.on("error", (err) => {
        if (err.code !== "EADDRINUSE") return console.error("Server error:", err.message);
        console.warn(`⚠️ Port ${PORT} in use — retrying in 3s...`);
        setTimeout(() => {
            server.close(() => {
                const retry = app.listen(PORT, "0.0.0.0", () =>
                    console.log(`✅ Server Running on Port: ${PORT}`)
                );
                retry.on("error", (e) => console.error("Retry failed:", e.message));
            });
        }, 3000);
    });
}

// ════════════════════════════════════════════════════════════════════════════
//  SYSTEM TASKS
// ════════════════════════════════════════════════════════════════════════════

function startSystemTasks() {
    // Memory watchdog — GC when heap exceeds limit
    setInterval(() => {
        if (process.memoryUsage().heapUsed > MEMORY_LIMIT && global.gc) global.gc();
    }, 60_000);

    // Les instances (pair-run.js) sont supervisées par le gestionnaire :
    // pas de ping HTTP ni d'auto-restart 24h (c'est le superviseur qui relance).
    if (IS_INSTANCE) return;

    // Health ping — keeps the server warm
    setInterval(() => {
        http.get(`http://localhost:${PORT}/health`, () => {}).on("error", () => {});
    }, 240_000);

    // Scheduled 24-hour auto-restart
    setTimeout(() => {
        console.log("🔄 [AUTO-RESTART] 24-hour restart triggered.");
        process.exit(0);
    }, AUTO_RESTART_MS);

    console.log(`✅ Auto-restart scheduled in 24 hours (${new Date(Date.now() + AUTO_RESTART_MS).toLocaleTimeString()})`);
}

// ════════════════════════════════════════════════════════════════════════════
//  EXPIRY WATCHDOG
// ════════════════════════════════════════════════════════════════════════════

function startExpiryWatchdog() {
    try {
        const { startExpiryWatchdog: watch } = require("./guru/expiry");

        const notifyOwner = async (text) => {
            const ownerNum = (process.env.OWNER_NUMBER || "").replace(/[^0-9]/g, "");
            const ownerJid = `${ownerNum}@s.whatsapp.net`;
            if (global._botSocket && ownerJid.length > 10) {
                await global._botSocket.sendMessage(ownerJid, { text }).catch(() => {});
            }
        };

        watch(
            async (msg) => {
                global._licenceExpired = true;
                console.warn("[EXPIRY] ⛔ Licence expired — commands locked.");
                await notifyOwner(`⛔ *franck-bot MD — LICENCE EXPIRED*\n\n${msg}\n\n_Commands are locked. Renew your licence to continue._`);
            },
            async (warnMsg) => notifyOwner(warnMsg),
        );
    } catch (e) {
        console.warn("[EXPIRY] Watchdog not started:", e.message);
    }
}

// ════════════════════════════════════════════════════════════════════════════
//  DATABASE INIT
// ════════════════════════════════════════════════════════════════════════════

async function initDatabase() {
    await syncDatabase();
    await initializeSettings();
    await initializeGroupSettings();
    botSettings = await getAllSettings();
}

// ════════════════════════════════════════════════════════════════════════════
//  BOT BOOT
// ════════════════════════════════════════════════════════════════════════════

async function startGuru() {
    try {
        const { version }        = await fetchLatestWaWebVersion();
        const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

        if (store) store.destroy();
        store = new SQLiteStore();

        // Build socket
        const socketConfig = createSocketConfig(version, state, logger);
        socketConfig.printQRInTerminal = false;
        socketConfig.getMessage = async (key) => {
            if (!store) return { conversation: "Error occurred" };
            const msg = await store.loadMessage(key.remoteJid, key.id);
            return msg?.message ?? undefined;
        };

        GuruSocket            = makeWASocket(socketConfig);
        global._botSocket     = GuruSocket;
        store.bind(GuruSocket.ev);
        applySendThrottle(GuruSocket); // évite d'envoyer trop vite (anti-ban WhatsApp)

        // Persist credentials on update
        GuruSocket.ev.process(async (events) => {
            if (events["creds.update"]) await saveCreds();
        });

        // ── KnightBot-style pairing code (no SESSION_ID / QR required) ──────
        if (!state.creds.registered) {
            requestPairingCode(GuruSocket);
        }

        // Attach event handlers
        setupAutoReact(GuruSocket);
        setupAntiDelete(GuruSocket);
        setupAutoBio(GuruSocket);
        setupAntiCall(GuruSocket);
        setupPresence(GuruSocket);
        setupChatBotAndAntiLink(GuruSocket);
        setupAntiEdit(GuruSocket);
        setupStatusHandlers(GuruSocket);
        setupGroupEventsListeners(GuruSocket);
        setupAntiFlood(GuruSocket);

        // Load plugins & commands
        loadPlugins(PLUGINS_DIR);
        setupCommandHandler(GuruSocket);

        // Connection lifecycle
        setupConnectionHandler(GuruSocket, SESSION_DIR, startGuru, {
            onOpen: (socket) => onBotConnected(socket),
        });

        // Cleanup on exit
        process.on("SIGINT",  () => store?.destroy());
        process.on("SIGTERM", () => store?.destroy());

    } catch (err) {
        console.error("❌ Socket init error:", err.message);
        setTimeout(startGuru, 5_000);
    }
}

// ════════════════════════════════════════════════════════════════════════════
//  PAIRING CODE (KnightBot connection mode)
// ════════════════════════════════════════════════════════════════════════════

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Anti-ban WhatsApp : espacement minimal entre deux envois ──────────────
// Évite au bot d'envoyer des messages trop rapidement (risque de bannissement).
function applySendThrottle(socket) {
    const MIN_GAP_MS = 300;
    let lastSend = 0;
    const original = socket.sendMessage.bind(socket);
    socket.sendMessage = async (...args) => {
        const now = Date.now();
        const wait = lastSend + MIN_GAP_MS - now;
        if (wait > 0) await sleep(wait);
        lastSend = Date.now();
        return original(...args);
    };
}

async function requestPairingCode(socket, attempts = 6) {
    // 1) Numéro depuis .env (config.OWNER_NUMBER)
    // 2) Sinon, invite interactive dans le terminal (mode connexion)
    let phoneNumber = (config.OWNER_NUMBER || "").replace(/[^0-9]/g, "");
    if (!phoneNumber) {
        const readline = require("readline");
        if (process.stdin.isTTY) {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            phoneNumber = await new Promise((resolve) => {
                rl.question(
                    "\n📱 Numéro WhatsApp à coupler (format international, sans + ni espaces)\n   Exemple : 237681158626\n\n   → ",
                    (ans) => { rl.close(); resolve((ans || "").replace(/[^0-9]/g, "")); },
                );
            });
        }
    }

    if (!phoneNumber || phoneNumber.length < 7) {
        console.log("⚠️ OWNER_NUMBER non défini — impossible de générer le code de couplage.");
        console.log("   ➜ Mets OWNER_NUMBER dans .env, ou lance : npm run pair <numero>");
        return;
    }

    let lastErr = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
        await sleep(3000 + attempt * 3000);
        try {
            const code = await socket.requestPairingCode(phoneNumber);
            if (code) {
                const pretty = String(code).replace(/(.{4})/g, "$1-").trim().replace(/-$/, "");
                console.log("\n" + "═".repeat(52));
                console.log("🔑 CODE DE COUPLAGE : " + pretty);
                console.log("═".repeat(52));
                console.log("1. Ouvre WhatsApp sur ton téléphone");
                console.log("2. Réglages → Appareils connectés → Connecter un appareil");
                console.log("3. Saisis le code ci-dessus");
                console.log("═".repeat(52) + "\n");
                return;
            }
        } catch (e) {
            lastErr = e;
            console.log(`🔄 Tentative de couplage ${attempt + 1}/${attempts} : ${e.message || e}`);
        }
    }
    console.log("❌ Échec du code de couplage (" + (lastErr?.message || lastErr) + "). Vérifie le réseau puis relance.");
}

// ════════════════════════════════════════════════════════════════════════════
//  ON CONNECTED
// ════════════════════════════════════════════════════════════════════════════

async function onBotConnected(socket) {
    const s = await getAllSettings();

    // (channel follow & auto group-join removed — franck-bot has no channels)
    await initializeLidStore(socket);

    // Start scheduler
    try {
        const { startScheduler } = require("./guru/scheduler");
        startScheduler(socket);
    } catch (e) {
        console.error("[Scheduler] start error:", e.message);
    }

    // Post-connect message
    setTimeout(() => sendStartupMessage(socket, s), 5_000);
}

async function sendStartupMessage(socket, s) {
    try {
        const d             = DEFAULT_SETTINGS;
        const totalCommands = commands.filter((c) => c.pattern && !c.dontAddCommandList).length;
        const botName       = (s.BOT_NAME || d.BOT_NAME).toUpperCase();
        const modeLabel     = s.MODE === "public" ? "🌐 PUBLIC" : "🔒 PRIVATE";

        console.log("💜 Connected to WhatsApp — Active!");

        if (s.STARTING_MESSAGE !== "true") return;

        const { expiryLine } = require("./guru/expiry");
        const expLine        = await expiryLine().catch(() => "✅ Active");

        const msg = [
            `⚡ ──「 *${botName} ┃ ᴹᴰ* 」──`,
            `▢ 🟢 Status  : ✅ ONLINE`,
            `▢ 📊 Plugins : ${totalCommands}`,
            `▢ 📌 Prefix  : ${s.PREFIX || d.PREFIX}`,
            `▢ 🌐 Mode    : ${modeLabel}`,
            `▢ ⏳ Licence : ${expLine}`,
            `└──✦ _Powered by GuruTech_ ✦──`,
            ``,
            `> _Allow a few seconds to sync._`,
        ].join("\n");

        const destJid = jidNormalizedUser(socket.user.id);
        let ctx = {};
        try { ctx = await createContext(botName, { title: "BOT INTEGRATED", body: "Status: Ready for Use" }); } catch (_) {}

        await socket.sendMessage(destJid, { text: msg, ...ctx }, {
            disappearingMessagesInChat: true,
            ephemeralExpiration: 300,
        });
    } catch (err) {
        console.error("Post-connection error:", err.message);
    }
}

// ════════════════════════════════════════════════════════════════════════════
//  BOOTSTRAP
// ════════════════════════════════════════════════════════════════════════════

(async () => {
    // Serveur web + licence : uniquement pour le bot principal (pas les instances).
    if (!IS_INSTANCE) {
        startWebServer();
        startExpiryWatchdog();
    }
    startSystemTasks();
    startCleanup();

    await initDatabase();

    startGuru();
})();
