import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { UserSearchResult, UserTracksPage } from '../models/user.model';
import { httpErrorMessage } from '../utils/http-error';

/**
 * Other users: search by name, then their visible tracks. Which tracks are visible (`public`, plus
 * `friendly` for a friend) is decided by the server on every request. Errors are emitted as `Error`
 * objects whose message can be shown as is.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly http = inject(HttpClient);

  search(query: string) {
    return this.http
      .get<UserSearchResult[]>('/api/users/search', { params: { q: query.trim() } })
      .pipe(readable());
  }

  tracks(userId: string, page = 1, limit = 5) {
    return this.http
      .get<UserTracksPage>(`/api/users/${userId}/tracks`, { params: { page, limit } })
      .pipe(readable({ 404: 'Cet utilisateur n’existe pas ou plus.' }));
  }

  /** Audio of a visible track, as a Blob (the URL needs the JWT, added by the interceptor). */
  trackAudio(audioUrl: string) {
    return this.http
      .get(audioUrl, { responseType: 'blob' })
      .pipe(readable({ 404: 'Cette musique n’est plus partagée avec vous.' }));
  }
}

function readable<T>(messages: Partial<Record<number, string>> = {}) {
  return (source: Observable<T>) =>
    source.pipe(catchError((error: unknown) => throwError(() => new Error(httpErrorMessage(error, messages)))));
}
