// ════════════════════════════════════════════════════════════════════════════
//  franck-bot — commande .pair / .unpair
//  Ajoute (ou retire) un utilisateur à la liste autorisée (sudo).
//  Un utilisateur autorisé peut utiliser TOUTES les commandes du bot.
//
//  Usage : .pair <numéro>            ex : .pair 237681158626
//          .pair  (en répondant à un message / en mentionnant quelqu'un)
//          .unpair <numéro>
//  Aliases : pair / adduser / addsudo ·  unpair / removeuser / deluser
// ════════════════════════════════════════════════════════════════════════════

"use strict";

const { gmd } = require("../guru");

// Nettoie un numéro (espaces, +, -, parenthèses, préfixe 00)
function cleanNumber(input) {
    let num = String(input || "").replace(/[\s\-().]/g, "");
    num = num.replace(/[^0-9]/g, "");
    if (num.startsWith("00")) num = num.slice(2);
    return num;
}

// Résout le numéro cible depuis : argument texte, message cité, ou mention.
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

gmd(
    {
        pattern: "pair",
        aliases: ["adduser", "addsudo", "authorize", "grant"],
        react: "👑",
        category: "owner",
        description: "Ajoute un utilisateur pour qu'il puisse utiliser toutes les commandes. Usage: .pair <numéro>",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser, ownerNumber, sender, botPrefix, setSudo, getSudoNumbers } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        const targetNumber = await resolveTarget(conText, Guru);

        if (!targetNumber || targetNumber.length < 6 || targetNumber.length > 15) {
            await react("ℹ️");
            return reply(
                `👑 *PAIR — Ajouter un utilisateur*\n\n` +
                `Un utilisateur ajouté pourra utiliser *toutes* les commandes du bot.\n\n` +
                `Usage : *${botPrefix}pair <numéro>*\n` +
                `Exemple : *${botPrefix}pair 237681158626*\n\n` +
                `Tu peux aussi répondre à un de ses messages ou le mentionner.`
            );
        }

        const owner = cleanNumber(ownerNumber);
        if (targetNumber === owner) {
            await react("ℹ️");
            return reply(`✅ Ce numéro est déjà le *propriétaire* du bot — accès total permanent.`);
        }

        await react("⏳");

        // Vérification (non bloquante) : le numéro est-il sur WhatsApp ?
        try {
            const [check] = await Guru.onWhatsApp(targetNumber);
            if (check && check.exists === false) {
                await react("⚠️");
                return reply(`⚠️ Le numéro *${targetNumber}* ne semble pas enregistré sur WhatsApp.`);
            }
        } catch (_) {}

        const senderNumber = cleanNumber(sender);
        try {
            const added = await setSudo(targetNumber, senderNumber);
            const total = (await getSudoNumbers()).length;

            await react("✅");
            if (added) {
                await reply(
                    `✅ *Utilisateur ajouté !*\n\n` +
                    `📱 Numéro : *+${targetNumber}*\n` +
                    `🔓 Accès : *toutes les commandes*\n` +
                    `👥 Utilisateurs autorisés : *${total}*\n\n` +
                    `Il/elle peut maintenant utiliser toutes les commandes du bot.`
                );
            } else {
                await reply(
                    `⚠️ *+${targetNumber}* est déjà dans la liste autorisée.\n\n👥 Utilisateurs autorisés : *${total}*`
                );
            }
        } catch (error) {
            console.error("pair error:", error);
            await react("❌");
            await reply(`❌ Échec : ${error.message}`);
        }
    }
);

gmd(
    {
        pattern: "unpair",
        aliases: ["removeuser", "deluser", "revoke", "unauthorize"],
        react: "👑",
        category: "owner",
        description: "Retire un utilisateur de la liste autorisée. Usage: .unpair <numéro>",
    },
    async (from, Guru, conText) => {
        const { reply, react, isSuperUser, ownerNumber, sender, botPrefix, delSudo, getSudoNumbers } = conText;

        if (!isSuperUser) {
            await react("❌");
            return reply("❌ *Owner Only Command!*");
        }

        const targetNumber = await resolveTarget(conText, Guru);

        if (!targetNumber || targetNumber.length < 6) {
            await react("ℹ️");
            return reply(
                `👑 *UNPAIR — Retirer un utilisateur*\n\n` +
                `Usage : *${botPrefix}unpair <numéro>*\n` +
                `Exemple : *${botPrefix}unpair 237681158626*`
            );
        }

        const owner = cleanNumber(ownerNumber);
        if (targetNumber === owner) {
            await react("❌");
            return reply(`❌ Le propriétaire ne peut pas être retiré.`);
        }

        await react("⏳");

        const senderNumber = cleanNumber(sender);
        try {
            const result = await delSudo(targetNumber, senderNumber);
            const total = (await getSudoNumbers()).length;

            if (result === "permanent") {
                await react("❌");
                return reply(`❌ Ce numéro est permanent et ne peut pas être retiré.`);
            }
            if (result === "not_owner") {
                await react("❌");
                return reply(`❌ Tu ne peux retirer que les utilisateurs que *tu* as ajoutés.`);
            }
            if (result === true) {
                await react("✅");
                return reply(`✅ *+${targetNumber}* retiré.\n\n👥 Utilisateurs autorisés : *${total}*`);
            }
            await react("⚠️");
            return reply(`⚠️ *+${targetNumber}* n'est pas dans la liste autorisée.`);
        } catch (error) {
            console.error("unpair error:", error);
            await react("❌");
            await reply(`❌ Échec : ${error.message}`);
        }
    }
);
