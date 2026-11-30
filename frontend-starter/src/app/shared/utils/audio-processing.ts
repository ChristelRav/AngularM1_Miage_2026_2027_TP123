/**
 * Audio processing of the Music Lab, on raw samples (one Float32Array per channel, values in [-1, 1]).
 * Pure functions: the decoding is done by the shared AudioContext (decodeAudioData), everything else
 * here, so that the mix, the cut and the WAV file are real and can be unit-tested.
 */

/** Decoded audio: one array of samples per channel, all at `sampleRate`. */
export interface AudioData {
  channels: Float32Array[];
  sampleRate: number;
}

/** One track of a mix: its samples, its volume (1 = unchanged) and its start in the result (seconds). */
export interface MixLayer {
  audio: AudioData;
  gain: number;
  offset: number;
}

/** Duration in seconds. */
export function durationOf(audio: AudioData): number {
  return (audio.channels[0]?.length ?? 0) / audio.sampleRate;
}

/** Copies the channels of a decoded AudioBuffer (the buffer itself is not kept). */
export function fromAudioBuffer(buffer: AudioBuffer): AudioData {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => new Float32Array(buffer.getChannelData(i)));
  return { channels, sampleRate: buffer.sampleRate };
}

/** Keeps the samples between `start` and `end` (seconds, clamped to the audio). The source is not modified. */
export function sliceAudio(audio: AudioData, start: number, end: number): AudioData {
  const length = audio.channels[0]?.length ?? 0;
  const from = Math.max(0, Math.min(length, Math.round(start * audio.sampleRate)));
  const to = Math.max(from, Math.min(length, Math.round(end * audio.sampleRate)));
  return { channels: audio.channels.map((channel) => channel.slice(from, to)), sampleRate: audio.sampleRate };
}

/**
 * Superposes several tracks: each one is multiplied by its gain and starts at its offset. A mono track
 * is played on both channels. If the sum goes beyond the [-1, 1] range (clipping), the whole result is
 * scaled down so that its loudest sample is just under 1: no distortion, same balance between tracks.
 */
export function mixAudio(layers: readonly MixLayer[], sampleRate: number, channelCount = 2): AudioData {
  const starts = layers.map((layer) => Math.max(0, Math.round(layer.offset * sampleRate)));
  const length = Math.max(0, ...layers.map((layer, i) => starts[i] + (layer.audio.channels[0]?.length ?? 0)));
  const channels = Array.from({ length: channelCount }, () => new Float32Array(length));

  layers.forEach((layer, i) => {
    if (layer.audio.sampleRate !== sampleRate) throw new Error('Toutes les pistes doivent avoir la même fréquence');
    const source = layer.audio.channels;
    channels.forEach((target, c) => {
      const input = source[Math.min(c, source.length - 1)];
      for (let s = 0; s < input.length; s++) target[starts[i] + s] += input[s] * layer.gain;
    });
  });

  let peak = 0;
  for (const channel of channels) for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  if (peak > 0.99) {
    const scale = 0.99 / peak;
    for (const channel of channels) for (let s = 0; s < channel.length; s++) channel[s] *= scale;
  }
  return { channels, sampleRate };
}

/**
 * WAV file (PCM 16 bits, interleaved channels): the format of every creation, accepted by
 * `POST /api/tracks/created` and readable by every browser.
 */
export function encodeWav(audio: AudioData): Blob {
  const channelCount = audio.channels.length;
  const length = audio.channels[0]?.length ?? 0;
  const dataSize = length * channelCount * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));

  text(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // size of the format block
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channelCount, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * channelCount * 2, true); // bytes per second
  view.setUint16(32, channelCount * 2, true); // bytes per frame
  view.setUint16(34, 16, true); // bits per sample
  text(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let s = 0; s < length; s++) {
    for (let c = 0; c < channelCount; c++) {
      const sample = Math.max(-1, Math.min(1, audio.channels[c][s]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Loudest sample of each slice, between 0 and 1: the bars of a waveform drawing. */
export function computePeaks(audio: AudioData, bars: number): number[] {
  const length = audio.channels[0]?.length ?? 0;
  const slice = Math.max(1, Math.floor(length / bars));
  // ~2000 samples per bar are enough for a drawing (a long track has millions).
  const stride = Math.max(1, Math.floor(slice / 2000));
  const peaks: number[] = [];
  for (let bar = 0; bar < bars; bar++) {
    let max = 0;
    for (let s = bar * slice; s < Math.min(length, (bar + 1) * slice); s += stride) {
      for (const channel of audio.channels) max = Math.max(max, Math.abs(channel[s]));
    }
    peaks.push(max);
  }
  const loudest = Math.max(...peaks, 0) || 1;
  return peaks.map((peak) => peak / loudest);
}

/** 83.4 → "1:23.4" (tenths of a second, for precise cut points). */
export function formatSeconds(seconds: number, tenths = false): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  const secondsText = tenths ? rest.toFixed(1).padStart(4, '0') : String(Math.floor(rest)).padStart(2, '0');
  return `${minutes}:${secondsText}`;
}
