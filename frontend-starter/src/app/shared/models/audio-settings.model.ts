/** Center frequencies (Hz) of the 10 equalizer bands, from the bass to the treble. */
export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
/** Gain range of a band, in dB (same limits as the backend). */
export const EQ_GAIN_MIN = -12;
export const EQ_GAIN_MAX = 12;
/** Key shift in semitones (same limits as the backend): ±12 = one octave, without changing the speed. */
export const PITCH_MIN = -12;
export const PITCH_MAX = 12;

/** Moving a slider by hand: the settings no longer match a mood. */
export const CUSTOM_PRESET = 'custom';
/** Same format as the backend: lowercase letters, digits and dashes. */
export const PRESET_SLUG_PATTERN = /^[a-z0-9-]{1,40}$/;

/** Equalizer of the signed-in user, saved in MongoDB (`GET`/`PUT /api/users/me/audio-settings`). */
export interface AudioSettings {
  /** Slug of a mood of the `equalizerpresets` collection, or `custom`. */
  preset: string;
  /** One gain in dB per frequency of `EQ_FREQUENCIES`. */
  bands: number[];
  /** Key shift in semitones (0 = original key). Presets never change it. */
  pitch: number;
  updatedAt?: string | null;
}

/** Mood shared by every user (Rock, Lo-fi…), stored in MongoDB. */
export interface EqualizerPreset {
  slug: string;
  label: string;
  bands: readonly number[];
}

/** "Normal": every band at 0 dB and the original key, the sound is not changed. */
export const DEFAULT_AUDIO_SETTINGS: AudioSettings = { preset: 'flat', bands: EQ_FREQUENCIES.map(() => 0), pitch: 0 };

/**
 * Fallback list while the moods are loading from MongoDB (`GET /api/equalizer-presets`), or if the
 * collection is empty: only "Normal" stays in the code, so that the default sound always works.
 */
export const FALLBACK_PRESETS: readonly EqualizerPreset[] = [
  { slug: 'flat', label: 'Normal', bands: DEFAULT_AUDIO_SETTINGS.bands },
];

/** "31 Hz", "1 kHz", "16 kHz". */
export function frequencyLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`;
}
