# Contrat HTTP - TP1

Base : `/api`. Sauf inscription et connexion, envoyer `Authorization: Bearer <token>`.

Le contrat HTTP ne dépend pas du choix de persistance : le backend fourni utilise Mongoose et MongoDB. MongoDB conserve les utilisateurs et métadonnées ; les octets des fichiers audio restent sur le disque du serveur.

| Méthode | Route | Requête | Réponse principale |
|---|---|---|---|
| GET | `/health` | - | `{ "status": "ok" }` |
| POST | `/auth/register` | `{name,email,password}` | `201 {token,user}` |
| POST | `/auth/login` | `{email,password}` | `200 {token,user}` |
| GET | `/users/me` | JWT | `200 User` |
| PUT | `/users/me` | `{name}` + JWT | `200 User` |
| GET | `/equalizer-presets` | JWT | `200 EqualizerPreset[]` : ambiances communes actives, dans l'ordre d'affichage |
| GET | `/users/me/audio-settings` | JWT | `200 AudioSettings` de l'utilisateur (égaliseur par défaut s'il n'en a pas) |
| PUT | `/users/me/audio-settings` | `{preset, bands, pitch}` + JWT | `200 AudioSettings` enregistré |
| GET | `/users/search?q=clara` | JWT | `200 UserSearchResult[]`, utilisateurs dont le nom contient `q` |
| GET | `/discover/tracks?source=public&page=1&limit=10` | JWT | `200 DiscoverPage` : musiques publiques des autres (`public`) ou des amis (`friends`), les plus récentes d'abord |
| GET | `/users/:userId/tracks?page=1&limit=5` | JWT | `200 UserTracksPage` : pistes visibles de l'utilisateur (`public`, plus `friendly` si ami) |
| GET | `/users/:userId/tracks/:trackId/audio` | JWT | flux audio d'une piste visible |
| GET | `/users/:userId/tracks/:trackId/cover` | JWT | image de couverture d'une piste visible |
| GET | `/acces` | JWT | `200 Acces[]`, triés par nom |
| POST | `/acces` | `{accesName}` + JWT | `201 Acces` |
| GET | `/tracks?page=1&limit=5&source=CREATED&categoryIds=<id>` | JWT ; `source` facultatif (`CREATED` ou `IMPORTED`) ; `categoryIds` facultatif (répété ou séparé par des virgules) | `Page<Track>` |
| GET | `/tracks/stats?categoryIds=<id>&categoryIds=<id>` | JWT ; `categoryIds` facultatif | `200 TrackStats` : statistiques du tableau de bord, filtrées ou non par catégories |
| POST | `/tracks` | multipart : `audio`, `title`, `cover` et `accesId` (facultatifs) | `201 Track` |
| PATCH | `/tracks/:id/access` | `{accesId}` + JWT | `200 Track` |
| GET | `/tracks/:id/audio` | JWT | flux audio |
| GET | `/tracks/:id/cover` | JWT | image de couverture (404 si absente) |
| POST | `/tracks/batch` | multipart : `audio` (un seul fichier) et `titles` (répété, un par titre), `accesId` et `categoryIds` facultatifs + JWT | `201 {items: Track[]}` |
| POST | `/tracks/created` | multipart : `audio` (WAV généré par le Music Lab, 100 Mo max) et `title`, `accesId` et `categoryIds` facultatifs + JWT | `201 Track` avec `sourceType: "CREATED"` |
| DELETE | `/tracks/:id` | JWT | `204` (bonus) ; le fichier n'est supprimé que s'il n'est plus utilisé |
| GET | `/categories?type=GENRE` | JWT ; `type` facultatif (`GENRE`, `MOOD`, `THEME`) | `200 Category[]` actives, triées par type puis nom |
| GET | `/tracks/:id/categories` | JWT | `200 Category[]` de la piste (`[]` si aucune) |
| PUT | `/tracks/:id/categories` | `{categoryIds: string[]}` + JWT | `200 Category[]` après remplacement |
| GET | `/uploads/categories/<slug>.jpg` (hors `/api`) | public | image de la catégorie, `404` si absente |
| POST | `/friendships` | `{email}` (ou `{userId}`) + JWT | `201 Friendship` envoyée |
| GET | `/friendships/received` | JWT | `200 Friendship[]` reçues en attente (`PENDING`) |
| GET | `/friendships/sent` | JWT | `200 Friendship[]` envoyées en attente (`PENDING`) |
| PATCH | `/friendships/:id/accept` | JWT | `200 Friendship` acceptée |
| PATCH | `/friendships/:id/reject` | JWT | `200 Friendship` refusée |
| GET | `/friends` | JWT | `200 Friend[]`, amis de l'utilisateur |
| GET | `/playlists` | JWT | `200 Playlist[]` de l'utilisateur |
| POST | `/playlists` | `{name}` + JWT | `201 Playlist` (vide) |
| GET | `/playlists/shared` | JWT | `200 Playlist[]` partagées par des amis |
| GET | `/playlists/:id` | JWT (propriétaire ou ami invité) | `200 Playlist` avec `tracks` |
| PATCH | `/playlists/:id` | `{name}` + JWT (propriétaire) | `200 Playlist` |
| DELETE | `/playlists/:id` | JWT (propriétaire) | `204` |
| POST | `/playlists/:id/tracks` | `{trackId}` + JWT (propriétaire) | `201 Playlist` avec `tracks` |
| DELETE | `/playlists/:id/tracks/:trackId` | JWT (propriétaire) | `204` |
| GET | `/playlists/:id/tracks/:trackId/audio` | JWT (propriétaire ou ami invité) | flux audio |
| GET | `/playlists/:id/tracks/:trackId/cover` | JWT (propriétaire ou ami invité) | image de couverture |
| GET | `/playlists/:id/shares` | JWT (propriétaire) | `200 PlaylistShare[]` |
| POST | `/playlists/:id/shares` | `{userIds: string[]}` + JWT (propriétaire) | `200 PlaylistShare[]` |
| DELETE | `/playlists/:id/shares/:userId` | JWT (propriétaire) | `204` |

`Page<Track>` contient `items`, `page`, `limit`, `total` et `pages`. Formats audio acceptés : MP3, WAV, OGG et M4A, 25 Mo maximum. L'image facultative `cover` accepte JPEG, PNG ou WebP ; `Track.coverUrl` vaut `null` pour les pistes sans couverture.

`Acces` contient `_id` (ObjectId généré par MongoDB et exposé en chaîne) et `accesName` (obligatoire et unique). Les accès `privé`, `public` et `friendly` sont préparés au démarrage avec leurs ObjectId générés automatiquement. `Track.accesId` référence directement l'`_id` MongoDB d'un accès. Dans le multipart de création d'une piste, `accesId` est facultatif : s'il est absent, l'accès privé est attribué; s'il est fourni, il doit être un ObjectId valide d'un accès existant. Dans les réponses tracks, `accesId` est l'objet peuplé `{_id, accesName}` ou `null` pour les anciennes pistes sans relation (ou dont l'accès n'existe plus). La commande `npm run migrate:tracks-access` (depuis `backend`) attribue l'accès privé uniquement aux tracks historiques sans `accesId`; elle ne modifie pas les autres associations.

La route `PATCH /tracks/:id/access` vérifie l'ObjectId de la piste et de l'accès, puis confirme que l'accès existe. Elle ne modifie que `Track.accesId` et n'autorise que le propriétaire de la piste. Le corps est `{ "accesId": "<ObjectId>" }`; la réponse `200` contient le `Track` avec son accès peuplé. Erreurs : `400` identifiant invalide ou accès inconnu, `401` authentification requise, `404` piste inconnue ou appartenant à un autre utilisateur.

### Origine des pistes (`sourceType`)

Chaque document `tracks` a un champ `sourceType` :
- `IMPORTED` : piste importée depuis un fichier audio, par `POST /tracks` ou `POST /tracks/batch` ;
- `CREATED` : piste créée par l'utilisateur dans Guitar Cloud, puis enregistrée.

Les deux routes d'import enregistrent toujours `IMPORTED`. Seule `POST /tracks/created` (Music Lab) enregistre `CREATED`. Dans les deux cas, c'est le serveur qui fixe la valeur, et un champ `sourceType` envoyé par le client est ignoré.

**`POST /tracks/created` (Music Lab).** Elle enregistre une musique créée par l'utilisateur, par superposition, découpage ou enregistrement au micro. Le fichier audio est généré dans le navigateur (WAV PCM 16 bits) et envoyé dans le champ `audio`.
- Le fichier est stocké comme les imports (Multer, `backend/data/uploads/`, nom aléatoire). Un **nouveau** document est créé dans la collection `tracks` existante, avec `sourceType: "CREATED"`, l'utilisateur connecté comme propriétaire et l'accès privé par défaut. Les champs `title`, `originalName`, `storedName`, `mimeType` et `size` sont ceux de toute piste.
- Les fichiers d'origine (pistes superposées ou découpées) ne sont jamais modifiés : c'est toujours un nouveau fichier.
- Seul le WAV (`audio/wav`, `audio/x-wav`, `audio/wave`) est accepté, jusqu'à **100 Mo**. Un WAV pèse environ 10 Mo par minute, alors que la limite de 25 Mo des imports s'arrêterait vers 2 min 30.
- Erreurs : `400` fichier absent, format autre que WAV, fichier trop gros, titre vide ou de plus de 200 caractères, accès ou catégorie invalide (le fichier reçu est alors supprimé) ; `401`.
- Une création se lit, se partage et se supprime comme toute piste (`GET /tracks/:id/audio`, `PATCH /tracks/:id/access`, playlists, `DELETE /tracks/:id`). Les créations de l'utilisateur sont listées par `GET /tracks?source=CREATED`.

L'égaliseur et la tonalité (`PUT /users/me/audio-settings`) modifient seulement l'écoute. Ils ne créent jamais de piste.

L'origine est **indépendante de l'accès** (`accesId` : privé, public, friendly). Une piste créée peut être privée ou publique, comme une piste importée.

Le modèle met `IMPORTED` par défaut. La commande `npm run migrate:tracks-source` (depuis `backend`, avec l'option `--dry-run` pour simuler) donne `IMPORTED` aux pistes enregistrées avant ce champ, sans modifier `updatedAt`. On peut la relancer sans effet. Un index `{ownerId, sourceType, createdAt}` accélère le filtre.

- `Track.sourceType` est renvoyé par `GET /tracks` et par les routes d'import. Une ancienne piste sans le champ est renvoyée avec `IMPORTED`.
- `GET /tracks?source=CREATED` ne renvoie que les pistes créées. `GET /tracks?source=IMPORTED` renvoie les autres, y compris les anciennes pistes sans le champ. La valeur n'est pas sensible à la casse ; toute autre valeur renvoie `400`. La pagination et `total` portent sur la liste filtrée.

### Import par liste (un fichier audio pour plusieurs titres)

`POST /tracks/batch` crée **un document `tracks` par titre**, et tous **partagent le même fichier audio**. Le fichier est écrit une seule fois dans `backend/data/uploads/` et tous les documents ont le même `storedName`. Champs multipart :
- `audio` : un seul fichier, mêmes formats et même taille maximale que `POST /tracks` ;
- `titles` : répété, un champ par titre. Les espaces sont nettoyés et les titres vides ou en double (sans tenir compte de la casse) sont ignorés. Il faut entre 1 et 100 titres, de 200 caractères au plus chacun ;
- `accesId` et `categoryIds` : facultatifs, mêmes règles que `POST /tracks`, appliqués à toutes les pistes. L'accès privé est attribué par défaut.

La réponse `201` contient `{ "items": [Track, ...] }`, dans l'ordre des titres. L'import se fait **entièrement ou pas du tout** : en cas d'erreur, aucune piste n'est conservée et le fichier reçu est supprimé. Erreurs : `400` fichier absent, format refusé, fichier trop gros, aucun titre, titre trop long, plus de 100 titres, accès ou catégorie invalide ; `401`.

**Suppression d'un fichier partagé.** `DELETE /tracks/:id` supprime toujours le document. Le fichier audio (ou la couverture) n'est supprimé du disque que si **plus aucune piste** ne l'utilise. Les autres pistes qui partagent le fichier continuent donc à se lire. Un index `{storedName: 1}` sur `tracks` rend cette vérification rapide.

### Catégories musicales

`Category` contient `_id`, `name`, `slug` (unique, ex. `r-and-b`), `type` (`GENRE`, `MOOD` ou `THEME`), `parentId` (`_id` de la catégorie parente ou `null`, ex. Métal → Rock), `description`, `image: {url, alt}` et `isActive`. MongoDB ne stocke que le chemin de l'image (`/uploads/categories/<slug>.jpg`) ; le fichier est dans `backend/data/uploads/categories/`. Les 52 catégories par défaut sont insérées au démarrage du backend, identifiées par leur `slug` : un redémarrage ne crée pas de doublon.

Une piste peut avoir zéro, une ou plusieurs catégories, et une catégorie peut être utilisée par plusieurs pistes. Les identifiants sont stockés directement dans le document de la piste : `tracks.categoryIds` (tableau d'ObjectId, `[]` par défaut). Il n'y a pas de collection de liaison. Dans les réponses, `Track.categoryIds` (tableau de chaînes) est toujours présent, y compris pour les anciennes pistes (`[]`). `GET /tracks` et `POST /tracks` ajoutent `Track.categories` : les catégories actives correspondantes, avec leur nom, type et image, pour l'affichage. La suppression d'une piste supprime donc aussi ses catégories.

La commande `npm run migrate:track-categories` (depuis `backend`, option `--dry-run` pour simuler) copie les associations de l'ancienne collection `trackcategories` dans `tracks.categoryIds`, vérifie la copie, puis supprime `trackcategories`. Elle peut être relancée sans effet.

- `POST /tracks` : champ multipart `categoryIds` facultatif, répété une fois par catégorie. Erreur `400` « Identifiant de catégorie invalide » ou « Catégorie inconnue » (les fichiers reçus sont alors supprimés).
- `GET /categories` : `400` si `type` n'est pas `GENRE`, `MOOD` ou `THEME` (insensible à la casse) ; `401` sans JWT.
- `GET /tracks/:id/categories` : `400` identifiant invalide ; `401` ; `404` piste inconnue ou appartenant à un autre utilisateur.
- `PUT /tracks/:id/categories` : corps `{ "categoryIds": ["<ObjectId>", ...] }`, qui remplace toutes les catégories de la piste (`[]` les retire toutes). Erreurs : `400` si `categoryIds` n'est pas un tableau, si un identifiant est invalide ou si une catégorie est inconnue/inactive ; `401` ; `404` piste inconnue ou appartenant à un autre utilisateur.
- `GET /uploads/categories/<fichier>` : route publique (une balise `<img>` n'envoie pas le JWT), limitée à ce dossier. Les fichiers audio et couvertures restent accessibles uniquement par les routes authentifiées.

### Statistiques du tableau de bord et filtre par catégories

**Filtre `categoryIds`** (accepté par `GET /tracks` et `GET /tracks/stats`) : un ou plusieurs ObjectId de catégories, en paramètre répété (`?categoryIds=a&categoryIds=b`) ou séparés par des virgules (`?categoryIds=a,b`). Les doublons sont ignorés. Une piste est retenue si elle possède **au moins une** des catégories (union, `$in` sur `tracks.categoryIds`) et n'apparaît qu'une fois, même si elle en possède plusieurs. Sans le paramètre (ou vide), aucune restriction. Il se combine avec `source` ; la pagination et `total` portent sur la liste filtrée. Erreur `400` « Identifiant de catégorie invalide » si une valeur n'est pas un ObjectId de 24 caractères hexadécimaux. Un identifiant valide mais inconnu ne renvoie simplement aucune piste.

**`GET /tracks/stats`** (JWT) calcule en une agrégation MongoDB, sur les seules pistes de l'utilisateur connecté :

```json
{
  "categoryIds": ["<id>"],
  "total": 4,
  "imported": 2,
  "created": 2,
  "playlists": 1,
  "byCategory": [{ "categoryId": "<id>", "name": "Rock", "type": "GENRE", "count": 3 }]
}
```

- `categoryIds` : le filtre appliqué, normalisé (`[]` sans filtre).
- `total` : nombre de pistes retenues, chacune comptée une seule fois ; `created` : celles dont `sourceType` vaut `CREATED` ; `imported` = `total - created` (les anciennes pistes sans `sourceType` sont des imports).
- `playlists` : sans filtre, toutes les playlists de l'utilisateur (comme `GET /playlists`) ; avec filtre, ses playlists qui contiennent au moins une des pistes retenues.
- `byCategory` : nombre de pistes retenues par catégorie **active**, trié par nombre décroissant puis par nom. Sans filtre, toutes les catégories utilisées ; avec filtre, seulement les catégories sélectionnées. Une piste à plusieurs catégories compte dans chacune : la somme peut donc dépasser `total`. Une même catégorie présente deux fois dans une piste n'est comptée qu'une fois.
- Erreurs : `400` identifiant de catégorie invalide ; `401` sans JWT.

### Amitiés

Collection `friendships` : `{_id, user1Id, user2Id, requestedBy, status, createdAt, updatedAt}`, avec `status` égal à `PENDING`, `ACCEPTED` ou `REJECTED`. Le couple est enregistré dans un ordre fixe (`user1Id` < `user2Id`) et un index unique `{user1Id, user2Id}` garantit **une seule relation par couple d'utilisateurs**, quel que soit celui qui envoie la demande. `requestedBy` est l'expéditeur. Toutes les routes utilisent l'utilisateur du JWT : on ne peut lire ou modifier que les relations dont on fait partie.

`Friendship` (réponse) : `{id, status, direction, user: {id, name}, createdAt, updatedAt}`. `direction` vaut `SENT` ou `RECEIVED` du point de vue de l'utilisateur connecté ; `user` est toujours **l'autre** utilisateur (nom seulement, son email n'est pas renvoyé). `Friend` : `{id, name, friendshipId, since}`.

- `POST /friendships` : corps `{ "email": "ami@exemple.com" }` (ou `{ "userId": "<ObjectId>" }`). Erreurs : `400` destinataire absent, identifiant invalide ou demande à soi-même ; `401` ; `404` « Aucun utilisateur avec cet email » ; `409` si les deux utilisateurs sont déjà amis, si une demande est déjà en attente dans un sens ou dans l'autre. Une demande **refusée** peut être renvoyée : la même relation repasse en `PENDING` avec le nouvel expéditeur. Une demande **acceptée** ne peut pas être renvoyée.
- `GET /friendships/received` : demandes `PENDING` dont l'utilisateur est le destinataire, les plus récentes d'abord (utilisées par la cloche de notification). `GET /friendships/sent` : demandes `PENDING` envoyées par l'utilisateur.
- `PATCH /friendships/:id/accept` et `PATCH /friendships/:id/reject` : sans corps. Seul le **destinataire** d'une demande `PENDING` peut y répondre. Erreurs : `400` identifiant invalide ; `401` ; `403` l'expéditeur tente de répondre à sa propre demande ; `404` demande inconnue ou dont l'utilisateur ne fait pas partie ; `409` demande déjà traitée.
- `GET /friends` : relations `ACCEPTED` de l'utilisateur, triées de la plus récente à la plus ancienne.

### Égaliseur

Le réglage de l'égaliseur est enregistré dans le document de l'utilisateur (`users.audioSettings`) : il le retrouve sur tous ses appareils. MongoDB ne stocke que des valeurs. Le lecteur Angular recrée ses filtres Web Audio à partir d'elles, et le visualiseur MilkDrop écoute la sortie de l'égaliseur : il réagit au son réellement entendu.

`AudioSettings` : `{preset, bands, pitch, updatedAt}`.
- `preset` : slug d'une ambiance de la collection `equalizerpresets` (voir ci-dessous), ou `custom` (curseurs déplacés à la main). `flat` (« Normal », réglage par défaut) et `custom` sont toujours acceptés, même si la base est vide.
- `bands` : 10 gains en dB, de −12 à +12, pour les fréquences fixes 31, 62, 125, 250, 500 Hz, 1, 2, 4, 8 et 16 kHz (définies côté client). Les valeurs sont arrondies au dixième de dB.
- `pitch` : tonalité en demi-tons, nombre entier de −12 à +12 (0 = tonalité d'origine ; ±12 = une octave). La vitesse du morceau ne change pas. Champ facultatif dans le `PUT` (0 s'il est absent). Les préréglages ne modifient pas la tonalité.
- `updatedAt` : date du dernier enregistrement, ou `null` si l'utilisateur n'a jamais réglé l'égaliseur.

- `GET /users/me/audio-settings` : un compte sans réglage reçoit le réglage par défaut (`flat`, toutes les bandes à 0 dB, `pitch` à 0). Erreurs : `401` ; `404` utilisateur inconnu.
- `PUT /users/me/audio-settings` : corps `{ "preset": "rock", "bands": [5, 4, 3, 1, -1, -1, 1, 3, 4, 5] }`, qui remplace le réglage. Pour **revenir à la normale**, envoyer `{ "preset": "flat", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "pitch": 0 }`. Erreurs : `400` préréglage mal formé (lettres minuscules, chiffres et tirets), ambiance inconnue ou désactivée dans la base, nombre de bandes différent de 10, gain non numérique ou hors de [−12, 12], ou `pitch` non entier ou hors de [−12, 12] ; `401` ; `404` utilisateur inconnu.

**Ambiances communes.** Collection `equalizerpresets` : `{_id, slug, label, bands, order, isActive, createdAt, updatedAt}`. `slug` est unique (lettres minuscules, chiffres et tirets), `bands` contient 10 gains de −12 à +12 dB, `order` fixe la position dans la liste, et `isActive: false` retire une ambiance de la liste sans la supprimer. Les 7 ambiances par défaut (`flat` « Normal », `rock`, `electro`, `lofi`, `christmas` « Noël », `feerique`, `horror` « Horreur ») sont insérées au démarrage du backend, identifiées par leur `slug` : un redémarrage ne crée pas de doublon et ne modifie pas une ambiance retouchée dans la base. Ajouter, modifier ou désactiver une ambiance se fait dans MongoDB, sans changer le code.

`EqualizerPreset` (réponse) : `{slug, label, bands}`.

- `GET /equalizer-presets` : ambiances actives, triées par `order`. Erreur : `401`.
- Le réglage d'un utilisateur garde ses propres `bands` : désactiver une ambiance ne change pas le son de ceux qui l'avaient choisie (l'interface l'affiche alors comme « Personnalisé »).

### Recherche d'utilisateurs et musiques visibles

**Recherche.** `GET /users/search?q=<texte>` renvoie au plus 20 utilisateurs dont le **nom** contient `q`, sans tenir compte des majuscules, triés par nom. L'utilisateur connecté n'en fait jamais partie. `q` est échappé avant d'être utilisé dans l'expression régulière : `.*` est cherché littéralement. `UserSearchResult` : `{id, name, email, isFriend}`, où `isFriend` vaut `true` si une `Friendship` `ACCEPTED` existe. Cette route renvoie l'**email** des utilisateurs trouvés, pour distinguer deux homonymes : tout utilisateur connecté peut donc lire l'email des comptes qu'il recherche. Erreurs : `400` si `q` (après suppression des espaces) fait moins de 2 ou plus de 50 caractères ; `401`.

**Musiques visibles.** Un utilisateur peut parcourir et écouter les pistes d'un autre utilisateur. **C'est le serveur qui décide** ce qui est visible, selon la relation entre les deux :

| Accès de la piste | Un ami (`Friendship` `ACCEPTED`) | Un autre utilisateur |
|---|---|---|
| `public` | visible | visible |
| `friendly` | visible | non visible (`404` sur ses fichiers) |
| `privé` | jamais visible | jamais visible |

Les routes `/tracks/...` restent réservées au propriétaire. La lecture passe par les routes `/users/:userId/tracks/...`, qui recalculent la relation **à chaque requête** : en perdant l'amitié, on perd immédiatement l'accès aux pistes `friendly`.

`UserTracksPage` (réponse) : `{user: {id, name, isFriend}, items: SharedTrack[], page, limit, total, pages}`. `SharedTrack` : `{id, title, originalName, mimeType, size, createdAt, accesName, categories, coverUrl, audioUrl}`, où `accesName` vaut `public` ou `friendly`, `coverUrl` vaut `null` sans couverture, et `coverUrl`/`audioUrl` sont des URL `/api/users/:userId/tracks/:trackId/cover|audio`. Le nom de stockage des fichiers n'est jamais renvoyé.

- `GET /users/:userId/tracks` : paramètres `page` (défaut 1) et `limit` (défaut 5, maximum 20), pistes les plus récentes d'abord. Erreurs : `400` « Identifiant d'utilisateur invalide » ; `400` si `:userId` est l'utilisateur connecté (ses pistes sont dans `GET /tracks`) ; `401` ; `404` « Utilisateur inconnu ».
- `GET /users/:userId/tracks/:trackId/audio|cover` : mêmes erreurs, plus `400` identifiant de piste invalide, et `404` « Piste inconnue » / « Couverture inconnue » si la piste n'existe pas, n'appartient pas à cet utilisateur, n'est pas visible (privée, ou `friendly` sans amitié) ou n'a pas de couverture. La réponse est la même dans tous ces cas. `404` si le dernier segment n'est ni `audio` ni `cover`.

### Découvrir

`GET /discover/tracks` liste les musiques des **autres** utilisateurs, de la plus récente à la plus ancienne (à date égale, par `_id` décroissant, pour un ordre stable entre les pages).

| `source` | Musiques renvoyées |
|---|---|
| `public` (défaut) | Toutes les musiques `public` des autres utilisateurs (jamais les siennes) |
| `friends` | Les musiques `public` et `friendly` des amis (`Friendship` `ACCEPTED`) ; jamais `privé` |

Paramètres : `page` (défaut 1) et `limit` (défaut 10, maximum 20). `DiscoverPage` (réponse) : `{source, items: DiscoverTrack[], page, limit, total, pages}`. `DiscoverTrack` = `SharedTrack` (voir « Musiques visibles ») avec en plus `owner: {id, name}`, l'auteur (son nom seulement, jamais son email). `audioUrl` et `coverUrl` pointent vers `/users/:ownerId/tracks/:trackId/audio|cover`, qui revérifient les droits à chaque requête. Un index `{accesId, createdAt}` sur `tracks` garde le tri rapide. Erreurs : `400` si `source` n'est ni `public` ni `friends` ; `401`.

### Playlists

Collection `playlists` : `{_id, ownerId, name, trackIds, sharedWith, createdAt, updatedAt}`. `ownerId` et `sharedWith` référencent `User`, `trackIds` référence `Track` (ordre de lecture). `name` est obligatoire (1 à 80 caractères après suppression des espaces). Une playlist peut être vide ; une même piste ou un même utilisateur ne peut pas apparaître deux fois ; le propriétaire ne peut pas être dans `sharedWith`. Supprimer une playlist ne supprime ni les pistes ni leurs fichiers. Supprimer une piste (`DELETE /tracks/:id`) la retire des playlists qui la contenaient.

**Droits.** Le propriétaire peut tout faire. Un utilisateur présent dans `sharedWith` **et** ami du propriétaire (`Friendship` `ACCEPTED`) est un invité : il peut seulement consulter la playlist et écouter ses pistes (`403` sur les autres routes). Un utilisateur qui n'est plus ami perd l'accès, même s'il est encore dans `sharedWith`. Pour tous les autres, une playlist renvoie `404` (son existence n'est pas révélée).

`Playlist` (réponse) : `{id, name, owner: {id, name}, isOwner, trackIds, trackCount, covers, sharedWithCount?, tracks?, createdAt, updatedAt}`. `trackIds` et `trackCount` ne comptent que les pistes qui existent encore. `covers` contient jusqu'à 4 URL de pochettes pour la mosaïque. `sharedWithCount` n'est envoyé qu'au propriétaire. `tracks` (routes de détail, d'ajout, de création et de renommage) liste les pistes dans l'ordre : `{id, title, originalName, mimeType, size, createdAt, coverUrl, audioUrl}`, avec des URL de la playlist (`/api/playlists/:id/tracks/:trackId/audio|cover`), utilisables par les invités. `PlaylistShare` : `{id, name}`.

- `POST /playlists`, `PATCH /playlists/:id` : `400` si le nom est vide ou dépasse 80 caractères.
- `POST /playlists/:id/tracks` : `{ "trackId": "<ObjectId>" }`, la piste est ajoutée à la fin. Le propriétaire peut ajouter ses propres pistes, et aussi celles d'autres utilisateurs qu'il a le droit d'écouter : `public`, ou `friendly` d'un ami (voir « Musiques visibles »). Erreurs : `400` identifiant invalide ; `404` piste inconnue, ou piste d'un autre utilisateur qui ne lui est pas visible (privée, ou `friendly` sans amitié) ; `409` piste déjà dans la playlist.
- `DELETE /playlists/:id/tracks/:trackId` : `404` si la piste n'est pas dans la playlist.
- `GET /playlists/:id/tracks/:trackId/audio|cover` : `404` si la piste n'est pas dans la playlist ou n'a pas de couverture. Une piste du propriétaire suit les droits de la playlist ; une piste d'un autre utilisateur n'est servie que si la personne qui écoute a elle-même le droit de l'écouter (`404` sinon). Partager une playlist ne donne donc jamais accès à une piste `friendly` d'un tiers dont on n'est pas ami. Dans les réponses `Playlist`, ces pistes non visibles ne sont pas listées (ni comptées dans `trackCount`).
- `GET /playlists/:id/shares` : amis ayant accès. Les utilisateurs qui ne sont plus amis sont retirés de `sharedWith` à cette occasion.
- `POST /playlists/:id/shares` : `{ "userIds": ["<ObjectId>", ...] }`, sans doublon (`$addToSet`). Erreurs : `400` liste vide ou invalide, partage avec soi-même, ou utilisateur qui n'est pas un ami.
- `DELETE /playlists/:id/shares/:userId` : `404` si l'utilisateur n'avait pas accès.
- Toutes les routes `:id` : `400` identifiant invalide, `401`, `403` invité sur une route du propriétaire, `404` playlist inconnue ou inaccessible.

Erreurs courantes : `400` validation, `401` authentification, `404` ressource, `409` valeur déjà utilisée.
