import { Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../shared/components/icon/icon';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { Track } from '../../shared/models/track.model';
import { AudioFormatPipe, FileSizePipe, ShortDatePipe } from '../../shared/pipes/track-format.pipes';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { TrackService } from '../../shared/services/track.service';
import { httpErrorMessage } from '../../shared/utils/http-error';

const PAGE_SIZE = 6;

/**
 * "Mes créations": only the tracks of the signed-in user whose sourceType is CREATED
 * (`GET /api/tracks?source=CREATED`, same collection and same rules as every track). They play in the
 * usual track player, and the link opens them in Backing Tracks for the usual actions (access,
 * categories, playlists, deletion).
 */
@Component({
  selector: 'app-lab-creations',
  imports: [RouterLink, IconComponent, TrackPlayerComponent, AudioFormatPipe, FileSizePipe, ShortDatePipe],
  templateUrl: './lab-creations.html',
  styleUrl: './lab-creations.css',
})
export class LabCreationsComponent {
  private readonly tracks = inject(TrackService);
  private readonly audioContext = inject(AudioContextService);

  readonly items = signal<Track[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly current = signal<Track | null>(null);
  readonly audioUrl = signal('');
  readonly loadingId = signal<string | null>(null);
  private playVersion = 0;

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Called by the page after a tool saved a new creation: back to the first page, where it is. */
  reload(): void {
    this.page.set(1);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.tracks.list(this.page(), PAGE_SIZE, 'CREATED').subscribe({
      next: (response) => {
        this.items.set(response.items);
        this.pages.set(response.pages);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        console.error('[LabCreations] Chargement impossible', error);
        this.error.set(httpErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  go(page: number): void {
    this.page.set(page);
    this.load();
  }

  play(track: Track): void {
    if (this.current()?.id === track.id && this.audioUrl()) return;
    this.audioContext.unlock();
    const version = ++this.playVersion;
    this.loadingId.set(track.id);
    this.tracks.audio(track.id).subscribe({
      next: (blob) => {
        if (version !== this.playVersion) return;
        const previous = this.audioUrl();
        this.audioUrl.set(URL.createObjectURL(blob));
        if (previous) URL.revokeObjectURL(previous);
        this.current.set(track);
        this.loadingId.set(null);
      },
      error: (error: unknown) => {
        console.error('[LabCreations] Lecture impossible', error);
        this.loadingId.set(null);
        this.error.set(httpErrorMessage(error));
      },
    });
  }

  stop(): void {
    this.playVersion++;
    if (this.audioUrl()) URL.revokeObjectURL(this.audioUrl());
    this.audioUrl.set('');
    this.current.set(null);
    this.loadingId.set(null);
  }
}
