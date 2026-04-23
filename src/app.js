// Trade Recorder — renderer entry point
// Uses preload-exposed `window.api` for IPC, and global `Tesseract` for OCR.

import { RecorderEngine } from './engine.js';
import { initRecorderPage } from './pages/recorder.js';
import { initMonitorPage } from './pages/monitor.js';
import { initClipsPage, refreshClips } from './pages/clips.js';
import { initJournalPage, refreshJournal } from './pages/journal.js';
import { initSettingsPage } from './pages/settings.js';

/** Global app state (shared across pages) */
export const state = {
  settings: {
    clipsDir: '',
    bufferSeconds: 10,
    fps: 30,
    bitrate: 5_000_000,
    ocrWhitelist: '0123456789.,-+$%',
  },
  sources: [],
  selectedSourceId: null,
  selectedSourceName: null,
  stream: null,
  engine: /** @type {RecorderEngine|null} */(null),
  // region in intrinsic video px: {x,y,w,h}
  region: null,
  monitor: {
    running: false,
    intervalId: null,
    triggerActive: false,
    values: [], // samples { t, v, text }
    startValue: null,
    peakValue: null,
    troughValue: null,
    lastChangeAt: 0,
    triggerStartAt: 0,
  },
};

/* ---------------- Router ---------------- */

const pages = document.querySelectorAll('.page');
const navButtons = document.querySelectorAll('.nav-item');

function goto(route) {
  pages.forEach(p => p.classList.toggle('active', p.dataset.page === route));
  navButtons.forEach(b => b.classList.toggle('active', b.dataset.route === route));
  if (route === 'clips') refreshClips();
  if (route === 'journal') refreshJournal();
  // Give the overlay canvas a chance to resize now that its wrapper is visible
  if (route === 'capture') {
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
}
navButtons.forEach(b => b.addEventListener('click', () => goto(b.dataset.route)));

/* ---------------- Status ---------------- */

export function setStatus(kind, text) {
  const dot = document.getElementById('status-dot');
  const txt = document.getElementById('status-text');
  dot.className = `status-dot ${kind}`;
  txt.textContent = text;
}
export function setSourceLabel(label) {
  document.getElementById('source-label').textContent = label;
}

/* ---------------- Boot ---------------- */

async function boot() {
  const saved = await window.api.loadSettings();
  Object.assign(state.settings, saved || {});
  if (!state.settings.clipsDir) {
    state.settings.clipsDir = await window.api.clipsDir();
  }

  state.engine = new RecorderEngine(() => state.settings);

  initRecorderPage(state);
  initMonitorPage(state);
  initClipsPage(state);
  initJournalPage(state);
  initSettingsPage(state);

  setStatus('idle', 'Idle');
}
boot().catch(err => {
  console.error(err);
  alert('Startup failed: ' + err.message);
});
