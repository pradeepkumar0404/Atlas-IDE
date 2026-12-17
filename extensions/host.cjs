'use strict';

// Extension code runs in its own Node process. The parent starts Node's permission
// model (and on Linux an additional bwrap namespace) before loading this file.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const protocol = fs.createWriteStream(null, { fd: 3 });
const entryPath = path.resolve(process.argv[2]);
const manifest = JSON.parse(process.argv[3]);
let nextId = 1;
const pending = new Map();
const commands = new Map();
const eventHandlers = new Map();
const contributions = structuredClone(manifest.contributes || {});
let deactivate;

function send(value) { protocol.write(`${JSON.stringify(value)}\n`); }
function call(method, args) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send({ type: 'api-call', id, method, args });
  });
}
function addContribution(kind, value) {
  if (!Array.isArray(contributions[kind])) contributions[kind] = [];
  const key = value.id || value.command || value.view;
  const existing = contributions[kind].findIndex(item => (item.id || item.command || item.view) === key);
  const previous = existing >= 0 ? contributions[kind][existing] : null;
  if (existing >= 0) contributions[kind][existing] = value;
  else contributions[kind].push(value);
  send({ type: 'contributions', contributions });
  return { dispose() { const current = contributions[kind].findIndex(item => item === value); if (current < 0) return; if (previous) contributions[kind][current] = previous; else contributions[kind].splice(current, 1); send({ type: 'contributions', contributions }); } };
}
const atlas = {
  extension: Object.freeze({ id: manifest.id, version: manifest.version }),
  commands: Object.freeze({
    register(command, title, handler) {
      if (typeof command !== 'string' || typeof handler !== 'function') throw new TypeError('register(command, title, handler) requires a command id and handler');
      if (typeof title === 'function') { handler = title; title = command; }
      commands.set(command, handler);
      const contribution = addContribution('commands', { command, title: String(title || command) });
      return { dispose: () => { commands.delete(command); contribution.dispose(); } };
    },
    execute: (command, ...args) => call('commands.execute', { command, args }),
  }),
  views: Object.freeze({
    register(view, render) {
      if (!view || typeof view.id !== 'string') throw new TypeError('A view needs an id');
      if (typeof render === 'function') commands.set(`__atlas.view.${view.id}`, render);
      const contribution = addContribution('views', { ...view, title: String(view.title || view.id), description: String(view.description || '') });
      return { dispose: () => { commands.delete(`__atlas.view.${view.id}`); contribution.dispose(); } };
    },
  }),
  toolbar: Object.freeze({ register: item => addContribution('toolbar', item) }),
  editor: Object.freeze({ registerAction: item => addContribution('editorActions', item) }),
  menus: Object.freeze({ register: item => addContribution('menus', item) }),
  statusBar: Object.freeze({ register: item => addContribution('statusBar', item) }),
  themes: Object.freeze({ register: item => addContribution('themes', item) }),
  languages: Object.freeze({
    register: item => addContribution('languages', item),
    registerCompletionProvider(language, provider) {
      if (!language || !provider || typeof provider.provideCompletionItems !== 'function') throw new TypeError('registerCompletionProvider(language, provider) requires a language id and provider function');
      const id = String(provider.id || `${language}.completion`);
      commands.set(`__atlas.completion.${id}`, provider.provideCompletionItems.bind(provider));
      const contribution = addContribution('completionProviders', { id, language: String(language) });
      return { dispose: () => { commands.delete(`__atlas.completion.${id}`); contribution.dispose(); } };
    },
    registerHoverProvider(language, provider) {
      if (!language || !provider || typeof provider.provideHover !== 'function') throw new TypeError('registerHoverProvider(language, provider) requires a language id and provider');
      const id = String(provider.id || `${language}.hover`);
      commands.set(`__atlas.hover.${id}`, provider.provideHover.bind(provider));
      const contribution = addContribution('hoverProviders', { id, language: String(language) });
      return { dispose: () => { commands.delete(`__atlas.hover.${id}`); contribution.dispose(); } };
    },
  }),
  debugging: Object.freeze({ register: item => addContribution('debuggers', item) }),
  sourceControl: Object.freeze({ register: item => addContribution('sourceControl', item) }),
  terminal: Object.freeze({ register: item => addContribution('terminal', item) }),
  ai: Object.freeze({
    registerProvider(provider) {
      if (!provider || typeof provider.id !== 'string' || typeof provider.chat !== 'function') throw new TypeError('An AI provider needs an id and chat handler');
      commands.set(`__atlas.ai.${provider.id}`, provider.chat);
      const contribution = addContribution('aiProviders', { id: provider.id, name: String(provider.name || provider.id), description: String(provider.description || '') });
      return { dispose: () => { commands.delete(`__atlas.ai.${provider.id}`); contribution.dispose(); } };
    },
    registerAgent: item => addContribution('aiAgents', item),
  }),
  workspace: Object.freeze({
    readFile: file => call('workspace.readFile', { file }),
    readDirectory: directory => call('workspace.readDirectory', { directory }),
    writeFile: (file, content) => call('workspace.writeFile', { file, content }),
    getRoot: () => call('workspace.getRoot', {}),
  }),
  window: Object.freeze({
    registerView(view, render) { return atlas.views.register(view, render); },
    showMessage: (message, level = 'info') => call('ui.message', { message, level }),
  }),
  storage: Object.freeze({
    get: key => call('storage.get', { key }),
    set: (key, value) => call('storage.set', { key, value }),
    delete: key => call('storage.delete', { key }),
  }),
  network: Object.freeze({ request: options => call('network.request', options) }),
  configuration: Object.freeze({ get: key => call('configuration.get', { key }), set: (key, value) => call('configuration.set', { key, value }) }),
  secrets: Object.freeze({ get: key => call('secrets.get', { key }), set: (key, value) => call('secrets.set', { key, value }), delete: key => call('secrets.delete', { key }) }),
  terminal: Object.freeze({ run: (command, args = []) => call('terminal.run', { command, args }) }),
  process: Object.freeze({ start: (command, args = []) => call('process.start', { command, args }), stop: id => call('process.stop', { id }) }),
  terminalRun: (command, args = []) => call('terminal.run', { command, args }),
  log: Object.freeze({ info: message => send({ type: 'log', level: 'info', message: String(message) }), warn: message => send({ type: 'log', level: 'warn', message: String(message) }), error: message => send({ type: 'log', level: 'error', message: String(message) }) }),
  events: Object.freeze({
    on(event, handler) {
      const supported = new Set(['applicationStartup','workspaceOpened','fileOpened','languageDetected','commandExecuted','panelRequested']);
      if (!supported.has(event) || typeof handler !== 'function') throw new TypeError('Unsupported Atlas extension event or handler');
      const handlers = eventHandlers.get(event) || new Set(); handlers.add(handler); eventHandlers.set(event, handlers);
      send({ type: 'event-registration', event, active: true });
      return { dispose() { handlers.delete(handler); if (!handlers.size) { eventHandlers.delete(event); send({ type: 'event-registration', event, active: false }); } } };
    },
  }),
};
globalThis.__atlasExtensionApi = atlas;

async function loadExtension() {
  const extModule = entryPath.endsWith('.mjs') ? await import(pathToFileUrl(entryPath)) : require(entryPath);
  const activate = extModule.activate || extModule.default?.activate || extModule.default;
  if (typeof activate !== 'function') throw new Error(`Extension entry point ${path.basename(entryPath)} must export activate(context)`);
  const subscriptions = [];
  const context = { atlas, subscriptions, extensionPath: path.dirname(entryPath), asAbsolutePath: file => path.resolve(path.dirname(entryPath), file) };
  const result = await activate(context);
  deactivate = typeof result === 'function' ? result : extModule.deactivate || extModule.default?.deactivate;
  send({ type: 'ready', contributions });
}
function pathToFileUrl(value) { return require('node:url').pathToFileURL(value).href; }

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', async line => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.type === 'api-result') {
    const task = pending.get(message.id);
    if (task) { pending.delete(message.id); message.error ? task.reject(new Error(message.error)) : task.resolve(message.value); }
    return;
  }
  if (message.type === 'execute') {
    const handler = commands.get(message.command);
    try {
      if (!handler) throw new Error(`Command is not registered: ${message.command}`);
      const result = await handler(...(message.args || []));
      send({ type: 'result', id: message.id, value: result ?? null });
    } catch (error) { send({ type: 'result', id: message.id, error: error.message }); }
    return;
  }
  if (message.type === 'event') {
    let eventError = null;
    for (const handler of [...(eventHandlers.get(message.event) || [])]) {
      try { await handler(message.payload); }
      catch (error) { eventError = error.message; send({ type: 'log', level: 'error', message: `Event ${message.event}: ${error.message}` }); }
    }
    send({ type: 'event-result', id: message.id, error: eventError });
    return;
  }
  if (message.type === 'deactivate') {
    try { await deactivate?.(); } catch (error) { send({ type: 'log', level: 'error', message: `deactivate: ${error.message}` }); }
    for (const subscription of subscriptions.splice(0)) { try { await subscription.dispose?.(); } catch {} }
    send({ type: 'deactivated' });
    process.exit(0);
  }
});

loadExtension().catch(error => {
  send({ type: 'fatal', error: error.stack || error.message });
  process.exitCode = 1;
});
