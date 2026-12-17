import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ExtensionManager } from '../extensions/manager.mjs';

const template = path.resolve('extensions/templates/hello');
async function manager(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-ext-test-'));
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace);
  const instance = await new ExtensionManager({ dataDir: path.join(root, 'data'), getWorkspace: () => workspace }).init();
  t.after(async () => { for (const id of [...instance.runtimes.keys()]) await instance.stop(id); await fs.rm(root, { recursive: true, force: true }); });
  return { instance, root };
}

test('local extension install, sandbox activation, contributions, command and deactivation', async t => {
  const { instance, root } = await manager(t);
  const installed = await instance.installDirectory(template);
  assert.equal(installed.enabled, false);
  assert.equal(installed.id, 'sample.hello-atlas');
  await instance.setEnabled(installed.id, true, ['ai']);
  assert.equal(instance.runtimes.has(installed.id), true);
  const contributions = await instance.contributions();
  assert.equal(contributions.views[0].id, 'helloAtlas.panel');
  assert.equal(contributions.views.length, 1);
  assert.equal(contributions.commands.length, 2);
  assert.equal(contributions.toolbar[0].command, 'helloAtlas.greet');
  assert.equal(contributions.statusBar[0].text, 'Hello Atlas');
  assert.equal(contributions.editorActions[0].id, 'helloAtlas.editor');
  assert.equal(contributions.aiProviders[0].id, 'hello');
  assert.equal(contributions.themes[0].id, 'helloAtlas.midnight');
  assert.deepEqual(await instance.renderView(installed.id, 'helloAtlas.panel'), { type: 'group', title: 'Hello Atlas', children: [{ type: 'text', text: 'This view is rendered from a declarative Atlas extension component.' }, { type: 'button', label: 'Run greeting command', command: 'helloAtlas.greet' }] });
  assert.equal(await instance.execute(installed.id, 'helloAtlas.greet'), 'Hello from an isolated Atlas extension.');
  assert.equal(await instance.execute(installed.id, 'helloAtlas.proxy'), 'Hello from an isolated Atlas extension.');
  assert.equal(await instance.runAiProvider(installed.id, 'hello', { prompt: 'test' }), 'Echo: test');
  await instance.setEnabled(installed.id, false);
  assert.equal(instance.runtimes.has(installed.id), false);
  assert.deepEqual((await instance.contributions()).commands, []);
});

test('permission denial is enforced by broker, but extension can enable without the grant', async t => {
  const { instance, root } = await manager(t);
  const source = path.join(root, 'network-extension'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'atlas-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.networker', name: 'Networker', publisher: 'Test', version: '1.0.0', entryPoint: 'index.cjs', activationEvents: ['onStartupFinished'], permissions: ['network'], networkHosts: ['example.com'], contributes: {} }));
  await fs.writeFile(path.join(source, 'index.cjs'), "exports.activate = ({atlas}) => atlas.commands.register('networker.call','Call',()=>atlas.network.request({url:'https://example.com'}));");
  await instance.installDirectory(source);
  await instance.setEnabled('test.networker', true, []);
  await assert.rejects(instance.execute('test.networker', 'networker.call'), /Permission denied: network/);
});

test('invalid manifests and package.json-only extensions are rejected', async t => {
  const { instance, root } = await manager(t);
  const invalid = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-ext-invalid-'));
  t.after(() => fs.rm(invalid, { recursive: true, force: true }));
  await fs.writeFile(path.join(invalid, 'atlas-extension.json'), '{"manifestVersion":1,"id":"../escape"}');
  await assert.rejects(instance.installDirectory(invalid), /Extension id/);
  const legacy = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-ext-legacy-'));
  t.after(() => fs.rm(legacy, { recursive: true, force: true }));
  await fs.writeFile(path.join(legacy, 'package.json'), JSON.stringify({ name:'legacy', main:'index.js', contributes:{} }));
  await assert.rejects(instance.installDirectory(legacy), /Atlas extension manifest not found/);
});

test('Atlas folder install, update rollback on invalid replacement, and uninstall', async t => {
  const { instance, root } = await manager(t);
  const result = await instance.installDirectory(template);
  assert.equal(result.id, 'sample.hello-atlas');
  await instance.setEnabled(result.id, true, []);
  const bad = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-ext-update-'));
  t.after(() => fs.rm(bad, { recursive: true, force: true }));
  await fs.writeFile(path.join(bad, 'atlas-extension.json'), JSON.stringify({ manifestVersion: 1, id: result.id, name: 'broken', publisher: 'sample', version: '2.0.0', entryPoint: 'missing.cjs', permissions: [] }));
  await assert.rejects(instance.installDirectory(bad), /entry point not found/);
  assert.equal((await instance.list()).find(item => item.id === result.id).version, '1.0.0');
  const brokenUpdate = path.join(root, 'broken-update'); await fs.mkdir(brokenUpdate);
  const brokenManifest = JSON.parse(await fs.readFile(path.join(template, 'atlas-extension.json'), 'utf8')); brokenManifest.version = '1.0.1';
  await fs.writeFile(path.join(brokenUpdate, 'atlas-extension.json'), JSON.stringify(brokenManifest));
  await fs.writeFile(path.join(brokenUpdate, 'index.cjs'), 'exports.activate = (');
  await assert.rejects(instance.installDirectory(brokenUpdate), /restored/);
  assert.equal((await instance.list()).find(item => item.id === result.id).version, '1.0.0');
  const update = path.join(root, 'valid-update'); await fs.mkdir(update);
  const manifest = JSON.parse(await fs.readFile(path.join(template, 'atlas-extension.json'), 'utf8')); manifest.version = '1.1.0';
  await fs.writeFile(path.join(update, 'atlas-extension.json'), JSON.stringify(manifest));
  await fs.copyFile(path.join(template, 'index.cjs'), path.join(update, 'index.cjs'));
  await instance.installDirectory(update);
  assert.equal((await instance.list()).find(item => item.id === result.id).version, '1.1.0');
  assert.equal(await instance.execute(result.id, 'helloAtlas.greet'), 'Hello from an isolated Atlas extension.');
  await instance.remove(result.id);
  assert.equal((await instance.list()).length, 0);
});

test('extension host crash is isolated and reported', async t => {
  const { instance, root } = await manager(t);
  const source = path.join(root, 'crasher'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'atlas-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.crasher', name: 'Crasher', publisher: 'Test', version: '1.0.0', entryPoint: 'index.cjs', activationEvents: ['onStartupFinished'], permissions: [], contributes: {} }));
  await fs.writeFile(path.join(source, 'index.cjs'), "exports.activate = () => { setTimeout(()=>process.exit(17),250); };");
  await instance.installDirectory(source); await instance.setEnabled('test.crasher', true, []);
  await new Promise(resolve => setTimeout(resolve, 400));
  const record = (await instance.list()).find(item => item.id === 'test.crasher');
  assert.equal(record.enabled, false);
  assert.match(record.activationError, /exited/);
});

test('activation globs and Atlas event subscriptions deliver typed workspace events', async t => {
  const { instance, root } = await manager(t);
  const source = path.join(root, 'event-extension'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'atlas-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.events', name: 'Event API', publisher: 'Test', version: '1.0.0', entryPoint: 'index.mjs', activationEvents: ['onFile:*.md'], permissions: [], contributes: {} }));
  await fs.writeFile(path.join(source, 'index.mjs'), "import { events, commands, storage } from '@atlas-ide/extension-api'; export const activate=()=>{events.on('fileOpened',event=>storage.set('lastFile',event.value));commands.register('events.lastFile','Last file',()=>storage.get('lastFile'));};");
  await instance.installDirectory(source); await instance.setEnabled('test.events', true, []);
  assert.equal(instance.runtimes.has('test.events'), false);
  assert.deepEqual(await instance.activateEvent('onFile', 'notes/today.md'), ['test.events']);
  assert.equal(await instance.execute('test.events', 'events.lastFile'), 'notes/today.md');
});
