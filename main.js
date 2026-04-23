// Electron main process for Trade Recorder
const { app, BrowserWindow, ipcMain, desktopCapturer, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;

let mainWindow;

const userData = () => app.getPath('userData');
const clipsDir = () => {
  const s = loadSettingsSync();
  return s.clipsDir || path.join(app.getPath('videos'), 'TradeRecorder');
};
const metaPath = () => path.join(userData(), 'clips.json');
const journalPath = () => path.join(userData(), 'journal.json');
const settingsPath = () => path.join(userData(), 'settings.json');

function ensureDirs() {
  fs.mkdirSync(clipsDir(), { recursive: true });
  fs.mkdirSync(userData(), { recursive: true });
}

function loadSettingsSync() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch { return {}; }
}

async function readJSON(p, fallback) {
  try { return JSON.parse(await fsp.readFile(p, 'utf8')); }
  catch { return fallback; }
}
async function writeJSON(p, data) {
  await fsp.mkdir(path.dirname(p), { recursive: true });
  await fsp.writeFile(p, JSON.stringify(data, null, 2));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0b1020',
    title: 'Trade Recorder',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
  // mainWindow.webContents.openDevTools({ mode: 'detach' });
}

app.whenReady().then(() => {
  ensureDirs();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

/* ---------------- IPC ---------------- */

ipcMain.handle('sources:list', async () => {
  const displays = screen.getAllDisplays();
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: false,
  });
  return sources.map((s, i) => {
    const isScreen = s.id.startsWith('screen:');
    // display_id is set on screens
    const dispId = s.display_id;
    const disp = displays.find(d => String(d.id) === String(dispId));
    return {
      id: s.id,
      name: s.name,
      type: isScreen ? 'screen' : 'window',
      thumbnail: s.thumbnail.toDataURL(),
      width: disp?.size?.width ?? null,
      height: disp?.size?.height ?? null,
      scaleFactor: disp?.scaleFactor ?? 1,
    };
  });
});

ipcMain.handle('settings:load', async () => readJSON(settingsPath(), {}));
ipcMain.handle('settings:save', async (_e, data) => { await writeJSON(settingsPath(), data); return true; });

ipcMain.handle('clips:list', async () => readJSON(metaPath(), []));
ipcMain.handle('journal:list', async () => readJSON(journalPath(), []));

ipcMain.handle('clips:save', async (_e, payload) => {
  ensureDirs();
  const { buffer, meta } = payload; // buffer is ArrayBuffer, meta is object
  const ts = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${ts.getFullYear()}${pad(ts.getMonth()+1)}${pad(ts.getDate())}-${pad(ts.getHours())}${pad(ts.getMinutes())}${pad(ts.getSeconds())}`;
  const filename = `trade-${stamp}.webm`;
  const fullPath = path.join(clipsDir(), filename);
  await fsp.writeFile(fullPath, Buffer.from(buffer));

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
    file: fullPath,
    filename,
    createdAt: ts.toISOString(),
    durationMs: meta.durationMs ?? null,
    sizeBytes: (await fsp.stat(fullPath)).size,
    trigger: meta.trigger ?? 'manual',
    startValue: meta.startValue ?? null,
    endValue: meta.endValue ?? null,
    peakValue: meta.peakValue ?? null,
    troughValue: meta.troughValue ?? null,
    pnl: meta.pnl ?? null,
    sourceName: meta.sourceName ?? null,
    note: meta.note ?? '',
  };

  const clips = await readJSON(metaPath(), []);
  clips.unshift(entry);
  await writeJSON(metaPath(), clips);

  if (meta.trigger === 'auto' || meta.addJournal) {
    const journal = await readJSON(journalPath(), []);
    journal.unshift({
      id: entry.id,
      clipId: entry.id,
      createdAt: entry.createdAt,
      startValue: entry.startValue,
      endValue: entry.endValue,
      pnl: entry.pnl,
      note: entry.note,
      file: fullPath,
    });
    await writeJSON(journalPath(), journal);
  }

  return entry;
});

ipcMain.handle('clips:delete', async (_e, id) => {
  const clips = await readJSON(metaPath(), []);
  const idx = clips.findIndex(c => c.id === id);
  if (idx === -1) return false;
  const [c] = clips.splice(idx, 1);
  try { await fsp.unlink(c.file); } catch {}
  await writeJSON(metaPath(), clips);

  const j = await readJSON(journalPath(), []);
  await writeJSON(journalPath(), j.filter(e => e.clipId !== id));
  return true;
});

ipcMain.handle('clips:update', async (_e, { id, patch }) => {
  const clips = await readJSON(metaPath(), []);
  const c = clips.find(c => c.id === id);
  if (!c) return null;
  Object.assign(c, patch);
  await writeJSON(metaPath(), clips);
  // mirror into journal entry if exists
  const j = await readJSON(journalPath(), []);
  const je = j.find(e => e.clipId === id);
  if (je) {
    if ('note' in patch) je.note = patch.note;
    if ('pnl' in patch) je.pnl = patch.pnl;
    await writeJSON(journalPath(), j);
  }
  return c;
});

ipcMain.handle('clips:reveal', async (_e, file) => { shell.showItemInFolder(file); });
ipcMain.handle('clips:open', async (_e, file) => { shell.openPath(file); });

ipcMain.handle('dialog:pickFolder', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths[0];
});

ipcMain.handle('clips:dir', async () => clipsDir());
