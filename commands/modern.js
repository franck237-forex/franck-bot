'use strict';

const path = require('path');
const axios = require('axios');
const cheerio = require('cheerio');
const { validatePublicUrl } = require('../lib/urlSafety');
const registry = require('../lib/commandRegistry');
const catalog = require('../lib/commandCatalog');
const database = require('../lib/database');
const runtime = require('../lib/runtime');
const commandManager = require('../lib/commandManager');
const aiService = require('../lib/aiService');
const { calculate } = require('../lib/calculator');

const timezone = process.env.BOT_TIMEZONE || 'Africa/Douala';
const quote = message => ({ quoted: message });
const reply = (sock, chatId, message, text) => sock.sendMessage(chatId, { text: String(text).slice(0, 3900) }, quote(message));
const bytes = value => {
  const units = ['o','Ko','Mo','Go','To'];
  let amount = Number(value) || 0;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
  return `${amount.toFixed(unit ? 1 : 0)} ${units[unit]}`;
};
const duration = seconds => {
  const d = Math.floor(seconds / 86400); const h = Math.floor((seconds % 86400) / 3600); const m = Math.floor((seconds % 3600) / 60);
  return [d && `${d}j`, h && `${h}h`, m && `${m}min`, !d && !h && `${Math.floor(seconds % 60)}s`].filter(Boolean).join(' ');
};
const dateFr = value => new Date(value).toLocaleString('fr-FR', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' });

function parseReminder(input) {
  const text = String(input || '').trim();
  let due;
  let reminderText;
  let match = text.match(/^(\d+)\s*(s|sec|m|min|h|j|jour|jours)\s+(.+)$/i);
  if (match) {
    const multipliers = { s: 1000, sec: 1000, m: 60000, min: 60000, h: 3600000, j: 86400000, jour: 86400000, jours: 86400000 };
    due = new Date(Date.now() + Number(match[1]) * multipliers[match[2].toLowerCase()]);
    reminderText = match[3];
  } else if ((match = text.match(/^demain\s+(\d{1,2}):(\d{2})\s+(.+)$/i))) {
    const local = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: timezone });
    due = new Date(`${local}T${match[1].padStart(2, '0')}:${match[2]}:00+01:00`);
    reminderText = match[3];
  } else if ((match = text.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})\s*\|\s*(.+)$/))) {
    due = new Date(`${match[1]}T${match[2]}:00+01:00`);
    reminderText = match[3];
  } else {
    throw new Error('Format : .rappel 10m boire de l’eau\nOu : .rappel demain 14:30 appeler Paul\nOu : .rappel 2026-08-20 09:00 | rendez-vous');
  }
  const delay = due.getTime() - Date.now();
  if (!Number.isFinite(delay) || delay < 5000) throw new Error('Le rappel doit être programmé au moins 5 secondes dans le futur.');
  if (delay > 366 * 86400000) throw new Error('Le rappel ne peut pas dépasser un an.');
  return { due, reminderText };
}

registry.register({
  name: 'health', aliases: ['sante','statusbot','disk','memory'], category: 'Système', usage: '.health',
  description: 'Affiche la santé, la mémoire et la connexion du bot.',
  async execute({ sock, chatId, message }) {
    const s = runtime.getPublicState();
    const status = s.connection === 'open' ? '🟢 connecté' : s.connection === 'connecting' ? '🟠 connexion' : '🔴 hors ligne';
    await reply(sock, chatId, message,
      `🩺 *Santé de ${s.botName}*\n\nWhatsApp : ${status}\nDurée : ${duration(s.uptimeSeconds)}\n` +
      `Mémoire : ${bytes(s.memory.rss)} RSS / ${bytes(s.memory.heapUsed)} heap\n` +
      `Disque : ${bytes(s.disk.used)} / ${bytes(s.disk.total)} (${s.disk.usedPercent} %)\n` +
      `Commandes : ${s.commandsProcessed} — Erreurs : ${s.commandErrors}\n` +
      `Messages : ${s.messagesProcessed}\nNode : ${s.node}\nVersion bot : ${s.version}`);
  }
});

registry.register({
  name: 'searchcmd', aliases: ['cherchecmd','commandes'], category: 'Aide', usage: '.searchcmd <mot>',
  description: 'Recherche une commande ou une catégorie.',
  async execute({ sock, chatId, message, argsText }) {
    if (!argsText) throw new Error('Exemple : .searchcmd météo');
    const matches = catalog.searchCommands(argsText, 20);
    const lines = matches.map(item => `${item.enabled ? '•' : '⛔'} *.${item.name}* — ${item.description}`);
    await reply(sock, chatId, message, matches.length ? `🔎 *Commandes trouvées*\n\n${lines.join('\n')}` : `Aucune commande trouvée pour “${argsText}”.`);
  }
});

registry.register({
  name: 'cmdhelp', aliases: ['aidecmd'], category: 'Aide', usage: '.cmdhelp <commande>',
  description: 'Affiche la fiche détaillée d’une commande.',
  async execute({ sock, chatId, message, argsText }) {
    const item = catalog.searchCommands(argsText, 50).find(x => x.name === argsText.replace(/^\./, '').toLowerCase()) || catalog.searchCommands(argsText, 1)[0];
    if (!item) throw new Error('Commande introuvable. Utilise .searchcmd <mot>.');
    const permissions = [item.ownerOnly && 'propriétaire', item.adminOnly && 'administrateur', item.groupOnly && 'groupe', item.privateOnly && 'discussion privée'].filter(Boolean).join(', ') || 'tout le monde';
    await reply(sock, chatId, message, `📘 *.${item.name}*\n\n${item.description}\nUsage : ${item.usage}\nCatégorie : ${item.category}\nAccès : ${permissions}\nÉtat : ${item.enabled ? '✅ activée' : '⛔ désactivée'}`);
  }
});

registry.register({
  name: 'stats', aliases: ['botstats'], category: 'Système', usage: '.stats', description: 'Affiche les commandes les plus utilisées.',
  async execute({ sock, chatId, message }) {
    const stats = database.listCommandStats(10);
    const lines = stats.map((row, index) => `${index + 1}. *.${row.command}* — ${row.total_count} utilisation(s), ${row.error_count} erreur(s)`);
    await reply(sock, chatId, message, `📊 *Statistiques des commandes*\n\n${lines.join('\n') || 'Aucune donnée pour le moment.'}`);
  }
});

registry.register({
  name: 'dashboard', aliases: ['panel'], category: 'Propriétaire', ownerOnly: true, usage: '.dashboard',
  description: 'Affiche les informations d’accès au tableau de bord.',
  async execute({ sock, chatId, message }) {
    const enabled = process.env.DASHBOARD_ENABLED !== 'false';
    const configured = Boolean(process.env.DASHBOARD_PASSWORD);
    const url = process.env.DASHBOARD_PUBLIC_URL || `http://serveur:${process.env.DASHBOARD_PORT || 3000}`;
    await reply(sock, chatId, message, `🖥️ *Dashboard franck-bot*\n\nÉtat : ${enabled && configured ? '✅ activé' : '⚠️ configuration incomplète'}\nURL : ${url}\nUtilisateur : ${process.env.DASHBOARD_USERNAME || 'Franck'}\nMot de passe : défini uniquement dans .env\n\nNe partage jamais les identifiants du dashboard.`);
  }
});

registry.register({
  name: 'errors', aliases: ['erreurs','logs'], category: 'Propriétaire', ownerOnly: true, usage: '.errors', description: 'Affiche les dernières erreurs techniques.',
  async execute({ sock, chatId, message }) {
    const errors = database.listErrors(10);
    const lines = errors.map(e => `• ${dateFr(e.created_at)} — *${e.scope}*\n  ${e.message}`);
    await reply(sock, chatId, message, `🧯 *Dernières erreurs*\n\n${lines.join('\n') || 'Aucune erreur enregistrée.'}`);
  }
});

registry.register({
  name: 'backup', aliases: ['sauvegarde'], category: 'Propriétaire', ownerOnly: true, usage: '.backup', description: 'Crée une sauvegarde de la base SQLite.',
  async execute({ sock, chatId, message }) {
    const destination = await database.backup();
    await reply(sock, chatId, message, `✅ Sauvegarde créée : ${path.basename(destination)}`);
  }
});

registry.register({
  name: 'restart', aliases: ['redemarrer'], category: 'Propriétaire', ownerOnly: true, usage: '.restart', description: 'Redémarre le processus si l’hébergeur le permet.',
  async execute({ sock, chatId, message }) {
    if (process.env.ALLOW_REMOTE_RESTART !== 'true') throw new Error('Redémarrage distant désactivé. Définis ALLOW_REMOTE_RESTART=true dans .env.');
    await database.backup();
    await reply(sock, chatId, message, '♻️ Sauvegarde terminée. Redémarrage de franck-bot…');
    setTimeout(() => process.exit(0), 1200);
  }
});

registry.register({
  name: 'disablecmd', aliases: ['desactivercmd'], category: 'Propriétaire', ownerOnly: true, usage: '.disablecmd <commande> [raison]', description: 'Désactive une commande sans modifier le code.',
  async execute({ sock, chatId, message, args }) {
    const name = String(args.shift() || '').replace(/^\./, '').toLowerCase();
    if (!name || ['health','menu','help','enablecmd','disablecmd'].includes(name)) throw new Error('Cette commande ne peut pas être désactivée ou le nom est invalide.');
    database.setCommandEnabled(name, false, args.join(' '));
    await reply(sock, chatId, message, `⛔ Commande *.${name}* désactivée.`);
  }
});

registry.register({
  name: 'enablecmd', aliases: ['activercmd'], category: 'Propriétaire', ownerOnly: true, usage: '.enablecmd <commande>', description: 'Réactive une commande.',
  async execute({ sock, chatId, message, argsText }) {
    const name = argsText.replace(/^\./, '').trim().toLowerCase();
    if (!name) throw new Error('Exemple : .enablecmd imagine');
    database.setCommandEnabled(name, true);
    await reply(sock, chatId, message, `✅ Commande *.${name}* activée.`);
  }
});

registry.register({
  name: 'setcooldown', aliases: ['cooldown'], category: 'Propriétaire', ownerOnly: true, usage: '.setcooldown <commande> <secondes>', description: 'Configure le délai d’une commande.',
  async execute({ sock, chatId, message, args }) {
    const name = String(args[0] || '').replace(/^\./, '').toLowerCase();
    const seconds = Number(args[1]);
    if (!name || !Number.isFinite(seconds) || seconds < 0 || seconds > 3600) throw new Error('Exemple : .setcooldown imagine 30');
    database.setSetting(`cooldown:${name}`, seconds);
    await reply(sock, chatId, message, `⏱️ Cooldown de *.${name}* : ${seconds} seconde(s).`);
  }
});

registry.register({
  name: 'note', aliases: [], category: 'Productivité', privateOnly: true, usage: '.note <texte>', description: 'Enregistre une note personnelle.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const id = database.addNote(senderId, argsText);
    await reply(sock, chatId, message, `📝 Note #${id} enregistrée.`);
  }
});

registry.register({
  name: 'notes', aliases: ['mesnotes'], category: 'Productivité', privateOnly: true, usage: '.notes', description: 'Affiche tes dernières notes.',
  async execute({ sock, chatId, message, senderId }) {
    const notes = database.listNotes(senderId, 20);
    const lines = notes.map(n => `#${n.id} — ${n.content}\n_${dateFr(n.created_at)}_`);
    await reply(sock, chatId, message, `🗒️ *Mes notes*\n\n${lines.join('\n\n') || 'Aucune note.'}`);
  }
});

registry.register({
  name: 'delnote', aliases: ['supprimernote'], category: 'Productivité', privateOnly: true, usage: '.delnote <numéro>', description: 'Supprime une note personnelle.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const removed = database.deleteNote(senderId, Number(argsText));
    await reply(sock, chatId, message, removed ? '✅ Note supprimée.' : '❌ Note introuvable.');
  }
});

registry.register({
  name: 'rappel', aliases: ['reminder'], category: 'Productivité', usage: '.rappel 10m <message>', description: 'Programme un rappel personnel.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const parsed = parseReminder(argsText);
    const id = database.addReminder(senderId, chatId, parsed.due, parsed.reminderText);
    await reply(sock, chatId, message, `⏰ Rappel #${id} programmé pour le ${dateFr(parsed.due)}.`);
  }
});

registry.register({
  name: 'rappels', aliases: ['mesrappels'], category: 'Productivité', usage: '.rappels', description: 'Affiche les rappels en attente.',
  async execute({ sock, chatId, message, senderId }) {
    const reminders = database.listReminders(senderId);
    const lines = reminders.map(r => `#${r.id} — ${dateFr(r.due_at)}\n${r.message}`);
    await reply(sock, chatId, message, `⏰ *Mes rappels*\n\n${lines.join('\n\n') || 'Aucun rappel en attente.'}`);
  }
});

registry.register({
  name: 'programmer', aliases: ['schedule'], category: 'Groupe', groupOnly: true, adminOnly: true, usage: '.programmer 2h <message>', description: 'Programme une annonce dans le groupe.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const parsed = parseReminder(argsText);
    const id = database.addReminder(senderId, chatId, parsed.due, `📢 *Annonce programmée*\n${parsed.reminderText}`);
    await reply(sock, chatId, message, `📅 Annonce #${id} programmée pour le ${dateFr(parsed.due)}.`);
  }
});

registry.register({
  name: 'annulerrappel', aliases: ['cancelreminder'], category: 'Productivité', usage: '.annulerrappel <numéro>', description: 'Annule un rappel.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const cancelled = database.cancelReminder(senderId, Number(argsText));
    await reply(sock, chatId, message, cancelled ? '✅ Rappel annulé.' : '❌ Rappel introuvable.');
  }
});

registry.register({
  name: 'calc', aliases: ['calcul'], category: 'Outils', usage: '.calc <expression>', description: 'Calcule une expression sans exécuter de code.',
  async execute({ sock, chatId, message, argsText }) {
    const result = calculate(argsText);
    await reply(sock, chatId, message, `🧮 *Calcul*\n${argsText} = *${result.toLocaleString('fr-FR', { maximumFractionDigits: 10 })}*`);
  }
});

registry.register({
  name: 'resetai', aliases: ['resetia'], category: 'Intelligence artificielle', usage: '.resetai', description: 'Efface ton contexte de conversation IA.',
  async execute({ sock, chatId, message, senderId }) {
    aiService.reset(senderId);
    aiService.reset(`${chatId}:${senderId}`);
    await reply(sock, chatId, message, '✅ Ton contexte IA a été effacé.');
  }
});

registry.register({
  name: 'resume', aliases: ['summary','resumer'], category: 'Intelligence artificielle', usage: '.resume <texte ou réponse>', description: 'Résume un texte avec le fournisseur IA configuré.',
  async execute({ sock, chatId, message, senderId, argsText, isOwner }) {
    const quotedText = message.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
      message.message?.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text || '';
    const source = argsText || quotedText;
    if (!source) throw new Error('Ajoute un texte ou réponds à un message avec .resume');
    const result = await aiService.generate(`Résume clairement ce texte en français avec des points clés :\n\n${source}`, { userId: senderId, owner: isOwner, noHistory: true });
    await reply(sock, chatId, message, `📝 *Résumé*\n\n${result.text}\n\n_IA : ${result.provider}_`);
  }
});

registry.register({
  name: 'resumelink', aliases: ['summaryurl','resumerlien'], category: 'Intelligence artificielle', usage: '.resumelink <URL>', description: 'Télécharge prudemment une page publique et en résume le contenu.',
  async execute({ sock, chatId, message, senderId, argsText, isOwner }) {
    const url = await validatePublicUrl(argsText);
    const response = await axios.get(url.href, {
      responseType: 'text', timeout: 20000, maxContentLength: 1024 * 1024, maxBodyLength: 1024 * 1024,
      maxRedirects: 0,
      headers: { Accept: 'text/html,text/plain;q=0.9', 'User-Agent': 'franck-bot/3.1' },
      validateStatus: status => status >= 200 && status < 300,
    });
    const contentType = String(response.headers['content-type'] || '');
    if (!/text\/(html|plain)/i.test(contentType)) throw new Error('Cette URL ne contient pas une page texte ou HTML.');
    const $ = cheerio.load(String(response.data));
    $('script,style,noscript,svg,nav,footer').remove();
    const title = $('title').first().text().trim();
    const content = $('article').text().trim() || $('main').text().trim() || $('body').text().trim();
    const cleaned = content.replace(/\s+/g, ' ').slice(0, 12000);
    if (cleaned.length < 80) throw new Error('La page ne contient pas assez de texte exploitable.');
    const result = await aiService.generate(`Résume cette page en français avec 5 points clés et une conclusion. Titre : ${title}\n\n${cleaned}`, { userId: senderId, owner: isOwner, noHistory: true });
    await reply(sock, chatId, message, `🔗 *${title || url.hostname}*\n\n${result.text}\n\n_Source : ${url.hostname} · IA : ${result.provider}_`);
  }
});

registry.register({
  name: 'setai', aliases: ['choisiria'], category: 'Propriétaire', ownerOnly: true, usage: '.setai gemini|openrouter|pollinations', description: 'Choisit le fournisseur IA prioritaire.',
  async execute({ sock, chatId, message, argsText }) {
    const provider = argsText.trim().toLowerCase();
    if (!aiService.configuredProviders().includes(provider)) throw new Error(`Fournisseur indisponible. Configurés : ${aiService.configuredProviders().join(', ') || 'aucun'}`);
    database.setSetting('aiProvider', provider);
    await reply(sock, chatId, message, `✅ Fournisseur IA prioritaire : *${provider}*.`);
  }
});

registry.register({
  name: 'poll', aliases: ['sondage'], category: 'Groupe', groupOnly: true, usage: '.poll Question | Choix 1 | Choix 2', description: 'Crée un sondage WhatsApp.',
  async execute({ sock, chatId, message, argsText }) {
    const parts = argsText.split('|').map(x => x.trim()).filter(Boolean);
    if (parts.length < 3 || parts.length > 13) throw new Error('Format : .poll Question | Choix 1 | Choix 2 (12 choix maximum)');
    await sock.sendMessage(chatId, { poll: { name: parts[0].slice(0, 200), values: parts.slice(1).map(v => v.slice(0, 100)), selectableCount: 1 } }, quote(message));
  }
});

registry.register({
  name: 'addcmd', aliases: ['ajoutercmd'], category: 'Groupe', groupOnly: true, adminOnly: true, usage: '.addcmd nom | réponse', description: 'Ajoute une commande personnalisée au groupe.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const [name, ...responseParts] = argsText.split('|');
    const response = responseParts.join('|').trim();
    if (!name?.trim() || !response) throw new Error('Format : .addcmd bonjour | Bonjour {user} !');
    const normalized = name.trim().replace(/^\./, '').toLowerCase();
    if (catalog.listCommands().some(command => command.name === normalized)) throw new Error('Ce nom est déjà utilisé par une commande du bot.');
    const saved = database.setCustomCommand(chatId, normalized, response, senderId);
    await reply(sock, chatId, message, `✅ Commande personnalisée *.${saved}* enregistrée.`);
  }
});

registry.register({
  name: 'delcmd', aliases: ['supprimercmd'], category: 'Groupe', groupOnly: true, adminOnly: true, usage: '.delcmd <nom>', description: 'Supprime une commande personnalisée.',
  async execute({ sock, chatId, message, argsText }) {
    const removed = database.deleteCustomCommand(chatId, argsText.replace(/^\./, '').trim());
    await reply(sock, chatId, message, removed ? '✅ Commande personnalisée supprimée.' : '❌ Commande personnalisée introuvable.');
  }
});

registry.register({
  name: 'listcmd', aliases: ['listcustom'], category: 'Groupe', groupOnly: true, usage: '.listcmd', description: 'Liste les commandes personnalisées du groupe.',
  async execute({ sock, chatId, message }) {
    const commands = database.listCustomCommands(chatId);
    await reply(sock, chatId, message, `🧩 *Commandes personnalisées*\n\n${commands.map(c => `• .${c.name}`).join('\n') || 'Aucune commande personnalisée.'}`);
  }
});

registry.register({
  name: 'warnlimit', aliases: ['limitewarn'], category: 'Modération', groupOnly: true, adminOnly: true, usage: '.warnlimit <2-10>', description: 'Configure le nombre d’avertissements avant exclusion.',
  async execute({ sock, chatId, message, senderId, argsText }) {
    const limit = Number(argsText);
    if (!Number.isInteger(limit) || limit < 2 || limit > 10) throw new Error('Choisis une limite entière entre 2 et 10.');
    database.setGroupSetting(chatId, 'warningLimit', limit);
    database.logModeration({ groupId: chatId, action: 'warnlimit', actorId: senderId, details: `Limite définie à ${limit}.` });
    await reply(sock, chatId, message, `✅ Exclusion automatique après ${limit} avertissements.`);
  }
});

registry.register({
  name: 'clearwarn', aliases: ['effacerwarn'], category: 'Modération', groupOnly: true, adminOnly: true, usage: '.clearwarn @utilisateur', description: 'Efface les avertissements d’un utilisateur.',
  async execute({ sock, chatId, message, senderId }) {
    const target = message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || message.message?.extendedTextMessage?.contextInfo?.participant;
    if (!target) throw new Error('Mentionne un utilisateur ou réponds à son message.');
    database.resetWarning(chatId, target);
    database.logModeration({ groupId: chatId, action: 'clearwarn', targetId: target, actorId: senderId, details: 'Avertissements remis à zéro.' });
    await sock.sendMessage(chatId, { text: `✅ Avertissements de @${target.split('@')[0]} effacés.`, mentions: [target] }, quote(message));
  }
});

registry.register({
  name: 'modlog', aliases: ['journalmod'], category: 'Modération', groupOnly: true, adminOnly: true, usage: '.modlog', description: 'Affiche le journal récent de modération.',
  async execute({ sock, chatId, message }) {
    const logs = database.listModerationLogs(chatId, 15);
    const lines = logs.map(log => `• ${dateFr(log.created_at)} — *${log.action}* ${log.target_id ? `@${log.target_id.split('@')[0]}` : ''}\n  ${log.details || ''}`);
    await sock.sendMessage(chatId, { text: `🛡️ *Journal de modération*\n\n${lines.join('\n') || 'Aucune action enregistrée.'}`, mentions: logs.flatMap(x => [x.target_id, x.actor_id]).filter(Boolean) }, quote(message));
  }
});

module.exports = registry;
