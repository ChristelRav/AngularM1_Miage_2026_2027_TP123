import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserSearchResult } from '../../shared/models/user.model';
import { SearchPageComponent } from './search-page';

const CLARAS: UserSearchResult[] = [
  { id: 'u1', name: 'Clara Martin', email: 'clara.martin@example.com', isFriend: true },
  { id: 'u2', name: 'Clara Petit', email: 'cpetit@example.com', isFriend: false },
];

describe('SearchPageComponent', () => {
  let fixture: ComponentFixture<SearchPageComponent>;
  let httpTesting: HttpTestingController;
  let element: HTMLElement;

  const type = (value: string) => {
    fixture.componentInstance.query.setValue(value);
    // Past the 300 ms debounce.
    vi.advanceTimersByTime(300);
    fixture.detectChanges();
  };
  const expectSearch = (q: string): TestRequest =>
    httpTesting.expectOne((request) => request.url === '/api/users/search' && request.params.get('q') === q);

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [SearchPageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    fixture = TestBed.createComponent(SearchPageComponent);
    httpTesting = TestBed.inject(HttpTestingController);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    vi.advanceTimersByTime(300);
  });

  afterEach(() => {
    httpTesting.verify();
    vi.useRealTimers();
  });

  it('lists every user with that name, with their email, and links to their tracks', () => {
    type('clara');
    expectSearch('clara').flush(CLARAS);
    fixture.detectChanges();

    const results = [...element.querySelectorAll<HTMLAnchorElement>('a.result')];
    expect(results.map((link) => link.querySelector('b')?.textContent)).toEqual(['Clara Martin', 'Clara Petit']);
    expect(results.map((link) => link.querySelector('small')?.textContent)).toEqual([
      'clara.martin@example.com',
      'cpetit@example.com',
    ]);
    expect(results.map((link) => link.getAttribute('href'))).toEqual(['/users/u1', '/users/u2']);
    // Only the friend has the "Ami" badge.
    expect(results.map((link) => !!link.querySelector('.friend-badge'))).toEqual([true, false]);
    expect(element.querySelector('#search-status')?.textContent).toContain('2 résultats pour « clara »');
  });

  it('waits for 2 characters and the end of typing before calling the API', () => {
    type('c');
    httpTesting.expectNone('/api/users/search');
    expect(element.querySelector('#search-status')?.textContent).toContain('au moins 2 caractères');

    // Fast typing: a single request, for the final value only.
    fixture.componentInstance.query.setValue('cl');
    vi.advanceTimersByTime(100);
    fixture.componentInstance.query.setValue('cla');
    vi.advanceTimersByTime(300);
    expectSearch('cla').flush([]);
    fixture.detectChanges();
    expect(element.querySelector('.empty')?.textContent).toContain('Aucun utilisateur ne correspond à « cla »');
  });

  it('shows the server message when the search fails', () => {
    type('clara');
    expectSearch('clara').flush({ message: 'Erreur' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')).not.toBeNull();
    expect(element.querySelectorAll('a.result')).toHaveLength(0);
  });
});
