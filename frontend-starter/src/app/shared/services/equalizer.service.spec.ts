import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AUDIO_SETTINGS, EqualizerPreset, FALLBACK_PRESETS } from '../models/audio-settings.model';
import { AuthService } from './auth.service';
import { EqualizerService } from './equalizer.service';

const SETTINGS_URL = '/api/users/me/audio-settings';
const PRESETS_URL = '/api/equalizer-presets';
const NORMAL: EqualizerPreset = { slug: 'flat', label: 'Normal', bands: Array(10).fill(0) };
const ROCK: EqualizerPreset = { slug: 'rock', label: 'Rock', bands: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5] };

describe('EqualizerService', () => {
  let service: EqualizerService;
  let httpTesting: HttpTestingController;
  const isAuthenticated = signal(true);

  /** Answers the two requests sent at sign-in: the moods, then the user's settings. */
  const flushStart = (settings: object = DEFAULT_AUDIO_SETTINGS, presets: EqualizerPreset[] = [NORMAL, ROCK]) => {
    httpTesting.expectOne(PRESETS_URL).flush(presets);
    httpTesting.expectOne({ method: 'GET', url: SETTINGS_URL }).flush(settings);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    isAuthenticated.set(true);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isAuthenticated } },
      ],
    });
    service = TestBed.inject(EqualizerService);
    httpTesting = TestBed.inject(HttpTestingController);
    TestBed.tick();
  });

  afterEach(() => {
    httpTesting.verify();
    vi.useRealTimers();
  });

  it('loads the moods from MongoDB and the settings saved for the signed-in user', () => {
    expect(service.presets()).toEqual(FALLBACK_PRESETS);
    flushStart({ preset: 'rock', bands: [...ROCK.bands], pitch: 0, updatedAt: '2026-11-28' });
    expect(service.presets().map((preset) => preset.label)).toEqual(['Normal', 'Rock']);
    expect(service.settings().preset).toBe('rock');
    expect(service.settings().bands).toEqual([...ROCK.bands]);
    // Cached for an instant start next time.
    expect(JSON.parse(localStorage.getItem('gpc_equalizer')!).preset).toBe('rock');
  });

  it('keeps "Normal" from the code when the moods collection is empty', () => {
    flushStart(DEFAULT_AUDIO_SETTINGS, []);
    expect(service.presets()).toEqual(FALLBACK_PRESETS);
  });

  it('applies changes live without any request, then saves once on "Enregistrer"', () => {
    flushStart();
    expect(service.dirty()).toBe(false);
    service.setBand(0, 3);
    service.setBand(0, 5);
    service.setBand(9, -20); // clamped to the -12 dB limit
    service.setPitch(2);
    expect(service.settings()).toEqual({ preset: 'custom', bands: [5, 0, 0, 0, 0, 0, 0, 0, 0, -12], pitch: 2 });
    expect(service.dirty()).toBe(true);
    // Nothing sent while adjusting, even after a while, and the cache still holds the saved settings.
    vi.advanceTimersByTime(5000);
    httpTesting.expectNone({ method: 'PUT', url: SETTINGS_URL });
    expect(localStorage.getItem('gpc_equalizer')).toContain('"preset":"flat"');

    service.save();
    service.save(); // a second click while saving sends nothing more
    const save = httpTesting.expectOne({ method: 'PUT', url: SETTINGS_URL });
    expect(save.request.body).toEqual({ preset: 'custom', bands: [5, 0, 0, 0, 0, 0, 0, 0, 0, -12], pitch: 2 });
    save.flush(save.request.body);
    expect(service.saveState()).toBe('saved');
    expect(service.dirty()).toBe(false);
    expect(JSON.parse(localStorage.getItem('gpc_equalizer')!).pitch).toBe(2);

    // Already saved: clicking again sends nothing.
    service.save();
    httpTesting.expectNone({ method: 'PUT', url: SETTINGS_URL });
  });

  it('goes back to the default sound, which is stored when the user saves', () => {
    flushStart({ preset: 'rock', bands: [...ROCK.bands], pitch: 3 });
    service.reset();
    expect(service.settings()).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(service.dirty()).toBe(true);
    service.save();
    const save = httpTesting.expectOne({ method: 'PUT', url: SETTINGS_URL });
    expect(save.request.body).toEqual({ preset: 'flat', bands: Array(10).fill(0), pitch: 0 });
    save.flush(save.request.body);
    expect(service.dirty()).toBe(false);
  });

  it('keeps the key when a mood is applied', () => {
    // Settings saved before the key control existed have no pitch: original key.
    flushStart({ preset: 'flat', bands: Array(10).fill(0) });
    expect(service.settings().pitch).toBe(0);
    service.setPitch(2.6);
    service.setPitch(20); // clamped to +12
    service.setPitch(-2);
    service.applyPreset(ROCK);
    expect(service.settings()).toEqual({ preset: 'rock', bands: [...ROCK.bands], pitch: -2 });
  });

  it('saves a mood disabled in the database since it was chosen as custom (the server would refuse it)', () => {
    flushStart({ preset: 'horror', bands: [6, 5, 3, 0, -2, -4, -2, 1, 3, -2], pitch: 0 });
    expect(service.isCustom('horror')).toBe(true);
    service.setPitch(1);
    service.save();
    const save = httpTesting.expectOne({ method: 'PUT', url: SETTINGS_URL });
    // The sound is unchanged: only the mood name becomes "custom".
    expect(save.request.body).toEqual({ preset: 'custom', bands: [6, 5, 3, 0, -2, -4, -2, 1, 3, -2], pitch: 1 });
    save.flush(save.request.body);
    expect(service.settings().preset).toBe('custom');
    expect(service.dirty()).toBe(false);
  });

  it('shows an error state when the save fails, and keeps the sound and the unsaved changes', () => {
    flushStart();
    service.applyPreset(ROCK);
    service.save();
    httpTesting.expectOne({ method: 'PUT', url: SETTINGS_URL }).flush({ message: 'Erreur' }, { status: 500, statusText: 'Error' });
    expect(service.saveState()).toBe('error');
    expect(service.settings().preset).toBe('rock');
    expect(service.dirty()).toBe(true);
  });

  it('forgets the settings on logout, so the next user starts with the default sound', () => {
    flushStart({ preset: 'rock', bands: [...ROCK.bands] });
    isAuthenticated.set(false);
    TestBed.tick();
    expect(service.settings()).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(service.presets()).toEqual(FALLBACK_PRESETS);
    expect(localStorage.getItem('gpc_equalizer')).toBeNull();
  });
});
