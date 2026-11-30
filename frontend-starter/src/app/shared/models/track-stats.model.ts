import { CategoryType } from './category.model';

/** Number of the user's tracks in one (active) category. */
export interface CategoryCount {
  categoryId: string;
  name: string;
  type: CategoryType;
  count: number;
}

/**
 * Dashboard statistics returned by `GET /api/tracks/stats`, for all the user's tracks or only
 * those in at least one of `categoryIds` (each track counted once).
 */
export interface TrackStats {
  /** The filter that was applied; empty for the global view. */
  categoryIds: string[];
  total: number;
  imported: number;
  created: number;
  /** All the user's playlists, or (filtered) those containing at least one matching track. */
  playlists: number;
  /** Tracks per category, most used first; a track with several categories counts in each. */
  byCategory: CategoryCount[];
}
