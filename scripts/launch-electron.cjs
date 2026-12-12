const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const candidates = [
  process.env.FORGE_ELECTRON_BINARY,
  path.join(root, 'node_modules/electron/dist/electron'),
  '/usr/bin/electron',
  '/usr/lib/electron/electron',
  ...fs.readdirSync('/usr/lib').filter(name => /^electron\d+$/.test(name)).map(name => `/usr/lib/${name}/electron`),
].filter(Boolean);

let binary = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
if (!binary) {
  const found = spawnSync('sh', ['-lc', 'command -v electron'], { encoding: 'utf8' });
  binary = found.status === 0 ? found.stdout.trim() : null;
}
if (!binary && fs.existsSync(path.join(root, 'node_modules/.bin/electron'))) {
  binary = path.join(root, 'node_modules/.bin/electron');
}
if (!binary) {
  console.error('Electron runtime not found. Install dependencies with npm install or install Electron from your Linux distribution.');
  process.exit(1);
}

const env = { ...process.env };
delete env.ELECTRON_FORCE_IS_PACKAGED;
delete env.ELECTRON_IS_DEV;
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(binary, [root], { cwd: root, env, stdio: 'inherit' });
child.on('error', error => { console.error(`Could not launch Electron: ${error.message}`); process.exitCode = 1; });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
