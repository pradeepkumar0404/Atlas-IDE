import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import readline from 'node:readline';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = path.join(ROOT, 'host.cjs');
const API_VERSION = '1.0.0';
const MAX_VSIX = 120 * 1024 * 1024;
const PERMISSIONS = new Set(['workspace.read', 'workspace.write', 'network', 'terminal', 'process', 'secrets', 'ai']);
const CONTRIBUTION_KEYS = ['commands', 'views', 'toolbar', 'editorActions', 'menus', 'statusBar', 'themes', 'languages', 'completionProviders', 'hoverProviders', 'debuggers', 'sourceControl', 'terminal', 'aiProviders', 'aiAgents', 'configuration', 'problemMatchers', 'walkthroughs', 'breakpoints', 'grammars', 'jsonValidation', 'keybindings', 'submenus', 'viewsWelcome', 'yamlValidation', 'languageModelTools'];
const emptyContributes = () => Object.fromEntries(CONTRIBUTION_KEYS.map(key => [key, []]));
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const safeId = value => /^[a-z0-9][a-z0-9._-]{1,100}$/i.test(value || '') && !value.includes('..');
const inside = (base, target) => target === base || target.startsWith(base + path.sep);
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function entryPointExists(extensionDir, relativeEntry) {
  const base = path.resolve(extensionDir, relativeEntry);
  if (!inside(extensionDir, base)) return false;
  const candidates = [base, ...['.js', '.cjs', '.mjs', '.json'].map(extension => `${base}${extension}`), path.join(base, 'index.js'), path.join(base, 'index.cjs'), path.join(base, 'index.mjs')];
  for (const candidate of candidates) {
    if (!inside(extensionDir, candidate)) continue;
    if (await fs.stat(candidate).then(stat => stat.isFile(), () => false)) return true;
  }
  return false;
}

function validateContributes(contributes = {}) {
  if (!plain(contributes)) throw new Error('manifest.contributes must be an object');
  const result = emptyContributes();
  for (const key of CONTRIBUTION_KEYS) {
    const value = contributes[key] ?? [];
    if (!Array.isArray(value) || value.length > 500) throw new Error(`manifest.contributes.${key} must be an array (max 500)`);
    result[key] = value.map(item => {
      if (!plain(item)) throw new Error(`Each ${key} contribution must be an object`);
      const copy = structuredClone(item);
      if (key === 'commands' && (typeof copy.command !== 'string' || typeof copy.title !== 'string')) throw new Error('Commands require command and title strings');
      if (key === 'views' && (typeof copy.id !== 'string' || typeof copy.title !== 'string')) throw new Error('Views require id and title strings');
      if (key === 'themes') {
        if (typeof copy.id !== 'string' || typeof copy.label !== 'string' || !plain(copy.colors)) throw new Error('Themes require id, label and colors');
        for (const [token, color] of Object.entries(copy.colors)) if (!/^--(?:bg|panel|panel2|panel3|text|muted|accent|editor)$/.test(token) || !/^#[\da-f]{3,8}$/i.test(String(color))) throw new Error(`Unsupported theme color token/value: ${token}`);
      }
      return copy;
    });
  }
  if (plain(contributes.menus)) {
    // VS Code package.json uses an object keyed by menu location.
    result.menus = Object.entries(contributes.menus).flatMap(([menu, items]) => Array.isArray(items) ? items.map(item => ({ ...item, menu })) : []);
  }
  return result;
}

function normalizeManifest(source, root, { vsix = false, namespace = null } = {}) {
  if (!plain(source)) throw new Error('Extension manifest must be a JSON object');
  const forge = plain(source.forgeExtension) ? source.forgeExtension : plain(source.forge) ? source.forge : null;
  const packageName = String(source.name || '');
  const fallbackId = namespace && packageName ? `${namespace}.${packageName}` : packageName;
  const id = String(forge?.id || source.id || fallbackId).toLowerCase();
  if (!safeId(id) || !id.includes('.')) throw new Error('Extension id must be a publisher.name identifier');
  const publisher = String(forge?.publisher || source.publisher || namespace || id.split('.')[0]);
  const name = String(forge?.name || source.displayName || source.name || id);
  const version = String(forge?.version || source.version || '0.0.0');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Extension version must be semantic version x.y.z');
  const requested = forge?.permissions ?? source.permissions ?? [];
  if (!Array.isArray(requested)) throw new Error('Extension permissions must be an array');
  const requestedPermissions = [...new Set(requested)];
  if (requestedPermissions.some(p => !PERMISSIONS.has(p))) throw new Error(`Permissions may only be: ${[...PERMISSIONS].join(', ')}`);
  const engines = forge?.engines || source.engines || {};
  if (engines.forge && !satisfiesForge(String(engines.forge))) throw new Error(`Extension requires Forge ${engines.forge}; current Forge API is ${API_VERSION}`);
  const relativeEntry = forge?.entryPoint || source.entryPoint || source.main || null;
  if (relativeEntry != null && (typeof relativeEntry !== 'string' || path.isAbsolute(relativeEntry) || relativeEntry.split(/[\\/]/).includes('..'))) throw new Error('Entry point must be a safe path inside the extension folder');
  const standard = source.contributes || {};
  const custom = forge?.contributes || {};
  const contributes = normalizeContributions({ ...standard, ...custom });
  const dependencies = [...new Set([...(forge?.dependencies || []), ...(source.extensionDependencies || [])])].map(String);
  if (dependencies.some(dep => !safeId(dep) || !dep.includes('.'))) throw new Error('Extension dependencies must be publisher.name identifiers');
  const networkHosts = [...new Set((forge?.networkHosts || source.networkHosts || []).map(host => String(host).toLowerCase()))];
  if (networkHosts.some(host => !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host))) throw new Error('networkHosts must contain plain DNS host names');
  const declaredActivationEvents = forge?.activationEvents || source.activationEvents || ['onStartupFinished'];
  if (!Array.isArray(declaredActivationEvents) || declaredActivationEvents.some(event => typeof event !== 'string')) throw new Error('activationEvents must be an array of strings');
  const manifest = {
    manifestVersion: 1,
    apiVersion: String(forge?.apiVersion || '1.0.0'),
    id, name, publisher, version,
    description: String(forge?.description || source.description || '').slice(0, 4000),
    entryPoint: relativeEntry,
    activationEvents: [...new Set(declaredActivationEvents)],
    permissions: requestedPermissions,
    networkHosts,
    dependencies,
    engines: { forge: String(engines.forge || '>=0.1.0'), vscode: engines.vscode || null },
    forgeNative: Boolean(forge || engines.forge),
    contributes,
    configuration: forge?.configuration || source.contributes?.configuration || [],
    _vsix: Boolean(vsix),
  };
  const extDir = root;
  if (manifest.entryPoint) {
    const entry = path.resolve(extDir, manifest.entryPoint);
    if (!inside(extDir, entry)) throw new Error('Entry point escapes extension directory');
  }
  return manifest;
}

function normalizeContributions(source) {
  const contributes = { ...source };
  // VS Code calls toolbar contributions commands/menus, and uses standard
  // package.json contribution names. Convert only data; code still runs in host.
  if (Array.isArray(source.commands)) contributes.commands = source.commands.map(item => ({ command: item.command, title: item.title, category: item.category }));
  if (Array.isArray(source.languages)) contributes.languages = source.languages.map(item => ({ id: item.id, aliases: item.aliases, extensions: item.extensions, filenamePatterns: item.filenamePatterns }));
  if (Array.isArray(source.themes)) contributes.themes = source.themes.map(item => ({ id: item.id || item.label, label: item.label || item.id, uiTheme: item.uiTheme, path: item.path, colors: item.colors || {} })).filter(item => Object.keys(item.colors).length);
  if (Array.isArray(source.configuration)) contributes.configuration = source.configuration;
  if (plain(source.menus)) contributes.menus = Object.entries(source.menus).flatMap(([menu, items]) => {
    if (!Array.isArray(items)) throw new Error(`Unsupported extension: contributes.menus.${menu} must be an array`);
    return items.map(item => ({ ...item, menu }));
  });
  if (plain(source.views)) contributes.views = Object.values(source.views).flatMap(items => Array.isArray(items) ? items : []);
  for (const key of CONTRIBUTION_KEYS) {
    if (source[key] == null || Array.isArray(contributes[key])) continue;
    // VS Code uses object maps for a number of optional manifest contribution
    // points. Preserve their values as data rather than rejecting the package.
    if (plain(source[key])) contributes[key] = Object.entries(source[key]).map(([id, value]) => plain(value) ? { id, ...value } : { id, value });
  }
  return validateContributes(contributes);
}

function satisfiesForge(range) {
  if (range === '*' || range === '>=0.1.0' || range === '^1' || range === '^1.0.0') return true;
  const match = /^(>=|\^|~)?(\d+)\.(\d+)\.(\d+)$/.exec(range.trim());
  if (!match) return false;
  const [, op, major, minor] = match;
  return op === '>=' ? Number(major) <= 1 : Number(major) === 1 && (op !== '~' || Number(minor) <= 0);
}

function fromVsixEntries(entries, outputRoot) {
  const names = Object.keys(entries);
  for (const name of names) {
    const normalized = name.replaceAll('\\', '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.split('/').some(part => part === '..')) throw new Error(`Unsafe path in VSIX archive: ${name}`);
  }
  const total = names.reduce((sum, name) => sum + entries[name].length, 0);
  if (total > 350 * 1024 * 1024) throw new Error('VSIX expands beyond the 350 MB safety limit');
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('/')) continue;
    let target = path.join(outputRoot, name);
    if (name.startsWith('extension/')) target = path.join(outputRoot, name.slice('extension/'.length));
    if (name.startsWith('extension.vsixmanifest') || name.startsWith('[Content_Types].xml')) continue;
    if (!inside(outputRoot, target)) throw new Error(`Unsafe path in VSIX archive: ${name}`);
    fsSync.mkdirSync(path.dirname(target), { recursive: true });
    fsSync.writeFileSync(target, data, { mode: 0o600 });
  }
}

function collectContributions(manifest, runtime = {}) {
  const result = emptyContributes();
  for (const key of CONTRIBUTION_KEYS) {
    const config = key === 'configuration' ? manifest.configuration : manifest.contributes[key];
    result[key] = [...(Array.isArray(config) ? config : []), ...(Array.isArray(runtime[key]) ? runtime[key] : [])];
  }
  return result;
}

export class ExtensionManager {
  constructor({ dataDir, getWorkspace, forgeVersion = '0.1.0' }) {
    const defaultDataDir=process.platform==='win32'?path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'Forge IDE'):process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support','Forge IDE'):path.join(process.env.XDG_DATA_HOME||path.join(os.homedir(),'.local','share'),'forge-ide');
    this.dataDir = path.resolve(dataDir || process.env.FORGE_DATA_DIR || defaultDataDir);
    this.extensionsDir = path.join(this.dataDir, 'extensions');
    this.storageDir = path.join(this.dataDir, 'extension-data');
    this.indexPath = path.join(this.dataDir, 'extensions.json');
    this.getWorkspace = getWorkspace;
    this.forgeVersion = forgeVersion;
    this.records = new Map();
    this.runtimes = new Map();
    this.logs = new Map();
  }

  async init() {
    await Promise.all([fs.mkdir(this.extensionsDir, { recursive: true }), fs.mkdir(this.storageDir, { recursive: true })]);
    try {
      const saved = await json(this.indexPath);
      for (const record of saved.extensions || []) if (safeId(record.id)) this.records.set(record.id, record);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const item of this.records.values()) {
      if (!item.enabled) continue;
      const startup = await this.readManifest(path.join(this.extensionsDir, item.id), item.id).catch(() => null);
      if (startup?.engines?.vscode && !startup.forgeNative) { item.enabled = false; item.runtimeError = 'VS Code extension runtime is not supported. Configure its language server in Settings → Toolchains.'; await this.saveIndex(); continue; }
      if (!startup?.activationEvents?.some(event => event === '*' || event === 'onStartupFinished')) continue;
      try { await this.start(item); }
      catch (error) { item.runtimeError = error.message; item.enabled = false; await this.saveIndex(); }
    }
    return this;
  }

  async saveIndex() {
    const temp = `${this.indexPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(temp, JSON.stringify({ version: 1, extensions: [...this.records.values()] }, null, 2), { mode: 0o600 });
    await fs.rename(temp, this.indexPath);
  }

  async readManifest(extDir, expectedId) {
    let source, isVsix = false;
    for (const filename of ['forge-extension.json', '.forge-extension.json']) {
      try { source = await json(path.join(extDir, filename)); break; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!source) {
      source = await json(path.join(extDir, 'package.json'));
      isVsix = true;
      source = structuredClone(source);
      const contrib = source.contributes || {};
      if (plain(contrib.configuration) && plain(contrib.configuration.properties)) {
        contrib.configuration = Object.entries(contrib.configuration.properties).map(([key, value]) => ({ key, title: key, ...value }));
      }
      if (Array.isArray(contrib.themes)) {
        contrib.themes = await Promise.all(contrib.themes.map(async theme => {
          if (theme.colors || !theme.path) return theme;
          const file = path.resolve(extDir, theme.path);
          if (!inside(extDir, file)) throw new Error('Theme path escapes extension folder');
          const themeFile = await json(file);
          const colors = {};
          const mappings = { 'editor.background': '--editor', 'sideBar.background': '--panel', 'sideBar.foreground': '--text', foreground: '--text', descriptionForeground: '--muted', 'button.background': '--accent' };
          for (const [key, value] of Object.entries(themeFile.colors || {})) if (mappings[key] && /^#[\da-f]{3,8}$/i.test(String(value))) colors[mappings[key]] = value;
          return { ...theme, colors };
        }));
      }
    }
    const namespace = source.publisher || (expectedId && expectedId.split('.')[0]);
    const manifest = normalizeManifest(source, extDir, { vsix: isVsix, namespace });
    if (expectedId && manifest.id !== expectedId.toLowerCase()) throw new Error(`Package id ${manifest.id} does not match requested id ${expectedId}`);
    if (manifest.entryPoint) {
      if (!await entryPointExists(extDir, manifest.entryPoint)) throw new Error(`Extension entry point not found: ${manifest.entryPoint}`);
    }
    for (const dependency of manifest.dependencies) if (!this.records.has(dependency)) throw new Error(`Missing extension dependency: ${dependency}. Install it before enabling ${manifest.id}.`);
    return manifest;
  }

  async summary(record) {
    let manifest;
    try { manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id); }
    catch (error) { return { ...record, broken: error.message, requestedPermissions: [], contributions: emptyContributes() }; }
    return {
      id: record.id, name: manifest.name, publisher: manifest.publisher, version: manifest.version,
      description: manifest.description, enabled: Boolean(record.enabled), permissions: record.permissions || [], forgeNative: manifest.forgeNative,
      requestedPermissions: manifest.permissions, networkHosts: manifest.networkHosts, source: record.source,
      signatureVerified: Boolean(record.signatureVerified), integrity: record.integrity || null,
      activationError: record.runtimeError || null, broken: null, contributions: collectContributions(manifest, this.runtimes.get(record.id)?.contributions),
      dependencies: manifest.dependencies, engines: manifest.engines, logs: (this.logs.get(record.id) || []).slice(-30),
    };
  }

  async list() { return Promise.all([...this.records.values()].map(record => this.summary(record))); }

  async search(query, { offset = 0, size = 20 } = {}) {
    const q = String(query || '').trim();
    if (!q) return { extensions: [], offset: 0, totalSize: 0, registry: 'Open VSX' };
    const url = new URL('https://open-vsx.org/api/-/search');
    url.searchParams.set('query', q.slice(0, 200));
    url.searchParams.set('offset', String(Math.max(0, Math.floor(offset))));
    url.searchParams.set('size', String(Math.max(1, Math.min(50, Math.floor(size)))));
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json', 'user-agent': 'Forge-IDE-Extension-Manager/1.0' } });
    if (!response.ok) throw new Error(`Open VSX search failed (HTTP ${response.status})`);
    const data = await response.json();
    return {
      registry: 'Open VSX', offset: data.offset || 0, totalSize: data.totalSize || 0,
      extensions: (data.extensions || []).map(item => ({
        id: `${item.namespace}.${item.name}`.toLowerCase(), name: item.displayName || item.name,
        publisher: item.namespace, version: item.version, description: item.description || '',
        downloads: item.downloadCount || 0, verified: Boolean(item.verified), deprecated: Boolean(item.deprecated),
        rating: item.averageRating ?? null, url: item.url || `https://open-vsx.org/extension/${encodeURIComponent(item.namespace)}/${encodeURIComponent(item.name)}`,
        download: item.files?.download || null, sha256: item.files?.sha256 || null,
      })),
    };
  }

  async installFromRegistry({ namespace, name, version }) {
    namespace = String(namespace || ''); name = String(name || '');
    if (!/^[A-Za-z0-9_.-]{1,100}$/.test(namespace) || !/^[A-Za-z0-9_.-]{1,100}$/.test(name)) throw new Error('Invalid Open VSX extension identifier');
    const detailUrl = new URL(`https://open-vsx.org/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/${encodeURIComponent(version || 'latest')}`);
    const detailResponse = await fetch(detailUrl, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
    if (!detailResponse.ok) throw new Error(`Open VSX extension metadata failed (HTTP ${detailResponse.status})`);
    const detail = await detailResponse.json();
    if (!detail.files?.download || !String(detail.files.download).startsWith('https://open-vsx.org/')) throw new Error('Registry did not provide a trusted HTTPS VSIX download URL');
    const archiveResponse = await fetch(detail.files.download, { signal: AbortSignal.timeout(120000) });
    if (!archiveResponse.ok) throw new Error(`VSIX download failed (HTTP ${archiveResponse.status})`);
    const bytes = new Uint8Array(await archiveResponse.arrayBuffer());
    if (bytes.length > MAX_VSIX) throw new Error('VSIX exceeds the 120 MB download limit');
    let expectedHash = '';
    if (detail.files.sha256 && String(detail.files.sha256).startsWith('https://open-vsx.org/')) {
      const hashResponse = await fetch(detail.files.sha256, { signal: AbortSignal.timeout(15000) });
      if (hashResponse.ok) expectedHash = (await hashResponse.text()).trim().match(/[a-f\d]{64}/i)?.[0] || '';
    }
    const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
    if (expectedHash && actualHash.toLowerCase() !== expectedHash.toLowerCase()) throw new Error('Open VSX package SHA-256 verification failed');
    return this.installBuffer(bytes, { source: { registry: 'open-vsx', namespace, name, version: detail.version }, expectedId: `${namespace}.${name}`, integrity: expectedHash ? { algorithm: 'sha256', verified: true, digest: actualHash } : { algorithm: 'sha256', verified: false, digest: actualHash } });
  }

  async installDirectory(sourcePath) {
    const source = await fs.realpath(path.resolve(String(sourcePath || '')));
    const stat = await fs.stat(source);
    if (!stat.isDirectory()) throw new Error('Select an extension folder');
    const stage = await fs.mkdtemp(path.join(this.dataDir, '.extension-stage-'));
    try {
      await this.copySafeDirectory(source, stage);
      return await this.commitStaged(stage, { source: { kind: 'local-folder' } });
    } catch (error) { await fs.rm(stage, { recursive: true, force: true }); throw error; }
  }

  async installBuffer(value, options = {}) {
    const bytes = Buffer.from(value);
    if (!bytes.length || bytes.length > MAX_VSIX) throw new Error('VSIX must be between 1 byte and 120 MB');
    const entries = unzipSync(new Uint8Array(bytes));
    const stage = await fs.mkdtemp(path.join(this.dataDir, '.extension-stage-'));
    try {
      fromVsixEntries(entries, stage);
      return await this.commitStaged(stage, options);
    } catch (error) { await fs.rm(stage, { recursive: true, force: true }); throw error; }
  }

  async copySafeDirectory(source, destination) {
    const entries = await fs.readdir(source, { withFileTypes: true });
    for (const entry of entries) {
      if (['.git', 'node_modules', '.DS_Store'].includes(entry.name)) continue;
      const from = path.join(source, entry.name), to = path.join(destination, entry.name);
      const info = await fs.lstat(from);
      if (info.isSymbolicLink()) throw new Error(`Local extension may not contain symbolic links: ${entry.name}`);
      if (info.isDirectory()) { await fs.mkdir(to, { recursive: true }); await this.copySafeDirectory(from, to); }
      else if (info.isFile()) {
        if (info.size > 30 * 1024 * 1024) throw new Error(`Extension file too large: ${entry.name}`);
        await fs.copyFile(from, to);
      }
    }
  }

  async commitStaged(stage, options = {}) {
    let manifest = await this.readManifest(stage, options.expectedId);
    if (options.expectedId && manifest.id !== options.expectedId.toLowerCase()) throw new Error(`Unexpected extension id ${manifest.id}`);
    const id = manifest.id;
    const previous = this.records.get(id);
    const destination = path.join(this.extensionsDir, id);
    const backup = path.join(this.dataDir, `.extension-backup-${id}-${Date.now()}`);
    let movedOld = false;
    if (previous) { await fs.rename(destination, backup); movedOld = true; }
    try {
      await fs.rename(stage, destination);
      manifest = await this.readManifest(destination, id);
      const record = {
        id, enabled: Boolean(previous?.enabled), permissions: previous?.permissions || [],
        source: options.source || previous?.source || { kind: 'local-vsix' },
        integrity: options.integrity || null, signatureVerified: false,
        installedAt: previous?.installedAt || new Date().toISOString(), updatedAt: new Date().toISOString(), runtimeError: null,
      };
      this.records.set(id, record);
      await this.saveIndex();
      if (record.enabled && manifest.entryPoint) {
        await this.stop(id);
        try { await this.start(record); }
        catch (error) {
          this.records.set(id, previous);
          await this.stop(id);
          await fs.rm(destination, { recursive: true, force: true });
          if (movedOld) await fs.rename(backup, destination);
          await this.saveIndex();
          throw new Error(`Update activation failed; previous version restored: ${error.message}`);
        }
      }
      if (movedOld) await fs.rm(backup, { recursive: true, force: true });
      return this.summary(record);
    } catch (error) {
      if (movedOld && await fs.stat(backup).catch(() => null) && !await fs.stat(destination).catch(() => null)) await fs.rename(backup, destination);
      throw error;
    }
  }

  async setEnabled(id, enabled, permissions = []) {
    const record = this.records.get(id);
    if (!record) throw new Error(`Extension is not installed: ${id}`);
    const manifest = await this.readManifest(path.join(this.extensionsDir, id), id);
    if (enabled && manifest.engines?.vscode && !manifest.forgeNative) throw new Error('VS Code extensions are not activated by Forge. Configure the extension’s language server in Settings → Toolchains instead.');
    if (!enabled) {
      await this.stop(id);
      record.enabled = false;
      record.runtimeError = null;
      await this.saveIndex();
      return this.summary(record);
    }
    const grants = [...new Set(permissions)];
    const unrequested = grants.filter(p => !manifest.permissions.includes(p));
    if (unrequested.length) throw new Error(`Extension requested no permission for: ${unrequested.join(', ')}`);
    // A user may deny individual capabilities. Calls to those APIs fail closed
    // in handleApi; non-privileged contributions remain available.
    for (const dep of manifest.dependencies) if (!this.records.get(dep)?.enabled) throw new Error(`Enable required dependency ${dep} first`);
    record.permissions = grants;
    record.enabled = true;
    record.runtimeError = null;
    try { if (manifest.entryPoint && manifest.activationEvents.some(event => event === '*' || event === 'onStartupFinished')) await this.start(record); }
    catch (error) { record.enabled = false; record.runtimeError = error.message; await this.saveIndex(); throw error; }
    await this.saveIndex();
    return this.summary(record);
  }

  async stop(id) {
    const runtime = this.runtimes.get(id);
    if (!runtime) return;
    this.runtimes.delete(id);
    runtime.stopping = true;
    if (runtime.child.exitCode !== null || runtime.child.signalCode !== null) return;
    await new Promise(resolve => {
      const timer = setTimeout(() => runtime.child.kill('SIGKILL'), 2000);
      runtime.child.once('close', () => { clearTimeout(timer); resolve(); });
      runtime.child.stdin.write(`${JSON.stringify({ type: 'deactivate' })}\n`);
    });
  }

  async start(record) {
    const extDir = path.join(this.extensionsDir, record.id);
    const manifest = await this.readManifest(extDir, record.id);
    if (!manifest.entryPoint) return;
    if (this.runtimes.has(record.id)) return;
    const entryPath = path.resolve(extDir, manifest.entryPoint);
    const storage = path.join(this.storageDir, record.id);
    await fs.mkdir(storage, { recursive: true });
    const nodeVersion = process.versions.node.split('.').map(Number);
    if (nodeVersion[0] < 22 || (nodeVersion[0] === 22 && nodeVersion[1] < 13)) throw new Error('Extension isolation requires Node.js 22.13 or newer');
    const workspace = await fs.realpath(await this.getWorkspace());
    const useBubblewrap = process.platform === 'linux' && spawnSync('bwrap', ['--version'], { stdio: 'ignore' }).status === 0;
    if (record.permissions?.includes('process') && !useBubblewrap) throw new Error('Process permission requires Linux Bubblewrap isolation on this platform.');
    const hostManifest = { ...manifest, _forgeWorkspace: record.permissions?.includes('workspace.read') ? (useBubblewrap ? '/opt/forge-workspace' : workspace) : null, _forgeStorage: useBubblewrap ? '/opt/forge-storage' : storage };
    const flags = ['--permission', `--allow-fs-read=${entryPath}`, `--allow-fs-read=${extDir}`, `--allow-fs-read=${HOST}`, `--allow-fs-write=${storage}`];
    if (record.permissions?.includes('workspace.read')) flags.push(`--allow-fs-read=${workspace}`);
    if (record.permissions?.includes('workspace.write')) flags.push(`--allow-fs-write=${workspace}`);
    if (record.permissions?.includes('process')) flags.push('--allow-child-process');
    const args = [...flags, HOST, entryPath, JSON.stringify(hostManifest)];
    let executable = process.execPath, executableArgs = args;
    if (useBubblewrap) {
      executable = 'bwrap';
      executableArgs = [
        '--die-with-parent', '--new-session', '--unshare-user', '--unshare-pid', '--unshare-net',
        '--ro-bind', '/usr', '/usr', '--ro-bind', '/usr/lib', '/lib', '--ro-bind', '/usr/lib', '/lib64', '--ro-bind', '/etc', '/etc',
        '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
        '--dir', '/opt', '--dir', '/opt/forge-workspace', '--ro-bind', extDir, '/opt/forge-extension', '--bind', storage, '/opt/forge-storage', '--ro-bind', HOST, '/opt/forge-host.cjs',
        ...(record.permissions?.includes('workspace.write') ? ['--bind', workspace, '/opt/forge-workspace'] : record.permissions?.includes('workspace.read') ? ['--ro-bind', workspace, '/opt/forge-workspace'] : []),
        '--setenv', 'HOME', '/opt/forge-storage', '--setenv', 'TMPDIR', '/tmp',
        '--chdir', '/opt/forge-extension', '--', process.execPath,
        '--permission', '--allow-fs-read=/opt/forge-extension', '--allow-fs-read=/opt/forge-host.cjs', '--allow-fs-write=/opt/forge-storage',
        ...(record.permissions?.includes('workspace.read') ? ['--allow-fs-read=/opt/forge-workspace'] : []),
        ...(record.permissions?.includes('workspace.write') ? ['--allow-fs-write=/opt/forge-workspace'] : []),
        ...(record.permissions?.includes('process') ? ['--allow-child-process'] : []),
        '/opt/forge-host.cjs', path.join('/opt/forge-extension', manifest.entryPoint), JSON.stringify(hostManifest),
      ];
    }
    const child = spawn(executable, executableArgs, { cwd: extDir, env: { PATH: process.env.PATH || (process.platform==='win32'?`${process.env.SystemRoot||'C:\\Windows'}\\System32`:process.platform==='darwin'?'/usr/bin:/bin:/usr/local/bin':'/usr/bin:/bin') }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const runtime = { child, manifest, contributions: manifest.contributes, pending: new Map(), nextId: 1, logs: this.logs.get(record.id) || [], stopping: false };
    this.runtimes.set(record.id, runtime);
    this.logs.set(record.id, runtime.logs);
    let settleReady, failReady, readySettled = false;
    const ready = new Promise((resolve, reject) => {
      settleReady = () => { if (!readySettled) { readySettled = true; resolve(); } };
      failReady = error => { if (!readySettled) { readySettled = true; reject(error); } };
    });
    const lineReader = readline.createInterface({ input: child.stdio[3], crlfDelay: Infinity });
    lineReader.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { this.addLog(record.id, 'error', `Invalid extension host protocol: ${line.slice(0, 300)}`); return; }
      if (message.type === 'ready') { runtime.contributions = message.contributions; settleReady(); return; }
      if (message.type === 'fatal') { failReady(new Error(message.error || 'Extension activation failed')); return; }
      if (message.type === 'contributions') { runtime.contributions = message.contributions; return; }
      if (message.type === 'log') { this.addLog(record.id, message.level || 'info', message.message); return; }
      if (message.type === 'api-call') { this.handleApi(record, runtime, message).then(value => this.respond(runtime, message.id, null, value), error => this.respond(runtime, message.id, error.message)); return; }
      if (message.type === 'result') {
        const task = runtime.pending.get(message.id);
        if (task) { clearTimeout(task.timer); runtime.pending.delete(message.id); message.error ? task.reject(new Error(message.error)) : task.resolve(message.value); }
      }
    });
    child.stdout.on('data', data => this.addLog(record.id, 'output', data.toString().slice(0, 2000)));
    child.stderr.on('data', data => this.addLog(record.id, 'error', data.toString().slice(0, 2000)));
    child.once('error', error => failReady(error));
    child.once('close', (code, signal) => {
      failReady(new Error(`Extension host exited before activation completed (${code ?? signal ?? 'unknown'}).`));
      lineReader.close();
      for (const task of runtime.pending.values()) { clearTimeout(task.timer); task.reject(new Error('Extension host stopped')); }
      runtime.pending.clear();
      if (this.runtimes.get(record.id) === runtime) this.runtimes.delete(record.id);
      if (!runtime.stopping && record.enabled) {
        record.runtimeError = `Extension host exited (${code ?? signal ?? 'unknown'}).`;
        record.enabled = false;
        this.saveIndex().catch(error => this.addLog(record.id, 'error', error.message));
      }
    });
    const timer = setTimeout(() => failReady(new Error('Extension did not activate within 15 seconds')), 15000);
    try { await ready; clearTimeout(timer); }
    catch (error) { clearTimeout(timer); await this.stop(record.id); throw error; }
  }

  respond(runtime, id, error, value) {
    if (!runtime.child.stdin.destroyed) runtime.child.stdin.write(`${JSON.stringify({ type: 'api-result', id, error, value })}\n`);
  }

  addLog(id, level, message) {
    const list = this.logs.get(id) || [];
    list.push({ at: new Date().toISOString(), level, message: String(message).slice(0, 3000) });
    if (list.length > 100) list.splice(0, list.length - 100);
    this.logs.set(id, list);
  }

  requirePermission(record, permission) {
    if (!record.permissions?.includes(permission)) throw new Error(`Permission denied: ${permission}. Grant it in the Extensions panel.`);
  }

  async handleApi(record, runtime, message) {
    const { method, args = {} } = message;
    if (method === 'workspace.getRoot') { this.requirePermission(record, 'workspace.read'); return this.getWorkspace(); }
    if (method === 'workspace.readFile') {
      this.requirePermission(record, 'workspace.read');
      const file = await this.workspacePath(args.file, false);
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > 2_000_000) throw new Error('File missing or larger than 2 MB');
      return fs.readFile(file, 'utf8');
    }
    if (method === 'workspace.writeFile') {
      this.requirePermission(record, 'workspace.write');
      const file = await this.workspacePath(args.file, true);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await this.workspacePath(args.file, true);
      await fs.writeFile(file, String(args.content ?? ''), 'utf8');
      return { written: true, file: args.file };
    }
    if (method === 'network.request') {
      this.requirePermission(record, 'network');
      let url;
      try { url = new URL(String(args.url)); } catch { throw new Error('Invalid network URL'); }
      if (url.protocol !== 'https:' || !runtime.manifest.networkHosts.includes(url.hostname.toLowerCase())) throw new Error(`Network host not allowed: ${url.hostname}`);
      const response = await fetch(url, { method: String(args.method || 'GET').toUpperCase(), headers: safeHeaders(args.headers), body: args.body == null ? undefined : String(args.body).slice(0, 500_000), redirect: 'error', signal: AbortSignal.timeout(20000) });
      const text = await response.text();
      if (text.length > 1_000_000) throw new Error('Network response exceeds 1 MB');
      return { status: response.status, headers: Object.fromEntries([...response.headers].filter(([key]) => ['content-type', 'etag', 'last-modified'].includes(key.toLowerCase()))), body: text };
    }
    if (method === 'terminal.run') {
      this.requirePermission(record, 'terminal');
      const command = String(args.command || '');
      const argv = Array.isArray(args.args) ? args.args.map(String).slice(0, 100) : [];
      if (!/^[\w./+-]{1,160}$/.test(command) || command.includes('..')) throw new Error('Use a command name/path and argument array; shell strings are not supported');
      return runExtensionCommand(command, argv, await this.getWorkspace());
    }
    if (method === 'configuration.get') return this.getConfiguration(record, String(args.key || ''));
    if (method === 'configuration.set') return this.setConfiguration(record, String(args.key || ''), args.value);
    if (method.startsWith('secrets.')) {
      this.requirePermission(record, 'secrets');
      const key = String(args.key || '');
      if (!/^[A-Za-z0-9_.-]{1,100}$/.test(key)) throw new Error('Invalid secret key');
      if (process.platform !== 'linux' || spawnSync('which', ['secret-tool'], { stdio: 'ignore' }).status !== 0) throw new Error('Extension secret storage currently requires a Linux Secret Service keyring');
      return this.secretOperation(record.id, key, method, args.value);
    }
    if (method === 'ui.message') { this.addLog(record.id, 'info', `${args.level}: ${args.message}`); return { logged: true }; }
    throw new Error(`Unsupported extension API method: ${method}`);
  }

  async workspacePath(relative, write) {
    if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw new Error('Workspace path must be relative and cannot traverse folders');
    const root = await fs.realpath(await this.getWorkspace());
    const target = path.resolve(root, relative);
    if (!inside(root, target)) throw new Error('Workspace path escapes the workspace');
    const parent = write ? path.dirname(target) : target;
    let existing = parent;
    while (!await fs.stat(existing).then(() => true, () => false)) {
      const next = path.dirname(existing);
      if (next === existing) throw new Error('Invalid workspace path');
      existing = next;
    }
    const actual = await fs.realpath(existing);
    if (!inside(root, actual)) throw new Error('Workspace symlink escapes the workspace');
    return target;
  }

  async getConfiguration(record, key) {
    const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id);
    const data = await json(path.join(this.storageDir, record.id, 'configuration.json')).catch(error => error.code === 'ENOENT' ? {} : Promise.reject(error));
    if (!key) return data;
    const property = (manifest.configuration || []).find(item => item.key === key || item.id === key);
    if (!property) throw new Error(`Setting is not declared in the extension manifest: ${key}`);
    return data[key] ?? property.default ?? null;
  }

  async setConfiguration(record, key, value) {
    const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id);
    const property = (manifest.configuration || []).find(item => item.key === key || item.id === key);
    if (!property) throw new Error(`Setting is not declared in the extension manifest: ${key}`);
    if (property.type === 'boolean' && typeof value !== 'boolean') throw new Error(`${key} must be a boolean`);
    if (property.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new Error(`${key} must be a number`);
    if (property.type === 'string' && typeof value !== 'string') throw new Error(`${key} must be a string`);
    const file = path.join(this.storageDir, record.id, 'configuration.json');
    const values = await json(file).catch(error => error.code === 'ENOENT' ? {} : Promise.reject(error));
    values[key] = value;
    await fs.writeFile(file, JSON.stringify(values, null, 2), { mode: 0o600 });
    return value;
  }

  async secretOperation(id, key, method, value) {
    const attributes = ['service', 'forge-ide-extension', 'extension', id, 'key', key];
    if (method === 'secrets.get') {
      const result = await runSecretTool(['lookup', ...attributes]);
      return result.stdout.trim() || null;
    }
    if (method === 'secrets.set') { await runSecretTool(['store', `--label=Forge extension ${id}`, ...attributes], String(value || '')); return true; }
    if (method === 'secrets.delete') { await runSecretTool(['clear', ...attributes]); return true; }
    throw new Error('Unsupported secret operation');
  }

  async execute(id, command, args = []) {
    let runtime = this.runtimes.get(id);
    const record = this.records.get(id);
    if (!runtime && record?.enabled) {
      const manifest = await this.readManifest(path.join(this.extensionsDir, id), id);
      const events = manifest.activationEvents || [];
      if (events.includes('*') || events.includes(`onCommand:${command}`) || events.includes('onStartupFinished')) {
        await this.start(record);
        runtime = this.runtimes.get(id);
      }
    }
    if (!runtime) throw new Error(`Extension is not active: ${id}`);
    const requestId = runtime.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { runtime.pending.delete(requestId); reject(new Error('Extension command timed out')); }, 30000);
      runtime.pending.set(requestId, { resolve, reject, timer });
      runtime.child.stdin.write(`${JSON.stringify({ type: 'execute', id: requestId, command, args })}\n`);
    });
  }

  async renderView(id, viewId) { return this.execute(id, `__forge.view.${viewId}`); }
  async runAiProvider(id, providerId, payload) {
    const record = this.records.get(id);
    this.requirePermission(record, 'ai');
    if (!this.runtimes.has(id)) await this.start(record);
    return this.execute(id, `__forge.ai.${providerId}`, [payload]);
  }

  async provideCompletions(language, context = {}) {
    const results = [];
    let extensionContext = { ...context };
    if (context.file) {
      try { extensionContext.file = await this.workspacePath(String(context.file), false); }
      catch { extensionContext.file = ''; }
    }
    for (const record of this.records.values()) {
      if (!record.enabled) continue;
      let runtime = this.runtimes.get(record.id);
      const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id).catch(() => null);
      if (!manifest || (manifest.engines?.vscode && !manifest.forgeNative)) continue;
      if (!runtime && manifest.activationEvents.some(event => event === '*' || event === `onLanguage:${language}` || event === 'onStartupFinished')) {
        try { await this.start(record); runtime = this.runtimes.get(record.id); }
        catch (error) { record.runtimeError = error.message; record.enabled = false; await this.saveIndex(); this.addLog(record.id, 'error', `Language activation failed: ${error.message}`); continue; }
      }
      if (!runtime) continue;
      const providers = (runtime.contributions.completionProviders || []).filter(provider => provider.language === language || provider.language === '*');
      for (const provider of providers) {
        if (!provider.id) continue;
        if (extensionContext.text && !record.permissions?.includes('workspace.read')) continue;
        try {
          const value = await this.execute(record.id, `__forge.completion.${provider.id}`, [extensionContext]);
          if (Array.isArray(value)) results.push(...value.slice(0, 50));
        } catch (error) { this.addLog(record.id, 'error', `Completion provider ${provider.id}: ${error.message}`); }
      }
    }
    return results.slice(0, 100).map(item => ({
      label: String(item.label || item.name || '').slice(0, 200),
      insertText: String(item.insertText ?? item.label ?? item.name ?? '').slice(0, 1000),
      kind: String(item.kind || 'text').slice(0, 40),
      detail: String(item.detail || '').slice(0, 200),
    })).filter(item => item.label && item.insertText);
  }

  async provideHover(language, context = {}) {
    const results = [];
    let extensionContext = { ...context };
    if (context.file) {
      try { extensionContext.file = await this.workspacePath(String(context.file), false); }
      catch { extensionContext.file = ''; }
    }
    for (const record of this.records.values()) {
      if (!record.enabled) continue;
      let runtime = this.runtimes.get(record.id);
      const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id).catch(() => null);
      if (!manifest || (manifest.engines?.vscode && !manifest.forgeNative)) continue;
      if (!runtime && manifest.activationEvents.some(event => event === '*' || event === `onLanguage:${language}` || event === 'onStartupFinished')) {
        try { await this.start(record); runtime = this.runtimes.get(record.id); }
        catch (error) { record.runtimeError = error.message; record.enabled = false; await this.saveIndex(); this.addLog(record.id, 'error', `Language activation failed: ${error.message}`); continue; }
      }
      if (!runtime) continue;
      for (const provider of (runtime.contributions.hoverProviders || []).filter(item => item.language === language || item.language === '*')) {
        if (!provider.id || (extensionContext.text && !record.permissions?.includes('workspace.read'))) continue;
        try {
          const value = await this.execute(record.id, `__forge.hover.${provider.id}`, [extensionContext]);
          const contents = Array.isArray(value?.contents) ? value.contents : [value?.contents ?? value];
          const text = contents.map(item => typeof item === 'string' ? item : item?.value || item?.text || '').filter(Boolean).join('\n\n').slice(0, 5000);
          if (text) results.push({ extensionId: record.id, text });
        } catch (error) { this.addLog(record.id, 'error', `Hover provider ${provider.id}: ${error.message}`); }
      }
    }
    return results.slice(0, 4);
  }

  async contributions() {
    const combined = emptyContributes();
    for (const record of this.records.values()) {
      if (!record.enabled) continue;
      const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id).catch(() => null);
      if (!manifest) continue;
      const extContrib = collectContributions(manifest, this.runtimes.get(record.id)?.contributions);
      for (const key of CONTRIBUTION_KEYS) for (const item of extContrib[key]) combined[key].push({ ...item, extensionId: record.id });
    }
    return combined;
  }

  async remove(id) {
    const record = this.records.get(id);
    if (!record) throw new Error(`Extension is not installed: ${id}`);
    await this.stop(id);
    this.records.delete(id);
    await fs.rm(path.join(this.extensionsDir, id), { recursive: true, force: true });
    await this.saveIndex();
    return { removed: true, id, dataPreserved: true };
  }

  async checkUpdates() {
    const updates = [];
    for (const record of this.records.values()) {
      if (record.source?.registry !== 'open-vsx') continue;
      try {
        const response = await fetch(`https://open-vsx.org/api/${encodeURIComponent(record.source.namespace)}/${encodeURIComponent(record.source.name)}/latest`, { signal: AbortSignal.timeout(12000) });
        if (!response.ok) continue;
        const latest = await response.json();
        if (compareVersions(latest.version, record.source.version) > 0) updates.push({ id: record.id, currentVersion: record.source.version, latestVersion: latest.version });
      } catch {}
    }
    return updates;
  }

  async update(id, version = 'latest') {
    const record = this.records.get(id);
    if (!record?.source || record.source.registry !== 'open-vsx') throw new Error('Only Open VSX extensions can be updated from the registry');
    return this.installFromRegistry({ namespace: record.source.namespace, name: record.source.name, version });
  }
}

function compareVersions(a = '0.0.0', b = '0.0.0') {
  const av = String(a).split(/[.-]/).map(x => /^\d+$/.test(x) ? Number(x) : x);
  const bv = String(b).split(/[.-]/).map(x => /^\d+$/.test(x) ? Number(x) : x);
  for (let i = 0; i < Math.max(av.length, bv.length); i++) {
    const x = av[i] ?? 0, y = bv[i] ?? 0;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x > y ? 1 : -1;
    return String(x).localeCompare(String(y));
  }
  return 0;
}

function safeHeaders(input = {}) {
  if (!plain(input)) return {};
  const output = {};
  for (const [key, value] of Object.entries(input).slice(0, 40)) {
    if (!/^[a-z0-9-]{1,64}$/i.test(key) || ['host', 'cookie', 'set-cookie', 'connection', 'content-length'].includes(key.toLowerCase())) continue;
    output[key] = String(value).slice(0, 2000);
  }
  return output;
}

function runSecretTool(args, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn('secret-tool', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => stdout += chunk);
    child.stderr.setEncoding('utf8').on('data', chunk => stderr += chunk);
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0 || (['lookup', 'clear'].includes(args[0]) && code === 1 && !stderr.trim())) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || `secret-tool exited with code ${code}`));
    });
    child.stdin.end(input ? `${input}\n` : '');
  });
}

function runExtensionCommand(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell: false, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0' } });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 30000);
    child.stdout.on('data', data => { if (stdout.length < 300_000) stdout += data.toString(); });
    child.stderr.on('data', data => { if (stderr.length < 100_000) stderr += data.toString(); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); resolve({ code: code ?? -1, stdout, stderr }); });
  });
}
