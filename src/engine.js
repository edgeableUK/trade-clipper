// RecorderEngine — always-on rolling buffer over a MediaStream.
// Emits chunks every TIMESLICE ms; maintains a deque trimmed to bufferSeconds.
// Exposes methods to save last N seconds, or to save a window spanning a trigger.

const TIMESLICE_MS = 1000;

export class RecorderEngine {
  /** @param {() => object} getSettings */
  constructor(getSettings) {
    this.getSettings = getSettings;
    /** @type {MediaStream|null} */ this.stream = null;
    /** @type {MediaRecorder|null} */ this.recorder = null;
    /** @type {{t:number, blob:Blob}[]} */ this.chunks = [];
    this.mimeType = this._pickMime();
    this.running = false;
    this.startedAt = 0;
  }

  _pickMime() {
    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    for (const m of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m;
    }
    return 'video/webm';
  }

  /** Attach a new stream and (re)start rolling buffer */
  async attach(stream) {
    this.stop();
    this.stream = stream;
    const s = this.getSettings();
    const opts = {
      mimeType: this.mimeType,
      videoBitsPerSecond: Number(s.bitrate) || 5_000_000,
    };
    this.recorder = new MediaRecorder(stream, opts);
    this.chunks = [];
    this.recorder.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return;
      const now = performance.now();
      this.chunks.push({ t: now, blob: ev.data });
      this._trim();
    };
    this.recorder.onerror = (e) => console.error('Recorder error', e);
    this.recorder.start(TIMESLICE_MS);
    this.running = true;
    this.startedAt = performance.now();
  }

  stop() {
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {}
    if (this.stream) {
      try { this.stream.getTracks().forEach(t => t.stop()); } catch {}
    }
    this.stream = null;
    this.recorder = null;
    this.running = false;
    this.chunks = [];
  }

  _trim() {
    const s = this.getSettings();
    const bufMs = (Number(s.bufferSeconds) || 10) * 1000;
    // keep chunks within buffer window (plus a small grace for alignment)
    const cutoff = performance.now() - bufMs - 1500;
    // we always keep the latest chunk; trim older
    while (this.chunks.length > 2 && this.chunks[0].t < cutoff) {
      this.chunks.shift();
    }
  }

  bufferedSeconds() {
    if (this.chunks.length === 0) return 0;
    const first = this.chunks[0].t;
    const last = this.chunks[this.chunks.length - 1].t;
    return Math.max(0, Math.round((last - first) / 1000));
  }

  /** Build a Blob from chunks from time >= startT (perf ms), optionally up to endT */
  _buildBlob(startT, endT) {
    const parts = [];
    for (const c of this.chunks) {
      if (c.t >= startT && (endT == null || c.t <= endT)) parts.push(c.blob);
    }
    return new Blob(parts, { type: this.mimeType });
  }

  /** Save last N seconds immediately (returns Blob + durationMs) */
  async saveLastSeconds(seconds) {
    if (!this.chunks.length) return null;
    // Force a flush to capture the pending chunk
    await this._flush();
    const now = performance.now();
    const start = now - seconds * 1000;
    const blob = this._buildBlob(start, now);
    return { blob, durationMs: Math.min(seconds * 1000, now - this.startedAt) };
  }

  /** Build blob from a trigger window starting `preroll` seconds before `triggerAt` */
  async saveTriggerWindow(triggerAt, preroll, endAt) {
    await this._flush();
    const start = triggerAt - preroll * 1000;
    const blob = this._buildBlob(start, endAt);
    return { blob, durationMs: Math.max(0, endAt - start) };
  }

  /** Force MediaRecorder to emit any buffered data, then resume */
  async _flush() {
    if (!this.recorder) return;
    return new Promise((resolve) => {
      const onData = () => {
        this.recorder.removeEventListener('dataavailable', onData);
        resolve();
      };
      this.recorder.addEventListener('dataavailable', onData);
      try { this.recorder.requestData(); } catch { resolve(); }
      // safety timeout
      setTimeout(resolve, 400);
    });
  }
}
