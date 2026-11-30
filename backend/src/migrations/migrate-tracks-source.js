import { Track } from "../models/Track.js";

/**
 * Donne une origine aux pistes enregistrées avant le champ `sourceType`.
 * Jusqu'ici, Guitar Cloud ne permettait que l'import de fichiers audio : leur
 * origine est donc IMPORTED. Seules les pistes sans origine sont modifiées
 * (une piste déjà CREATED ou IMPORTED n'est jamais touchée), et la migration
 * peut être relancée sans effet. `updatedAt` n'est pas modifié.
 */
export async function migrateTracksWithoutSource({ TrackModel = Track, dryRun = false } = {}) {
  const filter = { $or: [{ sourceType: { $exists: false } }, { sourceType: null }] };
  const missing = await TrackModel.countDocuments(filter);
  if (dryRun) return { dryRun, matchedCount: missing, modifiedCount: 0 };

  const result = await TrackModel.updateMany(filter, { $set: { sourceType: "IMPORTED" } }, { timestamps: false });
  return { dryRun, matchedCount: result.matchedCount, modifiedCount: result.modifiedCount };
}
