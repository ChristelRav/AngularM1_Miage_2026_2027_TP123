import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Playlist } from '../../models/playlist.model';
import { PlaylistActionsService } from '../../services/playlist-actions.service';
import { SaveToPlaylistDialogComponent } from './save-to-playlist-dialog';

const playlist = (id: string, name: string, trackIds: string[]): Playlist => ({
  id,
  name,
  owner: { id: 'me', name: 'Demo' },
  isOwner: true,
  trackIds,
  trackCount: trackIds.length,
  covers: [],
  createdAt: '2026-11-28T08:00:00.000Z',
  updatedAt: '2026-11-28T08:00:00.000Z',
});

describe('SaveToPlaylistDialogComponent', () => {
  let fixture: ComponentFixture<SaveToPlaylistDialogComponent>;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;
  const notify = vi.fn();

  const boxes = () => [...element.querySelectorAll<HTMLInputElement>('.playlist input[type="checkbox"]')];
  const names = () => [...element.querySelectorAll('.playlist .name')].map((n) => n.textContent?.trim());

  beforeEach(() => {
    notify.mockClear();
    TestBed.configureTestingModule({
      imports: [SaveToPlaylistDialogComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { track: { id: 't1', title: 'Karano kokoro' } } },
        { provide: PlaylistActionsService, useValue: { notify } },
      ],
    });
    fixture = TestBed.createComponent(SaveToPlaylistDialogComponent);
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
    httpTesting.expectOne('/api/playlists').flush([playlist('p1', 'Favoris', ['t1']), playlist('p2', 'Répétition', [])]);
    fixture.detectChanges();
  });

  afterEach(() => httpTesting.verify());

  it('lists the user’s playlists, checked when the track is already in them', () => {
    expect(element.querySelector('h2')?.textContent).toContain('Enregistrer dans');
    expect(names()).toEqual(['Favoris', 'Répétition']);
    expect(boxes().map((box) => box.checked)).toEqual([true, false]);
  });

  it('adds the track when a playlist is checked, and removes it when unchecked', () => {
    boxes()[1].click();
    const add = httpTesting.expectOne('/api/playlists/p2/tracks');
    expect(add.request.method).toBe('POST');
    expect(add.request.body).toEqual({ trackId: 't1' });
    fixture.detectChanges();
    expect(boxes()[1].disabled).toBe(true); // no double request meanwhile
    expect(boxes()[1].checked).toBe(false); // ticked only once the server confirms
    add.flush(playlist('p2', 'Répétition', ['t1']));
    fixture.detectChanges();
    expect(boxes().map((box) => box.checked)).toEqual([true, true]);
    expect(notify).toHaveBeenCalledWith('« Karano kokoro » enregistrée dans « Répétition ».', false);

    boxes()[0].click();
    const remove = httpTesting.expectOne('/api/playlists/p1/tracks/t1');
    expect(remove.request.method).toBe('DELETE');
    remove.flush(null);
    fixture.detectChanges();
    expect(boxes().map((box) => box.checked)).toEqual([false, true]);
  });

  it('creates a playlist from the pop-up and saves the track into it', () => {
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Nouvelle playlist'))!.click();
    fixture.detectChanges();
    const input = element.querySelector<HTMLInputElement>('#new-playlist-name')!;
    input.value = '  Découvertes  ';
    input.dispatchEvent(new Event('input'));
    element.querySelector<HTMLFormElement>('form.create')!.dispatchEvent(new Event('submit'));

    const create = httpTesting.expectOne({ method: 'POST', url: '/api/playlists' });
    expect(create.request.body).toEqual({ name: 'Découvertes' });
    create.flush(playlist('p3', 'Découvertes', []));
    httpTesting.expectOne('/api/playlists/p3/tracks').flush(playlist('p3', 'Découvertes', ['t1']));
    fixture.detectChanges();

    expect(names()).toEqual(['Découvertes', 'Favoris', 'Répétition']);
    expect(boxes()[0].checked).toBe(true);
    expect(element.querySelector('form.create')).toBeNull();
  });

  it('shows the server message and keeps the box unchecked when the track cannot be added', () => {
    boxes()[1].click();
    httpTesting
      .expectOne('/api/playlists/p2/tracks')
      .flush({ message: 'Musique inconnue' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(notify).toHaveBeenCalledWith('Musique inconnue', true);
    expect(boxes()[1].checked).toBe(false);
    expect(boxes()[1].disabled).toBe(false);
  });
});
