import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Track } from '../../shared/models/track.model';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { LabService } from '../../shared/services/lab.service';
import { AudioData } from '../../shared/utils/audio-processing';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { LabMixerComponent } from './lab-mixer';

/** Stands for the real player (it needs the Web Audio API, absent from the test environment). */
@Component({ selector: 'app-track-player', template: '' })
class FakePlayerComponent {
  readonly src = input.required<string>();
  readonly label = input.required<string>();
  readonly listeningSettings = input(true);
}

const track = (id: string, title: string): Track =>
  ({ id, title, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1, createdAt: '' }) as Track;
const tone = (value: number, seconds: number): AudioData => ({ channels: [new Float32Array(seconds * 100).fill(value)], sampleRate: 100 });

describe('LabMixerComponent (superposition)', () => {
  let fixture: ComponentFixture<LabMixerComponent>;
  let component: LabMixerComponent;
  let saved: Subject<Track>;
  let lab: { library: ReturnType<typeof vi.fn>; decodeTrack: ReturnType<typeof vi.fn>; saveCreation: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mix');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    saved = new Subject<Track>();
    lab = {
      library: vi.fn(() => of([track('a', 'Intro'), track('b', 'Solo')])),
      decodeTrack: vi.fn(async (id: string) => (id === 'a' ? tone(0.2, 2) : tone(0.4, 1))),
      saveCreation: vi.fn(() => saved),
    };
    TestBed.configureTestingModule({
      imports: [LabMixerComponent],
      providers: [
        { provide: LabService, useValue: lab },
        // The real player is not needed here (no Web Audio API in the test environment).
        { provide: AudioContextService, useValue: { unlock: () => undefined, playingSource: signal(null), pitchSupported: signal(false) } },
      ],
    });
    TestBed.overrideComponent(LabMixerComponent, { remove: { imports: [TrackPlayerComponent] }, add: { imports: [FakePlayerComponent] } });
    fixture = TestBed.createComponent(LabMixerComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mixes the chosen tracks with their volume and start, then saves the real result as a creation', async () => {
    expect(component.library().map((t) => t.title)).toEqual(['Intro', 'Solo']);
    await component.addTrack('a');
    await component.addTrack('b');
    expect(component.ready()).toBe(true);

    const [, second] = component.layers();
    component.setGain(second.key, 50);
    component.setOffset(second.key, 1.5);
    // Intro lasts 2 s, Solo 1 s starting at 1.5 s: the result lasts 2.5 s.
    expect(component.totalDuration()).toBe(2.5);

    component.preview();
    vi.runAllTimers();
    const mix = component.result()!;
    expect(mix.channels).toHaveLength(2);
    expect(mix.channels[0].length).toBe(250);
    expect(mix.channels[0][0]).toBeCloseTo(0.2); // Intro alone
    expect(mix.channels[0][160]).toBeCloseTo(0.4); // Intro + Solo at 50 %
    expect(mix.channels[0][220]).toBeCloseTo(0.2); // Solo alone at 50 %
    expect(component.previewUrl()).toBe('blob:mix');
    // The preview plays the original sound: no equalizer nor key in the Music Lab.
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(FakePlayerComponent)).componentInstance.listeningSettings()).toBe(false);
    expect(component.defaultTitle()).toBe('Superposition de Intro + Solo');

    const emitted: Track[] = [];
    component.saved.subscribe((t) => emitted.push(t));
    component.saveMix('Ma superposition');
    expect(lab.saveCreation).toHaveBeenCalledWith(mix, 'Ma superposition', 'superposition');
    saved.next(track('c', 'Ma superposition'));
    expect(emitted.map((t) => t.id)).toEqual(['c']);
    expect(component.saveResult()?.ok).toBe(true);
  });

  it('asks to listen again after any change, and refuses a single track', async () => {
    await component.addTrack('a');
    expect(component.ready()).toBe(false);
    await component.addTrack('b');
    component.preview();
    vi.runAllTimers();
    expect(component.result()).not.toBeNull();
    component.setGain(component.layers()[0].key, 80);
    expect(component.result()).toBeNull();
    expect(component.previewUrl()).toBe('');
  });
});
