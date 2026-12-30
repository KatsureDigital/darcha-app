/** Noutbuk karnayiga chiqadigan barcha ovozlar: jonli gap, TTS, qo‘ng‘iroq. */
export class Speaker {
  #ctx = new AudioContext({ latencyHint: "interactive" });
  #master = this.#ctx.createGain();
  #chime = this.#ctx.createGain();
  #voices = new Map();
  #speech = null;
  #speechQueue = Promise.resolve();
  #speechEpoch = 0;

  constructor() {
    // Siqish + kuchaytirish: past gapirilgan ovoz ham baland chiqadi, lekin buzilmaydi.
    const limiter = new DynamicsCompressorNode(this.#ctx, { threshold: -14, knee: 8, ratio: 10, attack: 0.003, release: 0.2 });
    this.#master.connect(limiter);
    this.#chime.connect(limiter);
    limiter.connect(this.#ctx.destination);
  }

  setVolumes({ volume, chimeVolume }) {
    const now = this.#ctx.currentTime;
    this.#master.gain.setTargetAtTime(volume / 100, now, 0.03);
    this.#chime.gain.setTargetAtTime(chimeVolume / 100, now, 0.03);
  }

  async setDevice(id) {
    await this.#ctx.setSinkId?.(id || "").catch(() => {});
  }

  addVoice(peerId, track) {
    this.removeVoice(peerId);
    const stream = new MediaStream([track]);
    // Chromium masofaviy trekni WebAudio’ga berishi uchun u biror elementga ham ulangan bo‘lishi kerak.
    const element = new Audio();
    element.muted = true;
    element.srcObject = stream;
    element.play().catch(() => {});
    const source = this.#ctx.createMediaStreamSource(stream);
    const gain = new GainNode(this.#ctx, { gain: 2 });
    source.connect(gain).connect(this.#master);
    this.#voices.set(peerId, { element, source, gain });
  }

  removeVoice(peerId) {
    const voice = this.#voices.get(peerId);
    if (!voice) return;
    this.#voices.delete(peerId);
    voice.source.disconnect();
    voice.gain.disconnect();
    voice.element.srcObject = null;
  }

  /** Tanlangan signalni chaladi. @returns {number} davomiyligi, ms */
  ring(sound = "bell") {
    const start = this.#ctx.currentTime + 0.05;
    switch (sound) {
      case "soft": // xabar kelgandagi yengil eslatma
        this.#bell(880, start, 0.35, 0.9);
        this.#bell(1174.7, start + 0.14, 0.35, 1.1);
        return 900;
      case "melody": {
        const notes = [523.3, 659.3, 784, 1046.5, 784, 880, 784, 659.3, 587.3, 523.3];
        notes.forEach((note, i) => this.#bell(note, start + i * 0.27, 0.75, 1.1));
        return 3600;
      }
      case "gong":
        for (const [note, at] of [[130.8, 0], [98, 1.9]]) this.#bell(note, start + at, 1.5, 4.2);
        return 5600;
      case "alarm":
        for (let i = 0; i < 12; i++) this.#beep(i % 2 ? 988 : 1319, start + i * 0.32, 0.26);
        return 3900;
      default: // eshik qo‘ng‘irog‘i, 3 marta
        for (let i = 0; i < 3; i++) {
          this.#bell(659.3, start + i * 1.5, 1, 1.3);
          this.#bell(523.3, start + i * 1.5 + 0.55, 1, 1.7);
        }
        return 4800;
    }
  }

  #beep(frequency, at, length) {
    const osc = new OscillatorNode(this.#ctx, { type: "square", frequency });
    const envelope = new GainNode(this.#ctx, { gain: 0 });
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(0.4, at + 0.01);
    envelope.gain.setValueAtTime(0.4, at + length - 0.03);
    envelope.gain.linearRampToValueAtTime(0, at + length);
    osc.connect(envelope).connect(this.#chime);
    osc.start(at);
    osc.stop(at + length);
  }

  #bell(frequency, at, level, length) {
    for (const [ratio, amount, decay] of [[1, 0.55, 1], [2, 0.28, 0.7], [3.01, 0.16, 0.45], [5.43, 0.07, 0.2]]) {
      const osc = new OscillatorNode(this.#ctx, { frequency: frequency * ratio });
      const envelope = new GainNode(this.#ctx, { gain: 0 });
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(level * amount, at + 0.006);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + length * decay);
      osc.connect(envelope).connect(this.#chime);
      osc.start(at);
      osc.stop(at + length * decay + 0.05);
    }
  }

  /**
   * Matnni navbat bilan o‘qiydi.
   * @returns {Promise<{note?: string, finished: Promise<void>}>} ovoz boshlanganda bajariladi
   */
  speak(request) {
    // Sintez navbatni kutmasdan boshlanadi, faqat ijro ketma-ket.
    const audio = window.darcha.speech(request).then(
      (bytes) => this.#ctx.decodeAudioData(new Uint8Array(bytes).buffer),
      () => null,
    );
    return this.#enqueue(audio, () => this.#speakLocally(request));
  }

  /** Telefondan yozib yuborilgan ovozli xabar ("data:audio/..."). */
  playClip(url) {
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    return this.#enqueue(this.#ctx.decodeAudioData(bytes.buffer).catch(() => null), () => null);
  }

  #enqueue(audio, fallback) {
    const epoch = this.#speechEpoch;
    return new Promise((resolve, reject) => {
      this.#speechQueue = this.#speechQueue.then(async () => {
        const buffer = await audio;
        if (epoch !== this.#speechEpoch) return reject(new Error("stopped"));
        const finished = buffer ? this.#playBuffer(buffer) : fallback();
        if (!finished) return reject(new Error("tts-unavailable"));
        resolve({ note: buffer ? undefined : "local-voice", finished });
        await finished;
      });
    });
  }

  #playBuffer(buffer) {
    return new Promise((resolve) => {
      const source = new AudioBufferSourceNode(this.#ctx, { buffer });
      const gain = new GainNode(this.#ctx, { gain: 1.5 });
      source.connect(gain).connect(this.#master);
      source.onended = resolve;
      source.start();
      this.#speech = () => source.stop();
    });
  }

  /** Internetdagi neyron ovoz ishlamasa, tizimning o‘z ovozi. O‘zbekcha ovoz Windows’da yo‘q. */
  #speakLocally({ text, lang, rate }) {
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang));
    if (!voice) return null;
    return new Promise((resolve) => {
      const utterance = Object.assign(new SpeechSynthesisUtterance(text), { voice, rate, volume: this.#master.gain.value });
      utterance.onend = utterance.onerror = resolve;
      speechSynthesis.speak(utterance);
      this.#speech = () => speechSynthesis.cancel();
    });
  }

  stopSpeech() {
    this.#speechEpoch += 1;
    this.#speech?.();
    this.#speech = null;
  }
}
