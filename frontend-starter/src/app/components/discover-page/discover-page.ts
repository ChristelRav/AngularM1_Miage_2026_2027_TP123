import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { IconComponent, IconName } from '../../shared/components/icon/icon';
import { PlaylistCoverComponent } from '../../shared/components/playlist-cover/playlist-cover';
import {
  SaveToPlaylistDialogComponent,
  SaveToPlaylistDialogData,
} from '../../shared/components/save-to-playlist-dialog/save-to-playlist-dialog';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { DiscoverSource, DiscoverTrack } from '../../shared/models/user.model';
import { AudioFormatPipe, FileSizePipe, ShortDatePipe } from '../../shared/pipes/track-format.pipes';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { UserService } from '../../shared/services/user.service';

interface DiscoverTab {
  source: DiscoverSource;
  label: string;
  icon: IconName;
  description: string;
  empty: string;
}

/**
 * Discover page, two tabs, newest tracks first with server pagination:
 * - "Musiques publiques": every `public` track of the other users;
 * - "Musiques de mes amis": the `public` and `friendly` tracks of the user's friends.
 * Each track shows its author (link to their page), plays in the existing track player (waveform +
 * spectrum, which also feeds the MilkDrop background) and can be saved into one of the user's playlists.
 */
@Component({
  imports: [
    RouterLink,
    MatPaginatorModule,
    IconComponent,
    PlaylistCoverComponent,
    TrackPlayerComponent,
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
  templateUrl: './discover-page.html',
  styleUrl: './discover-page.css',
})
export class DiscoverPageComponent {
  private readonly users = inject(UserService);
  private readonly audioContext = inject(AudioContextService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);

  readonly tabs: readonly DiscoverTab[] = [
    {
      source: 'public',
      label: 'Musiques publiques',
      icon: 'globe',
      description: 'Les backing tracks que les autres utilisateurs ont rendues publiques, les plus récentes d’abord.',
      empty: 'Aucune musique publique pour le moment.',
    },
    {
      source: 'friends',
      label: 'Musiques de mes amis',
      icon: 'users',
      description: 'Les musiques publiques de vos amis et celles qu’ils partagent avec leurs amis, les plus récentes d’abord.',
      empty: 'Vos amis ne partagent aucune musique pour le moment. Ajoutez des amis depuis votre profil.',
    },
  ];
  readonly pageSizeOptions = [10, 20];

  readonly source = signal<DiscoverSource>('public');
  readonly activeTab = computed(() => this.tabs.find((tab) => tab.source === this.source()) ?? this.tabs[0]);

  // Server pagination state
  readonly tracks = signal<DiscoverTrack[]>([]);
  readonly page = signal(1);
  readonly limit = signal(10);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** Ignores a page that arrives after the user switched tab or page again. */
  private loadVersion = 0;

  // Playback: the current track is kept by value, so changing tab or page does not stop the music.
  readonly current = signal<DiscoverTrack | null>(null);
  readonly audioUrl = signal('');
  readonly loadingTrackId = signal<string | null>(null);
  private playVersion = 0;

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  selectTab(source: DiscoverSource): void {
    if (source === this.source()) return;
    this.source.set(source);
    this.go(1);
  }

  load(): void {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.error.set(null);
    this.users.discover(this.source(), this.page(), this.limit()).subscribe({
      next: (response) => {
        if (version !== this.loadVersion) return;
        this.tracks.set(response.items);
        this.page.set(response.page);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error: Error) => {
        if (version !== this.loadVersion) return;
        console.error('[DiscoverPage] Chargement impossible', error);
        this.error.set(error.message);
        this.loading.set(false);
      },
    });
  }

  go(page: number, limit = this.limit()): void {
    this.page.set(page);
    this.limit.set(limit);
    this.load();
  }

  pageChanged(event: PageEvent): void {
    this.go(event.pageIndex + 1, event.pageSize);
  }

  play(track: DiscoverTrack): void {
    if (this.current()?.id === track.id && this.audioUrl()) return;
    // Unlocked during the click: after the download, the browser would keep the audio graph silent.
    this.audioContext.unlock();
    const version = ++this.playVersion;
    this.loadingTrackId.set(track.id);

    this.users.trackAudio(track.audioUrl).subscribe({
      next: (blob) => {
        if (version !== this.playVersion) return;
        const previous = this.audioUrl();
        this.audioUrl.set(URL.createObjectURL(blob));
        if (previous) URL.revokeObjectURL(previous);
        this.current.set(track);
        this.loadingTrackId.set(null);
      },
      error: (error: Error) => {
        if (version !== this.playVersion) return;
        console.error('[DiscoverPage] Lecture impossible', error);
        this.loadingTrackId.set(null);
        this.snackBar.open(`Lecture impossible : ${error.message}`, 'OK', { duration: 8000, panelClass: 'snack-error' });
        // The track may have been made private, or the friendship ended: refresh the list.
        this.load();
      },
    });
  }

  /** When a track ends, plays the next one of the displayed page (the last one simply stops). */
  playNext(): void {
    const tracks = this.tracks();
    const index = tracks.findIndex((track) => track.id === this.current()?.id);
    if (index >= 0 && index < tracks.length - 1) this.play(tracks[index + 1]);
  }

  saveToPlaylist(track: DiscoverTrack): void {
    this.dialog.open<SaveToPlaylistDialogComponent, SaveToPlaylistDialogData>(SaveToPlaylistDialogComponent, {
      data: { track: { id: track.id, title: track.title } },
      width: '420px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    });
  }

  /** Removing the player (via @if) stops the sound; revoking the ObjectURL frees the Blob. */
  stop(): void {
    this.playVersion++;
    if (this.audioUrl()) URL.revokeObjectURL(this.audioUrl());
    this.audioUrl.set('');
    this.current.set(null);
    this.loadingTrackId.set(null);
  }
}
