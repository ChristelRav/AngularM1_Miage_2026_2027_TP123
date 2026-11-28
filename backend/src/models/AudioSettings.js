import mongoose from "mongoose";

/*
 * Réglage de l'égaliseur d'un utilisateur, enregistré dans son document User.
 * On stocke des valeurs (préréglage + gain de chaque bande), jamais des objets
 * audio : le lecteur Angular recrée ses filtres Web Audio à partir de ces valeurs.
 */

/** 10 bandes aux fréquences fixes 31 Hz, 62 Hz, 125 Hz … 16 kHz (définies côté client). */
export const EQUALIZER_BANDS = 10;
/** Gain de chaque bande, en décibels. */
export const EQUALIZER_GAIN_MIN = -12;
export const EQUALIZER_GAIN_MAX = 12;
/** Tonalité (pitch), en demi-tons : ±12 = une octave plus aiguë ou plus grave, sans changer la vitesse. */
export const PITCH_MIN = -12;
export const PITCH_MAX = 12;
/**
 * Préréglage = slug d'une ambiance de la collection equalizerpresets (voir EqualizerPreset.js).
 * Deux valeurs sont toujours acceptées, même si la base est vide :
 * « flat » (réglage par défaut, défini aussi dans le code) et « custom » (curseurs déplacés à la main).
 */
export const DEFAULT_PRESET = "flat";
export const CUSTOM_PRESET = "custom";
export const PRESET_SLUG_PATTERN = /^[a-z0-9-]{1,40}$/;

/** Réglage par défaut (« Normal ») : toutes les bandes à 0 dB et tonalité d'origine, le son n'est pas modifié. */
export function defaultAudioSettings() {
  return { preset: DEFAULT_PRESET, bands: Array(EQUALIZER_BANDS).fill(0), pitch: 0 };
}

export const audioSettingsSchema = new mongoose.Schema(
  {
    preset: { type: String, match: PRESET_SLUG_PATTERN, default: DEFAULT_PRESET, required: true },
    bands: {
      type: [{ type: Number, min: EQUALIZER_GAIN_MIN, max: EQUALIZER_GAIN_MAX }],
      default: () => Array(EQUALIZER_BANDS).fill(0),
      validate: {
        validator: (bands) => bands.length === EQUALIZER_BANDS,
        message: `L'égaliseur doit avoir exactement ${EQUALIZER_BANDS} bandes`,
      },
    },
    pitch: {
      type: Number,
      min: PITCH_MIN,
      max: PITCH_MAX,
      default: 0,
      validate: { validator: Number.isInteger, message: "La tonalité doit être un nombre entier de demi-tons" },
    },
  },
  { _id: false, timestamps: { createdAt: false, updatedAt: true } },
);

/**
 * Vérifie la forme d'un réglage reçu du client avant de l'enregistrer.
 * L'existence de l'ambiance dans la base est vérifiée ensuite par la route.
 * Retourne { settings } ou { error } (message pour une réponse 400).
 */
export function parseAudioSettings(raw) {
  const preset = raw?.preset;
  const bands = raw?.bands;
  // Facultatif pour les clients qui ne gèrent que l'égaliseur : 0 = tonalité d'origine.
  const pitch = raw?.pitch ?? 0;
  if (typeof preset !== "string" || !PRESET_SLUG_PATTERN.test(preset)) {
    return { error: "Préréglage invalide (lettres minuscules, chiffres et tirets)" };
  }
  if (!Array.isArray(bands) || bands.length !== EQUALIZER_BANDS) {
    return { error: `L'égaliseur doit avoir exactement ${EQUALIZER_BANDS} bandes` };
  }
  const valid = bands.every(
    (gain) => typeof gain === "number" && Number.isFinite(gain) && gain >= EQUALIZER_GAIN_MIN && gain <= EQUALIZER_GAIN_MAX,
  );
  if (!valid) {
    return { error: `Chaque bande doit être un nombre entre ${EQUALIZER_GAIN_MIN} et ${EQUALIZER_GAIN_MAX} dB` };
  }
  if (!Number.isInteger(pitch) || pitch < PITCH_MIN || pitch > PITCH_MAX) {
    return { error: `La tonalité doit être un nombre entier de demi-tons entre ${PITCH_MIN} et ${PITCH_MAX}` };
  }
  // Un dixième de dB suffit : évite de stocker des valeurs comme 2.0000000001.
  return { settings: { preset, bands: bands.map((gain) => Math.round(gain * 10) / 10), pitch } };
}

/** Données renvoyées au client ; un compte sans réglage reçoit l'égaliseur par défaut. */
export function audioSettingsToPublic(settings) {
  if (!settings?.bands?.length) return { ...defaultAudioSettings(), updatedAt: null };
  return {
    preset: settings.preset,
    bands: [...settings.bands],
    pitch: settings.pitch ?? 0,
    updatedAt: settings.updatedAt ?? null,
  };
}
