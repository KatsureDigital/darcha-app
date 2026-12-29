import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";

const RESTORE_AFTER = 6000;

/** PowerShell yordamchisi bilan ishlaydi. U ishlamasa ham dasturning qolgan qismi ishlayveradi. */
export function createNative() {
  const script = app.isPackaged
    ? path.join(process.resourcesPath, "helper.ps1")
    : path.join(path.dirname(fileURLToPath(import.meta.url)), "helper.ps1");
  let child = null;
  let restoreTimer = null;
  let crashes = 0;

  function start() {
    if (process.platform !== "win32" || crashes >= 3) return null;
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
    /** Ovozni vaqtincha ko‘taradi va jimlikdan so‘ng avvalgi holatiga qaytaradi. */
    boost(level = 85) {
      clearTimeout(restoreTimer);
      command(`boost ${Math.round(level)}`);
      restoreTimer = setTimeout(() => command("restore"), RESTORE_AFTER);
    },
    stop() {
      clearTimeout(restoreTimer);
      child?.stdin.end(); // yordamchi yopilishdan oldin ovozni tiklaydi
      child = null;
    },
  };
}
