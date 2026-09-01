// ════════════════════════════════════════════════════════════
//  franck-bot — broadcast commands
//  (WhatsApp channel management removed: no channels/auto-follow)
// ════════════════════════════════════════════════════════════

const { gmd } = require("../guru");

// ─────────────────────────────────────────────────────────────
//  BROADCAST — send a message to all groups the bot is in
// ─────────────────────────────────────────────────────────────
gmd(
  {
    pattern: "broadcast",
    aliases: ["bc", "sendall", "groupbroadcast"],
    react: "📣",
    category: "owner",
    description: "Broadcast a message to all groups. Usage: .broadcast <message>",
  },
  async (from, Guru, conText) => {
    const { reply, react, isSuperUser, q, botFooter, quoted } = conText;
    if (!isSuperUser) {
      await react("❌");
      return reply("❌ Owner Only Command!");
    }
    if (!q && !quoted) return reply("❌ Provide a message to broadcast!\nExample: `.broadcast Hello everyone! 👋`");

    await react("📣");
    const text = q || "";

    try {
      const groups = await Guru.groupFetchAllParticipating();
      const groupJids = Object.keys(groups);
      if (!groupJids.length) return reply("⚠️ Bot is not in any groups!");

      await reply(`📣 *Broadcasting to ${groupJids.length} groups...*\n\n⏳ _Please wait_`);

      let success = 0;
      let failed = 0;

      for (const jid of groupJids) {
        try {
          if (quoted) {
            await Guru.sendMessage(jid, { forward: quoted }, { quoted: null });
            if (text) await Guru.sendMessage(jid, { text });
          } else {
            await Guru.sendMessage(jid, { text });
          }
          success++;
          await new Promise(r => setTimeout(r, 500));
        } catch (_) {
          failed++;
        }
      }

      await react("✅");
      await reply(
        `📣 *Broadcast Complete!*\n\n✅ Delivered: ${success}\n❌ Failed: ${failed}\n📊 Total: ${groupJids.length}\n\n> _${botFooter}_`
      );
    } catch (err) {
      await react("❌");
      await reply(`❌ Broadcast error: ${err.message}`);
    }
  }
);

// ─────────────────────────────────────────────────────────────
//  BROADCASTDM — broadcast a message/media to all DM contacts
// ─────────────────────────────────────────────────────────────
gmd(
  {
    pattern: "broadcastdm",
    aliases: ["bcdm", "dmall", "dmbroadcast"],
    react: "📨",
    category: "owner",
    description: "Broadcast a message/media to saved DM contacts. Usage: .broadcastdm <message> or quote media",
  },
  async (from, Guru, conText) => {
    const { reply, react, isSuperUser, q, botFooter, quoted } = conText;
    if (!isSuperUser) {
      await react("❌");
      return reply("❌ Owner Only Command!");
    }
    if (!q && !quoted) return reply("❌ Provide a message or quote media!\nExample: `.broadcastdm Hey! 👋`");

    await react("📨");
    const text = q || "";

    try {
      const chats = await Guru.groupFetchAllParticipating();
      const groupJids = new Set(Object.keys(chats));

      const contacts = Guru.store?.contacts || {};
      const dmJids = Object.keys(contacts).filter(
        j => j.endsWith("@s.whatsapp.net") && !groupJids.has(j)
      );

      if (!dmJids.length) return reply("⚠️ No DM contacts found in store.");

      await reply(`📨 *Broadcasting to ${dmJids.length} DM contacts...*\n\n⏳ _Please wait_`);

      let success = 0;
      let failed = 0;
      for (const jid of dmJids) {
        try {
          if (quoted) {
            await Guru.sendMessage(jid, { forward: quoted }, { quoted: null });
            if (text) await Guru.sendMessage(jid, { text });
          } else {
            await Guru.sendMessage(jid, { text });
          }
          success++;
          await new Promise(r => setTimeout(r, 800));
        } catch (_) {
          failed++;
        }
      }

      await react("✅");
      await reply(
        `📨 *DM Broadcast Complete!*\n\n✅ Sent: ${success}\n❌ Failed: ${failed}\n📊 Total: ${dmJids.length}\n\n> _${botFooter}_`
      );
    } catch (err) {
      await react("❌");
      await reply(`❌ Error: ${err.message}`);
    }
  }
);

// ─────────────────────────────────────────────────────────────
//  BROADCASTALL — broadcast to ALL groups + DM contacts
// ─────────────────────────────────────────────────────────────
gmd(
  {
    pattern: "broadcastall",
    aliases: ["bcall", "sendeveryone", "massbroadcast"],
    react: "📢",
    category: "owner",
    description: "Broadcast a message to ALL groups and DM contacts. Usage: .broadcastall <message> or quote media",
  },
  async (from, Guru, conText) => {
    const { reply, react, isSuperUser, q, botFooter, quoted } = conText;
    if (!isSuperUser) {
      await react("❌");
      return reply("❌ Owner Only Command!");
    }
    if (!q && !quoted) return reply(
      "❌ Provide a message or quote media!\n\nExample: `.broadcastall 🔥 Bot update coming soon!`\n\n⚠️ _This sends to every group AND every DM contact — use carefully!_"
    );

    await react("📢");
    const text = q || "";

    try {
      const groupsMap  = await Guru.groupFetchAllParticipating();
      const groupJids  = Object.keys(groupsMap);

      const groupSet   = new Set(groupJids);
      const contacts   = Guru.store?.contacts || {};
      const dmJids     = Object.keys(contacts).filter(
        j => j.endsWith("@s.whatsapp.net") && !groupSet.has(j)
      );

      const totalTargets = groupJids.length + dmJids.length;
      if (!totalTargets) return reply("⚠️ No groups or contacts found!");

      await reply(
        `📢 *Mass Broadcast Starting...*\n\n👥 Groups : ${groupJids.length}\n💬 DMs    : ${dmJids.length}\n📊 Total  : ${totalTargets}\n\n⏳ _Please wait..._`
      );

      let gSuccess = 0, gFailed = 0;
      let dSuccess = 0, dFailed = 0;

      for (const jid of groupJids) {
        try {
          if (quoted) {
            await Guru.sendMessage(jid, { forward: quoted }, { quoted: null });
            if (text) await Guru.sendMessage(jid, { text });
          } else {
            await Guru.sendMessage(jid, { text });
          }
          gSuccess++;
          await new Promise(r => setTimeout(r, 500));
        } catch (_) {
          gFailed++;
        }
      }

      for (const jid of dmJids) {
        try {
          if (quoted) {
            await Guru.sendMessage(jid, { forward: quoted }, { quoted: null });
            if (text) await Guru.sendMessage(jid, { text });
          } else {
            await Guru.sendMessage(jid, { text });
          }
          dSuccess++;
          await new Promise(r => setTimeout(r, 800));
        } catch (_) {
          dFailed++;
        }
      }

      await react("✅");
      await reply(
        `📢 *Mass Broadcast Complete!*\n\n👥 *Groups*\n   ✅ Delivered : ${gSuccess}\n   ❌ Failed    : ${gFailed}\n\n💬 *DMs*\n   ✅ Delivered : ${dSuccess}\n   ❌ Failed    : ${dFailed}\n\n📊 *Total Reached : ${gSuccess + dSuccess} / ${totalTargets}*\n\n> _${botFooter}_`
      );
    } catch (err) {
      await react("❌");
      await reply(`❌ Broadcast error: ${err.message}`);
    }
  }
);
