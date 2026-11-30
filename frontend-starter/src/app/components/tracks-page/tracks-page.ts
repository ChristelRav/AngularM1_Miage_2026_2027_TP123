import { HttpEventType } from '@angular/common/http';
import { Component, computed, DestroyRef, ElementRef, inject, OnDestroy, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IconComponent } from '../../shared/components/icon/icon';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  ConfirmDialogComponent,
  ConfirmDialogData,
} from '../../shared/components/confirm-dialog/confirm-dialog';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { BatchImportComponent } from '../../shared/components/batch-import/batch-import';
import { CategoryPickerComponent } from '../../shared/components/category-picker/category-picker';
import {
  TrackCategoriesDialogComponent,
  TrackCategoriesDialogData,
} from '../../shared/components/track-categories-dialog/track-categories-dialog';
import { Category } from '../../shared/models/category.model';
import { Acces, Track, TrackSource } from '../../shared/models/track.model';
import { CategoryService } from '../../shared/services/category.service';
import { AudioFormatPipe, FileSizePipe, ShortDatePipe } from '../../shared/pipes/track-format.pipes';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { TrackRemovalError, TrackService } from '../../shared/services/track.service';
import { httpErrorMessage } from '../../shared/utils/http-error';

/**
 * Upload lifecycle. While uploading, `progress` is a percentage, or null when the
 * browser cannot tell the total size; at 100 % the server is still processing the file.
 */
export type UploadState =
  | { status: 'idle' }
  | { status: 'uploading'; progress: number | null }
  | { status: 'success'; message: string }
  | { status: 'error'; message: string };

@Component({
  imports: [
    ReactiveFormsModule,
    IconComponent,
    TrackPlayerComponent,
    CategoryPickerComponent,
    BatchImportComponent,
    MatPaginatorModule,
    AudioFormatPipe,
    FileSizePipe,
    ShortDatePipe,
  ],
  providers: [
    {
      provide: MatPaginatorIntl,
      useFactory: () => {
        const intl = new MatPaginatorIntl();
        intl.previousPageLabel = 'Précédent';
        intl.nextPageLabel = 'Suivant';
        intl.firstPageLabel = 'Première page';
        intl.lastPageLabel = 'Dernière page';
        intl.itemsPerPageLabel = 'Éléments par page :';
        return intl;
      },
    },
  ],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent implements OnDestroy {
  private readonly service = inject(TrackService);
  private readonly dialog = inject(MatDialog);
  private readonly audioContext = inject(AudioContextService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly categoryService = inject(CategoryService);

  /** All active categories, loaded once from the API. */
  readonly categories = signal<Category[]>([]);
  readonly categoriesError = signal<string | null>(null);
  /** Categories chosen in the upload form (optional). */
  readonly selectedCategoryIds = signal<string[]>([]);

  readonly limit = signal(5);
  readonly pageSizeOptions = [5, 10, 25, 50];
  readonly tracks = signal<Track[]>([]);
  readonly accesses = signal<Acces[]>([]);
  readonly accessMenuTrackId = signal<string | null>(null);
  readonly loadingAccessesForTrackId = signal<string | null>(null);
  readonly updatingAccessTrackId = signal<string | null>(null);
  readonly coverUrls = signal<Readonly<Record<string, string>>>({});
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly audioUrl = signal('');
  /**
   * Track loaded in the player. Kept by value and shown in a "now playing" card outside the list,
   * so that reloading the list or changing page never destroys the player (nor the visualizer source).
   */
  readonly playingTrack = signal<Track | null>(null);
  readonly playingTrackId = computed(() => this.playingTrack()?.id ?? null);
  readonly title = new FormControl('', { nonNullable: true });
  readonly file = signal<File | null>(null);
  readonly cover = signal<File | null>(null);
  readonly uploadState = signal<UploadState>({ status: 'idle' });
  readonly uploading = computed(() => this.uploadState().status === 'uploading');
  private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('fileInput');
  private readonly coverInput = viewChild.required<ElementRef<HTMLInputElement>>('coverInput');
  /** Ids of the tracks whose DELETE request is in flight. */
  readonly deletingIds = signal<ReadonlySet<string>>(new Set());
  private coverLoadVersion = 0;

  /** Origin filter of "Mes pistes" (null: every track), kept in the URL: `/tracks?source=CREATED`. */
  readonly source = signal<TrackSource | null>(null);
  readonly sourceOptions: readonly { value: TrackSource | null; label: string }[] = [
    { value: null, label: 'Toutes' },
    { value: 'IMPORTED', label: 'Importées' },
    { value: 'CREATED', label: 'Enregistrées' },
  ];
  private filterReady = false;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  constructor() {
    // The query parameter gives the first filter (link of the dashboard), then follows the URL.
    const subscription = this.route.queryParamMap.subscribe((params) => {
      const raw = params.get('source')?.toUpperCase();
      const source: TrackSource | null = raw === 'CREATED' || raw === 'IMPORTED' ? raw : null;
      // Already shown (e.g. the URL was just updated by setSource): nothing to reload.
      if (this.filterReady && source === this.source()) return;
      this.filterReady = true;
      this.source.set(source);
      this.page.set(1);
      this.load();
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    this.loadCategories();
  }

  /** Changes the origin filter and keeps it in the URL (so that it can be bookmarked or linked). */
  setSource(source: TrackSource | null): void {
    if (source === this.source()) return;
    this.source.set(source);
    this.go(1);
    this.router
      .navigate([], { relativeTo: this.route, queryParams: { source }, queryParamsHandling: 'merge', replaceUrl: true })
      .catch((error: unknown) => console.error('[TracksPage] URL du filtre non mise à jour', error));
  }

  loadCategories(): void {
    this.categoriesError.set(null);
    this.categoryService.list().subscribe({
      next: (categories) => {
        console.debug('[TracksPage] Catégories chargées', categories.length);
        this.categories.set(categories);
      },
      error: (error) => {
        console.error('[TracksPage] Catégories impossibles à charger', error);
        this.categoriesError.set(httpErrorMessage(error));
      },
    });
  }

  editCategories(track: Track): void {
    this.dialog
      .open<TrackCategoriesDialogComponent, TrackCategoriesDialogData, Category[]>(
        TrackCategoriesDialogComponent,
        { data: { track, categories: this.categories() }, width: '640px', maxWidth: '95vw' },
      )
      .afterClosed()
      .subscribe((categories) => {
        if (!categories) return;
        this.tracks.update((tracks) =>
          tracks.map((current) =>
            current.id === track.id
              ? { ...current, categories, categoryIds: categories.map((category) => category._id) }
              : current,
          ),
        );
        this.notify(`Catégories de « ${track.title} » mises à jour.`);
      });
  }

  choose(event: Event): void {
    this.file.set((event.target as HTMLInputElement).files?.[0] ?? null);
    this.uploadState.set({ status: 'idle' });
    console.debug('[TracksPage] Fichier sélectionné', this.file()?.name);
  }

  chooseCover(event: Event): void {
    this.cover.set((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  load(): void {
    const coverLoadVersion = ++this.coverLoadVersion;
    this.clearCoverUrls();
    this.loading.set(true);
    this.error.set(null);
    this.service.list(this.page(), this.limit(), this.source() ?? undefined).subscribe({
      next: (response) => {
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.loadCovers(response.items, coverLoadVersion);
        this.page.set(response.page);
        this.pages.set(response.pages);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error) => {
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(httpErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  ngOnDestroy(): void {
    this.coverLoadVersion++;
    this.clearCoverUrls();
    if (this.audioUrl()) URL.revokeObjectURL(this.audioUrl());
  }

  go(page: number, limit = this.limit()): void {
    this.page.set(page);
    this.limit.set(limit);
    this.load();
  }

  pageChanged(event: PageEvent): void {
    this.go(event.pageIndex + 1, event.pageSize);
  }

  toggleAccessMenu(track: Track): void {
    if (this.accessMenuTrackId() === track.id) {
      this.accessMenuTrackId.set(null);
      return;
    }

    this.accessMenuTrackId.set(track.id);
    this.loadingAccessesForTrackId.set(track.id);
    this.service.accesses().subscribe({
      next: (accesses) => {
        if (this.accessMenuTrackId() === track.id) this.accesses.set(accesses);
        if (this.loadingAccessesForTrackId() === track.id) {
          this.loadingAccessesForTrackId.set(null);
        }
      },
      error: (error) => {
        if (this.accessMenuTrackId() === track.id) this.accessMenuTrackId.set(null);
        if (this.loadingAccessesForTrackId() === track.id) {
          this.loadingAccessesForTrackId.set(null);
        }
        this.notify(httpErrorMessage(error), true);
      },
    });
  }

  closeAccessMenu(): void {
    this.accessMenuTrackId.set(null);
  }

  selectAccess(track: Track, acces: Acces): void {
    if (track.accesId?._id === acces._id) {
      this.closeAccessMenu();
      return;
    }
    if (this.updatingAccessTrackId()) return;

    this.closeAccessMenu();
    this.updatingAccessTrackId.set(track.id);
    this.service.updateAccess(track.id, acces._id).subscribe({
      next: (updatedTrack) => {
        this.tracks.update((tracks) =>
          // The PATCH response has categoryIds but not the category details: keep the ones shown.
          tracks.map((current) =>
            current.id === track.id ? { ...updatedTrack, categories: current.categories } : current,
          ),
        );
        this.updatingAccessTrackId.set(null);
        this.notify(`Accès du morceau défini sur « ${acces.accesName} ».`);
      },
      error: (error) => {
        this.updatingAccessTrackId.set(null);
        this.notify(httpErrorMessage(error), true);
      },
    });
  }

  upload(): void {
    const file = this.file();
    // Guard against double submissions while a request is in flight.
    if (!file || this.uploading()) return;

    this.uploadState.set({ status: 'uploading', progress: 0 });

    this.service
      .upload(file, this.title.value.trim() || file.name, this.cover(), this.selectedCategoryIds())
      .subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          const progress = event.total ? Math.round((100 * event.loaded) / event.total) : null;
          this.uploadState.set({ status: 'uploading', progress });
        } else if (event.type === HttpEventType.Response && event.body) {
          const track = event.body;
          console.debug('[TracksPage] Piste envoyée', track.id);
          this.uploadState.set({
            status: 'success',
            message: `« ${track.title} » a bien été ajouté à votre bibliothèque.`,
          });
          this.resetUploadForm();
          this.go(1);
        }
      },
      error: (error: Error) => {
        this.uploadState.set({ status: 'error', message: error.message });
      },
    });
  }

  /** After a batch import: back to the first page, where the new tracks are (newest first). */
  batchImported(count: number): void {
    this.notify(`${count} morceau${count > 1 ? 'x' : ''} importé${count > 1 ? 's' : ''} depuis la liste.`);
    this.go(1);
  }

  private resetUploadForm(): void {
    this.title.setValue('');
    this.file.set(null);
    this.cover.set(null);
    this.selectedCategoryIds.set([]);
    // A file input can only be cleared through its DOM value.
    this.fileInput().nativeElement.value = '';
    this.coverInput().nativeElement.value = '';
  }

  private loadCovers(tracks: Track[], version: number): void {
    for (const track of tracks) {
      if (!track.coverUrl) continue;
      this.service.cover(track.id).subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          if (version !== this.coverLoadVersion) {
            URL.revokeObjectURL(url);
            return;
          }
          this.coverUrls.update((urls) => ({ ...urls, [track.id]: url }));
        },
        error: (error) => console.error(`[TracksPage] Couverture impossible à charger (${track.id})`, error),
      });
    }
  }

  private clearCoverUrls(): void {
    for (const url of Object.values(this.coverUrls())) URL.revokeObjectURL(url);
    this.coverUrls.set({});
  }

  play(track: Track): void {
    // Already loaded: play / pause is handled by the player itself.
    if (this.playingTrackId() === track.id) return;
    // Unlocked now, during the click: after the download, the browser would keep the audio graph silent.
    this.audioContext.unlock();
    this.service.audio(track.id).subscribe({
      next: (blob) => {
        console.debug('[TracksPage] Audio chargé', track.id);
        const previousUrl = this.audioUrl();
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        this.audioUrl.set(URL.createObjectURL(blob));
        this.playingTrack.set(track);
      },
      error: (error) => console.error('[TracksPage] Lecture impossible', error),
    });
  }

  remove(track: Track): void {
    // Ignore clicks while this track is already being deleted.
    if (this.deletingIds().has(track.id)) return;

    this.dialog
      .open<ConfirmDialogComponent, ConfirmDialogData, boolean>(ConfirmDialogComponent, {
        data: {
          title: 'Supprimer ce morceau ?',
          message: `« ${track.title} » sera définitivement supprimé de votre bibliothèque. Cette action est irréversible.`,
          confirmLabel: 'Supprimer',
        },
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed) this.deleteTrack(track);
      });
  }

  private deleteTrack(track: Track): void {
    this.setDeleting(track.id, true);

    this.service.remove(track.id).subscribe({
      next: () => {
        this.setDeleting(track.id, false);
        this.stopPlaybackOf(track.id);
        this.notify(`« ${track.title} » a été supprimé.`);
        this.refreshAfterRemoval();
      },
      error: (error: TrackRemovalError) => {
        this.setDeleting(track.id, false);
        this.notify(error.message, true);
        // Already deleted elsewhere (other tab) or not ours: the card must disappear.
        if (error.trackGone) {
          this.stopPlaybackOf(track.id);
          this.refreshAfterRemoval();
        }
      },
    });
  }

  /**
   * The player reads a Blob already downloaded in memory, so deleting the file on the
   * server does not stop it. Removing the player from its card (via @if) pauses playback,
   * and revoking the ObjectURL frees the Blob.
   */
  private stopPlaybackOf(trackId: string): void {
    if (this.playingTrackId() !== trackId) return;
    URL.revokeObjectURL(this.audioUrl());
    this.audioUrl.set('');
    this.playingTrack.set(null);
  }

  /** "Stop" button of the now playing card. */
  stopPlayback(): void {
    const id = this.playingTrackId();
    if (id) this.stopPlaybackOf(id);
  }

  /** Reloads the current page, or the previous one if its last card was just removed. */
  private refreshAfterRemoval(): void {
    if (this.tracks().length === 1 && this.page() > 1) {
      this.go(this.page() - 1);
    } else {
      this.load();
    }
  }

  private setDeleting(id: string, deleting: boolean): void {
    this.deletingIds.update((ids) => {
      const next = new Set(ids);
      if (deleting) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  private notify(message: string, isError = false): void {
    this.snackBar.open(message, 'OK', {
      duration: isError ? 8000 : 4000,
      panelClass: isError ? 'snack-error' : 'snack-success',
    });
  }
}
