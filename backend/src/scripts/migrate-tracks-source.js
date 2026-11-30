import mongoose from "mongoose";
import { migrateTracksWithoutSource } from "../migrations/migrate-tracks-source.js";

const uri = process.env.MONGODB_URI;
const dryRun = process.argv.includes("--dry-run");

if (!uri) {
  throw new Error("MONGODB_URI manque dans backend/.env");
}

try {
  await mongoose.connect(uri);
  const result = await migrateTracksWithoutSource({ dryRun });
  console.log(
    dryRun
      ? `[migration] Simulation : ${result.matchedCount} track(s) sans origine recevraient sourceType = IMPORTED.`
      : `[migration] sourceType = IMPORTED : ${result.modifiedCount} track(s) mis à jour sur ${result.matchedCount}.`,
  );
} catch (error) {
  console.error("[migration] Échec de l'attribution de l'origine des tracks", error);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
