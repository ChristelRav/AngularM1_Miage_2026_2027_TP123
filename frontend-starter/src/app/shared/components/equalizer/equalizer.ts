import { Component, computed, inject } from '@angular/core';
import {
  EQ_FREQUENCIES,
  EQ_GAIN_MAX,
  EQ_GAIN_MIN,
  frequencyLabel,
  PITCH_MAX,
  PITCH_MIN,
} from '../../models/audio-settings.model';
import { AudioContextService } from '../../services/audio-context.service';
import { EqualizerService } from '../../services/equalizer.service';
import { IconComponent } from '../icon/icon';

/**
 * Equalizer panel shown under the track player: ready-made moods, one slider per band, the key
 * (pitch) and a "Par défaut" button to go back to the normal sound. Changes apply live; they are stored
 * in MongoDB only when the user clicks "Enregistrer".
 */
@Component({
  selector: 'app-equalizer',
  imports: [IconComponent],
  templateUrl: './equalizer.html',
  styleUrl: './equalizer.css',
})
export class EqualizerComponent {
  readonly equalizer = inject(EqualizerService);
  readonly pitchSupported = inject(AudioContextService).pitchSupported;
  readonly pitchMin = PITCH_MIN;
  readonly pitchMax = PITCH_MAX;

  /** Moods from MongoDB (only "Normal" until they are loaded). */
  readonly presets = this.equalizer.presets;
  readonly isCustom = computed(() => this.equalizer.isCustom(this.equalizer.settings().preset));
  readonly min = EQ_GAIN_MIN;
  readonly max = EQ_GAIN_MAX;
  readonly bands = computed(() =>
    EQ_FREQUENCIES.map((hz, index) => ({
      index,
      label: frequencyLabel(hz),
      gain: this.equalizer.settings().bands[index] ?? 0,
    })),
  );
  readonly isDefault = computed(() => {
    const settings = this.equalizer.settings();
    return settings.preset === 'flat' && settings.pitch === 0;
  });
  readonly pitchLabel = computed(() => {
    const pitch = this.equalizer.settings().pitch;
    if (pitch === 0) return 'Tonalité d’origine';
    return `${pitch > 0 ? '+' : '−'}${Math.abs(pitch)} demi-ton${Math.abs(pitch) > 1 ? 's' : ''}`;
  });

  onSlide(index: number, event: Event): void {
    this.equalizer.setBand(index, Number((event.target as HTMLInputElement).value));
  }

  onPitch(event: Event): void {
    this.equalizer.setPitch(Number((event.target as HTMLInputElement).value));
  }

  /** "+3 dB", "0 dB", "−5 dB". */
  gainLabel(gain: number): string {
    return `${gain > 0 ? '+' : gain < 0 ? '−' : ''}${Math.abs(gain)} dB`;
  }
}
