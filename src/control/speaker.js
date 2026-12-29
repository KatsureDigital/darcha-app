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

  /** Eshik qo‘ng‘irog‘i: "ding-dong". loud — diqqat signali (3 marta), aks holda yengil eslatma. */
  ring(loud = true) {
    const start = this.#ctx.currentTime + 0.05;
    if (!loud) {
      this.#bell(880, start, 0.35, 0.9);
      this.#bell(1174.7, start + 0.14, 0.35, 1.1);
      return 900;
    }
    for (let i = 0; i < 3; i++) {
      this.#bell(659.3, start + i * 1.5, 1, 1.3);
      this.#bell(523.3, start + i * 1.5 + 0.55, 1, 1.7);
    }
    return 4800;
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
    const epoch = this.#speechEpoch;
    // Sintez navbatni kutmasdan boshlanadi, faqat ijro ketma-ket.
    const audio = window.darcha.speech(request).then(
      (bytes) => this.#ctx.decodeAudioData(new Uint8Array(bytes).buffer),
      () => null,
    );
    return new Promise((resolve, reject) => {
      this.#speechQueue = this.#speechQueue.then(async () => {
        const buffer = await audio;
        if (epoch !== this.#speechEpoch) return reject(new Error("stopped"));
        const finished = buffer ? this.#playBuffer(buffer) : this.#speakLocally(request);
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

  /** Internetdagi neyron ovoz ishlamasa, Windows’ning o‘z ovozi. O‘zbekcha ovoz Windows’da yo‘q. */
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
