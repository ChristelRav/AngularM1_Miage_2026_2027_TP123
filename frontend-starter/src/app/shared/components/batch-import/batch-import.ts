import { HttpEventType } from '@angular/common/http';
import { Component, computed, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { Track } from '../../models/track.model';
import { FileSizePipe } from '../../pipes/track-format.pipes';
import { TrackService } from '../../services/track.service';
import { IconComponent } from '../icon/icon';
import { audioFileProblem, MAX_TITLES, ParsedTitles, parseTitles, textFileProblem } from './batch-import.utils';

/** Import lifecycle; `progress` is null when the browser cannot tell the total size. */
export type BatchImportState =
  | { status: 'idle' }
  | { status: 'uploading'; progress: number | null }
  | { status: 'success'; tracks: Track[] }
  | { status: 'error'; message: string };

/**
 * Import by list of Backing Tracks: a TXT file with one title per line and ONE audio file, used for
 * every title. A single request (`POST /api/tracks/batch`): the server stores the audio file once
 * and creates one track per title, all pointing to that file. The single upload form is unchanged.
 */
@Component({
  selector: 'app-batch-import',
  imports: [IconComponent, FileSizePipe],
  templateUrl: './batch-import.html',
  styleUrl: './batch-import.css',
})
export class BatchImportComponent {
  private readonly tracks = inject(TrackService);
  private readonly txtInput = viewChild.required<ElementRef<HTMLInputElement>>('txtInput');
  private readonly audioInput = viewChild.required<ElementRef<HTMLInputElement>>('audioInput');

  /** Emitted after an import with the number of tracks created, so that the list can be reloaded. */
  readonly imported = output<number>();

  readonly maxTitles = MAX_TITLES;
  readonly txtName = signal<string | null>(null);
  readonly txtError = signal<string | null>(null);
  readonly parsed = signal<ParsedTitles | null>(null);
  /** Titles shown in the preview; the user can leave some out before importing. */
  readonly titles = signal<string[]>([]);
  readonly audio = signal<File | null>(null);
  readonly audioError = signal<string | null>(null);
  readonly state = signal<BatchImportState>({ status: 'idle' });
  /** Folded / unfolded section (display only: the selected files and the import are kept). */
  readonly expanded = signal(true);

  readonly uploading = computed(() => this.state().status === 'uploading');
  readonly done = computed(() => this.state().status === 'success');
  readonly canImport = computed(() => !!this.audio() && this.titles().length > 0 && !this.uploading() && !this.done());

  toggle(): void {
    this.expanded.update((expanded) => !expanded);
  }

  /** Reads the TXT file: one title per line. */
  async chooseTxt(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.txtError.set(null);
    const problem = textFileProblem(file);
    if (problem) {
      this.txtError.set(problem);
      input.value = '';
      return;
    }
    try {
      const parsed = parseTitles(await file.text());
      if (!parsed.titles.length) {
        this.txtError.set('Aucun titre trouvé : le fichier doit contenir un titre par ligne.');
        input.value = '';
        return;
      }
      console.debug('[BatchImport] Titres lus', parsed.titles.length);
      this.txtName.set(file.name);
      this.parsed.set(parsed);
      this.titles.set(parsed.titles);
      this.leaveFinishedState();
    } catch (error) {
      console.error('[BatchImport] Lecture du fichier TXT impossible', error);
      this.txtError.set('Impossible de lire ce fichier.');
    }
  }

  /** The audio file shared by every title. */
  chooseAudio(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) return;
    const problem = audioFileProblem(file);
    this.audioError.set(problem);
    if (problem) {
      input.value = '';
      this.audio.set(null);
      return;
    }
    console.debug('[BatchImport] Fichier audio choisi', file.name);
    this.audio.set(file);
    this.leaveFinishedState();
  }

  /** Leaves one title out of the import (the TXT file is not modified). */
  removeTitle(title: string): void {
    this.titles.update((titles) => titles.filter((item) => item !== title));
  }

  /** Puts back every title read from the TXT file. */
  restoreTitles(): void {
    this.titles.set(this.parsed()?.titles ?? []);
  }

  /** Validated import: one request, one file stored once, one track per title. */
  startImport(): void {
    const file = this.audio();
    const titles = this.titles();
    if (!file || !titles.length || !this.canImport()) return;

    this.state.set({ status: 'uploading', progress: 0 });
    this.tracks.uploadBatch(file, titles).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          const progress = event.total ? Math.round((100 * event.loaded) / event.total) : null;
          this.state.set({ status: 'uploading', progress });
        } else if (event.type === HttpEventType.Response && event.body) {
          const created = event.body.items;
          console.debug('[BatchImport] Pistes créées', created.length);
          this.state.set({ status: 'success', tracks: created });
          this.imported.emit(created.length);
        }
      },
      // Nothing was created (the server cancels the whole import): the same import can be retried.
      error: (error: Error) => {
        console.error('[BatchImport] Import refusé', error);
        this.state.set({ status: 'error', message: error.message });
      },
    });
  }

  /** Starts a new import from scratch. */
  reset(): void {
    this.txtName.set(null);
    this.txtError.set(null);
    this.parsed.set(null);
    this.titles.set([]);
    this.audio.set(null);
    this.audioError.set(null);
    this.state.set({ status: 'idle' });
    this.txtInput().nativeElement.value = '';
    this.audioInput().nativeElement.value = '';
  }

  /** Choosing another file after a finished import prepares a new one (no accidental re-import). */
  private leaveFinishedState(): void {
    if (this.state().status !== 'uploading') this.state.set({ status: 'idle' });
  }
}
