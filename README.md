# franck-bot

Bot WhatsApp personnel de **Franck**, construit avec Baileys et personnalisé à partir de Knight Bot.

- Propriétaire : Franck
- Numéro propriétaire : `237683399501`
- Branche : `franck-owner`
- Interface : français
- Stockage : SQLite
- Dashboard propriétaire intégré

## Fonctions principales

- gestion et modération des groupes ;
- anti-lien, anti-tag et anti-insultes ;
- avertissements et journal de modération ;
- commandes API gratuites avec cache et fournisseurs de secours ;
- IA configurable : Gemini, OpenRouter ou Pollinations ;
- images, stickers, téléchargements et outils multimédias ;
- notes personnelles, rappels, calculatrice et sondages ;
- commandes personnalisées par groupe ;
- cooldowns, limites anti-spam et désactivation dynamique des commandes ;
- statistiques, diagnostics, sauvegardes et dashboard web.

## Installation

```bash
npm ci --legacy-peer-deps
cp .env.example .env
npm test
npm start
```

Renseigne tes clés et le mot de passe du dashboard uniquement dans `.env`.

## Dashboard

Configuration minimale :

```env
DASHBOARD_ENABLED=true
DASHBOARD_HOST=0.0.0.0
DASHBOARD_PORT=3000
DASHBOARD_USERNAME=Franck
DASHBOARD_PASSWORD=un-mot-de-passe-fort-de-12-caracteres-minimum
```

Le dashboard démarre avec `npm start`. Pour le lancer seul :

```bash
npm run dashboard
```

Consulte [DASHBOARD.md](DASHBOARD.md) pour le déploiement sécurisé.

## Commandes d’aide

- `.menu` — menu général ;
- `.apis` — API publiques ;
- `.searchcmd <mot>` — rechercher une commande ;
- `.help <commande>` — aide détaillée ;
- `.health` — état du bot ;
- `.dashboard` — accès propriétaire au dashboard.

## Multi-session (ajouter d'autres utilisateurs)

Chaque utilisateur ajouté reçoit **son propre dossier de session** et tourne dans
**son propre processus** :

- `.pair <numero>` — génère un code de couplage et démarre un bot pour ce numéro ;
- `.sessions` — liste des sessions ;
- `.restartsession <numero>` — relance une session ;
- `.removesession <numero>` — arrête et supprime une session.

Voir [MULTI_SESSION.md](MULTI_SESSION.md) pour le fonctionnement, la configuration
(`MAX_SESSIONS`, etc.) et les limites de RAM réelles.

## Données et sécurité

- Les secrets sont lus depuis `.env`, jamais depuis les fichiers JavaScript.
- Les sessions WhatsApp, bases SQLite, sauvegardes et fichiers temporaires sont ignorés par Git.
- Les URL sensibles sont validées contre les réseaux privés.
- Les commandes sont protégées par des cooldowns et une limite de rafale.
- Le dashboard utilise une session `HttpOnly`, une protection CSRF et une limitation des connexions.

## Tests

```bash
npm test
npm audit --omit=dev
```

Voir également [API_SETUP.md](API_SETUP.md).

## Attribution

Le projet conserve Knight Bot comme base technique amont et utilise la bibliothèque Baileys pour la connexion WhatsApp. Cette version est maintenue et configurée pour Franck.
# franck-bot
# franck-bot
