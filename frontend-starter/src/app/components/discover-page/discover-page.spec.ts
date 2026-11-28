import { provideHttpClient } from '@angular/common/http';
import { Component, input, output, signal } from '@angular/core';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveToPlaylistDialogComponent } from '../../shared/components/save-to-playlist-dialog/save-to-playlist-dialog';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { DiscoverPage, DiscoverSource, DiscoverTrack } from '../../shared/models/user.model';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { DiscoverPageComponent } from './discover-page';

/** Stands for the real player (no Web Audio API in tests): only its inputs and `ended` matter. */
@Component({ selector: 'app-track-player', template: '' })
class FakePlayerComponent {
  readonly src = input.required<string>();
  readonly label = input.required<string>();
  readonly ended = output<void>();
}

const track = (id: string, title: string, owner: string, accesName: DiscoverTrack['accesName'] = 'public'): DiscoverTrack => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 3 * 1024 * 1024,
  createdAt: '2026-11-28T08:00:00.000Z',
  accesName,
  categories: [],
  coverUrl: null,
  audioUrl: `/api/users/${owner}/tracks/${id}/audio`,
  owner: { id: owner, name: owner === 'u1' ? 'Clara' : 'Lucas' },
});

const page = (source: DiscoverSource, items: DiscoverTrack[], pageNumber = 1, total = items.length): DiscoverPage => ({
  source,
  items,
  page: pageNumber,
  limit: 10,
  total,
  pages: Math.max(1, Math.ceil(total / 10)),
});

describe('DiscoverPageComponent', () => {
  let fixture: ComponentFixture<DiscoverPageComponent>;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;

  const expectPage = (source: DiscoverSource, pageNumber = 1): TestRequest =>
    httpTesting.expectOne(
      (request) =>
        request.url === '/api/discover/tracks' &&
        request.params.get('source') === source &&
        request.params.get('page') === String(pageNumber) &&
        request.params.get('limit') === '10',
    );
  const titles = () => [...element.querySelectorAll('.track-text b')].map((b) => b.textContent);
  const tab = (label: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.includes(label))!;

  beforeEach(() => {
    let objectUrls = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++objectUrls}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [DiscoverPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AudioContextService, useValue: { unlock: () => undefined, playingSource: signal(null) } },
      ],
    });
    TestBed.overrideComponent(DiscoverPageComponent, {
      remove: { imports: [TrackPlayerComponent] },
      add: { imports: [FakePlayerComponent] },
    });
    fixture = TestBed.createComponent(DiscoverPageComponent);
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    httpTesting.verify();
    vi.restoreAllMocks();
  });

  it('shows the public tracks with their author, newest first as sent by the server, page by page', () => {
    expectPage('public').flush(page('public', [track('t2', 'Funk', 'u2'), track('t1', 'Blues', 'u1')], 1, 12));
    fixture.detectChanges();
    expect(tab('Musiques publiques').getAttribute('aria-selected')).toBe('true');
    expect(titles()).toEqual(['Funk', 'Blues']);
    const authors = [...element.querySelectorAll<HTMLAnchorElement>('.author a')];
    expect(authors.map((a) => a.textContent?.trim())).toEqual(['Lucas', 'Clara']);
    expect(authors[1].getAttribute('href')).toBe('/users/u1');

    fixture.componentInstance.pageChanged({ pageIndex: 1, previousPageIndex: 0, pageSize: 10, length: 12 });
    expectPage('public', 2).flush(page('public', [track('t0', 'Rock', 'u1')], 2, 12));
    fixture.detectChanges();
    expect(titles()).toEqual(['Rock']);
  });

  it('switches to the friends tab from the first page', () => {
    expectPage('public').flush(page('public', [track('t1', 'Blues', 'u1')], 1, 1));
    fixture.detectChanges();
    tab('Musiques de mes amis').click();
    expectPage('friends').flush(page('friends', [track('t3', 'Lo-fi chill', 'u1', 'friendly')]));
    fixture.detectChanges();
    expect(tab('Musiques de mes amis').getAttribute('aria-selected')).toBe('true');
    expect(titles()).toEqual(['Lo-fi chill']);
    expect(element.querySelector('.badge.access.friendly')?.textContent).toContain('Amis');
  });

  it('plays a track through its owner URL and keeps playing when the tab changes', () => {
    expectPage('public').flush(page('public', [track('t1', 'Blues', 'u1')]));
    fixture.detectChanges();
    element.querySelector<HTMLButtonElement>('[aria-label="Lire Blues de Clara"]')!.click();
    httpTesting.expectOne('/api/users/u1/tracks/t1/audio').flush(new Blob(['a'], { type: 'audio/mpeg' }));
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(FakePlayerComponent)).componentInstance.src()).toBe('blob:1');
    expect(element.querySelector('.now-text small')?.textContent).toContain('Clara');

    tab('Musiques de mes amis').click();
    expectPage('friends').flush(page('friends', []));
    fixture.detectChanges();
    expect(element.querySelector('app-track-player')).not.toBeNull();
    expect(element.querySelector('.empty')?.textContent).toContain('Vos amis ne partagent aucune musique');
  });

  it('opens the "Enregistrer dans…" pop-up for a track', () => {
    expectPage('public').flush(page('public', [track('t1', 'Blues', 'u1')]));
    fixture.detectChanges();
    const open = vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({} as never);
    element.querySelector<HTMLButtonElement>('[aria-label="Enregistrer Blues dans une playlist"]')!.click();
    expect(open).toHaveBeenCalledWith(
      SaveToPlaylistDialogComponent,
      expect.objectContaining({ data: { track: { id: 't1', title: 'Blues' } } }),
    );
  });
});
