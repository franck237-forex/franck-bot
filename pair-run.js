// ════════════════════════════════════════════════════════════════════════════
//  franck-bot — Gestionnaire d'instances (un bot par utilisateur, sur le serveur)
//
//  Chaque numéro couplé via `.pair` a sa session dans sessions/<numéro>/.
//  Ce gestionnaire scanne ce dossier et lance UNE instance complète du bot
//  par numéro. Chaque instance est isolée (session, DB, store, owner) et
//  supervisée (relancée automatiquement en cas de crash).
//
//  ⚠️  Le CODE reste sur le serveur : l'utilisateur gère SON bot (owner,
//      préférences, commandes) mais ne reçoit pas les fichiers.
//
//  Usage :
//    node pair-run.js                 → démarrer le gestionnaire (supervise tout)
//    node pair-run.js list            → état des sessions et instances
//    node pair-run.js run <numéro>    → lancer UNE instance en avant-plan (test)
//    node pair-run.js stop <numéro>   → arrêter une instance
//
//  Déploiement VPS (PM2) :  pm2 start pair-run.js --name franck-bot-manager
//  Variables d'env utiles :
//    MAX_INSTANCES  (défaut 5)   — nombre max d'instances simultanées (mémoire)
// ════════════════════════════════════════════════════════════════════════════

"use strict";

const fs   = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT          = __dirname;
const SESSIONS_ROOT = path.join(ROOT, "sessions");
const MAX_INSTANCES = parseInt(process.env.MAX_INSTANCES, 10) || 5;
const RESCAN_MS     = 30_000;
const RESTART_DELAY = 5_000;

const children = new Map(); // number -> { child, restarts, stopped }

// ─── Utilitaires ─────────────────────────────────────────────────────────────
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

function pidFile(number) {
    return path.join(SESSIONS_ROOT, number, ".bot.pid");
}

function logFile(number) {
    return path.join(SESSIONS_ROOT, number, ".bot.log");
}

function readPid(number) {
    try {
        const raw = fs.readFileSync(pidFile(number), "utf8").trim();
        const pid = parseInt(raw, 10);
        return isNaN(pid) ? null : pid;
    } catch (_) {
        return null;
    }
}

function isAlive(pid) {
    if (!pid) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (_) {
        return false;
    }
}

function log(msg) {
    console.log(`[manager ${new Date().toLocaleTimeString()}] ${msg}`);
}

// ─── Lancement d'une instance (supervisée) ───────────────────────────────────
function launch(number) {
    if (children.has(number)) return;
    const running = children.size;
    if (running >= MAX_INSTANCES) {
        log(`Cap atteint (${running}/${MAX_INSTANCES}) — ${number} en attente.`);
        return;
    }

    const folder = path.join(SESSIONS_ROOT, number);
    fs.mkdirSync(folder, { recursive: true });

    const out = fs.openSync(logFile(number), "a");

    const env = {
        ...process.env,
        IS_INSTANCE:  "true",
        OWNER_NUMBER: number,
        OWNER_NAME:   `+${number}`,
        SESSION_DIR:  folder,
        SQLITE_PATH:  path.join(folder, "database.db"),
        STORE_DB_PATH: path.join(folder, "store.db"),
        DATABASE_URL: "", // force SQLite isolé (pas de partage postgres)
    };

    const child = spawn(process.execPath, ["index.js"], {
        cwd: ROOT,
        env,
        stdio: ["ignore", out, out],
    });

    try { fs.writeFileSync(pidFile(number), String(child.pid)); } catch (_) {}

    children.set(number, { child, restarts: 0, stopped: false });

    log(`▶ Instance démarrée pour +${number} (pid ${child.pid}) — ${children.size}/${MAX_INSTANCES}`);

    child.on("exit", (code, signal) => {
        const rec = children.get(number);
        children.delete(number);
        try { fs.unlinkSync(pidFile(number)); } catch (_) {}
        log(`✖ Instance +${number} arrêtée (code ${code}, signal ${signal})`);

        // Relance auto sauf si arrêt demandé
        if (!rec?.stopped && !isStopRequested(number)) {
            setTimeout(() => {
                if (!isStopRequested(number)) launch(number);
            }, RESTART_DELAY);
        }
    });
}

const _stopRequests = new Set();
function isStopRequested(number) {
    return _stopRequests.has(number);
}
function requestStop(number) {
    _stopRequests.add(number);
    setTimeout(() => _stopRequests.delete(number), RESTART_DELAY + 2000);
}

function stopInstance(number) {
    const rec = children.get(number);
    if (rec) {
        rec.stopped = true;
        requestStop(number);
        try { rec.child.kill("SIGTERM"); } catch (_) {}
        setTimeout(() => { try { rec.child.kill("SIGKILL"); } catch (_) {} }, 4000);
        return `Instance +${number} arrêtée.`;
    }
    const pid = readPid(number);
    if (pid && isAlive(pid)) {
        requestStop(number);
        try { process.kill(pid, "SIGTERM"); } catch (_) {}
        return `Instance +${number} arrêtée (pid ${pid}).`;
    }
    return `Aucune instance active pour +${number}.`;
}

// ─── Boucle du gestionnaire ──────────────────────────────────────────────────
function tick() {
    const folders = listSessionNumbers();
    for (const number of folders) {
        if (children.has(number)) continue;
        const pid = readPid(number);
        if (pid && isAlive(pid)) continue; // déjà lancé par un autre manager
        launch(number);
    }
}

function runManager() {
    log(`Gestionnaire démarré — sessions: ${SESSIONS_ROOT}, cap: ${MAX_INSTANCES} instances`);
    log(`Dossiers détectés: ${listSessionNumbers().length}`);

    tick();
    const interval = setInterval(tick, RESCAN_MS);

    const shutdown = () => {
        log("Arrêt du gestionnaire…");
        clearInterval(interval);
        for (const [number, rec] of children) {
            rec.stopped = true;
            try { rec.child.kill("SIGTERM"); } catch (_) {}
        }
        setTimeout(() => process.exit(0), 2000);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

// ─── Sous-commandes ──────────────────────────────────────────────────────────
function cmdList() {
    const folders = listSessionNumbers();
    console.log(`\n👥 Sessions dans sessions/ : ${folders.length}\n`);
    if (folders.length === 0) {
        console.log("   Aucune session. Ajoute un numéro avec la commande .pair.");
        return;
    }
    for (const number of folders) {
        const pid = readPid(number);
        const status = pid && isAlive(pid) ? `🟢 en ligne (pid ${pid})` : "⚪ arrêté";
        console.log(`   ${status.padEnd(28)} +${number}`);
    }
    console.log("");
}

function cmdRun(number) {
    if (!number || !/^\d{6,15}$/.test(number)) {
        console.error("Usage: node pair-run.js run <numéro>");
        process.exit(1);
    }
    // Instance en avant-plan (test) : supervise + relance tant que le process vit
    log(`Lancement avant-plan de +${number} (Ctrl+C pour arrêter)`);
    launch(number);
    const keepAlive = setInterval(() => {
        const rec = children.get(number);
        if (!rec) launch(number);
    }, 5000);
    process.on("SIGINT", () => {
        clearInterval(keepAlive);
        const rec = children.get(number);
        if (rec) { rec.stopped = true; try { rec.child.kill("SIGTERM"); } catch (_) {} }
        process.exit(0);
    });
}

function cmdStop(number) {
    if (!number || !/^\d{6,15}$/.test(number)) {
        console.error("Usage: node pair-run.js stop <numéro>");
        process.exit(1);
    }
    console.log(stopInstance(number));
    process.exit(0);
}

// ─── Entrée ──────────────────────────────────────────────────────────────────
const [, , sub, arg] = process.argv;

if (sub === "list")      cmdList();
else if (sub === "run")  cmdRun(arg);
else if (sub === "stop") cmdStop(arg);
else runManager();
