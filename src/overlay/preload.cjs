const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("overlay", {
  onShow: (listener) => ipcRenderer.on("show", (_event, payload) => listener(payload)),
  close: () => ipcRenderer.send("overlay-close"),
});
