import { setStatus } from '../app.js';
import { saveBlob } from './recorder.js';

let tessWorker = null;
let tessReady = false;

async function getWorker(whitelist) {
  if (tessWorker && tessReady) {
    try { await tessWorker.setParameters({ tessedit_char_whitelist: whitelist }); } catch {}
    return tessWorker;
  }
  tessReady = false;
  // Tesseract is loaded as a global UMD via <script src>.
  // Use local worker/core files; eng traineddata still fetched from CDN on first run (then cached in IndexedDB).
  const base = new URL('../../node_modules/tesseract.js/dist/worker.min.js', window.location.href).href;
  const coreBase = new URL('../../node_modules/tesseract.js-core', window.location.href).href;
  tessWorker = await Tesseract.createWorker('eng', 1, {
    workerPath: base,
    corePath: coreBase,
    logger: () => {},
  });
  await tessWorker.setParameters({
    tessedit_char_whitelist: whitelist,
    tessedit_pageseg_mode: Tesseract.PSM?.SINGLE_LINE ?? 7,
  });
  tessReady = true;
  return tessWorker;
}

export function initMonitorPage(state) {
  // Shared single preview video with the recorder page.
  const video = document.getElementById('preview');
  const overlay = document.getElementById('region-overlay');
  const cropCanvas = document.getElementById('crop-canvas');
  const cropDisplay = document.getElementById('crop-display');
  const cropPreviewEl = document.getElementById('crop-preview');
  const hintBanner = document.getElementById('region-hint-banner');
  const regionInfo = document.getElementById('region-info');
  const ocrText = document.getElementById('ocr-text');
  const ocrValue = document.getElementById('ocr-value');
  const ocrDelta = document.getElementById('ocr-delta');
  const monitorStateEl = document.getElementById('monitor-state');
  const toggleBtn = document.getElementById('toggle-monitor');
  const clearBtn = document.getElementById('clear-region');

  const ctx = overlay.getContext('2d');

  /* ----- region selection via mouse on overlay ----- */

  let drawing = false;
  let startPt = null;         // overlay CSS px
  let draftRect = null;       // overlay CSS px while dragging

  function resizeOverlay() {
    const r = video.getBoundingClientRect();
    overlay.width = Math.max(1, Math.round(r.width));
    overlay.height = Math.max(1, Math.round(r.height));
    drawOverlay();
  }
  const ro = new ResizeObserver(resizeOverlay);
  ro.observe(video);
  window.addEventListener('resize', resizeOverlay);
  video.addEventListener('loadedmetadata', resizeOverlay);

  function updateHintBanner() {
    if (!hintBanner) return;
    const visible = !!state.stream && !state.region;
    hintBanner.style.display = visible ? '' : 'none';
  }

  function updateRegionInfo() {
    if (!state.region) {
      regionInfo.textContent = 'No region';
      regionInfo.classList.remove('gold');
    } else {
      regionInfo.textContent = `${state.region.w}×${state.region.h} @ ${state.region.x},${state.region.y}`;
      regionInfo.classList.add('gold');
    }
    updateHintBanner();
  }

  function regionToCss() {
    if (!state.region || !video.videoWidth) return null;
    const sx = overlay.width / video.videoWidth;
    const sy = overlay.height / video.videoHeight;
    return {
      x: state.region.x * sx,
      y: state.region.y * sy,
      w: state.region.w * sx,
      h: state.region.h * sy,
    };
  }

  overlay.addEventListener('mousedown', (e) => {
    if (!state.stream) return;
    const r = overlay.getBoundingClientRect();
    drawing = true;
    startPt = { x: e.clientX - r.left, y: e.clientY - r.top };
    draftRect = { x: startPt.x, y: startPt.y, w: 0, h: 0 };
    drawOverlay();
  });
  overlay.addEventListener('mousemove', (e) => {
    if (!drawing) return;
    const r = overlay.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    draftRect = {
      x: Math.min(x, startPt.x),
      y: Math.min(y, startPt.y),
      w: Math.abs(x - startPt.x),
      h: Math.abs(y - startPt.y),
    };
    drawOverlay();
  });
  const commit = () => {
    if (!drawing) return;
    drawing = false;
    if (!draftRect || draftRect.w < 6 || draftRect.h < 6) {
      draftRect = null;
      drawOverlay();
      return;
    }
    const scaleX = video.videoWidth / overlay.width;
    const scaleY = video.videoHeight / overlay.height;
    state.region = {
      x: Math.max(0, Math.round(draftRect.x * scaleX)),
      y: Math.max(0, Math.round(draftRect.y * scaleY)),
      w: Math.round(draftRect.w * scaleX),
      h: Math.round(draftRect.h * scaleY),
    };
    draftRect = null;
    updateRegionInfo();
    drawOverlay();
  };
  overlay.addEventListener('mouseup', commit);
  overlay.addEventListener('mouseleave', commit);

  clearBtn.addEventListener('click', () => {
    draftRect = null;
    state.region = null;
    if (cropPreviewEl) cropPreviewEl.style.display = 'none';
    updateRegionInfo();
    drawOverlay();
  });

  function drawOverlay() {
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const rect = drawing ? draftRect : regionToCss();
    if (!rect || rect.w <= 0 || rect.h <= 0) return;

    // dim outside the rect
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(0, 0, overlay.width, overlay.height);
    ctx.clearRect(rect.x, rect.y, rect.w, rect.h);

    // dashed border (gold)
    ctx.strokeStyle = '#e8b84b';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);

    // corner ticks
    ctx.setLineDash([]);
    ctx.fillStyle = '#e8b84b';
    const m = 8, t = 2;
    const corners = [
      [rect.x, rect.y], [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillRect(cx - m / 2, cy - t / 2, m, t);
      ctx.fillRect(cx - t / 2, cy - m / 2, t, m);
    }
  }

  // Initial state
  updateRegionInfo();

  /* ----- OCR polling ----- */

  toggleBtn.addEventListener('click', async () => {
    if (state.monitor.running) {
      stopMonitor(state);
      toggleBtn.textContent = 'Start monitoring';
      toggleBtn.classList.remove('danger');
      toggleBtn.classList.add('primary');
    } else {
      if (!state.stream) return alert('Pick a source on the Recorder page first.');
      if (!state.region) return alert('Draw a region on the preview first.');
      await startMonitor(state);
      toggleBtn.textContent = 'Stop monitoring';
      toggleBtn.classList.remove('primary');
      toggleBtn.classList.add('danger');
    }
  });

  async function startMonitor() {
    monitorStateEl.textContent = 'starting';
    const whitelist = state.settings.ocrWhitelist || '0123456789.,-+$%';
    const worker = await getWorker(whitelist);
    state.monitor.running = true;
    state.monitor.values = [];
    state.monitor.triggerActive = false;
    state.monitor.startValue = null;
    state.monitor.peakValue = null;
    state.monitor.troughValue = null;
    setStatus('watching', 'Watching PnL');
    monitorStateEl.textContent = 'watching';

    const interval = Number(document.getElementById('poll-interval').value) || 1000;
    state.monitor.intervalId = setInterval(() => tick(worker).catch(console.error), interval);
  }

  function stopMonitor() {
    if (state.monitor.intervalId) clearInterval(state.monitor.intervalId);
    state.monitor.intervalId = null;
    state.monitor.running = false;
    if (state.monitor.triggerActive) endTrigger(state, performance.now(), 'stopped');
    monitorStateEl.textContent = 'idle';
    setStatus(state.engine?.running ? 'armed' : 'idle', state.engine?.running ? 'Buffer armed' : 'Idle');
  }

  async function tick(worker) {
    if (!state.stream || !state.region) return;
    const { x, y, w, h } = state.region;
    cropCanvas.width = w;
    cropCanvas.height = h;
    const cctx = cropCanvas.getContext('2d', { willReadFrequently: true });
    cctx.drawImage(video, x, y, w, h, 0, 0, w, h);
    // lightly preprocess: scale up 2x + grayscale + contrast
    const processed = preprocess(cctx, w, h);

    // Paint the processed canvas into the on-screen crop preview
    if (cropDisplay && cropPreviewEl) {
      cropPreviewEl.style.display = '';
      const maxW = 360, maxH = 80;
      const ratio = Math.min(maxW / processed.width, maxH / processed.height, 1);
      cropDisplay.width = Math.max(1, Math.round(processed.width * ratio));
      cropDisplay.height = Math.max(1, Math.round(processed.height * ratio));
      const dctx = cropDisplay.getContext('2d');
      dctx.imageSmoothingEnabled = false;
      dctx.drawImage(processed, 0, 0, cropDisplay.width, cropDisplay.height);
    }

    const { data } = await worker.recognize(processed);
    const text = (data?.text || '').trim().replace(/\s+/g, ' ');
    ocrText.textContent = text || '—';

    const val = parseNumber(text);
    if (val == null) {
      ocrValue.textContent = '—';
      return;
    }
    ocrValue.textContent = formatNum(val);

    const prev = state.monitor.values[state.monitor.values.length - 1];
    state.monitor.values.push({ t: performance.now(), v: val, text });
    if (state.monitor.values.length > 600) state.monitor.values.shift();

    const threshold = Number(document.getElementById('change-threshold').value) || 0.01;
    if (prev) {
      const delta = val - prev.v;
      ocrDelta.textContent = (delta >= 0 ? '+' : '') + formatNum(delta);
      if (Math.abs(delta) >= threshold) {
        state.monitor.lastChangeAt = performance.now();
        if (!state.monitor.triggerActive) beginTrigger(state, prev.v, val);
      }
    }

    // Track peak / trough
    if (state.monitor.triggerActive) {
      state.monitor.peakValue = Math.max(state.monitor.peakValue ?? val, val);
      state.monitor.troughValue = Math.min(state.monitor.troughValue ?? val, val);

      // Evaluate stop conditions
      const stableSec = Number(document.getElementById('stable-seconds').value) || 8;
      const maxLenSec = Number(document.getElementById('max-clip').value) || 600;
      const now = performance.now();
      if (now - state.monitor.lastChangeAt >= stableSec * 1000) {
        await endTrigger(state, now, 'stable', val);
      } else if (now - state.monitor.triggerStartAt >= maxLenSec * 1000) {
        await endTrigger(state, now, 'maxlen', val);
      }
    }
  }

  async function beginTrigger(state, prevVal, curVal) {
    state.monitor.triggerActive = true;
    state.monitor.triggerStartAt = performance.now();
    state.monitor.startValue = prevVal;
    state.monitor.peakValue = Math.max(prevVal, curVal);
    state.monitor.troughValue = Math.min(prevVal, curVal);
    monitorStateEl.textContent = 'recording';
    setStatus('rec', 'Trade detected — recording');
  }

  async function endTrigger(state, now, reason, endVal) {
    state.monitor.triggerActive = false;
    monitorStateEl.textContent = 'watching';
    setStatus('watching', 'Watching PnL');

    const preroll = Number(document.getElementById('preroll').value) || 10;
    const r = await state.engine.saveTriggerWindow(
      state.monitor.triggerStartAt, preroll, now
    );
    if (!r || !r.blob || r.blob.size === 0) return;
    const startValue = state.monitor.startValue;
    const endValue = endVal ?? (state.monitor.values[state.monitor.values.length - 1]?.v ?? null);
    const pnl = (startValue != null && endValue != null) ? round2(endValue - startValue) : null;

    await saveBlob(state, r.blob, {
      trigger: 'auto',
      durationMs: r.durationMs,
      sourceName: state.selectedSourceName,
      startValue,
      endValue,
      peakValue: state.monitor.peakValue,
      troughValue: state.monitor.troughValue,
      pnl,
      note: `auto (${reason})`,
      addJournal: true,
    }, document.getElementById('last-clip-info'));
  }
}

/* ----- helpers ----- */

function preprocess(cctx, w, h) {
  // upscale 2x into a temp canvas for better OCR on small numbers
  const tmp = document.createElement('canvas');
  tmp.width = w * 2;
  tmp.height = h * 2;
  const tctx = tmp.getContext('2d');
  tctx.imageSmoothingEnabled = false;
  tctx.drawImage(cctx.canvas, 0, 0, tmp.width, tmp.height);
  const img = tctx.getImageData(0, 0, tmp.width, tmp.height);
  const d = img.data;
  // grayscale + simple adaptive-ish threshold boosting contrast
  let min = 255, max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
    d[i] = d[i+1] = d[i+2] = g;
    if (g < min) min = g; if (g > max) max = g;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const g = d[i];
    const norm = ((g - min) / range) * 255;
    const v = norm > 128 ? 255 : 0; // hard threshold works well for PnL text
    d[i] = d[i+1] = d[i+2] = v;
  }
  tctx.putImageData(img, 0, 0);
  return tmp;
}

function parseNumber(text) {
  if (!text) return null;
  // grab the last numeric token
  const m = text.match(/-?\$?\s*[\d]{1,3}(?:[,\.]\d{3})*(?:\.\d+)?|-?\d+\.?\d*/g);
  if (!m || !m.length) return null;
  let raw = m[m.length - 1].replace(/[\s$]/g, '');
  // if it contains both , and . assume , is thousands
  if (raw.includes(',') && raw.includes('.')) raw = raw.replace(/,/g, '');
  else if (raw.split(',').length > 2) raw = raw.replace(/,/g, '');
  else if (/,\d{3}(?:$|\D)/.test(raw)) raw = raw.replace(/,/g, '');
  else raw = raw.replace(',', '.');
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function formatNum(n) {
  if (!Number.isFinite(n)) return '—';
  return (Math.round(n * 100) / 100).toLocaleString();
}
function round2(n) { return Math.round(n * 100) / 100; }
