import { setStatus, setSourceLabel } from '../app.js';

let sourcesCache = [];
let currentFilter = 'screen';
let manualRecording = false;
let manualStartAt = 0;

export function initRecorderPage(state) {
  const listEl = document.getElementById('sources-list');
  const filterInput = document.getElementById('source-filter');
  const tabs = document.querySelectorAll('.sources-card .tab');
  const refreshBtn = document.getElementById('refresh-sources');
  const bufferToggle = document.getElementById('buffer-toggle');
  const recordBtn = document.getElementById('record-btn');
  const previewVideo = document.getElementById('preview');
  const previewEmpty = document.getElementById('preview-empty');
  const resChip = document.getElementById('preview-res');
  const fpsChip = document.getElementById('preview-fps');
  const bufChip = document.getElementById('preview-buffer');
  const bufStat = document.getElementById('buffer-stat');
  const lastInfo = document.getElementById('last-clip-info');

  async function loadSources() {
    sourcesCache = await window.api.listSources();
    state.sources = sourcesCache;
    renderList();
  }

  function renderList() {
    const q = filterInput.value.toLowerCase();
    listEl.innerHTML = '';
    const filtered = sourcesCache.filter(s =>
      s.type === currentFilter && s.name.toLowerCase().includes(q));
    for (const s of filtered) {
      const el = document.createElement('div');
      el.className = 'source-item' + (s.id === state.selectedSourceId ? ' active' : '');
      el.innerHTML = `
        <img src="${s.thumbnail}" alt="" />
        <div>
          <div class="src-name">${escapeHtml(s.name)}</div>
          <div class="src-sub">${s.width ? `${s.width} × ${s.height}` : s.type}</div>
        </div>`;
      el.addEventListener('click', () => selectSource(s));
      listEl.appendChild(el);
    }
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="muted small" style="padding:10px">No ${currentFilter}s found.</div>`;
    }
  }

  tabs.forEach(t => t.addEventListener('click', () => {
    tabs.forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    currentFilter = t.dataset.filter;
    renderList();
  }));
  filterInput.addEventListener('input', renderList);
  refreshBtn.addEventListener('click', loadSources);

  async function selectSource(s) {
    state.selectedSourceId = s.id;
    state.selectedSourceName = s.name;
    setSourceLabel(s.name);
    renderList();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: s.id,
            minFrameRate: Number(state.settings.fps) || 30,
            maxFrameRate: Number(state.settings.fps) || 30,
          },
        },
      });
      state.stream = stream;
      previewVideo.srcObject = stream;
      previewEmpty.classList.add('hidden');

      // Attach rolling buffer
      if (bufferToggle.checked) {
        await state.engine.attach(stream);
        setStatus('armed', 'Buffer armed');
      }

      previewVideo.onloadedmetadata = () => {
        resChip.textContent = `${previewVideo.videoWidth}×${previewVideo.videoHeight}`;
        fpsChip.textContent = `${state.settings.fps} fps`;
      };
    } catch (err) {
      console.error(err);
      alert('Could not capture source: ' + err.message);
    }
  }

  bufferToggle.addEventListener('change', async () => {
    if (bufferToggle.checked && state.stream) {
      // Re-acquire stream because the engine stopped tracks on detach.
      // Easiest: re-select the source.
      const s = sourcesCache.find(x => x.id === state.selectedSourceId);
      if (s) await selectSource(s);
    } else {
      state.engine.stop();
      state.stream = null;
      previewVideo.srcObject = null;
      previewEmpty.classList.remove('hidden');
      setStatus('idle', 'Idle');
    }
  });

  recordBtn.addEventListener('click', async () => {
    if (!state.engine.running) {
      alert('Select a source first and make sure Live buffer is on.');
      return;
    }
    if (!manualRecording) {
      manualRecording = true;
      manualStartAt = performance.now();
      recordBtn.textContent = '■ Stop';
      recordBtn.classList.remove('primary');
      recordBtn.classList.add('danger');
      setStatus('rec', 'Recording');
    } else {
      manualRecording = false;
      recordBtn.textContent = '● Record';
      recordBtn.classList.add('primary');
      recordBtn.classList.remove('danger');
      setStatus('armed', 'Buffer armed');
      const now = performance.now();
      const { blob, durationMs } = await state.engine.saveTriggerWindow(
        manualStartAt, Number(state.settings.bufferSeconds) || 10, now
      ) || {};
      if (blob) await saveBlob(state, blob, {
        trigger: 'manual',
        durationMs,
        sourceName: state.selectedSourceName,
      }, lastInfo);
    }
  });

  // buffer HUD
  setInterval(() => {
    const sec = state.engine.bufferedSeconds();
    const target = Number(state.settings.bufferSeconds) || 10;
    bufChip.textContent = `buffer ${sec}s`;
    bufStat.textContent = `${sec}s / ${target}s`;
  }, 500);

  loadSources();
}

export async function saveBlob(state, blob, meta, lastInfoEl) {
  const buf = await blob.arrayBuffer();
  const entry = await window.api.saveClip(buf, meta);
  if (lastInfoEl) {
    lastInfoEl.textContent = `Last clip: ${entry.filename} (${(entry.sizeBytes/1024/1024).toFixed(1)} MB)`;
  }
  return entry;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
