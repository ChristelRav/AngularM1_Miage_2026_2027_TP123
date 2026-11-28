import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioSettings, DEFAULT_AUDIO_SETTINGS, EqualizerPreset } from '../../models/audio-settings.model';
import { AudioContextService } from '../../services/audio-context.service';
import { EqualizerService } from '../../services/equalizer.service';
import { EqualizerComponent } from './equalizer';

describe('EqualizerComponent', () => {
  let fixture: ComponentFixture<EqualizerComponent>;
  let element: HTMLElement;
  const settings = signal<AudioSettings>(DEFAULT_AUDIO_SETTINGS);
  // Moods as loaded from MongoDB by the service.
  const presets = signal<EqualizerPreset[]>(
    [
      ['flat', 'Normal'],
      ['rock', 'Rock'],
      ['electro', 'Électro'],
      ['lofi', 'Lo-fi'],
      ['christmas', 'Noël'],
      ['feerique', 'Féerique'],
      ['horror', 'Horreur'],
    ].map(([slug, label]) => ({ slug, label, bands: Array(10).fill(slug === 'flat' ? 0 : 1) })),
  );
  const service = {
    settings,
    presets,
    isCustom: (preset: string) => preset === 'custom' || !presets().some((item) => item.slug === preset),
    saveState: signal('idle'),
    dirty: signal(false),
    save: vi.fn(),
    applyPreset: vi.fn(),
    setBand: vi.fn(),
    setPitch: vi.fn(),
    reset: vi.fn(),
  };
  const pitchSupported = signal(true);

  beforeEach(() => {
    settings.set(DEFAULT_AUDIO_SETTINGS);
    service.dirty.set(false);
    pitchSupported.set(true);
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [EqualizerComponent],
      providers: [
        { provide: EqualizerService, useValue: service },
        { provide: AudioContextService, useValue: { pitchSupported } },
      ],
    });
    fixture = TestBed.createComponent(EqualizerComponent);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  const resetButton = () =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Par défaut'))!;

  it('shows the moods and one slider per band, the default one being selected', () => {
    const presets = [...element.querySelectorAll('.preset')].map((p) => p.textContent?.trim());
    expect(presets).toEqual(['Normal', 'Rock', 'Électro', 'Lo-fi', 'Noël', 'Féerique', 'Horreur']);
    expect(element.querySelector('.preset.active')?.textContent?.trim()).toBe('Normal');
    const sliders = element.querySelectorAll<HTMLInputElement>('.band input[type="range"]');
    expect(sliders).toHaveLength(10);
    expect(sliders[0].getAttribute('aria-label')).toBe('Gain à 31 Hz');
    expect(sliders[9].getAttribute('aria-label')).toBe('Gain à 16 kHz');
    // Already normal: nothing to reset.
    expect(resetButton().disabled).toBe(true);
  });

  it('applies a mood, moves a band and goes back to the default sound', () => {
    [...element.querySelectorAll<HTMLButtonElement>('.preset')].find((b) => b.textContent?.includes('Rock'))!.click();
    expect(service.applyPreset).toHaveBeenCalledWith(expect.objectContaining({ slug: 'rock' }));

    const slider = element.querySelectorAll<HTMLInputElement>('.band input[type="range"]')[2];
    slider.value = '4';
    slider.dispatchEvent(new Event('input'));
    expect(service.setBand).toHaveBeenCalledWith(2, 4);

    settings.set({ preset: 'custom', bands: [0, 0, 4, 0, 0, 0, 0, 0, 0, 0], pitch: 0 });
    fixture.detectChanges();
    expect(element.querySelector('.preset.custom')?.textContent?.trim()).toBe('Personnalisé');
    expect(element.querySelectorAll('.gain')[2].textContent?.trim()).toBe('+4 dB');
    resetButton().click();
    expect(service.reset).toHaveBeenCalled();
  });

  it('changes the key by one semitone and shows it, and the default button resets it', () => {
    expect(element.querySelector('.pitch-value')?.textContent?.trim()).toBe('Tonalité d’origine');
    element.querySelector<HTMLButtonElement>('[aria-label="Monter d’un demi-ton"]')!.click();
    expect(service.setPitch).toHaveBeenCalledWith(1);

    settings.set({ ...DEFAULT_AUDIO_SETTINGS, pitch: -2 });
    fixture.detectChanges();
    expect(element.querySelector('.pitch-value')?.textContent?.trim()).toBe('−2 demi-tons');
    // A shifted key alone is enough to enable "Par défaut".
    expect(resetButton().disabled).toBe(false);
  });

  it('saves only on "Enregistrer", enabled when there are unsaved changes', () => {
    const saveButton = () =>
      [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Enregistrer'))!;
    expect(saveButton().disabled).toBe(true);
    expect(element.querySelector('.unsaved')).toBeNull();

    service.dirty.set(true);
    fixture.detectChanges();
    expect(element.querySelector('.unsaved')?.textContent).toContain('Modifications non enregistrées');
    saveButton().click();
    expect(service.save).toHaveBeenCalledTimes(1);
  });

  it('disables the key control when the browser cannot change it', () => {
    pitchSupported.set(false);
    fixture.detectChanges();
    expect(element.querySelector<HTMLInputElement>('.pitch input[type="range"]')!.disabled).toBe(true);
    expect(element.querySelector('.pitch-hint')?.textContent).toContain('ne permet pas');
  });
});
