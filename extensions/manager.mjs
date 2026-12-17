import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { unpackExtension } from './package.mjs';
import { ExtensionEventBus } from './platform/event-bus.mjs';
import { ExtensionPermissionManager } from './platform/permission-manager.mjs';
import { ExtensionStorageManager } from './platform/storage-manager.mjs';
import { ExtensionContributionRegistry } from './platform/contribution-registry.mjs';
import { ExtensionDiagnostics } from './platform/diagnostics.mjs';
import { ExtensionCompatibilityManager } from './platform/compatibility.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = path.join(ROOT, 'host.cjs');
const SDK_PACKAGE = path.resolve(ROOT, '..', 'packages', '@atlas-ide', 'extension-api');
const PERMISSIONS = new Set(['workspace.read', 'workspace.write', 'network', 'terminal', 'process', 'secrets', 'ai']);
export const API_VERSION = '1.0.0';
const CONTRIBUTION_KEYS = ['views', 'sidebar', 'tabs', 'editorViews', 'inspector', 'bottomPanel', 'toolbar', 'statusBar', 'menus', 'commands', 'settings', 'themes', 'fileIcons', 'folderIcons', 'languages', 'completionProviders', 'hoverProviders', 'definitions', 'references', 'renameProviders', 'diagnostics', 'codeActions', 'formatters', 'linters', 'snippets', 'folding', 'editorActions', 'diffProviders', 'previewProviders', 'buildTasks', 'runConfigurations', 'debuggers', 'lsp', 'dap', 'tests', 'compilers', 'git', 'sourceControl', 'terminal', 'fileWatchers', 'projectTemplates', 'filePreviews', 'fileFormats', 'aiProviders', 'aiAgents', 'aiCommands', 'securityTools', 'networkTools', 'projectExplorers', 'configuration'];
const emptyContributes = () => Object.fromEntries(CONTRIBUTION_KEYS.map(key => [key, []]));
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const safeId = value => /^[a-z0-9][a-z0-9._-]{1,100}$/i.test(value || '') && !value.includes('..');
const inside = (base, target) => target === base || target.startsWith(base + path.sep);
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function activationMatches(pattern, event, value, token) {
  if (pattern === '*' || pattern === event || pattern === token || event === 'onApplicationStartup' && startupEvent(pattern)) return true;
  const prefix = `${event}:`;
  if (!pattern.startsWith(prefix)) return false;
  let candidate = String(value);
  if (event === 'onView') candidate = candidate.slice(candidate.lastIndexOf(':') + 1);
  const source = pattern.slice(prefix.length);
  if (!source.includes('*')) return source === candidate;
  const expression = new RegExp(`^${source.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return expression.test(candidate);
}
const startupEvent = event => event === '*' || event === 'onStartupFinished' || event === 'onApplicationStartup';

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
    const identifiers = new Set();
    result[key] = value.map(item => {
      if (!plain(item)) throw new Error(`Each ${key} contribution must be an object`);
      const copy = structuredClone(item);
      if (JSON.stringify(copy).length > 20_000) throw new Error(`${key} contribution exceeds the 20 KB item limit`);
      if (key === 'commands' && (typeof copy.command !== 'string' || typeof copy.title !== 'string')) throw new Error('Commands require command and title strings');
      if (key === 'views' && (typeof copy.id !== 'string' || typeof copy.title !== 'string')) throw new Error('Views require id and title strings');
      if (key === 'toolbar' && (typeof copy.id !== 'string' || typeof copy.title !== 'string' || typeof copy.command !== 'string')) throw new Error('Toolbar items require id, title, and command');
      if (key === 'statusBar' && (typeof copy.id !== 'string' || typeof copy.text !== 'string')) throw new Error('Status bar items require id and text');
      const identifier = String(copy.id || copy.command || '');
      if (identifier) { if (!safeId(identifier)) throw new Error(`Invalid ${key} contribution identifier: ${identifier}`); if (identifiers.has(identifier)) throw new Error(`Duplicate ${key} contribution identifier: ${identifier}`); identifiers.add(identifier); }
      if (key === 'themes') {
        if (typeof copy.id !== 'string' || typeof copy.label !== 'string' || !plain(copy.colors)) throw new Error('Themes require id, label and colors');
        for (const [token, color] of Object.entries(copy.colors)) if (!/^--(?:bg|panel|panel2|panel3|text|muted|accent|editor)$/.test(token) || !/^#[\da-f]{3,8}$/i.test(String(color))) throw new Error(`Unsupported theme color token/value: ${token}`);
      }
      return copy;
    });
  }
  return result;
}

function normalizeManifest(source, root) {
  if (!plain(source)) throw new Error('Atlas extension manifest must be a JSON object');
  if (source.manifestVersion !== 1) throw new Error('atlas-extension.json must declare manifestVersion: 1');
  const id = String(source.id || '').toLowerCase();
  if (!safeId(id) || !id.includes('.')) throw new Error('Extension id must be a publisher.name identifier');
  const publisher = String(source.publisher || id.split('.')[0]);
  const name = String(source.name || id);
  const version = String(source.version || '0.0.0');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Extension version must be semantic version x.y.z');
  const requested = source.permissions ?? [];
  if (!Array.isArray(requested)) throw new Error('manifest.permissions must be an array');
  const permissions = [...new Set(requested)];
  if (permissions.some(permission => !PERMISSIONS.has(permission))) throw new Error(`Permissions may only be: ${[...PERMISSIONS].join(', ')}`);
  const relativeEntry = source.entryPoint || null;
  if (relativeEntry != null && (typeof relativeEntry !== 'string' || path.isAbsolute(relativeEntry) || relativeEntry.split(/[\\/]/).includes('..'))) throw new Error('Entry point must be a safe path inside the extension folder');
  const dependencies = [...new Set((source.dependencies || []).map(String))];
  if (dependencies.some(dependency => !safeId(dependency) || !dependency.includes('.') || dependency === id)) throw new Error('Extension dependencies must be other publisher.name identifiers');
  const networkHosts = [...new Set((source.networkHosts || []).map(host => String(host).toLowerCase()))];
  if (networkHosts.some(host => !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host))) throw new Error('networkHosts must contain plain DNS host names');
  const activationEvents = source.activationEvents || ['onStartupFinished'];
  if (!Array.isArray(activationEvents) || activationEvents.some(event => typeof event !== 'string')) throw new Error('activationEvents must be an array of strings');
  const contributes = validateContributes(source.contributes || {});
  const configuration = source.configuration || contributes.configuration || [];
  if (!Array.isArray(configuration)) throw new Error('manifest.configuration must be an array');
  const settingKeys = new Set();
  for (const setting of configuration) {
    if (!plain(setting) || typeof (setting.key || setting.id) !== 'string' || !['string','number','boolean'].includes(setting.type)) throw new Error('Each configuration setting requires key and a supported primitive type');
    const key = setting.key || setting.id; if (!/^[A-Za-z0-9_.-]{1,120}$/.test(key) || settingKeys.has(key)) throw new Error(`Invalid or duplicate configuration key: ${key}`); settingKeys.add(key);
  }
  const apiVersion = String(source.apiVersion || API_VERSION);
  if (!/^\d+\.\d+\.\d+$/.test(apiVersion) || Number(apiVersion.split('.')[0]) !== Number(API_VERSION.split('.')[0])) throw new Error(`Unsupported Atlas Extension API version: ${apiVersion}; this host supports ${API_VERSION}`);
  const minimumAtlasVersion = String(source.minimumAtlasVersion || '2.0.0');
  if (!/^\d+\.\d+\.\d+$/.test(minimumAtlasVersion)) throw new Error('minimumAtlasVersion must be semantic version x.y.z');
  const categories = Array.isArray(source.categories) ? source.categories.map(String).slice(0,20) : [];
  const tags = Array.isArray(source.tags) ? source.tags.map(String).slice(0,50) : [];
  const manifest = { manifestVersion:1, apiVersion, minimumAtlasVersion, id, name, publisher, version, description:String(source.description||'').slice(0,4000), icon:source.icon == null ? null : String(source.icon), categories, tags, license:source.license == null ? null : String(source.license), repositoryUrl:source.repositoryUrl == null ? null : String(source.repositoryUrl), documentationUrl:source.documentationUrl == null ? null : String(source.documentationUrl), entryPoint:relativeEntry, activationEvents:[...new Set(activationEvents)], permissions, networkHosts, dependencies, contributes, configuration };
  if (relativeEntry) { const entry=path.resolve(root,relativeEntry);if(!inside(root,entry))throw new Error('Entry point escapes extension directory'); }
  return manifest;
}

function collectContributions(manifest, runtime = {}) {
  const result = emptyContributes();
  for (const key of CONTRIBUTION_KEYS) {
    const config = key === 'configuration' ? manifest.configuration : manifest.contributes[key];
    result[key] = key !== 'configuration' && Array.isArray(runtime[key]) ? runtime[key] : [...(Array.isArray(config) ? config : []), ...(Array.isArray(runtime[key]) ? runtime[key] : [])];
  }
  return result;
}

export class ExtensionManager {
  constructor({ dataDir, getWorkspace, atlasVersion = '2.0.0' }) {
    const defaultDataDir=process.platform==='win32'?path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'Atlas IDE'):process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support','Atlas IDE'):path.join(process.env.XDG_DATA_HOME||path.join(os.homedir(),'.local','share'),'atlas-ide');
    this.dataDir = path.resolve(dataDir || process.env.ATLAS_DATA_DIR || process.env.FORGE_DATA_DIR || defaultDataDir);
    this.extensionsDir = path.join(this.dataDir, 'extensions');
    this.storageDir = path.join(this.dataDir, 'extension-data');
    this.indexPath = path.join(this.dataDir, 'extensions.json');
    this.getWorkspace = getWorkspace;
    this.atlasVersion = atlasVersion;
    this.compatibility = new ExtensionCompatibilityManager({ atlasVersion, apiVersion: API_VERSION });
    this.records = new Map();
    this.runtimes = new Map();
    this.starting = new Map();
    this.processes = new Map();
    this.diagnostics = new ExtensionDiagnostics();
    this.logs = this.diagnostics.records;
    this.events = new ExtensionEventBus();
    this.permissionManager = new ExtensionPermissionManager();
    this.storage = new ExtensionStorageManager(this.storageDir);
    this.contributionRegistry = new ExtensionContributionRegistry(CONTRIBUTION_KEYS);
  }

  async init() {
    await Promise.all([fs.mkdir(this.extensionsDir, { recursive: true }), fs.mkdir(this.storageDir, { recursive: true })]);
    try {
      const saved = await json(this.indexPath);
      for (const record of saved.extensions || []) if (safeId(record.id)) { const directory=path.join(this.extensionsDir,record.id);const hasAtlasManifest=await Promise.any(['atlas-extension.json','.atlas-extension.json'].map(file=>fs.access(path.join(directory,file)))).then(()=>true,()=>false);if(!hasAtlasManifest){await fs.rm(directory,{recursive:true,force:true});await fs.rm(path.join(this.storageDir,record.id),{recursive:true,force:true});continue}const clean={id:record.id,enabled:Boolean(record.enabled),permissions:Array.isArray(record.permissions)?record.permissions:[],source:record.source||{kind:'local-folder'},installedAt:record.installedAt||new Date().toISOString(),updatedAt:record.updatedAt||new Date().toISOString(),runtimeError:null};this.records.set(record.id,clean);this.permissionManager.replace(record.id,clean.permissions);} await this.saveIndex();
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await this.activateEvent('onApplicationStartup');
    return this;
  }

  async activateEvent(event, value = '') {
    const token = value ? `${event}:${String(value)}` : event;
    const activated = [];
    for (const record of this.records.values()) {
      if (!record.enabled) continue;
      const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id).catch(() => null);
      if (!manifest) continue;
      if (!this.runtimes.has(record.id) && manifest.activationEvents.some(item => activationMatches(item, event, value, token))) {
        try { await this.start(record); activated.push(record.id); }
        catch (error) { record.runtimeError = error.message; record.enabled = false; await this.saveIndex(); this.addLog(record.id, 'error', `Activation for ${token} failed: ${error.message}`); }
      }
      const runtime = this.runtimes.get(record.id), hostEvent = ({onApplicationStartup:'applicationStartup',onWorkspace:'workspaceOpened',onFile:'fileOpened',onLanguage:'languageDetected',onCommand:'commandExecuted',onView:'panelRequested'})[event];
      if (runtime && hostEvent && runtime.events.has(hostEvent)) {
        const eventValue = event === 'onWorkspace' || event === 'onApplicationStartup' ? '' : String(value).slice(0, 2000);
        try { await this.sendEvent(record.id, hostEvent, { value: eventValue }); }
        catch (error) { this.addLog(record.id, 'error', `Event ${hostEvent} failed: ${error.message}`); }
      }
    }
    await this.events.emit('activation', { event: token, activated: [...activated] });
    return activated;
  }

  async saveIndex() {
    const temp = `${this.indexPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(temp, JSON.stringify({ version: 1, extensions: [...this.records.values()] }, null, 2), { mode: 0o600 });
    await fs.rename(temp, this.indexPath);
  }

  async readManifest(extDir, expectedId, { checkDependencies = true } = {}) {
    let source;
    for (const filename of ['atlas-extension.json', '.atlas-extension.json']) {
      try { const manifestPath = path.join(extDir, filename); const stat = await fs.stat(manifestPath); if (stat.size > 1_000_000) throw new Error('atlas-extension.json exceeds the 1 MB limit'); source = await json(manifestPath); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!source) throw new Error('Atlas extension manifest not found (expected atlas-extension.json)');
    const manifest=normalizeManifest(source,extDir);
    this.compatibility.assert(manifest);
    if(expectedId&&manifest.id!==expectedId.toLowerCase())throw new Error(`Extension id ${manifest.id} does not match installed id ${expectedId}`);
    if(manifest.entryPoint&&!await entryPointExists(extDir,manifest.entryPoint))throw new Error(`Extension entry point not found: ${manifest.entryPoint}`);
    if (checkDependencies) for(const dependency of manifest.dependencies)if(!this.records.has(dependency))throw new Error(`Missing extension dependency: ${dependency}. Install it before enabling ${manifest.id}.`);
    return manifest;
  }

  async summary(record) {
    let manifest;
    try { manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id); }
    catch (error) { return { ...record, broken: error.message, requestedPermissions: [], contributions: emptyContributes() }; }
    const storedConfiguration = await this.storage.all(record.id, 'configuration');
    const configuration = manifest.configuration.map(setting => ({ ...setting, value: storedConfiguration[setting.key || setting.id] ?? setting.default ?? null }));
    return {
      id: record.id, name: manifest.name, publisher: manifest.publisher, version: manifest.version,
      description: manifest.description, enabled: Boolean(record.enabled), permissions: record.permissions || [],
      requestedPermissions: manifest.permissions, networkHosts: manifest.networkHosts, source: record.source,
      activationError: record.runtimeError || null, broken: null, contributions: collectContributions(manifest, this.runtimes.get(record.id)?.contributions),
      dependencies: manifest.dependencies, configuration, compatibility: this.compatibility.inspect(manifest), apiVersion: manifest.apiVersion, minimumAtlasVersion: manifest.minimumAtlasVersion, source: record.source, logs: (this.logs.get(record.id) || []).slice(-30),
    };
  }

  async list() { return Promise.all([...this.records.values()].map(record => this.summary(record))); }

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

  async installPackage(packagePath) {
    const source = await fs.realpath(path.resolve(String(packagePath || '')));
    if (path.extname(source).toLowerCase() !== '.atlas-ext') throw new Error('Choose an .atlas-ext package');
    const stage = await fs.mkdtemp(path.join(this.dataDir, '.extension-package-'));
    try {
      const integrity = await unpackExtension(source, stage);
      return await this.commitStaged(stage, { source: { kind: 'local-package', sha256: integrity.sha256 } });
    } catch (error) { await fs.rm(stage, { recursive: true, force: true }); throw error; }
  }

  async copySafeDirectory(source, destination, limits = { files: 0, bytes: 0 }) {
    const entries = await fs.readdir(source, { withFileTypes: true });
    for (const entry of entries) {
      if (['.git', 'node_modules', '.DS_Store'].includes(entry.name)) continue;
      const from = path.join(source, entry.name), to = path.join(destination, entry.name);
      const info = await fs.lstat(from);
      if (info.isSymbolicLink()) throw new Error(`Local extension may not contain symbolic links: ${entry.name}`);
      if (info.isDirectory()) { await fs.mkdir(to, { recursive: true }); await this.copySafeDirectory(from, to, limits); }
      else if (info.isFile()) {
        if (info.size > 30 * 1024 * 1024) throw new Error(`Extension file too large: ${entry.name}`);
        if (++limits.files > 10_000 || (limits.bytes += info.size) > 200 * 1024 * 1024) throw new Error('Extension folder exceeds package file or total size limits');
        await fs.copyFile(from, to);
      }
    }
  }

  async commitStaged(stage, options = {}) {
    let manifest = await this.readManifest(stage, options.expectedId);
    await fs.mkdir(path.join(stage, 'node_modules', '@atlas-ide'), { recursive: true });
    await fs.cp(SDK_PACKAGE, path.join(stage, 'node_modules', '@atlas-ide', 'extension-api'), { recursive: true, errorOnExist: true, force: false });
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
        source: options.source || { kind: 'local-folder' },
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
    const previouslyEnabled = record.enabled;
    const manifest = await this.readManifest(path.join(this.extensionsDir, id), id);
    if (!enabled) {
      const dependents = await this.enabledDependents(id);
      if (dependents.length) throw new Error(`Disable dependent extensions first: ${dependents.join(', ')}`);
      await this.stop(id);
      record.enabled = false;
      record.runtimeError = null;
      await this.saveIndex();
      return this.summary(record);
    }
    const grants = [...new Set(permissions)];
    await this.validateDependencyGraph(id);
    const unrequested = grants.filter(p => !manifest.permissions.includes(p));
    if (unrequested.length) throw new Error(`Extension requested no permission for: ${unrequested.join(', ')}`);
    // A user may deny individual capabilities. Calls to those APIs fail closed
    // in handleApi; non-privileged contributions remain available.
    for (const dep of manifest.dependencies) if (!this.records.get(dep)?.enabled) throw new Error(`Enable required dependency ${dep} first`);
    record.permissions = grants;
    this.permissionManager.replace(id, grants);
    record.enabled = true;
    record.runtimeError = null;
    try {
      if (manifest.entryPoint && manifest.activationEvents.some(startupEvent)) {
        await this.start(record);
        const runtime = this.runtimes.get(id);
        if (!previouslyEnabled && runtime?.events.has('applicationStartup')) await this.sendEvent(id, 'applicationStartup', {});
      }
    }
    catch (error) { record.enabled = false; record.runtimeError = error.message; await this.saveIndex(); throw error; }
    await this.saveIndex();
    return this.summary(record);
  }

  async validateDependencyGraph(id, visiting = new Set(), visited = new Set()) {
    if (visiting.has(id)) throw new Error(`Extension dependency cycle includes ${id}`);
    if (visited.has(id)) return;
    const record = this.records.get(id);
    if (!record) throw new Error(`Missing extension dependency: ${id}`);
    visiting.add(id);
    const manifest = await this.readManifest(path.join(this.extensionsDir, id), id);
    for (const dependency of manifest.dependencies) await this.validateDependencyGraph(dependency, visiting, visited);
    visiting.delete(id); visited.add(id);
  }

  async enabledDependents(id) {
    const result = [];
    for (const record of this.records.values()) {
      if (!record.enabled || record.id === id) continue;
      const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id).catch(() => null);
      if (manifest?.dependencies.includes(id)) result.push(record.id);
    }
    return result;
  }

  async stop(id) {
    await this.stopProcesses(id);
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

  async reload(id) {
    const record = this.records.get(id);
    if (!record) throw new Error(`Extension is not installed: ${id}`);
    if (!record.enabled) throw new Error('Enable the extension before reloading it');
    await this.stop(id);
    record.runtimeError = null;
    try { await this.start(record); await this.saveIndex(); }
    catch (error) { record.enabled = false; record.runtimeError = error.message; await this.saveIndex(); throw error; }
    return this.summary(record);
  }

  async start(record) {
    return this.startWithDependencies(record, []);
  }

  async startWithDependencies(record, ancestry) {
    if (ancestry.includes(record.id)) throw new Error(`Extension dependency cycle: ${[...ancestry, record.id].join(' → ')}`);
    if (this.runtimes.has(record.id)) return;
    if (this.starting.has(record.id)) return this.starting.get(record.id);
    const pending = this.startInternal(record, [...ancestry, record.id]);
    this.starting.set(record.id, pending);
    try { return await pending; }
    finally { if (this.starting.get(record.id) === pending) this.starting.delete(record.id); }
  }

  async startInternal(record, ancestry) {
    const extDir = path.join(this.extensionsDir, record.id);
    const manifest = await this.readManifest(extDir, record.id);
    for (const dependencyId of manifest.dependencies) {
      const dependency = this.records.get(dependencyId);
      if (!dependency?.enabled) throw new Error(`Enable required dependency ${dependencyId} first`);
      if (!this.runtimes.has(dependencyId)) await this.startWithDependencies(dependency, ancestry);
    }
    if (!manifest.entryPoint) return;
    if (this.runtimes.has(record.id)) return;
    const entryPath = path.resolve(extDir, manifest.entryPoint);
    const storage = path.join(this.storageDir, record.id);
    const sandboxRuntime = '/opt/atlas-runtime';
    const sandboxExecutable = `${sandboxRuntime}/${path.basename(process.execPath)}`;
    const bundledElectron = Boolean(process.versions.electron);
    await fs.mkdir(storage, { recursive: true });
    const nodeVersion = process.versions.node.split('.').map(Number);
    if (nodeVersion[0] < 22 || (nodeVersion[0] === 22 && nodeVersion[1] < 13)) throw new Error('Extension isolation requires Node.js 22.13 or newer');
    const workspace = await fs.realpath(await this.getWorkspace());
    const useBubblewrap = process.platform === 'linux' && spawnSync('bwrap', ['--version'], { stdio: 'ignore' }).status === 0;
    if (record.permissions?.includes('process') && !useBubblewrap) throw new Error('Process permission requires Linux Bubblewrap isolation on this platform.');
    const hostManifest = { ...manifest, _atlasWorkspace: record.permissions?.includes('workspace.read') ? (useBubblewrap ? '/opt/atlas-workspace' : workspace) : null, _atlasStorage: useBubblewrap ? '/opt/atlas-storage' : storage };
    const flags = ['--permission', `--allow-fs-read=${entryPath}`, `--allow-fs-read=${extDir}`, `--allow-fs-read=${HOST}`, `--allow-fs-read=${SDK_PACKAGE}`, `--allow-fs-write=${storage}`];
    if (process.versions.electron && process.resourcesPath) flags.push(`--allow-fs-read=${process.resourcesPath}`);
    if (record.permissions?.includes('workspace.read')) flags.push(`--allow-fs-read=${workspace}`);
    if (record.permissions?.includes('workspace.write')) flags.push(`--allow-fs-write=${workspace}`);
    const args = [...flags, HOST, entryPath, JSON.stringify(hostManifest)];
    let executable = process.execPath, executableArgs = args;
    if (useBubblewrap) {
      executable = 'bwrap';
      executableArgs = [
        '--die-with-parent', '--new-session', '--unshare-user', '--unshare-pid', '--unshare-net',
        '--ro-bind', '/usr', '/usr', '--ro-bind', '/usr/lib', '/lib', '--ro-bind', '/usr/lib', '/lib64', '--ro-bind', '/etc', '/etc',
        '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
        '--dir', '/opt', '--dir', '/opt/atlas-workspace', '--dir', '/opt/atlas-sdk', '--dir', '/opt/atlas-sdk/@atlas-ide', '--ro-bind', SDK_PACKAGE, '/opt/atlas-sdk/@atlas-ide/extension-api',
        ...(bundledElectron ? ['--ro-bind', path.dirname(process.execPath), sandboxRuntime] : []),
        '--ro-bind', extDir, '/opt/atlas-extension', '--bind', storage, '/opt/atlas-storage', '--ro-bind', HOST, '/opt/atlas-host.cjs',
        ...(record.permissions?.includes('workspace.write') ? ['--bind', workspace, '/opt/atlas-workspace'] : record.permissions?.includes('workspace.read') ? ['--ro-bind', workspace, '/opt/atlas-workspace'] : []),
        '--setenv', 'HOME', '/opt/atlas-storage', '--setenv', 'TMPDIR', '/tmp',
        ...(process.versions.electron ? ['--setenv', 'ELECTRON_RUN_AS_NODE', '1'] : []),
        '--chdir', '/opt/atlas-extension', '--', bundledElectron ? sandboxExecutable : process.execPath,
        '--permission', '--allow-fs-read=/opt/atlas-extension', '--allow-fs-read=/opt/atlas-host.cjs', '--allow-fs-read=/opt/atlas-sdk', '--allow-fs-write=/opt/atlas-storage',
        ...(process.versions.electron ? ['--allow-fs-read=/opt/atlas-runtime/resources'] : []),
        ...(record.permissions?.includes('workspace.read') ? ['--allow-fs-read=/opt/atlas-workspace'] : []),
        ...(record.permissions?.includes('workspace.write') ? ['--allow-fs-write=/opt/atlas-workspace'] : []),
        '/opt/atlas-host.cjs', path.join('/opt/atlas-extension', manifest.entryPoint), JSON.stringify(hostManifest),
      ];
    }
    const childEnv = {
      PATH: process.env.PATH || (process.platform === 'win32' ? `${process.env.SystemRoot || 'C:\\Windows'}\\System32` : process.platform === 'darwin' ? '/usr/bin:/bin:/usr/local/bin' : '/usr/bin:/bin'),
      NODE_PATH: useBubblewrap ? '/opt/atlas-sdk' : path.dirname(path.dirname(SDK_PACKAGE)),
      ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
    };
    const child = spawn(executable, executableArgs, { cwd: extDir, env: childEnv, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const runtime = { child, manifest, contributions: manifest.contributes, events: new Set(), pending: new Map(), nextId: 1, logs: this.logs.get(record.id) || [], stopping: false };
    this.runtimes.set(record.id, runtime);
    this.logs.set(record.id, runtime.logs);
    let settleReady, failReady, readySettled = false;
    const ready = new Promise((resolve, reject) => {
      settleReady = () => { if (!readySettled) { readySettled = true; resolve(); } };
      failReady = error => { if (!readySettled) { readySettled = true; reject(error); } };
    });
    const lineReader = readline.createInterface({ input: child.stdio[3], crlfDelay: Infinity });
    lineReader.on('line', line => {
      if (line.length > 1_000_000) { this.addLog(record.id, 'error', 'Extension host protocol message exceeded 1 MB'); child.kill('SIGKILL'); return; }
      let message;
      try { message = JSON.parse(line); } catch { this.addLog(record.id, 'error', `Invalid extension host protocol: ${line.slice(0, 300)}`); return; }
      if (message.type === 'ready') { try { runtime.contributions = validateContributes(message.contributions); settleReady(); } catch (error) { failReady(error); } return; }
      if (message.type === 'fatal') { failReady(new Error(message.error || 'Extension activation failed')); return; }
      if (message.type === 'contributions') { try { runtime.contributions = validateContributes(message.contributions); } catch (error) { this.addLog(record.id, 'error', `Invalid contribution update: ${error.message}`); } return; }
      if (message.type === 'event-registration' && ['applicationStartup','workspaceOpened','fileOpened','languageDetected','commandExecuted','panelRequested'].includes(message.event)) { if (message.active) runtime.events.add(message.event); else runtime.events.delete(message.event); return; }
      if (message.type === 'log') { this.addLog(record.id, message.level || 'info', message.message); return; }
      if (message.type === 'api-call') { this.handleApi(record, runtime, message).then(value => this.respond(runtime, message.id, null, value), error => this.respond(runtime, message.id, error.message)); return; }
      if (message.type === 'result' || message.type === 'event-result') {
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
        this.handleHostCrash(record).catch(error => this.addLog(record.id, 'error', error.message));
      }
    });
    const timer = setTimeout(() => failReady(new Error('Extension did not activate within 15 seconds')), 15000);
    try { await ready; clearTimeout(timer); }
    catch (error) { clearTimeout(timer); await this.stop(record.id); throw error; }
  }

  async handleHostCrash(record) {
    await this.stopProcesses(record.id);
    for (const dependentId of await this.enabledDependents(record.id)) {
      const dependent = this.records.get(dependentId);
      await this.stop(dependentId);
      dependent.enabled = false;
      dependent.runtimeError = `Required dependency ${record.id} stopped unexpectedly.`;
      this.addLog(dependentId, 'error', dependent.runtimeError);
    }
    await this.saveIndex();
  }

  respond(runtime, id, error, value) {
    if (!runtime.child.stdin.destroyed) runtime.child.stdin.write(`${JSON.stringify({ type: 'api-result', id, error, value })}\n`);
  }

  async sendEvent(extensionId, event, payload) {
    const runtime = this.runtimes.get(extensionId);
    if (!runtime || runtime.child.stdin.destroyed) return;
    const id = runtime.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { runtime.pending.delete(id); reject(new Error('Extension event timed out')); }, 10_000);
      runtime.pending.set(id, { resolve: value => resolve(value), reject, timer });
      runtime.child.stdin.write(`${JSON.stringify({ type:'event', id, event, payload })}\n`);
    });
  }

  addLog(id, level, message) {
    this.diagnostics.add(id, level, message);
  }

  requirePermission(record, permission) {
    this.permissionManager.assert(record.id, permission);
  }

  async handleApi(record, runtime, message) {
    const { method, args = {} } = message;
    if (method === 'commands.execute') return this.executeCommand(String(args.command || ''), Array.isArray(args.args) ? args.args : []);
    if (method === 'workspace.getRoot') { this.requirePermission(record, 'workspace.read'); return this.getWorkspace(); }
    if (method === 'workspace.readFile') {
      this.requirePermission(record, 'workspace.read');
      const file = await this.workspacePath(args.file, false);
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > 2_000_000) throw new Error('File missing or larger than 2 MB');
      return fs.readFile(file, 'utf8');
    }
    if (method === 'workspace.readDirectory') {
      this.requirePermission(record, 'workspace.read');
      const directory = await this.workspacePath(String(args.directory || '.'), false);
      if (!(await fs.stat(directory)).isDirectory()) throw new Error('Workspace path is not a directory');
      const entries = await fs.readdir(directory, { withFileTypes: true });
      return entries.slice(0, 1000).map(entry => ({ name: entry.name, type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other' }));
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
      const methodName = String(args.method || 'GET').toUpperCase();
      if (!['GET','POST','PUT','PATCH','DELETE','HEAD'].includes(methodName)) throw new Error('Unsupported HTTPS method');
      const response = await fetch(url, { method: methodName, headers: safeHeaders(args.headers), body: args.body == null ? undefined : String(args.body).slice(0, 500_000), redirect: 'error', signal: AbortSignal.timeout(20000) });
      const text = await readResponseBounded(response, 1_000_000);
      return { status: response.status, headers: Object.fromEntries([...response.headers].filter(([key]) => ['content-type', 'etag', 'last-modified'].includes(key.toLowerCase()))), body: text };
    }
    if (method === 'terminal.run') {
      this.requirePermission(record, 'terminal');
      const command = String(args.command || '');
      const argv = Array.isArray(args.args) ? args.args.map(String).slice(0, 100) : [];
      if (!/^[\w./+-]{1,160}$/.test(command) || command.includes('..')) throw new Error('Use a command name/path and argument array; shell strings are not supported');
      return runExtensionCommand('bwrap', sandboxArgs(record, command, argv, await fs.realpath(await this.getWorkspace())), await fs.realpath(await this.getWorkspace()));
    }
    if (method === 'process.start') {
      this.requirePermission(record, 'process');
      const command = String(args.command || '');
      const argv = Array.isArray(args.args) ? args.args.map(value => String(value).slice(0, 4000)).slice(0, 100) : [];
      if (!/^[\w./+-]{1,160}$/.test(command) || command.includes('..')) throw new Error('Use an executable name/path and argument array; shell strings are not supported');
      const running = this.processes.get(record.id) || new Map();
      if (running.size >= 5) throw new Error('An extension may run at most five managed processes');
      const id = crypto.randomUUID();
      const cwd = await fs.realpath(await this.getWorkspace());
      const bwrap = process.platform === 'linux' && spawnSync('bwrap', ['--version'], { stdio: 'ignore' }).status === 0;
      if (!bwrap) throw new Error('Managed processes require Linux Bubblewrap isolation on this platform.');
      const childArgs = sandboxArgs(record, command, argv, cwd);
      const executable = spawn('bwrap', childArgs, { cwd, shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', FORCE_COLOR: '0' } });
      running.set(id, executable); this.processes.set(record.id, running);
      executable.stdout.on('data', data => this.addLog(record.id, 'process', data.toString().slice(0, 2000)));
      executable.stderr.on('data', data => this.addLog(record.id, 'process-error', data.toString().slice(0, 2000)));
      executable.once('close', (code, signal) => { running.delete(id); this.addLog(record.id, 'process', `Managed process ${id} exited (${code ?? signal ?? 'unknown'}).`); });
      executable.once('error', error => { running.delete(id); this.addLog(record.id, 'error', error.message); });
      return { id, pid: executable.pid };
    }
    if (method === 'process.stop') {
      this.requirePermission(record, 'process');
      const processes = this.processes.get(record.id), child = processes?.get(String(args.id || ''));
      if (!child) return { stopped: false };
      await terminateManagedProcess(child); processes.delete(String(args.id)); return { stopped: true };
    }
    if (method === 'configuration.get') return this.getConfiguration(record, String(args.key || ''));
    if (method === 'configuration.set') return this.setConfiguration(record, String(args.key || ''), args.value);
    if (method.startsWith('storage.')) {
      const key = String(args.key || '');
      if (!/^[A-Za-z0-9_.-]{1,120}$/.test(key)) throw new Error('Storage key must use letters, numbers, dot, underscore, or hyphen');
      if (method === 'storage.get') return this.storage.get(record.id, key);
      if (method === 'storage.delete') return this.storage.delete(record.id, key);
      if (method === 'storage.set') {
        const serialized = JSON.stringify(args.value);
        if (serialized === undefined || serialized.length > 100_000) throw new Error('Extension storage values must be JSON and at most 100 KB');
        await this.storage.put(record.id, key, JSON.parse(serialized)); return true;
      }
    }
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

  async stopProcesses(extensionId) {
    const running = this.processes.get(extensionId);
    if (!running) return;
    this.processes.delete(extensionId);
    await Promise.all([...running.values()].map(terminateManagedProcess));
  }

  async workspacePath(relative, write) {
    if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw new Error('Workspace path must be relative and cannot traverse folders');
    const root = await fs.realpath(await this.getWorkspace());
    const target = path.resolve(root, relative);
    if (!inside(root, target)) throw new Error('Workspace path escapes the workspace');
    if (write && await fs.stat(target).then(() => true, () => false)) {
      const actualTarget = await fs.realpath(target);
      if (!inside(root, actualTarget)) throw new Error('Workspace symlink escapes the workspace');
    }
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
    const data = await this.storage.all(record.id, 'configuration');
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
    if (JSON.stringify(value).length > 100_000) throw new Error(`${key} exceeds the 100 KB setting limit`);
    return this.storage.put(record.id, key, value, 'configuration');
  }

  async secretOperation(id, key, method, value) {
    const attributes = ['service', 'atlas-ide-extension', 'extension', id, 'key', key];
    if (method === 'secrets.get') {
      const result = await runSecretTool(['lookup', ...attributes]);
      return result.stdout.trim() || null;
    }
    if (method === 'secrets.set') { await runSecretTool(['store', `--label=Atlas extension ${id}`, ...attributes], String(value || '')); return true; }
    if (method === 'secrets.delete') { await runSecretTool(['clear', ...attributes]); return true; }
    throw new Error('Unsupported secret operation');
  }

  async execute(id, command, args = []) {
    let runtime = this.runtimes.get(id);
    const record = this.records.get(id);
    if (!runtime && record?.enabled) {
      const manifest = await this.readManifest(path.join(this.extensionsDir, id), id);
      const events = manifest.activationEvents || [];
      if (events.some(startupEvent) || events.includes(`onCommand:${command}`)) {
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

  async executeCommand(command, args = []) {
    let available = await this.contributions();
    let owners = [...new Set((available.commands || []).filter(item => item.command === command).map(item => item.extensionId))];
    if (!owners.length) { await this.activateEvent('onCommand', command); available = await this.contributions(); owners = [...new Set((available.commands || []).filter(item => item.command === command).map(item => item.extensionId))]; }
    if (!owners.length) throw new Error(`Atlas command is not registered: ${command}`);
    if (owners.length > 1) throw new Error(`Atlas command identifier is ambiguous across extensions: ${command}`);
    const owner = owners[0];
    if (!this.records.get(owner)?.enabled) throw new Error(`Owning extension is disabled: ${owner}`);
    return this.execute(owner, command, args);
  }

  async renderView(id, viewId) { return this.execute(id, `__atlas.view.${viewId}`); }
  async runAiProvider(id, providerId, payload) {
    const record = this.records.get(id);
    this.requirePermission(record, 'ai');
    if (!this.runtimes.has(id)) await this.start(record);
    return this.execute(id, `__atlas.ai.${providerId}`, [payload]);
  }

  async provideCompletions(language, context = {}) {
    await this.activateEvent('onLanguage', language);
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
      if (!manifest) continue;
      if (!runtime && manifest.activationEvents.some(event => startupEvent(event) || activationMatches(event, 'onLanguage', language, `onLanguage:${language}`))) {
        try { await this.start(record); runtime = this.runtimes.get(record.id); }
        catch (error) { record.runtimeError = error.message; record.enabled = false; await this.saveIndex(); this.addLog(record.id, 'error', `Language activation failed: ${error.message}`); continue; }
      }
      if (!runtime) continue;
      const providers = (runtime.contributions.completionProviders || []).filter(provider => provider.language === language || provider.language === '*');
      for (const provider of providers) {
        if (!provider.id) continue;
        if (extensionContext.text && !record.permissions?.includes('workspace.read')) continue;
        try {
          const value = await this.execute(record.id, `__atlas.completion.${provider.id}`, [extensionContext]);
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
    await this.activateEvent('onLanguage', language);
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
      if (!manifest) continue;
      if (!runtime && manifest.activationEvents.some(event => startupEvent(event) || activationMatches(event, 'onLanguage', language, `onLanguage:${language}`))) {
        try { await this.start(record); runtime = this.runtimes.get(record.id); }
        catch (error) { record.runtimeError = error.message; record.enabled = false; await this.saveIndex(); this.addLog(record.id, 'error', `Language activation failed: ${error.message}`); continue; }
      }
      if (!runtime) continue;
      for (const provider of (runtime.contributions.hoverProviders || []).filter(item => item.language === language || item.language === '*')) {
        if (!provider.id || (extensionContext.text && !record.permissions?.includes('workspace.read'))) continue;
        try {
          const value = await this.execute(record.id, `__atlas.hover.${provider.id}`, [extensionContext]);
          const contents = Array.isArray(value?.contents) ? value.contents : [value?.contents ?? value];
          const text = contents.map(item => typeof item === 'string' ? item : item?.value || item?.text || '').filter(Boolean).join('\n\n').slice(0, 5000);
          if (text) results.push({ extensionId: record.id, text });
        } catch (error) { this.addLog(record.id, 'error', `Hover provider ${provider.id}: ${error.message}`); }
      }
    }
    return results.slice(0, 4);
  }

  async contributions() {
    for (const id of this.records.keys()) this.contributionRegistry.remove(id);
    for (const record of this.records.values()) {
      if (!record.enabled) continue;
      const manifest = await this.readManifest(path.join(this.extensionsDir, record.id), record.id).catch(() => null);
      if (!manifest) continue;
      this.contributionRegistry.replace(record.id, collectContributions(manifest, this.runtimes.get(record.id)?.contributions));
    }
    return { apiVersion: API_VERSION, ...this.contributionRegistry.snapshot() };
  }

  async remove(id) {
    const record = this.records.get(id);
    if (!record) throw new Error(`Extension is not installed: ${id}`);
    const dependents = [];
    for (const installed of this.records.values()) {
      if (installed.id === id) continue;
      const manifest = await this.readManifest(path.join(this.extensionsDir, installed.id), installed.id).catch(() => null);
      if (manifest?.dependencies.includes(id)) dependents.push(installed.id);
    }
    if (dependents.length) throw new Error(`Uninstall dependent extensions first: ${dependents.join(', ')}`);
    await this.stop(id);
    this.records.delete(id);
    this.permissionManager.revoke(id);
    this.contributionRegistry.remove(id);
    await fs.rm(path.join(this.extensionsDir, id), { recursive: true, force: true });
    await this.saveIndex();
    return { removed: true, id, dataPreserved: true };
  }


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

async function readResponseBounded(response, maximumBytes) {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) throw new Error('Network response exceeds 1 MB');
  if (!response.body) return '';
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) { await reader.cancel(); throw new Error('Network response exceeds 1 MB'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size).toString('utf8');
}

function sandboxArgs(record, command, args, workspace) {
  if (process.platform !== 'linux' || spawnSync('bwrap', ['--version'], { stdio: 'ignore' }).status !== 0) throw new Error('Atlas extension command execution requires Linux Bubblewrap isolation on this platform.');
  const argv = ['--die-with-parent','--unshare-user'];
  if (!record.permissions?.includes('network')) argv.push('--unshare-net');
  argv.push('--ro-bind','/usr','/usr','--ro-bind','/etc','/etc','--ro-bind','/usr/lib','/lib','--ro-bind','/usr/lib','/lib64','--proc','/proc','--dev','/dev','--tmpfs','/tmp','--dir','/opt','--dir','/opt/atlas-workspace');
  if (record.permissions?.includes('workspace.write')) argv.push('--bind',workspace,'/opt/atlas-workspace');
  else if (record.permissions?.includes('workspace.read')) argv.push('--ro-bind',workspace,'/opt/atlas-workspace');
  argv.push('--setenv','PATH','/usr/bin:/bin','--setenv','HOME','/opt/atlas-workspace','--setenv','ATLAS_IDE_WORKSPACE','/opt/atlas-workspace','--chdir','/opt/atlas-workspace','--',command,...args);
  return argv;
}

async function terminateManagedProcess(child) {
  if (!child || child.exitCode != null || child.signalCode != null) return;
  const closed = new Promise(resolve => child.once('close', resolve));
  const signal = name => {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.on('error', () => child.kill(name));
    } else {
      try { process.kill(-child.pid, name); } catch { child.kill(name); }
    }
  };
  signal('SIGTERM');
  await Promise.race([closed, delay(250)]);
  // Bubblewrap may exit before descendants that inherited its output pipes.
  // Signal the process group even when the direct child already closed.
  if (process.platform === 'win32') {
    if (child.exitCode == null && child.signalCode == null) signal('SIGKILL');
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
  await Promise.race([closed, delay(1000)]);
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
    const child = spawn(command, args, { cwd, shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', FORCE_COLOR: '0' } });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { terminateManagedProcess(child).catch(() => {}); }, 30000);
    child.stdout.on('data', data => { if (stdout.length < 300_000) stdout += data.toString(); });
    child.stderr.on('data', data => { if (stderr.length < 100_000) stderr += data.toString(); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); resolve({ code: code ?? -1, stdout, stderr }); });
  });
}
