const { app, BrowserWindow, ipcMain, dialog, clipboard, safeStorage, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const pty = require('node-pty');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:net');
const path = require('node:path');
const { createAiHandlers } = require('./ai.cjs');

const root = path.resolve(__dirname, '..');
const serverFile = path.join(root, 'server.mjs');
let backend;
let mainWindow;
let quitting = false;
let backendUrl;
const terminalSessions = new Map();

ipcMain.on('forge-window:minimize', () => mainWindow?.minimize());
ipcMain.on('forge-window:toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('forge-window:close', () => mainWindow?.close());
app.on('before-quit', () => { for (const { terminal } of terminalSessions.values()) terminal.kill(); terminalSessions.clear(); });
ipcMain.handle('forge-dialog:open-file', async () => {
  if (!mainWindow || !backendUrl) return null;
  const status = await fetch(`${backendUrl}/api/status`).then(response => response.json());
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open File',
    defaultPath: status.workspace,
    properties: ['openFile'],
  });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('forge-dialog:open-folder', async () => {
  if (!mainWindow || !backendUrl) return null;
  const status = await fetch(`${backendUrl}/api/status`).then(response => response.json());
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Folder',
    defaultPath: status.workspace,
    properties: ['openDirectory', 'createDirectory'],
  });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('forge-dialog:extension-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Install Local Extension', properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('forge-terminal:create', async (event, dimensions = {}) => {
  if (!backendUrl) throw new Error('Atlas IDE workspace is not ready yet');
  const status = await fetch(`${backendUrl}/api/status`).then(response => response.json());
  const shell = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');
  const id = randomUUID();
  const terminal = pty.spawn(shell, process.platform === 'win32' ? [] : ['-l'], {
    name: 'xterm-256color', cols: Math.max(40, Math.min(300, Number(dimensions.cols) || 100)), rows: Math.max(10, Math.min(120, Number(dimensions.rows) || 24)),
    cwd: status.workspace, env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  terminalSessions.set(id, { terminal, owner: event.sender.id });
  terminal.onData(data => { if (!event.sender.isDestroyed()) event.sender.send('forge-terminal:data', { id, data }); });
  terminal.onExit(({ exitCode, signal }) => {
    terminalSessions.delete(id);
    if (!event.sender.isDestroyed()) event.sender.send('forge-terminal:exit', { id, exitCode, signal });
  });
  return { id, shell: path.basename(shell), cwd: status.workspace };
});
ipcMain.on('forge-terminal:write', (event, { id, data } = {}) => {
  const session = terminalSessions.get(id);
  if (session?.owner === event.sender.id && typeof data === 'string') session.terminal.write(data);
});
ipcMain.on('forge-terminal:resize', (event, { id, cols, rows } = {}) => {
  const session = terminalSessions.get(id);
  if (session?.owner === event.sender.id) session.terminal.resize(Math.max(40, Math.min(300, Number(cols) || 80)), Math.max(10, Math.min(120, Number(rows) || 24)));
});
ipcMain.on('forge-terminal:close', (event, id) => {
  const session = terminalSessions.get(id);
  if (session?.owner === event.sender.id) { terminalSessions.delete(id); session.terminal.kill(); }
});
ipcMain.handle('forge-clipboard:read', () => clipboard.readText());
ipcMain.handle('forge-clipboard:write', (_event, value) => clipboard.writeText(String(value)));

const ai = createAiHandlers({ app, safeStorage, getWorkspace: async () => {
  if (!backendUrl) return process.cwd();
  const status = await fetch(`${backendUrl}/api/status`).then(response => response.json());
  return status.workspace;
} });
ipcMain.handle('forge-ai:status', () => ai.status());
ipcMain.handle('forge-ai:save-key', (_event, provider, key) => ai.saveKey(provider, key));
ipcMain.handle('forge-ai:remove-key', (_event, provider) => ai.removeKey(provider));
ipcMain.handle('forge-ai:chat', (_event, provider, payload) => ai.chat(provider, payload));

function availablePort() {
  const probe = port => new Promise(resolve => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(error => resolve(!error)));
  });
  const randomPort = () => new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
  return (async () => {
    const portFile = path.join(app.getPath('userData'), 'backend-port');
    try {
      const savedPort = Number((await fs.readFile(portFile, 'utf8')).trim());
      if (Number.isInteger(savedPort) && savedPort > 1024 && savedPort < 65536 && await probe(savedPort)) return savedPort;
    } catch {}
    const port = await randomPort();
    await fs.mkdir(path.dirname(portFile), { recursive: true });
    const tempFile = `${portFile}.tmp`;
    await fs.writeFile(tempFile, `${port}\n`, { mode: 0o600 });
    await fs.rename(tempFile, portFile);
    return port;
  })();
}

function startBackend(port) {
  const packaged = app.isPackaged;
  const serverRuntime = packaged ? process.execPath : (process.env.FORGE_NODE_BINARY || 'node');
  backend = spawn(serverRuntime, [serverFile], {
    cwd: root,
    env: { ...process.env, ...(packaged ? { ELECTRON_RUN_AS_NODE: '1', FORGE_WORKSPACE: process.env.FORGE_WORKSPACE || path.join(app.getPath('documents'), 'Atlas Projects') } : {}), HOST: '127.0.0.1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  backend.stdout.on('data', data => process.stdout.write(`[Atlas service] ${data}`));
  backend.stderr.on('data', data => process.stderr.write(`[Atlas service] ${data}`));
  backend.on('exit', (code, signal) => {
    if (!quitting && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('forge-backend-exit', { code, signal });
    }
  });
}

async function waitForBackend(port) {
  const url = `http://127.0.0.1:${port}`;
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    if (!backend || backend.exitCode !== null) {
      throw new Error('Atlas service stopped before it became ready. Check the terminal output.');
    }
    try {
      const response = await fetch(`${url}/api/status`);
      if (response.ok) return url;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Atlas service did not start within 15 seconds.');
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    frame: false,
    transparent: process.platform !== 'win32',
    backgroundColor: '#00000000',
    hasShadow: true,
    title: 'Atlas IDE',
    icon: path.join(root, 'public/logo/logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.platform === 'darwin') mainWindow.setVibrancy('sidebar');
  if (process.platform === 'win32') mainWindow.setBackgroundMaterial('acrylic');

  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith('https://')) shell.openExternal(target);
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(`${url}?electron=1`);
}

app.setName('Atlas IDE');
app.setPath('userData', path.join(app.getPath('appData'), 'forge-ide'));
app.whenReady().then(async () => {
  try {
    const port = await availablePort();
    startBackend(port);
    const url = await waitForBackend(port);
    backendUrl = url;
    createWindow(url);
  } catch (error) {
    console.error(error);
    app.quit();
  }
});

app.on('before-quit', () => {
  quitting = true;
  if (backend && backend.exitCode === null) backend.kill('SIGTERM');
});

app.on('window-all-closed', () => app.quit());
