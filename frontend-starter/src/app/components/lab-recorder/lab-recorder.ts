import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { IconComponent } from '../../shared/components/icon/icon';
import { LabSaveFormComponent } from '../../shared/components/lab-save-form/lab-save-form';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { Track } from '../../shared/models/track.model';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { LabService } from '../../shared/services/lab.service';
import { formatSeconds } from '../../shared/utils/audio-processing';

/** A recording stops by itself after 8 minutes (the saved WAV stays under 100 MB). */
export const MAX_RECORDING_SECONDS = 8 * 60;

export type RecorderState = 'idle' | 'requesting' | 'recording' | 'recorded' | 'error';

/**
 * "Enregistrement" tool: records the microphone (guitar or any instrument) with MediaRecorder, shows
 * the duration and the input level, lets the user listen and start again, then saves the recording as a
 * WAV file and a new CREATED track. The voice processing of the browser (echo cancellation, noise
 * suppression, automatic gain) is turned off: it would damage the sound of an instrument.
 */
@Component({
  selector: 'app-lab-recorder',
  imports: [IconComponent, TrackPlayerComponent, LabSaveFormComponent],
  templateUrl: './lab-recorder.html',
  styleUrls: ['../../shared/styles/lab-tool.css', './lab-recorder.css'],
})
export class LabRecorderComponent {
  private readonly lab = inject(LabService);
  private readonly audioContext = inject(AudioContextService);
  readonly saved = output<Track>();

  readonly supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  readonly state = signal<RecorderState>('idle');
  readonly error = signal<string | null>(null);
  readonly elapsed = signal(0);
  /** Input level between 0 and 1, while recording. */
  readonly level = signal(0);
  readonly previewUrl = signal('');
  readonly saving = signal(false);
  readonly saveResult = signal<{ ok: boolean; message: string } | null>(null);
  readonly elapsedLabel = computed(() => formatSeconds(this.elapsed()));
  readonly maxLabel = formatSeconds(MAX_RECORDING_SECONDS);
  readonly defaultTitle = signal('');

  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private recording: Blob | null = null;
  private startedAt = 0;
  private timer = 0;
  private meterFrame = 0;
  private meterSource: MediaStreamAudioSourceNode | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopDevices();
      this.clearPreview();
    });
  }

  async start(): Promise<void> {
    if (!this.supported || this.state() === 'recording' || this.state() === 'requesting') return;
    this.discard();
    this.error.set(null);
    this.state.set('requesting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (error) {
      console.error('[LabRecorder] Micro indisponible', error);
      this.state.set('error');
      this.error.set(microphoneMessage(error));
      return;
    }

    this.chunks = [];
    this.recorder = new MediaRecorder(this.stream);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size) this.chunks.push(event.data);
    };
    this.recorder.onstop = () => this.finish();
    this.recorder.start(250);
    this.startedAt = performance.now();
    this.elapsed.set(0);
    this.state.set('recording');
    this.timer = window.setInterval(() => {
      this.elapsed.set((performance.now() - this.startedAt) / 1000);
      if (this.elapsed() >= MAX_RECORDING_SECONDS) this.stop();
    }, 200);
    this.startMeter(this.stream);
  }

  stop(): void {
    if (this.recorder?.state === 'recording') this.recorder.stop();
    clearInterval(this.timer);
    this.stopDevices();
  }

  /** Throws the recording away and goes back to the start. */
  discard(): void {
    this.recording = null;
    this.chunks = [];
    this.elapsed.set(0);
    this.saveResult.set(null);
    this.clearPreview();
    if (this.state() !== 'recording') this.state.set('idle');
  }

  async saveRecording(title: string): Promise<void> {
    if (!this.recording || this.saving()) return;
    this.saving.set(true);
    this.saveResult.set(null);
    try {
      // The browser records in a compressed format (WebM / Ogg): decoded, then saved as WAV like the other creations.
      const audio = await this.lab.decodeBlob(this.recording);
      this.lab.saveCreation(audio, title, 'enregistrement').subscribe({
        next: (track) => {
          console.debug('[LabRecorder] Enregistrement sauvegardé', track.id);
          this.saving.set(false);
          this.saveResult.set({ ok: true, message: `« ${track.title} » a été ajouté à vos créations.` });
          this.saved.emit(track);
        },
        error: (error: Error) => {
          console.error('[LabRecorder] Sauvegarde impossible', error);
          this.saving.set(false);
          this.saveResult.set({ ok: false, message: error.message });
        },
      });
    } catch (error) {
      console.error('[LabRecorder] Décodage impossible', error);
      this.saving.set(false);
      this.saveResult.set({ ok: false, message: 'Impossible de lire l’enregistrement. Recommencez.' });
    }
  }

  private finish(): void {
    const type = this.recorder?.mimeType || 'audio/webm';
    this.recorder = null;
    if (!this.chunks.length) {
      this.state.set('error');
      this.error.set('Aucun son n’a été enregistré.');
      return;
    }
    this.recording = new Blob(this.chunks, { type });
    this.clearPreview();
    this.previewUrl.set(URL.createObjectURL(this.recording));
    this.defaultTitle.set(`Enregistrement du ${new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`);
    this.state.set('recorded');
  }

  /** Input level from an analyser connected to the microphone (not to the speakers: no feedback). */
  private startMeter(stream: MediaStream): void {
    try {
      const context = this.audioContext.get();
      this.audioContext.unlock();
      this.meterSource = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      this.meterSource.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        this.level.set(Math.min(1, peak));
        this.meterFrame = requestAnimationFrame(tick);
      };
      tick();
    } catch (error) {
      console.warn('[LabRecorder] Indicateur de niveau indisponible', error);
    }
  }

  private stopDevices(): void {
    cancelAnimationFrame(this.meterFrame);
    this.meterSource?.disconnect();
    this.meterSource = null;
    this.level.set(0);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  private clearPreview(): void {
    if (this.previewUrl()) URL.revokeObjectURL(this.previewUrl());
    this.previewUrl.set('');
  }
}

function microphoneMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Accès au micro refusé. Autorisez le micro pour ce site dans votre navigateur, puis réessayez.';
  }
  if (name === 'NotFoundError') return 'Aucun micro détecté. Branchez une entrée audio (micro, carte son…).';
  if (name === 'NotReadableError') return 'Le micro est utilisé par une autre application.';
  return 'Impossible d’utiliser le micro.';
}
