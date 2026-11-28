import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import {
  audioSettingsToPublic,
  defaultAudioSettings,
  EQUALIZER_BANDS,
  parseAudioSettings,
} from "../src/models/AudioSettings.js";
import { User } from "../src/models/User.js";

const SECRET = process.env.JWT_SECRET || "tp1-development-secret";
const json = (userId) => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${jwt.sign({ sub: String(userId) }, SECRET)}`,
});
const ROCK = [5, 4, 3, 1, -1, -1, 1, 3, 4, 5];

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("l'égaliseur exige une authentification", async () => {
  assert.equal((await fetch(base + "/api/users/me/audio-settings")).status, 401);
  const put = await fetch(base + "/api/users/me/audio-settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "flat", bands: Array(10).fill(0) }),
  });
  assert.equal(put.status, 401);
});

test("un égaliseur invalide est refusé avant MongoDB", async () => {
  const headers = json(new mongoose.Types.ObjectId());
  const invalid = [
    { preset: "Jazz Rock!", bands: ROCK },
    { preset: 42, bands: ROCK },
    { preset: "rock", bands: ROCK.slice(0, 9) },
    { preset: "rock", bands: [...ROCK.slice(0, 9), 13] },
    { preset: "rock", bands: [...ROCK.slice(0, 9), "5"] },
    { preset: "rock", bands: ROCK, pitch: 13 },
    { preset: "rock", bands: ROCK, pitch: 1.5 },
    { preset: "rock", bands: ROCK, pitch: "2" },
    {},
  ];
  for (const body of invalid) {
    const response = await fetch(base + "/api/users/me/audio-settings", { method: "PUT", headers, body: JSON.stringify(body) });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
});

test("égaliseur par défaut, validation et arrondi", async () => {
  assert.deepEqual(defaultAudioSettings(), { preset: "flat", bands: Array(EQUALIZER_BANDS).fill(0), pitch: 0 });
  // Un compte qui n'a jamais réglé l'égaliseur reçoit « Normal ».
  assert.deepEqual(audioSettingsToPublic(undefined), {
    preset: "flat",
    bands: Array(10).fill(0),
    pitch: 0,
    updatedAt: null,
  });
  // La tonalité est facultative (0 par défaut) et accepte -12 à +12 demi-tons.
  assert.equal(parseAudioSettings({ preset: "rock", bands: ROCK }).settings.pitch, 0);
  assert.equal(parseAudioSettings({ preset: "rock", bands: ROCK, pitch: -12 }).settings.pitch, -12);
  assert.deepEqual(parseAudioSettings({ preset: "custom", bands: [1.04, 0, 0, 0, 0, 0, 0, 0, 0, -12] }).settings.bands[0], 1);

  // Le schéma refuse aussi les valeurs hors limites (deuxième barrière après la route).
  const user = new User({ name: "Test", email: "eq@example.com", password: "Password123" });
  user.audioSettings = { preset: "rock", bands: ROCK };
  await user.validate();
  assert.equal(user.audioSettings.preset, "rock");
  user.audioSettings = { preset: "rock", bands: [...ROCK.slice(0, 9), 20] };
  await assert.rejects(user.validate(), /bands/);
  user.audioSettings = { preset: "rock", bands: ROCK.slice(0, 3) };
  await assert.rejects(user.validate(), /10 bandes/);
  user.audioSettings = { preset: "rock", bands: ROCK, pitch: 2.5 };
  await assert.rejects(user.validate(), /demi-tons/);
});

test(
  "l'égaliseur est enregistré sur le compte (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const user = await User.create({
      name: "Égaliseur",
      email: `eq-${new mongoose.Types.ObjectId()}@example.com`,
      password: "Password123",
    });
    try {
      const headers = json(user._id);
      const initial = await (await fetch(base + "/api/users/me/audio-settings", { headers })).json();
      assert.equal(initial.preset, "flat");

      const saved = await fetch(base + "/api/users/me/audio-settings", {
        method: "PUT",
        headers,
        body: JSON.stringify({ preset: "rock", bands: ROCK, pitch: -2 }),
      });
      assert.equal(saved.status, 200);
      const reloaded = await (await fetch(base + "/api/users/me/audio-settings", { headers })).json();
      assert.deepEqual([reloaded.preset, reloaded.bands, reloaded.pitch], ["rock", ROCK, -2]);
      assert.ok(reloaded.updatedAt);

      // Retour à la normale.
      await fetch(base + "/api/users/me/audio-settings", { method: "PUT", headers, body: JSON.stringify(defaultAudioSettings()) });
      const reset = await (await fetch(base + "/api/users/me/audio-settings", { headers })).json();
      assert.deepEqual([reset.preset, reset.bands, reset.pitch], ["flat", Array(10).fill(0), 0]);
    } finally {
      await User.deleteOne({ _id: user._id });
      await mongoose.disconnect();
    }
  },
);
