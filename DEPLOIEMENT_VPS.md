# 🚀 Déploiement de franck-bot sur un VPS

Bot WhatsApp Node.js (Baileys) — guide d'installation serveur complet.

---

## 1. Prérequis système

| Élément | Minimum recommandé |
|---|---|
| OS | Ubuntu 22.04 / 24.04 LTS (ou Debian 12) |
| CPU | 1 vCPU |
| RAM | 1 Go (le bot se redémarre au-delà de 400 Mo) |
| Disque | 5 Go (sessions + SQLite + sauvegardes) |

---

## 2. Installation des paquets système

```bash
# Mise à jour du système
sudo apt update && sudo apt upgrade -y

# Outils essentiels + compilation (requis pour better-sqlite3)
sudo apt install -y curl git build-essential python3

# ffmpeg — OBLIGATOIRE (stickers, audio, vidéo, médias)
sudo apt install -y ffmpeg

# (optionnel) outils utiles
sudo apt install -y unzip htop
```

> ⚠️ **ffmpeg est indispensable** : sans lui, les commandes sticker/audio/vidéo planteront.

---

## 3. Installation de Node.js (>= 20.9.0)

Avec NodeSource (recommandé, version LTS 22) :

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Vérification
node -v    # doit afficher >= 20.9.0
npm -v
```

---

## 4. Récupérer et préparer le bot

```bash
# Cloner le dépôt (remplace <TOKEN> par ton token GitHub)
git clone https://<TOKEN>@github.com/franck237-forex/franck-bot.git
cd franck-bot

# Installer les dépendances (legacy-peer-deps requis par le projet)
npm ci --legacy-peer-deps
```

---

## 5. Configuration (.env)

```bash
cp .env.example .env
nano .env
```

**Minimum requis :**

```env
# Dashboard (mot de passe de 12 caractères minimum)
DASHBOARD_ENABLED=true
DASHBOARD_HOST=0.0.0.0
DASHBOARD_PORT=3000
DASHBOARD_USERNAME=Franck
DASHBOARD_PASSWORD=un-mot-de-passe-fort

# Fuseau horaire
BOT_TIMEZONE=Africa/Douala

# IA (au moins un fournisseur si tu veux .ai / .imagine)
AI_PROVIDER=
GEMINI_API_KEY=
```

> 💡 Toutes les autres clés (NEWS, GIPHY, etc.) sont **facultatives**.
> Voir `API_SETUP.md` pour le détail. Beaucoup de commandes marchent sans clé.

---

## 6. Premier démarrage (connexion WhatsApp)

### Option A — Code de couplage (recommandé sur VPS sans écran)

```bash
node index.js --pairing-code
```

Le bot te demande le numéro (format international **sans +** : `237683399501`),
puis affiche un **code de couplage** à saisir sur ton téléphone :
WhatsApp → Réglages → Appareils connectés → Connecter un appareil.

### Option B — QR code

```bash
node index.js
```

Le QR s'affiche dans le terminal. Pour un VPS distant, lance le bot dans `tmux`
et scanne le QR depuis ton téléphone.

> La session est sauvegardée dans `./session` : pas besoin de rescanner ensuite.

---

## 7. Lancer le bot en arrière-plan (PM2 — recommandé)

```bash
# Installer PM2 globalement
sudo npm install -g pm2

# Démarrer le bot
pm2 start index.js --name franck-bot -- --pairing-code

# (ou, sans code de couplage)
pm2 start index.js --name franck-bot

# Sauvegarder pour redémarrage auto au boot
pm2 save
pm2 startup
```

Commandes utiles :

```bash
pm2 status        # état
pm2 logs franck-bot   # journaux
pm2 restart franck-bot
pm2 stop franck-bot
pm2 monit         # surveillance RAM/CPU
```

---

## 8. Dashboard web (accès distant)

Le dashboard écoute sur le port `3000`.

- **Accès simple (test)** : `http://IP_DU_VPS:3000` (ouvre le port 3000 dans le pare-feu).
- **Accès sécurisé (production)** : mets-le derrière un reverse proxy HTTPS
  (Nginx + Let's Encrypt) et passe `DASHBOARD_SECURE_COOKIE=true`.

```bash
# Pare-feu : n'ouvrir QUE le strict nécessaire
sudo ufw allow 22      # SSH
sudo ufw allow 3000    # dashboard (uniquement si pas de proxy)
sudo ufw enable
```

---

## 9. Pare-feu & sécurité générale

- Garde le port SSH fermé aux IP inconnues si possible.
- Ne publie jamais `.env` ni le token GitHub.
- **Révoque le token GitHub** utilisé pour le clonage une fois le dépôt en place.
- Le bot vérifie déjà les URL sensibles (blocage des réseaux privés) et protège
  le dashboard (sessions HttpOnly, CSRF, limitation de connexions).

---

## 10. Sauvegardes & maintenance

- Sauvegarde SQLite automatique quotidienne (dans `data/backups/`).
- Commande WhatsApp `.backup` pour une sauvegarde immédiate.
- Le bot se redémarre tout seul si la RAM dépasse 400 Mo (PM2 le relance).

---

## Résumé des commandes (copier-coller rapide)

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential python3 ffmpeg unzip htop
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
git clone https://<TOKEN>@github.com/franck237-forex/franck-bot.git
cd franck-bot
npm ci --legacy-peer-deps
cp .env.example .env && nano .env
sudo npm install -g pm2
pm2 start index.js --name franck-bot -- --pairing-code
pm2 save && pm2 startup
```

✅ **Le strict minimum pour que le bot fonctionne** :
`git` + `Node.js >= 20.9` + `build-essential` (compilation) + **`ffmpeg`** + `npm ci --legacy-peer-deps`.
