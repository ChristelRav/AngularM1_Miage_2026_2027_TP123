import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { EQUALIZER_GAIN_MAX, EQUALIZER_GAIN_MIN, PRESET_SLUG_PATTERN } from "../src/models/AudioSettings.js";
import { EqualizerPreset } from "../src/models/EqualizerPreset.js";
import { User } from "../src/models/User.js";
import { DEFAULT_EQUALIZER_PRESETS, ensureDefaultEqualizerPresets } from "../src/seeds/equalizer-presets.seed.js";

const SECRET = process.env.JWT_SECRET || "tp1-development-secret";
const json = (userId) => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${jwt.sign({ sub: String(userId) }, SECRET)}`,
});

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("la liste des ambiances exige une authentification", async () => {
  assert.equal((await fetch(base + "/api/equalizer-presets")).status, 401);
});

test("ambiances par défaut : Normal en premier, slugs uniques et 10 gains valides", () => {
  assert.equal(DEFAULT_EQUALIZER_PRESETS.length, 7);
  assert.deepEqual(DEFAULT_EQUALIZER_PRESETS[0], { slug: "flat", label: "Normal", bands: Array(10).fill(0), order: 0 });
  const slugs = DEFAULT_EQUALIZER_PRESETS.map((preset) => preset.slug);
  assert.equal(new Set(slugs).size, slugs.length, "slugs uniques");
  for (const preset of DEFAULT_EQUALIZER_PRESETS) {
    assert.match(preset.slug, PRESET_SLUG_PATTERN);
    assert.equal(preset.bands.length, 10, preset.slug);
    assert.ok(preset.bands.every((gain) => gain >= EQUALIZER_GAIN_MIN && gain <= EQUALIZER_GAIN_MAX), preset.slug);
  }
});

test("schéma EqualizerPreset : slug, nom et bandes validés", async () => {
  await new EqualizerPreset({ slug: "jazz", label: "Jazz", bands: Array(10).fill(1) }).validate();
  await assert.rejects(new EqualizerPreset({ slug: "Jazz Club", label: "Jazz", bands: Array(10).fill(0) }).validate(), /slug/);
  await assert.rejects(new EqualizerPreset({ slug: "jazz", label: "", bands: Array(10).fill(0) }).validate(), /label/);
  await assert.rejects(new EqualizerPreset({ slug: "jazz", label: "Jazz", bands: Array(9).fill(0) }).validate(), /10 bandes/);
  await assert.rejects(new EqualizerPreset({ slug: "jazz", label: "Jazz", bands: [...Array(9).fill(0), 15] }).validate(), /bands/);
  assert.ok(EqualizerPreset.schema.path("slug").options.unique);
});

test(
  "ambiances lues dans MongoDB et validées à l'enregistrement (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const user = await User.create({
      name: "Ambiances",
      email: `presets-${new mongoose.Types.ObjectId()}@example.com`,
      password: "Password123",
    });
    const extra = `test-${new mongoose.Types.ObjectId()}`;
    try {
      await ensureDefaultEqualizerPresets();
      await ensureDefaultEqualizerPresets(); // relancé : aucun doublon
      for (const { slug } of DEFAULT_EQUALIZER_PRESETS) {
        assert.equal(await EqualizerPreset.countDocuments({ slug }), 1, slug);
      }
      // Une ambiance ajoutée dans la base apparaît sans changer le code ; désactivée, elle disparaît.
      await EqualizerPreset.create({ slug: extra, label: "Test", bands: Array(10).fill(2), order: 99 });
      const headers = json(user._id);
      let list = await (await fetch(base + "/api/equalizer-presets", { headers })).json();
      assert.equal(list[0].slug, "flat");
      assert.ok(list.some((preset) => preset.slug === extra));

      const save = (preset) =>
        fetch(base + "/api/users/me/audio-settings", {
          method: "PUT",
          headers,
          body: JSON.stringify({ preset, bands: Array(10).fill(2) }),
        });
      assert.equal((await save(extra)).status, 200);
      assert.equal((await save("inconnue")).status, 400);

      await EqualizerPreset.updateOne({ slug: extra }, { isActive: false });
      list = await (await fetch(base + "/api/equalizer-presets", { headers })).json();
      assert.ok(!list.some((preset) => preset.slug === extra));
      assert.equal((await save(extra)).status, 400, "une ambiance désactivée n'est plus acceptée");
      assert.equal((await save("custom")).status, 200);
    } finally {
      await EqualizerPreset.deleteOne({ slug: extra });
      await User.deleteOne({ _id: user._id });
      await mongoose.disconnect();
    }
  },
);
