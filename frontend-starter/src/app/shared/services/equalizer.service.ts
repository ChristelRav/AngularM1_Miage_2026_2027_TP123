import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import {
  AudioSettings,
  CUSTOM_PRESET,
  DEFAULT_AUDIO_SETTINGS,
  EQ_FREQUENCIES,
  EQ_GAIN_MAX,
  EQ_GAIN_MIN,
  EqualizerPreset,
  FALLBACK_PRESETS,
  PITCH_MAX,
  PITCH_MIN,
  PRESET_SLUG_PATTERN,
} from '../models/audio-settings.model';
import { AuthService } from './auth.service';

const CACHE_KEY = 'gpc_equalizer';

export type EqualizerSaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Equalizer of the signed-in user. Every track player reads `settings` and updates its filters live,
 * which costs nothing on the network. Saving is explicit: nothing is sent while the user adjusts the
 * sound, only one request when they click "Enregistrer" (`save()`). MongoDB is the reference (it follows
 * the user on every device); localStorage is only a cache, written when the settings are loaded or saved,
 * so that the last saved settings apply at once. The moods (Rock, Lo-fi…) are shared and come from MongoDB.
 */
@Injectable({ providedIn: 'root' })
export class EqualizerService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  /** Settings currently heard (applied live, not necessarily saved). */
  readonly settings = signal<AudioSettings>(readCache() ?? DEFAULT_AUDIO_SETTINGS);
  /** Last settings known to be stored in MongoDB. */
  private readonly saved = signal<AudioSettings>(this.settings());
  /** True when the sound heard differs from the saved one: "Enregistrer" is then enabled. */
  readonly dirty = computed(() => !sameSettings(this.settings(), this.saved()));
  /** Moods offered in the panel, loaded from `GET /api/equalizer-presets`. */
  readonly presets = signal<readonly EqualizerPreset[]>(FALLBACK_PRESETS);
  readonly saveState = signal<EqualizerSaveState>('idle');
  /** The panel stays open from one track to the next while the user adjusts the sound. */
  readonly panelOpen = signal(false);

  constructor() {
    // Signed in: load the moods and the user's settings. Signed out: back to normal, so the next user starts clean.
    effect(() => {
      const signedIn = this.auth.isAuthenticated();
      untracked(() => {
        if (signedIn) {
          this.loadPresets();
          this.load();
        } else {
          this.forget();
        }
      });
    });
  }

  /** One request to store the settings heard now in MongoDB (nothing to do if they are already saved). */
  save(): void {
    if (!this.dirty() || this.saveState() === 'saving') return;
    // A mood disabled in the database since it was chosen would be refused by the server: save it as custom.
    const current = this.settings();
    const settings = this.isCustom(current.preset) ? { ...current, preset: CUSTOM_PRESET } : current;
    this.saveState.set('saving');
    this.http.put<AudioSettings>('/api/users/me/audio-settings', settings).subscribe({
      next: (stored) => {
        const confirmed = withPitch(stored) ?? settings;
        this.saved.set(confirmed);
        // Same sound, possibly renamed "custom": keep what is heard in line with what is stored.
        if (sameSettings(this.settings(), current)) this.settings.set(confirmed);
        writeCache(confirmed);
        this.saveState.set('saved');
      },
      error: (error: unknown) => {
        console.error('[Equalizer] Enregistrement impossible', error);
        this.saveState.set('error');
      },
    });
  }

  /** A mood only changes the bands: the key chosen by the user is kept. */
  applyPreset(preset: EqualizerPreset): void {
    this.change({ ...this.settings(), preset: preset.slug, bands: [...preset.bands] });
  }

  /** True when the bands match no mood of the list (moved by hand, or a mood disabled since). */
  isCustom(preset: string): boolean {
    return preset === CUSTOM_PRESET || !this.presets().some((item) => item.slug === preset);
  }

  /** Moving a slider by hand turns the settings into a custom equalizer. */
  setBand(index: number, gain: number): void {
    const bands = [...this.settings().bands];
    bands[index] = Math.min(EQ_GAIN_MAX, Math.max(EQ_GAIN_MIN, gain));
    this.change({ ...this.settings(), preset: CUSTOM_PRESET, bands });
  }

  /** Key shift in semitones, without changing the speed of the track. */
  setPitch(semitones: number): void {
    const pitch = Math.round(Math.min(PITCH_MAX, Math.max(PITCH_MIN, semitones)));
    if (pitch !== this.settings().pitch) this.change({ ...this.settings(), pitch });
  }

  /** Back to normal: every band at 0 dB and the original key ("Enregistrer" keeps it, like any other choice). */
  reset(): void {
    this.change({ ...DEFAULT_AUDIO_SETTINGS, bands: [...DEFAULT_AUDIO_SETTINGS.bands] });
  }

  togglePanel(): void {
    this.panelOpen.update((open) => !open);
  }

  private loadPresets(): void {
    this.http.get<EqualizerPreset[]>('/api/equalizer-presets').subscribe({
      // An empty collection keeps "Normal" from the code.
      next: (presets) => this.presets.set(presets.length ? presets : FALLBACK_PRESETS),
      error: (error: unknown) => console.error('[Equalizer] Ambiances indisponibles', error),
    });
  }

  private load(): void {
    this.http.get<AudioSettings>('/api/users/me/audio-settings').subscribe({
      next: (loaded) => {
        const settings = withPitch(loaded);
        if (!isValid(settings)) return;
        this.settings.set(settings);
        this.saved.set(settings);
        writeCache(settings);
      },
      // The cached (or default) settings stay applied.
      error: (error: unknown) => console.error('[Equalizer] Chargement impossible', error),
    });
  }

  /** Applied live only: no request and no localStorage write while the user adjusts the sound. */
  private change(settings: AudioSettings): void {
    this.settings.set(settings);
    if (this.saveState() !== 'saving') this.saveState.set('idle');
  }

  private forget(): void {
    this.settings.set(DEFAULT_AUDIO_SETTINGS);
    this.saved.set(DEFAULT_AUDIO_SETTINGS);
    this.saveState.set('idle');
    this.panelOpen.set(false);
    this.presets.set(FALLBACK_PRESETS);
    writeCache(null);
  }
}

function sameSettings(a: AudioSettings, b: AudioSettings): boolean {
  return a.preset === b.preset && a.pitch === b.pitch && a.bands.every((gain, i) => gain === b.bands[i]);
}

function isValid(settings: AudioSettings | null | undefined): settings is AudioSettings {
  return (
    !!settings &&
    typeof settings.preset === 'string' &&
    PRESET_SLUG_PATTERN.test(settings.preset) &&
    Array.isArray(settings.bands) &&
    settings.bands.length === EQ_FREQUENCIES.length &&
    settings.bands.every((gain) => typeof gain === 'number' && gain >= EQ_GAIN_MIN && gain <= EQ_GAIN_MAX) &&
    Number.isInteger(settings.pitch) &&
    settings.pitch >= PITCH_MIN &&
    settings.pitch <= PITCH_MAX
  );
}

/** Settings saved before the key control existed have no `pitch`: original key. */
function withPitch(settings: AudioSettings | null | undefined): AudioSettings | null {
  return settings ? { ...settings, pitch: settings.pitch ?? 0 } : null;
}

/** localStorage may be unavailable or hold an outdated value: fall back to the defaults. */
function readCache(): AudioSettings | null {
  try {
    const cached = withPitch(JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as AudioSettings | null);
    return isValid(cached) ? cached : null;
  } catch {
    return null;
  }
}

function writeCache(settings: AudioSettings | null): void {
  try {
    if (settings) localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // The settings still apply for this session through the Signal.
  }
}
