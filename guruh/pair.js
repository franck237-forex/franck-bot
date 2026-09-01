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
    DisconnectReason,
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

// Crée un socket de couplage avec une session multi-fichiers donnée.
async function buildPairSocket(authDir) {
    const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: [2, 3000, 1015901307] }));
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    const sock = makeWASocket({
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

    return { sock, state, saveCreds };
}

// Demande un code de couplage (retry/backoff — PAS besoin d'attendre "open").
async function requestCode(sock, number, attempts = 6) {
    for (let attempt = 0; attempt < attempts; attempt++) {
        await sleep(3000 + attempt * 3000);
        try {
            const code = await sock.requestPairingCode(number);
            if (code) return code;
        } catch (e) {
            console.log(`[pair] essai ${attempt + 1}/${attempts} : ${e.message || e}`);
        }
    }
    return null;
}

// ════════════════════════════════════════════════════════════════════════════
//  COUPLAGE COMPLET (corrigé) — suit le flux réel du protocole :
//
//    1. code de couplage généré
//    2. téléphone saisit le code → pair-success (creds.registered = true)
//    3. le serveur ferme avec 515 (restartRequired) = signal "reconnecte-toi"
//    4. ⚠️ OBLIGATOIRE : reconnexion avec les creds sauvegardés
//    5. connection "open" sur la 2e connexion = lien TERMINÉ
//
//  Sans l'étape 4, le téléphone affiche "impossible de lier l'appareil"
//  même si la session a été enregistrée côté serveur.
// ════════════════════════════════════════════════════════════════════════════
async function pairNumber(number, authDir, timeoutMs, onCode) {
    // ── Étape 1 : socket initial + code de couplage ─────────────────────────
    const { sock, saveCreds } = await buildPairSocket(authDir);

    const code = await requestCode(sock, number);
    if (!code) {
        try { sock.end(undefined); } catch (_) {}
        return { ok: false, error: "Impossible d'obtenir un code de couplage." };
    }

    // ── Informer l'utilisateur IMMÉDIATEMENT (avant d'attendre le téléphone) ─
    if (typeof onCode === "function") {
        try { await onCode(code); } catch (_) {}
    }

    // ── Étape 2 : attendre pair-success (registered) puis 515 restart ─────
    const firstPhase = await new Promise((resolve) => {
        let settled = false;
        const finish = (r) => { if (!settled) { settled = true; resolve(r); } };

        const timer = setTimeout(() => finish({ phase: "timeout" }), timeoutMs);

        sock.ev.on("connection.update", (u) => {
            if (u.connection === "close") {
                const status = u.lastDisconnect?.error?.output?.statusCode;
                if (status === DisconnectReason.restartRequired || status === 515) {
                    clearTimeout(timer);
                    finish({ phase: "restart" });
                } else if (status === DisconnectReason.loggedOut || status === 401) {
                    clearTimeout(timer);
                    finish({ phase: "loggedOut" });
                }
            } else if (u.connection === "open") {
                // (cas rare : déjà ouvert sans 515 — on considère le lien ok)
                clearTimeout(timer);
                finish({ phase: "open" });
            }
        });
    });

    if (firstPhase.phase === "timeout") {
        try { sock.end(undefined); } catch (_) {}
        return { ok: false, error: "timeout" };
    }
    if (firstPhase.phase === "loggedOut") {
        try { sock.end(undefined); } catch (_) {}
        return { ok: false, error: "Le code a été refusé (session invalide)." };
    }

    try { sock.end(undefined); } catch (_) {}
    await sleep(1000);

    // ── Étape 3 : RECONNEXION obligatoire pour finaliser le lien ───────────
    const { sock: sock2, saveCreds: saveCreds2 } = await buildPairSocket(authDir);
    try { await saveCreds2(); } catch (_) {}

    const finalOpen = await new Promise((resolve) => {
        let settled = false;
        const finish = (r) => { if (!settled) { settled = true; resolve(r); } };

        const timer = setTimeout(() => finish(false), 30_000);

        sock2.ev.on("connection.update", (u) => {
            if (u.connection === "open") {
                clearTimeout(timer);
                finish(true);
            } else if (u.connection === "close") {
                const status = u.lastDisconnect?.error?.output?.statusCode;
                if (status === DisconnectReason.loggedOut || status === 401) {
                    clearTimeout(timer);
                    finish(false);
                }
                // restartRequired / autres : laisser retenter (boucle interne baileys)
            }
        });
    });

    // Attendre que la session soit réellement enregistrée
    for (let i = 0; i < 10; i++) {
        if (isRegisteredSession(number)) break;
        await sleep(1000);
    }

    try { sock2.end(undefined); } catch (_) {}

    return { ok: finalOpen, code };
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

        try {
            // Départ propre : supprime tout état partiel d'une tentative précédente
            if (fs.existsSync(finalDir)) fs.rmSync(finalDir, { recursive: true, force: true });
            fs.mkdirSync(finalDir, { recursive: true });

            // ⚠️ Écriture DIRECTE dans sessions/<numéro> — pas de copie/renommage.
            const result = await pairNumber(targetNumber, finalDir, PAIR_TIMEOUT_MS, async (code) => {
                const pretty = formatCode(code);
                console.log(`[pair] code généré pour +${targetNumber} : ${pretty}`);
                await react("🔑");
                await reply(
                    `🔑 *CODE DE COUPLAGE*\n\n` +
                    `📱 Numéro : +${targetNumber}\n` +
                    `🔑 Code : *${pretty}*\n\n` +
                    `1. Ouvre WhatsApp sur le téléphone cible\n` +
                    `2. Réglages → Appareils connectés → Connecter un appareil\n` +
                    `3. Saisis le code ci-dessus\n\n` +
                    `⏳ _Valable ~2-3 minutes. Le bot confirmera dès que le lien est terminé._`
                );
            });

            // ── Analyse du résultat ───────────────────────────────────────────
            if (result.ok === true) {
                await react("✅");
                return reply(
                    `✅ *Session créée !*\n\n` +
                    `📱 +${targetNumber} est maintenant connecté au bot.\n` +
                    `👥 Total connecté : *${countRegisteredSessions()}*\n\n` +
                    `_Le bot de ce numéro sera lancé par le gestionnaire pair-run.js._`
                );
            }

            if (result.error === "timeout") {
                console.log(`[pair] timeout — code non saisi pour +${targetNumber}`);
                removeSession(targetNumber);
                await react("⏱️");
                return reply(`⏱️ *Code expiré* pour +${targetNumber}.\n\nLa session partielle a été supprimée. Relance *${botPrefix}pair ${targetNumber}* si besoin.`);
            }

            // Échec (code refusé, session invalide, ou reconnexion impossible)
            console.warn(`[pair] échec pour +${targetNumber} : ${result.error}`);
            removeSession(targetNumber);
            await react("❌");
            return reply(`❌ Échec du couplage pour +${targetNumber} : ${result.error}\n\nRéessaie *${botPrefix}pair ${targetNumber}*.`);

        } catch (err) {
            console.error("[pair] error:", err.message);
            await react("❌");
            await reply(`❌ Échec du couplage : ${err.message}`);
            try { fs.rmSync(finalDir, { recursive: true, force: true }); } catch (_) {}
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
