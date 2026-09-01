// ════════════════════════════════════════════════════════════════════════════
//  franck-bot — PAIRING CODE (standalone)
//  Génère un code de couplage WhatsApp pour un numéro donné.
//
//  Usage :
//    node pair.js 237681158626          → couple le numéro indiqué
//    node pair.js                       → demande le numéro dans le terminal
//    npm run pair -- 237681158626       → via le script npm
//
//  Le code s'affiche dans le terminal ; la session est enregistrée dans
//  ./session et réutilisée par `npm start`. Aucun SESSION_ID requis.
// ════════════════════════════════════════════════════════════════════════════

"use strict";

const path = require("path");
const readline = require("readline");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const {
    default: makeWASocket,
    fetchLatestWaWebVersion,
    useMultiFileAuthState,
    DisconnectReason,
    makeCacheableSignalKeyStore,
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const { Boom } = require("@hapi/boom");

const SESSION_DIR = process.env.SESSION_DIR || path.join(__dirname, "session");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─── Récupérer le numéro : argument CLI → prompt → .env ───────────────
async function getNumber() {
    const arg = (process.argv[2] || "").replace(/\D/g, "");
    if (arg) return arg;

    const envNum = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
    if (envNum && process.stdin && !process.stdin.isTTY) return envNum;

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
        rl.question(
            "📱 Numéro WhatsApp à coupler (format international, sans + ni espaces)\n   Exemple : 237681158626\n\n   → ",
            (ans) => {
                rl.close();
                resolve((ans || "").replace(/\D/g, ""));
            },
        );
    });
}

// ─── Demande du code de couplage avec retry/backoff ──────────────────
async function requestPairingCode(sock, number) {
    for (let attempt = 0; attempt < 6; attempt++) {
        await sleep(3000 + attempt * 3000);
        try {
            const code = await sock.requestPairingCode(number);
            if (code) {
                const pretty = String(code).replace(/(.{4})/g, "$1-").trim().replace(/-$/, "");
                console.log("\n" + "═".repeat(52));
                console.log("🔑  CODE DE COUPLAGE :  " + pretty);
                console.log("═".repeat(52));
                console.log("  1. Ouvre WhatsApp sur ton téléphone");
                console.log("  2. Réglages → Appareils connectés → Connecter un appareil");
                console.log("  3. Saisis le code ci-dessus");
                console.log("═".repeat(52) + "\n");
                return true;
            }
        } catch (e) {
            console.log(`🔄 Tentative de couplage ${attempt + 1}/6 : ${e.message || e}`);
        }
    }
    return false;
}

async function main() {
    const number = await getNumber();
    if (!number || number.length < 7) {
        console.log("❌ Numéro invalide. Exemple : node pair.js 237681158626");
        process.exit(1);
    }

    console.log(`\n🔗 Préparation du couplage pour +${number} ...\n`);

    const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: [2, 3000, 1015901307] }));
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

    if (state.creds.registered) {
        console.log("✅ Session déjà couplée et valide (dossier ./session).");
        console.log("   Lance simplement : npm start");
        process.exit(0);
    }

    const sock = makeWASocket({
        version,
        logger: pino({ level: "silent" }),
        browser: ["Ubuntu", "Chrome", "22.04.4"],
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })),
        },
        printQRInTerminal: false,
        connectTimeoutMs: 15000,
        defaultQueryTimeoutMs: 20000,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        markOnlineOnConnect: false,
    });

    sock.ev.process(async (events) => {
        if (events["creds.update"]) await saveCreds();
    });

    sock.ev.on("connection.update", async ({ connection, lastDisconnect }) => {
        if (connection === "open") {
            const ok = await requestPairingCode(sock, number);
            if (ok) {
                // Laisser le socket finir d'enregistrer la session puis quitter proprement
                setTimeout(() => {
                    console.log("✅ Couplage terminé. Session enregistrée dans ./session");
                    console.log("   Lance ensuite : npm start\n");
                    process.exit(0);
                }, 2000);
            } else {
                console.log("❌ Échec du code de couplage. Vérifie le réseau puis relance.");
                process.exit(1);
            }
        }

        if (connection === "close") {
            const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
            if (reason === DisconnectReason.loggedOut) {
                console.log("❌ Session déconnectée (loggedOut). Relance `node pair.js` pour recoupler.");
                process.exit(1);
            }
            // Transitoire : on laisse le socket se reconnecter
        }
    });
}

main().catch((e) => {
    console.error("❌ Erreur :", e.message);
    process.exit(1);
});
