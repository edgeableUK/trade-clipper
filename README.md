# Trade Recorder

> Desktop app that auto-records your screen the instant your PnL starts moving, and builds a trade journal from what it sees.

Trade Recorder watches a region of your screen that you pick (your broker's open-PnL cell, a Discord drawdown tracker, a TradingView number — whatever), runs OCR on it on a loop, and the moment that number changes it saves a `.webm` of the last N seconds plus everything that follows until the number stops moving. You end up with a library of clips where every file is labelled with the PnL it produced.

- **Never miss a setup again** — the rolling buffer is always hot, so you capture what happened _before_ the move, not just after.
- **Zero manual journaling** — the PnL is already on each clip.
- **Nothing leaves your machine** — OCR runs locally (Tesseract.js + WASM), clips are written to your disk, no cloud.

Inspired by the aesthetic of [edgeable.trade](https://edgeable.trade) and built for traders who want a clean local-first workflow.

---

## Features

- **Source picker** — pick any display or any specific window; live preview.
- **Region selection** — click & drag over your PnL; dashed gold box, corner ticks, redraw any time.
- **Live OCR readout** — OCR text, parsed number, delta per tick, detector state all visible in real time.
- **Rolling buffer** — always-on in-memory recording with a configurable pre-roll so detections capture the bar _before_ the move.
- **Auto-trigger** — starts recording the moment the OCR delta exceeds your threshold; stops after a configurable period of stability.
- **Manual record** — single-button capture that flushes the current buffer to disk.
- **Clips library** — inline playback, notes, "reveal in folder", delete.
- **PnL journal** — auto-populated table with start / end / PnL / notes, running total in gold/green/red.
- **Settings** — clips folder, buffer length, fps, bitrate, OCR whitelist.

---

## Quick start (run from source)

```bash
git clone https://github.com/<you>/trade-recorder.git
cd trade-recorder
npm install
npm start
```

That's it — the window opens on the Capture page. Pick a screen, draw a box over your PnL, hit **▶ Auto-watch PnL**.

> **First run only**: Tesseract.js downloads the English traineddata file (~10 MB) from `https://tessdata.projectnaptha.com`. It's cached in the app's IndexedDB thereafter and never fetched again. The Tesseract WASM core itself is already bundled locally.

---

## Building installable binaries

Packaging is wired up via [`electron-builder`](https://www.electron.build/). Output lands in `./dist/`.

```bash
# Default target for your current OS
npm run dist

# Or pick explicitly
npm run dist:win    # → NSIS installer + portable .exe
npm run dist:mac    # → .dmg + .zip (signed/notarised only if you set creds)
npm run dist:linux  # → AppImage + .deb
```

Unpacked dev build (great for quick smoke-tests without creating an installer):

```bash
npm run pack
# → dist/win-unpacked/Trade Recorder.exe  (etc.)
```

### Platform notes

| Platform | Output artifacts | Notes |
|---|---|---|
| **Windows** | `Trade Recorder-<version>-x64.exe` (NSIS) and `-portable.exe` | NSIS is the normal installer, portable is a single-file exe that needs no install. |
| **macOS** | `.dmg` and `.zip` | Cross-building macOS artifacts from Windows is **not** supported — build on a Mac. For distribution outside your own machine you need an Apple Developer ID and notarisation. |
| **Linux** | `.AppImage` and `.deb` | AppImage runs anywhere; `.deb` installs on Debian/Ubuntu. |

### What gets bundled

Only the assets the app needs — see the `build.files` list in `package.json`. Tesseract's WASM core and worker script are explicitly `asarUnpack`ed so that the worker thread can load them at runtime.

### First-build gotchas

- **Antivirus blocks the output `.exe`** — common for unsigned Electron builds. Either code-sign the binary or whitelist the file.
- **`symbolic link privilege not held` on Windows** — run the package command from an elevated PowerShell, or enable Developer Mode in Windows Settings.
- **electron-builder downloads a cached Electron binary** on first build — 70–100 MB — into `%LOCALAPPDATA%\electron-builder\Cache\`. Subsequent builds reuse it.

---

## How it works

```
  ┌─────────────┐    desktopCapturer    ┌────────────────┐
  │  Electron   │──────────────────────▶│ getUserMedia() │
  │  main.js    │                       │   MediaStream  │
  └─────────────┘                       └───────┬────────┘
         ▲                                      │
         │ IPC (saveClip, listClips, ...)       ▼
         │                               ┌────────────────────┐
         │                               │  MediaRecorder     │
         │                               │  (rolling buffer,  │
         │                               │   1 s timeslices)  │
         │                               └───────┬────────────┘
         │                                       │ chunks[]
         │                                       ▼
         │                               ┌────────────────────┐
         │                               │  Region crop +     │
         │                               │  preprocess 2× +   │
         │                               │  binarize          │
         │                               └───────┬────────────┘
         │                                       ▼
         │                               ┌────────────────────┐
         │                               │  Tesseract.js WASM │
         │                               │  (local core,      │
         │                               │   eng traineddata) │
         │                               └───────┬────────────┘
         │                                       │ parsed number
         │                                       ▼
         │                               ┌────────────────────┐
         │ .webm + meta  ◀───────────────│ Trigger state m/c: │
         │                               │  start / stop      │
         │                               └────────────────────┘
```

- The **rolling buffer** is an array of `{timestamp, Blob}` chunks emitted by `MediaRecorder` every 1 s. Anything older than your configured buffer length is trimmed. On trigger, the chunks spanning `triggerStart - preroll → now` are concatenated into a single `.webm` Blob and written through IPC.
- The **detector** state machine is: `idle → watching → recording → watching`, with transitions driven by `|Δvalue| >= threshold` (enter recording) and `(now - lastChangeAt) >= stableSeconds` (exit recording). A hard `maxClipSeconds` caps any single capture.
- **PnL** is derived as `endValue - startValue`, where `startValue` is the last sample _before_ the trigger and `endValue` is the last sample before stability.

---

## Project layout

```
trade-recorder/
├── main.js              # Electron main process: IPC, file I/O, desktopCapturer
├── preload.js           # contextBridge → window.api
├── scripts/
│   └── start.js         # Dev launcher (clears ELECTRON_RUN_AS_NODE)
├── src/
│   ├── index.html       # Single page + 4 routes (Capture, Clips, Journal, Settings)
│   ├── styles.css       # Edgeable-themed UI (DM Sans / DM Mono / Bebas Neue)
│   ├── app.js           # Bootstrap + router + shared state
│   ├── engine.js        # RecorderEngine (rolling buffer, trigger-window slicing)
│   └── pages/
│       ├── recorder.js  # Source picker, preview, rolling buffer, manual record
│       ├── monitor.js   # Region selection, OCR loop, trigger state machine
│       ├── clips.js     # Clips library grid
│       ├── journal.js   # PnL journal table
│       └── settings.js  # Clips folder, buffer length, fps, bitrate, OCR whitelist
├── package.json         # + electron-builder config under "build"
└── README.md
```

---

## Using the app

1. **Capture page** → left column: click a display or a window. The live preview appears on the right and the rolling buffer starts filling.
2. **Draw the region** by click-dragging on the preview. The box is persistent and redraws on resize; drag again to replace it, or hit **Clear region**.
3. **Watch the Live OCR input** thumbnail that appears below the preview — that is literally the pixels Tesseract is seeing each tick. If the digits look clean, you're good.
4. **Tune the detector** if needed (poll interval, change threshold, pre-roll, stable-stop, max clip).
5. Hit **▶ Auto-watch PnL**. Status chip turns blue.
6. The moment your PnL moves → state flips to `recording`, status chip turns red, a clip is being captured.
7. When the number is stable for your stable-stop window → clip is saved with start/end/PnL into **Clips** and **Journal**.

Use **● Manual record** if you just want to capture an arbitrary window without the detector.

---

## Where things live on disk

| Purpose | Path |
|---|---|
| Clips (`.webm`) | `<Videos>\TradeRecorder\` by default; configurable in Settings |
| Clips metadata | `<userData>\clips.json` |
| Journal entries | `<userData>\journal.json` |
| Settings | `<userData>\settings.json` |

`<userData>` is Electron's per-user app data folder:
- Windows: `%APPDATA%\Trade Recorder\`
- macOS: `~/Library/Application Support/Trade Recorder/`
- Linux: `~/.config/Trade Recorder/`

---

## Tuning tips

- **Bigger region = better OCR.** Tesseract likes pixels. A 40×18 box will be jittery; a 200×60 box is rock solid.
- **Change threshold** should be the smallest delta you actually care about. `0.01` catches every tick; `1.0` only catches whole-dollar moves.
- **Stable stop** is how long the number must stay put before the clip ends. 6–10 s is a good default.
- **OCR whitelist** (Settings) — strip it down to exactly the characters your broker shows. If there's no currency symbol, drop `$`; if there's no sign, drop `-+`. Fewer chars = fewer false reads.
- **Rolling buffer length** caps RAM. 10–15 s pre-roll is usually plenty.

---

## Troubleshooting

### "TypeError: Cannot read properties of undefined (reading 'whenReady')" on `npm start`
Your shell has `ELECTRON_RUN_AS_NODE=1` set, which makes Electron behave as a Node binary. The `scripts/start.js` launcher already unsets this for you — make sure you're running `npm start`, not `electron .` directly.

### The Live OCR input thumbnail is empty / the parsed value stays `—`
- Your region is too small, too low-contrast, or contains non-numeric glyphs (e.g. tooltip arrows).
- Try redrawing over a tighter rectangle containing **only** the digits.
- Widen the OCR whitelist if your broker uses exotic separators.

### Clips folder is empty but the app says "Last clip: ..."
Open **Settings** and verify the clips folder is writeable. The default is `~/Videos/TradeRecorder`.

### Antivirus flags the packaged `.exe`
Unsigned Electron binaries frequently trip heuristic AV. Either code-sign the build or whitelist the file.

---

## Tech stack

- [Electron](https://www.electronjs.org/) 32 (main + renderer with context isolation)
- Native `desktopCapturer` + `getUserMedia({ video: { chromeMediaSource: 'desktop' } })`
- `MediaRecorder` with a 1-second timeslice for the rolling buffer
- [Tesseract.js](https://tesseract.projectnaptha.com/) 5 (WASM core bundled locally, English traineddata lazy-loaded)
- [electron-builder](https://www.electron.build/) for packaging
- Vanilla HTML/CSS/ES modules — no build step for the renderer

---

## License

MIT. Use it, ship it, fork it, just don't blame me when your strategy blows up.
