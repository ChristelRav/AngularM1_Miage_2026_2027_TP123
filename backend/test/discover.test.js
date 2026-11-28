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
const authAs = (userId) => ({ headers: { Authorization: `Bearer ${jwt.sign({ sub: String(userId) }, SECRET)}` } });

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("Découvrir exige une authentification et une source connue", async () => {
  assert.equal((await fetch(base + "/api/discover/tracks")).status, 401);
  const response = await fetch(base + "/api/discover/tracks?source=tous", authAs(new mongoose.Types.ObjectId()));
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /public ou friends/);
});

test("Index de tri des musiques par accès et date", () => {
  assert.ok(Track.schema.indexes().some(([fields]) => fields.accesId === 1 && fields.createdAt === -1));
});

test(
  "Découvrir : musiques publiques des autres, puis musiques des amis (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const suffix = new mongoose.Types.ObjectId().toString();
    const users = {};
    const trackIds = [];
    let friendshipId;

    try {
      await ensureDefaultAcces();
      const acces = Object.fromEntries((await Acces.find()).map((item) => [item.accesName, item._id]));
      for (const name of ["moi", "amie", "inconnu"]) {
        users[name] = await User.create({ name: `${name} ${suffix}`, email: `${name}-${suffix}@example.com`, password: "Password123" });
      }
      friendshipId = (
        await Friendship.create({ user1Id: users.moi._id, user2Id: users.amie._id, requestedBy: users.moi._id, status: "ACCEPTED" })
      )._id;
      // Dates croissantes : la plus récente doit sortir en premier.
      let minute = 0;
      const track = async (owner, title, accesName) => {
        const created = await Track.create({
          ownerId: users[owner]._id,
          accesId: acces[accesName],
          title: `${title} ${suffix}`,
          originalName: `${title}.mp3`,
          storedName: `${suffix}-${title}.mp3`,
          mimeType: "audio/mpeg",
          size: 1000,
        });
        await Track.updateOne({ _id: created._id }, { createdAt: new Date(Date.UTC(2020, 0, 1, 0, minute++)) });
        trackIds.push(created._id);
      };
      await track("moi", "ma-publique", "public");
      await track("amie", "amie-publique", "public");
      await track("amie", "amie-amis", "friendly");
      await track("amie", "amie-privee", "privé");
      await track("inconnu", "inconnu-publique", "public");
      await track("inconnu", "inconnu-amis", "friendly");

      const ours = (body) => body.items.filter((item) => item.title.endsWith(suffix)).map((item) => item.title.replace(` ${suffix}`, ""));
      const get = async (query) => (await fetch(`${base}/api/discover/tracks?${query}`, authAs(users.moi._id))).json();

      // Publiques : celles des autres seulement (pas les miennes), les plus récentes d'abord.
      const pub = await get("source=public&limit=20");
      assert.deepEqual(ours(pub), ["inconnu-publique", "amie-publique"]);
      const item = pub.items.find((entry) => entry.title === `amie-publique ${suffix}`);
      assert.deepEqual(item.owner, { id: users.amie.id, name: `amie ${suffix}` });
      assert.equal(item.audioUrl, `/api/users/${users.amie.id}/tracks/${item.id}/audio`);
      assert.ok(!("storedName" in item) && !("email" in item.owner));

      // Amis : publiques et « friendly » des amis, jamais privées ni celles d'un inconnu.
      const friends = await get("source=friends&limit=20");
      assert.deepEqual(ours(friends), ["amie-amis", "amie-publique"]);
      assert.equal(friends.total, 2);

      // Pagination : 1 piste par page, dans le même ordre.
      const page1 = await get("source=friends&limit=1&page=1");
      const page2 = await get("source=friends&limit=1&page=2");
      assert.deepEqual([ours(page1), ours(page2), page1.pages], [["amie-amis"], ["amie-publique"], 2]);

      // Un utilisateur sans amis : liste vide.
      const lonely = await (await fetch(`${base}/api/discover/tracks?source=friends`, authAs(users.inconnu._id))).json();
      assert.deepEqual([lonely.items.length, lonely.total], [0, 0]);
    } finally {
      await Track.deleteMany({ _id: { $in: trackIds } });
      if (friendshipId) await Friendship.deleteOne({ _id: friendshipId });
      await User.deleteMany({ _id: { $in: Object.values(users).map((user) => user._id) } });
      await mongoose.disconnect();
    }
  },
);
