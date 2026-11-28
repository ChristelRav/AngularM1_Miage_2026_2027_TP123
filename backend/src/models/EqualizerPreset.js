import mongoose from "mongoose";
import { EQUALIZER_BANDS, EQUALIZER_GAIN_MAX, EQUALIZER_GAIN_MIN, PRESET_SLUG_PATTERN } from "./AudioSettings.js";

/*
 * Ambiances d'égaliseur communes à tous les utilisateurs (Rock, Lo-fi…). Elles
 * sont stockées ici plutôt que dans le code : ajouter ou retoucher une ambiance
 * se fait dans MongoDB, sans redéployer le frontend ni le backend. Le slug est la
 * clé unique, enregistrée dans users.audioSettings.preset.
 */
const schema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, trim: true, match: PRESET_SLUG_PATTERN },
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
    bands: {
      type: [{ type: Number, min: EQUALIZER_GAIN_MIN, max: EQUALIZER_GAIN_MAX }],
      required: true,
      validate: {
        validator: (bands) => bands.length === EQUALIZER_BANDS,
        message: `Une ambiance doit avoir exactement ${EQUALIZER_BANDS} bandes`,
      },
    },
    // Position dans la liste affichée (croissant).
    order: { type: Number, default: 0 },
    // false : l'ambiance n'est plus proposée, sans être supprimée.
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "equalizerpresets" },
);

schema.index({ isActive: 1, order: 1 });

schema.methods.toPublic = function () {
  return { slug: this.slug, label: this.label, bands: [...this.bands] };
};

export const EqualizerPreset = mongoose.model("EqualizerPreset", schema);
