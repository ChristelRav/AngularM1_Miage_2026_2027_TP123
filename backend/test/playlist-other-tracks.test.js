import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Acces, ensureDefaultAcces } from "../src/models/Acces.js";
import { Friendship } from "../src/models/Friendship.js";
import { Playlist } from "../src/models/Playlist.js";
import { Track } from "../src/models/Track.js";
import { User } from "../src/models/User.js";

const SECRET = process.env.JWT_SECRET || "tp1-development-secret";

test(
  "playlist : musiques d'autres utilisateurs visibles seulement (MONGODB_TEST_URI requis)",
  { skip: !process.env.MONGODB_TEST_URI },
  async () => {
    await mongoose.connect(process.env.MONGODB_TEST_URI);
    const server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const suffix = new mongoose.Types.ObjectId().toString();
    const users = {};
    const trackIds = [];
    const friendshipIds = [];

    try {
      await ensureDefaultAcces();
      const acces = Object.fromEntries((await Acces.find()).map((item) => [item.accesName, item._id]));
      for (const name of ["moi", "clara", "invite"]) {
        users[name] = await User.create({ name, email: `${name}-${suffix}@example.com`, password: "Password123" });
      }
      // moi est ami avec clara et avec invite ; invite n'est PAS ami avec clara.
      for (const other of [users.clara, users.invite]) {
        const friendship = await Friendship.create({
          user1Id: users.moi._id,
          user2Id: other._id,
          requestedBy: users.moi._id,
          status: "ACCEPTED",
        });
        friendshipIds.push(friendship._id);
      }
      const track = (title, accesName) =>
        Track.create({
          ownerId: users.clara._id,
          accesId: acces[accesName],
          title,
          originalName: `${title}.mp3`,
          storedName: `${suffix}-${title}.mp3`,
          mimeType: "audio/mpeg",
          size: 1000,
        });
      const [publicTrack, friendlyTrack, privateTrack] = await Promise.all([
        track("public", "public"),
        track("friendly", "friendly"),
        track("prive", "privé"),
      ]);
      trackIds.push(publicTrack._id, friendlyTrack._id, privateTrack._id);

      const call = (who, method, url, body) =>
        fetch(base + url, {
          method,
          headers: {
            Authorization: `Bearer ${jwt.sign({ sub: users[who].id }, SECRET)}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      const created = await (await call("moi", "POST", "/api/playlists", { name: "Découvertes" })).json();
      const id = created.id;
      const add = (trackId) => call("moi", "POST", `/api/playlists/${id}/tracks`, { trackId });

      assert.equal((await add(publicTrack.id)).status, 201, "musique publique d'un autre utilisateur");
      assert.equal((await add(friendlyTrack.id)).status, 201, "musique « amis » d'une amie");
      assert.equal((await add(privateTrack.id)).status, 404, "musique privée refusée");

      const mine = await (await call("moi", "GET", `/api/playlists/${id}`)).json();
      assert.deepEqual(mine.tracks.map((t) => t.title), ["public", "friendly"]);
      assert.equal((await call("moi", "GET", `/api/playlists/${id}/tracks/${friendlyTrack.id}/audio`)).status !== 404, true);

      // Partagée avec invite (ami de moi, pas de clara) : la musique « amis » de clara ne fuit pas.
      assert.equal((await call("moi", "POST", `/api/playlists/${id}/shares`, { userIds: [users.invite.id] })).status, 200);
      const shared = await (await call("invite", "GET", `/api/playlists/${id}`)).json();
      assert.deepEqual(shared.tracks.map((t) => t.title), ["public"]);
      assert.equal(shared.trackCount, 1);
      assert.equal((await call("invite", "GET", `/api/playlists/${id}/tracks/${friendlyTrack.id}/audio`)).status, 404);

      // Si clara rend sa musique publique privée, elle disparaît aussi de la playlist de moi.
      await Track.updateOne({ _id: publicTrack._id }, { accesId: acces["privé"] });
      const after = await (await call("moi", "GET", `/api/playlists/${id}`)).json();
      assert.deepEqual(after.tracks.map((t) => t.title), ["friendly"]);
    } finally {
      await Playlist.deleteMany({ ownerId: users.moi?._id });
      await Track.deleteMany({ _id: { $in: trackIds } });
      await Friendship.deleteMany({ _id: { $in: friendshipIds } });
      await User.deleteMany({ _id: { $in: Object.values(users).map((user) => user._id) } });
      await new Promise((resolve) => server.close(resolve));
      await mongoose.disconnect();
    }
  },
);
