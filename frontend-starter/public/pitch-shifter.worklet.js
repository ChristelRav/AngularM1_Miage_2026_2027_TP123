/**
 * Pitch shifter (AudioWorklet): changes the key of the sound without changing its speed.
 *
 * Classic "two read heads" technique. The input is written into a ring buffer; two read heads replay
 * it slightly faster (higher pitch) or slower (lower pitch) than it is written. A head that moves
 * faster than the writing would eventually catch up with it, so its delay is wrapped inside a short
 * window, and the two heads, half a window apart, cross-fade (sin² + cos² = 1) so that the jump of
 * one head always happens while it is silent. Cost: about 30 ms of latency and a slight "grain"
 * on large shifts. At 0 semitones the sound is passed through untouched.
 *
 * Plain JavaScript in `public/`: an AudioWorklet module is loaded by URL, outside the Angular bundle.
 */
const WINDOW_SECONDS = 0.06;

class PitchShifterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'semitones', defaultValue: 0, minValue: -12, maxValue: 12, automationRate: 'k-rate' }];
  }

  constructor() {
    super();
    this.window = Math.round(WINDOW_SECONDS * sampleRate);
    // Power of two, larger than the window: the index wraps with a bit mask.
    this.size = 1 << Math.ceil(Math.log2(this.window + 256));
    this.mask = this.size - 1;
    this.buffers = [];
    this.write = 0;
    this.phase = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;
    while (this.buffers.length < input.length) this.buffers.push(new Float32Array(this.size));

    const semitones = parameters.semitones[0];
    const ratio = Math.pow(2, semitones / 12);
    const frames = input[0].length;
    const { mask, window } = this;
    // Phase change per sample: the delay shrinks (ratio > 1) or grows (ratio < 1) by |1 - ratio| samples.
    const step = (1 - ratio) / window;
    let { phase, write } = this;

    for (let i = 0; i < frames; i++) {
      const phase2 = phase + 0.5 >= 1 ? phase - 0.5 : phase + 0.5;
      const gain1 = Math.sin(Math.PI * phase) ** 2;
      const gain2 = 1 - gain1;
      const delay1 = phase * window;
      const delay2 = phase2 * window;

      for (let c = 0; c < input.length; c++) {
        const buffer = this.buffers[c];
        const sample = input[c][i];
        buffer[write] = sample;
        if (!output[c]) continue;
        output[c][i] =
          semitones === 0 ? sample : read(buffer, write - delay1, mask) * gain1 + read(buffer, write - delay2, mask) * gain2;
      }

      write = (write + 1) & mask;
      phase += step;
      phase -= Math.floor(phase);
    }

    this.phase = phase;
    this.write = write;
    return true;
  }
}

/** Sample at a fractional position of the ring buffer (linear interpolation). */
function read(buffer, position, mask) {
  const index = Math.floor(position);
  const fraction = position - index;
  const a = buffer[index & mask];
  const b = buffer[(index + 1) & mask];
  return a + (b - a) * fraction;
}

registerProcessor('pitch-shifter', PitchShifterProcessor);
