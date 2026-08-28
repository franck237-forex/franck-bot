# API de franck-bot

## Mise en route

Les nouvelles commandes publiques fonctionnent sans clé. Pour activer les fonctions privées ou soumises à quota :

```bash
cp .env.example .env
```

Ajoute ensuite uniquement tes propres clés dans `.env`. Ce fichier est ignoré par Git et ne doit jamais être envoyé à quelqu’un ni publié.

Dans WhatsApp :

- `.apis` affiche les commandes API gratuites ;
- `.apistatus` affiche les fournisseurs configurés, sans révéler les clés.

## Commandes sans clé

| Domaine | Commandes principales | Fournisseur |
|---|---|---|
| Météo | `.meteo`, `.weather`, `.air`, `.soleil` | Open-Meteo |
| Devises | `.convert` | ExchangeRate-API, données ouvertes |
| Pays | `.pays` | Banque mondiale |
| Connaissances | `.wiki`, `.define`, `.livre` | Wikipédia, Free Dictionary, Open Library |
| Culture | `.animeinfo`, `.manga`, `.pokemon` | Jikan avec repli AniList, PokéAPI |
| Utilitaires | `.ip`, `.heure`, `.shorturl`, `.qr`, `.githubuser` | ipwho.is, TimeAPI.io, is.gd, goQR, GitHub |
| Finance | `.crypto` | CoinPaprika |
| Islam | `.priere`, `.coran` | AlAdhan, Al Quran Cloud |
| Actualités | `.technews`, `.space` | Hacker News Algolia, Spaceflight News |
| NASA | `.apod` | NASA `DEMO_KEY` par défaut |
| Calendrier | `.feries` | Nager.Date |
| Sciences | `.seisme`, `.issnow` | USGS, Where The ISS At |
| Aléatoire | `.conseil`, `.catfact`, `.dog`, `.randomuser` | API publiques sans clé |
| Capture | `.ss <URL> [phone]` | Microlink, quota anonyme |

Les appels sont validés, limités dans le temps et mis en cache en mémoire quand cela est approprié.

## Clés facultatives ou nécessaires

| Variable | Fonction | État sans clé |
|---|---|---|
| `GEMINI_API_KEY` | `.gpt`, `.gemini`, `.ai` | IA désactivée si aucun autre fournisseur n’est configuré |
| `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` | repli IA | Désactivé |
| `POLLINATIONS_API_KEY` | IA et `.imagine` | Génération d’image désactivée |
| `REMOVE_BG_API_KEY` | `.removebg` officiel | Désactivé |
| `REMINI_API_URL` + `REMINI_API_KEY` | `.remini` via ton fournisseur | Désactivé |
| `MEDIA_DOWNLOADER_API_URL` + `MEDIA_DOWNLOADER_API_KEY` | Instagram, stickers Instagram et repli TikTok | Désactivé |
| `NEWS_API_KEY` | `.news` | Utiliser `.technews` ou `.space` |
| `GIPHY_API_KEY` | `.gif` | Désactivé |
| `TENOR_API_KEY` | `.emojimix` | Désactivé |
| `TELEGRAM_BOT_TOKEN` | import de packs de stickers Telegram | Désactivé |
| `NASA_API_KEY` | meilleur quota `.apod` | `DEMO_KEY` est utilisé |
| `MICROLINK_API_KEY` | meilleur quota `.ss` | Mode anonyme utilisé |
| `GITHUB_TOKEN` | futur quota GitHub amélioré | Requêtes anonymes utilisées |
| `SHIZO_API_KEY` | ancienne commande `.pies` | Désactivée |

D’autres emplacements sont préparés dans `.env.example` pour TMDB, YouTube, Spotify et RapidAPI. Ils n’activent pas de commande officielle tant que le fournisseur correspondant n’a pas été implémenté.

## Vérification

```bash
npm ci --legacy-peer-deps
npm test
```

Le test vérifie la syntaxe du projet et le routage local des commandes API, sans consommer de quota privé.
