// ════════════════════════════════════════════════════════════════════════════
//  franck-bot — commande .pair
//  Génère un code de couplage pour un numéro donné et crée/sauvegarde sa
//  session multi-fichiers. Owner only.
//
//  Usage : .pair <numéro>          ex : .pair 237681158626
//  Aliases : getcode · paircode · connect
// ════════════════════════════════════════════════════════════════════════════

"use strict";

const path = require("path");
const fs   = require("fs");
const pino = require("pino");

const { gmd } = require("../guru");
const {
    default: makeWASocket,
    useMultiFileAuthState,
    fetchLatestWaWebVersion,
    makeCacheableSignalKeyStore,
} = require("@whiskeysockets/baileys");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Nettoie le numéro (espaces, +, -, parenthèses, préfixe 00)
function cleanNumber(input) {
    let num = String(input || "").replace(/[\s\-().]/g, "");
    num = num.replace(/[^0-9]/g, "");
    if (num.startsWith("00")) num = num.slice(2);
    return num;
}

function formatCode(code) {
    return String(code).replace(/(.{4})/g, "$1-").trim().replace(/-$/, "");
}

gmd(
    {
        pattern: "pair",
        aliases: ["getcode", "paircode", "connect"],
        react: "🔑",
        category: "owner",
        description: "Crée une session pour un numéro via un code de couplage. Usage: .pair <numéro>",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser, q, botPrefix } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        if (!q || !q.trim()) {
            await react("ℹ️");
            return reply(
                `🔑 *PAIRING* — crée une session pour un numéro\n\n` +
                `Usage : *${botPrefix}pair <numéro>*\n` +
                `Exemple : *${botPrefix}pair 237681158626*\n\n` +
                `Le bot génère un code de couplage. La personne saisit ce code sur son WhatsApp (Réglages → Appareils connectés → Connecter un appareil) et sa session est créée.`
            );
        }

        const number = cleanNumber(q);
        if (number.length < 6 || number.length > 15) {
            await react("❌");
            return reply(`❌ Numéro invalide.\n\nDonne un numéro international (6 à 15 chiffres).\nExemple : *${botPrefix}pair 237681158626*`);
        }

        await react("🔑");

        // Dossier temporaire pour la nouvelle session (déplacé vers sessions/<num> au succès)
        const sessionsRoot = path.join(process.cwd(), "sessions");
        const finalDir     = path.join(sessionsRoot, number);
        const tempDir      = path.join(sessionsRoot, `.pair-${number}-${Date.now()}`);
        fs.mkdirSync(tempDir, { recursive: true });

        let sock = null;

        try {
            const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: [2, 3000, 1015901307] }));
            const { state, saveCreds } = await useMultiFileAuthState(tempDir);

            if (state.creds.registered) {
                await react("✅");
                return reply(`✅ Ce numéro possède déjà une session enregistrée (*sessions/${number}*).`);
            }

            sock = makeWASocket({
                version,
                logger: pino({ level: "silent" }),
                browser: ["Ubuntu", "Chrome", "22.04.4"],
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })),
                },
                printQRInTerminal: false,
                syncFullHistory: false,
                shouldSyncHistoryMessage: () => false,
                markOnlineOnConnect: false,
                connectTimeoutMs: 60000,
            });

            sock.ev.process(async (events) => {
                if (events["creds.update"]) await saveCreds();
            });

            // ── Attendre l'ouverture puis demander le code (avec retry) ──────
            const code = await new Promise((resolve, reject) => {
                let done = false;
                const timer = setTimeout(() => {
                    if (!done) { done = true; reject(new Error("Délai dépassé pendant la demande du code.")); }
                }, 60000);

                sock.ev.on("connection.update", async ({ connection }) => {
                    if (connection !== "open" || done) return;
                    done = true;
                    clearTimeout(timer);
                    try {
                        let c = null;
                        for (let i = 0; i < 5 && !c; i++) {
                            await sleep(3000);
                            try { c = await sock.requestPairingCode(number); } catch (_) {}
                        }
                        if (c) resolve(c);
                        else reject(new Error("Impossible d'obtenir un code. Vérifie que le numéro est bien sur WhatsApp."));
                    } catch (e) {
                        reject(e);
                    }
                });
            });

            const pretty = formatCode(code);
            await react("✅");
            await reply(
                `🔑 *CODE DE COUPLAGE*\n\n` +
                `📱 Numéro : +${number}\n` +
                `🔑 Code : *${pretty}*\n\n` +
                `1. Ouvre WhatsApp sur le téléphone cible\n` +
                `2. Réglages → Appareils connectés → Connecter un appareil\n` +
                `3. Saisis le code ci-dessus\n\n` +
                `⏳ _Le code expire vite. La session sera enregistrée dans *sessions/${number}* dès la connexion._`
            );

            // ── Attendre le couplage effectif (ou timeout) puis persister ────
            const persistSession = () => {
                try {
                    fs.mkdirSync(sessionsRoot, { recursive: true });
                    if (fs.existsSync(finalDir)) fs.rmSync(finalDir, { recursive: true, force: true });
                    fs.renameSync(tempDir, finalDir);
                } catch (e) {
                    try { fs.cpSync(tempDir, finalDir, { recursive: true }); } catch (_) {}
                }
                reply(`✅ *Session créée !*\n\n📱 +${number} est maintenant couplé.\nDossier : *sessions/${number}*`).catch(() => {});
            };

            // Déjà couplé entre-temps ?
            if (state.creds.registered) {
                persistSession();
            } else {
                await new Promise((resolve) => {
                    let settled = false;
                    const finish = () => { if (!settled) { settled = true; resolve(); } };
                    const timer = setTimeout(() => {
                        try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
                        reply(`⏱️ *Code expiré* pour +${number} — la session temporaire a été supprimée. Relance *${botPrefix}pair ${number}* si besoin.`).catch(() => {});
                        finish();
                    }, 3 * 60 * 1000);

                    sock.ev.on("creds.update", () => {
                        if (state.creds.registered) {
                            clearTimeout(timer);
                            persistSession();
                            finish();
                        }
                    });
                });
            }

            // Fermer le socket de couplage proprement
            try { sock.end(undefined); } catch (_) {}

        } catch (err) {
            console.error("[pair] error:", err.message);
            await react("❌");
            await reply(`❌ Échec du couplage : ${err.message}`);
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
            try { sock?.end(undefined); } catch (_) {}
        }
    }
);
