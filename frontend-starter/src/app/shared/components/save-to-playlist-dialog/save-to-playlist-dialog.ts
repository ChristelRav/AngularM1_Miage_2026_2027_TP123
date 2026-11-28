import { Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { Playlist, PLAYLIST_NAME_MAX } from '../../models/playlist.model';
import { PlaylistActionsService } from '../../services/playlist-actions.service';
import { PlaylistService } from '../../services/playlist.service';
import { IconComponent } from '../icon/icon';

export interface SaveToPlaylistDialogData {
  track: { id: string; title: string };
}

/**
 * "Enregistrer dans…" pop-up, like YouTube: the signed-in user's playlists with a checkbox each
 * (checked when the track is already in it). Checking adds the track, unchecking removes it, at once.
 * A new playlist can be created from the bottom of the list; the track is saved into it directly.
 */
@Component({
  selector: 'app-save-to-playlist-dialog',
  imports: [MatDialogModule, ReactiveFormsModule, IconComponent],
  templateUrl: './save-to-playlist-dialog.html',
  styleUrl: './save-to-playlist-dialog.css',
})
export class SaveToPlaylistDialogComponent {
  readonly data = inject<SaveToPlaylistDialogData>(MAT_DIALOG_DATA);
  private readonly playlists = inject(PlaylistService);
  private readonly actions = inject(PlaylistActionsService);

  readonly items = signal<Playlist[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** Playlists whose add / remove request is in flight (their checkbox is disabled meanwhile). */
  readonly pendingIds = signal<ReadonlySet<string>>(new Set());

  readonly creating = signal(false);
  readonly submitting = signal(false);
  readonly maxLength = PLAYLIST_NAME_MAX;
  readonly name = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(PLAYLIST_NAME_MAX), Validators.pattern(/\S/)],
  });

  constructor() {
    this.playlists.mine().subscribe({
      next: (playlists) => {
        this.items.set(playlists);
        this.loading.set(false);
      },
      error: (error: Error) => {
        console.error('[SaveToPlaylist] Playlists indisponibles', error);
        this.error.set(error.message);
        this.loading.set(false);
      },
    });
  }

  contains(playlist: Playlist): boolean {
    return playlist.trackIds.includes(this.data.track.id);
  }

  /**
   * The browser would tick the box at once: the click is cancelled, and the box only changes once the
   * server has confirmed (through `contains()`), so a refused request never leaves it ticked.
   */
  toggle(playlist: Playlist, event?: Event): void {
    event?.preventDefault();
    if (this.pendingIds().has(playlist.id)) return;
    this.setPending(playlist.id, true);
    const { id: trackId, title } = this.data.track;

    if (this.contains(playlist)) {
      this.playlists.removeTrack(playlist.id, trackId).subscribe({
        next: () => {
          const trackIds = playlist.trackIds.filter((id) => id !== trackId);
          this.replace({ ...playlist, trackIds, trackCount: trackIds.length });
          this.done(playlist.id, `« ${title} » retirée de « ${playlist.name} ».`);
        },
        error: (error: Error) => this.done(playlist.id, error.message, true),
      });
    } else {
      this.playlists.addTrack(playlist.id, trackId).subscribe({
        next: (updated) => {
          this.replace(updated);
          this.done(playlist.id, `« ${title} » enregistrée dans « ${playlist.name} ».`);
        },
        error: (error: Error) => this.done(playlist.id, error.message, true),
      });
    }
  }

  openCreate(): void {
    this.creating.set(true);
  }

  /** Creates the playlist, then saves the track into it. */
  create(): void {
    if (this.name.invalid || this.submitting()) {
      this.name.markAsTouched();
      return;
    }
    this.submitting.set(true);
    const name = this.name.value.trim();
    this.playlists.create(name).subscribe({
      next: (created) => {
        this.playlists.addTrack(created.id, this.data.track.id).subscribe({
          next: (updated) => {
            this.items.update((items) => [updated, ...items]);
            this.afterCreate(`« ${this.data.track.title} » enregistrée dans la nouvelle playlist « ${name} ».`);
          },
          error: (error: Error) => {
            // The playlist exists anyway: show it unchecked so the user can retry.
            this.items.update((items) => [created, ...items]);
            this.afterCreate(error.message, true);
          },
        });
      },
      error: (error: Error) => {
        this.submitting.set(false);
        this.actions.notify(error.message, true);
      },
    });
  }

  private afterCreate(message: string, isError = false): void {
    this.submitting.set(false);
    this.creating.set(false);
    this.name.reset();
    this.actions.notify(message, isError);
  }

  private replace(playlist: Playlist): void {
    this.items.update((items) => items.map((item) => (item.id === playlist.id ? playlist : item)));
  }

  private done(playlistId: string, message: string, isError = false): void {
    this.setPending(playlistId, false);
    this.actions.notify(message, isError);
  }

  private setPending(id: string, pending: boolean): void {
    this.pendingIds.update((ids) => {
      const next = new Set(ids);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }
}
