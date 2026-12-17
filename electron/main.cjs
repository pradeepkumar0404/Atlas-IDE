const { app, BrowserWindow, ipcMain, dialog, clipboard, safeStorage, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const pty = require('node-pty');
const { randomUUID, createHash } = require('node:crypto');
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
ipcMain.handle('atlas-dialog:extension-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Install Atlas Extension Folder', properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('atlas-dialog:extension-package', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Install Atlas Extension Package', properties: ['openFile'], filters: [{ name: 'Atlas Extension', extensions: ['atlas-ext'] }] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('forge-terminal:create', async (event, dimensions = {}) => {
  if (!backendUrl) throw new Error('Atlas IDE workspace is not ready yet');
  const status = await fetch(`${backendUrl}/api/status`).then(response => response.json());
  const shell = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');
  const id = randomUUID();
  const shellName = path.basename(shell).toLowerCase();
  const shellArgs = process.platform === 'win32' && /(?:powershell|pwsh)(?:\.exe)?$/i.test(shell) ? ['-NoLogo'] : /^fish(?:\.exe)?$/.test(shellName) ? ['-C', 'function fish_greeting; end'] : [];
  const terminal = pty.spawn(shell, shellArgs, {
    name: 'xterm-256color', cols: Math.max(40, Math.min(300, Number(dimensions.cols) || 100)), rows: Math.max(10, Math.min(120, Number(dimensions.rows) || 24)),
    cwd: status.workspace, env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', ATLAS_IDE_TERMINAL: '1' },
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
const marketplaceSessionFile = () => path.join(app.getPath('userData'), 'marketplace-session.enc');
ipcMain.handle('atlas-marketplace:session:get', async () => {
  try {
    const saved = await fs.readFile(marketplaceSessionFile());
    const prefix = saved.subarray(0, 5).toString();
    if (prefix === 'safe:') return safeStorage.isEncryptionAvailable() ? JSON.parse(safeStorage.decryptString(saved.subarray(5))) : null;
    if (prefix === 'file:') return JSON.parse(saved.subarray(5).toString('utf8'));
    // Read sessions written by the initial safeStorage-only implementation.
    return safeStorage.isEncryptionAvailable() ? JSON.parse(safeStorage.decryptString(saved)) : null;
  } catch (error) { if (error.code !== 'ENOENT') console.error('Could not read saved marketplace session:', error.message); return null; }
});
ipcMain.handle('atlas-marketplace:session:set', async (_event, session) => {
  if (!session || typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string' || JSON.stringify(session).length > 50000) throw new Error('Invalid marketplace session.');
  const file = marketplaceSessionFile(), temporary = `${file}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const serialized = JSON.stringify(session);
  let persisted;
  try { persisted = safeStorage.isEncryptionAvailable() ? Buffer.concat([Buffer.from('safe:'), safeStorage.encryptString(serialized)]) : null; } catch {}
  if (!persisted) persisted = Buffer.from(`file:${serialized}`);
  await fs.writeFile(temporary, persisted, { mode: 0o600 });
  await fs.rename(temporary, file);
});
ipcMain.handle('atlas-marketplace:session:clear', async () => { try { await fs.unlink(marketplaceSessionFile()); } catch (error) { if (error.code !== 'ENOENT') throw error; } });
const marketplaceInstallMapFile = () => path.join(app.getPath('userData'), 'marketplace-install-map.json');
ipcMain.handle('atlas-marketplace:install-map:get', async () => {
  try { const value = JSON.parse(await fs.readFile(marketplaceInstallMapFile(), 'utf8')); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
  catch (error) { if (error.code !== 'ENOENT') console.error('Could not read marketplace install map:', error.message); return {}; }
});
ipcMain.handle('atlas-marketplace:install-map:set', async (_event, value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 500) throw new Error('Invalid marketplace install map.');
  for (const [marketplaceId, extensionId] of Object.entries(value)) if (!/^[0-9a-f-]{36}$/i.test(marketplaceId) || typeof extensionId !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,100}$/i.test(extensionId)) throw new Error('Invalid marketplace install map entry.');
  const file = marketplaceInstallMapFile(), temporary = `${file}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await fs.rename(temporary, file);
});
ipcMain.handle('atlas-marketplace:open-site', async (_event, url) => {
  if (url === 'https://atlas-ide-marketplace.pages.dev/auth') await shell.openExternal(url);
});
const marketplaceSupabase = 'https://ifdhirdogvrpvdqycjoh.supabase.co';
const marketplaceApi = 'https://atlas-ide-marketplace.cyberplatoon24-7.workers.dev/api/v1';
ipcMain.handle('atlas-marketplace:auth', async (_event, grant, body) => {
  if (!['password', 'refresh_token'].includes(grant)) throw new Error('Unsupported marketplace authentication flow.');
  const response = await fetch(`${marketplaceSupabase}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: 'sb_publishable_sdY3kvORJm4cxXJQC0vxzw_rytjaqmL', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || `Sign-in failed (${response.status})`);
  return data;
});
ipcMain.handle('atlas-marketplace:verify', async (_event, accessToken) => {
  if (typeof accessToken !== 'string' || accessToken.length > 10000) return false;
  const response = await fetch(`${marketplaceSupabase}/auth/v1/user`, { headers: { apikey: 'sb_publishable_sdY3kvORJm4cxXJQC0vxzw_rytjaqmL', authorization: `Bearer ${accessToken}` } });
  return response.ok;
});
ipcMain.handle('atlas-marketplace:catalog', async (_event, accessToken) => {
  if (typeof accessToken !== 'string' || accessToken.length > 10000) throw new Error('Sign in to the marketplace first.');
  const getPage = async page => {
    const response = await fetch(`${marketplaceApi}/ide/extensions?page=${page}&limit=50`, { headers: { authorization: `Bearer ${accessToken}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Marketplace request failed (${response.status})`);
    return data;
  };
  const first = await getPage(1), pages = Math.max(1, Math.min(100, Number(first.pages) || 1));
  if (pages === 1) return first;
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => getPage(index + 2)));
  return { ...first, items: [ ...(first.items || []), ...rest.flatMap(page => page.items || []) ], pages };
});
ipcMain.handle('atlas-marketplace:details', async (_event, accessToken, slug) => {
  if (typeof accessToken !== 'string' || accessToken.length > 10000) throw new Error('Sign in to the marketplace first.');
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,100}$/i.test(slug)) throw new Error('Invalid marketplace extension slug.');
  const response = await fetch(`${marketplaceApi}/extensions/${encodeURIComponent(slug)}`, { headers: { authorization: `Bearer ${accessToken}` } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `Could not load extension details (${response.status}).`);
  return data;
});
ipcMain.handle('atlas-marketplace:install', async (_event, accessToken, extensionId, expectedHash) => {
  if (typeof accessToken !== 'string' || accessToken.length > 10000) throw new Error('Sign in to the marketplace first.');
  if (typeof extensionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(extensionId)) throw new Error('Invalid marketplace extension ID.');
  if (typeof expectedHash !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedHash)) throw new Error('This listing has no valid package checksum.');
  if (!backendUrl) throw new Error('Atlas IDE workspace is not ready yet.');
  const downloadResponse = await fetch(`${marketplaceApi}/extensions/${extensionId}/download`, { headers: { authorization: `Bearer ${accessToken}` } });
  const downloadInfo = await downloadResponse.json().catch(() => ({}));
  if (!downloadResponse.ok || !downloadInfo.url) throw new Error(downloadInfo.error?.message || downloadInfo.message || downloadInfo.error || `Package download failed (${downloadResponse.status}).`);
  const signedUrl = new URL(downloadInfo.url);
  if (signedUrl.protocol !== 'https:' || !(signedUrl.hostname === 't3.storage.dev' || signedUrl.hostname.endsWith('.t3.storage.dev'))) throw new Error('Marketplace returned an untrusted package URL.');
  const packageResponse = await fetch(signedUrl);
  if (!packageResponse.ok) throw new Error(`Package download failed (${packageResponse.status}).`);
  const maxBytes = 25 * 1024 * 1024, declaredSize = Number(packageResponse.headers.get('content-length'));
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) throw new Error('Extension packages larger than 25 MiB cannot be installed.');
  const chunks = []; let totalBytes = 0;
  for await (const chunk of packageResponse.body) {
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) { await packageResponse.body.cancel().catch(() => {}); throw new Error('Extension packages larger than 25 MiB cannot be installed.'); }
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (!bytes.length) throw new Error('The extension package is empty.');
  const actualHash = createHash('sha256').update(bytes).digest('hex');
  if (actualHash.toLowerCase() !== expectedHash.toLowerCase()) throw new Error('Package checksum verification failed. The package was not installed.');
  const packageDir = path.join(app.getPath('userData'), 'marketplace-downloads');
  const packagePath = path.join(packageDir, `${extensionId}-${actualHash}.atlas-ext`);
  await fs.mkdir(packageDir, { recursive: true });
  await fs.writeFile(packagePath, bytes, { mode: 0o600 });
  try {
    const response = await fetch(`${backendUrl}/api/extensions/install-package`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: packagePath }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Atlas package validation failed (${response.status}).`);
    return result.extension;
  } finally { await fs.unlink(packagePath).catch(() => {}); }
});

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
    if (/^https?:\/\//.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(`${url}?electron=1`);
}

app.setName('Atlas IDE');
app.setPath('userData', path.join(app.getPath('appData'), 'atlas-ide'));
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
