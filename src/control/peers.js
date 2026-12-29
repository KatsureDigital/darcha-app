const BITRATE = { hd: 2_500_000, fhd: 5_000_000 };

/** Har bir kuzatuvchi uchun alohida to‘g‘ridan-to‘g‘ri WebRTC ulanish. */
export class Peers {
  #peers = new Map();
  #tracks = { video: null, audio: null };
  #quality = "hd";
  #totals = { bytes: 0, at: 0 };

  /** @param {{signal(peerId, data): void, voice(peerId, track): void, gone(peerId): void}} hooks */
  constructor(hooks) {
    this.hooks = hooks;
  }

  get size() {
    return this.#peers.size;
  }

  async add(peerId, iceServers) {
    this.remove(peerId);
    const pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" });
    // Video va ovoz alohida oqimlarda: brauzer ularni moslashtirish uchun videoni ushlab turmaydi.
    const video = pc.addTransceiver(this.#tracks.video ?? "video", { direction: "sendonly", streams: [new MediaStream()] });
    const audio = pc.addTransceiver(this.#tracks.audio ?? "audio", { direction: "sendrecv", streams: [new MediaStream()] });
    preferCodec(video, "video/H264");
    const peer = { pc, video: video.sender, audio: audio.sender, queue: [] };
    this.#peers.set(peerId, peer);
    pc.onicecandidate = ({ candidate }) => candidate && this.hooks.signal(peerId, { candidate });
    pc.ontrack = ({ track }) => this.hooks.voice(peerId, track);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && this.#peers.get(peerId) === peer) this.remove(peerId);
    };
    await pc.setLocalDescription();
    await this.#tune(peer);
    this.hooks.signal(peerId, { description: pc.localDescription });
  }

  async signal(peerId, { description, candidate } = {}) {
    const peer = this.#peers.get(peerId);
    if (!peer) return;
    if (description) {
      await peer.pc.setRemoteDescription(description);
      for (const item of peer.queue.splice(0)) await peer.pc.addIceCandidate(item);
      await this.#tune(peer);
    } else if (candidate) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(candidate);
      else peer.queue.push(candidate);
    }
  }

  remove(peerId) {
    const peer = this.#peers.get(peerId);
    if (!peer) return;
    this.#peers.delete(peerId);
    peer.pc.close();
    this.hooks.gone(peerId);
  }

  clear() {
    for (const id of [...this.#peers.keys()]) this.remove(id);
  }

  /** Efir yoqilganda, o‘chganda yoki kamera almashganda qayta ulanmasdan trekni almashtiradi. */
  async setTracks({ video, audio }, quality) {
    this.#tracks = { video, audio };
    this.#quality = quality;
    await Promise.all(
      [...this.#peers.values()].map(async (peer) => {
        await Promise.all([peer.video.replaceTrack(video), peer.audio.replaceTrack(audio)]);
        await this.#tune(peer);
      }),
    );
  }

  async #tune({ video }) {
    const parameters = video.getParameters();
    if (!parameters.encodings?.length) return;
    parameters.degradationPreference = "maintain-framerate";
    Object.assign(parameters.encodings[0], { maxBitrate: BITRATE[this.#quality], maxFramerate: 30, priority: "high", networkPriority: "high" });
    await video.setParameters(parameters).catch(() => {});
  }

  /** Umumiy trafik, kbit/s. */
  async measure() {
    let bytes = 0;
    for (const { pc } of this.#peers.values()) {
      const report = await pc.getStats();
      for (const s of report.values()) if (s.type === "transport") bytes += (s.bytesSent ?? 0) + (s.bytesReceived ?? 0);
    }
    const now = performance.now();
    const previous = this.#totals;
    this.#totals = { bytes, at: now };
    if (!previous.at || bytes < previous.bytes) return 0;
    return ((bytes - previous.bytes) * 8) / (now - previous.at);
  }
}

function preferCodec(transceiver, mimeType) {
  const codecs = RTCRtpSender.getCapabilities("video")?.codecs ?? [];
  const first = codecs.filter((c) => c.mimeType === mimeType);
  if (first.length) transceiver.setCodecPreferences([...first, ...codecs.filter((c) => c.mimeType !== mimeType)]);
}
