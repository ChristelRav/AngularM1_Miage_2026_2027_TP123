import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Acces } from "../src/models/Acces.js";
import { Track, TRACK_SOURCE_TYPES } from "../src/models/Track.js";
import { User } from "../src/models/User.js";
import { migrateTracksWithoutSource } from "../src/migrations/migrate-tracks-source.js";

const UPLOADS = path.resolve("data/uploads");
let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("schéma Track : sourceType CREATED ou IMPORTED, IMPORTED par défaut, indépendant de l'accès", async () => {
  assert.deepEqual(TRACK_SOURCE_TYPES, ["CREATED", "IMPORTED"]);
  assert.deepEqual(Track.schema.path("sourceType").enumValues, ["CREATED", "IMPORTED"]);
  assert.equal(Track.schema.path("sourceType").defaultValue, "IMPORTED");
  const base = { ownerId: new mongoose.Types.ObjectId(), accesId: new mongoose.Types.ObjectId(), title: "t", originalName: "a.mp3", storedName: "x.mp3", mimeType: "audio/mpeg", size: 1 };
  assert.equal(new Track(base).sourceType, "IMPORTED");
  assert.equal(new Track({ ...base, sourceType: "CREATED" }).toPublic().sourceType, "CREATED");
  await assert.rejects(new Track({ ...base, sourceType: "PUBLIC" }).validate(), /sourceType/);
  assert.ok(Track.schema.indexes().some(([fields]) => fields.ownerId === 1 && fields.sourceType === 1 && fields.createdAt === -1));
});

test("migration : simulation puis attribution de IMPORTED aux seules pistes sans origine", async () => {
  const calls = [];
  const FakeTrack = {
    countDocuments: async (filter) => (calls.push(["count", filter]), 3),
    updateMany: async (filter, update, options) => (calls.push(["update", filter, update, options]), { matchedCount: 3, modifiedCount: 3 }),
  };
  assert.deepEqual(await migrateTracksWithoutSource({ TrackModel: FakeTrack, dryRun: true }), { dryRun: true, matchedCount: 3, modifiedCount: 0 });
  assert.equal(calls.filter(([kind]) => kind === "update").length, 0, "la simulation n'écrit rien");
  await migrateTracksWithoutSource({ TrackModel: FakeTrack });
  const [, filter, update, options] = calls.find(([kind]) => kind === "update");
  assert.deepEqual(filter, { $or: [{ sourceType: { $exists: false } }, { sourceType: null }] });
  assert.deepEqual(update, { $set: { sourceType: "IMPORTED" } });
  assert.deepEqual(options, { timestamps: false }, "updatedAt n'est pas modifié");
});

test("le filtre ?source exige une authentification", async () => {
  assert.equal((await fetch(base + "/api/tracks?source=CREATED")).status, 401);
});

test(
  "origine des pistes : imports IMPORTED, filtre CREATED / IMPORTED, anciennes pistes, migration (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    let user;
    try {
      const register = await fetch(base + "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "source", email: `source.${Date.now()}@source.test`, password: "Password123" }),
      });
      const body = await register.json();
      user = body.user;
      const auth = { Authorization: `Bearer ${body.token}` };
      const list = async (query = "") => (await fetch(`${base}/api/tracks?limit=20${query}`, { headers: auth })).json();

      // Import individuel et import par liste : IMPORTED.
      const single = new FormData();
      single.append("audio", new Blob(["a"], { type: "audio/mpeg" }), "a.mp3");
      single.append("title", "Import seul");
      const imported = await (await fetch(base + "/api/tracks", { method: "POST", headers: auth, body: single })).json();
      assert.equal(imported.sourceType, "IMPORTED");
      const batch = new FormData();
      batch.append("audio", new Blob(["b"], { type: "audio/mpeg" }), "b.mp3");
      batch.append("titles", "Liste 1");
      batch.append("titles", "Liste 2");
      const batchItems = (await (await fetch(base + "/api/tracks/batch", { method: "POST", headers: auth, body: batch })).json()).items;
      assert.deepEqual(batchItems.map((t) => t.sourceType), ["IMPORTED", "IMPORTED"]);

      // Pas encore de route de création : une piste CREATED est insérée par le modèle, avec un accès public
      // (l'origine et l'accès sont indépendants).
      const publicAccess = await Acces.findOne({ accesName: "public" });
      await Track.create({
        ownerId: user.id, accesId: publicAccess._id, sourceType: "CREATED", title: "Ma compo",
        originalName: "compo.webm", storedName: "compo-test.webm", mimeType: "audio/webm", size: 1,
      });
      // Ancienne piste sans le champ (écrite directement, comme avant cette évolution).
      const legacyId = new mongoose.Types.ObjectId();
      const legacyDate = new Date("2026-01-01T00:00:00Z");
      await Track.collection.insertOne({
        _id: legacyId, ownerId: new mongoose.Types.ObjectId(user.id), title: "Ancienne", originalName: "old.mp3",
        storedName: "old-test.mp3", mimeType: "audio/mpeg", size: 1, createdAt: legacyDate, updatedAt: legacyDate,
      });

      const all = await list();
      assert.equal(all.total, 5);
      assert.equal(all.items.find((t) => t.title === "Ancienne").sourceType, "IMPORTED", "ancienne piste lue comme IMPORTED");
      const created = await list("&source=CREATED");
      assert.deepEqual(created.items.map((t) => [t.title, t.sourceType, t.accesId.accesName]), [["Ma compo", "CREATED", "public"]]);
      assert.equal(created.total, 1);
      const importedOnly = await list("&source=imported");
      assert.equal(importedOnly.total, 4, "les imports, y compris l'ancienne piste sans le champ");
      assert.ok(importedOnly.items.every((t) => t.sourceType === "IMPORTED"));
      assert.equal((await fetch(`${base}/api/tracks?source=PUBLIC`, { headers: auth })).status, 400);

      // Migration réelle : seule l'ancienne piste change, sans modifier updatedAt ; la piste CREATED reste CREATED.
      await migrateTracksWithoutSource({ TrackModel: { countDocuments: (f) => Track.countDocuments({ ...f, ownerId: user.id }), updateMany: (f, u, o) => Track.updateMany({ ...f, ownerId: user.id }, u, o) } });
      const legacy = await Track.collection.findOne({ _id: legacyId });
      assert.equal(legacy.sourceType, "IMPORTED");
      assert.equal(legacy.updatedAt.toISOString(), legacyDate.toISOString());
      assert.equal(await Track.countDocuments({ ownerId: user.id, sourceType: "CREATED" }), 1);
    } finally {
      if (user) {
        const tracks = await Track.find({ ownerId: user.id }).select("+storedName");
        await Track.deleteMany({ ownerId: user.id });
        for (const storedName of new Set(tracks.map((t) => t.storedName))) fs.rmSync(path.join(UPLOADS, storedName), { force: true });
        await User.deleteOne({ _id: user.id });
      }
      await mongoose.disconnect();
    }
  },
);
