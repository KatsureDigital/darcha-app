import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";

const RESTORE_AFTER = 6000;

/** Tizim ovozi va ekranni uyg‘otish. Yordamchi ishlamasa ham dasturning qolgan qismi ishlayveradi. */
export function createNative() {
  const helper = process.platform === "win32" ? windowsHelper() : linuxHelper();
  let restoreTimer = null;
  return {
    warm: helper.warm,
    wake: helper.wake,
    /** Ovozni vaqtincha ko‘taradi va jimlikdan so‘ng avvalgi holatiga qaytaradi. */
    boost(level = 85) {
      clearTimeout(restoreTimer);
      helper.boost(Math.min(100, Math.max(0, Math.round(Number(level) || 85))));
      restoreTimer = setTimeout(helper.restore, RESTORE_AFTER);
    },
    stop() {
      clearTimeout(restoreTimer);
      helper.stop();
    },
  };
}

/** Windows: Core Audio bilan PowerShell yordamchisi orqali ishlaydi. */
function windowsHelper() {
  const script = app.isPackaged
    ? path.join(process.resourcesPath, "helper.ps1")
    : path.join(path.dirname(fileURLToPath(import.meta.url)), "helper.ps1");
  let child = null;
  let crashes = 0;

  function start() {
    if (crashes >= 3) return null;
    const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    const proc = spawn(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    proc.stdout.on("data", (data) => /^error/m.test(data) && console.error("helper:", String(data).trim()));
    proc.stdin.on("error", () => {});
    proc.on("error", (error) => console.error("helper ishga tushmadi:", error.message));
    proc.on("exit", (code) => {
      if (child === proc) child = null;
      if (code) crashes += 1;
    });
    return proc;
  }

  const command = (line) => {
    child ??= start();
    if (child?.stdin.writable) child.stdin.write(`${line}\n`);
  };
  return {
    warm: () => (child ??= start()),
    wake: () => command("wake"),
    boost: (level) => command(`boost ${level}`),
    restore: () => command("restore"),
    stop() {
      child?.stdin.end(); // yordamchi yopilishdan oldin ovozni tiklaydi
      child = null;
    },
  };
}

/** Linux: PulseAudio va PipeWire ikkalasida ham bor "pactl", ekran uchun D-Bus va xset. */
function linuxHelper() {
  const SINK = "@DEFAULT_SINK@";
  const run = (file, args) => new Promise((resolve) => execFile(file, args, { timeout: 3000, env: { ...process.env, LC_ALL: "C" } }, (error, stdout) => resolve(error ? null : stdout)));
  let saved = null;
  let queue = Promise.resolve();
  const enqueue = (work) => (queue = queue.then(work).catch(() => {}));

  async function read() {
    const [volume, mute] = await Promise.all([run("pactl", ["get-sink-volume", SINK]), run("pactl", ["get-sink-mute", SINK])]);
    const level = Number(volume?.match(/(\d+)%/)?.[1] ?? NaN);
    return Number.isFinite(level) ? { level, muted: /yes/.test(mute ?? "") } : null;
  }
  async function restore() {
    if (!saved) return;
    const { level, muted, applied } = saved;
    saved = null;
    // Uydagilar ovozni qo‘lda o‘zgartirgan bo‘lsa, ularning tanlovi qoladi.
    if (Math.abs(((await read())?.level ?? -99) - applied) > 2) return;
    await run("pactl", ["set-sink-volume", SINK, `${level}%`]);
    if (muted) await run("pactl", ["set-sink-mute", SINK, "1"]);
  }
  return {
    warm() {},
    wake() {
      void run("dbus-send", ["--session", "--dest=org.freedesktop.ScreenSaver", "--type=method_call", "/ScreenSaver", "org.freedesktop.ScreenSaver.SimulateUserActivity"]);
      void run("xset", ["dpms", "force", "on"]);
    },
    boost: (level) =>
      enqueue(async () => {
        const now = await read();
        if (!now) return;
        saved ??= { ...now, applied: now.level };
        if (now.muted) await run("pactl", ["set-sink-mute", SINK, "0"]);
        if (now.level < level) await run("pactl", ["set-sink-volume", SINK, `${level}%`]);
        saved.applied = Math.max(now.level, level);
      }),
    restore: () => enqueue(restore),
    stop: () => enqueue(restore),
  };
}
