// ════════════════════════════════════════════════════════════════════════════
//  franck-bot — ANTI-FLOOD GUARD (real detection)
//  Détecte un membre de groupe qui envoie trop de messages en 10 s et agit.
//  Réglages : ANTIFLOOD (on/off) · FLOOD_COUNT (limite) · FLOOD_ACTION (warn|kick)
// ════════════════════════════════════════════════════════════════════════════

"use strict";

const { getAllSettings } = require("./database/settings");
const { getSudoNumbers } = require("./database/sudo");

const FLOOD_WINDOW_MS = 10000; // 10 secondes
const floodMap = new Map();    // `${groupJid}|${sender}` → { count, windowStart, acted }

// ─── Nettoyage périodique de la mémoire ─────────────────────────────────────
const cleanup = () => {
    const now = Date.now();
    for (const [key, rec] of floodMap) {
        if (now - rec.windowStart > FLOOD_WINDOW_MS * 2) floodMap.delete(key);
    }
};

// ─── Action en cas de flood ─────────────────────────────────────────────────
async function applyFloodAction(Guru, groupJid, sender, action, limit) {
    const num = sender.split("@")[0];

    // Ne jamais agir sur un sudo
    try {
        const sudo = (await getSudoNumbers()) || [];
        if (sudo.includes(num)) return;
    } catch (_) {}

    // Ne jamais agir sur un admin du groupe
    try {
        const meta = await Guru.groupMetadata(groupJid);
        const admins = (meta.participants || [])
            .filter((p) => p.admin)
            .map((p) => (p.id || "").split("@")[0]);
        if (admins.includes(num)) return;
    } catch (_) {}

    if (action === "kick" || action === "remove") {
        try {
            await Guru.groupParticipantsUpdate(groupJid, [sender], "remove");
            await Guru.sendMessage(groupJid, {
                text: `🛡️ *Anti-flood* : @${num} a été retiré(e) pour avoir envoyé plus de ${limit} messages en 10 s.`,
                mentions: [sender],
            }).catch(() => {});
        } catch (_) {
            await Guru.sendMessage(groupJid, {
                text: `⚠️ *Anti-flood* : @${num}, arrête de flooder (limite : ${limit} msgs / 10 s) !`,
                mentions: [sender],
            }).catch(() => {});
        }
    } else {
        await Guru.sendMessage(groupJid, {
            text: `⚠️ *Anti-flood* : @${num}, ralentis ! (limite : ${limit} messages / 10 s)`,
            mentions: [sender],
        }).catch(() => {});
    }
}

// ─── Détection du flood ─────────────────────────────────────────────────────
function setupAntiFlood(Guru) {
    Guru.ev.on("messages.upsert", async ({ messages }) => {
        if (!Array.isArray(messages)) return;

        let settings;
        try {
            settings = await getAllSettings();
        } catch (_) {
            return;
        }
        if (settings.ANTIFLOOD !== "true") return;

        const limit = parseInt(settings.FLOOD_COUNT || "7", 10) || 7;
        const action = (settings.FLOOD_ACTION || "warn").toLowerCase();

        for (const message of messages) {
            const from = message?.key?.remoteJid;
            if (!from || !from.endsWith("@g.us")) continue;
            if (message.key.fromMe) continue;

            const sender = message.key.participant || message.participant;
            if (!sender || sender.endsWith("@g.us")) continue;

            const key = `${from}|${sender}`;
            const now = Date.now();
            let rec = floodMap.get(key);
            if (!rec || now - rec.windowStart > FLOOD_WINDOW_MS) {
                rec = { count: 0, windowStart: now, acted: false };
                floodMap.set(key, rec);
            }
            rec.count++;
            if (rec.acted || rec.count <= limit) continue;
            rec.acted = true;

            await applyFloodAction(Guru, from, sender, action, limit);
        }
    });

    setInterval(cleanup, 60000).unref?.();
}

module.exports = { setupAntiFlood };
