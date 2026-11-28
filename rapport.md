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
