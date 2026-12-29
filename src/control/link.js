const CLOSE_REVOKED = 4003;
const PING_EVERY = 25_000;
const SILENCE_LIMIT = 60_000;

/** Signal server bilan doimiy aloqa: uzilsa o‘zi qayta ulanadi. */
export class Link extends EventTarget {
  #ws = null;
  #retry = 0;
  #timer = 0;
  #heartbeat = 0;
  #lastMessage = 0;
  #getState;

  constructor(getState) {
    super();
    this.#getState = getState;
  }

  get online() {
    return this.status === "online";
  }

  async connect() {
    this.disconnect();
    const credentials = await window.darcha.credentials();
    if (!credentials) return this.#set("revoked");
    this.#set("connecting");
    const ws = new WebSocket(`${credentials.serverUrl.replace(/^http/, "ws")}/ws`);
    this.#ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: "auth", role: "device", token: credentials.token, snapshot: credentials.snapshot, state: this.#getState() }));
    ws.onmessage = (event) => {
      this.#lastMessage = Date.now();
      const message = JSON.parse(event.data);
      if (message.t === "ready") {
        this.#retry = 0;
        this.#set("online");
      }
      if (message.t === "snapshot") return void window.darcha.saveSnapshot(message.data);
      this.dispatchEvent(new CustomEvent("message", { detail: message }));
    };
    ws.onclose = (event) => {
      if (this.#ws !== ws) return;
      this.#ws = null;
      clearInterval(this.#heartbeat);
      if (event.code === CLOSE_REVOKED) return this.#set("revoked");
      this.#set("offline");
      const delay = Math.min(15_000, 1000 * 2 ** this.#retry++) * (0.7 + Math.random() * 0.6);
      this.#timer = setTimeout(() => this.connect(), delay);
    };
    this.#lastMessage = Date.now();
    this.#heartbeat = setInterval(() => {
      if (Date.now() - this.#lastMessage > SILENCE_LIMIT) return this.connect();
      this.send({ t: "ping" });
    }, PING_EVERY);
  }

  disconnect() {
    clearTimeout(this.#timer);
    clearInterval(this.#heartbeat);
    const ws = this.#ws;
    this.#ws = null;
    ws?.close();
  }

  send(message) {
    if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(message));
  }

  #set(status) {
    if (this.status === status) return;
    this.status = status;
    this.dispatchEvent(new CustomEvent("status", { detail: status }));
  }
}
