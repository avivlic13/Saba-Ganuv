// Captures mic audio, downsamples to 16 kHz mono Int16, posts ~40 ms chunks.
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.chunk = new Int16Array(640); // 40 ms @ 16 kHz
    this.idx = 0;
    this.pos = 0; // fractional read position into the input stream
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    // Simple averaging decimator: average the input samples covering each output sample.
    while (this.pos < input.length) {
      const start = Math.floor(this.pos);
      const end = Math.min(input.length, Math.floor(this.pos + this.ratio));
      let sum = 0, n = 0;
      for (let i = start; i < Math.max(end, start + 1); i++) { sum += input[i]; n++; }
      const s = Math.max(-1, Math.min(1, sum / n));
      this.chunk[this.idx++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.idx === this.chunk.length) {
        this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
        this.chunk = new Int16Array(640);
        this.idx = 0;
      }
      this.pos += this.ratio;
    }
    this.pos -= input.length;
    return true;
  }
}
registerProcessor("mic-processor", MicProcessor);
