import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, EMPTY, expand, firstValueFrom, Observable, reduce, throwError } from 'rxjs';
import { Track } from '../models/track.model';
import { AudioData, encodeWav, fromAudioBuffer } from '../utils/audio-processing';
import { httpErrorMessage } from '../utils/http-error';
import { AudioContextService } from './audio-context.service';
import { TrackService } from './track.service';

/** Largest page of `GET /api/tracks`. */
const PAGE_SIZE = 20;
/** The tools list at most this many tracks of the library. */
const MAX_LIBRARY = 200;

/**
 * Data side of the Music Lab: the user's tracks (existing `GET /api/tracks`), their decoded audio
 * (existing `GET /api/tracks/:id/audio` + the shared AudioContext) and the saving of a creation in the
 * existing `tracks` collection (`POST /api/tracks/created`, sourceType CREATED set by the server).
 */
@Injectable({ providedIn: 'root' })
export class LabService {
  private readonly http = inject(HttpClient);
  private readonly tracks = inject(TrackService);
  private readonly audioContext = inject(AudioContextService);

  /** Every track of the user's library (imported and created), newest first. */
  library(): Observable<Track[]> {
    return this.tracks.list(1, PAGE_SIZE).pipe(
      expand((page) => (page.page < page.pages && page.page * PAGE_SIZE < MAX_LIBRARY ? this.tracks.list(page.page + 1, PAGE_SIZE) : EMPTY)),
      reduce((all, page) => [...all, ...page.items], [] as Track[]),
    );
  }

  /** Downloads one of the user's tracks and decodes it (the original file is only read). */
  async decodeTrack(trackId: string): Promise<AudioData> {
    const blob = await firstValueFrom(this.tracks.audio(trackId));
    return this.decodeBlob(blob);
  }

  /** Decodes any audio blob (e.g. a microphone recording) with the shared AudioContext. */
  async decodeBlob(blob: Blob): Promise<AudioData> {
    const buffer = await this.audioContext.get().decodeAudioData(await blob.arrayBuffer());
    return fromAudioBuffer(buffer);
  }

  /**
   * Saves a creation: the audio is encoded as WAV, sent once, stored like an import (data/uploads) and
   * added to `tracks` with sourceType CREATED. Errors are emitted as readable `Error` messages.
   */
  saveCreation(audio: AudioData, title: string, fileName: string): Observable<Track> {
    const body = new FormData();
    body.append('audio', encodeWav(audio), `${fileName}.wav`);
    body.append('title', title);
    return this.http.post<Track>('/api/tracks/created', body).pipe(
      catchError((error: unknown) => throwError(() => new Error(saveErrorMessage(error)))),
    );
  }
}

function saveErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 400 && error.error?.message === 'File too large') {
    return 'Création trop longue : 100 Mo maximum (environ 8 minutes).';
  }
  return httpErrorMessage(error);
}
