const WIDTH = 64;
const HEIGHT = 36;
const EVERY = 600;
const GAP = 12_000;
/** low — faqat katta harakat (odam yurishi), high — kichigi ham. */
const LEVELS = { low: 0.045, high: 0.014 };

/** Kamera tasvirida harakat borligini shu noutbukning o‘zida aniqlaydi, tasvir hech qayoqqa yuborilmaydi. */
export class MotionWatcher {
  #canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  #context = this.#canvas.getContext("2d", { willReadFrequently: true });
  #previous = null;
  #streak = 0;
  #lastAt = 0;
  #timer = 0;
  #run = 0;

  constructor(onMotion) {
    this.onMotion = onMotion;
  }

  /** @param {MediaStreamTrack | null} track @param {"off" | "low" | "high"} level */
  watch(track, level) {
    if (track === this.track && level === this.level) return;
    Object.assign(this, { track, level });
    clearTimeout(this.#timer);
    this.#previous = null;
    this.#streak = 0;
    const run = ++this.#run;
    if (!track || !LEVELS[level]) return;
    const capture = new ImageCapture(track);
    const tick = async () => {
      try {
        const frame = await capture.grabFrame();
        if (run !== this.#run) return frame.close();
        this.#compare(frame);
      } catch {} // kamera ochilayotgan yoki yopilayotgan payt
      if (run === this.#run && track.readyState === "live") this.#timer = setTimeout(tick, EVERY);
    };
    this.#timer = setTimeout(tick, 2000); // kamera yorug‘likka moslashib olsin
  }

  #compare(frame) {
    this.#context.drawImage(frame, 0, 0, WIDTH, HEIGHT);
    frame.close();
    const { data } = this.#context.getImageData(0, 0, WIDTH, HEIGHT);
    const gray = new Float32Array(WIDTH * HEIGHT);
    let sum = 0;
    for (let i = 0; i < gray.length; i++) sum += gray[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
    const mean = sum / gray.length;
    for (let i = 0; i < gray.length; i++) gray[i] -= mean; // kamera yorqinligi o‘zgarsa, harakat deb hisoblanmasin
    const previous = this.#previous;
    this.#previous = gray;
    if (!previous) return;
    let changed = 0;
    for (let i = 0; i < gray.length; i++) if (Math.abs(gray[i] - previous[i]) > 22) changed += 1;
    this.#streak = changed / gray.length > LEVELS[this.level] ? this.#streak + 1 : 0;
    if (this.#streak < 2 || Date.now() - this.#lastAt < GAP) return;
    this.#lastAt = Date.now();
    this.onMotion();
  }
}
