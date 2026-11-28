import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Acces, ensureDefaultAcces } from "../src/models/Acces.js";
import { Friendship } from "../src/models/Friendship.js";
import { Track } from "../src/models/Track.js";
import { User } from "../src/models/User.js";

const SECRET = process.env.JWT_SECRET || "tp1-development-secret";
const tokenFor = (userId) => jwt.sign({ sub: String(userId) }, SECRET);
const authAs = (userId) => ({ headers: { Authorization: `Bearer ${tokenFor(userId)}` } });

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("la recherche et les pistes d'un utilisateur exigent une authentification", async () => {
  const id = "507f1f77bcf86cd799439011";
  for (const url of [
    "/api/users/search?q=clara",
    `/api/users/${id}/tracks`,
    `/api/users/${id}/tracks/${id}/audio`,
    `/api/users/${id}/tracks/${id}/cover`,
  ]) {
    assert.equal((await fetch(base + url)).status, 401, url);
  }
});

test("requêtes invalides refusées avant MongoDB", async () => {
  const me = new mongoose.Types.ObjectId();
  const id = "507f1f77bcf86cd799439011";

  for (const q of ["", "a", "   b  ", "x".repeat(51)]) {
    const response = await fetch(`${base}/api/users/search?q=${encodeURIComponent(q)}`, authAs(me));
    assert.equal(response.status, 400, `q=${JSON.stringify(q)}`);
  }

  const invalidUser = await fetch(`${base}/api/users/pas-un-id/tracks`, authAs(me));
  assert.equal(invalidUser.status, 400);
  assert.equal((await invalidUser.json()).message, "Identifiant d'utilisateur invalide");

  const self = await fetch(`${base}/api/users/${me}/tracks`, authAs(me));
  assert.equal(self.status, 400, "ses propres pistes passent par la bibliothèque");

  const unknownFile = await fetch(`${base}/api/users/${id}/tracks/${id}/lyrics`, authAs(me));
  assert.equal(unknownFile.status, 404);
});

test(
  "recherche par nom et pistes visibles selon l'amitié (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const suffix = new mongoose.Types.ObjectId().toString();
    const users = [];
    const trackIds = [];
    let friendshipId;

    try {
      await ensureDefaultAcces();
      const acces = Object.fromEntries((await Acces.find()).map((item) => [item.accesName, item._id]));
      const create = (name) => User.create({ name, email: `${name.replace(/\W/g, "")}-${suffix}@example.com`, password: "Password123" });
      const me = await create(`Moi ${suffix}`);
      const clara = await create(`Clara ${suffix}`);
      const stranger = await create(`Inconnu ${suffix}`);
      const otherClara = await create(`clara bis ${suffix}`);
      users.push(me, clara, stranger, otherClara);
      friendshipId = (
        await Friendship.create({ user1Id: me._id, user2Id: clara._id, requestedBy: me._id, status: "ACCEPTED" })
      )._id;

      const track = (title, accesName) =>
        Track.create({
          ownerId: clara._id,
          accesId: acces[accesName],
          title,
          originalName: `${title}.mp3`,
          storedName: `${suffix}-${title}.mp3`,
          mimeType: "audio/mpeg",
          size: 1000,
        });
      const [privateTrack, publicTrack, friendlyTrack] = await Promise.all([
        track("prive", "privé"),
        track("public", "public"),
        track("friendly", "friendly"),
      ]);
      trackIds.push(privateTrack._id, publicTrack._id, friendlyTrack._id);

      // Recherche : insensible à la casse, sans l'utilisateur connecté, avec l'email et l'amitié.
      const search = await fetch(`${base}/api/users/search?q=${encodeURIComponent(`CLARA`)}`, authAs(me._id));
      assert.equal(search.status, 200);
      const found = (await search.json()).filter((user) => user.name.includes(suffix));
      assert.deepEqual(found.map((user) => user.name).sort(), [`Clara ${suffix}`, `clara bis ${suffix}`].sort());
      assert.equal(found.find((user) => user.id === clara.id).isFriend, true);
      assert.equal(found.find((user) => user.id === otherClara.id).isFriend, false);
      assert.equal(found.find((user) => user.id === clara.id).email, clara.email);
      const self = await (await fetch(`${base}/api/users/search?q=Moi%20${suffix}`, authAs(me._id))).json();
      assert.equal(self.length, 0, "l'utilisateur connecté n'apparaît pas dans ses résultats");

      // Ami : public + friendly, jamais privé.
      const asFriend = await (await fetch(`${base}/api/users/${clara.id}/tracks?limit=10`, authAs(me._id))).json();
      assert.deepEqual(asFriend.user, { id: clara.id, name: `Clara ${suffix}`, isFriend: true });
      assert.deepEqual(asFriend.items.map((item) => item.title).sort(), ["friendly", "public"]);
      assert.ok(asFriend.items.every((item) => item.audioUrl.startsWith(`/api/users/${clara.id}/tracks/`)));
      assert.ok(asFriend.items.every((item) => !("storedName" in item)));

      // Non-ami : public seulement, et l'audio « friendly » lui est refusé.
      const asStranger = await (await fetch(`${base}/api/users/${clara.id}/tracks?limit=10`, authAs(stranger._id))).json();
      assert.equal(asStranger.user.isFriend, false);
      assert.deepEqual(asStranger.items.map((item) => item.title), ["public"]);
      assert.equal((await fetch(`${base}/api/users/${clara.id}/tracks/${friendlyTrack.id}/audio`, authAs(stranger._id))).status, 404);

      // Personne ne peut écouter une piste privée.
      assert.equal((await fetch(`${base}/api/users/${clara.id}/tracks/${privateTrack.id}/audio`, authAs(me._id))).status, 404);

      const unknown = await fetch(`${base}/api/users/${new mongoose.Types.ObjectId()}/tracks`, authAs(me._id));
      assert.equal(unknown.status, 404);
    } finally {
      if (trackIds.length) await Track.deleteMany({ _id: { $in: trackIds } });
      if (friendshipId) await Friendship.deleteOne({ _id: friendshipId });
      if (users.length) await User.deleteMany({ _id: { $in: users.map((user) => user._id) } });
      await mongoose.disconnect();
    }
  },
);
