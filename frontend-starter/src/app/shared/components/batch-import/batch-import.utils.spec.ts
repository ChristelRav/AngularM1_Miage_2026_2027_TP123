import { describe, expect, it } from 'vitest';
import { audioFileProblem, MAX_TITLES, parseTitles, textFileProblem } from './batch-import.utils';

const file = (name: string, size = 1024, type = '') => new File([new Uint8Array(size)], name, { type });

describe('parseTitles', () => {
  it('reads one title per line and skips empty and comment lines', () => {
    const text = "﻿Bohemian Rhapsody\r\n\r\n  Hotel California  \n# mes favoris\nSweet Child O' Mine\n";
    expect(parseTitles(text).titles).toEqual(['Bohemian Rhapsody', 'Hotel California', "Sweet Child O' Mine"]);
  });

  it('removes a leading numbering and the duplicates (ignoring case and accents)', () => {
    const parsed = parseTitles('1. Imagine\n02 - Hotel California\n- Café del Mar\nimagine\nCAFE DEL MAR');
    expect(parsed.titles).toEqual(['Imagine', 'Hotel California', 'Café del Mar']);
    expect(parsed.duplicates).toEqual(['imagine', 'CAFE DEL MAR']);
  });

  it('keeps titles that start with a number', () => {
    expect(parseTitles('99 Luftballons\n1979').titles).toEqual(['99 Luftballons', '1979']);
  });

  it('applies the same limits as the server (100 titles, 200 characters)', () => {
    const many = Array.from({ length: MAX_TITLES + 3 }, (_, i) => `Titre ${i + 1}`).join('\n');
    expect(parseTitles(many)).toMatchObject({ ignored: 3 });
    expect(parseTitles(many).titles).toHaveLength(MAX_TITLES);
    const long = parseTitles('x'.repeat(250));
    expect([long.titles[0].length, long.truncated]).toEqual([200, 1]);
  });
});

describe('file checks', () => {
  it('accepts the same audio formats and size as the server', () => {
    expect(audioFileProblem(file('a.mp3', 10, 'audio/mpeg'))).toBeNull();
    expect(audioFileProblem(file('a.m4a', 10))).toBeNull();
    expect(audioFileProblem(file('a.flac', 10, 'audio/flac'))).toContain('Format');
    expect(audioFileProblem(file('a.mp3', 0, 'audio/mpeg'))).toContain('vide');
    const big = { name: 'big.mp3', type: 'audio/mpeg', size: 26 * 1024 * 1024 } as File;
    expect(audioFileProblem(big)).toContain('25 Mo');
  });

  it('only accepts a small text file for the list', () => {
    expect(textFileProblem(file('titres.txt', 100, 'text/plain'))).toBeNull();
    expect(textFileProblem(file('titres.pdf', 100, 'application/pdf'))).toContain('.txt');
    expect(textFileProblem({ name: 'x.txt', type: 'text/plain', size: 300 * 1024 } as File)).toContain('256 Ko');
  });
});
