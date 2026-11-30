import { describe, expect, it } from 'vitest';
import { AudioData, computePeaks, durationOf, encodeWav, formatSeconds, mixAudio, sliceAudio } from './audio-processing';

const RATE = 10;
const mono = (...samples: number[]): AudioData => ({ channels: [Float32Array.from(samples)], sampleRate: RATE });
const stereo = (left: number[], right: number[]): AudioData => ({
  channels: [Float32Array.from(left), Float32Array.from(right)],
  sampleRate: RATE,
});
const values = (array: Float32Array) => [...array].map((v) => Math.round(v * 1000) / 1000);

describe('mixAudio (superposition)', () => {
  it('adds the tracks with their volume and their start, a mono track on both channels', () => {
    const a = stereo([0.1, 0.1, 0.1], [0.2, 0.2, 0.2]);
    const b = mono(0.4, 0.4);
    const mix = mixAudio(
      [
        { audio: a, gain: 1, offset: 0 },
        { audio: b, gain: 0.5, offset: 0.2 }, // starts at sample 2
      ],
      RATE,
    );
    expect(durationOf(mix)).toBe(0.4); // ends at the end of the later track (2 + 2 samples)
    expect(values(mix.channels[0])).toEqual([0.1, 0.1, 0.3, 0.2]);
    expect(values(mix.channels[1])).toEqual([0.2, 0.2, 0.4, 0.2]);
  });

  it('scales the whole result down instead of clipping, and keeps the sources unchanged', () => {
    const a = mono(0.8, -0.8);
    const b = mono(0.8, -0.8);
    const mix = mixAudio([{ audio: a, gain: 1, offset: 0 }, { audio: b, gain: 1, offset: 0 }], RATE, 1);
    expect(Math.max(...mix.channels[0].map(Math.abs))).toBeCloseTo(0.99, 5);
    expect(values(a.channels[0])).toEqual([0.8, -0.8]);
  });
});

describe('sliceAudio (découpage)', () => {
  it('keeps exactly the passage between start and end, on every channel', () => {
    const audio = stereo([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => v / 10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => -v / 10));
    const cut = sliceAudio(audio, 0.2, 0.5);
    expect(values(cut.channels[0])).toEqual([0.2, 0.3, 0.4]);
    expect(values(cut.channels[1])).toEqual([-0.2, -0.3, -0.4]);
    expect(durationOf(audio)).toBe(1); // the original is untouched
    expect(durationOf(sliceAudio(audio, 0.8, 5))).toBe(0.2); // clamped to the end
  });
});

describe('encodeWav (fichier exporté)', () => {
  it('writes a real PCM 16-bit WAV file: header, interleaved channels, clamped samples', async () => {
    const blob = encodeWav(stereo([1, -1], [0.5, 2]));
    expect(blob.type).toBe('audio/wav');
    const view = new DataView(await blob.arrayBuffer());
    const text = (offset: number, length: number) => String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)));
    expect([text(0, 4), text(8, 4), text(12, 4), text(36, 4)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // channels
    expect(view.getUint32(24, true)).toBe(RATE);
    expect(view.getUint16(34, true)).toBe(16); // bits
    expect(view.getUint32(40, true)).toBe(8); // 2 frames × 2 channels × 2 bytes
    expect(blob.size).toBe(44 + 8);
    // Interleaved: L0 R0 L1 R1, 2 clamped to 1.
    expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([32767, 16383, -32768, 32767]);
  });
});

describe('computePeaks and formatSeconds', () => {
  it('gives the loudest sample of each slice, normalized', () => {
    const [first, second] = computePeaks(mono(0.1, 0.2, 0.5, 0.25), 2);
    expect(first).toBeCloseTo(0.4, 5);
    expect(second).toBe(1);
  });

  it('formats durations, with tenths for cut points', () => {
    expect(formatSeconds(83.44)).toBe('1:23');
    expect(formatSeconds(83.44, true)).toBe('1:23.4');
    expect(formatSeconds(5, true)).toBe('0:05.0');
  });
});
