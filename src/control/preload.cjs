const { contextBridge, ipcRenderer } = require("electron");

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("darcha", {
  boot: call("boot"),
  relaunch: call("relaunch"),
  config: call("config"),
  credentials: call("credentials"),
  saveSnapshot: call("snapshot"),
  pair: call("pair"),
  unpair: call("unpair"),
  renamed: call("renamed"),
  system: call("system"),
  hide: call("hide"),
  overlay: call("overlay"),
  speech: call("speech"),
  warmSpeech: call("warm-speech"),
  boost: call("boost"),
  wake: call("wake"),
  status: call("status"),
  onEvent: (listener) => ipcRenderer.on("event", (_event, payload) => listener(payload)),
});
