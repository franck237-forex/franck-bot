// ════════════════════════════════════════════════════════════════════════════
//  franck-bot — commandes .pair / .unpair / .users / .usercount
//
//  .pair <numéro>  → génère un CODE DE COUPLAGE pour connecter le bot à un
//                    autre numéro. Une fois le code saisi sur le téléphone
//                    cible, la session est enregistrée dans sessions/<numéro>/.
//  .unpair <numéro>→ supprime la session d'un utilisateur.
//  .users [page]   → liste paginée (20 par page) des utilisateurs connectés.
//  .usercount      → nombre total d'utilisateurs connectés.
//
//  Scalabilité : les sessions sont des dossiers dans sessions/ (un par
//  numéro), AUCUNE limite. Gère 300+ utilisateurs sans problème.
//
//  ⚠️  CORRECTIF IMPORTANT (couplage) :
//  - La session est écrite DIRECTEMENT dans sessions/<numéro>/ (aucune copie
//    ni suppression pendant que baileys écrit encore → plus de session
//    corrompue).
//  - Après l'enregistrement, on attend la fin du handshake ("open") + une
//    dernière sauvegarde des credentials AVANT de fermer le socket.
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

const SESSIONS_ROOT = path.join(process.cwd(), "sessions");
const USERS_PER_PAGE = 20;
const PAIR_TIMEOUT_MS = 3 * 60 * 1000; // 3 min pour saisir le code

// ─── Numéro : nettoyage + validation ─────────────────────────────────────────
function cleanNumber(input) {
    let num = String(input || "").replace(/[\s\-().]/g, "");
    num = num.replace(/[^0-9]/g, "");
    if (num.startsWith("00")) num = num.slice(2);
    return num;
}

function formatCode(code) {
    return String(code).replace(/(.{4})/g, "$1-").trim().replace(/-$/, "");
}

// ─── Sessions : source de vérité = dossiers + creds.json ─────────────────────
function sessionDir(number) {
    return path.join(SESSIONS_ROOT, number);
}

function readCreds(number) {
    try {
        const p = path.join(sessionDir(number), "creds.json");
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, "utf8"));
    } catch (_) {
        return null;
    }
}

// Une session est "valide" seulement si elle est réellement enregistrée.
function isRegisteredSession(number) {
    const creds = readCreds(number);
    return !!(creds && creds.registered && creds.me);
}

function listSessionNumbers() {
    try {
        if (!fs.existsSync(SESSIONS_ROOT)) return [];
        return fs.readdirSync(SESSIONS_ROOT, { withFileTypes: true })
            .filter((d) => d.isDirectory() && /^\d{6,15}$/.test(d.name))
            .map((d) => d.name)
            .sort();
    } catch (_) {
        return [];
    }
}

function countRegisteredSessions() {
    return listSessionNumbers().filter(isRegisteredSession).length;
}

function removeSession(number) {
    const dir = sessionDir(number);
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
}

// ─── Résolution du numéro cible (texte / message cité / mention) ────────────
async function resolveTarget(conText, Guru) {
    const { q, args, quotedUser, mentionedJid } = conText;

    if (q && q.trim()) return cleanNumber(q);

    if (quotedUser) {
        let jid = quotedUser;
        if (quotedUser.endsWith("@lid")) {
            try {
                const resolved = await Guru.getJidFromLid(quotedUser);
                if (resolved && !resolved.endsWith("@lid")) jid = resolved;
            } catch (_) {}
        }
        return cleanNumber(jid.split("@")[0]);
    }

    if (Array.isArray(mentionedJid) && mentionedJid.length > 0) {
        let jid = mentionedJid[0];
        if (jid.endsWith("@lid")) {
            try {
                const resolved = await Guru.getJidFromLid(jid);
                if (resolved && !resolved.endsWith("@lid")) jid = resolved;
            } catch (_) {}
        }
        return cleanNumber(jid.split("@")[0]);
    }

    if (args && args[0]) return cleanNumber(args[0]);

    return null;
}

// ─── Anti-concurrence : un seul couplage en cours par numéro ────────────────
const inProgress = new Set();

// Attendre que la session soit enregistrée (creds.registered + me).
function waitForRegistration(sock, state, timeoutMs) {
    return new Promise((resolve) => {
        if (state.creds.registered && state.creds.me) return resolve(true);
        let done = false;
        const timer = setTimeout(() => {
            if (!done) { done = true; sock.ev.off("creds.update", onUpdate); resolve(false); }
        }, timeoutMs);
        const onUpdate = (creds) => {
            if (!done && creds && creds.registered && creds.me) {
                done = true;
                clearTimeout(timer);
                resolve(true);
            }
        };
        sock.ev.on("creds.update", onUpdate);
    });
}

// Attendre que la connexion soit pleinement ouverte (ou timeout).
function waitForOpen(sock, timeoutMs) {
    return new Promise((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
            if (!done) { done = true; sock.ev.off("connection.update", onConn); resolve(); }
        }, timeoutMs);
        const onConn = (update) => {
            if (!done && update.connection === "open") {
                done = true;
                clearTimeout(timer);
                resolve();
            }
        };
        sock.ev.on("connection.update", onConn);
    });
}

// ════════════════════════════════════════════════════════════════════════════
//  .pair — génère un code de couplage pour connecter le bot à un numéro
// ════════════════════════════════════════════════════════════════════════════
gmd(
    {
        pattern: "pair",
        aliases: ["getcode", "paircode", "connect"],
        react: "🔑",
        category: "owner",
        description: "Connecte le bot à un autre numéro via un code de couplage. Usage: .pair <numéro>",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser, botPrefix } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        const targetNumber = await resolveTarget(conText, Guru);

        if (!targetNumber || targetNumber.length < 6 || targetNumber.length > 15) {
            await react("ℹ️");
            return reply(
                `🔑 *PAIR — Connecter le bot à un numéro*\n\n` +
                `Génère un code de couplage : la personne le saisit sur son WhatsApp et sa session est créée.\n\n` +
                `Usage : *${botPrefix}pair <numéro>*\n` +
                `Exemple : *${botPrefix}pair 237681158626*\n\n` +
                `Tu peux aussi répondre à un de ses messages ou le mentionner.`
            );
        }

        if (inProgress.has(targetNumber)) {
            await react("⏳");
            return reply(`⏳ Un couplage pour *+${targetNumber}* est déjà en cours…`);
        }

        if (isRegisteredSession(targetNumber)) {
            await react("✅");
            return reply(`✅ *+${targetNumber}* est déjà connecté au bot.\n\nRetire-le avec *${botPrefix}unpair ${targetNumber}* si besoin.`);
        }

        inProgress.add(targetNumber);
        await react("🔑");

        const finalDir = sessionDir(targetNumber);
        let sock = null;

        try {
            // Départ propre : supprime tout état partiel d'une tentative précédente
            if (fs.existsSync(finalDir)) fs.rmSync(finalDir, { recursive: true, force: true });
            fs.mkdirSync(finalDir, { recursive: true });

            const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: [2, 3000, 1015901307] }));
            // ⚠️ Écriture DIRECTE dans sessions/<numéro> — pas de copie/renommage.
            const { state, saveCreds } = await useMultiFileAuthState(finalDir);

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
            });

            // saveCreds non-fatal : une écriture ne doit jamais faire tomber le bot
            sock.ev.process(async (events) => {
                if (events["creds.update"]) {
                    try { await saveCreds(); } catch (_) {}
                }
            });

            // ── Demander le code (retry/backoff — PAS besoin d'attendre "open") ─
            let code = null;
            for (let attempt = 0; attempt < 6 && !code; attempt++) {
                await sleep(3000 + attempt * 3000);
                try {
                    code = await sock.requestPairingCode(targetNumber);
                } catch (e) {
                    console.log(`[pair] essai ${attempt + 1}/6 : ${e.message || e}`);
                }
            }

            if (!code) {
                throw new Error("Impossible d'obtenir un code. Vérifie que le numéro est bien sur WhatsApp, puis réessaie.");
            }

            const pretty = formatCode(code);
            console.log(`[pair] code généré pour +${targetNumber} : ${pretty}`);
            await react("✅");
            await reply(
                `🔑 *CODE DE COUPLAGE*\n\n` +
                `📱 Numéro : +${targetNumber}\n` +
                `🔑 Code : *${pretty}*\n\n` +
                `1. Ouvre WhatsApp sur le téléphone cible\n` +
                `2. Réglages → Appareils connectés → Connecter un appareil\n` +
                `3. Saisis le code ci-dessus\n\n` +
                `⏳ _Valable ~2-3 minutes. La session sera enregistrée dans sessions/${targetNumber} dès la connexion._`
            );

            // ── Attendre l'enregistrement (le téléphone saisit le code) ────────
            const registered = await waitForRegistration(sock, state, PAIR_TIMEOUT_MS);

            if (!registered) {
                // Timeout : le code n'a pas été saisi → nettoyer l'état partiel
                console.log(`[pair] timeout — code non saisi pour +${targetNumber}`);
                try { sock.end(undefined); } catch (_) {}
                removeSession(targetNumber);
                await react("⏱️");
                return reply(`⏱️ *Code expiré* pour +${targetNumber}.\n\nLa session partielle a été supprimée. Relance *${botPrefix}pair ${targetNumber}* si besoin.`);
            }

            console.log(`[pair] +${targetNumber} enregistré — finalisation…`);

            // ── Finaliser proprement AVANT de fermer le socket ────────────────
            // 1) attendre que la connexion soit "open" (handshake post-enregistrement)
            await waitForOpen(sock, 15000);
            // 2) petite marge pour les écritures de pré-clés / sync
            await sleep(2000);
            // 3) forcer une dernière sauvegarde des credentials à jour
            try { await saveCreds(); } catch (_) {}
            // 4) fermer le socket proprement
            try { sock.end(undefined); } catch (_) {}

            // ── Vérifier que la session est bien complète ─────────────────────
            if (isRegisteredSession(targetNumber)) {
                await react("✅");
                return reply(
                    `✅ *Session créée !*\n\n` +
                    `📱 +${targetNumber} est maintenant connecté au bot.\n` +
                    `👥 Total connecté : *${countRegisteredSessions()}*\n\n` +
                    `_Le bot de ce numéro sera lancé par le gestionnaire pair-run.js._`
                );
            }

            // Session incomplète malgré l'enregistrement → ne pas la garder
            console.warn(`[pair] session incomplète pour +${targetNumber} — suppression`);
            removeSession(targetNumber);
            await react("❌");
            return reply(`❌ Session incomplète pour +${targetNumber}. Réessaie *${botPrefix}pair ${targetNumber}*.`);

        } catch (err) {
            console.error("[pair] error:", err.message);
            await react("❌");
            await reply(`❌ Échec du couplage : ${err.message}`);
            try { fs.rmSync(finalDir, { recursive: true, force: true }); } catch (_) {}
            try { sock?.end(undefined); } catch (_) {}
        } finally {
            inProgress.delete(targetNumber);
        }
    }
);

// ════════════════════════════════════════════════════════════════════════════
//  .unpair — supprime la session d'un utilisateur connecté
// ════════════════════════════════════════════════════════════════════════════
gmd(
    {
        pattern: "unpair",
        aliases: ["removeuser", "deluser", "delsession", "disconnect"],
        react: "🗑️",
        category: "owner",
        description: "Supprime la session d'un utilisateur connecté. Usage: .unpair <numéro>",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser, botPrefix } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        const targetNumber = await resolveTarget(conText, Guru);

        if (!targetNumber || targetNumber.length < 6) {
            await react("ℹ️");
            return reply(`🗑️ *UNPAIR*\n\nUsage : *${botPrefix}unpair <numéro>*\nExemple : *${botPrefix}unpair 237681158626*`);
        }

        if (!fs.existsSync(sessionDir(targetNumber))) {
            await react("⚠️");
            return reply(`⚠️ *+${targetNumber}* n'a pas de session active.`);
        }

        await react("🗑️");
        try {
            removeSession(targetNumber);
            await react("✅");
            return reply(`✅ Session de *+${targetNumber}* supprimée.\n\n👥 Total connecté : *${countRegisteredSessions()}*`);
        } catch (err) {
            console.error("unpair error:", err.message);
            await react("❌");
            return reply(`❌ Échec : ${err.message}`);
        }
    }
);

// ════════════════════════════════════════════════════════════════════════════
//  .users — liste paginée des utilisateurs connectés (20 par page)
// ════════════════════════════════════════════════════════════════════════════
gmd(
    {
        pattern: "users",
        aliases: ["listusers", "paired", "sessions", "connections"],
        react: "👥",
        category: "owner",
        description: "Liste paginée des utilisateurs connectés. Usage: .users [page]",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser, args, botPrefix } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        const all = listSessionNumbers().filter(isRegisteredSession);
        const total = all.length;

        if (total === 0) {
            await react("ℹ️");
            return reply(`👥 Aucun utilisateur connecté pour l'instant.\n\nAjoute avec *${botPrefix}pair <numéro>*`);
        }

        let page = 1;
        const rawPage = parseInt(args && args[0], 10);
        if (!isNaN(rawPage) && rawPage >= 1) page = rawPage;

        const totalPages = Math.ceil(total / USERS_PER_PAGE);
        if (page > totalPages) page = totalPages;

        const start = (page - 1) * USERS_PER_PAGE;
        const slice = all.slice(start, start + USERS_PER_PAGE);

        let msg = `👥 *UTILISATEURS CONNECTÉS*\n`;
        msg += `▢ Total : *${total}*\n`;
        msg += `▢ Page : *${page}/${totalPages}*\n\n`;

        slice.forEach((num, i) => {
            msg += `${start + i + 1}. +${num}\n`;
        });

        msg += `\n_Page suivante : ${botPrefix}users ${page + 1}_`;

        await react("✅");
        return reply(msg);
    }
);

// ════════════════════════════════════════════════════════════════════════════
//  .usercount — nombre total d'utilisateurs connectés
// ════════════════════════════════════════════════════════════════════════════
gmd(
    {
        pattern: "usercount",
        aliases: ["countusers", "totalusers"],
        react: "📊",
        category: "owner",
        description: "Nombre total d'utilisateurs connectés au bot.",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        const total = countRegisteredSessions();
        await react("✅");
        return reply(`📊 *${total}* utilisateur${total > 1 ? "s" : ""} connecté${total > 1 ? "s" : ""} au bot.`);
    }
);
