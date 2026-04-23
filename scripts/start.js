// Launch Electron with ELECTRON_RUN_AS_NODE cleared, regardless of
// what the parent shell had set. Some Windows environments persist
// ELECTRON_RUN_AS_NODE=1, which makes `electron .` behave as plain Node.
const { spawn } = require('child_process');
const path = require('path');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const electronBin = require('electron');
const child = spawn(electronBin, [path.join(__dirname, '..')], {
  stdio: 'inherit',
  env,
  windowsHide: false,
});

child.on('exit', (code) => process.exit(code ?? 0));
