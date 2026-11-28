import { EqualizerPreset } from "../models/EqualizerPreset.js";

/*
 * Ambiances d'égaliseur créées au démarrage du backend. Le slug sert de clé
 * unique : une ambiance déjà présente n'est ni dupliquée ni modifiée. Une
 * ambiance retouchée ou désactivée dans MongoDB garde donc ses valeurs.
 * Gains en dB pour 31, 62, 125, 250, 500 Hz, 1, 2, 4, 8 et 16 kHz.
 */
export const DEFAULT_EQUALIZER_PRESETS = [
  // Réglage par défaut : le son n'est pas modifié.
  { slug: "flat", label: "Normal", bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // Basses et aigus marqués, médiums légèrement creusés.
  { slug: "rock", label: "Rock", bands: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5] },
  // Sub-basses profondes, aigus nets.
  { slug: "electro", label: "Électro", bands: [6, 5, 2, 0, -2, 0, 1, 3, 4, 5] },
  // Son chaud et étouffé, comme une vieille cassette.
  { slug: "lofi", label: "Lo-fi", bands: [3, 2, 1, 0, -1, -2, -3, -5, -8, -10] },
  // Clochettes et scintillements brillants.
  { slug: "christmas", label: "Noël", bands: [1, 1, 0, 1, 2, 3, 3, 2, 3, 4] },
  // Aérien et léger : moins de basses, aigus scintillants.
  { slug: "feerique", label: "Féerique", bands: [-2, -1, 0, 0, 1, 2, 4, 5, 6, 6] },
  // Basses grondantes, haut du spectre sombre.
  { slug: "horror", label: "Horreur", bands: [6, 5, 3, 0, -2, -4, -2, 1, 3, -2] },
].map((preset, order) => ({ ...preset, order }));

export async function ensureDefaultEqualizerPresets() {
  // Crée l'index unique sur slug avant les upserts (protection contre les doublons).
  await EqualizerPreset.init();

  let created = 0;
  for (const preset of DEFAULT_EQUALIZER_PRESETS) {
    // Les dates sont posées uniquement à l'insertion (sinon updatedAt changerait à chaque démarrage).
    const now = new Date();
    const result = await EqualizerPreset.updateOne(
      { slug: preset.slug },
      { $setOnInsert: { ...preset, isActive: true, createdAt: now, updatedAt: now } },
      { upsert: true, timestamps: false },
    );
    created += result.upsertedCount;
  }
  console.log(`[startup] Ambiances d'égaliseur prêtes (${created} créée(s))`);
}
