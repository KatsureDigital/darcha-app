// Android ilovaning doimiy imzo kalitini yaratadi va GitHub’ga kiritishga yordam beradi: node scripts/kalit.mjs
// Kalit va parol faqat shu kompyuterdagi "Darcha-kalit" papkasida turadi, ekranga chiqarilmaydi, repozitoriyga tushmaydi.
import { spawnSync } from "node:child_process";
import { randomBytes, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";

const SECRET = "DARCHA_SIGNING";
const PAGE = "https://github.com/KatsureDigital/darcha-app/settings/secrets/actions/new";
const at = process.argv.indexOf("--papka");
const folder = at > 0 ? path.resolve(process.argv[at + 1]) : path.join(homedir(), "Darcha-kalit");
const quiet = process.argv.includes("--faqat-yaratish");
const keyFile = path.join(folder, "darcha.p12");
const passwordFile = path.join(folder, "parol.txt");
const windows = process.platform === "win32";

const stop = (message) => {
  console.error(`\nXATO: ${message}`);
  process.exit(1);
};

/** Windows’da openssl PATH’da bo‘lmaydi, lekin Git bilan birga o‘rnatiladi. */
function findOpenssl() {
  const places = ["openssl"];
  if (windows) {
    const roots = [process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")].filter(Boolean);
    for (const root of roots) for (const bin of ["usr/bin", "ucrt64/bin", "mingw64/bin"]) places.push(path.join(root, "Git", bin, "openssl.exe"));
  }
  return places.find((place) => spawnSync(place, ["version"]).status === 0) ?? stop("openssl topilmadi. Git’ni oʻrnating: https://git-scm.com");
}

const openssl = findOpenssl();
function ssl(args, input, password) {
  const { status, stdout, stderr } = spawnSync(openssl, args, { input, env: { ...process.env, DARCHA_P: password } });
  if (status !== 0) stop(`openssl: ${stderr}`);
  return stdout;
}

if (existsSync(keyFile) !== existsSync(passwordFile)) stop(`${folder} papkasida kalit yoki parol yetishmaydi. Zaxira nusxadan ikkala faylni ham qaytaring.`);
if (existsSync(keyFile)) {
  console.log("Kalit allaqachon bor, oʻsha ishlatiladi.");
} else {
  console.log("Kalit yaratilyapti...");
  const password = randomBytes(24).toString("hex");
  // Shifrlanmagan kalit diskka yozilmaydi, bir buyruqdan ikkinchisiga xotira orqali o‘tadi
  const pem = ssl(["req", "-x509", "-newkey", "rsa:4096", "-sha256", "-nodes", "-days", "10000", "-subj", "/CN=Darcha", "-keyout", "-", "-out", "-"]);
  const store = ssl(["pkcs12", "-export", "-name", "darcha", "-passout", "env:DARCHA_P"], pem, password);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(keyFile, store, { flag: "wx", mode: 0o600 });
  writeFileSync(passwordFile, password, { flag: "wx", mode: 0o600 });
}

const password = readFileSync(passwordFile, "utf8").trim();
const store = readFileSync(keyFile);
const certificate = new X509Certificate(ssl(["pkcs12", "-nokeys", "-passin", "env:DARCHA_P"], store, password));
const print = certificate.fingerprint256.replaceAll(":", "").toLowerCase();
// Sertifikat izi maxfiy emas: GitHub APK aynan shu kalit bilan imzolanganini shu fayl bo‘yicha tekshiradi
if (at < 0) writeFileSync(new URL("../imzo.sha256", import.meta.url), `${print}\n`);
console.log(`Kalit papkasi: ${folder}`);
console.log(`Sertifikat izi (maxfiy emas): ${print}`);
if (quiet) process.exit(0);

const copy = (text) => {
  const [command, ...args] = windows ? ["clip"] : process.platform === "darwin" ? ["pbcopy"] : ["xclip", "-selection", "clipboard"];
  if (spawnSync(command, args, { input: text, stdio: ["pipe", "ignore", "ignore"] }).status !== 0) stop("buferga nusxalab boʻlmadi");
};
const prompt = createInterface({ input: process.stdin, output: process.stdout });
if (windows) spawnSync("rundll32", ["url.dll,FileProtocolHandler", PAGE]);
console.log(`\nBrauzerda GitHub sahifasi ochiladi (ochilmasa: ${PAGE})`);
copy(SECRET);
await prompt.question(`\n1. "Name" maydoniga Ctrl+V bosing (${SECRET} chiqadi). Keyin shu yerda Enter bosing. `);
copy(`${password}:${store.toString("base64")}`);
await prompt.question('\n2. "Secret" maydoniga Ctrl+V bosing va "Add secret" tugmasini bosing. Keyin shu yerda Enter bosing. ');
copy(" ");
prompt.close();
console.log(`\nTayyor. Bufer tozalandi.\nMUHIM: ${folder} papkasini fleshkaga ham koʻchirib qoʻying. Kalit yoʻqolsa, ilovani ustidan yangilab boʻlmaydi.`);
