import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, switchMap, tap } from 'rxjs';
import { IconComponent } from '../../shared/components/icon/icon';
import { initialsOf } from '../../shared/models/friendship.model';
import { UserSearchResult } from '../../shared/models/user.model';
import { UserService } from '../../shared/services/user.service';

/** Same bounds as the backend (`GET /api/users/search`). */
export const SEARCH_MIN_LENGTH = 2;
const SEARCH_MAX_LENGTH = 50;
const SEARCH_DEBOUNCE = 300;

/**
 * Finds users by name (e.g. "Clara" lists every Clara, with their email to tell them apart).
 * Clicking a user opens their visible tracks. The query is kept in the URL (`?q=`), so coming back
 * from a profile shows the same results.
 */
@Component({
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './search-page.html',
  styleUrl: './search-page.css',
})
export class SearchPageComponent {
  private readonly users = inject(UserService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly minLength = SEARCH_MIN_LENGTH;
  readonly maxLength = SEARCH_MAX_LENGTH;
  readonly query = new FormControl(this.route.snapshot.queryParamMap.get('q') ?? '', { nonNullable: true });
  readonly results = signal<UserSearchResult[]>([]);
  readonly searching = signal(false);
  readonly error = signal<string | null>(null);
  /** Query of the displayed results, or null before the first search (or below 2 characters). */
  readonly searched = signal<string | null>(null);
  readonly initialsOf = initialsOf;

  constructor() {
    this.query.valueChanges
      .pipe(
        startWith(this.query.value),
        map((value) => value.trim()),
        debounceTime(SEARCH_DEBOUNCE),
        distinctUntilChanged(),
        tap((query) => this.keepInUrl(query)),
        // switchMap cancels the previous request: only the answer to the latest query is shown.
        switchMap((query) => {
          this.error.set(null);
          if (query.length < SEARCH_MIN_LENGTH) {
            this.searching.set(false);
            return of({ query: null, users: [] as UserSearchResult[] });
          }
          this.searching.set(true);
          return this.users.search(query).pipe(
            map((users) => ({ query, users })),
            catchError((error: Error) => {
              console.error('[SearchPage] Recherche impossible', error);
              this.error.set(error.message);
              return of({ query: null, users: [] as UserSearchResult[] });
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ query, users }) => {
        this.searching.set(false);
        this.searched.set(query);
        this.results.set(users);
      });
  }

  clear(): void {
    this.query.setValue('');
  }

  private keepInUrl(query: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: query || null },
      replaceUrl: true,
    });
  }
}
