// Emulator yoki USB bilan ulangan telefonda ilovani tekshiradi: node test/emulator.mjs Darcha.apk
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const APP = "uz.darcha.app";
const SITE = "https://darcha.vercel.app";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();
const shell = (command) => adb("shell", command);
const failures = [];
const report = [];
const note = (line) => {
  report.push(line);
  console.log(line);
};
const check = (name, ok, detail = "") => {
  note(`${ok ? "OK  " : "XATO"} ${name} ${ok ? "" : detail}`.trimEnd());
  if (!ok) failures.push(name);
};
/** GitHub’da natija jurnalga kirmasdan, yig‘ish sahifasining o‘zida ko‘rinadi. */
function finish() {
  note(failures.length ? `${failures.length} ta tekshiruv o‘tmadi` : "Hammasi o‘tdi");
  if (process.env.GITHUB_ACTIONS) console.log(`::${failures.length ? "error" : "notice"} title=Emulator sinovi::${report.join("\n").replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A")}`);
  process.exit(failures.length ? 1 : 0);
}
process.on("uncaughtException", (error) => {
  check("sinov oxirigacha yetdi", false, String(error?.stack ?? error).slice(0, 600));
  finish();
});
const shot = (name) => writeFileSync(new URL(`./${name}.png`, import.meta.url), execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1 << 26 }));

async function until(work, ms = 45_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await work();
      if (last) return last;
    } catch (error) {
      last = error.message;
    }
    await wait(700);
  }
  note(`     kutilgan holat kelmadi, oxirgisi: ${String(last).slice(0, 300)}`);
  return null;
}

/** WebView’ga DevTools orqali ulanadi. Release APK’da bu faqat "google_apis" emulatorida ochiq, oddiy telefonda yopiq. */
async function open() {
  shell(`am start -W -n ${APP}/.MainActivity`);
  const pid = await until(() => shell(`pidof ${APP}`));
  adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
  const target = await until(async () => (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t) => t.type === "page"));
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => Object.assign(ws, { onopen: resolve, onerror: reject }));
  let sequence = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message.result ?? message);
    waiting.delete(message.id);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      waiting.set(id, resolve);
      setTimeout(() => reject(new Error(`${method}: javob yo‘q`)), 15_000).unref();
      ws.send(JSON.stringify({ id, method, params }));
    });
  const run = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value;
  return { send, run, close: () => ws.close() };
}

const inFront = () => shell("dumpsys activity activities | grep -E 'ResumedActivity' | head -3");

adb("install", "-r", process.argv[2]);
shell(`pm clear ${APP}`);
// Butun ekran birinchi marta ochilganda chiqadigan tizim oynasi "orqaga" bosilishini o‘ziga oladi
shell("settings put secure immersive_mode_confirmations confirmed");

let app = await open();
check("kirilmagan bo‘lsa, kirish sahifasi ochiladi", await until(async () => (await app.run("location.href")) === `${SITE}/login`), await app.run("location.href + ' | ' + document.title"));
const agent = await app.run("navigator.userAgent");
note(`     ${agent}`);
check("sayt ilovani taniydi", agent.includes("DarchaApp/"));
await wait(3000);
shot("1-kirish");

// Haqiqiy hisob ishlatilmaydi: xuddi kirish cookie’sidek saqlanadigan sinov cookie’si yoziladi
await app.send("Network.setCookie", { name: "darcha_sinov", value: "saqlandi", url: SITE, httpOnly: true, secure: true, sameSite: "Lax", expires: Date.now() / 1000 + 400 * 86_400 });
await app.run("localStorage.setItem('darcha:sinov', 'saqlandi')");
await wait(1500);
app.close();
shell("input keyevent KEYCODE_HOME");
await wait(2500);
shell(`am force-stop ${APP}`);
await wait(1000);
app = await open();
await until(async () => (await app.run("location.host")) === "darcha.vercel.app");
const { cookies = [] } = await app.send("Network.getCookies", { urls: [SITE] });
const saved = cookies.find((cookie) => cookie.name === "darcha_sinov");
check("cookie ilova butunlay o‘chib yonganda saqlanadi", saved?.value === "saqlandi" && saved.httpOnly && !saved.session);
check("localStorage saqlanadi", (await app.run("localStorage.getItem('darcha:sinov')")) === "saqlandi");

await app.run(`location.assign("${SITE}/register")`);
check("sayt ichidagi havola ilovada ochiladi", (await until(async () => (await app.run("location.pathname")) === "/register")) && inFront().includes(APP));
shell("input keyevent KEYCODE_BACK");
check("orqaga tugmasi oldingi sahifaga qaytaradi", await until(async () => (await app.run("location.pathname")) === "/login"));

shell(`pm grant ${APP} android.permission.RECORD_AUDIO`);
check("mikrofon ochiladi", (await app.run("navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'ha'; }, (e) => e.name)")) === "ha");
check(
  "surat galereyaga saqlanadi",
  (await app.run(`(() => { const id = DarchaAndroid.begin("darcha-sinov.jpg", "image/jpeg"); return Boolean(id) && DarchaAndroid.append(id, btoa("sinov")) && DarchaAndroid.finish(id); })()`)) &&
    shell("ls /sdcard/Pictures/Darcha").includes("darcha-sinov"),
);

await app.run("document.documentElement.requestFullscreen()");
check("butun ekran ochiladi", await until(() => app.run("Boolean(document.fullscreenElement)"), 8000));
await wait(1000);
const focus = () => shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'").replace(/\s+/g, " ");
const before = focus();
shell("input keyevent KEYCODE_BACK");
check("orqaga tugmasi butun ekrandan chiqaradi", await until(async () => !(await app.run("Boolean(document.fullscreenElement)")), 8000), `oldin: ${before} | keyin: ${focus()}`);

await app.run(`location.assign("https://github.com/KatsureDigital/darcha-app")`);
check("tashqi havola boshqa ilovada ochiladi", await until(() => !inFront().includes(APP), 15_000));
check("ilova o‘z sahifasida qoladi", (await app.run("location.host")) === "darcha.vercel.app");
app.close();

shell(`am force-stop ${APP}`);
shell("svc wifi disable");
shell("svc data disable");
await wait(4000);
app = await open();
check("internet yo‘q bo‘lsa, tushunarli sahifa chiqadi", await until(async () => (await app.run("document.title")) === "Darcha: aloqa yoʻq"));
shot("2-aloqa-yoq");
app.close();
shell("svc wifi enable");
shell("svc data enable");

finish();
