import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, powerSaveBlocker, protocol, screen, session, Tray } from "electron";
import { createConfig } from "./config.js";
import { createNative } from "./native.js";
import { synthesize, warmSpeech } from "./tts.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ORIGIN = "app://darcha";
const asset = (name) => path.join(ROOT, "assets", name);
const windows = process.platform === "win32";
const windowIcon = asset(windows ? "icon.ico" : "icon.png");
const startHidden = process.argv.includes("--hidden");
/** Portable .exe va AppImage har safar vaqtinchalik papkaga ochiladi, shuning uchun asl fayl yo‘li kerak. */
const executable = process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath;
const RELAUNCH_GAP = 5 * 60 * 1000;

let config, native, tray, control, overlay, overlayReady;
let quitting = false;
let captureCrashed = false;
let blocker = null;
let status = { streaming: false, viewers: 0, online: false };

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setAppUserModelId("uz.darcha.desktop");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", showControl);
  app.on("before-quit", () => (quitting = true));
  app.on("will-quit", () => native?.stop());
  app.on("window-all-closed", () => {});
  app.on("child-process-gone", (_event, { serviceName, reason }) => {
    if (serviceName?.includes("VideoCapture") && reason !== "clean-exit") captureCrashed = true;
  });
  app.whenReady().then(main);
}

async function main() {
  config = createConfig();
  native = createNative();
  Menu.setApplicationMenu(null);
  serveFiles();
  lockDown();
  registerIpc();
  createTray();
  createControl();
  createOverlay();
  native.warm();
  applyKeepAwake();
  if (process.argv.includes("--smoke-test")) return smokeTest();
  powerMonitor.on("resume", () => control?.webContents.send("event", { type: "resume" }));
}

/** CI uchun: yig‘ilgan dastur haqiqatan ochilishini tekshirib, natijani chiqaradi va yopiladi. */
async function smokeTest() {
  const timer = setTimeout(() => app.exit(2), 45_000);
  const report = await control.webContents
    .executeJavaScript(
      `new Promise((resolve) => { const check = () => document.body.dataset.view === "loading" ? setTimeout(check, 100) : resolve({
        view: document.body.dataset.view, font: document.fonts.check("16px Onest"), cameras: document.querySelectorAll("#camera option").length,
        h264: RTCRtpSender.getCapabilities("video").codecs.some((c) => c.mimeType === "video/H264") }); check(); })`,
    )
    .catch((error) => ({ error: error.message }));
  await overlayReady;
  const speech = await synthesize({ text: "Salom", lang: "uz", voice: "female", rate: 1, pitch: 0 }).then((b) => b.length, (error) => error.message);
  console.log(`DARCHA-SMOKE ${JSON.stringify({ ...report, speech, version: app.getVersion(), platform: process.platform })}`);
  clearTimeout(timer);
  app.exit(report.view === "pair" && report.h264 ? 0 : 1);
}

// ------------------------------------------------------------- xavfsizlik

/** Faqat src/, assets/ va shrift fayllarini app:// orqali beradi. */
function serveFiles() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
  const roots = { ui: path.join(ROOT, "src"), assets: path.join(ROOT, "assets"), fonts: path.join(ROOT, "node_modules/@fontsource-variable/onest/files") };
  protocol.handle("app", async (request) => {
    const { host, pathname } = new URL(request.url);
    const [, area, ...rest] = decodeURIComponent(pathname).split("/");
    const base = host === "darcha" && Object.hasOwn(roots, area) ? roots[area] : null;
    const file = base && path.join(base, ...rest);
    const type = file && types[path.extname(file)];
    if (!type || !file.startsWith(base + path.sep) || (area === "ui" && file.startsWith(path.join(base, "main")))) return new Response(null, { status: 404 });
    try {
      return new Response(await readFile(file), {
        headers: {
          "Content-Type": `${type}; charset=utf-8`,
          "Content-Security-Policy":
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src wss: ws://localhost:* ws://127.0.0.1:*; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function lockDown() {
  const allowed = new Set(["media", "speaker-selection"]);
  const trusted = (url) => typeof url === "string" && url.startsWith(`${ORIGIN}`);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(allowed.has(permission) && trusted(contents?.getURL())));
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin) => allowed.has(permission) && trusted(contents?.getURL() || origin));
  app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });
}

// ---------------------------------------------------------------- oynalar

const preferences = (preload) => ({
  preload: path.join(ROOT, "src", preload),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  backgroundThrottling: false,
  autoplayPolicy: "no-user-gesture-required",
  spellcheck: false,
});

function createControl() {
  control = new BrowserWindow({
    width: 1040,
    height: 716,
    minWidth: 900,
    minHeight: 660,
    show: false,
    title: "Darcha",
    icon: windowIcon,
    backgroundColor: "#0B1020",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#00000000", symbolColor: "#93A0BD", height: 44 },
    webPreferences: preferences("control/preload.cjs"),
  });
  control.loadURL(`${ORIGIN}/ui/control/index.html`);
  control.once("ready-to-show", () => startHidden || control.show());
  control.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    hideControl();
  });
}

function showControl() {
  if (!control) return;
  if (control.isMinimized()) control.restore();
  control.show();
  control.focus();
}

function hideControl() {
  control.hide();
  if (config.get("trayHintShown")) return;
  config.set("trayHintShown", true);
  notify("Darcha orqa fonda ishlayapti", windows ? "Ochish uchun soat yonidagi belgini bosing. Toʻliq yopish: belgi ustida oʻng tugma, soʻng “Chiqish”." : "Ochish uchun paneldagi belgini bosing yoki Darchani qayta ishga tushiring.");
}

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const note = new Notification({ title, body, icon: asset("icon.png"), silent: true });
  note.on("click", showControl);
  note.show();
}

/** Xabar oynasi oldindan yaratilib, yashirin turadi: xabar kelganda darhol ochiladi. */
function createOverlay() {
  const window = new BrowserWindow({
    ...screen.getPrimaryDisplay().bounds,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    skipTaskbar: true,
    title: "Darcha xabari",
    icon: windowIcon,
    backgroundColor: "#0B1020",
    webPreferences: preferences("overlay/preload.cjs"),
  });
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    clearOverlay();
  });
  overlay = window;
  overlayReady = window.loadURL(`${ORIGIN}/ui/overlay/index.html`);
}

/** Uydagilar uchun butun ekranli xabar. */
async function showOverlay(payload) {
  native.wake();
  await overlayReady;
  overlay.webContents.send("show", payload);
  if (!overlay.isVisible()) {
    overlay.setFullScreen(false);
    overlay.setBounds(screen.getPrimaryDisplay().bounds); // ekran o‘lchami o‘zgargan bo‘lishi mumkin
    overlay.setAlwaysOnTop(true, "screen-saver");
    overlay.show();
    overlay.setFullScreen(true);
  }
  overlay.focus();
}

function clearOverlay() {
  if (!overlay.isVisible()) return;
  overlay.hide();
  overlay.webContents.send("show", null);
  control.webContents.send("event", { type: "overlay-closed" });
}

// ------------------------------------------------------------------- tray

const trayIcon = (name) => nativeImage.createFromPath(asset(`tray-${name}.png`));

function createTray() {
  tray = new Tray(trayIcon("off"));
  tray.on("click", showControl);
  updateTray();
}

function updateTray() {
  const { streaming, viewers, online } = status;
  tray.setImage(trayIcon(viewers && streaming ? "viewer" : streaming ? "live" : "off"));
  const line = !streaming ? "Efir oʻchiq" : viewers ? `Efirda, ${viewers} kishi koʻryapti` : "Efirda";
  tray.setToolTip(`Darcha: ${line}${online ? "" : " (server bilan aloqa yoʻq)"}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: line, enabled: false },
      { type: "separator" },
      { label: "Darchani ochish", click: showControl },
      { label: streaming ? "Efirni toʻxtatish" : "Efirni boshlash", enabled: Boolean(config.get("token")), click: () => control.webContents.send("event", { type: "toggle-stream" }) },
      { type: "separator" },
      { label: "Chiqish", click: () => app.quit() },
    ]),
  );
}

function applyKeepAwake() {
  const wanted = config.get("keepAwake") && Boolean(config.get("token"));
  if (wanted && blocker === null) blocker = powerSaveBlocker.start("prevent-app-suspension");
  if (!wanted && blocker !== null) {
    powerSaveBlocker.stop(blocker);
    blocker = null;
  }
}

async function applyLaunchAtLogin() {
  const openAtLogin = config.get("launchAtLogin");
  const args = app.isPackaged ? ["--hidden"] : [ROOT, "--hidden"];
  if (windows) return app.setLoginItemSettings({ openAtLogin, path: executable, args });
  // Linux: barcha ish stollari ~/.config/autostart papkasini o‘qiydi.
  const folder = path.join(app.getPath("appData"), "autostart");
  const file = path.join(folder, "darcha.desktop");
  if (!openAtLogin) return rm(file, { force: true });
  const quoted = [executable, ...args].map((part) => `"${part.replace(/(["\\`$])/g, "\\$1").replace(/%/g, "%%")}"`).join(" ");
  await mkdir(folder, { recursive: true });
  await writeFile(file, `[Desktop Entry]\nType=Application\nName=Darcha\nExec=${quoted}\nX-GNOME-Autostart-enabled=true\n`);
}

/**
 * Chromium’ning kamera xizmati qulasa, u kamerani dastur yopilguncha qayta ko‘rmay qolishi mumkin.
 * Dasturni qayta ochib, efirni davom ettiramiz. Halqaga tushmaslik uchun 5 daqiqada bir martadan ko‘p emas.
 */
function relaunch(cameraWorked) {
  if (!cameraWorked && !captureCrashed) return false; // kamera shunchaki yo‘q, qayta ochish yordam bermaydi
  if (Date.now() - (config.get("relaunchedAt") ?? 0) < RELAUNCH_GAP) return false;
  config.set("relaunchedAt", Date.now());
  const args = process.argv.slice(1).filter((arg) => arg !== "--hidden" && arg !== "--resume");
  app.relaunch({
    execPath: executable,
    args: [...args, "--resume", ...(control.isVisible() ? [] : ["--hidden"])],
  });
  app.quit();
  return true;
}

// -------------------------------------------------------------------- IPC

function registerIpc() {
  const handle = (channel, listener) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== control?.webContents) throw new Error("ruxsat yo‘q");
      return listener(...args);
    });

  handle("boot", () => ({ config: config.public, version: app.getVersion(), platform: process.platform, resume: process.argv.includes("--resume") }));
  handle("relaunch", relaunch);
  handle("config", (patch) => {
    config.patch(patch);
    if ("launchAtLogin" in patch) applyLaunchAtLogin().catch((error) => console.error("Avtomatik ishga tushirish yozilmadi:", error.message));
    if ("keepAwake" in patch) applyKeepAwake();
    return config.public;
  });
  handle("credentials", () => config.credentials());
  handle("snapshot", (data) => typeof data === "string" && data.length < 600_000 && config.saveSnapshot(data));
  handle("pair", pair);
  handle("unpair", () => {
    config.unpair();
    applyKeepAwake();
    updateTray();
    return config.public;
  });
  handle("renamed", (name) => config.set("deviceName", String(name).slice(0, 40)));
  handle("system", systemInfo);
  handle("hide", hideControl);
  handle("overlay", (payload) => (payload ? showOverlay(payload) : clearOverlay()));
  handle("speech", (request) => synthesize(request));
  handle("warm-speech", () => void warmSpeech());
  handle("boost", (level) => native.boost(level));
  handle("wake", () => native.wake());
  handle("status", (next) => {
    const joined = next.streaming && next.viewers > status.viewers;
    status = next;
    updateTray();
    // Uydagilar kuzatuv boshlanganini doim ko‘radi.
    if (joined && !control.isFocused()) notify("Kimdir uyga qarayapti", next.label ? `Kuzatuvchi: ${next.label}` : "Kamera efirda.");
  });
  ipcMain.on("overlay-close", (event) => event.sender === overlay.webContents && clearOverlay());
}

/** @returns {{ok: true, config} | {ok: false, reason: string}} */
async function pair({ serverUrl, code, name }) {
  let url;
  try {
    const raw = String(serverUrl).trim();
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw.replace(/^ws/i, "http") : `https://${raw}`);
  } catch {
    return { ok: false, reason: "bad-url" };
  }
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return { ok: false, reason: "insecure-url" };
  try {
    const response = await net.fetch(`${url.origin}/api/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name }),
      signal: AbortSignal.timeout(75_000), // bepul server uyg‘onishi ~1 daqiqa olishi mumkin
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.token) return { ok: false, reason: result.error ?? "bad-server" };
    await config.pair({ serverUrl: url.origin, deviceName: result.name, token: result.token });
    applyKeepAwake();
    updateTray();
    return { ok: true, config: config.public };
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}

let lastCpu = null;
function systemInfo() {
  const total = os.cpus().reduce(
    (sum, { times }) => ({ idle: sum.idle + times.idle, all: sum.all + times.user + times.nice + times.sys + times.idle + times.irq }),
    { idle: 0, all: 0 },
  );
  const delta = lastCpu && total.all > lastCpu.all ? 1 - (total.idle - lastCpu.idle) / (total.all - lastCpu.all) : null;
  lastCpu = total;
  return {
    host: os.hostname(),
    os: os.version(),
    cpu: delta === null ? null : Math.round(delta * 100),
    memory: Math.round((1 - os.freemem() / os.totalmem()) * 100),
    uptime: Math.round(os.uptime()),
  };
}
