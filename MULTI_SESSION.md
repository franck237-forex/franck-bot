# 🧩 Multi-session — ajouter d'autres utilisateurs au bot

franck-bot peut désormais héberger **plusieurs sessions WhatsApp** : chaque
utilisateur ajouté a **son propre dossier de session** et tourne dans **son
propre processus**, indépendant du bot principal.

---

## Commandes (réservées au propriétaire / sudo)

| Commande | Effet |
|---|---|
| `.pair <numero>` | Génère un code de couplage pour un nouveau numéro, crée `sessions/<numero>/`, puis démarre le bot de ce numéro une fois le code validé. |
| `.sessions` | Liste toutes les sessions et leur état (🟢 actif / 🟡 pairing / 🔴 arrêté). |
| `.restartsession <numero>` | Relance le processus d'une session. |
| `.removesession <numero>` | Arrête **et supprime** une session (processus + dossier + creds). |

> Exemple : `.pair 2376XXXXXXX` — le code s'affiche, l'utilisateur le saisit dans
> WhatsApp → *Appareils connectés → Connecter un appareil*, et son bot démarre seul.

---

## Comment ça marche

1. Le bot **principal** (Franck, `237683399501`) reçoit `.pair`.
2. Un état d'authentification Baileys vierge est créé dans `sessions/<numero>/`.
3. Le code de couplage est généré **localement** (plus de dépendance à l'API
   externe `knight-bot-paircode`).
4. Dès que le numéro est enregistré, un **processus enfant** (`index.js` forké)
   démarre avec `SESSION_DIR=sessions/<numero>` et `OWNER_NUMBER=<numero>`.
5. Chaque session a donc **son propre propriétaire** : les commandes owner/sudo
   de ce bot sont liées à ce numéro, pas à Franck.

### Fichiers créés

- `sessions/<numero>/` → credentials WhatsApp de l'utilisateur (ignoré par Git)
- `sessions/_logs/<numero>.log` → journal du processus enfant
- `data/sessions.json` → métadonnées des sessions (ignoré par Git)

---

## ⚠️ Limites réelles (à lire avant de viser 300 sessions)

L'architecture **supporte jusqu'à 300 sessions** (configurable via `MAX_SESSIONS`),
mais chaque processus Baileys consomme **≈ 100–150 Mo de RAM**.

| Sessions simultanées | RAM nécessaire (ordre de grandeur) |
|---|---|
| 5 | ~1 Go |
| 20 | ~2–3 Go |
| 50 | ~5–8 Go |
| 300 | ~30–45 Go |

**Recommandation** : sur un VPS de 1–2 Go, vise **5 à 10 sessions simultanées**
maximum. Pour aller plus haut, augmente la RAM/swap et réduis `MAX_SESSIONS` à la
valeur réelle supportée par ta machine.

```env
# .env
MAX_SESSIONS=10            # limite de sessions simultanées (défaut 300)
PAIR_TIMEOUT_MS=180000     # expiration du code de couplage (3 min)
SESSION_MAX_RESTARTS=10    # redémarrages auto max avant abandon
```

---

## Nouveautés API gratuites (sans clé)

Ajoutées et testées :

| Commande | API | Type |
|---|---|---|
| `.chuck` | Chuck Norris | texte |
| `.dadjoke` | icanhazdadjoke | texte |
| `.funfact` | Useless Facts | texte |
| `.urban [mot]` | Urban Dictionary | texte |
| `.zipcode <code>` | Zippopotam (US) | texte |
| `.uni <nom>` | Hipolabs | texte |
| `.age <prenom>` | Agify | texte |
| `.gender <prenom>` | Genderize | texte |
| `.nation <prenom>` | Nationalize | texte |
| `.fox` | RandomFox | image |
| `.cat` | Cataas | image |

> Elles utilisent le même système que les autres commandes API (cache mémoire +
> SQLite, circuit breaker, retries, timeouts). Aucune clé requise.
