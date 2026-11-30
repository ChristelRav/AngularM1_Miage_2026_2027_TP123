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

/** Minimal valid WAV (PCM 16 bits mono) of `bytes` data bytes. */
function wav(bytes = 64) {
  const buffer = Buffer.alloc(44 + bytes);
  buffer.write("RIFF", 0); buffer.writeUInt32LE(36 + bytes, 4); buffer.write("WAVE", 8);
  buffer.write("fmt ", 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36); buffer.writeUInt32LE(bytes, 40);
  return buffer;
}

test("l'enregistrement d'une création exige une authentification", async () => {
  const form = new FormData();
  form.append("audio", new Blob([wav()], { type: "audio/wav" }), "creation.wav");
  form.append("title", "Ma compo");
  assert.equal((await fetch(base + "/api/tracks/created", { method: "POST", body: form })).status, 401);
});

test(
  "Music Lab : création CREATED dans tracks, WAV seulement, 100 Mo, fichiers d'origine intacts (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const filesBefore = new Set(fs.readdirSync(UPLOADS));
    const newFiles = () => fs.readdirSync(UPLOADS).filter((name) => !filesBefore.has(name));
    let user;
    try {
      const register = await fetch(base + "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "lab", email: `lab.${Date.now()}@lab.test`, password: "Password123" }),
      });
      const body = await register.json();
      user = body.user;
      const auth = { Authorization: `Bearer ${body.token}` };
      const create = (fields) => {
        const form = new FormData();
        for (const field of fields) form.append(...field);
        return fetch(base + "/api/tracks/created", { method: "POST", headers: auth, body: form });
      };

      // Erreurs : aucun document, aucun fichier laissé.
      assert.equal((await create([["title", "Sans fichier"]])).status, 400);
      assert.equal((await create([["audio", new Blob([wav()], { type: "audio/wav" }), "a.wav"], ["title", "   "]])).status, 400);
      assert.equal((await create([["audio", new Blob(["mp3"], { type: "audio/mpeg" }), "a.mp3"], ["title", "MP3"]])).status, 400, "WAV seulement");
      assert.equal((await create([["audio", new Blob([wav()], { type: "audio/wav" }), "a.wav"], ["title", "A"], ["accesId", "abc"]])).status, 400);
      assert.equal(await Track.countDocuments({ ownerId: user.id }), 0);
      assert.deepEqual(newFiles(), []);

      // Une piste importée (l'original), puis une création à partir d'elle.
      const imported = new FormData();
      imported.append("audio", new Blob(["original"], { type: "audio/mpeg" }), "original.mp3");
      imported.append("title", "Original");
      const original = await (await fetch(base + "/api/tracks", { method: "POST", headers: auth, body: imported })).json();
      const originalDoc = await Track.findById(original.id).select("+storedName");
      const originalBytes = fs.readFileSync(path.join(UPLOADS, originalDoc.storedName));

      const response = await create([["audio", new Blob([wav(32)], { type: "audio/wav" }), "decoupage.wav"], ["title", "  Mon découpage  "]]);
      assert.equal(response.status, 201);
      const created = await response.json();
      assert.deepEqual(
        [created.title, created.sourceType, created.mimeType, created.accesId.accesName, created.ownerId],
        ["Mon découpage", "CREATED", "audio/wav", "privé", user.id],
      );
      const doc = await Track.findById(created.id).select("+storedName");
      assert.ok(fs.existsSync(path.join(UPLOADS, doc.storedName)), "nouveau fichier écrit dans data/uploads");
      assert.notEqual(doc.storedName, originalDoc.storedName, "un nouveau fichier, pas l'original");
      assert.deepEqual(fs.readFileSync(path.join(UPLOADS, originalDoc.storedName)), originalBytes, "original inchangé");

      // Un WAV de 30 Mo : refusé à l'import (25 Mo), accepté pour une création (100 Mo).
      const big = new Blob([wav(30 * 1024 * 1024)], { type: "audio/wav" });
      const bigImport = new FormData();
      bigImport.append("audio", big, "long.wav");
      assert.equal((await fetch(base + "/api/tracks", { method: "POST", headers: auth, body: bigImport })).status, 400);
      const bigCreated = await create([["audio", big, "mixage.wav"], ["title", "Long mixage"]]);
      assert.equal(bigCreated.status, 201);

      // Le client ne peut pas se déclarer CREATED par la route d'import.
      const forged = new FormData();
      forged.append("audio", new Blob(["x"], { type: "audio/mpeg" }), "x.mp3");
      forged.append("title", "Faux");
      forged.append("sourceType", "CREATED");
      assert.equal((await (await fetch(base + "/api/tracks", { method: "POST", headers: auth, body: forged })).json()).sourceType, "IMPORTED");

      // « Mes créations » : seulement les CREATED de l'utilisateur ; elles se lisent comme les autres pistes.
      const mine = await (await fetch(`${base}/api/tracks?source=CREATED&limit=20`, { headers: auth })).json();
      assert.deepEqual(mine.items.map((t) => t.title).sort(), ["Long mixage", "Mon découpage"]);
      const audio = await fetch(`${base}/api/tracks/${created.id}/audio`, { headers: auth });
      assert.deepEqual([audio.status, audio.headers.get("content-type")], [200, "audio/wav"]);
      assert.equal((await fetch(`${base}/api/tracks/${created.id}`, { method: "DELETE", headers: auth })).status, 204);
      assert.equal(fs.existsSync(path.join(UPLOADS, doc.storedName)), false, "fichier supprimé avec la création");
    } finally {
      if (user) {
        const tracks = await Track.find({ ownerId: user.id }).select("+storedName");
        await Track.deleteMany({ ownerId: user.id });
        for (const track of tracks) fs.rmSync(path.join(UPLOADS, track.storedName), { force: true });
        await User.deleteOne({ _id: user.id });
      }
      assert.deepEqual(newFiles(), [], "aucun fichier de test laissé");
      await mongoose.disconnect();
    }
  },
);
