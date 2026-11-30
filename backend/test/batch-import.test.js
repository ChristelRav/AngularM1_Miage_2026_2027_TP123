import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import { User } from "../src/models/User.js";

const UPLOADS = path.resolve("data/uploads");
let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("l'import par liste exige une authentification", async () => {
  const form = new FormData();
  form.append("audio", new Blob(["x"], { type: "audio/mpeg" }), "a.mp3");
  form.append("titles", "A");
  assert.equal((await fetch(base + "/api/tracks/batch", { method: "POST", body: form })).status, 401);
});

test("le modèle Track permet de partager un fichier (storedName indexé, non unique)", () => {
  const index = Track.schema.indexes().find(([fields]) => fields.storedName === 1);
  assert.ok(index, "index sur storedName");
  assert.notEqual(index[1].unique, true);
});

test(
  "import par liste : 5 titres, un seul fichier partagé, lecture, suppression et erreurs (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    await Track.init();
    const filesBefore = new Set(fs.readdirSync(UPLOADS));
    const newFiles = () => fs.readdirSync(UPLOADS).filter((name) => !filesBefore.has(name));
    let user;
    const created = [];

    try {
      const register = await fetch(base + "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "batch", email: `batch.${Date.now()}@batch.test`, password: "Password123" }),
      });
      const body = await register.json();
      user = body.user;
      const auth = { Authorization: `Bearer ${body.token}` };
      const titles = ["Bohemian Rhapsody", "Hotel California", "Nothing Else Matters", "Stairway to Heaven", "Sweet Child O' Mine"];
      const send = (fields) => {
        const form = new FormData();
        for (const field of fields) form.append(...field);
        return fetch(base + "/api/tracks/batch", { method: "POST", headers: auth, body: form });
      };
      const audio = () => ["audio", new Blob(["contenu audio partagé"], { type: "audio/mpeg" }), "backing_tracks.mp3"];

      // ---- Erreurs : aucun document créé, aucun fichier laissé sur le disque ----
      assert.equal((await send(titles.map((t) => ["titles", t]))).status, 400, "sans fichier");
      const noTitle = await send([audio(), ["titles", "   "]]);
      assert.deepEqual([noTitle.status, (await noTitle.json()).message], [400, "Au moins un titre est requis"]);
      assert.equal((await send([audio(), ["titles", "x".repeat(201)]])).status, 400, "titre trop long");
      assert.equal((await send([audio(), ["titles", "A"], ["accesId", "abc"]])).status, 400, "accès invalide");
      const badFormat = await send([["audio", new Blob(["x"], { type: "image/png" }), "x.png"], ["titles", "A"]]);
      assert.equal(badFormat.status, 400, "format refusé");
      assert.equal(await Track.countDocuments({ ownerId: user.id }), 0);
      assert.deepEqual(newFiles(), [], "aucun fichier orphelin après les erreurs");

      // ---- 5 titres + 1 fichier : 5 documents, 1 seul fichier physique ----
      const response = await send([audio(), ...titles.map((t) => ["titles", t]), ["titles", "hotel california"]]);
      assert.equal(response.status, 201);
      const { items } = await response.json();
      created.push(...items.map((item) => item.id));
      assert.deepEqual(items.map((item) => item.title), titles, "titres dans l'ordre, doublon retiré");
      assert.ok(items.every((item) => item.originalName === "backing_tracks.mp3" && item.accesId?.accesName === "privé"));

      const docs = await Track.find({ _id: { $in: created } }).select("+storedName");
      assert.equal(docs.length, 5, "5 documents distincts");
      assert.equal(new Set(docs.map((doc) => doc.id)).size, 5);
      const storedNames = new Set(docs.map((doc) => doc.storedName));
      assert.equal(storedNames.size, 1, "un seul storedName pour les 5 pistes");
      const [storedName] = storedNames;
      assert.deepEqual(newFiles(), [storedName], "un seul fichier écrit sur le disque");

      // ---- Lecture de chaque morceau ----
      for (const id of created) {
        const audioResponse = await fetch(`${base}/api/tracks/${id}/audio`, { headers: auth });
        assert.equal(audioResponse.status, 200);
        assert.equal(await audioResponse.text(), "contenu audio partagé");
      }

      // ---- Suppression : le fichier reste tant qu'une piste l'utilise ----
      for (const id of created.slice(0, 4)) {
        assert.equal((await fetch(`${base}/api/tracks/${id}`, { method: "DELETE", headers: auth })).status, 204);
        assert.ok(fs.existsSync(path.join(UPLOADS, storedName)), "fichier conservé");
      }
      const last = created[4];
      assert.equal((await fetch(`${base}/api/tracks/${last}/audio`, { headers: auth })).status, 200, "la dernière piste se lit encore");
      assert.equal((await fetch(`${base}/api/tracks/${last}`, { method: "DELETE", headers: auth })).status, 204);
      assert.equal(fs.existsSync(path.join(UPLOADS, storedName)), false, "fichier supprimé avec la dernière piste");
      created.length = 0;

      // ---- Réimportation : nouvel import indépendant, puis un import individuel reste normal ----
      const again = await send([audio(), ["titles", "Imagine"], ["titles", "Let It Be"]]);
      assert.equal(again.status, 201);
      created.push(...(await again.json()).items.map((item) => item.id));
      assert.equal(newFiles().length, 1, "un nouveau fichier pour le nouvel import");
      const single = new FormData();
      single.append("audio", new Blob(["seul"], { type: "audio/mpeg" }), "seul.mp3");
      single.append("title", "Seul");
      const singleResponse = await fetch(base + "/api/tracks", { method: "POST", headers: auth, body: single });
      assert.equal(singleResponse.status, 201, "l'import individuel fonctionne toujours");
      const singleId = (await singleResponse.json()).id;
      created.push(singleId);
      assert.equal((await fetch(`${base}/api/tracks/${singleId}`, { method: "DELETE", headers: auth })).status, 204);
      assert.equal(newFiles().length, 1, "le fichier d'un import individuel est supprimé comme avant");
      created.splice(created.indexOf(singleId), 1);
    } finally {
      // Nettoyage : pistes restantes (par l'API, pour supprimer leurs fichiers), puis le compte.
      if (user) {
        const remaining = await Track.find({ ownerId: user.id }).select("+storedName");
        await Track.deleteMany({ ownerId: user.id });
        for (const storedName of new Set(remaining.map((track) => track.storedName))) {
          fs.rmSync(path.join(UPLOADS, storedName), { force: true });
        }
        await User.deleteOne({ _id: user.id });
      }
      await mongoose.disconnect();
    }
  },
);
