import { provideHttpClient } from '@angular/common/http';
import { Component, input, output, signal } from '@angular/core';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveToPlaylistDialogComponent } from '../../shared/components/save-to-playlist-dialog/save-to-playlist-dialog';
import { TrackPlayerComponent } from '../../shared/components/track-player/track-player';
import { SharedTrack, UserTracksPage } from '../../shared/models/user.model';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { UserTracksPageComponent } from './user-tracks-page';

/** Stands for the real player (no Web Audio API in tests): only its inputs and `ended` matter. */
@Component({ selector: 'app-track-player', template: '' })
class FakePlayerComponent {
  readonly src = input.required<string>();
  readonly label = input.required<string>();
  readonly ended = output<void>();
}

const track = (id: string, title: string, accesName: SharedTrack['accesName'] = 'public'): SharedTrack => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 2 * 1024 * 1024,
  createdAt: '2026-11-25T08:00:00.000Z',
  accesName,
  categories: [],
  coverUrl: null,
  audioUrl: `/api/users/u1/tracks/${id}/audio`,
});

const page = (
  items: SharedTrack[],
  pageNumber = 1,
  total = items.length,
  isFriend = true,
  limit = 5,
): UserTracksPage => ({
  user: { id: 'u1', name: 'Clara', isFriend },
  items,
  page: pageNumber,
  limit,
  total,
  pages: Math.max(1, Math.ceil(total / limit)),
});

describe('UserTracksPageComponent', () => {
  let fixture: ComponentFixture<UserTracksPageComponent>;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;

  const expectList = (pageNumber: number, limit = 5): TestRequest =>
    httpTesting.expectOne(
      (request) =>
        request.url === '/api/users/u1/tracks' &&
        request.params.get('page') === String(pageNumber) &&
        request.params.get('limit') === String(limit),
    );
  const titles = () => [...element.querySelectorAll('.track-text b')].map((b) => b.textContent);
  const eyebrow = () => element.querySelector('.eyebrow')?.textContent ?? '';

  beforeEach(() => {
    let objectUrls = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++objectUrls}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      imports: [UserTracksPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AudioContextService, useValue: { unlock: () => undefined, playingSource: signal(null) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'u1' })) } },
      ],
    });
    TestBed.overrideComponent(UserTracksPageComponent, {
      remove: { imports: [TrackPlayerComponent] },
      add: { imports: [FakePlayerComponent] },
    });
    fixture = TestBed.createComponent(UserTracksPageComponent);
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    httpTesting.verify();
    vi.restoreAllMocks();
  });

  it('loads the visible tracks of a friend page by page from the server', () => {
    expectList(1).flush(page([track('t1', 'Blues en La'), track('t2', 'Funk', 'friendly')], 1, 7));
    fixture.detectChanges();
    expect(element.querySelector('h1')?.textContent).toContain('Clara');
    expect(eyebrow()).toContain('AMI');
    expect(titles()).toEqual(['Blues en La', 'Funk']);
    expect(element.querySelector('.badge.access.friendly')?.textContent).toContain('Amis');

    fixture.componentInstance.pageChanged({ pageIndex: 1, previousPageIndex: 0, pageSize: 5, length: 7 });
    expectList(2).flush(page([track('t6', 'Rock')], 2, 7));
    fixture.detectChanges();
    expect(titles()).toEqual(['Rock']);
  });

  it('tells a non-friend that only the public tracks are shown', () => {
    expectList(1).flush(page([track('t1', 'Blues en La')], 1, 1, false));
    fixture.detectChanges();
    expect(eyebrow()).toContain('MUSIQUES PUBLIQUES');
    expect(eyebrow()).not.toContain('AMI');
    expect(element.textContent).toContain('devenez amis');
  });

  it('plays a track with the player through the owner-scoped audio URL, then the next one', () => {
    expectList(1).flush(page([track('t1', 'Blues en La'), track('t2', 'Funk')]));
    fixture.detectChanges();

    element.querySelector<HTMLButtonElement>('[aria-label="Lire Blues en La"]')!.click();
    httpTesting.expectOne('/api/users/u1/tracks/t1/audio').flush(new Blob(['a'], { type: 'audio/mpeg' }));
    fixture.detectChanges();
    const player = fixture.debugElement.query(By.directive(FakePlayerComponent));
    expect(player.componentInstance.src()).toBe('blob:1');
    expect(element.querySelector('.now-text b')?.textContent).toBe('Blues en La');

    // End of the track: the next one of the page starts, and the previous Blob is freed.
    (player.componentInstance as FakePlayerComponent).ended.emit();
    httpTesting.expectOne('/api/users/u1/tracks/t2/audio').flush(new Blob(['b'], { type: 'audio/mpeg' }));
    fixture.detectChanges();
    expect(element.querySelector('.now-text b')?.textContent).toBe('Funk');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });

  it('opens the "Enregistrer dans…" pop-up for the chosen track', () => {
    expectList(1).flush(page([track('t1', 'Blues en La'), track('t2', 'Funk')]));
    fixture.detectChanges();
    const open = vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({} as never);
    element.querySelector<HTMLButtonElement>('[aria-label="Enregistrer Funk dans une playlist"]')!.click();
    expect(open).toHaveBeenCalledWith(
      SaveToPlaylistDialogComponent,
      expect.objectContaining({ data: { track: { id: 't2', title: 'Funk' } } }),
    );
  });

  it('shows a clear message when the user does not exist', () => {
    expectList(1).flush({ message: 'Utilisateur inconnu' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('n’existe pas ou plus');
    expect(element.querySelector('app-track-player')).toBeNull();
  });
});
