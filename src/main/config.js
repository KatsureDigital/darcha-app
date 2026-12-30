import { readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, safeStorage } from "electron";

const DEFAULTS = {
  serverUrl: "https://darcha-signal.onrender.com",
  deviceName: os.hostname(),
  cameraId: "",
  micId: "",
  speakerId: "",
  quality: "hd",
  autoStart: false,
  launchAtLogin: false,
  keepAwake: true,
  allowRemote: false, // efirni telefondan yoqishga ruxsat
  trayHintShown: false,
};
const EDITABLE = new Set(["cameraId", "micId", "speakerId", "quality", "autoStart", "launchAtLogin", "keepAwake", "allowRemote"]);

/** Oddiy sozlamalar JSON’da, qurilma tokeni esa tizim shifrlashi (Windows DPAPI, Linux kalit ombori) bilan saqlanadi. */
export function createConfig() {
  const file = path.join(app.getPath("userData"), "darcha.json");
  const snapshotFile = path.join(app.getPath("userData"), "server-nusxa.bin");
  const read = (target) => {
    try {
      return readFileSync(target, "utf8");
    } catch {
      return "";
    }
  };
  const write = (target, body) => {
    writeFileSync(`${target}.tmp`, body, { mode: 0o600 });
    renameSync(`${target}.tmp`, target);
  };

  let data;
  try {
    data = { ...DEFAULTS, ...JSON.parse(read(file) || "{}") };
  } catch {
    data = { ...DEFAULTS };
  }
  const save = () => write(file, JSON.stringify(data, null, 2));

  return {
    get public() {
      const { token, ...rest } = data;
      return { ...rest, paired: Boolean(token) };
    },
    get: (key) => data[key],
    set(key, value) {
      data[key] = value;
      save();
    },
    patch(input) {
      for (const [key, value] of Object.entries(input ?? {}))
        if (EDITABLE.has(key) && typeof value === typeof DEFAULTS[key]) data[key] = value;
      save();
    },
    async pair({ serverUrl, deviceName, token }) {
      const encrypted = await safeStorage.isAsyncEncryptionAvailable();
      Object.assign(data, { serverUrl, deviceName, token: encrypted ? (await safeStorage.encryptStringAsync(token)).toString("base64") : token, encrypted });
      save();
      write(snapshotFile, "");
    },
    unpair() {
      delete data.token;
      delete data.encrypted;
      save();
      write(snapshotFile, "");
    },
    async credentials() {
      if (!data.token) return null;
      try {
        const token = data.encrypted ? (await safeStorage.decryptStringAsync(Buffer.from(data.token, "base64"))).result : data.token;
        return { serverUrl: data.serverUrl, token, snapshot: read(snapshotFile) || undefined };
      } catch {
        return null; // boshqa foydalanuvchidan ko‘chirilgan fayl
      }
    },
    saveSnapshot: (body) => write(snapshotFile, body),
  };
}
