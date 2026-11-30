import { afterRenderEffect, Component, computed, DestroyRef, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { IconComponent } from '../../shared/components/icon/icon';
import { LabSaveFormComponent } from '../../shared/components/lab-save-form/lab-save-form';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { Track } from '../../shared/models/track.model';
import { LabService } from '../../shared/services/lab.service';
import { ThemeService } from '../../shared/services/theme.service';
import {
  AudioData,
  computePeaks,
  durationOf,
  encodeWav,
  formatSeconds,
  sliceAudio,
} from '../../shared/utils/audio-processing';

const WAVEFORM_BARS = 160;
/** Shortest passage that can be kept, in seconds. */
export const MIN_CUT = 0.5;

/**
 * "Découpage" tool: one track of the library, its waveform, and the start / end of the passage to keep
 * (to the tenth of a second, by clicking on the waveform, with the sliders or by typing). The preview is
 * the real cut; saving creates a new WAV file and a new CREATED track. The original is only read.
 */
@Component({
  selector: 'app-lab-trimmer',
  imports: [IconComponent, TrackPlayerComponent, LabSaveFormComponent],
  templateUrl: './lab-trimmer.html',
  styleUrls: ['../../shared/styles/lab-tool.css', './lab-trimmer.css'],
})
export class LabTrimmerComponent {
  private readonly lab = inject(LabService);
  private readonly theme = inject(ThemeService);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('waveform');
  readonly saved = output<Track>();

  readonly library = signal<Track[]>([]);
  readonly libraryError = signal<string | null>(null);
  readonly track = signal<Track | null>(null);
  readonly audio = signal<AudioData | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly start = signal(0);
  readonly end = signal(0);
  readonly previewUrl = signal('');
  readonly result = signal<AudioData | null>(null);
  readonly saving = signal(false);
  readonly saveResult = signal<{ ok: boolean; message: string } | null>(null);

  readonly duration = computed(() => (this.audio() ? durationOf(this.audio()!) : 0));
  readonly selection = computed(() => Math.max(0, this.end() - this.start()));
  readonly valid = computed(() => this.selection() >= MIN_CUT);
  readonly peaks = computed(() => (this.audio() ? computePeaks(this.audio()!, WAVEFORM_BARS) : []));
  readonly defaultTitle = computed(() => `Découpage de ${this.track()?.title ?? ''}`.slice(0, 200));
  readonly format = formatSeconds;
  readonly minCut = MIN_CUT;

  constructor() {
    this.lab.library().subscribe({
      next: (tracks) => this.library.set(tracks),
      error: (error: unknown) => {
        console.error('[LabTrimmer] Bibliothèque indisponible', error);
        this.libraryError.set('Impossible de charger vos musiques.');
      },
    });
    // Redraws on a new track, a new selection or a theme change (colors come from CSS variables).
    afterRenderEffect(() => {
      this.theme.theme();
      const canvas = this.canvas()?.nativeElement;
      if (canvas) drawWaveform(canvas, this.peaks(), this.start() / (this.duration() || 1), this.end() / (this.duration() || 1));
    });
    inject(DestroyRef).onDestroy(() => this.clearPreview());
  }

  async chooseTrack(trackId: string): Promise<void> {
    const track = this.library().find((item) => item.id === trackId) ?? null;
    this.track.set(track);
    this.audio.set(null);
    this.loadError.set(null);
    this.invalidate();
    if (!track) return;
    this.loading.set(true);
    try {
      const audio = await this.lab.decodeTrack(track.id);
      if (this.track()?.id !== track.id) return;
      this.audio.set(audio);
      this.start.set(0);
      this.end.set(Math.round(durationOf(audio) * 10) / 10);
    } catch (error) {
      console.error('[LabTrimmer] Décodage impossible', track.id, error);
      this.loadError.set('Impossible de lire cette musique.');
    } finally {
      this.loading.set(false);
    }
  }

  setStart(seconds: number): void {
    this.start.set(clamp(round(seconds), 0, Math.max(0, this.end() - MIN_CUT)));
    this.invalidate();
  }

  setEnd(seconds: number): void {
    this.end.set(clamp(round(seconds), Math.min(this.duration(), this.start() + MIN_CUT), round(this.duration())));
    this.invalidate();
  }

  /** A click on the waveform moves the nearest edge of the selection there. */
  clickWaveform(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const seconds = ((event.clientX - rect.left) / rect.width) * this.duration();
    if (Math.abs(seconds - this.start()) <= Math.abs(seconds - this.end())) this.setStart(seconds);
    else this.setEnd(seconds);
  }

  preview(): void {
    const audio = this.audio();
    if (!audio || !this.valid()) return;
    const cut = sliceAudio(audio, this.start(), this.end());
    this.result.set(cut);
    this.clearPreview();
    this.previewUrl.set(URL.createObjectURL(encodeWav(cut)));
  }

  saveCut(title: string): void {
    const cut = this.result();
    if (!cut || this.saving()) return;
    this.saving.set(true);
    this.saveResult.set(null);
    this.lab.saveCreation(cut, title, 'decoupage').subscribe({
      next: (track) => {
        console.debug('[LabTrimmer] Découpage enregistré', track.id);
        this.saving.set(false);
        this.saveResult.set({ ok: true, message: `« ${track.title} » a été ajouté à vos créations.` });
        this.saved.emit(track);
      },
      error: (error: Error) => {
        console.error('[LabTrimmer] Enregistrement impossible', error);
        this.saving.set(false);
        this.saveResult.set({ ok: false, message: error.message });
      },
    });
  }

  private invalidate(): void {
    this.result.set(null);
    this.saveResult.set(null);
    this.clearPreview();
  }

  private clearPreview(): void {
    if (this.previewUrl()) URL.revokeObjectURL(this.previewUrl());
    this.previewUrl.set('');
  }
}

function round(seconds: number): number {
  return Math.round((Number.isFinite(seconds) ? seconds : 0) * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Mirrored bars; the kept passage in the primary color, the rest faded. */
function drawWaveform(canvas: HTMLCanvasElement, peaks: readonly number[], from: number, to: number): void {
  const width = Math.round(canvas.clientWidth * devicePixelRatio);
  const height = Math.round(canvas.clientHeight * devicePixelRatio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  const styles = getComputedStyle(canvas);
  const step = width / Math.max(1, peaks.length);
  const middle = height / 2;
  peaks.forEach((peak, i) => {
    const position = (i + 0.5) / peaks.length;
    const inside = position >= from && position <= to;
    ctx.fillStyle = styles.getPropertyValue(inside ? '--wave-played' : '--wave-rest');
    const bar = Math.max(2 * devicePixelRatio, peak * (middle - 2));
    ctx.fillRect(i * step, middle - bar, Math.max(1, step * 0.6), bar * 2);
  });
  // Selection edges.
  ctx.fillStyle = styles.getPropertyValue('--accent');
  for (const edge of [from, to]) ctx.fillRect(Math.round(edge * width) - devicePixelRatio, 0, 2 * devicePixelRatio, height);
}
