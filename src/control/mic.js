/** Uy mikrofonining kuchi. 100% dan oshirilsa ham ovoz xirillamasligi uchun cheklagichdan o‘tadi. */
export class MicChannel {
  #ctx = null;
  #source = null;
  #gain = null;
  #output = null;
  #input = null;
  #level = 1;

  setLevel(percent) {
    this.#level = percent / 100;
    if (this.#gain) this.#gain.gain.setTargetAtTime(this.#level, this.#ctx.currentTime, 0.05);
  }

  /** Mikrofon trekini oladi, kuchi sozlangan trekni qaytaradi. */
  through(track) {
    if (!track) return null;
    if (track === this.#input) return this.#output;
    this.#ctx ??= new AudioContext({ latencyHint: "interactive" });
    this.#source?.disconnect();
    if (!this.#gain) {
      this.#gain = new GainNode(this.#ctx, { gain: this.#level });
      const limiter = new DynamicsCompressorNode(this.#ctx, { threshold: -4, knee: 2, ratio: 20, attack: 0.002, release: 0.12 });
      const destination = this.#ctx.createMediaStreamDestination();
      this.#gain.connect(limiter).connect(destination);
      [this.#output] = destination.stream.getAudioTracks();
    }
    this.#input = track;
    this.#source = this.#ctx.createMediaStreamSource(new MediaStream([track]));
    this.#source.connect(this.#gain);
    return this.#output;
  }
}
