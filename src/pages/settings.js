export function initSettingsPage(state) {
  const dirIn = document.getElementById('clips-dir');
  const pickBtn = document.getElementById('pick-folder');
  const bufIn = document.getElementById('buffer-seconds');
  const fpsIn = document.getElementById('fps');
  const brIn = document.getElementById('bitrate');
  const wlIn = document.getElementById('ocr-whitelist');
  const saveBtn = document.getElementById('save-settings');
  const savedMsg = document.getElementById('settings-saved');

  // populate
  dirIn.value = state.settings.clipsDir || '';
  bufIn.value = state.settings.bufferSeconds ?? 10;
  fpsIn.value = String(state.settings.fps ?? 30);
  brIn.value = String(state.settings.bitrate ?? 5000000);
  wlIn.value = state.settings.ocrWhitelist ?? '0123456789.,-+$%';

  pickBtn.addEventListener('click', async () => {
    const p = await window.api.pickFolder();
    if (p) { dirIn.value = p; }
  });
  saveBtn.addEventListener('click', async () => {
    state.settings.clipsDir = dirIn.value;
    state.settings.bufferSeconds = Number(bufIn.value) || 10;
    state.settings.fps = Number(fpsIn.value) || 30;
    state.settings.bitrate = Number(brIn.value) || 5000000;
    state.settings.ocrWhitelist = wlIn.value;
    await window.api.saveSettings(state.settings);
    savedMsg.textContent = 'Saved.';
    setTimeout(() => (savedMsg.textContent = ''), 1500);
  });
}
