import edgeTts from "msedge-tts";

const { MsEdgeTTS, OUTPUT_FORMAT } = edgeTts;

const VOICES = {
  uz: { female: "uz-UZ-MadinaNeural", male: "uz-UZ-SardorNeural" },
  ru: { female: "ru-RU-SvetlanaNeural", male: "ru-RU-DmitryNeural" },
  en: { female: "en-US-AvaNeural", male: "en-US-AndrewNeural" },
};
const IDLE = 5 * 60 * 1000;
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
  entry.timer = setTimeout(() => {
    entry.tts.close();
    clients.delete(voice);
  }, IDLE);
  await entry.tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  return entry.tts;
}

export const warmSpeech = (lang = "uz", voice = "female") => client(VOICES[lang][voice]).catch(() => {});

export async function synthesize({ text, lang, voice, rate, pitch }) {
  const name = VOICES[lang]?.[voice] ?? VOICES.uz.female;
  const input = escapeXml(lang === "uz" ? normalizeUzbek(text) : text);
  const options = { rate: `${signed((rate - 1) * 100)}%`, pitch: `${signed(pitch)}Hz` };
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { audioStream } = (await client(name)).toStream(input, options);
      const chunks = [];
      for await (const chunk of audioStream) chunks.push(chunk);
      if (chunks.length) return Buffer.concat(chunks);
      lastError = new Error("bo‘sh audio");
    } catch (error) {
      lastError = error;
    }
    clients.get(name)?.tts.close();
    clients.delete(name);
  }
  throw lastError;
}
