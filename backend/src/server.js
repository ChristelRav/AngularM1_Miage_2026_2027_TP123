import mongoose from "mongoose";
import { createApp } from "./app.js";
import { ensureDefaultAcces } from "./models/Acces.js";
import { User } from "./models/User.js";
import { Friendship } from "./models/Friendship.js";
import { Playlist } from "./models/Playlist.js";
import { LEGACY_COLLECTION } from "./migrations/migrate-track-categories.js";
import { ensureDefaultCategories } from "./seeds/categories.seed.js";
import { ensureDefaultEqualizerPresets } from "./seeds/equalizer-presets.seed.js";

// Le port et l'URI viennent de l'environnement du backend, jamais d'Angular.
const port = process.env.PORT || 3000;
const uri = process.env.MONGODB_URI;

if (!uri) {
  const error = new Error("MONGODB_URI manque dans backend/.env");
  console.error("[startup] Configuration MongoDB absente", error);
  throw error;
}

try {
  // `await` suspend le démarrage jusqu'à la connexion effective à MongoDB.
  // Le `then` rend le succès visible dans les logs.
  await mongoose.connect(uri).then(() => {
    console.log("[startup] Connecté à MongoDB Atlas");
    console.log(
      "[startup] La base guitar-practice-cloud est prête à recevoir des données",
    );
    console.log(`[startup] Vérification : http://localhost:${port}/api/health`);
  });
} catch (error) {
  // Ne pas démarrer une API qui ne peut pas accéder à sa base de données.
  console.error("[startup] Échec de connexion à MongoDB", error);
  throw error;
}

try {
  // Le compte de démonstration facilite les premiers tests des étudiants.
  const demoEmail = "demo@example.com";
  const demoExists = await User.exists({ email: demoEmail });

  if (!demoExists) {
    const demoUser = await User.create({
      name: "Demo",
      email: demoEmail,
      password: "Demo1234!",
    });
    console.log(`[startup] Compte de démonstration créé : ${demoUser.id}`);
  } else {
    console.log("[startup] Compte de démonstration déjà présent");
  }
} catch (error) {
  console.error("[startup] Impossible de préparer le compte de démonstration", error);
  throw error;
}

try {
  // Crée les index de friendships (dont l'index unique du couple) et de playlists
  // avant la première requête.
  await Promise.all([Friendship.init(), Playlist.init()]);
  console.log("[startup] Index des collections friendships et playlists prêts");
} catch (error) {
  console.error("[startup] Impossible de préparer les index des amitiés et des playlists", error);
  throw error;
}

try {
  await ensureDefaultAcces();
} catch (error) {
  console.error("[startup] Impossible de préparer les accès par défaut", error);
  throw error;
}

try {
  await ensureDefaultCategories();

  // Les catégories sont maintenant dans tracks.categoryIds : on signale
  // l'ancienne collection de liaison si elle n'a pas encore été migrée.
  const legacy = await mongoose.connection.db
    .listCollections({ name: LEGACY_COLLECTION })
    .toArray();
  if (legacy.length) {
    console.warn(
      `[startup] La collection ${LEGACY_COLLECTION} existe encore : lancez npm run migrate:track-categories`,
    );
  }
} catch (error) {
  console.error("[startup] Impossible de préparer les catégories par défaut", error);
  throw error;
}

try {
  await ensureDefaultEqualizerPresets();
} catch (error) {
  console.error("[startup] Impossible de préparer les ambiances d'égaliseur", error);
  throw error;
}

const server = createApp().listen(port, () => {
  console.log(`Guitar Practice Cloud API: http://localhost:${port}/api/health`);
});

// Le callback `error` couvre notamment un port déjà utilisé.
server.on("error", (error) => {
  console.error(`[startup] Impossible d'écouter sur le port ${port}`, error);
});
