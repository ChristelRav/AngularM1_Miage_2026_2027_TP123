import { Category } from './category.model';

/** Public user data returned by the API. */
export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

/** User found by `GET /api/users/search` (never the signed-in user). */
export interface UserSearchResult {
  id: string;
  name: string;
  email: string;
  /** True when the two users are friends (accepted friendship). */
  isFriend: boolean;
}

/**
 * Track of another user visible to the signed-in user: `public`, plus `friendly` for a friend.
 * The server decides what is visible; the client only shows what it receives.
 */
export interface SharedTrack {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  accesName: 'public' | 'friendly';
  categories: Category[];
  /** URLs of the owner (`/api/users/:userId/tracks/:trackId/...`), protected by the JWT. */
  coverUrl: string | null;
  audioUrl: string;
}

/** Page of another user's visible tracks, from `GET /api/users/:userId/tracks`. */
export interface UserTracksPage {
  user: { id: string; name: string; isFriend: boolean };
  items: SharedTrack[];
  page: number;
  limit: number;
  total: number;
  pages: number;
}

/** Tabs of the Discover page: public tracks of everyone, or tracks of the user's friends. */
export type DiscoverSource = 'public' | 'friends';

/** Track of the Discover page: a visible track plus its author (name only). */
export interface DiscoverTrack extends SharedTrack {
  owner: { id: string; name: string };
}

/** Page of `GET /api/discover/tracks`, newest tracks first. */
export interface DiscoverPage {
  source: DiscoverSource;
  items: DiscoverTrack[];
  page: number;
  limit: number;
  total: number;
  pages: number;
}
