# Dashboard de franck-bot

Le dashboard est intégré au même processus que le bot et peut aussi être lancé seul pour les tests.

## Configuration

Dans `.env` :

```env
DASHBOARD_ENABLED=true
DASHBOARD_HOST=0.0.0.0
DASHBOARD_PORT=3000
DASHBOARD_USERNAME=Franck
DASHBOARD_PASSWORD=un-mot-de-passe-aleatoire-de-12-caracteres-minimum
DASHBOARD_PUBLIC_URL=https://ton-domaine.example
DASHBOARD_SECURE_COOKIE=true
```

- Utilise `DASHBOARD_SECURE_COOKIE=true` dès que l’accès public est en HTTPS.
- Ne publie jamais `.env`.
- Place idéalement le dashboard derrière le proxy HTTPS de ton hébergeur.
- N’expose pas directement le port sans pare-feu ou proxy.

## Démarrage

Avec le bot :

```bash
npm start
```

Dashboard seul :

```bash
npm run dashboard
```

Tests :

```bash
npm run dashboard:check
```

## Fonctions disponibles

- état de la connexion WhatsApp ;
- durée de fonctionnement, mémoire, processeur et disque ;
- statistiques des commandes ;
- activité et erreurs récentes ;
- état de configuration des fournisseurs API ;
- journal de modération ;
- activation et désactivation des commandes ;
- réglage des cooldowns, limites de rafale et quota IA ;
- compteurs SQLite pour bannissements, groupes, rappels et commandes personnalisées.

## Sécurité

Le dashboard comprend :

- sessions aléatoires expirant après 12 heures ;
- cookie `HttpOnly` et `SameSite=Strict` ;
- protection CSRF pour les actions ;
- comparaison constante des identifiants ;
- limitation des tentatives de connexion ;
- limites de taille et délais de requête ;
- en-têtes CSP, `nosniff`, Referrer Policy et Permissions Policy ;
- aucune clé API renvoyée au navigateur.

## Commandes WhatsApp associées

- `.dashboard` — informations d’accès, propriétaire uniquement ;
- `.health` — état du bot ;
- `.stats` — statistiques ;
- `.errors` — erreurs récentes, propriétaire uniquement ;
- `.disablecmd` / `.enablecmd` — pilotage des commandes ;
- `.setcooldown` — délai d’une commande ;
- `.backup` — sauvegarde immédiate de SQLite.
