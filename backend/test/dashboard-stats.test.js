import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp, parseCategoryFilter, tracksFilterFor } from "../src/app.js";
import { Category } from "../src/models/Category.js";
import { Playlist } from "../src/models/Playlist.js";
import { Track } from "../src/models/Track.js";
import { User } from "../src/models/User.js";

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

const A = "507f1f77bcf86cd799439011";
const B = "507f1f77bcf86cd799439012";

test("parseCategoryFilter : paramètre répété, virgules, doublons, valeurs invalides", () => {
  assert.deepEqual(parseCategoryFilter(undefined), []);
  assert.deepEqual(parseCategoryFilter(""), []);
  assert.deepEqual(parseCategoryFilter(A), [A]);
  assert.deepEqual(parseCategoryFilter([A, B, A]), [A, B]);
  assert.deepEqual(parseCategoryFilter(`${A},${B}`), [A, B]);
  assert.deepEqual(parseCategoryFilter(`${A.toUpperCase()},${A}`), [A], "insensible à la casse");
  assert.equal(parseCategoryFilter("rock"), null);
  assert.equal(parseCategoryFilter([A, "x"]), null);
  // 12 caractères quelconques sont un ObjectId « valide » pour mongoose : refusés ici.
  assert.equal(parseCategoryFilter("aaaaaaaaaaaa"), null);
  assert.equal(parseCategoryFilter({ $ne: null }), null, "pas d'injection d'opérateur");
});

test("tracksFilterFor : union des catégories avec $in, ObjectId pour l'agrégation", () => {
  const owner = new mongoose.Types.ObjectId();
  const all = tracksFilterFor(owner);
  assert.ok(all.ownerId instanceof mongoose.Types.ObjectId);
  assert.equal(all.categoryIds, undefined, "aucun filtre : toutes les pistes");
  const some = tracksFilterFor(String(owner), [A, B]);
  assert.deepEqual(some.categoryIds.$in.map(String), [A, B]);
  assert.ok(some.categoryIds.$in.every((id) => id instanceof mongoose.Types.ObjectId));
});

test("statistiques : authentification exigée et filtre invalide refusé", async () => {
  assert.equal((await fetch(base + "/api/tracks/stats")).status, 401);
  assert.equal((await fetch(`${base}/api/tracks/stats?categoryIds=${A}`)).status, 401);
});

test(
  "statistiques filtrées par catégories, sans double comptage (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const stamp = Date.now();
    const users = [];
    const categoryIds = [];
    try {
      const register = async (name) => {
        const response = await fetch(base + "/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email: `${name}.${stamp}@stats.test`, password: "Password123" }),
        });
        const body = await response.json();
        users.push(body.user.id);
        return { id: body.user.id, auth: { Authorization: `Bearer ${body.token}` } };
      };
      const me = await register("stats");
      const other = await register("autre");

      const [rock, jazz, old] = await Category.create([
        { name: "Rock test", slug: `rock-test-${stamp}`, type: "GENRE" },
        { name: "Jazz test", slug: `jazz-test-${stamp}`, type: "GENRE" },
        { name: "Ancienne", slug: `ancienne-${stamp}`, type: "MOOD", isActive: false },
      ]);
      categoryIds.push(rock._id, jazz._id, old._id);

      // Pistes insérées directement (pas de fichier audio nécessaire pour les statistiques).
      const track = (ownerId, title, extra) => ({
        _id: new mongoose.Types.ObjectId(),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        title,
        originalName: `${title}.mp3`,
        storedName: `stats-${stamp}-${title}.mp3`,
        mimeType: "audio/mpeg",
        size: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...extra,
      });
      const t1 = track(me.id, "rock-jazz", { sourceType: "IMPORTED", categoryIds: [rock._id, jazz._id] });
      const t2 = track(me.id, "rock-cree", { sourceType: "CREATED", categoryIds: [rock._id] });
      const t3 = track(me.id, "jazz", { sourceType: "IMPORTED", categoryIds: [jazz._id, old._id] });
      // Ancienne piste : ni sourceType ni categoryIds.
      const t4 = track(me.id, "ancienne", {});
      // Donnée incohérente : la même catégorie deux fois dans le tableau.
      const t5 = track(me.id, "rock-double", { sourceType: "CREATED", categoryIds: [rock._id, rock._id] });
      // Piste rock d'un autre utilisateur : jamais comptée.
      const t6 = track(other.id, "rock-autre", { sourceType: "IMPORTED", categoryIds: [rock._id] });
      await Track.collection.insertMany([t1, t2, t3, t4, t5, t6]);
      await Playlist.create([
        { ownerId: me.id, name: "Avec rock-jazz", trackIds: [t1._id] },
        { ownerId: me.id, name: "Avec ancienne", trackIds: [t4._id] },
        { ownerId: me.id, name: "Vide", trackIds: [] },
        { ownerId: other.id, name: "Autre", trackIds: [t6._id] },
      ]);

      const stats = async (query = "") => {
        const response = await fetch(`${base}/api/tracks/stats${query}`, { headers: me.auth });
        assert.equal(response.status, 200);
        return response.json();
      };
      const counts = (body) => [body.total, body.imported, body.created, body.playlists];
      const breakdown = (body) => body.byCategory.map((row) => [row.name, row.count]);

      // Sans filtre : même résultat que l'ancien tableau de bord (toutes les pistes et playlists).
      const all = await stats();
      assert.deepEqual(all.categoryIds, []);
      assert.deepEqual(counts(all), [5, 3, 2, 3]);
      assert.deepEqual(breakdown(all), [["Rock test", 3], ["Jazz test", 2]], "catégorie inactive absente, doublon ignoré");

      // Une catégorie.
      const rockOnly = await stats(`?categoryIds=${rock.id}`);
      assert.deepEqual(counts(rockOnly), [3, 1, 2, 1]);
      assert.deepEqual(breakdown(rockOnly), [["Rock test", 3]]);

      // Deux catégories : t1 (rock + jazz) n'est compté qu'une fois → 4 et non 5.
      const both = await stats(`?categoryIds=${rock.id}&categoryIds=${jazz.id}`);
      assert.deepEqual(counts(both), [4, 2, 2, 1]);
      assert.deepEqual(breakdown(both), [["Rock test", 3], ["Jazz test", 2]]);
      assert.deepEqual(counts(await stats(`?categoryIds=${jazz.id},${rock.id}`)), [4, 2, 2, 1], "forme avec virgules");

      // Catégorie sans piste.
      assert.deepEqual(counts(await stats(`?categoryIds=${new mongoose.Types.ObjectId()}`)), [0, 0, 0, 0]);
      // Identifiant invalide.
      assert.equal((await fetch(`${base}/api/tracks/stats?categoryIds=rock`, { headers: me.auth })).status, 400);

      // La liste des pistes accepte le même filtre (dernières musiques du tableau de bord), sans doublon.
      const list = await (await fetch(`${base}/api/tracks?limit=20&categoryIds=${rock.id}&categoryIds=${jazz.id}`, { headers: me.auth })).json();
      assert.equal(list.total, 4);
      assert.equal(new Set(list.items.map((item) => item.id)).size, 4);
      assert.deepEqual(list.items.map((item) => item.title).sort(), ["jazz", "rock-cree", "rock-double", "rock-jazz"]);
      const createdRock = await (await fetch(`${base}/api/tracks?limit=20&source=CREATED&categoryIds=${rock.id}`, { headers: me.auth })).json();
      assert.equal(createdRock.total, 2, "filtres origine et catégories combinés");
      assert.equal((await fetch(`${base}/api/tracks?categoryIds=x`, { headers: me.auth })).status, 400);
    } finally {
      await Track.deleteMany({ ownerId: { $in: users } });
      await Playlist.deleteMany({ ownerId: { $in: users } });
      await Category.deleteMany({ _id: { $in: categoryIds } });
      await User.deleteMany({ _id: { $in: users } });
      await mongoose.disconnect();
    }
  },
);
