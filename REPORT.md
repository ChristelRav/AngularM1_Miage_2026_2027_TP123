# Guitar Cloud — Rapport technique

> État du dépôt au 30/11/2026 (branche `main`, 58 commits depuis le paquet de départ du 09/09/2026, plus les modifications locales non commitées).
> Ce rapport s'appuie sur le code source, les modèles MongoDB, les routes Express, les services Angular et les tests présents dans le dépôt. Tous les résultats de tests cités ont été obtenus en exécutant réellement les suites le 30/11/2026 (voir §5).

---

## Sommaire

1. [Présentation](#1-présentation)
2. [Fonctionnalités](#2-fonctionnalités)
3. [Architecture et choix techniques](#3-architecture-et-choix-techniques)
4. [Sécurité et gestion des accès](#4-sécurité-et-gestion-des-accès)
5. [Tests et validation](#5-tests-et-validation)
6. [Bilan du développement](#6-bilan-du-développement)

---

## 1. Présentation

Guitar Cloud (nom technique `gpc`, « Guitar Practice Cloud ») est une application web de bibliothèque de *backing tracks* pour guitaristes. Chaque utilisateur importe ses musiques (audio, couverture, catégories) et les écoute dans un lecteur enrichi : forme d'onde, spectre, égaliseur, changement de tonalité et visualiseur MilkDrop en fond. Autour de la bibliothèque personnelle, l'application ajoute une couche sociale : amis, niveaux de confidentialité, découverte, playlists partagées. Elle propose aussi un atelier de création audio, le **Music Lab**.

| Couche | Technologie | Version (package.json) |
|---|---|---|
| Frontend | Angular (composants *standalone*, Signals) | 22.1 |
| UI complémentaire | Angular Material / CDK (dialogues) | 22.2 |
| Visualiseur | butterchurn + butterchurn-presets | 2.6.7 / 2.4.7 |
| Tests frontend | Vitest via `@angular/build:unit-test` | 4.0 |
| Backend | Node.js + Express | Node 24 (testé), Express 5.1 |
| Base de données | MongoDB (Atlas en développement) + Mongoose | Mongoose 9 |
| Upload | Multer | 2.0 |
| Authentification | jsonwebtoken + bcryptjs | 9.0 / 3.0 |
| Tests backend | `node:test` (exécuteur natif de Node) | — |

---

## 2. Fonctionnalités

### 2.1 Fonctionnalités de base

#### Import d'une musique

L'import se fait depuis la page **Backing Tracks** (`/tracks`) : le formulaire envoie une requête `multipart/form-data` à `POST /api/tracks`.

| Champ | Obligatoire | Contrôle frontend | Contrôle backend |
|---|---|---|---|
| `audio` | oui | `accept="audio/*"` | Multer : MIME parmi `audio/mpeg`, `audio/wav`, `audio/x-wav`, `audio/ogg`, `audio/mp4`, `audio/x-m4a` ; 25 Mo max |
| `title` | oui | formulaire | titre non vide |
| `cover` | non | `accept="image/jpeg,image/png,image/webp"` | Multer : JPEG, PNG ou WebP |
| `categoryIds` | non (0..n) | composant `app-category-picker` (tuiles par onglet Genre / Ambiance / Thème) | `validateCategoryIds` : ObjectId valides, catégories existantes et actives |
| `accesId` | non | non envoyé par le formulaire actuel | ObjectId d'un accès existant ; à défaut, accès « privé » |

Le format accepté n'est pas limité au MP3 : WAV, OGG et M4A le sont aussi. Le fichier est écrit sur disque sous un nom aléatoire (`crypto.randomUUID()` + extension) dans `backend/data/uploads/`, et seules les métadonnées vont dans MongoDB. Si la validation échoue après l'écriture (catégorie inconnue, par exemple), les fichiers reçus sont supprimés (`removeUploadedFiles`). Le client suit la progression de l'envoi grâce au backend HTTP `withXhr()` d'Angular, car le backend `fetch` ne rapporte pas la progression d'un upload.

Les catégories (52 par défaut : 21 genres, 13 ambiances, 18 thèmes) sont insérées au démarrage par `ensureDefaultCategories()`, identifiées par leur `slug`, donc sans doublon au redémarrage. Les catégories d'une piste sont modifiables après coup (`PUT /api/tracks/:id/categories`, dialogue `track-categories-dialog`).

#### Lecture

Le composant `app-track-player` télécharge l'audio protégé par JWT (`GET /api/tracks/:id/audio`) sous forme de **Blob**, puis le lit via une `ObjectURL` dans un élément `<audio>`. Comme une balise `<audio src>` ne peut pas envoyer d'en-tête `Authorization`, le fichier est entièrement téléchargé avant la lecture. Les couvertures sont chargées de la même manière (`GET /api/tracks/:id/cover`). Le lecteur affiche :

- la **forme d'onde** complète (`decodeAudioData`), cliquable et navigable au clavier (±5 s) ;
- le **spectre en temps réel** (voir §2.2).

La bibliothèque est paginée (`GET /api/tracks?page&limit`, 20 éléments au plus) et filtrable par origine (`?source=CREATED|IMPORTED`). Depuis la liste, l'utilisateur peut changer l'accès d'une piste, modifier ses catégories, l'ajouter à une playlist ou la supprimer. Une piste supprimée est retirée de toutes les playlists (`$pull`). Son fichier n'est effacé du disque que si plus aucune piste ne l'utilise (cas de l'import par liste, §2.7).

#### Mode nuit

`ThemeService` gère un signal `theme` (`light` / `dark`) :

- valeur initiale : choix mémorisé dans `localStorage`, sinon préférence système (`prefers-color-scheme`) ;
- appliqué par l'attribut `data-theme` sur `<html>`. Tout le style repose sur des variables CSS (`--bg`, `--surface`, `--text`, `--primary`…) redéfinies dans `styles.css` pour chaque thème, ce qui couvre aussi le `color-scheme` d'Angular Material.

### 2.2 Outils audio et visualisation

#### Graphe Web Audio du lecteur

```
<audio> → MediaElementSource → pitch-shifter (AudioWorklet) → 10 × BiquadFilter → AnalyserNode → destination
                                                                                └──→ visualiseur MilkDrop (fond)
```

Un seul `AudioContext` est partagé par toute l'application (`AudioContextService`), car les navigateurs limitent leur nombre. Il est « déverrouillé » (`resume()`) sur un geste utilisateur.

#### Égaliseur 10 bandes

- **Bandes** : 31 Hz à 16 kHz (`EQ_FREQUENCIES`), gains de −12 à +12 dB. Filtres `lowshelf` / `peaking` (Q = 1,4) / `highshelf`, avec un lissage de 30 ms pour éviter les clics quand un curseur bouge.
- **Ambiances prédéfinies** (Rock, Lo-fi…) : stockées en base (collection `equalizerpresets`, 7 au démarrage), pour pouvoir les modifier sans redéployer. Elles sont servies par `GET /api/equalizer-presets`.
- **Réglage personnel** : enregistré dans `users.audioSettings` (`PUT /api/users/me/audio-settings`). Le backend valide la forme (10 bandes, bornes, arrondi au dixième de dB) et l'existence de l'ambiance. Un compte sans réglage reçoit l'égaliseur neutre (`flat`).

#### Changement de tonalité

La tonalité se règle de −12 à +12 demi-tons **sans changer la vitesse**. C'est un `AudioWorkletProcessor` écrit à la main (`public/pitch-shifter.worklet.js`), selon la technique des **deux têtes de lecture** :

- le signal est écrit dans un tampon circulaire, puis relu plus vite ou plus lentement ;
- les deux têtes, décalées d'une demi-fenêtre de 60 ms, se croisent en fondu (sin² + cos² = 1) pour masquer les sauts ;
- coût : environ 30 ms de latence et un léger grain sur les grands écarts ; à 0 demi-ton, le signal passe intact.

Si le navigateur ne peut pas charger le module, `pitchSupported` passe à `false` et la commande est désactivée. La tonalité est enregistrée avec l'égaliseur (`audioSettings.pitch`, entier).

#### Analyseur de spectre

Un `AnalyserNode` est placé **après** l'égaliseur, si bien que le spectre montre ce que l'utilisateur entend réellement. `getByteFrequencyData` est dessiné sur un `<canvas>` à chaque `requestAnimationFrame` pendant la lecture, avec une résolution adaptée aux écrans HiDPI.

#### Visualiseur MilkDrop (Butterchurn)

`app-visualizer-background` affiche en plein écran, derrière l'interface, un rendu MilkDrop WebGL (butterchurn) alimenté par la sortie de l'égaliseur. Points notables :

- **Chargement différé** : `import('butterchurn')` et 7 presets choisis (≈ 7 Ko chacun) ne sont téléchargés qu'à la première lecture avec l'option activée ; le pack complet de presets pèserait environ 12 Mo. Le *build* le confirme : chunk `butterchurn` de 198 Ko, séparé du bundle initial.
- **Palette de l'application** : les couleurs d'origine des presets sont remplacées par une *gradient map* SVG (luminance → variables `--viz-0…5`), différente en thème clair et sombre.
- **Détection de temps fort** propre, sur un minuteur à 50 Hz indépendant du rendu : énergie RMS des basses (< 150 Hz) comparée à sa moyenne glissante, avec gain automatique relatif au pic du morceau. Changement de preset tous les 32 temps (fondu de 1,2 s), ou toutes les 30 s si aucun temps n'est détecté.
- **Accessibilité** : au moins 350 ms entre deux flashs (WCAG 2.3.1), fondu du fond pendant les silences, rendu à 60 % de la résolution pour limiter le coût GPU, pause quand l'onglet est caché.
- **Activation** : par un interrupteur mémorisé dans `localStorage` (`VisualizerService`). La page dédiée `/visualizer` est commentée dans `routes.ts` : le visualiseur n'existe plus que comme fond.

### 2.3 Utilisateurs et système d'amitié

| Fonction | Route | Détails d'implémentation |
|---|---|---|
| Recherche d'utilisateurs | `GET /api/users/search?q=` | 2 à 50 caractères ; regex insensible à la casse **échappée** (`escapeRegex`) ; 20 résultats au plus ; exclut l'utilisateur connecté ; indique `isFriend` |
| Demande d'amitié | `POST /api/friendships` `{email}` ou `{userId}` | refus de soi-même (400), destinataire inconnu (404), déjà amis ou demande en attente (409) ; une demande refusée peut être renvoyée (la relation est réutilisée) |
| Demandes reçues / envoyées | `GET /api/friendships/received`, `/sent` | statut `PENDING` |
| Accepter / refuser | `PATCH /api/friendships/:id/accept`, `/reject` | seul le **destinataire** peut répondre (403 sinon) ; une demande déjà traitée donne 409 |
| Liste d'amis | `GET /api/friends` | relations `ACCEPTED` |
| Musiques d'un utilisateur | `GET /api/users/:userId/tracks` | « public » pour tous, plus « friendly » si ami (§2.4) |

**Modèle `Friendship`** : il n'existe qu'**une seule relation par couple**, quel que soit son statut (`PENDING`, `ACCEPTED`, `REJECTED`). Le couple est normalisé par `orderedPair()` (plus petit identifiant en `user1Id`), et un index unique `{user1Id, user2Id}` garantit l'unicité, même face à deux requêtes simultanées : l'erreur MongoDB 11000 est convertie en 409. `requestedBy` donne le sens de la demande.

**Notifications** : la cloche `app-notification-bell` affiche un badge avec le nombre de demandes reçues en attente, et permet d'accepter ou refuser directement. Elle interroge `GET /api/friendships/received` **toutes les 60 secondes** (*polling*) : il n'y a ni WebSocket ni notification push, donc une invitation apparaît avec au plus une minute de retard.

### 2.4 Confidentialité des musiques

Trois accès sont stockés dans la collection `acces` et créés au démarrage par `ensureDefaultAcces()` (upsert sur le nom). Chaque piste les référence par `tracks.accesId`.

| Accès | Propriétaire | Ami (`Friendship` ACCEPTED) | Autre utilisateur connecté |
|---|---|---|---|
| `privé` | ✅ | ❌ | ❌ |
| `friendly` | ✅ | ✅ | ❌ |
| `public` | ✅ | ✅ | ✅ |

Une nouvelle piste est **privée par défaut** : un hook `pre("validate")` du modèle `Track` affecte l'accès « privé ». Le propriétaire change l'accès avec `PATCH /api/tracks/:id/access`.

**Application côté backend.** La règle n'est jamais déduite d'une donnée envoyée par le client : elle est recalculée à chaque requête à partir du JWT.

- **Routes du propriétaire** (`/api/tracks/...`) : chaque requête filtre sur `{ _id, ownerId: req.auth.sub }`. La piste d'un autre utilisateur répond **404**, ce qui ne révèle pas son existence.
- **`findVisibleOwner()`** (pages d'un autre utilisateur) : calcule `isFriend` via `friendIdsOf()`, puis ne charge que les accès autorisés (`public`, plus `friendly` si ami). La requête MongoDB filtre `accesId: { $in: … }`, si bien que les pistes privées ne sortent jamais de la base.
- **`trackVisibilityFor(viewerId)`** : prépare en 2 requêtes (amis et accès) un prédicat `track → boolean`, réutilisé pour l'ajout aux playlists et la lecture via une playlist.
- **Fichiers** : `GET /api/users/:userId/tracks/:trackId/audio|cover` **refait les mêmes contrôles** à chaque téléchargement. Connaître l'URL d'un fichier ne suffit donc pas pour le lire.
- **Pas de nom de stockage exposé** : `storedName` et `coverStoredName` sont en `select: false`, et les réponses ne contiennent que des URL d'API.

### 2.5 Playlists

**Modèle.** `Playlist { ownerId, name (1–80), trackIds[], sharedWith[] }`. Des validateurs refusent les doublons dans `trackIds` et `sharedWith`, et empêchent le propriétaire de figurer dans `sharedWith`. Deux index servent les recherches : `{ownerId, updatedAt}` et `{sharedWith}`.

| Action | Route | Qui |
|---|---|---|
| Lister mes playlists / celles partagées avec moi | `GET /api/playlists`, `GET /api/playlists/shared` | connecté |
| Créer, renommer, supprimer | `POST /api/playlists`, `PATCH`, `DELETE /api/playlists/:id` | propriétaire |
| Ajouter ou retirer une musique | `POST /api/playlists/:id/tracks`, `DELETE …/tracks/:trackId` | propriétaire |
| Écouter une musique de la playlist | `GET /api/playlists/:id/tracks/:trackId/audio\|cover` | propriétaire ou invité |
| Gérer le partage | `GET`, `POST /api/playlists/:id/shares`, `DELETE …/shares/:userId` | propriétaire |

- **Musiques d'autres utilisateurs** : `POST …/tracks` accepte toute piste que l'utilisateur **a le droit de voir** (`trackVisibilityFor`) : les siennes, les publiques et les « friendly » de ses amis. Une piste privée d'un autre utilisateur répond 404. Un ajout en double répond 409, par une mise à jour atomique `trackIds: { $ne: trackId }`.
- **Contrôle d'accès** : `findPlaylistFor()` centralise les droits. Le propriétaire a tous les droits. L'invité doit figurer dans `sharedWith` **et être toujours ami** avec le propriétaire, et n'a qu'un accès en lecture : une tentative de modification répond 403. Pour tous les autres, la réponse est 404.

**Fonctionnement actuel du partage et limitations :**

- Le partage est **réservé aux amis** (`POST …/shares` vérifie que chaque destinataire est ami) et l'invité est **en lecture seule** : pas de playlist collaborative.
- Un **ancien ami perd l'accès immédiatement**, car l'amitié est revérifiée à chaque requête. Il n'est retiré de `sharedWith` que lorsque le propriétaire consulte la liste du partage (nettoyage paresseux dans `GET …/shares`).
- **Musiques de tiers** : quand une playlist contient la piste d'un tiers, l'invité ne la voit que s'il a lui-même le droit de l'écouter. Exemple : une piste « friendly » de Clara n'est pas montrée à un invité qui n'est pas ami avec Clara.
- **Musiques du propriétaire** : elles suivent les droits de la playlist (`publicPlaylists`). Un ami invité peut donc écouter, via la playlist, une piste que le propriétaire a laissée **privée**. Ce choix est assumé dans le code (le partage vaut autorisation), mais il faut le connaître.
- Pas de rôle intermédiaire (éditeur), pas de partage public par lien, pas de réordonnancement des pistes par l'interface.

### 2.6 Découvrir

`GET /api/discover/tracks?source=public|friends&page&limit` (10 par page par défaut, 20 au plus) :

- **`public`** : pistes d'accès `public` de **tous les autres** utilisateurs (`ownerId: { $ne: me }`) ;
- **`friends`** : pistes `public` **et** `friendly` des amis (`ownerId: { $in: amis }`).

Le tri est `{createdAt: -1, _id: -1}`. Le `_id` sert de clé de départage pour garder une pagination stable, et un index `{accesId, createdAt}` accélère la requête. Chaque élément porte son propriétaire, ses catégories et des URL de fichiers qui passent par les routes contrôlées du §2.4. La page Angular `/discover` propose les deux onglets, la lecture et l'ajout à une playlist (dialogue Material).

### 2.7 Import de listes de musiques

L'objectif est de peupler rapidement une bibliothèque de démonstration : **un fichier TXT** (un titre par ligne) et **un fichier audio** produisent **une piste par titre**, qui partagent toutes le même fichier.

> Précision : l'interface accepte **un seul fichier TXT par import** (`<input type="file" accept=".txt">` sans `multiple`). Importer plusieurs listes revient à répéter l'opération.

**Côté frontend** (`batch-import.utils.ts`, fonctions pures testées) :
- lecture locale du TXT (`File.text()`, 256 Ko max), suppression du BOM, gestion des fins de ligne CRLF, LF et CR ;
- lignes vides et commentaires `#` ignorés, numérotation retirée (`1. `, `02 - `, `- `, `•`) ;
- doublons retirés (insensibles à la casse **et aux accents**), titres coupés à 200 caractères, 100 titres au plus ; un aperçu indique les titres retenus, les doublons et les titres tronqués ;
- vérification de l'audio : extension, type MIME et taille (25 Mo), avant tout envoi.

**Côté backend** (`POST /api/tracks/batch`) :
- Multer reçoit un seul fichier `audio` et le champ `titles` répété ; `parseBatchTitles()` refait toutes les validations côté serveur ;
- les N documents `tracks` sont créés avec le **même `storedName`** : le fichier n'est écrit qu'une fois, et l'index `{storedName: 1}` rend rapide la vérification « fichier encore utilisé ? » ;
- l'opération est **tout ou rien** : en cas d'erreur, aucune piste n'est conservée et le fichier reçu est supprimé ;
- `accesId` et `categoryIds` sont acceptés par l'API, mais **l'interface actuelle ne les envoie pas** : les pistes importées sont donc privées et sans catégorie, et se modifient ensuite une par une.

### 2.8 Music Lab

Page `/music-lab` : trois outils, plus la liste « Mes créations ». Tout le traitement audio se fait **dans le navigateur**, sur des échantillons bruts (`Float32Array` par canal), grâce aux fonctions pures de `shared/utils/audio-processing.ts`. Les fichiers d'origine ne sont **jamais modifiés** : chaque création est un nouveau fichier.

| Outil | Entrée | Traitement | Limites |
|---|---|---|---|
| **Superposition** (`lab-mixer`) | 2 à 6 pistes de la bibliothèque | `mixAudio()` : chaque piste est multipliée par son gain et décalée de son instant de départ ; une piste mono est jouée sur les deux canaux ; en cas de saturation, **tout le mix est normalisé** juste sous 1, ce qui évite la distorsion et garde la balance entre pistes | 6 pistes, 8 min |
| **Découpage** (`lab-trimmer`) | 1 piste | forme d'onde (`computePeaks`, 160 barres), bornes de début et de fin au dixième de seconde, `sliceAudio()` | 0,5 s minimum |
| **Enregistrement** (`lab-recorder`) | microphone | `getUserMedia` avec **annulation d'écho, réduction de bruit et gain automatique désactivés** (ils dégraderaient le son d'un instrument), `MediaRecorder`, vumètre d'entrée, réécoute, puis décodage | 8 min |

L'aperçu du mix est le **résultat réel** : ce sont les mêmes échantillons que le fichier enregistré.

**Enregistrement d'une création.** `LabService.saveCreation()` encode le résultat en **WAV PCM 16 bits** (`encodeWav`), un format lisible partout et sans dépendance d'encodage, puis l'envoie à `POST /api/tracks/created`. Le backend dispose d'une instance Multer dédiée : WAV uniquement, **100 Mo** maximum (un WAV pèse environ 10 Mo par minute, la limite de 25 Mo des imports s'arrêterait vers 2 min 30). Il crée un document `tracks` avec `sourceType: "CREATED"`. Cette valeur est **imposée par le serveur** : un `sourceType` envoyé par le client est ignoré.

**« Mes créations ».** Cette liste n'est pas une collection séparée : c'est `GET /api/tracks?source=CREATED` sur la collection `tracks`. Une création se lit, se partage, se catégorise et se supprime donc comme n'importe quelle piste, et un lien l'ouvre dans Backing Tracks. Le formulaire d'enregistrement ne demande que le titre : une création est **privée et sans catégorie** à sa naissance. Le champ `sourceType` est indépendant de l'accès. Les pistes antérieures à ce champ sont traitées comme `IMPORTED`, avec une migration idempotente `npm run migrate:tracks-source` (option `--dry-run`) qui ne modifie pas `updatedAt`.

### 2.9 Tableau de bord

La page `/dashboard` (page d'accueil) affiche trois indicateurs, les 4 dernières musiques, les dernières activités et une répartition par catégorie. L'ensemble peut être **filtré par une ou plusieurs catégories**.

| Indicateur | Calcul (route `GET /api/tracks/stats`) |
|---|---|
| Musiques importées | `total − created` : les anciennes pistes sans `sourceType` sont comptées comme imports |
| Playlists | sans filtre : toutes les playlists de l'utilisateur ; avec filtre : celles qui contiennent au moins une piste retenue |
| Musiques enregistrées | pistes dont `sourceType = "CREATED"`, c'est-à-dire les créations du Music Lab |
| Répartition par catégorie | nombre de pistes par catégorie **active**, trié par nombre décroissant |

Le calcul est **une seule agrégation MongoDB** (`$match` puis `$facet`) limitée à `ownerId = utilisateur du JWT` :

- le filtre `categoryIds: { $in: [...] }` est une **union** : une piste qui appartient à plusieurs catégories sélectionnées n'est comptée **qu'une fois** dans les totaux ;
- pour la répartition, `$setUnion` élimine une éventuelle catégorie en double dans une même piste avant le `$unwind`.

Côté interface (`app-category-filter`) :
- menu déroulant avec cases à cocher, recherche insensible aux accents, compteur de pistes par catégorie et option « Toutes les catégories » ;
- filtres actifs sous forme de chips amovibles et bouton « Réinitialiser » ;
- le filtre est conservé dans l'URL (`?categories=…`) sans rechargement de page, et une requête obsolète est annulée quand le filtre change.

Sans filtre, les chiffres sont identiques à ceux de la version précédente du tableau de bord.

---

## 3. Architecture et choix techniques

### 3.1 Vue d'ensemble

```
┌───────────────────────── Navigateur ─────────────────────────┐
│ Angular 22 (SPA)                                              │
│  composants ─ services (HttpClient) ─ intercepteur JWT        │
│  Web Audio : lecteur, EQ, pitch (AudioWorklet), analyseur,    │
│              Music Lab, butterchurn (WebGL)                   │
└──────────────┬────────────────────────────────────────────────┘
               │ REST/JSON + multipart   (proxy dev : /api → :3000)
┌──────────────▼────────────────────────────────────────────────┐
│ Node.js / Express 5 (backend/src/app.js)                      │
│  log HTTP → CORS → JSON → auth (JWT) → Multer → handlers      │
│  → Mongoose → gestionnaire d'erreurs central                  │
└──────┬──────────────────────────────────────┬─────────────────┘
       │ Mongoose                             │ fs (sendFile)
┌──────▼──────────────┐              ┌────────▼────────────────────┐
│ MongoDB (Atlas)     │              │ backend/data/uploads/       │
│ métadonnées         │              │ audio + couvertures (privés)│
└─────────────────────┘              │ uploads/categories (public) │
                                     └─────────────────────────────┘
```

**Pourquoi séparer fichiers et métadonnées ?** MongoDB est fait pour les documents interrogeables, pas pour des fichiers audio de plusieurs Mo. Le disque sert les fichiers efficacement (`res.sendFile`), MongoDB garde les données à filtrer, paginer et agréger.

### 3.2 Frontend Angular

- **Composants *standalone***, regroupés en un dossier par composant (TS, HTML, CSS) : pages dans `components/`, briques réutilisables dans `shared/components/` (lecteur, égaliseur, dialogues, filtres, cloche…).
- **État par Signals** (`signal`, `computed`, `effect`, `input`, `model`, `output`) : pas de bibliothèque de *store*. Les services `providedIn: 'root'` portent l'état partagé (utilisateur et jeton, thème, réglages audio, visualiseur, source audio en cours). Ce choix suit l'approche recommandée par Angular 22 : la réactivité est fine et sans code d'abonnement superflu.
- **RxJS** : il reste utilisé pour le HTTP, avec des `subscribe({ next, error })` explicites aux frontières, comme le demandent les consignes du projet, et pour certains enchaînements (`expand` / `reduce` pour charger toute la bibliothèque dans le Music Lab).
- **Contrôle de flux natif** (`@if`, `@for`, `@let`) et formulaires réactifs pour la connexion et l'inscription.
- **Angular Material** est limité aux **dialogues** (`MatDialog`) ; le reste de l'interface utilise des styles maison basés sur des variables CSS, ce qui permet le thème clair/sombre.
- **Routage** : toutes les pages sauf `/login` et `/register` sont protégées par `authGuard`.
- **Proxy de développement** : `proxy.conf.json` redirige `/api` et `/uploads/categories` vers `localhost:3000`, de sorte qu'il n'y a pas d'URL en dur côté client.

### 3.3 Backend Node.js / Express

- Toute l'application est construite par `createApp()` **sans ouvrir de port**. `server.js` ouvre le port après connexion à MongoDB et initialise les données (compte de démonstration, accès, catégories, ambiances d'égaliseur, index) ; les tests montent la même application sur un port aléatoire.
- **Chaîne de traitement** : journal HTTP (méthode, URL, statut, durée, sans corps de requête) → `cors()` → `express.json()` → `auth` par route → Multer pour les uploads → handler → `next(error)` vers un **gestionnaire d'erreurs central**. Celui-ci traduit les erreurs Multer, de validation, de doublon et de `CastError` en 400, 409 ou 404.
- **Choix de structure** : toutes les routes sont dans un seul fichier, `app.js` (≈ 1 980 lignes), avec des fonctions d'aide factorisées (`findPlaylistFor`, `findVisibleOwner`, `trackVisibilityFor`, `validateTrackOptions`…). C'est simple à suivre pour un projet de TP, mais c'est la première dette à résorber (§6.4).
- **Scripts de migration** idempotents, avec simulation `--dry-run` : accès des anciennes pistes, passage des catégories de l'ancienne collection de liaison `trackcategories` à `tracks.categoryIds` (copie, vérification puis suppression), origine `sourceType`.

### 3.4 Base de données MongoDB

| Collection | Champs principaux | Relations | Index notables |
|---|---|---|---|
| `users` | `name`, `email` (unique, minuscules), `passwordHash` (`select:false`), `audioSettings` (sous-document) | — | `email` unique |
| `tracks` | `title`, `originalName`, `storedName`*, `mimeType`, `size`, `coverStoredName`*, `coverMimeType`, `sourceType`, timestamps | `ownerId → users`, `accesId → acces`, `categoryIds[] → categories` | `{ownerId, createdAt}`, `{ownerId, sourceType, createdAt}`, `{accesId, createdAt}`, `{storedName}` |
| `acces` | `accesName` (unique) | — | `accesName` unique |
| `categories` | `name`, `slug` (unique), `type` (GENRE/MOOD/THEME), `description`, `image{url,alt}`, `isActive` | `parentId → categories` (ex. Métal → Rock) | `slug` unique, `type` |
| `friendships` | `status`, timestamps | `user1Id`, `user2Id`, `requestedBy → users` | `{user1Id, user2Id}` unique, `{user1Id, status}`, `{user2Id, status}` |
| `playlists` | `name`, timestamps | `ownerId → users`, `trackIds[] → tracks`, `sharedWith[] → users` | `{ownerId, updatedAt}`, `{sharedWith}` |
| `equalizerpresets` | `slug` (unique), `label`, `bands[10]`, `order`, `isActive` | référencée par `users.audioSettings.preset` | `{isActive, order}` |

\* Champs jamais exposés par l'API.

**Choix de modélisation :**
- **Références dans des tableaux** (`tracks.categoryIds`, `playlists.trackIds`, `playlists.sharedWith`) plutôt que des collections de liaison. Les relations n‑n sont petites et toujours lues depuis leur propriétaire, d'où une seule requête par lecture. Le projet a d'ailleurs **migré** d'une collection `trackcategories` vers `tracks.categoryIds`.
- **Accès en collection** plutôt qu'en `enum` : un accès peut être ajouté sans changer le schéma (`POST /api/acces`), et les pistes le référencent par `_id`.
- **Réglages audio intégrés** au document `users` : ils sont lus et écrits avec l'utilisateur et n'ont pas d'existence propre.
- **Requêtes groupées** : `categoriesForTracks()` charge les catégories de toute une page en une seule requête, ce qui évite le problème des N+1 requêtes.

### 3.5 Authentification et utilisateurs

- **Inscription** : le mot de passe passe par un *virtual* `password`, puis est haché avec **bcrypt** (10 tours) dans un hook `pre("validate")`. Le hash est en `select: false` et n'est jamais renvoyé : `toPublic()` ne renvoie que `id`, `name`, `email` et `createdAt`.
- **Connexion** : JWT signé HS256, `{ sub: userId, email }`, valable **2 h**. Le secret vient de `JWT_SECRET`, avec une valeur de repli de développement dans le code.
- **Côté client** : le jeton est stocké dans `localStorage` et ajouté par `authInterceptor` (`Authorization: Bearer …`). Sur une réponse 401 avec le jeton courant, l'intercepteur déconnecte et redirige vers `/login`. `authGuard` redirige vers `/login?returnUrl=…`.
- Un compte de démonstration (`demo@example.com`) est créé au démarrage s'il n'existe pas.

### 3.6 Fichiers audio et images

| Type | Stockage | Accès |
|---|---|---|
| Audio importé | `data/uploads/<uuid>.<ext>`, 25 Mo, 6 types MIME | routes authentifiées uniquement |
| Création du Music Lab | même dossier, WAV, 100 Mo | idem |
| Couverture | même dossier, JPEG/PNG/WebP | idem |
| Image de catégorie | `data/uploads/categories/<slug>.jpg` | **statique public** (`/uploads/categories`, sans index de dossier) : une balise `<img>` n'envoie pas de JWT, et ces images ne sont pas sensibles |

Les noms de stockage sont générés par le serveur, ce qui empêche le *path traversal* et les collisions. Le nom d'origine n'est conservé qu'en métadonnée. Un test vérifie que `/uploads/song.mp3` et `/uploads/categories/../song.mp3` répondent 404.

### 3.7 Communication REST

Le contrat complet est documenté dans [`API_CONTRACT.md`](API_CONTRACT.md) : 44 routes Express, toutes préfixées par `/api` et authentifiées, sauf `health`, `register` et `login`. Conventions :
- **pagination** uniforme `{ items, page, limit, total, pages }`, avec `limit` borné à 20 ;
- **codes** : 201 création, 204 suppression, 400 validation, 401 sans jeton ou jeton invalide, 403 action interdite à un invité, 404 ressource inconnue **ou non autorisée**, 409 conflit ;
- **messages d'erreur en français**, affichables tels quels (`httpErrorMessage` côté client) ;
- **multipart** pour les fichiers, JSON pour le reste.

### 3.8 Bibliothèques et outils audio

L'application n'utilise **aucune bibliothèque audio tierce hors butterchurn** : tout repose sur les API natives du navigateur.

| Besoin | Outil |
|---|---|
| Décodage | `AudioContext.decodeAudioData` |
| Égaliseur | `BiquadFilterNode` (×10) |
| Tonalité | `AudioWorkletNode` (processeur maison) |
| Spectre / temps forts | `AnalyserNode` (+ filtre passe-bas pour les basses) |
| Mix, découpe, WAV | fonctions TypeScript pures sur `Float32Array` |
| Micro | `getUserMedia` + `MediaRecorder` |
| Visualisation | butterchurn (WebGL) |
| Dessin | `<canvas>` 2D, `requestAnimationFrame`, `ResizeObserver` |

Ce choix évite des dépendances lourdes, et rend le traitement **testable** : `audio-processing.spec.ts` vérifie le mix, la découpe et l'en-tête WAV sur des échantillons connus.

### 3.9 États et interactions

- **Chargement et erreur** : chaque page expose des signaux `loading`, `error` et des données, avec des états vides explicites, une bannière d'erreur et un bouton « Réessayer ».
- **Mises à jour locales** : la liste est mise à jour sans rechargement complet. Si une suppression échoue avec 404, l'élément est retiré quand même (`TrackRemovalError.trackGone`).
- **Opérations longues** : barre de progression d'upload, annulation des requêtes obsolètes (tableau de bord).
- **Accessibilité** : libellés ARIA, `aria-live`, navigation clavier sur la forme d'onde et les menus ; `prefers-reduced-motion` est pris en compte dans les composants animés (visualiseur, Music Lab, import par liste, tableau de bord).

---

## 4. Sécurité et gestion des accès

### 4.1 Frontend ou backend : qui contrôle quoi ?

| Contrôle | Frontend | Backend (fait foi) |
|---|---|---|
| Être connecté | `authGuard` (confort de navigation) | middleware `auth` : signature et expiration du JWT sur chaque route privée |
| Identité | jeton dans `localStorage` | **toujours** `req.auth.sub` ; jamais un identifiant envoyé dans le corps |
| Propriété d'une piste | boutons masqués | filtre `{ _id, ownerId: req.auth.sub }` ; 404 sinon |
| Visibilité privé / friendly / public | affichage du badge d'accès | `findVisibleOwner`, `trackVisibilityFor`, revérifiés sur **chaque fichier** servi |
| Amitié | boutons selon le statut | index unique du couple, seul le destinataire répond, 409 sur doublon |
| Playlist partagée | actions de modification masquées pour l'invité | `findPlaylistFor` : invité dans `sharedWith` **et** toujours ami ; 403 pour une écriture, 404 pour un étranger |
| Fichiers | `accept`, taille et extension (import par liste) | Multer : type MIME, taille, nom aléatoire ; nettoyage en cas d'échec |
| Saisies | validations de formulaire | ObjectId vérifiés, regex échappée, bornes de pagination, validation Mongoose, `parseCategoryFilter` |

Les contrôles du frontend améliorent l'expérience utilisateur, mais **aucun n'est une barrière de sécurité**. Toutes les règles sont réappliquées par le serveur.

### 4.2 Mécanismes en place

- **Mots de passe** : hachage bcrypt, jamais renvoyés ni journalisés. Les logs ne contiennent ni jeton, ni mot de passe, ni URI MongoDB, conformément aux consignes du dépôt.
- **Protection contre l'énumération** : une ressource d'un autre utilisateur ou une playlist non partagée répond **404**, pas 403, pour ne pas confirmer son existence.
- **Injection NoSQL** : les identifiants sont validés (`mongoose.isValidObjectId`, regex sur 24 caractères hexadécimaux pour le filtre de catégories), la recherche par nom est échappée, et les filtres sont construits côté serveur.
- **Fichiers privés** : il n'existe aucune route statique vers les fichiers audio ou les couvertures.
- **Confidentialité dans les amitiés** : une `Friendship` ne renvoie que le **nom** de l'autre utilisateur.

### 4.3 Points d'attention (constatés dans le code)

| Constat | Impact | Piste |
|---|---|---|
| `GET /api/users/search` renvoie l'**email** des utilisateurs trouvés (affiché dans la page de recherche) | n'importe quel utilisateur connecté peut collecter des emails par recherche de nom | ne renvoyer que `id` et `name` |
| `cors()` sans liste d'origines | toute origine peut appeler l'API (avec un jeton valide) | restreindre à l'origine du frontend |
| Secret JWT de repli dans le code (`tp1-development-secret`) si `JWT_SECRET` est absent | jetons forgeables si la variable est oubliée | refuser de démarrer sans secret |
| Jeton dans `localStorage`, durée 2 h, sans *refresh* ni révocation | exposé en cas de faille XSS ; déconnexion forcée toutes les 2 h | cookie `HttpOnly`, *refresh token* |
| Pas de limitation de débit ni d'en-têtes de sécurité (aucun `helmet` ni *rate limit*) | force brute possible sur `/auth/login` | `express-rate-limit`, `helmet` |
| Contrôle des fichiers par **type MIME déclaré** uniquement | un fichier mal étiqueté est accepté (jamais exécuté, seulement servi) | vérifier la signature (*magic bytes*) |
| Pistes privées du propriétaire **lisibles par les amis invités** d'une playlist | choix de conception (§2.5), peut surprendre | avertir l'utilisateur, ou appliquer l'accès de la piste |

---

## 5. Tests et validation

### 5.1 Inventaire

**Backend** : 13 fichiers dans `backend/test/`, exécutés par `node --test`. Ils combinent :
- des **tests unitaires** (schémas, validateurs, fonctions de parsing, migrations avec de faux modèles) ;
- des **tests d'API sans base** : routes protégées (401), validation rejetée avant MongoDB ;
- des **tests d'intégration** qui demandent une vraie base (`MONGODB_TEST_URI`) et sont **ignorés** sans elle.

| Fichier | Tests | Contenu principal |
|---|---|---|
| `api.test.js` | 6 | santé, schémas, 401 sur les accès, migration des accès, intégration accès et upload |
| `audio-settings.test.js` | 4 | égaliseur : 401, validation, arrondi, persistance |
| `batch-import.test.js` | 3 | 401, fichier partagé (index non unique), import par liste en intégration |
| `categories.test.js` | 8 | 401, dossier public limité, seed 52 catégories, schémas, migration `trackcategories` |
| `dashboard-stats.test.js` | 4 | filtre de catégories, union sans double comptage, playlists filtrées, 400/401 |
| `discover.test.js` | 3 | 401, source invalide, index, contenu public / amis |
| `equalizer-presets.test.js` | 4 | 401, ambiances par défaut, schéma |
| `friendships.test.js` | 4 | 401, schéma, index unique, refus de soi-même, cycle complet |
| `lab-creations.test.js` | 2 | 401, création WAV `CREATED` en intégration |
| `playlist-other-tracks.test.js` | 1 | ajout de pistes publiques et friendly, refus des privées, fuite vers un invité non ami |
| `playlists.test.js` | 3 | 401, schéma, cycle complet et partage |
| `track-source.test.js` | 4 | schéma `sourceType`, migration, filtre `?source` |
| `user-tracks.test.js` | 3 | 401, requêtes invalides, visibilité public / friendly |

**Frontend** : 18 fichiers `*.spec.ts` (Vitest + `TestBed` + `HttpTestingController`), soit **82 tests**. Ils couvrent les pages (tableau de bord, Découvrir, Music Lab, playlists, profil, recherche, Backing Tracks, musiques d'un utilisateur, mixeur), les composants partagés (import par liste, égaliseur, cloche de notifications, ajout à une playlist, barre latérale), `EqualizerService` et les fonctions de traitement audio. Les requêtes HTTP sont simulées : ces tests vérifient le comportement de l'interface et les appels émis, **pas** le serveur réel.

**Ce qui n'existe pas** : aucun test de bout en bout (Cypress, Playwright), aucun test de charge, aucun test des composants `track-player`, `visualizer-background`, `lab-trimmer` et `lab-recorder` (qui dépendent de Web Audio, WebGL et du micro), ni du processeur `pitch-shifter.worklet.js`. Il n'y a pas non plus de tests de sécurité dédiés au-delà des tests d'autorisation listés ci-dessus.

### 5.2 Résultats réels (exécutions du 30/11/2026)

#### Backend

| Exécution | Total | ✅ Réussis | ❌ Échoués | ⏭ Ignorés |
|---|---|---|---|---|
| `npm test` **sans** base de test (configuration par défaut) | 49 | 36 | 0 | 13 |
| `npm test` avec une base MongoDB locale **initialisée** (accès, catégories et ambiances créés par les fonctions de seed du projet) | 51\* | 47 | 4\* | 0 |

\* Le décompte de `node --test` compte aussi comme « test » chaque **fichier** en échec. Les 4 échecs correspondent donc à **2 tests réels** :

1. `api.test.js` (ligne 284), « création, migration et populate des accès » : le test change lui-même l'accès de la piste en « privé » (ligne 230) puis vérifie qu'elle a toujours l'accès personnalisé. L'assertion est **périmée par rapport au scénario du test**, et ne signale pas de défaut de l'application.
2. `playlist-other-tracks.test.js` (ligne 79) : le test crée des documents `Track` **sans fichier sur disque**, puis vérifie que la lecture n'est pas en 404. `sendFile` échoue en `ENOENT`, qu'Express transforme en 404. L'échec vient de la **préparation du test**. Les assertions d'autorisation qui le précèdent (ajout de pistes publiques et friendly, refus d'une piste privée) **passent**.

Remarques sur l'environnement d'exécution :
- Sur une base **vide**, 7 fichiers d'intégration échouent en plus, car ils supposent la base déjà initialisée comme le fait `server.js` au démarrage (« L'accès privé par défaut n'est pas configuré », ambiances absentes). Il faut donc lancer le backend une fois, ou ses fonctions de seed, sur la base de test avant les tests d'intégration.
- Exécutés ensemble sur la même base, les fichiers tournent en parallèle et peuvent se gêner ; les résultats ci-dessus sont identiques fichier par fichier.
- Les tests n'ont **pas** été lancés contre la base Atlas de développement, pour ne pas en modifier les données.

#### Frontend

| Exécution | Résultat |
|---|---|
| `npm test` (`ng test --watch=false`) | ❌ **ne démarre pas** : `Configuration 'development' for target 'build' in project 'gpc' is not set in the workspace` (configuration `angular.json` incomplète) |
| `npx ng test --watch=false --build-target=gpc:build` | ✅ **18/18 fichiers, 82/82 tests réussis**, 0 échec, 0 ignoré |

#### Builds

| Cible | Commande | Résultat |
|---|---|---|
| Frontend | `npm run build` (`ng build`) | ✅ réussi, sans erreur ni avertissement ; bundle initial 984 Ko (≈ 205 Ko transférés), butterchurn et les presets en *chunks* différés |
| Backend | pas d'étape de build (JavaScript ESM exécuté directement) ; vérification `node --check` des 18 fichiers de `src/` | ✅ 18/18 sans erreur de syntaxe |

### 5.3 Synthèse de la validation

| Domaine | Validé par des tests automatiques | Remarque |
|---|---|---|
| Authentification obligatoire | ✅ (401 vérifié sur chaque groupe de routes) | |
| Visibilité privé / friendly / public | ✅ (`user-tracks`, `discover`, `playlist-other-tracks`) | |
| Amitiés | ✅ schéma et cycle complet | |
| Playlists et partage | ✅ / ⚠️ | 1 test en échec, à cause de sa préparation |
| Import, import par liste, créations | ✅ | |
| Tableau de bord filtré | ✅ backend et frontend | |
| Traitement audio (mix, découpe, WAV) | ✅ fonctions pures | |
| Lecteur, égaliseur en direct, pitch, visualiseur, micro | ❌ pas de test automatique | vérifiés uniquement manuellement |

---

## 6. Bilan du développement

### 6.1 Fonctionnalités implémentées

| Domaine | État |
|---|---|
| Import (titre, audio MP3/WAV/OGG/M4A, couverture, catégories multiples) | ✅ |
| Lecture avec forme d'onde et spectre | ✅ |
| Mode nuit (préférence système et mémorisée) | ✅ |
| Égaliseur 10 bandes, ambiances en base, réglage sauvegardé | ✅ |
| Changement de tonalité sans changement de tempo | ✅ (si AudioWorklet est disponible) |
| Visualiseur MilkDrop (butterchurn) synchronisé sur le rythme | ✅ |
| Recherche d'utilisateurs, demandes d'amitié, notifications | ✅ (notifications par *polling*) |
| Accès privé / friendly / public appliqués côté serveur | ✅ |
| Playlists avec pistes de tiers autorisées, partage avec des amis | ✅ |
| Découvrir (public et amis) | ✅ |
| Tableau de bord (3 indicateurs, répartition, filtre multi-catégories) | ✅ |
| Import par liste (TXT et audio) | ✅ |
| Music Lab : superposition, découpage, enregistrement, « Mes créations » | ✅ |

### 6.2 Fonctionnalités partiellement implémentées

- **Import par liste** : un seul TXT par import ; l'accès et les catégories, pourtant acceptés par l'API, ne peuvent pas être choisis dans l'interface.
- **Import individuel** : l'accès ne peut pas être choisi au moment de l'import (toujours « privé »), seulement après.
- **Créations du Music Lab** : seul le titre est demandé ; l'accès et les catégories se règlent ensuite dans Backing Tracks.
- **Notifications** : uniquement les demandes d'amitié reçues, par interrogation toutes les 60 s ; rien pour un partage de playlist ou une demande acceptée.
- **Partage de playlists** : lecture seule, amis uniquement, pas de réordonnancement des pistes.
- **Page Visualiseur dédiée** : route désactivée ; le visualiseur n'existe qu'en fond.

### 6.3 Limitations connues

- **Lecture** : le fichier audio entier est téléchargé avant lecture (Blob), sans streaming par plages HTTP (`Range`), ce qui pénalise les gros fichiers et les connexions lentes.
- **Music Lab** : tout le traitement se fait en mémoire dans le navigateur. Les créations sont des WAV non compressés (≈ 10 Mo/min, 8 min et 100 Mo maximum), et la bibliothèque proposée aux outils est limitée à 200 pistes.
- **Stockage des fichiers** : disque local du serveur, non adapté à plusieurs instances, sans sauvegarde.
- **Sécurité** : voir le tableau du §4.3 (email exposé par la recherche, CORS ouvert, pas de limitation de débit, jeton dans `localStorage`).
- **Tests** : `npm test` du frontend ne démarre pas sans option, 2 tests backend sont à corriger, les tests d'intégration supposent une base initialisée, et il n'y a aucun test de bout en bout.
- **Maintenabilité** : `backend/src/app.js` concentre près de 2 000 lignes de routes.

### 6.4 Pistes d'amélioration

1. **Qualité et tests** : ajouter la configuration `development` dans `angular.json` ; corriger les deux tests backend ; ajouter un `before()` qui initialise la base de test ; ajouter des tests de bout en bout (Playwright) des parcours principaux.
2. **Architecture backend** : découper `app.js` en routeurs Express par domaine (`auth`, `tracks`, `friendships`, `playlists`, `discover`) et en middlewares de validation réutilisables.
3. **Sécurité** : retirer l'email de la recherche, restreindre CORS, ajouter `helmet` et une limitation de débit sur l'authentification, exiger `JWT_SECRET`, vérifier la signature des fichiers.
4. **Lecture** : servir l'audio avec prise en charge de `Range` via une URL signée de courte durée, pour lire en streaming sans exposer le JWT.
5. **Interface** : choix de l'accès et des catégories à l'import (individuel, par liste, Music Lab) ; notifications élargies, éventuellement en temps réel (SSE ou WebSocket).
6. **Music Lab** : export compressé (Opus ou MP3 via `MediaRecorder` ou WebCodecs), traitement dans un Web Worker pour ne pas bloquer l'interface, superposition d'un enregistrement micro sur une *backing track* en synchronisation.
7. **Stockage** : stockage objet (S3 ou GridFS) pour les fichiers, afin de permettre la mise à l'échelle et la sauvegarde.
