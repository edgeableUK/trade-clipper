const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  listSources: () => ipcRenderer.invoke('sources:list'),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (data) => ipcRenderer.invoke('settings:save', data),
  listClips: () => ipcRenderer.invoke('clips:list'),
  listJournal: () => ipcRenderer.invoke('journal:list'),
  saveClip: (buffer, meta) => ipcRenderer.invoke('clips:save', { buffer, meta }),
  deleteClip: (id) => ipcRenderer.invoke('clips:delete', id),
  updateClip: (id, patch) => ipcRenderer.invoke('clips:update', { id, patch }),
  revealClip: (file) => ipcRenderer.invoke('clips:reveal', file),
  openClip: (file) => ipcRenderer.invoke('clips:open', file),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  clipsDir: () => ipcRenderer.invoke('clips:dir'),
});
