import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { CategoryFilterComponent } from '../../shared/components/category-filter/category-filter';
import { IconComponent, IconName } from '../../shared/components/icon/icon';
import { Category } from '../../shared/models/category.model';
import { Track } from '../../shared/models/track.model';
import { TrackStats } from '../../shared/models/track-stats.model';
import { AudioFormatPipe, ShortDatePipe } from '../../shared/pipes/track-format.pipes';
import { CategoryService } from '../../shared/services/category.service';
import { TrackService } from '../../shared/services/track.service';
import { httpErrorMessage } from '../../shared/utils/http-error';

/** Number of recent tracks shown on the dashboard. */
const RECENT_COUNT = 4;
/** Bars shown in the global category breakdown; the rest is summed up as "N autres". */
const BREAKDOWN_TOP = 6;
/** Query parameter holding the filter, so it survives a refresh and can be shared. */
const FILTER_PARAM = 'categories';
const OBJECT_ID = /^[0-9a-f]{24}$/i;

interface Stat {
  icon: IconName;
  label: string;
  /** null until loaded (or if it could not be loaded). */
  value: number | null;
  /** Same number without the category filter, shown for context while filtering. */
  globalValue: number | null;
  link: string;
  /** Query parameters of the link (e.g. the CREATED filter of the tracks page). */
  query?: Record<string, string>;
}

interface BreakdownRow {
  categoryId: string;
  name: string;
  count: number;
  /** Bar length, relative to the largest category. */
  percent: number;
}

/**
 * Personal dashboard, optionally filtered by categories. Every number comes from the API:
 * `GET /api/tracks/stats` (counts computed by MongoDB, each track counted once even with several
 * selected categories) and `GET /api/tracks` (latest tracks, with the same filter).
 * Changing the filter only reloads these data: no page reload.
 */
@Component({
  imports: [RouterLink, IconComponent, AudioFormatPipe, ShortDatePipe, CategoryFilterComponent],
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.css',
})
export class DashboardPageComponent {
  private readonly service = inject(TrackService);
  private readonly categoryService = inject(CategoryService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Selected category ids; empty = "Toutes les catégories". */
  readonly selectedIds = signal<string[]>(parseFilter(this.route.snapshot.queryParamMap.get(FILTER_PARAM)));
  readonly categories = signal<Category[]>([]);

  readonly error = signal<string | null>(null);
  /** Statistics of the current view (filtered or not); null until first loaded. */
  readonly stats = signal<TrackStats | null>(null);
  readonly statsLoading = signal(true);
  /** Statistics without filter: per-category counts of the dropdown and "sur N" context. */
  readonly globalStats = signal<TrackStats | null>(null);

  readonly loading = signal(true);
  readonly recentTracks = signal<Track[]>([]);
  readonly coverUrls = signal<Readonly<Record<string, string>>>({});

  /** Requests in flight, cancelled when the filter changes again (only the last answer counts). */
  private statsRequest?: Subscription;
  private recentRequest?: Subscription;

  readonly filtered = computed(() => this.selectedIds().length > 0);
  /** True while new numbers are loading over the previous ones (no blinking "…"). */
  readonly refreshing = computed(() => (this.statsLoading() && !!this.stats()) || (this.loading() && this.recentTracks().length > 0));

  readonly selectedCategories = computed(() => {
    const ids = new Set(this.selectedIds());
    return this.categories().filter((category) => ids.has(category._id));
  });

  readonly catalogCounts = computed<Record<string, number>>(() =>
    Object.fromEntries((this.globalStats()?.byCategory ?? []).map((row) => [row.categoryId, row.count])),
  );

  readonly cards = computed<Stat[]>(() => {
    const stats = this.stats();
    const global = this.filtered() ? this.globalStats() : null;
    return [
      {
        icon: 'music',
        label: 'Musiques importées',
        value: stats?.imported ?? null,
        globalValue: global?.imported ?? null,
        link: '/tracks',
        query: { source: 'IMPORTED' },
      },
      {
        icon: 'list-music',
        label: 'Playlists',
        value: stats?.playlists ?? null,
        globalValue: global?.playlists ?? null,
        link: '/playlists',
      },
      {
        icon: 'audio-waveform',
        label: 'Musiques enregistrées',
        value: stats?.created ?? null,
        globalValue: global?.created ?? null,
        link: '/tracks',
        query: { source: 'CREATED' },
      },
    ];
  });

  /** Category breakdown: the selected categories, or the most used ones in the global view. */
  readonly breakdown = computed(() => {
    const rows = this.stats()?.byCategory ?? [];
    const shown = this.filtered() ? rows : rows.slice(0, BREAKDOWN_TOP);
    const max = Math.max(1, ...shown.map((row) => row.count));
    return {
      rows: shown.map<BreakdownRow>((row) => ({ ...row, percent: Math.round((row.count / max) * 100) })),
      others: rows.length - shown.length,
    };
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.statsRequest?.unsubscribe();
      this.recentRequest?.unsubscribe();
      for (const url of Object.values(this.coverUrls())) URL.revokeObjectURL(url);
    });
    this.loadCategories();
    // The dropdown counts always describe the whole library: load them apart when opening a filtered view.
    if (this.filtered()) this.loadGlobalStats();
    this.load();
  }

  /** Called by the filter component: new filter, new URL, new data. */
  setFilter(ids: string[]): void {
    console.debug('[Dashboard] Filtre de catégories', ids);
    this.selectedIds.set(ids);
    this.router
      .navigate([], {
        relativeTo: this.route,
        queryParams: { [FILTER_PARAM]: ids.length ? ids.join(',') : null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .catch((error: unknown) => console.warn('[Dashboard] URL du filtre non mise à jour', error));
    this.load();
  }

  clearFilter(): void {
    this.setFilter([]);
  }

  /** Global view only: a click on a category bar filters the dashboard on it. */
  filterOn(categoryId: string): void {
    this.setFilter([categoryId]);
  }

  load(): void {
    this.error.set(null);
    this.loadStats();
    this.loadRecent();
  }

  private loadStats(): void {
    const ids = this.selectedIds();
    this.statsLoading.set(true);
    this.statsRequest?.unsubscribe();
    this.statsRequest = this.service.stats(ids).subscribe({
      next: (stats) => {
        console.debug('[Dashboard] Statistiques', stats);
        this.stats.set(stats);
        if (!ids.length) this.globalStats.set(stats);
        this.statsLoading.set(false);
      },
      error: (error: unknown) => {
        console.error('[Dashboard] Statistiques indisponibles', error);
        this.error.set(httpErrorMessage(error));
        this.statsLoading.set(false);
      },
    });
  }

  private loadRecent(): void {
    this.loading.set(true);
    this.recentRequest?.unsubscribe();
    this.recentRequest = this.service.list(1, RECENT_COUNT, undefined, this.selectedIds()).subscribe({
      next: (response) => {
        console.debug('[Dashboard] Pistes récentes chargées', response.items.length, '/', response.total);
        this.recentTracks.set(response.items);
        this.loading.set(false);
        this.loadCovers(response.items);
      },
      error: (error: unknown) => {
        console.error('[Dashboard] Chargement impossible', error);
        this.error.set(httpErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  private loadGlobalStats(): void {
    this.service.stats().subscribe({
      next: (stats) => this.globalStats.set(stats),
      // Only the counts of the dropdown are missing: the filtered view stays usable.
      error: (error: unknown) => console.warn('[Dashboard] Statistiques globales indisponibles', error),
    });
  }

  private loadCategories(): void {
    this.categoryService.list().subscribe({
      next: (categories) => {
        this.categories.set(categories);
        // A filter from the URL may name a category that no longer exists (or is inactive): drop it.
        const known = new Set(categories.map((category) => category._id));
        const kept = this.selectedIds().filter((id) => known.has(id));
        if (kept.length !== this.selectedIds().length) this.setFilter(kept);
      },
      error: (error: unknown) => {
        // Without categories the filter cannot be used, but the dashboard still shows the global view.
        console.error('[Dashboard] Catégories indisponibles', error);
      },
    });
  }

  /** Covers are protected by the JWT, so they are downloaded as blobs (same as the tracks page). */
  private loadCovers(tracks: Track[]): void {
    for (const track of tracks) {
      if (!track.coverUrl || this.coverUrls()[track.id]) continue;
      this.service.cover(track.id).subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          this.coverUrls.update((urls) => ({ ...urls, [track.id]: url }));
        },
        // A missing cover keeps the placeholder: nothing to show to the user.
        error: (error: unknown) => console.warn('[Dashboard] Couverture indisponible', track.id, error),
      });
    }
  }
}

/** `?categories=a,b` → ['a', 'b'], ignoring anything that is not an ObjectId and duplicates. */
function parseFilter(raw: string | null): string[] {
  return [...new Set((raw ?? '').split(',').map((id) => id.trim().toLowerCase()).filter((id) => OBJECT_ID.test(id)))];
}
