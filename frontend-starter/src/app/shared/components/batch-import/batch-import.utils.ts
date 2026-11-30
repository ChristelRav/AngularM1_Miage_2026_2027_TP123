/**
 * Pure helpers of the import by list (TXT list of titles + one audio file shared by all titles):
 * reading the TXT file and checking both files. No Angular here, so that every rule can be
 * unit-tested on its own.
 */

/** Same limits as the backend (Multer `fileFilter` and `limits.fileSize` in backend/src/app.js). */
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a'] as const;
export const AUDIO_MIME_TYPES = ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a'];
export const MAX_AUDIO_SIZE = 25 * 1024 * 1024;
/** A list of titles is small: a bigger file is almost certainly the wrong file. */
export const MAX_TXT_SIZE = 256 * 1024;
/** Same limits as `POST /api/tracks/batch`. */
export const MAX_TITLES = 100;
export const MAX_TITLE_LENGTH = 200;

export interface ParsedTitles {
  titles: string[];
  /** Lines removed because the same title (ignoring case and accents) was already in the list. */
  duplicates: string[];
  /** Lines cut because they were longer than MAX_TITLE_LENGTH. */
  truncated: number;
  /** Titles beyond MAX_TITLES, ignored. */
  ignored: number;
}

/**
 * One title per line. Empty lines and comment lines (starting with `#`) are skipped, spaces are
 * trimmed, a leading numbering such as "1. ", "02 - " or "- " is removed, and duplicates are dropped.
 */
export function parseTitles(text: string): ParsedTitles {
  const titles: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  let truncated = 0;
  let ignored = 0;

  for (const rawLine of text.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    let title = rawLine
      .trim()
      .replace(/^(?:\d{1,3}\s*[.)\-–:]\s*|[-*•]\s+)/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title || title.startsWith('#')) continue;
    if (title.length > MAX_TITLE_LENGTH) {
      title = title.slice(0, MAX_TITLE_LENGTH).trim();
      truncated++;
    }
    const key = comparable(title);
    if (seen.has(key)) {
      duplicates.push(title);
      continue;
    }
    if (titles.length >= MAX_TITLES) {
      ignored++;
      continue;
    }
    seen.add(key);
    titles.push(title);
  }
  return { titles, duplicates, truncated, ignored };
}

/** "Café  del Mar" and "cafe del mar" are the same title. */
function comparable(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Error message for an audio file that the server would refuse, or null if it can be sent. */
export function audioFileProblem(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const knownType = AUDIO_MIME_TYPES.includes(file.type);
  if (!knownType && !(AUDIO_EXTENSIONS as readonly string[]).includes(extension)) {
    return 'Format non accepté : choisissez un fichier MP3, WAV, OGG ou M4A.';
  }
  if (file.size > MAX_AUDIO_SIZE) return 'Fichier trop volumineux : 25 Mo maximum.';
  if (file.size === 0) return 'Ce fichier audio est vide.';
  return null;
}

/** Error message for the TXT file, or null if it can be read. */
export function textFileProblem(file: File): string | null {
  const isText = file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt');
  if (!isText) return 'Choisissez un fichier texte (.txt).';
  if (file.size > MAX_TXT_SIZE) return 'Fichier texte trop volumineux (256 Ko maximum).';
  return null;
}
