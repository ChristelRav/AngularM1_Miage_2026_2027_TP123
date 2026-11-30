import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { IconComponent } from '../../shared/components/icon/icon';
import { LabSaveFormComponent } from '../../shared/components/lab-save-form/lab-save-form';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { Track } from '../../shared/models/track.model';
import { LabService } from '../../shared/services/lab.service';
import { AudioData, durationOf, encodeWav, formatSeconds, mixAudio } from '../../shared/utils/audio-processing';

/** Up to 6 tracks in one mix, and a result of 8 minutes at most (about 90 MB once saved as WAV). */
export const MAX_LAYERS = 6;
export const MAX_MIX_SECONDS = 8 * 60;

export interface MixerLayer {
  key: number;
  track: Track;
  /** Volume, 1 = unchanged (0 to 1.5). */
  gain: number;
  /** Start of this track in the result, in seconds. */
  offset: number;
  audio: AudioData | null;
  status: 'loading' | 'ready' | 'error';
}

/**
 * "Superposition" tool: several tracks of the library played together, each with its own volume and
 * start time. The preview is the real mix (same samples as the saved file); saving creates a new WAV
 * file and a new CREATED track. The original tracks are only read.
 */
@Component({
  selector: 'app-lab-mixer',
  imports: [IconComponent, TrackPlayerComponent, LabSaveFormComponent],
  templateUrl: './lab-mixer.html',
  styleUrls: ['../../shared/styles/lab-tool.css', './lab-mixer.css'],
})
export class LabMixerComponent {
  private readonly lab = inject(LabService);
  readonly saved = output<Track>();

  readonly maxLayers = MAX_LAYERS;
  readonly library = signal<Track[]>([]);
  readonly libraryError = signal<string | null>(null);
  readonly layers = signal<MixerLayer[]>([]);
  readonly result = signal<AudioData | null>(null);
  readonly previewUrl = signal('');
  readonly mixing = signal(false);
  readonly mixError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saveResult = signal<{ ok: boolean; message: string } | null>(null);
  private nextKey = 1;

  readonly ready = computed(() => this.layers().length >= 2 && this.layers().every((layer) => layer.status === 'ready'));
  /** Length of the result: the end of the track that finishes last. */
  readonly totalDuration = computed(() =>
    Math.max(0, ...this.layers().map((layer) => layer.offset + (layer.audio ? durationOf(layer.audio) : 0))),
  );
  readonly tooLong = computed(() => this.totalDuration() > MAX_MIX_SECONDS);
  readonly defaultTitle = computed(() => `Superposition de ${this.layers().map((layer) => layer.track.title).join(' + ')}`.slice(0, 200));
  readonly format = formatSeconds;

  constructor() {
    this.lab.library().subscribe({
      next: (tracks) => this.library.set(tracks),
      error: (error: unknown) => {
        console.error('[LabMixer] Bibliothèque indisponible', error);
        this.libraryError.set('Impossible de charger vos musiques.');
      },
    });
    inject(DestroyRef).onDestroy(() => this.clearPreview());
  }

  async addTrack(trackId: string): Promise<void> {
    const track = this.library().find((item) => item.id === trackId);
    if (!track || this.layers().length >= MAX_LAYERS) return;
    const key = this.nextKey++;
    this.layers.update((layers) => [...layers, { key, track, gain: 1, offset: 0, audio: null, status: 'loading' }]);
    this.invalidate();
    try {
      const audio = await this.lab.decodeTrack(track.id);
      this.updateLayer(key, { audio, status: 'ready' });
    } catch (error) {
      console.error('[LabMixer] Décodage impossible', track.id, error);
      this.updateLayer(key, { status: 'error' });
    }
  }

  removeLayer(key: number): void {
    this.layers.update((layers) => layers.filter((layer) => layer.key !== key));
    this.invalidate();
  }

  setGain(key: number, percent: number): void {
    this.updateLayer(key, { gain: Math.min(150, Math.max(0, percent)) / 100 });
    this.invalidate();
  }

  setOffset(key: number, seconds: number): void {
    this.updateLayer(key, { offset: Math.min(MAX_MIX_SECONDS, Math.max(0, Number.isFinite(seconds) ? seconds : 0)) });
    this.invalidate();
  }

  /** Computes the real mix, then plays it in the usual track player. */
  preview(): void {
    if (!this.ready() || this.tooLong() || this.mixing()) return;
    this.mixing.set(true);
    this.mixError.set(null);
    // Let the "Mixage…" state show before the computation, which takes a moment for long tracks.
    setTimeout(() => {
      try {
        const layers = this.layers();
        const sampleRate = layers[0].audio!.sampleRate;
        const mix = mixAudio(
          layers.map((layer) => ({ audio: layer.audio!, gain: layer.gain, offset: layer.offset })),
          sampleRate,
        );
        this.result.set(mix);
        this.setPreview(mix);
      } catch (error) {
        console.error('[LabMixer] Mixage impossible', error);
        this.mixError.set('Le mixage a échoué. Essayez avec des pistes plus courtes.');
      } finally {
        this.mixing.set(false);
      }
    });
  }

  saveMix(title: string): void {
    const mix = this.result();
    if (!mix || this.saving()) return;
    this.saving.set(true);
    this.saveResult.set(null);
    this.lab.saveCreation(mix, title, 'superposition').subscribe({
      next: (track) => {
        console.debug('[LabMixer] Superposition enregistrée', track.id);
        this.saving.set(false);
        this.saveResult.set({ ok: true, message: `« ${track.title} » a été ajoutée à vos créations.` });
        this.saved.emit(track);
      },
      error: (error: Error) => {
        console.error('[LabMixer] Enregistrement impossible', error);
        this.saving.set(false);
        this.saveResult.set({ ok: false, message: error.message });
      },
    });
  }

  /** Any change makes the previous mix out of date: it must be listened to again before saving. */
  private invalidate(): void {
    this.result.set(null);
    this.saveResult.set(null);
    this.clearPreview();
  }

  private updateLayer(key: number, changes: Partial<MixerLayer>): void {
    this.layers.update((layers) => layers.map((layer) => (layer.key === key ? { ...layer, ...changes } : layer)));
  }

  private setPreview(audio: AudioData): void {
    this.clearPreview();
    this.previewUrl.set(URL.createObjectURL(encodeWav(audio)));
  }

  private clearPreview(): void {
    if (this.previewUrl()) URL.revokeObjectURL(this.previewUrl());
    this.previewUrl.set('');
  }
}
