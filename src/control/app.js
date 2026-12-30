import { Link } from "./link.js";
import { MicChannel } from "./mic.js";
import { MotionWatcher } from "./motion.js";
import { Peers } from "./peers.js";
import { Speaker } from "./speaker.js";

const { darcha } = window;
const $ = (id) => document.getElementById(id);
const SIZES = { hd: { width: 1280, height: 720 }, fhd: { width: 1920, height: 1080 } };
const SWITCHES = ["launchAtLogin", "autoStart", "keepAwake", "allowRemote"];
const PAIR_ERRORS = {
  "bad-url": "Server manzili notoʻgʻri yozilgan. Namuna: darcha-signal.onrender.com",
  "insecure-url": "Server manzili https:// bilan boshlanishi kerak.",
  "bad-code": "Kod notoʻgʻri yoki muddati tugagan. Saytdan yangi kod oling.",
  "bad-server": "Bu manzilda Darcha serveri topilmadi. Manzilni tekshiring.",
  locked: "Urinishlar juda koʻp. Bir daqiqadan soʻng qayta urining.",
  unreachable: "Serverga ulanib boʻlmadi. Internet va server manzilini tekshiring.",
};

let config;
let settings = { quality: "hd", volume: 100, chimeVolume: 100, boostSystemVolume: true, micGain: 100, noiseSuppression: true, motion: "off" };
let version = "";
let onWindows = true;
let cameras = [];
let media = null; // hozir efirdagi oqim
let session = null; // oxirgi boshlangan urinish
let starting = false;
let viewers = [];
let talkers = new Map();
let overlay = null;
let overlayTimer = 0;
let speaking = 0;
let battery = null;
let system = null;

const speaker = new Speaker();
const microphone = new MicChannel();
const motion = new MotionWatcher(() => link.send({ t: "motion" }));
const peers = new Peers({
  signal: (peerId, data) => link.send({ t: "signal", peerId, data }),
  voice: (peerId, track) => speaker.addVoice(peerId, track),
  gone: (peerId) => {
    speaker.removeVoice(peerId);
    setTalking(peerId, null);
  },
});
const link = new Link(deviceState);

// ------------------------------------------------------------------ holat

function deviceState() {
  return {
    streaming: Boolean(media),
    quality: settings.quality,
    hasVideo: Boolean(media?.getVideoTracks().length),
    hasAudio: Boolean(media?.getAudioTracks().length),
    overlay,
    speaking: speaking > 0,
    battery: battery && { level: Math.round(battery.level * 100), charging: battery.charging },
    system,
    version,
    remote: Boolean(config?.allowRemote),
    cameras,
    cameraId: media?.getVideoTracks()[0]?.getSettings().deviceId ?? config?.cameraId ?? null,
  };
}

function publish() {
  watchMotion();
  link.send({ t: "state", state: deviceState() });
  render();
}

function render() {
  const live = Boolean(media);
  document.body.toggleAttribute("data-live", live);
  $("toggle").setAttribute("aria-pressed", String(live));
  $("toggle").disabled = starting;
  $("toggle-label").textContent = starting ? "Yoqilmoqda" : live ? "Toʻxtatish" : "Efirni boshlash";
  $("stream-line").textContent = !live ? "Efir oʻchiq" : viewers.length ? "Hozir uyni koʻrishyapti" : "Efirda, hozir hech kim koʻrmayapti";
  $("r-viewers").textContent = !viewers.length ? "Hech kim" : viewers.length === 1 ? viewers[0].label : `${viewers.length} kishi`;
  $("r-viewers").title = viewers.map((v) => v.label).join(", ");
  const server = { online: ["Ulangan", "ok"], connecting: ["Ulanmoqda", "off"], offline: ["Aloqa yoʻq", "bad"], revoked: ["Uzilgan", "bad"] }[link.status ?? "connecting"];
  $("r-server").textContent = server[0];
  $("r-server").dataset.tone = server[1];
  $("device-name").textContent = config?.paired ? config.deviceName : "";
  for (const input of document.querySelectorAll("[name=quality]")) input.checked = input.value === settings.quality;
  const talking = [...talkers.values()];
  $("talking").hidden = !talking.length;
  $("talking").querySelector("span").textContent = "Siz bilan gaplashyapti";
  darcha.status({ streaming: live, viewers: viewers.length, online: link.online, label: viewers.at(-1)?.label });
}

function notice(text, tone = "bad") {
  $("notice").hidden = !text;
  $("notice").textContent = text ?? "";
  $("notice").dataset.tone = tone;
}

function show(view) {
  document.body.dataset.view = view;
  $("pair").hidden = view !== "pair";
  $("studio").hidden = view !== "studio";
}

// ------------------------------------------------------------------- efir

/**
 * Aynan tanlangan qurilmani ochadi. "ideal" yetarli emas: aniqligi pastroq kamera tanlansa, brauzer baribir boshqasini beradi.
 * Tanlangani uzib qo‘yilgan bo‘lsa, tizimdagi boshqasi ishlaydi.
 */
async function openChosen(kind, id, options, limit) {
  if (!id) return open({ [kind]: options }, limit);
  try {
    return await open({ [kind]: { ...options, deviceId: { exact: id } } }, limit);
  } catch (error) {
    if (!["OverconstrainedError", "NotFoundError"].includes(error.name)) throw error;
    return open({ [kind]: options }, limit);
  }
}

/** Qotib qolgan drayver efirni abadiy kuttirmasin. Muddatdan keyin kelgan qurilma darhol yopiladi. */
function open(constraints, limit) {
  const opening = navigator.mediaDevices.getUserMedia(constraints).then((stream) => stream.getTracks()[0]);
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new DOMException("Qurilma javob bermadi", "TimeoutError"));
    }, limit);
    opening.then((track) => (late ? track.stop() : resolve(track)), reject).finally(() => clearTimeout(timer));
  });
}

async function openCamera() {
  const { width, height } = SIZES[settings.quality];
  const track = await openChosen("video", config.cameraId, { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30, max: 30 } }, 25_000);
  retry.cameraWorked = true;
  return track;
}

const openMic = () => openChosen("audio", config.micId, { echoCancellation: true, noiseSuppression: settings.noiseSuppression, autoGainControl: true }, 60_000);

function explain(error) {
  switch (error?.name) {
    case "NotFoundError":
      return "Kamera topilmadi. Ulanganini tekshiring.";
    case "NotReadableError":
      return "Kamera boshqa dasturda band (Zoom, Teams yoki brauzer). Oʻsha dasturni yoping.";
    case "NotAllowedError":
      return onWindows ? "Windows kameraga ruxsat bermadi. Sozlamalar, Maxfiylik, Kamera boʻlimida “Ish stoli ilovalari”ni yoqing." : "Tizim kameraga ruxsat bermadi. Foydalanuvchingiz “video” guruhida ekanini tekshiring.";
    default:
      return "Kamera ishga tushmadi. Uni qayta ulab koʻring.";
  }
}

const currentTracks = () => ({ video: media?.getVideoTracks()[0] ?? null, audio: microphone.through(media?.getAudioTracks()[0] ?? null) });
const watchMotion = () => motion.watch(media?.getVideoTracks()[0] ?? null, settings.motion);

const retry = { timer: 0, count: 0, cameraWorked: false };
const nextDelay = () => Math.min(30_000, 2000 * 2 ** retry.count++);

/** Kamera xizmati qulagan bo‘lsa, kamera faqat dastur qayta ochilganda ko‘rinadi. */
const relaunched = async (error) => retry.count >= 2 && error.name === "NotFoundError" && darcha.relaunch(retry.cameraWorked);

function healthy(stream) {
  notice();
  setTimeout(() => session === stream && (retry.count = 0), 30_000);
}

/** Kamera kutilmaganda uzilsa, uyda hech kim bo‘lmasa ham efir o‘zi tiklanadi. */
function recover(reason) {
  notice(`${reason} Dastur oʻzi qayta ulanishga urinyapti.`);
  clearTimeout(retry.timer);
  retry.timer = setTimeout(() => startStream(true), nextDelay());
}

/** Mikrofon ishlayapti, kamera esa yo‘q: suhbat uzilmasin, faqat kamera qayta sinaladi. */
async function cameraLater(stream, attach, error) {
  if (await relaunched(error)) return;
  if (session !== stream) return;
  notice(`${explain(error)} Hozircha faqat ovoz uzatilyapti, kamerani dastur oʻzi qayta sinaydi.`);
  clearTimeout(retry.timer);
  retry.timer = setTimeout(async () => {
    try {
      await attach(await openCamera());
      if (session === stream) healthy(stream);
    } catch (next) {
      if (session === stream) cameraLater(stream, attach, next);
    }
  }, nextDelay());
}

async function startStream(automatic = false) {
  if (starting) return;
  clearTimeout(retry.timer);
  if (!automatic) retry.count = 0;
  starting = true;
  notice();
  render();
  const stream = new MediaStream();
  session = stream;
  const old = media;
  old?.getTracks().forEach((track) => track.stop());

  const attach = async (track) => {
    if (session !== stream) return track.stop();
    if (track.kind === "video") track.contentHint = "motion";
    track.onended = () => {
      if (media !== stream) return;
      stopStream();
      recover("Kamera yoki mikrofon uzildi.");
    };
    stream.addTrack(track);
    media = stream;
    starting = false;
    $("preview").srcObject = stream;
    await peers.setTracks(currentTracks(), settings.quality);
    publish();
  };

  // Mustaqil ochiladi: sekin mikrofon videoni kuttirib qo‘ymaydi.
  const video = openCamera();
  const audio = openMic();
  const slowMic = setTimeout(() => session === stream && notice("Mikrofon sekin ochilyapti. Ovoz tayyor boʻlishi bilan qoʻshiladi.", "info"), 5000);
  audio.finally(() => clearTimeout(slowMic)).catch(() => {});
  const [camera, mic] = await Promise.allSettled([video.then(attach), audio.then(attach)]);
  if (session !== stream) return;
  if (camera.reason && mic.reason) {
    if (automatic && (await relaunched(camera.reason))) return;
    media = null;
    starting = false;
    $("preview").srcObject = null;
    await peers.setTracks(currentTracks(), settings.quality);
    if (automatic) recover(explain(camera.reason));
    else notice(explain(camera.reason));
  } else if (camera.reason) {
    cameraLater(stream, attach, camera.reason);
  } else if (mic.reason) {
    notice("Mikrofon ishlamadi, efir ovozsiz ketyapti. Mikrofonni tekshiring yoki boshqasini tanlang.");
  } else {
    healthy(stream);
  }
  await listDevices();
  publish();
}

function stopStream() {
  session = null;
  starting = false;
  clearTimeout(retry.timer);
  media?.getTracks().forEach((track) => track.stop());
  media = null;
  $("preview").srcObject = null;
  peers.setTracks(currentTracks(), settings.quality);
  notice();
  publish();
}

const toggleStream = () => (media ? stopStream() : startStream());
const restartIfLive = () => media && startStream(true);

async function listDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const fill = (select, kind, saved, fallback) => {
    const items = devices.filter((d) => d.kind === kind && !["default", "communications"].includes(d.deviceId));
    select.replaceChildren(new Option(items.length ? "Tizim tanlagan" : fallback, ""), ...items.map((d, i) => new Option(d.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, "") || `${i + 1}-qurilma`, d.deviceId)));
    select.value = items.some((d) => d.deviceId === saved) ? saved : "";
  };
  cameras = devices.filter((d) => d.kind === "videoinput" && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, "") || `${i + 1}-kamera` }));
  fill($("camera"), "videoinput", config.cameraId, "Kamera topilmadi");
  fill($("mic"), "audioinput", config.micId, "Mikrofon topilmadi");
  fill($("speaker"), "audiooutput", config.speakerId, "Karnay topilmadi");
}

// -------------------------------------------------------------- buyruqlar

function setTalking(peerId, label) {
  if (label) talkers.set(peerId, label);
  else talkers.delete(peerId);
  render();
}

function loud(milliseconds = 0) {
  if (!settings.boostSystemVolume) return;
  darcha.boost();
  // Uzoq ovozda Windows balandligi erta qaytib ketmasin.
  for (let t = 4000; t < milliseconds; t += 4000) setTimeout(() => darcha.boost(), t);
}

let talkBoost = 0;
async function run(command, from, peerId) {
  switch (command.type) {
    case "text":
    case "image":
      clearTimeout(overlayTimer);
      await darcha.overlay({ ...command, from });
      overlay = command.type;
      if (command.seconds) overlayTimer = setTimeout(() => darcha.overlay(null), command.seconds * 1000);
      if (command.chime) loud(speaker.ring("soft"));
      return publish();
    case "clear":
      clearTimeout(overlayTimer);
      return darcha.overlay(null);
    case "chime":
      darcha.wake();
      return loud(speaker.ring(command.sound));
    case "stream":
      if (!command.on) return media ? stopStream() : undefined;
      if (!config.allowRemote) throw new Error("remote-off");
      return media ? undefined : void startStream(true);
    case "camera":
      if (!cameras.some((c) => c.id === command.id)) throw new Error("no-camera");
      config = await darcha.config({ cameraId: command.id });
      $("camera").value = command.id;
      return void restartIfLive();
    case "voice":
    case "speak": {
      speaking += 1;
      publish();
      const done = () => {
        speaking -= 1;
        publish();
      };
      try {
        const { note, finished } = await (command.type === "voice" ? speaker.playClip(command.audio) : speaker.speak(command));
        const keep = setInterval(loud, 3000);
        loud();
        finished.finally(() => {
          clearInterval(keep);
          done();
        });
        return note;
      } catch (error) {
        done();
        throw error;
      }
    }
    case "stop-speech":
      return speaker.stopSpeech();
    case "talking":
      setTalking(peerId, command.on ? from : null);
      clearInterval(talkBoost);
      if (talkers.size) {
        loud();
        talkBoost = setInterval(loud, 3000);
      }
  }
}

// ----------------------------------------------------------------- server

link.addEventListener("status", ({ detail }) => {
  if (detail !== "online") {
    viewers = [];
    peers.clear();
  }
  if (detail === "revoked") {
    if (media) stopStream();
    darcha.unpair().then((next) => {
      config = next;
      openPairing("Bu noutbuk panel roʻyxatida yoʻq. Yangi kod bilan qayta ulang.");
    });
  }
  render();
});

link.addEventListener("message", async ({ detail: m }) => {
  switch (m.t) {
    case "ready":
      config.deviceName = m.name;
      applySettings(m.settings);
      darcha.warmSpeech();
      return publish();
    case "settings":
      return applySettings(m.settings);
    case "renamed":
      config.deviceName = m.name;
      darcha.renamed(m.name);
      return render();
    case "viewers":
      viewers = m.viewers;
      return render();
    case "watch":
      return peers.add(m.peerId, m.iceServers).catch((error) => console.error("peer", error));
    case "leave":
      return peers.remove(m.peerId);
    case "signal":
      return peers.signal(m.peerId, m.data).catch((error) => console.error("signal", error));
    case "command":
      try {
        const note = await run(m.command, m.from, m.peerId);
        link.send({ t: "ack", peerId: m.peerId, id: m.id, ok: true, note: typeof note === "string" ? note : undefined });
      } catch (error) {
        link.send({ t: "ack", peerId: m.peerId, id: m.id, ok: false, note: error.message });
      }
  }
});

function applySettings(next) {
  const before = settings;
  settings = { ...settings, ...next };
  const reopen = settings.quality !== before.quality || settings.noiseSuppression !== before.noiseSuppression;
  speaker.setVolumes(settings);
  microphone.setLevel(settings.micGain);
  watchMotion();
  darcha.config({ quality: settings.quality });
  if (reopen) restartIfLive();
  render();
}

// ----------------------------------------------------------------- ulash

function openPairing(message = "") {
  const form = $("pair-form");
  form.serverUrl.value = config.serverUrl.replace(/^https:\/\//, "");
  form.name.value ||= config.deviceName;
  form.code.value = "";
  $("pair-error").textContent = message;
  show("pair");
  render();
  if (!form.serverUrl.value) $("server-field").open = true;
  (form.serverUrl.value ? form.code : form.serverUrl).focus();
}

$("pair-form").code.addEventListener("input", ({ target }) => {
  const typed = target.value.toUpperCase().replace(/[^0-9A-Z]/g, "");
  $("pair-error").textContent = typed.length > 8 ? "Ulash kodi 8 belgidan iborat. 20 belgili kod parolni tiklash uchun, u bu yerga yozilmaydi." : "";
  if (typed.length > 9) return void (target.value = ""); // uzun kod qo‘yildi: uning boshi ulash kodiga o‘xshab qolmasin
  const clean = typed.slice(0, 8);
  target.value = clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
});

$("pair-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector("button");
  button.disabled = true;
  button.textContent = "Ulanmoqda";
  $("pair-error").textContent = "";
  const waking = setTimeout(() => ($("pair-error").textContent = "Server uygʻonmoqda, bu bir daqiqagacha choʻzilishi mumkin."), 6000);
  const result = await darcha.pair({ serverUrl: form.serverUrl.value, code: form.code.value, name: form.name.value });
  clearTimeout(waking);
  button.disabled = false;
  button.textContent = "Ulash";
  if (!result.ok) {
    if (["bad-url", "insecure-url", "bad-server"].includes(result.reason)) $("server-field").open = true;
    return void ($("pair-error").textContent = PAIR_ERRORS[result.reason] ?? "Ulab boʻlmadi. Qayta urining.");
  }
  $("pair-error").textContent = "";
  config = result.config;
  show("studio");
  link.connect();
});

// -------------------------------------------------------------- interfeys

$("toggle").addEventListener("click", () => toggleStream());
$("hide").addEventListener("click", () => darcha.hide());
$("test-sound").addEventListener("click", () => speaker.ring("bell"));
$("unpair").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (!button.dataset.sure) {
    button.dataset.sure = "1";
    button.textContent = "Rostdan uzilsinmi? Yana bosing";
    return void setTimeout(() => {
      delete button.dataset.sure;
      button.textContent = "Paneldan uzish";
    }, 4000);
  }
  if (media) stopStream();
  link.disconnect();
  config = await darcha.unpair();
  openPairing();
});

for (const [id, key] of [["camera", "cameraId"], ["mic", "micId"], ["speaker", "speakerId"]])
  $(id).addEventListener("change", async ({ target }) => {
    config = await darcha.config({ [key]: target.value });
    if (id === "speaker") speaker.setDevice(target.value);
    else restartIfLive();
  });
for (const id of SWITCHES)
  $(id).addEventListener("change", async ({ target }) => {
    config = await darcha.config({ [id]: target.checked });
    if (id === "allowRemote") publish();
  });
for (const input of document.querySelectorAll("[name=quality]"))
  input.addEventListener("change", () => {
    applySettings({ quality: input.value });
    link.send({ t: "settings", patch: { quality: input.value } });
  });

navigator.mediaDevices.addEventListener("devicechange", listDevices);
window.addEventListener("online", () => link.online || (config.paired && link.connect()));
darcha.onEvent(({ type }) => {
  if (type === "toggle-stream") toggleStream();
  if (type === "resume" && config.paired) link.connect();
  if (type === "overlay-closed") {
    overlay = null;
    clearTimeout(overlayTimer);
    publish();
  }
});

// ---------------------------------------------------------- o‘lchovlar

const history = new Array(48).fill(0);
function drawSpark() {
  const canvas = $("spark");
  const g = canvas.getContext("2d");
  const { width, height } = canvas;
  const top = Math.max(500, ...history);
  g.clearRect(0, 0, width, height);
  g.beginPath();
  history.forEach((value, i) => g.lineTo((i / (history.length - 1)) * width, height - 4 - (value / top) * (height - 16)));
  g.strokeStyle = "rgba(255,180,84,0.75)";
  g.lineWidth = 3;
  g.stroke();
  g.lineTo(width, height);
  g.lineTo(0, height);
  g.fillStyle = "rgba(255,180,84,0.12)";
  g.fill();
}
setInterval(async () => {
  const kbps = peers.size ? await peers.measure().catch(() => 0) : 0;
  history.push(kbps);
  history.shift();
  $("r-traffic").textContent = kbps >= 1000 ? `${(kbps / 1000).toFixed(1).replace(".", ",")} Mbit/s` : `${Math.round(kbps)} kbit/s`;
  drawSpark();
}, 1000);

async function refreshSystem() {
  system = await darcha.system();
  if (link.online) publish();
}

// ----------------------------------------------------------------- start

async function main() {
  const { resume, ...boot } = await darcha.boot();
  config = boot.config;
  version = boot.version;
  onWindows = boot.platform === "win32";
  $("launch-label").textContent = onWindows ? "Windows bilan birga ishga tushsin" : "Kompyuter yonganda ishga tushsin";
  settings.quality = config.quality;
  for (const id of SWITCHES) $(id).checked = config[id];
  speaker.setVolumes(settings);
  speaker.setDevice(config.speakerId);
  battery = await navigator.getBattery?.().catch(() => null);
  for (const type of ["levelchange", "chargingchange"]) battery?.addEventListener(type, publish);
  await refreshSystem();
  setInterval(refreshSystem, 15_000);
  await listDevices();
  if (!config.paired) return openPairing();
  show("studio");
  link.connect();
  render();
  if (config.autoStart || resume) startStream(true);
}
main();
