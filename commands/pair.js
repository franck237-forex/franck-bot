'use strict';

/**
 * .pair — add a new user bot with its own session folder (multi-session).
 *
 * The owner (or a sudo) runs `.pair <numero>` from the MAIN bot. A fresh
 * Baileys auth state is created in ./sessions/<numero>/ and a pairing code is
 * generated locally (no external API). Once the user links the code in their
 * WhatsApp app, the bot auto-spawns a child process for that number.
 *
 * Related owner commands (see main.js):
 *   .sessions         — list all sessions
 *   .restartsession N — restart a session
 *   .removesession N  — stop + delete a session
 */

const pino = require('pino');
const NodeCache = require('node-cache');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  DisconnectReason,
} = require('@whiskeysockets/baileys');

const sessionManager = require('../lib/sessionManager');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const PAIR_TIMEOUT_MS = parseInt(process.env.PAIR_TIMEOUT_MS || '180000', 10); // 3 min

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Wait until the socket reaches a usable connection state ('connecting' or
// 'open'). For a fresh (unregistered) account, the socket stays in
// 'connecting' while waiting for the user to pair.
function waitForConnection(sock, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      sock.ev.off('connection.update', onUpdate);
    };
    const onUpdate = ({ connection, lastDisconnect }) => {
      if (connection === 'connecting' || connection === 'open') {
        cleanup();
        resolve();
      } else if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        cleanup();
        reject(new Error(`Connexion fermée (${code || lastDisconnect?.error || 'inconnu'})`));
      }
    };
    timer = setTimeout(() => {
      cleanup();
      reject(new Error('Délai de connexion WhatsApp dépassé (réseau ?)'));
    }, timeoutMs);
    sock.ev.on('connection.update', onUpdate);
  });
}

function formatCode(code) {
  const clean = String(code || '').replace(/[^0-9a-zA-Z]/g, '');
  return clean.replace(/(.{4})/g, '$1-').trim().replace(/-$/, '');
}

async function isAllowed(message, sock, chatId) {
  if (message.key.fromMe) return true;
  const senderId = message.key.participant || message.key.remoteJid;
  return isOwnerOrSudo(senderId, sock, chatId);
}

async function pairCommand(sock, chatId, message, q) {
  if (!(await isAllowed(message, sock, chatId))) {
    return sock.sendMessage(chatId, { text: '🔒 Cette commande est réservée au propriétaire ou aux sudo.' }, { quoted: message });
  }

  const number = (q || '').replace(/[^0-9]/g, '');
  if (!number || number.length < 7 || number.length > 15) {
    return sock.sendMessage(chatId, {
      text: '📲 *Usage :* .pair <numéro international>\n\nExemple : .pair 2376XXXXXXX\n\nColle le numéro SANS le « + » ni espaces.',
    }, { quoted: message });
  }

  // Capacity check
  const cap = sessionManager.capacity();
  if (!sessionManager.canAdd()) {
    return sock.sendMessage(chatId, { text: `⚠️ Limite atteinte : ${cap.running}/${cap.max} sessions actives.` }, { quoted: message });
  }

  // Already running?
  if (sessionManager.isRunning(number)) {
    return sock.sendMessage(chatId, {
      text: `✅ La session +${number} est déjà *active*.\n\nUtilise *.restartsession ${number}* pour la relancer, ou *.sessions* pour la liste.`,
    }, { quoted: message });
  }

  // Number must exist on WhatsApp
  let registered = false;
  try {
    const [res] = await sock.onWhatsApp(`${number}@s.whatsapp.net`);
    registered = !!(res && res.exists);
  } catch {}

  if (!registered) {
    return sock.sendMessage(chatId, { text: `❌ Le numéro +${number} n'est pas enregistré sur WhatsApp.` }, { quoted: message });
  }

  await sock.sendMessage(chatId, { text: `⏳ Génération du code de couplage pour +${number}…` }, { quoted: message });

  // Register the session slot first
  sessionManager.add(number, { active: true, status: 'pairing' });

  let tempSocket = null;
  try {
    const { state, saveCreds } = await useMultiFileAuthState(sessionManager.sessionDir(number));
    const { version } = await fetchLatestBaileysVersion();

    tempSocket = makeWASocket({
      version,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Ubuntu', 'Chrome', '20.0.04'],
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'fatal' }).child({ level: 'fatal' })),
      },
      msgRetryCounterCache: new NodeCache(),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });

    let code;
    try {
      // Wait for the socket to establish its connection before requesting a
      // pairing code — calling requestPairingCode too early always fails.
      await waitForConnection(tempSocket);
      await sleep(2500);

      let lastErr;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          code = await tempSocket.requestPairingCode(number);
          if (code) break;
        } catch (e) {
          lastErr = e;
          console.error(`[pair] requestPairingCode attempt ${attempt + 1} failed:`, e.message || e);
          await sleep(1500);
        }
      }
    } catch (e) {
      throw new Error(`Impossible de générer le code (${e.message || e}). Réessaie dans un instant.`);
    }

    if (!code) {
      throw new Error('Impossible de générer le code. Le serveur WhatsApp n\'a pas répondu. Réessaie dans un instant.');
    }

    const pretty = formatCode(code);
    await sock.sendMessage(chatId, {
      text: `🔑 *Code de couplage* pour +${number}\n\n\`\`\`${pretty}\`\`\`\n\n1️⃣ Ouvre WhatsApp sur le téléphone de ce numéro\n2️⃣ Réglages → Appareils connectés → *Connecter un appareil*\n3️⃣ Saisis le code ci-dessus\n\n⏱️ Le code expire dans 3 minutes.`,
    }, { quoted: message });

    // Wait until the account registers (creds.registered becomes true) or times out / logs out.
    const outcome = await new Promise((resolve) => {
      let settled = false;
      const finish = (r) => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
      const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), PAIR_TIMEOUT_MS);

      tempSocket.ev.on('creds.update', () => {
        try { saveCreds(); } catch {}
        const isReg = state.creds && state.creds.registered;
        const sockReg = tempSocket.authState && tempSocket.authState.creds && tempSocket.authState.creds.registered;
        if (isReg || sockReg) {
          finish({ ok: true });
        }
      });

      tempSocket.ev.on('connection.update', (u) => {
        const statusCode = u.lastDisconnect?.error?.output?.statusCode;
        if (u.connection === 'close' && (statusCode === DisconnectReason.loggedOut || statusCode === 401)) {
          finish({ ok: false, reason: 'loggedOut' });
        }
      });
    });

    try { tempSocket.end(new Error('pairing done')); } catch {}

    if (outcome.ok) {
      sessionManager.update(number, { status: 'ready', active: true });
      try {
        const spawnRes = sessionManager.spawn(number);
        if (spawnRes.spawned) {
          await sock.sendMessage(chatId, {
            text: `🎉 *Bot connecté !*\n\n+${number} est maintenant actif avec sa propre session.\n\n• Session : sessions/${number}/\n• PID : ${spawnRes.pid}\n\nIl recevra un message de confirmation automatiquement.`,
          }, { quoted: message });
        } else {
          await sock.sendMessage(chatId, { text: `✅ Session +${number} prête (déjà en cours).` }, { quoted: message });
        }
      } catch (e) {
        await sock.sendMessage(chatId, { text: `⚠️ Compte lié, mais le lancement a échoué : ${e.message}. Fais *.restartsession ${number}*.` }, { quoted: message });
      }
    } else if (outcome.reason === 'timeout') {
      sessionManager.update(number, { status: 'timeout', active: false });
      await sock.sendMessage(chatId, { text: `⌛ Code expiré pour +${number}. Relance *.pair ${number}* pour obtenir un nouveau code.` }, { quoted: message });
    } else {
      sessionManager.update(number, { status: 'failed', active: false });
      await sock.sendMessage(chatId, { text: `❌ Couplage annulé pour +${number}. Relance *.pair ${number}*.` }, { quoted: message });
    }
  } catch (e) {
    sessionManager.update(number, { status: 'error', active: false, error: String(e.message || e) });
    try { if (tempSocket) tempSocket.end(new Error('error')); } catch {}
    await sock.sendMessage(chatId, { text: `❌ *Erreur :* ${e.message || e}` }, { quoted: message });
  }
}

async function sessionsCommand(sock, chatId, message) {
  if (!(await isAllowed(message, sock, chatId))) {
    return sock.sendMessage(chatId, { text: '🔒 Réservé au propriétaire.' }, { quoted: message });
  }
  const sessions = sessionManager.list();
  const cap = sessionManager.capacity();
  if (sessions.length === 0) {
    return sock.sendMessage(chatId, { text: `Aucune session enregistrée.\n\nUtilise *.pair <numero>* pour en ajouter une.\nCapacité : ${cap.running}/${cap.max}` }, { quoted: message });
  }
  const lines = sessions.map((s) => {
    const state = s.running ? '🟢 actif' : (s.status === 'pairing' ? '🟡 pairing' : '🔴 arrêté');
    return `• +${s.number} — ${state}${s.pid ? ` (pid ${s.pid})` : ''}`;
  });
  await sock.sendMessage(chatId, {
    text: `📦 *Sessions (${cap.running}/${cap.max} actives)*\n\n${lines.join('\n')}\n\n*.restartsession N* | *.removesession N*`,
  }, { quoted: message });
}

async function restartSessionCommand(sock, chatId, message, q) {
  if (!(await isAllowed(message, sock, chatId))) {
    return sock.sendMessage(chatId, { text: '🔒 Réservé au propriétaire.' }, { quoted: message });
  }
  const number = (q || '').replace(/[^0-9]/g, '');
  if (!number) return sock.sendMessage(chatId, { text: '📲 Usage : .restartsession <numero>' }, { quoted: message });
  sessionManager.stop(number);
  sessionManager.update(number, { active: true });
  try {
    const res = sessionManager.spawn(number);
    await sock.sendMessage(chatId, { text: `🔄 Session +${number} relancée (pid ${res.pid}).` }, { quoted: message });
  } catch (e) {
    await sock.sendMessage(chatId, { text: `❌ ${e.message}` }, { quoted: message });
  }
}

async function removeSessionCommand(sock, chatId, message, q) {
  if (!(await isAllowed(message, sock, chatId))) {
    return sock.sendMessage(chatId, { text: '🔒 Réservé au propriétaire.' }, { quoted: message });
  }
  const number = (q || '').replace(/[^0-9]/g, '');
  if (!number) return sock.sendMessage(chatId, { text: '📲 Usage : .removesession <numero>' }, { quoted: message });
  if (!sessionManager.exists(number)) {
    return sock.sendMessage(chatId, { text: `Aucune session +${number}.` }, { quoted: message });
  }
  sessionManager.remove(number);
  await sock.sendMessage(chatId, { text: `🗑️ Session +${number} supprimée (dossier + processus).` }, { quoted: message });
}

async function removeAllSessionsCommand(sock, chatId, message, q) {
  if (!(await isAllowed(message, sock, chatId))) {
    return sock.sendMessage(chatId, { text: '🔒 Réservé au propriétaire.' }, { quoted: message });
  }
  const confirmWord = (q || '').trim().toLowerCase();
  if (confirmWord !== 'confirmer') {
    return sock.sendMessage(chatId, {
      text: '⚠️ *Suppression de TOUTES les sessions*\n\nCette action va arrêter et supprimer **toutes** les sessions (processus + dossiers + credentials). Elle est irréversible.\n\nPour confirmer, tape :\n`.removesessions confirmer`',
    }, { quoted: message });
  }
  const before = sessionManager.list();
  if (before.length === 0) {
    return sock.sendMessage(chatId, { text: 'Aucune session à supprimer.' }, { quoted: message });
  }
  sessionManager.removeAll();
  await sock.sendMessage(chatId, {
    text: `🧹 *${before.length} session(s) supprimée(s)*\n\nTous les processus ont été arrêtés et les dossiers sessions/<numero>/ ont été supprimés.\n\nLe bot principal (${settings.ownerNumber}) n'est pas affecté.`,
  }, { quoted: message });
}

module.exports = {
  pairCommand,
  sessionsCommand,
  restartSessionCommand,
  removeSessionCommand,
  removeAllSessionsCommand,
};
