# Rapport — Écouter les musiques partagées d'un ami

Dans la page Profil, chaque ami de la liste a maintenant un lien « Ses musiques ». Il ouvre une page qui liste, avec une pagination côté serveur, les musiques de cet ami dont l'accès est **public** ou **friendly**. Les musiques **privées** ne sont jamais visibles. Un clic sur ▶ lance la musique dans le lecteur existant (`app-track-player`, avec forme d'onde et spectre), qui alimente aussi le fond animé MilkDrop.

Les routes `/api/tracks/...` restent réservées au propriétaire : rien ne change pour elles. La lecture d'une musique d'ami passe par de nouvelles routes qui vérifient **à chaque requête** que les deux utilisateurs sont toujours amis et que la piste est toujours partagée. C'est le même principe que les playlists partagées.

## Fichiers créés

| Fichier créé | Contenu |
|---|---|
| `frontend-starter/src/app/components/friend-tracks-page/friend-tracks-page.ts` | Composant de la page « Musiques d'un ami » (route `/friends/:id/tracks`). Signals de pagination (`tracks`, `page`, `limit`, `total`, `loading`, `error`) et de lecture (`current`, `audioUrl`, `loadingTrackId`). `load()` / `go()` / `pageChanged()` envoient une nouvelle requête au serveur à chaque changement de page (pas de découpage local). `play()` télécharge l'audio en `Blob` via `FriendshipService`, crée l'`ObjectURL` et révoque la précédente. `playNext()` enchaîne la musique suivante de la page quand une musique se termine. `stop()` révoque l'URL et retire le lecteur. Le compteur `playVersion` ignore un téléchargement terminé après un autre clic. La page est en lecture seule : pas de suppression ni de changement d'accès. Paginator Material traduit en français. |
| `frontend-starter/src/app/components/friend-tracks-page/friend-tracks-page.html` | Lien retour « Mes amis ». En-tête avec les initiales et le nom de l'ami, et le nombre de musiques partagées. Bloc « En lecture » avec `app-track-player` (le visualiseur) et un bouton Arrêter. Liste des musiques : pochette (`app-playlist-cover`, téléchargée avec le JWT), titre, badges format et accès (« Public » 🌐 ou « Amis » 👥), taille, date, bouton ▶ avec `aria-label` et spinner pendant le téléchargement. États chargement, liste vide et erreur. `mat-paginator` (5, 10 ou 20 par page). |
| `frontend-starter/src/app/components/friend-tracks-page/friend-tracks-page.css` | Styles de la page, cohérents avec la page playlist : en-tête avec avatar, ligne de la musique en cours surlignée, badge doré pour l'accès « Amis », spinner, version mobile. |
| `frontend-starter/src/app/components/friend-tracks-page/friend-tracks-page.spec.ts` | 3 tests unitaires : chargement page par page depuis le serveur (paramètres `page` et `limit`) ; lecture via l'URL de l'ami, puis enchaînement automatique avec libération de l'ancien `Blob` ; message clair si l'utilisateur n'est pas (ou plus) un ami (`404`). |
| `backend/test/friend-tracks.test.js` | Tests backend : `401` sans JWT sur les 3 nouvelles routes ; `400` pour un identifiant d'ami invalide et `404` pour un fichier autre que `audio`/`cover`, refusés avant MongoDB. Un test d'intégration (lancé si `MONGODB_TEST_URI` est défini) vérifie que seules les pistes `public` et `friendly` sont listées, qu'une piste `privé` ne peut pas être écoutée et qu'un non-ami reçoit `404`. |

## Fichiers modifiés

| Fichier modifié | Modifications faites |
|---|---|
| `backend/src/app.js` | **Helpers** : `FRIEND_VISIBLE_ACCES` (`public`, `friendly`), `friendVisibleAcces()` et `findFriendFor(req, res)`, qui vérifie l'identifiant puis l'amitié `ACCEPTED` (réutilise `friendIdsOf()`). Pas ami et compte inexistant donnent tous deux `404 « Ami inconnu »`, pour ne pas révéler l'existence d'un compte. **`GET /api/friends/:friendId/tracks`** : pistes de l'ami filtrées sur `ownerId` + `accesId ∈ {public, friendly}`, paginées (`page`, `limit` max 20) et triées de la plus récente à la plus ancienne. La réponse contient le nom de l'ami (jamais son email) et des URL `audioUrl`/`coverUrl` propres à l'amitié. **`GET /api/friends/:friendId/tracks/:trackId/audio\|cover`** : refait toutes les vérifications (amitié, propriétaire, accès), puis envoie le fichier avec `res.sendFile`. Une piste privée, inconnue ou d'un autre utilisateur donne la même réponse `404`. Logs `[friends]` pour chaque opération et erreur. |
| `API_CONTRACT.md` | Ajout des 3 routes dans le tableau et d'une section « Musiques d'un ami » : règles d'accès, format `FriendTracksPage` / `FriendTrack`, paramètres et erreurs (`400`, `401`, `404`). |
| `frontend-starter/src/app/shared/models/friendship.model.ts` | Nouvelles interfaces `FriendTrack` (avec `accesName`, `coverUrl`, `audioUrl`) et `FriendTracksPage` (`friend`, `items`, `page`, `limit`, `total`, `pages`). |
| `frontend-starter/src/app/shared/services/friendship.service.ts` | `friendTracks(friendId, page, limit)` : `GET /api/friends/:id/tracks` avec pagination. `friendTrackAudio(audioUrl)` : téléchargement de l'audio en `Blob` (le JWT est ajouté par l'intercepteur). Les erreurs sont traduites, par exemple `404` devient « Cette personne ne fait pas (ou plus) partie de vos amis. » ou « Cette musique n'est plus partagée avec vous. ». Le composant n'appelle jamais `HttpClient` directement. |
| `frontend-starter/src/app/routes.ts` | Nouvelle route `friends/:id/tracks` → `FriendTracksPageComponent`, protégée par `authGuard`. |
| `frontend-starter/src/app/components/profile-page/profile-page.html` | Dans la liste « Mes amis », lien « Ses musiques » pour chaque ami (`[routerLink]="['/friends', friend.id, 'tracks']"`, `aria-label="Voir les musiques de <nom>"`). |
| `frontend-starter/src/app/components/profile-page/profile-page.ts` | Import de `RouterLink`. |
| `frontend-starter/src/app/components/profile-page/profile-page.css` | Style du lien (pastille avec icône, focus visible). Sur mobile, seule l'icône reste affichée. |
| `frontend-starter/src/app/components/profile-page/profile-page.spec.ts` | Ajout de `provideRouter([])`, nécessaire au `RouterLink`, et vérification que le lien pointe vers `/friends/u1/tracks` avec le bon `aria-label`. |

## Règles d'accès

| Accès de la piste | Le propriétaire | Un ami | Un autre utilisateur |
|---|---|---|---|
| privé | ✅ | ❌ (jamais listée, audio `404`) | ❌ |
| friendly | ✅ | ✅ | ❌ (`404`) |
| public | ✅ | ✅ | ❌ sur cette page (`404` : elle est réservée aux amis) |

Si deux utilisateurs ne sont plus amis, l'accès est perdu immédiatement : la liste et chaque fichier sont vérifiés à chaque requête.

## Vérification

- `ng build` : succès.
- Backend `npm test` : 19 réussis, 0 échec. Les tests d'intégration MongoDB sont ignorés sans `MONGODB_TEST_URI`, et celui de cette fonctionnalité n'a donc pas été exécuté.
- Frontend (`ng test --watch=false --build-target=gpc:build`) : 24 réussis, dont les 3 nouveaux tests et celui du profil. 2 échecs dans `sidebar.spec.ts`, sans rapport avec ce travail : ils viennent d'une modification non commitée de `sidebar.ts` (lien `/visualizer` retiré), alors que le test attend encore ce lien.
- Pas encore testé dans le navigateur. Scénario : avec deux comptes amis, mettre une piste en « public », une en « friendly » et une en « privé » sur le compte A. Depuis le compte B, aller dans Profil → « Ses musiques » : seules les deux premières apparaissent, et elles se lisent avec le visualiseur.

---

# Correction — Visualiseur audio (fond MilkDrop)

| Fichier modifié | Modifications faites |
|---|---|
| `frontend-starter/src/app/shared/components/visualizer-background/visualizer-background.html` | Filtre de palette : les coefficients de luminance `0.319 1.073 0.108` (gain ×1,5) sont remplacés par les poids standards `0.2126 0.7152 0.0722` (somme 1). Avec le gain, toutes les ondes néon de MilkDrop dépassaient le haut de la palette et devenaient un aplat orange (thème clair) ou crème (thème sombre). Elles retrouvent maintenant leur détail, dans les couleurs du thème. |
| `frontend-starter/src/app/shared/components/visualizer-background/visualizer-background.ts` | Détection du rythme adaptative. Le seuil fixe `BEAT_MIN_RMS = 0.04` n'était jamais atteint (basses mesurées entre 0,01 et 0,02), donc aucun battement n'était détecté. Il est remplacé par des niveaux relatifs au pic récent du morceau (`bassPeak`, `levelPeak`, décroissance `PEAK_DECAY`) : un battement doit atteindre 35 % du pic des basses (`BEAT_MIN_SHARE`). Ajout d'un analyseur pleine bande (`levelAnalyser`) pour détecter le silence (`SILENCE_RMS`, environ −50 dB) et calculer une variable `--viz-presence` lissée (`PRESENCE_ATTACK` / `PRESENCE_RELEASE`). Pas de changement de preset pendant un silence. Les références sont réinitialisées à chaque nouveau morceau. Le niveau `--viz-level` est désormais relatif au pic, au lieu de `rms × 3`. |
| `frontend-starter/src/app/shared/components/visualizer-background/visualizer-background.css` | Nouvelle variable `--viz-presence`. L'opacité du canvas vaut `0.12 + presence × 0.88` : le fond s'estompe dans un silence et revient avec la musique. La luminosité suit davantage le niveau : `brightness(0.85 + pulse × 0.45 + level × 0.3)`. |

---

# Correction — Visualiseur sur la page Backing tracks

| Fichier modifié | Modifications faites |
|---|---|
| `frontend-starter/src/app/components/tracks-page/tracks-page.html` | Le lecteur `app-track-player` sort de la card du morceau : il était à l'intérieur de la liste `@if (!loading() && !error())`, détruite à chaque rechargement (Actualiser, changement de page, upload, suppression). Il est maintenant dans un bloc « En lecture » au-dessus de la liste, avec le titre du morceau, un bouton « Arrêter la lecture » et `aria-live="polite"`. La card du morceau en cours reste mise en évidence (`.playing`). |
| `frontend-starter/src/app/components/tracks-page/tracks-page.ts` | Le Signal `playingTrackId` est remplacé par `playingTrack` (le morceau entier, gardé même s'il n'est plus sur la page affichée), et `playingTrackId` devient un `computed`. `load()` n'arrête plus la lecture quand le morceau n'est pas sur la page chargée : changer de page ne coupe plus la musique. Nouvelle méthode `stopPlayback()` pour le bouton Arrêter. La suppression du morceau en cours l'arrête toujours (`stopPlaybackOf`). |
| `frontend-starter/src/app/components/tracks-page/tracks-page.css` | Styles du bloc « En lecture » (`.now-playing`, `.now-head`, `.now-text`). Suppression de l'ancienne règle `.track-player` (lecteur dans la card). |
| `frontend-starter/src/app/shared/components/track-player/track-player.ts` | Après la construction du graphe audio (`afterNextRender`), si la lecture automatique a déjà commencé, le lecteur transmet sa source au visualiseur (`onPlay()`). Sinon, quand l'événement `play` arrivait avant le graphe, le visualiseur restait éteint pendant toute la lecture. Ce correctif concerne toutes les pages qui lisent de l'audio (Backing tracks, Playlist, Musiques d'un ami). |

---

# Recherche d'utilisateurs et écoute de leurs musiques

Une page de recherche permet de trouver des utilisateurs par leur nom : par exemple, « Clara » liste toutes les Clara, avec leur email. Un clic sur un utilisateur ouvre ses musiques, lisibles avec le lecteur `app-track-player` et le visualiseur. **C'est le serveur qui décide** de ce qui est visible :
- les pistes `public` pour tout le monde ;
- en plus, les pistes `friendly` si les deux utilisateurs sont amis ;
- jamais les pistes `privé`.

Cette fonctionnalité **remplace** celle de la première section de ce rapport (« Écouter les musiques partagées d'un ami »). Les routes `/api/friends/:friendId/tracks...`, la page `friend-tracks-page` et le fichier `backend/test/friend-tracks.test.js` ont été supprimés. Le cas « ami » est maintenant traité par les routes `/api/users/:userId/tracks...` et la page `/users/:id`, qui s'ouvre aussi depuis le lien « Ses musiques » du profil.

## Fichiers créés

| Fichier créé | Contenu |
|---|---|
| `frontend-starter/src/app/components/search-page/search-page.ts` | Composant de la page `/search`. Champ de recherche réactif (`FormControl`) : la recherche part après 2 caractères et 300 ms sans frappe (`debounceTime`, `distinctUntilChanged`). `switchMap` annule la requête précédente, pour n'afficher que la réponse à la dernière saisie. Signals `results`, `searching`, `error` et `searched`. Le texte recherché reste dans l'URL (`?q=clara`), pour retrouver les résultats au retour. |
| `frontend-starter/src/app/components/search-page/search-page.html` | Bannière, champ de recherche (`role="search"`, icône, bouton Effacer) et ligne d'état `aria-live` (« Recherche… », « 2 résultats pour « clara » », « Tapez au moins 2 caractères »). Liste des utilisateurs : initiales, nom, email, badge « Ami » si l'amitié est acceptée, et lien vers `/users/:id` avec `aria-label`. Message « Aucun utilisateur ne correspond… » si la liste est vide. |
| `frontend-starter/src/app/components/search-page/search-page.css` | Styles du champ et des résultats : survol, focus visible, avatar doré pour les amis, badge « Ami », version mobile. |
| `frontend-starter/src/app/components/search-page/search-page.spec.ts` | 3 tests : liste des homonymes avec email, liens et badge « Ami » ; aucune requête sous 2 caractères, et une seule requête après une frappe rapide ; message d'erreur si la recherche échoue. |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.ts` | Composant de la page `/users/:id`, qui remplace `friend-tracks-page`. Il charge `GET /api/users/:userId/tracks` avec pagination serveur et garde le nom et `isFriend` renvoyés par l'API. Lecture : audio téléchargé en `Blob`, `ObjectURL` révoquée au changement de musique et en quittant la page, musique suivante à la fin d'une piste, lecture conservée lors d'un changement de page. Lecture seule. |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.html` | Lien retour « Rechercher ». En-tête avec les initiales, le nom et ce qui est visible : « Ami · musiques publiques et partagées avec ses amis », ou « Musiques publiques » avec l'invitation à devenir amis. Bloc « En lecture » avec `app-track-player`. Liste des pistes (pochette, titre, format, accès « Public » ou « Amis », taille, date, bouton ▶), message adapté si la liste est vide, et `mat-paginator`. |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.css` | Styles de la page : en-tête avec avatar, bloc « En lecture », ligne en cours surlignée, badges, spinner, version mobile. |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.spec.ts` | 4 tests : pistes d'un ami page par page ; mention « Musiques publiques » pour un non-ami ; lecture par l'URL du propriétaire puis enchaînement, avec libération de l'ancien `Blob` ; message clair pour un utilisateur inexistant (`404`). |
| `frontend-starter/src/app/shared/services/user.service.ts` | Service pour les autres utilisateurs : `search(query)`, `tracks(userId, page, limit)` et `trackAudio(audioUrl)` (audio en `Blob`, avec le JWT ajouté par l'intercepteur). Les erreurs sont traduites en messages lisibles, par exemple pour un `404` : « Cet utilisateur n'existe pas ou plus. » ou « Cette musique n'est plus partagée avec vous. ». Les composants n'appellent jamais `HttpClient` directement. |
| `backend/test/user-tracks.test.js` | Tests backend : `401` sans JWT sur les 4 routes. Refus avant MongoDB d'une recherche de moins de 2 ou plus de 50 caractères, d'un identifiant invalide, de ses propres pistes et d'un fichier autre que `audio`/`cover`. Test d'intégration, lancé si `MONGODB_TEST_URI` est défini : recherche insensible à la casse, sans l'utilisateur connecté, avec email et `isFriend` ; un ami voit `public` et `friendly`, un non-ami seulement `public` (l'audio `friendly` lui est refusé) ; personne ne peut écouter une piste `privé`. |

## Fichiers modifiés

| Fichier modifié | Modifications faites |
|---|---|
| `backend/src/app.js` | **Helpers** : `PUBLIC_ACCES` et `FRIEND_VISIBLE_ACCES` ; `escapeRegex()`, qui fait chercher la saisie littéralement (`.*` ne correspond pas à tout) ; `findVisibleOwner(req, res)`, qui vérifie l'identifiant, refuse ses propres pistes, charge l'utilisateur, puis calcule l'amitié et les accès visibles. **`GET /api/users/search`** : utilisateurs dont le nom contient `q`, sans tenir compte des majuscules, sans l'utilisateur connecté, 20 au maximum, triés par nom, avec `id`, `name`, `email` et `isFriend`. **`GET /api/users/:userId/tracks`** et **`GET /api/users/:userId/tracks/:trackId/audio\|cover`** : pistes et fichiers visibles selon la relation, recalculée à chaque requête. Suppression des anciens helpers et des routes `/api/friends/:friendId/tracks...`. Logs `[users]`. |
| `API_CONTRACT.md` | Les 3 lignes `/friends/:friendId/tracks...` sont remplacées par 4 lignes : `/users/search`, `/users/:userId/tracks`, `.../audio` et `.../cover`. La section « Musiques d'un ami » est remplacée par « Recherche d'utilisateurs et musiques visibles » : règles de visibilité (tableau ami / non-ami), formats `UserSearchResult`, `UserTracksPage` et `SharedTrack`, paramètres et erreurs. Le fait que la recherche renvoie l'email y est signalé. |
| `frontend-starter/src/app/shared/models/user.model.ts` | Nouvelles interfaces `UserSearchResult` (`id`, `name`, `email`, `isFriend`), `SharedTrack` et `UserTracksPage`, qui remplacent les anciennes `FriendTrack` et `FriendTracksPage`. |
| `frontend-starter/src/app/routes.ts` | Nouvelles routes `search` → `SearchPageComponent` et `users/:id` → `UserTracksPageComponent`, protégées par `authGuard`. Suppression de la route `friends/:id/tracks`. |
| `frontend-starter/src/app/shared/components/sidebar/sidebar.ts` | Nouvelle section « Recherche » avec le lien « Rechercher » (`/search`, icône loupe), placée entre Accueil et Bibliothèque. |
| `frontend-starter/src/app/shared/components/sidebar/sidebar.spec.ts` | Tests mis à jour avec les quatre sections, dont « Recherche », et sans le lien « Visualiseur audio », supprimé auparavant de la sidebar. Les 2 tests qui échouaient passent à nouveau. |
| `frontend-starter/src/app/shared/components/icon/icon.ts` | Ajout de l'icône `search` (loupe). |
| `frontend-starter/src/app/components/profile-page/profile-page.html` | Le lien « Ses musiques » de chaque ami pointe maintenant vers `/users/:id`. |
| `frontend-starter/src/app/components/profile-page/profile-page.css` | Commentaire du style du lien mis à jour (page `/users/:id`). |
| `frontend-starter/src/app/components/profile-page/profile-page.spec.ts` | Le test vérifie le nouveau lien `/users/u1`. |
| `frontend-starter/src/index.html` | Ajout de `<base href="/">`, nécessaire au routeur Angular. Sans cette balise, une URL à plusieurs segments ouverte directement ou rafraîchie (`/users/:id`, `/playlists/:id`) chargeait `/users/main.js` (404) et affichait une page blanche. |

## Vérification

- `ng build` : succès.
- Backend `npm test` : 19 réussis, 0 échec. Le test d'intégration de cette fonctionnalité est ignoré sans `MONGODB_TEST_URI`.
- Frontend (`ng test --watch=false --build-target=gpc:build`) : 30 réussis sur 30.
- Dans le navigateur, avec le compte démo :
  - la recherche « clara » affiche les deux Clara de la base, avec leur email, et le badge « Ami » sur la bonne ;
  - la Clara non amie affiche « Musiques publiques », sans piste ;
  - la Clara amie affiche sa piste publique, qui se lit avec le lecteur et le visualiseur.

---

# Égaliseur, tonalité (pitch) et ambiances

Le lecteur `app-track-player` propose un panneau « Égaliseur », disponible partout où l'application lit de l'audio (Backing tracks, Playlist, musiques d'un utilisateur). Il contient :
- **10 bandes** de fréquences, de 31 Hz à 16 kHz, réglables de −12 à +12 dB ;
- **des ambiances** prédéfinies (Normal, Rock, Électro, Lo-fi, Noël, Féerique, Horreur), stockées dans MongoDB ;
- **la tonalité (pitch)**, de −12 à +12 demi-tons, sans changer la vitesse du morceau.

Les réglages s'appliquent **en direct**. Le graphe audio est : `source → pitch → 10 filtres → analyseur → haut-parleurs`. Le visualiseur MilkDrop écoute la **sortie de l'égaliseur** : il réagit au son réellement entendu.

Le réglage est enregistré dans MongoDB (`users.audioSettings`) **uniquement au clic sur « Enregistrer »**, en une seule requête, pour ne pas solliciter le serveur pendant les réglages. Le bouton « Par défaut » remet le son normal : toutes les bandes à 0 dB et la tonalité d'origine.

## Fichiers créés

| Fichier créé | Contenu |
|---|---|
| `backend/src/models/AudioSettings.js` | Sous-document `audioSettingsSchema` du réglage d'un utilisateur : `preset` (slug), `bands` (exactement 10 gains de −12 à +12 dB), `pitch` (entier de −12 à +12, 0 par défaut) et `updatedAt`. Constantes des limites, `DEFAULT_PRESET` (`flat`) et `CUSTOM_PRESET` (`custom`), toujours acceptés. `defaultAudioSettings()` : réglage par défaut « Normal ». `parseAudioSettings()` valide la forme du réglage reçu (et arrondit les gains au dixième de dB) ; `audioSettingsToPublic()` renvoie le réglage par défaut à un compte qui n'a jamais réglé l'égaliseur. |
| `backend/src/models/EqualizerPreset.js` | Modèle des ambiances communes (collection `equalizerpresets`) : `slug` unique, `label`, `bands` (10 gains validés), `order` (position dans la liste) et `isActive` (masquer une ambiance sans la supprimer). Index sur `isActive` + `order`. `toPublic()` renvoie `{slug, label, bands}`. |
| `backend/src/seeds/equalizer-presets.seed.js` | Les 7 ambiances par défaut et `ensureDefaultEqualizerPresets()`, qui les insère au démarrage, repérées par leur `slug` (`$setOnInsert`, upsert). Un redémarrage ne crée pas de doublon et n'écrase pas une ambiance retouchée dans la base. |
| `backend/test/audio-settings.test.js` | `401` sans JWT ; refus avant MongoDB d'un réglage mal formé (préréglage, nombre de bandes, gain hors limites ou non numérique, tonalité non entière ou hors limites) ; réglage par défaut, tonalité facultative, arrondi, et validations du schéma. Test d'intégration (si `MONGODB_TEST_URI` est défini) : enregistrement, relecture et retour à la normale. |
| `backend/test/equalizer-presets.test.js` | `401` sans JWT ; cohérence des ambiances par défaut (Normal en premier, slugs uniques, 10 gains valides) ; validations du schéma. Test d'intégration : pas de doublon au redémarrage, une ambiance ajoutée dans la base apparaît, une ambiance inconnue ou masquée est refusée à l'enregistrement. |
| `frontend-starter/public/pitch-shifter.worklet.js` | Processeur audio (AudioWorklet), sans bibliothèque externe, qui change la tonalité sans changer la vitesse. Technique des « deux têtes de lecture » : le son est relu plus vite ou plus lentement dans une mémoire tampon de 60 ms, avec un fondu entre les deux têtes (sin² + cos² = 1). À 0 demi-ton, le son passe sans modification. Servi par URL, hors du bundle Angular. |
| `frontend-starter/src/app/shared/models/audio-settings.model.ts` | Les 10 fréquences (`EQ_FREQUENCIES`), les limites des gains et de la tonalité, les interfaces `AudioSettings` et `EqualizerPreset`, le réglage par défaut `DEFAULT_AUDIO_SETTINGS` et `FALLBACK_PRESETS` (« Normal » seulement, utilisé tant que les ambiances ne sont pas chargées ou si la base est vide). Les gains des ambiances ne sont **pas** dans le code. |
| `frontend-starter/src/app/shared/services/equalizer.service.ts` | Service de l'égaliseur. Signals `settings` (son entendu), `presets` (ambiances chargées depuis `GET /api/equalizer-presets`), `dirty` (modifications non enregistrées), `saveState` et `panelOpen`. Méthodes `applyPreset()`, qui garde la tonalité, `setBand()` (passe en « personnalisé »), `setPitch()` (demi-tons entiers), `reset()` et `save()`, qui envoie **une** requête `PUT` seulement s'il y a des modifications. Charge le réglage à la connexion et l'oublie à la déconnexion. Copie locale (`localStorage`) écrite seulement au chargement et à l'enregistrement. |
| `frontend-starter/src/app/shared/services/equalizer.service.spec.ts` | 9 tests : chargement des ambiances et du réglage ; « Normal » si la collection est vide ; aucune requête pendant les réglages puis une seule sur « Enregistrer » ; retour par défaut ; tonalité gardée lors d'un changement d'ambiance ; ambiance masquée enregistrée comme personnalisée ; erreur d'enregistrement ; oubli à la déconnexion. |
| `frontend-starter/src/app/shared/components/equalizer/equalizer.ts` | Composant du panneau : ambiances, bandes, tonalité, libellés (« +3 dB », « −2 demi-tons », « Tonalité d'origine »), état « Par défaut » et détection d'un navigateur incompatible avec le changement de tonalité. |
| `frontend-starter/src/app/shared/components/equalizer/equalizer.html` | En-tête (titre, état « Modifications non enregistrées » / « Enregistré » / « Échec de l'enregistrement », boutons « Par défaut » et « Enregistrer »), boutons d'ambiances (`aria-pressed`), ligne « Tonalité » (−, curseur, +, valeur, explication) et 10 curseurs verticaux (`aria-label` « Gain à 31 Hz »…). |
| `frontend-starter/src/app/shared/components/equalizer/equalizer.css` | Styles du panneau : ambiances en pastilles, ligne de tonalité, curseurs verticaux (de −12 dB en bas à +12 dB en haut), version mobile. |
| `frontend-starter/src/app/shared/components/equalizer/equalizer.spec.ts` | 5 tests : ambiances et curseurs affichés ; ambiance, curseur et « Par défaut » ; tonalité d'un demi-ton et libellé ; « Enregistrer » actif seulement avec des modifications ; tonalité désactivée si le navigateur ne la gère pas. |

## Fichiers modifiés

| Fichier modifié | Modifications faites |
|---|---|
| `backend/src/models/User.js` | Nouveau champ `audioSettings` (sous-document `audioSettingsSchema`), absent tant que l'utilisateur n'a jamais enregistré de réglage. |
| `backend/src/app.js` | **`GET /api/equalizer-presets`** : ambiances actives, triées par `order`. **`GET /api/users/me/audio-settings`** : réglage de l'utilisateur connecté, ou le réglage par défaut. **`PUT /api/users/me/audio-settings`** : validation de la forme (`parseAudioSettings`), puis vérification que l'ambiance existe et est active dans la base (`flat` et `custom` toujours acceptés), puis `$set` de `audioSettings` avec `runValidators`. Logs `[audio]`. |
| `backend/src/server.js` | Appel de `ensureDefaultEqualizerPresets()` au démarrage, après les catégories. |
| `API_CONTRACT.md` | 3 nouvelles routes dans le tableau et une section « Égaliseur » : format `AudioSettings` (`preset`, `bands`, `pitch`, `updatedAt`), réglage par défaut, corps pour revenir à la normale, erreurs ; collection `equalizerpresets`, format `EqualizerPreset`, insertion au démarrage, et effet d'une ambiance masquée. |
| `frontend-starter/src/app/shared/services/audio-context.service.ts` | `loadPitchShifter()` charge une fois le module AudioWorklet (`/pitch-shifter.worklet.js`). Signal `pitchSupported` à `false` si le navigateur ne le permet pas. |
| `frontend-starter/src/app/shared/components/track-player/track-player.ts` | Graphe audio : 10 filtres `BiquadFilterNode` (étagère basse, 8 crêtes, étagère haute) entre la source et l'analyseur, puis insertion du processeur de tonalité devant les filtres, une fois chargé. Les gains et la tonalité suivent le service en direct (`setTargetAtTime`, sans clic). **Le visualiseur reçoit la sortie de l'égaliseur** (`equalizerOutput()`) au lieu de la source brute. Nœuds débranchés à la destruction du lecteur. |
| `frontend-starter/src/app/shared/components/track-player/track-player.html` | Bouton « Égaliseur » (`aria-expanded`) à droite des contrôles, et panneau `<app-equalizer>` affiché en dessous quand il est ouvert. |
| `frontend-starter/src/app/shared/components/track-player/track-player.css` | Point doré sur le bouton quand un égaliseur ou une tonalité autre que le réglage par défaut est appliqué. |
| `frontend-starter/src/app/shared/components/icon/icon.ts` | Ajout de l'icône `sliders` (égaliseur). |

## Vérification

- `ng build` : succès ; `pitch-shifter.worklet.js` est copié dans le build.
- Backend `npm test` : 25 réussis, 0 échec. Les tests d'intégration MongoDB sont ignorés sans `MONGODB_TEST_URI`.
- Frontend (`ng test --watch=false --build-target=gpc:build`) : 43 réussis sur 43.
- Tonalité, testée hors navigateur sur un *la* pur à 440 Hz : +2 donne 493 Hz (attendu 494), +12 donne 873 Hz (attendu 880), −12 donne 223 Hz (attendu 220).
- Dans l'application, avec le compte démo :
  - le graphe audio est bien `source → pitch → 10 filtres` ;
  - le niveau reçu par le visualiseur passe de 0,048 à 0,007 quand toutes les bandes sont à −12 dB ;
  - la tonalité suit le réglage (+5 demi-tons multiplie le centre du spectre par 1,33), sans changer la vitesse (lecture avancée de 2 s en 2 s) ;
  - au démarrage, la base reçoit les 7 ambiances, et le panneau les affiche depuis la base ;
  - une ambiance inconnue est refusée (`400`) ;
  - **0 requête** pendant 44 réglages, puis **1** au clic sur « Enregistrer ».
