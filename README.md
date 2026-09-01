<div align="center">

# ⚡ franck-bot

**Un bot WhatsApp multi-appareils rapide, sécurisé et professionnel.**

*Base : Black Panther MD — Connexion : mode KnightBot (code de couplage + session locale)*

<br/>

`🤖 Chat IA` · `🛡️ Protection de groupe` · `📥 Téléchargeur média` · `⚡ Rapide & 24/7`

</div>

---

## ✨ Fonctionnalités

- **Connexion sans SESSION_ID** — mode KnightBot : code de couplage + dossier `./session` (aucun identifiant à copier-coller).
- **Commandes riches** — téléchargement média, IA, jeux, gestion de groupe, stickers, etc. (héritées de Black Panther MD).
- **Anti-spam / anti-lien / anti-suppression** et protection de groupe.
- **Configuration 100% par `.env`** — identité, fuseau horaire, auto-features.
- **Aucun lien vers des chaînes WhatsApp** — le bot n'a ni chaîne ni auto-follow.
- **Multi-utilisateurs (300+)** — chaque numéro couplé via `.pair` devient un bot à part entière sur le serveur.

---

## 👥 Un bot par utilisateur (sur le serveur)

Chaque numéro que tu couples avec `.pair <numéro>` obtient sa **propre instance
du bot**, entièrement isolée (session, base de données, préférences, owner).
L'utilisateur gère SON bot comme il veut — mais **le code reste sur ton serveur**.

### Commandes (dans le bot principal)

| Commande            | Action                                                        |
|---------------------|---------------------------------------------------------------|
| `.pair <numéro>`    | Génère un code de couplage → connecte le numéro au bot        |
| `.unpair <numéro>`  | Supprime la session d'un utilisateur                          |
| `.users [page]`     | Liste paginée (20/page) des utilisateurs connectés            |
| `.usercount`        | Nombre total d'utilisateurs connectés                         |

### Lancer les instances

Le gestionnaire `pair-run.js` scanne `sessions/` et lance une instance par numéro :

```bash
node pair-run.js              # gestionnaire (supervise toutes les instances)
node pair-run.js list         # état des sessions / instances
node pair-run.js run <numéro> # lancer UNE instance en avant-plan (test)
node pair-run.js stop <numéro># arrêter une instance
```

En production (PM2), lance le gestionnaire une seule fois :

```bash
pm2 start pair-run.js --name franck-bot-manager
pm2 save
```

Chaque instance est **supervisée** (relancée automatiquement en cas de crash) et
**isolée** : sa session (`sessions/<numéro>/`), sa base SQLite et son store sont
dans son propre dossier. Le nombre max d'instances simultanées se règle via
`MAX_INSTANCES` (défaut `5`, à ajuster selon la mémoire du serveur).

---

## 🚀 Démarrage rapide

### 1. Prérequis

- **Node.js 22.x** et **npm 11.x**
- Un serveur (VPS) ou un compte Heroku
- `ffmpeg` (pour les médias)

### 2. Installation

```bash
git clone https://github.com/franck237-forex/franck-bot.git
cd franck-bot
npm install --legacy-peer-deps --no-audit --no-fund
```

### 3. Configuration

Copie le fichier d'exemple puis édite tes valeurs :

```bash
cp .env.example .env
nano .env
```

Variables principales :

| Variable        | Description                                    | Défaut        |
|-----------------|------------------------------------------------|---------------|
| `BOT_NAME`      | Nom du bot                                     | `franck-bot`  |
| `OWNER_NAME`    | Nom du propriétaire                            | `Franck`      |
| `OWNER_NUMBER`  | Numéro WhatsApp du propriétaire (chiffres)     | `237681158626`|
| `SESSION_DIR`   | Dossier de session multi-fichiers              | `./session`   |
| `TIME_ZONE`     | Fuseau horaire                                  | `Africa/Douala` |
| `MODE`          | `public` (tous) ou `private` (proprio seul)    | `public`      |
| `PORT`          | Port du serveur web                            | `5000`        |

### 4. Lancer

```bash
npm start
```

Au premier démarrage, **un code de couplage s'affiche dans la console** :

```
🔑 CODE DE COUPLAGE : XXXX-XXXX
1. Ouvre WhatsApp sur ton téléphone
2. Réglages → Appareils connectés → Connecter un appareil
3. Saisis le code ci-dessus
```

Le dossier `./session` est créé automatiquement et **ne doit jamais être supprimé** (sinon tu devras recoupler).

---

## 🖥️ Déploiement sur un VPS (PM2)

> ⚠️ N'utilise **jamais** `npm start` en interactif pendant qu'un process PM2 détient la session :
> cela crée une double session → `Connection Closed` / `EADDRINUSE`. PM2 uniquement.

```bash
npm install -g pm2
pm2 start index.js --name franck-bot --node-args="--expose-gc --max-old-space-size=512"
pm2 save
pm2 startup
```

Commandes utiles :

```bash
pm2 logs franck-bot      # voir le code de couplage / les logs
pm2 restart franck-bot   # redémarrer
pm2 stop franck-bot      # arrêter
```

---

## 📁 Structure

```
franck-bot/
├── index.js          # Point d'entrée (serveur web + connexion KnightBot)
├── pair-run.js       # Gestionnaire multi-instances (un bot par utilisateur)
├── guru/             # Cœur : config, base de données, connexion, handlers
├── guruh/            # Commandes & plugins (hérités de Black Panther MD)
├── .env.example      # Modèle de configuration
├── session/          # Session du bot principal (ignoré par git)
└── sessions/         # Sessions des utilisateurs couplés (ignoré par git)
```

---

## 🔒 Sécurité

- `.env` est **ignoré par git** (`.gitignore`).
- La session `./session` est **ignorée par git**.
- Ne partage jamais ton `.env` ni ton code de couplage.

---

<div align="center">

**franck-bot** — développé par **Franck**.

</div>
