import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BatchImportComponent } from './batch-import';

describe('BatchImportComponent', () => {
  let fixture: ComponentFixture<BatchImportComponent>;
  let component: BatchImportComponent;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;
  let imported: number[];

  const TITLES = ['Bohemian Rhapsody', 'Hotel California', 'Nothing Else Matters', 'Stairway to Heaven', "Sweet Child O' Mine"];
  const audio = new File([new Uint8Array(64)], 'backing_tracks.mp3', { type: 'audio/mpeg' });

  /** Simulates a selection in a file input (the browser sets `files`, the component reads it). */
  const choose = (selector: string, files: File[]) => {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    return { target: input } as unknown as Event;
  };
  const chooseTxt = (text: string, name = 'titres.txt', type = 'text/plain') =>
    component.chooseTxt(choose('input[accept^=".txt"]', [new File([text], name, { type })]));
  const chooseAudio = (file = audio) => component.chooseAudio(choose('input[accept^=".mp3"]', [file]));
  const importButton = () =>
    [...element.querySelectorAll<HTMLButtonElement>('.recap-actions button')].find((b) => !b.classList.contains('btn-ghost'));
  const previewTitles = () => [...element.querySelectorAll('.titles .title-text')].map((b) => b.textContent);
  const batchRequest = () => httpTesting.expectOne((request) => request.url === '/api/tracks/batch');
  const flushCreated = (request: TestRequest) =>
    request.flush({
      items: (request.request.body as FormData).getAll('titles').map((title, i) => ({ id: `t${i}`, title })),
    });

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [BatchImportComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(BatchImportComponent);
    component = fixture.componentInstance;
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
    imported = [];
    component.imported.subscribe((count) => imported.push(count));
    fixture.detectChanges();
    await chooseTxt(TITLES.join('\n'));
    fixture.detectChanges();
  });

  afterEach(() => httpTesting.verify());

  it('previews every title, then shows that the same audio file is used for all of them', () => {
    expect(element.textContent).toContain('5 titres lus dans « titres.txt »');
    expect(previewTitles()).toEqual(TITLES);
    expect(element.querySelector('.shared-file')?.textContent).toContain('Choisissez le fichier audio');
    expect(importButton()?.disabled).toBe(true);

    chooseAudio();
    fixture.detectChanges();
    expect(element.querySelector('.shared-file')?.textContent).toContain('« backing_tracks.mp3 » sera utilisé pour chacun');
    expect([...element.querySelectorAll('.title-file')].map((span) => span.textContent?.trim())).toEqual(
      Array(5).fill('backing_tracks.mp3'),
    );
    expect(element.querySelector('.recap-line')?.textContent?.replace(/\s+/g, ' ')).toContain(
      '5 morceaux seront créés avec un seul fichier audio partagé',
    );
    expect(importButton()?.textContent).toContain('Importer 5 morceaux');
  });

  it('sends ONE request with the audio file once and every title', () => {
    chooseAudio();
    fixture.detectChanges();
    importButton()!.click();
    const request = batchRequest();
    const body = request.request.body as FormData;
    expect(request.request.method).toBe('POST');
    expect(body.getAll('audio')).toHaveLength(1);
    expect((body.get('audio') as File).name).toBe('backing_tracks.mp3');
    expect(body.getAll('titles')).toEqual(TITLES);
    flushCreated(request);
    fixture.detectChanges();

    expect(imported).toEqual([5]);
    expect(element.querySelector('.success-line')?.textContent).toContain('5 morceaux ajoutés');
    expect(element.querySelectorAll('.badge.done')).toHaveLength(5);
    // Done: no import button any more, so the same list cannot be imported twice by accident.
    expect(importButton()).toBeUndefined();
    expect(element.querySelector('.recap-actions button')?.textContent?.trim()).toBe('Nouvel import');
  });

  it('lets the user leave a title out, and put every title back', () => {
    chooseAudio();
    component.removeTitle('Hotel California');
    fixture.detectChanges();
    expect(previewTitles()).toHaveLength(4);
    expect(importButton()?.textContent).toContain('Importer 4 morceaux');
    component.restoreTitles();
    fixture.detectChanges();
    expect(previewTitles()).toEqual(TITLES);
  });

  it('shows the server error, creates nothing, and lets the user retry the same import', () => {
    chooseAudio();
    fixture.detectChanges();
    importButton()!.click();
    batchRequest().flush({ message: 'Format audio non accepté' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Format refusé par le serveur');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Aucun morceau n’a été créé');
    expect(imported).toEqual([]);

    expect(importButton()?.textContent).toContain('Réessayer : 5 morceaux');
    importButton()!.click();
    flushCreated(batchRequest());
    fixture.detectChanges();
    expect(imported).toEqual([5]);
  });

  it('is unfolded by default, and folds / unfolds from the chevron without losing the selection', () => {
    chooseAudio();
    fixture.detectChanges();
    const toggle = element.querySelector<HTMLButtonElement>('.toggle')!;
    const content = element.querySelector<HTMLElement>('#batch-import-content')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(content.classList).toContain('open');
    expect(content.hasAttribute('inert')).toBe(false);

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Afficher l’import par liste');
    expect(content.classList).not.toContain('open');
    expect(content.hasAttribute('inert')).toBe(true);
    // The title stays visible to unfold it again.
    expect(element.querySelector('h2')?.textContent).toBe('Importation Test');

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(previewTitles()).toEqual(TITLES);
    expect(importButton()?.textContent).toContain('Importer 5 morceaux');
  });

  it('refuses a wrong TXT file and a wrong audio file before sending anything', async () => {
    await chooseTxt('x', 'titres.pdf', 'application/pdf');
    chooseAudio(new File(['x'], 'cover.png', { type: 'image/png' }));
    fixture.detectChanges();
    const alerts = [...element.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent);
    expect(alerts[0]).toContain('.txt');
    expect(alerts[1]).toContain('MP3, WAV, OGG ou M4A');
    expect(component.audio()).toBeNull();
    expect(importButton()?.disabled).toBe(true);
  });
});
