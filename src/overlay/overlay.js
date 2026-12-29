const $ = (id) => document.getElementById(id);
const SCALE = { m: 0.5, l: 0.75, xl: 1 };
let current = null;
let countdown = null;

/** Matn ekranga sig‘adigan eng katta shriftni topadi, so‘ng tanlangan o‘lchamga ko‘paytiradi. */
function fit() {
  if (current?.type !== "text") return;
  const text = $("text");
  const style = getComputedStyle($("stage"));
  const width = $("stage").clientWidth - parseFloat(style.paddingLeft) * 2;
  const height = $("stage").clientHeight - parseFloat(style.paddingTop) * 2;
  let low = 24;
  let high = innerHeight * 0.45;
  while (high - low > 1) {
    const size = (low + high) / 2;
    text.style.fontSize = `${size}px`;
    if (text.scrollHeight <= height && text.scrollWidth <= width) low = size;
    else high = size;
  }
  text.style.fontSize = `${Math.max(24, low * SCALE[current.size])}px`;
}

window.overlay.onShow((payload) => {
  current = payload;
  if (!payload) {
    countdown?.cancel();
    $("text").textContent = "";
    $("image").removeAttribute("src");
    return;
  }
  document.body.dataset.tone = payload.type === "text" ? payload.tone : "calm";
  $("text").hidden = payload.type !== "text";
  $("image").hidden = payload.type !== "image";
  $("text").textContent = payload.type === "text" ? payload.text : "";
  if (payload.type === "image") $("image").src = payload.image;
  else $("image").removeAttribute("src");
  $("when").textContent = `Sizga xabar, ${new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
  countdown?.cancel();
  if (payload.seconds) countdown = $("timer").animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], payload.seconds * 1000);
  document.body.classList.remove("enter");
  void document.body.offsetWidth;
  document.body.classList.add("enter");
  document.fonts.ready.then(fit);
  $("close").focus();
});

addEventListener("resize", fit);
addEventListener("keydown", (event) => event.key === "Escape" && window.overlay.close());
$("close").addEventListener("click", () => window.overlay.close());
