import mongoose from "mongoose";
import { Acces } from "./Acces.js";

/**
 * Origine d'une piste, indépendante de son accès (privé / public / friendly) :
 * - IMPORTED : importée par l'utilisateur depuis un fichier audio ;
 * - CREATED : créée par l'utilisateur dans Guitar Cloud, puis enregistrée.
 */
export const TRACK_SOURCE_TYPES = ["CREATED", "IMPORTED"];

/*
 * Ce schéma conserve les métadonnées d'une piste. Le fichier audio lui-même
 * reste sur le disque ; storedName contient le nom technique utilisé côté
 * serveur et n'est jamais exposé par toPublic().
 */
const schema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    accesId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Acces",
    },
    title: { type: String, required: true, trim: true },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true, select: false },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    coverStoredName: { type: String, select: false },
    coverMimeType: { type: String },
    // Origine de la piste. Les pistes enregistrées avant ce champ sont des imports :
    // la valeur par défaut et la migration `npm run migrate:tracks-source` leur donnent IMPORTED.
    sourceType: {
      type: String,
      enum: TRACK_SOURCE_TYPES,
      default: "IMPORTED",
      required: true,
    },
    // Catégories de la piste (zéro, une ou plusieurs). Les anciennes pistes
    // sans ce champ sont traitées comme ayant un tableau vide.
    categoryIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Category" }],
      default: [],
    },
  },
  { timestamps: true },
);

schema.pre("validate", async function () {
  if (this.isNew && this.accesId == null) {
    const privateAccess = await Acces.findOne({ accesName: "privé" }).select("_id");
    if (!privateAccess) {
      throw new Error("L'accès privé par défaut n'est pas configuré");
    }
    this.accesId = privateAccess._id;
  }
});

// Cet index accélère la liste des pistes d'un utilisateur triées par date.
schema.index({ ownerId: 1, createdAt: -1 });
// Page Découvrir : pistes d'un accès donné (« public »…) triées de la plus récente à la plus ancienne.
schema.index({ accesId: 1, createdAt: -1 });
// Un même fichier peut être partagé par plusieurs pistes (import par liste) :
// cet index rend rapide la vérification « fichier encore utilisé ? » à la suppression.
schema.index({ storedName: 1 });
// Liste des pistes d'un utilisateur filtrée par origine (ex. musiques créées), triées par date.
schema.index({ ownerId: 1, sourceType: 1, createdAt: -1 });

/**
 * Convertit un document Mongoose en objet sûr pour le frontend.
 * L'identifiant MongoDB devient la propriété simple `id` attendue par Angular.
 */
schema.methods.toPublic = function () {
  console.debug(`[track-model] Préparation de la piste publique ${this.id}`);
  const acces = this.populated("accesId") ? this.accesId : null;
  return {
    id: this.id,
    ownerId: String(this.ownerId),
    title: this.title,
    originalName: this.originalName,
    mimeType: this.mimeType,
    size: this.size,
    sourceType: this.sourceType ?? "IMPORTED",
    createdAt: this.createdAt,
    coverUrl: this.coverStoredName ? `/api/tracks/${this.id}/cover` : null,
    categoryIds: (this.categoryIds ?? []).map(String),
    accesId: acces
      ? {
          _id: String(acces._id),
          accesName: acces.accesName,
        }
      : null,
  };
};

export const Track = mongoose.model("Track", schema);
