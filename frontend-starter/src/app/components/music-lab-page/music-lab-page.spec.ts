import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { Track } from '../../shared/models/track.model';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { MusicLabPageComponent } from './music-lab-page';

const created = (id: string, title: string): Track => ({
  id,
  title,
  originalName: `${id}.wav`,
  mimeType: 'audio/wav',
  size: 2048,
  createdAt: '2026-11-30T08:00:00.000Z',
  sourceType: 'CREATED',
  accesId: { _id: 'p', accesName: 'privé' },
});
const emptyPage = (limit: number) => ({ items: [], page: 1, limit, total: 0, pages: 1 });

describe('MusicLabPageComponent', () => {
  let fixture: ComponentFixture<MusicLabPageComponent>;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;

  const create = (query: Record<string, string> = {}) => {
    TestBed.configureTestingModule({
      imports: [MusicLabPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AudioContextService, useValue: { unlock: () => undefined, playingSource: signal(null), pitchSupported: signal(true) } },
        ...(Object.keys(query).length
          ? [{ provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap(query)) } }]
          : []),
      ],
    });
    fixture = TestBed.createComponent(MusicLabPageComponent);
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    // Settings of the equalizer service (used by the players of the rest of the app): not the subject here.
    httpTesting.match((request) => request.url.includes('equalizer') || request.url.includes('audio-settings'));
  };
  const flushCreations = (items: Track[] = []) =>
    httpTesting
      .expectOne('/api/tracks?page=1&limit=6&source=CREATED')
      .flush({ ...emptyPage(6), items, total: items.length });
  const flushLibrary = () =>
    httpTesting
      .match((request) => request.url === '/api/tracks' && !request.params.has('source'))
      .forEach((request) => request.flush(emptyPage(20)));
  const cardTitles = () => [...element.querySelectorAll('.tool-card .tool-title')].map((t) => t.textContent?.trim());

  afterEach(() => httpTesting.verify());

  it('opens on three tool cards and "Mes créations", without equalizer nor key', async () => {
    create();
    flushCreations();
    fixture.detectChanges();

    expect(cardTitles()).toEqual(['Superposition', 'Découpage', 'Enregistrement']);
    expect(element.querySelectorAll('.tool-card .tool-icon')).toHaveLength(3);
    expect(element.querySelectorAll('.tool-card .tool-description')).toHaveLength(3);
    // No tool open yet.
    expect(element.querySelector('.workspace')).toBeNull();
    expect(element.querySelector('app-lab-mixer, app-lab-trimmer, app-lab-recorder')).toBeNull();
    // Equalizer and key are gone from the Music Lab.
    expect(element.querySelector('app-equalizer')).toBeNull();
    expect(element.textContent).not.toMatch(/Égaliseur|Tonalité/);
    expect(element.querySelector('#lab-creations')).not.toBeNull();
  });

  it('shows one tool at a time, and goes back to the cards', async () => {
    create();
    flushCreations();
    fixture.detectChanges();

    element.querySelector<HTMLButtonElement>('.tool-card[data-tool="decoupage"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    flushLibrary();
    fixture.detectChanges();
    expect(element.querySelector('#lab-workspace-title')?.textContent).toBe('Découpage');
    expect(element.querySelectorAll('app-lab-mixer, app-lab-trimmer, app-lab-recorder')).toHaveLength(1);
    expect(element.querySelector('app-lab-trimmer')).not.toBeNull();
    expect(element.querySelector('.tool-grid')).toBeNull();

    // Switch to another tool: still only one open.
    element.querySelector<HTMLButtonElement>('.switch[data-tool="enregistrement"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.querySelectorAll('app-lab-mixer, app-lab-trimmer, app-lab-recorder')).toHaveLength(1);
    expect(element.querySelector('app-lab-recorder')).not.toBeNull();
    expect(element.querySelector('.switch.active')?.textContent?.trim()).toBe('Enregistrement');

    element.querySelector<HTMLButtonElement>('.back')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(cardTitles()).toHaveLength(3);
    expect(element.querySelector('.workspace')).toBeNull();
    // "Mes créations" stayed there the whole time.
    expect(element.querySelector('#lab-creations')).not.toBeNull();
  });

  it('opens the tool given in the URL (?outil=superposition)', () => {
    create({ outil: 'superposition' });
    flushCreations();
    flushLibrary();
    fixture.detectChanges();
    expect(element.querySelector('#lab-workspace-title')?.textContent).toBe('Superposition');
    expect(element.querySelector('app-lab-mixer')).not.toBeNull();
  });

  it('lists only the CREATED tracks in "Mes créations", and reloads after a new creation', () => {
    create();
    flushCreations([created('c1', 'Mon découpage')]);
    fixture.detectChanges();
    const list = element.querySelector('#lab-creations .creations')!;
    expect([...list.querySelectorAll('.creation b')].map((b) => b.textContent)).toEqual(['Mon découpage']);
    expect(list.textContent).toContain('accès privé');
    expect(element.querySelector('.manage')?.getAttribute('href')).toBe('/tracks?source=CREATED');

    fixture.componentInstance.onSaved(created('c2', 'Ma superposition'));
    flushCreations([created('c2', 'Ma superposition'), created('c1', 'Mon découpage')]);
    fixture.detectChanges();
    expect(list.querySelectorAll('.creation')).toHaveLength(2);
  });
});
