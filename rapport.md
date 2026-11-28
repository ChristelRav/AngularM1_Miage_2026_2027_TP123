# Enregistrer la musique d'un autre utilisateur dans une playlist

Sur la page des musiques d'un utilisateur (`/users/:id`), chaque musique a une icône « Enregistrer dans une playlist ». Elle ouvre un pop-up « Enregistrer dans… », comme sur YouTube :
- **vos playlists**, chacune avec une case à cocher, déjà cochée si la musique y est ;
- **cocher** ajoute la musique, **décocher** la retire, immédiatement ;
- **« Nouvelle playlist »** crée une playlist et y enregistre la musique directement.

Avant, une playlist ne pouvait contenir que les musiques de son propriétaire. Le serveur accepte maintenant aussi les musiques d'autres utilisateurs que le propriétaire a le droit d'écouter : `public`, ou `friendly` d'un ami. Une musique `privé` d'un autre utilisateur reste refusée. Partager une playlist ne donne jamais accès à une musique `friendly` d'un tiers dont l'invité n'est pas ami.

## Fichiers créés

| Fichier créé | Contenu |
|---|---|
| `frontend-starter/src/app/shared/components/save-to-playlist-dialog/save-to-playlist-dialog.ts` | Composant du pop-up « Enregistrer dans… ». Charge les playlists de l'utilisateur (`PlaylistService.mine()`) et indique pour chacune si elle contient déjà la musique (`contains()`). `toggle()` ajoute (`POST /api/playlists/:id/tracks`) ou retire (`DELETE /api/playlists/:id/tracks/:trackId`) la musique. Le clic est annulé (`preventDefault`) : la case ne change qu'une fois le serveur d'accord, et un refus ne la laisse donc jamais cochée. Le Signal `pendingIds` désactive la case pendant la requête, pour éviter les doubles clics. `create()` crée une playlist (`POST /api/playlists`) puis y enregistre la musique. Chaque résultat est confirmé par un message (SnackBar). |
| `frontend-starter/src/app/shared/components/save-to-playlist-dialog/save-to-playlist-dialog.html` | Titre « Enregistrer dans… », nom de la musique, liste des playlists (case à cocher, nom, nombre de musiques), message si l'utilisateur n'a aucune playlist, bouton « Nouvelle playlist » qui déplie un formulaire (nom, bouton « Créer », message d'erreur), et bouton « Fermer ». |
| `frontend-starter/src/app/shared/components/save-to-playlist-dialog/save-to-playlist-dialog.css` | Styles du pop-up : lignes de playlists avec case à cocher, survol, état « en cours », formulaire de création. |
| `frontend-starter/src/app/shared/components/save-to-playlist-dialog/save-to-playlist-dialog.spec.ts` | 4 tests : playlists listées, cochées si elles contiennent la musique ; ajout en cochant (case désactivée pendant la requête, cochée seulement après confirmation) et retrait en décochant ; création d'une playlist puis enregistrement ; message d'erreur et case restée décochée si le serveur refuse. |
| `backend/test/playlist-other-tracks.test.js` | Test d'intégration (si `MONGODB_TEST_URI` est défini). Ajout d'une musique `public` et d'une musique `friendly` d'une amie : acceptés ; musique `privé` : refusée (`404`). Playlist partagée avec un invité qui n'est pas ami de l'auteure : la musique `friendly` n'est ni listée ni lisible pour lui. Une musique rendue privée disparaît de la playlist. |

## Fichiers modifiés

| Fichier modifié | Modifications faites |
|---|---|
| `backend/src/app.js` | Nouvelle fonction **`trackVisibilityFor(viewerId)`** : elle lit en 2 requêtes les amis de l'utilisateur et les accès, puis indique si une piste lui est visible (la sienne, `public`, ou `friendly` d'un ami). Elle est utilisée à trois endroits. **`POST /api/playlists/:id/tracks`** accepte les musiques visibles par le propriétaire, et plus seulement les siennes (`404` sinon). **`GET /api/playlists/:id/tracks/:trackId/audio\|cover`** sert une musique du propriétaire selon les droits de la playlist (comme avant), et une musique d'un autre utilisateur seulement si la personne qui écoute a elle-même le droit de l'écouter. **`publicPlaylists()`** n'affiche ni ne compte les musiques d'autres utilisateurs que le lecteur ne peut pas écouter. |
| `API_CONTRACT.md` | Routes `POST /playlists/:id/tracks` et `GET /playlists/:id/tracks/:trackId/audio\|cover` mises à jour : musiques d'autres utilisateurs acceptées si elles sont visibles, règle de lecture pour les invités, et musiques non visibles exclues des réponses `Playlist`. |
| `backend/test/playlists.test.js` | Libellé du test d'intégration précisé : c'est une musique **privée** d'un autre utilisateur qui est refusée (`404`). |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.html` | Bouton icône « Enregistrer dans une playlist » sur chaque musique, à gauche du bouton de lecture, avec `aria-label="Enregistrer <titre> dans une playlist"`. |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.ts` | Injection de `MatDialog` et nouvelle méthode `saveToPlaylist(track)`, qui ouvre le pop-up avec l'identifiant et le titre de la musique. |
| `frontend-starter/src/app/components/user-tracks-page/user-tracks-page.spec.ts` | Nouveau test : le bouton ouvre le pop-up pour la bonne musique. |
| `frontend-starter/src/app/shared/components/icon/icon.ts` | Ajout de l'icône `list-plus` (ajouter à une liste). |

## Vérification

- `ng build` : succès.
- Frontend (`ng test --watch=false --build-target=gpc:build`) : 48 réussis sur 48.
- Backend `npm test` : 25 réussis, 0 échec. Les tests d'intégration MongoDB, dont le nouveau, sont ignorés sans `MONGODB_TEST_URI`.
- Dans l'application, avec le compte démo, sur la page de la Clara amie :
  - le pop-up « Enregistrer dans… » affiche « Ma play », non cochée ;
  - cocher l'ajoute : la playlist passe à 2 musiques, dont « Karano kokoro » (la musique de Clara) ;
  - cette musique se lit via la playlist (`200 audio/mpeg`, 6,5 Mo) ;
  - décocher la retire, et la playlist revient à 1 musique.
- Non vérifié à la main : le cas « pas de fuite par le partage », qui demande trois comptes de test. Il est couvert par le test d'intégration.

---

# Page Découvrir : musiques publiques et musiques de mes amis

La page Découvrir, qui affichait « Bientôt disponible », est maintenant fonctionnelle. Elle a deux onglets :

| Onglet | Musiques affichées |
|---|---|
| **Musiques publiques** | Toutes les musiques `public` des autres utilisateurs (pas les siennes) |
| **Musiques de mes amis** | Les musiques `public` et `friendly` des amis (`Friendship` `ACCEPTED`), jamais `privé` |

Les musiques sont triées de la **plus récente à la plus ancienne**, avec une **pagination serveur** (10 ou 20 par page). Chacune affiche son **auteur** (lien vers sa page `/users/:id`), se lit dans le lecteur `app-track-player` (avec visualiseur et égaliseur), et peut être enregistrée dans une playlist avec le pop-up « Enregistrer dans… ».

## Fichiers créés

| Fichier créé | Contenu |
|---|---|
| `frontend-starter/src/app/components/discover-page/discover-page.spec.ts` | 4 tests : musiques publiques avec leur auteur (lien `/users/:id`) dans l'ordre reçu du serveur, puis page suivante ; passage à l'onglet « Musiques de mes amis » à partir de la page 1 ; lecture par l'URL du propriétaire, qui continue en changeant d'onglet, et message quand la liste est vide ; ouverture du pop-up « Enregistrer dans… ». |
| `backend/test/discover.test.js` | `401` sans JWT et `400` pour une source inconnue (refusée avant MongoDB) ; présence de l'index `{accesId, createdAt}`. Test d'intégration (si `MONGODB_TEST_URI` est défini) : onglet public sans ses propres musiques, dans l'ordre du plus récent au plus ancien, avec l'auteur (nom, sans email) et l'URL de lecture ; onglet amis avec les musiques `public` et `friendly` d'une amie, sans ses musiques privées ni celles d'un inconnu ; pagination stable ; liste vide pour un utilisateur sans amis. |

## Fichiers modifiés

| Fichier modifié | Modifications faites |
|---|---|
| `backend/src/app.js` | Nouvelle route **`GET /api/discover/tracks?source=public\|friends&page&limit`** (constante `DISCOVER_SOURCES`, `400` pour une autre source). `public` : pistes `public` dont l'auteur n'est pas l'utilisateur connecté. `friends` : pistes `public` et `friendly` des amis (`friendIdsOf`). Tri `createdAt` puis `_id` décroissants, pour un ordre stable entre les pages ; `limit` de 10 par défaut, 20 au maximum. Chaque piste reçoit `owner: {id, name}` (noms lus en une seule requête). Nouvelle fonction **`sharedTrackToPublic()`** : la mise en forme d'une piste vue par un autre utilisateur, partagée avec la route `GET /api/users/:userId/tracks`, qui l'utilise désormais. Les URL de lecture passent par `/api/users/:ownerId/tracks/:trackId/audio\|cover`, qui revérifient les droits à chaque requête. Logs `[discover]`. |
| `backend/src/models/Track.js` | Nouvel index `{ accesId: 1, createdAt: -1 }`, pour garder rapide le tri des musiques publiques par date. |
| `API_CONTRACT.md` | Nouvelle ligne `GET /discover/tracks` dans le tableau et section « Découvrir » : contenu de chaque onglet, ordre, paramètres, format `DiscoverPage` / `DiscoverTrack` (`SharedTrack` + `owner`), index et erreurs. |
| `frontend-starter/src/app/shared/models/user.model.ts` | Nouveaux types `DiscoverSource` (`public` ou `friends`), `DiscoverTrack` (musique visible + auteur) et `DiscoverPage`. |
| `frontend-starter/src/app/shared/services/user.service.ts` | Nouvelle méthode `discover(source, page, limit)`, qui appelle `GET /api/discover/tracks` et traduit les erreurs en messages lisibles. |
| `frontend-starter/src/app/components/discover-page/discover-page.ts` | Remplace la page d'attente par la vraie page. Les deux onglets sont conservés : `selectTab()` recharge à partir de la page 1. Signals de pagination (`tracks`, `page`, `limit`, `total`, `loading`, `error`) ; un compteur ignore une réponse arrivée après un autre changement d'onglet ou de page. Lecture : audio en `Blob`, `ObjectURL` révoquée, musique suivante à la fin d'une piste, lecture conservée en changeant d'onglet ou de page. `saveToPlaylist()` ouvre le pop-up « Enregistrer dans… ». Paginator Material traduit en français. |
| `frontend-starter/src/app/components/discover-page/discover-page.html` | Bloc « En lecture » (« musique de *auteur* ») avec `app-track-player` ; onglets ; description de l'onglet ; liste des musiques (pochette, titre, « par *auteur* » cliquable, format, accès, taille, date, bouton « Enregistrer dans une playlist », bouton ▶ avec `aria-label` « Lire *titre* de *auteur* ») ; message adapté si la liste est vide ; message d'erreur avec « Réessayer » ; `mat-paginator`. |
| `frontend-starter/src/app/components/discover-page/discover-page.css` | Styles des onglets (conservés), du bloc « En lecture », de la liste (ligne en cours surlignée, auteur, badges, spinner), de l'état vide et de la version mobile. Suppression des styles de la page d'attente. |
| `frontend-starter/src/app/shared/components/sidebar/sidebar.ts` | Le lien « Découvrir » n'affiche plus la mention « Bientôt ». |
| `frontend-starter/src/app/shared/components/sidebar/sidebar.spec.ts` | Test mis à jour : seule la page « Albums » reste marquée « Bientôt ». |

## Vérification

- `ng build` : succès.
- Frontend (`ng test --watch=false --build-target=gpc:build`) : 52 réussis sur 52.
- Backend `npm test` : 27 réussis, 0 échec. Les tests d'intégration MongoDB, dont le nouveau, sont ignorés sans `MONGODB_TEST_URI`.
- Dans l'application, avec le compte démo :
  - les deux onglets affichent « Karano kokoro, par Clara », qui se lit (« En lecture · musique de Clara ») ;
  - la lecture continue en changeant d'onglet ;
  - une source inconnue est refusée (`400`).
- Limite : la base ne contient qu'une seule musique publique d'un autre utilisateur. L'ordre et la pagination ne sont donc vérifiés que par les tests (test frontend, et test d'intégration backend).
