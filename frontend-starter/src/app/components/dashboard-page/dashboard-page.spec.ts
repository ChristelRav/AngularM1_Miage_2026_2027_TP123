import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Category } from '../../shared/models/category.model';
import { Track } from '../../shared/models/track.model';
import { TrackStats } from '../../shared/models/track-stats.model';
import { DashboardPageComponent } from './dashboard-page';

const ROCK = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const JAZZ = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const CALM = 'cccccccccccccccccccccccc';

describe('DashboardPageComponent', () => {
  let fixture: ComponentFixture<DashboardPageComponent>;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;

  const track = (id: string, title: string, coverUrl: string | null = null): Track => ({
    id,
    title,
    originalName: `${id}.mp3`,
    mimeType: 'audio/mpeg',
    size: 1024,
    createdAt: '2026-11-24T08:00:00.000Z',
    coverUrl,
    accesId: { _id: 'a1', accesName: 'public' },
  });

  const category = (_id: string, name: string, type: Category['type'] = 'GENRE'): Category => ({
    _id,
    name,
    slug: name.toLowerCase(),
    type,
    parentId: null,
    description: '',
    image: { url: '', alt: '' },
    isActive: true,
  });
  const CATEGORIES = [category(ROCK, 'Rock'), category(JAZZ, 'Jazz'), category(CALM, 'Calme', 'MOOD')];

  const stats = (partial: Partial<TrackStats>): TrackStats => ({
    categoryIds: [],
    total: 0,
    imported: 0,
    created: 0,
    playlists: 0,
    byCategory: [],
    ...partial,
  });
  const GLOBAL = stats({
    total: 7,
    imported: 5,
    created: 2,
    playlists: 2,
    byCategory: [
      { categoryId: ROCK, name: 'Rock', type: 'GENRE', count: 3 },
      { categoryId: JAZZ, name: 'Jazz', type: 'GENRE', count: 2 },
    ],
  });
  const page = (items: Track[], total = items.length) => ({ items, page: 1, limit: 4, total, pages: 1 });

  /** Requests to /api/tracks/stats and /api/tracks, whatever the order of their parameters. */
  const statsRequest = (categoryIds: string[] = []): TestRequest =>
    httpTesting.expectOne(
      (req) => req.url === '/api/tracks/stats' && same(req.params.getAll('categoryIds') ?? [], categoryIds),
    );
  const recentRequest = (categoryIds: string[] = []): TestRequest =>
    httpTesting.expectOne(
      (req) =>
        req.url === '/api/tracks' &&
        req.params.get('page') === '1' &&
        req.params.get('limit') === '4' &&
        !req.params.has('source') &&
        same(req.params.getAll('categoryIds') ?? [], categoryIds),
    );
  const option = (name: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('.option')].find((o) => o.querySelector('.option-name')?.textContent === name)!;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

  const statValues = () =>
    [...element.querySelectorAll('.stat')].map((stat) => [
      stat.querySelector('.stat-label')?.textContent,
      stat.querySelector('.stat-value, .stat-soon')?.textContent?.replace(/\s+/g, ' ').trim(),
    ]);

  function create(): void {
    fixture = TestBed.createComponent(DashboardPageComponent);
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
  }

  /** Loads the global view: categories, stats and latest tracks. */
  function loadGlobal(items: Track[] = [track('t1', 'Only Love'), track('t2', 'Ocean eyes')]): void {
    httpTesting.expectOne('/api/categories').flush(CATEGORIES);
    statsRequest().flush(GLOBAL);
    recentRequest().flush(page(items, 7));
    fixture.detectChanges();
  }

  beforeEach(() => {
    // The test environment cannot turn a Blob into an object URL.
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:cover');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [DashboardPageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
  });

  afterEach(() => {
    httpTesting.verify();
    vi.restoreAllMocks();
  });

  it('shows the real counts and the latest tracks without filter (unchanged global view)', () => {
    create();
    httpTesting.expectOne('/api/categories').flush(CATEGORIES);
    statsRequest().flush(GLOBAL);
    recentRequest().flush(page([track('t1', 'Only Love', '/api/tracks/t1/cover'), track('t2', 'Ocean eyes')], 7));
    httpTesting.expectOne('/api/tracks/t1/cover').flush(new Blob(['x'], { type: 'image/png' }));
    fixture.detectChanges();

    expect(statValues()).toEqual([
      ['Musiques importées', '5'],
      ['Playlists', '2'],
      ['Musiques enregistrées', '2'],
    ]);
    expect(element.querySelector('.stat-global')).toBeNull();
    const created = [...element.querySelectorAll<HTMLAnchorElement>('a.stat')].find((a) => a.textContent?.includes('enregistrées'));
    expect(created?.getAttribute('href')).toBe('/tracks?source=CREATED');

    const recent = [...element.querySelectorAll('.recent')];
    expect(recent.map((item) => item.querySelector('.recent-title')?.textContent)).toEqual(['Only Love', 'Ocean eyes']);
    expect(recent[0].querySelector('.thumb > img')).not.toBeNull();
    expect(recent[1].querySelector('.thumb > .thumb-placeholder')).not.toBeNull();
    expect(element.querySelector('.activity')?.textContent).toContain('accès public');

    expect(element.querySelector('.trigger')?.textContent).toContain('Toutes les catégories');
    expect(element.querySelector('.chips')).toBeNull();
    expect([...element.querySelectorAll('.bar-row .bar-name')].map((bar) => bar.textContent)).toEqual(['Rock', 'Jazz']);
  });

  it('filters on several categories, shows chips, then removes one and resets, without page reload', async () => {
    create();
    loadGlobal();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    // Open the dropdown: categories with the user's track counts; Calme (0 tracks) is listed after.
    element.querySelector<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    const options = [...element.querySelectorAll<HTMLButtonElement>('.option')];
    expect(options.map((o) => o.querySelector('.option-name')?.textContent)).toEqual(['Toutes les catégories', 'Jazz', 'Rock', 'Calme']);
    expect(options.map((o) => o.querySelector('.option-count')?.textContent ?? '')).toEqual(['', '2', '3', '0']);
    expect(options[0].getAttribute('aria-checked')).toBe('true');

    // Rock: one request for the stats, one for the latest tracks, with the filter.
    option('Rock').click();
    fixture.detectChanges();
    statsRequest([ROCK]).flush(stats({ categoryIds: [ROCK], total: 3, imported: 1, created: 2, playlists: 1, byCategory: [GLOBAL.byCategory[0]] }));
    recentRequest([ROCK]).flush(page([track('t1', 'Only Love')], 3));
    fixture.detectChanges();
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { categories: ROCK }, replaceUrl: true }));

    // Rock + Jazz: the track in both categories is counted once by the server (4, not 5).
    option('Jazz').click();
    fixture.detectChanges();
    statsRequest([ROCK, JAZZ]).flush(stats({ categoryIds: [ROCK, JAZZ], total: 4, imported: 2, created: 2, playlists: 1, byCategory: GLOBAL.byCategory }));
    recentRequest([ROCK, JAZZ]).flush(page([track('t1', 'Only Love'), track('t3', 'Blue')], 4));
    fixture.detectChanges();

    expect(statValues()).toEqual([
      ['Musiques importées', '2 sur 5'],
      ['Playlists', '1 sur 2'],
      ['Musiques enregistrées', '2 sur 2'],
    ]);
    expect(element.querySelector('.trigger')?.textContent).toContain('2 catégories');
    expect([...element.querySelectorAll('.chip span')].map((chip) => chip.textContent)).toEqual(['Rock', 'Jazz']);
    expect(element.querySelector('.filter-summary')?.textContent).toContain('4');
    expect(element.querySelector('.breakdown-card')?.textContent).toContain('4 musiques distinctes');
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { categories: `${ROCK},${JAZZ}` } }));

    // Remove Rock with its chip.
    element.querySelector<HTMLButtonElement>('.chip-remove[aria-label="Retirer Rock"]')!.click();
    fixture.detectChanges();
    statsRequest([JAZZ]).flush(stats({ categoryIds: [JAZZ], total: 2, imported: 2, playlists: 0, byCategory: [GLOBAL.byCategory[1]] }));
    recentRequest([JAZZ]).flush(page([track('t3', 'Blue')], 2));
    fixture.detectChanges();
    expect([...element.querySelectorAll('.chip span')].map((chip) => chip.textContent)).toEqual(['Jazz']);

    // Reset: back to the global view.
    element.querySelector<HTMLButtonElement>('.reset')!.click();
    fixture.detectChanges();
    statsRequest().flush(GLOBAL);
    recentRequest().flush(page([track('t1', 'Only Love')], 7));
    fixture.detectChanges();
    expect(element.querySelector('.chips')).toBeNull();
    expect(statValues()[0]).toEqual(['Musiques importées', '5']);
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { categories: null } }));
  });

  it('only keeps the answer of the last filter when the user changes it quickly', () => {
    create();
    loadGlobal();
    element.querySelector<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    option('Rock').click();
    const firstStats = statsRequest([ROCK]);
    const firstRecent = recentRequest([ROCK]);
    option('Jazz').click();
    expect(firstStats.cancelled).toBe(true);
    expect(firstRecent.cancelled).toBe(true);
    statsRequest([ROCK, JAZZ]).flush(stats({ total: 4, imported: 2, created: 2, playlists: 1 }));
    recentRequest([ROCK, JAZZ]).flush(page([]));
    fixture.detectChanges();
    expect(statValues()[0][1]).toBe('2 sur 5');
  });

  it('a click on a category bar filters the dashboard on it', () => {
    create();
    loadGlobal();
    element.querySelector<HTMLButtonElement>('button.bar-row')!.click();
    statsRequest([ROCK]).flush(stats({ categoryIds: [ROCK], total: 0 }));
    recentRequest([ROCK]).flush(page([]));
    fixture.detectChanges();
    expect([...element.querySelectorAll('.chip span')].map((chip) => chip.textContent)).toEqual(['Rock']);
    expect(element.querySelector('.empty')?.textContent).toContain('Aucune musique dans cette catégorie');
  });

  it('restores the filter from the URL and drops unknown or invalid ids', async () => {
    await TestBed.inject(Router).navigateByUrl(`/?categories=${ROCK},${'d'.repeat(24)},pas-un-id`);
    create();
    // Global numbers (dropdown counts) are loaded apart, then the filtered view.
    statsRequest([ROCK, 'd'.repeat(24)]).flush(stats({}));
    recentRequest([ROCK, 'd'.repeat(24)]).flush(page([]));
    // The unknown category is dropped once the categories are known: reload with Rock only.
    httpTesting.expectOne('/api/categories').flush(CATEGORIES);
    statsRequest([ROCK]).flush(stats({ categoryIds: [ROCK], total: 3, imported: 1, created: 2, playlists: 1 }));
    recentRequest([ROCK]).flush(page([]));
    statsRequest().flush(GLOBAL);
    fixture.detectChanges();
    expect([...element.querySelectorAll('.chip span')].map((chip) => chip.textContent)).toEqual(['Rock']);
    expect(statValues()[0]).toEqual(['Musiques importées', '1 sur 5']);
  });

  it('shows an error with a retry button when the API fails', () => {
    create();
    httpTesting.expectOne('/api/categories').flush(CATEGORIES);
    statsRequest().flush({ message: 'Erreur' }, { status: 500, statusText: 'Error' });
    recentRequest().flush({ message: 'Erreur' }, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')).not.toBeNull();

    element.querySelector<HTMLButtonElement>('.retry')?.click();
    statsRequest().flush(stats({}));
    recentRequest().flush(page([]));
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.querySelector('.empty')?.textContent).toContain('Aucune musique');
  });
});
