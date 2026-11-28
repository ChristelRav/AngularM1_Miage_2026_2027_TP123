import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IconComponent } from '../../shared/components/icon/icon';
import { PlaylistCoverComponent } from '../../shared/components/playlist-cover/playlist-cover';
import {
  SaveToPlaylistDialogComponent,
  SaveToPlaylistDialogData,
} from '../../shared/components/save-to-playlist-dialog/save-to-playlist-dialog';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { initialsOf } from '../../shared/models/friendship.model';
import { SharedTrack } from '../../shared/models/user.model';
import { AudioFormatPipe, FileSizePipe, ShortDatePipe } from '../../shared/pipes/track-format.pipes';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { UserService } from '../../shared/services/user.service';

/**
 * Tracks of another user visible to the signed-in user, paginated by the server: `public` ones, plus
 * `friendly` ones when the two are friends (the server decides). Reached from the search page and from
 * the friends list of the profile. Played with the existing track player (waveform + spectrum), which
 * also feeds the MilkDrop background. Each track can be saved into one of the signed-in user's
 * playlists ("Enregistrer dans…" pop-up). No delete, access or category actions here.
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
  templateUrl: './user-tracks-page.html',
  styleUrl: './user-tracks-page.css',
})
export class UserTracksPageComponent {
  private readonly users = inject(UserService);
  private readonly audioContext = inject(AudioContextService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);

  readonly pageSizeOptions = [5, 10, 20];
  private userId = '';

  // Server pagination state
  readonly userName = signal('');
  readonly isFriend = signal(false);
  readonly tracks = signal<SharedTrack[]>([]);
  readonly page = signal(1);
  readonly limit = signal(5);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly initials = computed(() => initialsOf(this.userName() || '?'));

  // Playback state: the current track is kept by value, so changing page does not stop the music.
  readonly current = signal<SharedTrack | null>(null);
  readonly audioUrl = signal('');
  readonly loadingTrackId = signal<string | null>(null);
  /** Ignores an audio download that finished after another track was chosen. */
  private playVersion = 0;

  constructor() {
    const subscription = this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (!id) return;
      this.userId = id;
      this.stop();
      this.userName.set('');
      this.go(1);
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      this.stop();
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.users.tracks(this.userId, this.page(), this.limit()).subscribe({
      next: (response) => {
        console.debug('[UserTracksPage] Pistes chargées', response.items.length);
        this.userName.set(response.user.name);
        this.isFriend.set(response.user.isFriend);
        this.tracks.set(response.items);
        this.page.set(response.page);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error: Error) => {
        console.error('[UserTracksPage] Chargement impossible', error);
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

  play(track: SharedTrack): void {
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
        console.error('[UserTracksPage] Lecture impossible', error);
        this.loadingTrackId.set(null);
        this.snackBar.open(`Lecture impossible : ${error.message}`, 'OK', {
          duration: 8000,
          panelClass: 'snack-error',
        });
        // The track may have been made private, or the friendship ended: refresh the list.
        this.load();
      },
    });
  }

  /** Opens the "Enregistrer dans…" pop-up: the user's playlists, with a checkbox each. */
  saveToPlaylist(track: SharedTrack): void {
    this.dialog.open<SaveToPlaylistDialogComponent, SaveToPlaylistDialogData>(SaveToPlaylistDialogComponent, {
      data: { track: { id: track.id, title: track.title } },
      width: '420px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    });
  }

  /** When a track ends, plays the next one of the displayed page (the last one simply stops). */
  playNext(): void {
    const tracks = this.tracks();
    const index = tracks.findIndex((track) => track.id === this.current()?.id);
    if (index >= 0 && index < tracks.length - 1) this.play(tracks[index + 1]);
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
