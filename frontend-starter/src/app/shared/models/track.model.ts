import { Category } from './category.model';

/** Audio track metadata returned by the API. */
export interface Acces {
  _id: string;
  accesName: string;
}

/**
 * Origin of a track, independent from its access (privé / public / friendly):
 * IMPORTED from an audio file, or CREATED by the user in Guitar Cloud.
 */
export type TrackSource = 'CREATED' | 'IMPORTED';

export interface Track {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  coverUrl?: string | null;
  accesId?: Acces | null;
  /** Sent by the API for the user's own tracks; old tracks are IMPORTED. */
  sourceType?: TrackSource;
  /** Ids stored in the track document (`tracks.categoryIds`); empty for tracks without categories. */
  categoryIds?: string[];
  /** The same categories with their details (name, type, image), sent by the API for display. */
  categories?: Category[];
}
