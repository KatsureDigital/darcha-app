import edgeTts from "msedge-tts";

const { MsEdgeTTS, OUTPUT_FORMAT } = edgeTts;

/**
 * Har til uchun ovozlar, afzallik tartibida. Ruscha maxsus ovozlar (Svetlana, Dmitry) xizmatda tez-tez
 * javobsiz qoladi, shuning uchun oldinda ruschani ham biladigan ko‘p tilli neyron ovozlar turadi.
 */
const VOICES = {
  uz: { female: ["uz-UZ-MadinaNeural"], male: ["uz-UZ-SardorNeural"] },
  ru: {
    female: ["en-US-EmmaMultilingualNeural", "ru-RU-SvetlanaNeural", "en-US-AvaMultilingualNeural"],
    male: ["en-US-BrianMultilingualNeural", "en-US-AndrewMultilingualNeural", "ru-RU-DmitryNeural"],
  },
  en: { female: ["en-US-AvaNeural", "en-US-EmmaMultilingualNeural"], male: ["en-US-AndrewNeural", "en-US-BrianMultilingualNeural"] },
};
const IDLE = 5 * 60 * 1000;
const HEDGE = 2500;
const clients = new Map();

/** oʻ/gʻ va tutuq belgisining turli yozilishlarini bir xil qiladi. */
const normalizeUzbek = (text) =>
  text.replace(/([oOgG])['`´‘’ʻʼ]/g, "$1‘").replace(/(\p{L})['`´‘ʻʼ](?=\p{L})/gu, (m, letter) => (/[oOgG]/.test(letter) ? m : `${letter}’`));
const escapeXml = (text) => text.replace(/[\p{Cc}--[\n\t]]/gv, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const signed = (value) => `${value >= 0 ? "+" : ""}${Math.round(value)}`;

/** Har ovoz uchun bitta iliq ulanish: birinchi so‘z ~2,5 s o‘rniga ~0,6 s da tayyor bo‘ladi. */
async function client(voice) {
  let entry = clients.get(voice);
  if (!entry) {
    entry = { tts: new MsEdgeTTS({ connectionTimeoutMs: 6000, synthesisTimeoutMs: 12000 }), timer: null };
    clients.set(voice, entry);
  }
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => drop(voice), IDLE);
  await entry.tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  return entry.tts;
}

function drop(voice) {
  const entry = clients.get(voice);
  clients.delete(voice);
  clearTimeout(entry?.timer);
  entry?.tts.close();
}

export const warmSpeech = (lang = "uz", voice = "female") => client(VOICES[lang][voice][0]).catch(() => {});

async function speakWith(voice, input, options) {
  try {
    const { audioStream } = (await client(voice)).toStream(input, options);
    const chunks = [];
    for await (const chunk of audioStream) chunks.push(chunk);
    if (chunks.length) return Buffer.concat(chunks);
    throw new Error("bo‘sh audio");
  } catch (error) {
    drop(voice);
    throw error;
  }
}

/**
 * Birinchi ovozdan boshlaydi. U xato bersa yoki 2,5 soniyada ulgurmasa, keyingisi ham ishga tushadi,
 * qaysi biri birinchi tayyor bo‘lsa, o‘sha ishlatiladi.
 */
export async function synthesize({ text, lang, voice, rate, pitch }) {
  const names = VOICES[lang]?.[voice] ?? VOICES.uz.female;
  const input = escapeXml(lang === "uz" ? normalizeUzbek(text) : text);
  const options = { rate: `${signed((rate - 1) * 100)}%`, pitch: `${signed(pitch)}Hz` };
  const order = names.length > 1 ? names : [names[0], names[0]]; // zaxirasi yo‘q ovoz bir marta qayta sinaladi
  return new Promise((resolve, reject) => {
    let next = 0;
    let running = 0;
    let timer;
    const launch = () => {
      clearTimeout(timer);
      if (next >= order.length) return;
      const name = order[next++];
      running += 1;
      speakWith(name, input, options).then(
        (audio) => {
          clearTimeout(timer);
          resolve(audio);
        },
        (error) => {
          running -= 1;
          if (next < order.length) launch();
          else if (!running) reject(error);
        },
      );
      if (next < order.length && order[next] !== name) timer = setTimeout(launch, HEDGE);
    };
    launch();
  });
}
