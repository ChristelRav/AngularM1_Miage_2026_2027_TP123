import { Injectable, signal } from '@angular/core';

/** AudioWorklet module of the pitch shifter, served from `public/`. */
const PITCH_SHIFTER_URL = '/pitch-shifter.worklet.js';

/** One AudioContext for the whole app: browsers limit how many can exist at the same time. */
@Injectable({ providedIn: 'root' })
export class AudioContextService {
  private context: AudioContext | null = null;
  private pitchShifter: Promise<boolean> | null = null;

  /** Node of the track currently playing (null when paused), so the background visualizer can listen to it. */
  readonly playingSource = signal<AudioNode | null>(null);
  /** False when the browser cannot load the pitch shifter (no AudioWorklet): the key control is then disabled. */
  readonly pitchSupported = signal(true);

  get(): AudioContext {
    this.context ??= new AudioContext();
    return this.context;
  }

  /** Call it from a click handler: browsers keep a context suspended (silent) until a user gesture. */
  unlock(): void {
    void this.get().resume();
  }

  /** Loads the pitch shifter module once for the context; resolves to false if it is unavailable. */
  loadPitchShifter(): Promise<boolean> {
    this.pitchShifter ??= (async () => {
      try {
        await this.get().audioWorklet.addModule(PITCH_SHIFTER_URL);
        return true;
      } catch (error) {
        console.error('[AudioContext] Changement de tonalité indisponible', error);
        this.pitchSupported.set(false);
        return false;
      }
    })();
    return this.pitchShifter;
  }
}
