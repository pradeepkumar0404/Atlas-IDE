import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ExtensionManager } from '../extensions/manager.mjs';
import { zipSync, strToU8 } from 'fflate';

const template = path.resolve('extensions/templates/hello');
async function manager(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-ext-test-'));
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace);
  const instance = await new ExtensionManager({ dataDir: path.join(root, 'data'), getWorkspace: () => workspace }).init();
  t.after(async () => { for (const id of [...instance.runtimes.keys()]) await instance.stop(id); await fs.rm(root, { recursive: true, force: true }); });
  return { instance, root };
}

test('local extension install, sandbox activation, contributions, command and deactivation', async t => {
  const { instance, root } = await manager(t);
  const installed = await instance.installDirectory(template);
  assert.equal(installed.enabled, false);
  assert.equal(installed.id, 'sample.hello-forge');
  await instance.setEnabled(installed.id, true, ['ai']);
  assert.equal(instance.runtimes.has(installed.id), true);
  const contributions = await instance.contributions();
  assert.equal(contributions.views[0].id, 'helloForge.panel');
  assert.equal(contributions.toolbar[0].command, 'helloForge.greet');
  assert.equal(contributions.editorActions[0].id, 'helloForge.editor');
  assert.equal(contributions.aiProviders[0].id, 'hello');
  assert.equal(contributions.themes[0].id, 'helloForge.midnight');
  assert.equal(await instance.execute(installed.id, 'helloForge.greet'), 'Hello from an isolated Forge extension.');
  assert.equal(await instance.runAiProvider(installed.id, 'hello', { prompt: 'test' }), 'Echo: test');
  await instance.setEnabled(installed.id, false);
  assert.equal(instance.runtimes.has(installed.id), false);
  assert.deepEqual((await instance.contributions()).commands, []);
});

test('permission denial is enforced by broker, but extension can enable without the grant', async t => {
  const { instance, root } = await manager(t);
  const source = path.join(root, 'network-extension'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'forge-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.networker', name: 'Networker', publisher: 'Test', version: '1.0.0', entryPoint: 'index.cjs', activationEvents: ['onStartupFinished'], permissions: ['network'], networkHosts: ['example.com'], contributes: {} }));
  await fs.writeFile(path.join(source, 'index.cjs'), "exports.activate = ({forge}) => forge.commands.register('networker.call','Call',()=>forge.network.request({url:'https://example.com'}));");
  await instance.installDirectory(source);
  await instance.setEnabled('test.networker', true, []);
  await assert.rejects(instance.execute('test.networker', 'networker.call'), /Permission denied: network/);
});

test('invalid manifests and unsafe VSIX paths are rejected', async t => {
  const { instance, root } = await manager(t);
  const invalid = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-ext-invalid-'));
  t.after(() => fs.rm(invalid, { recursive: true, force: true }));
  await fs.writeFile(path.join(invalid, 'forge-extension.json'), '{"id":"../escape"}');
  await assert.rejects(instance.installDirectory(invalid), /Extension id/);
  const archive = zipSync({ '../escape.txt': strToU8('bad'), 'extension/forge-extension.json': strToU8('{}') });
  await assert.rejects(instance.installBuffer(archive), /Unsafe path/);
});

test('VSIX install, update rollback on invalid replacement, and uninstall', async t => {
  const { instance, root } = await manager(t);
  const contents = {
    'extension/forge-extension.json': strToU8(await fs.readFile(path.join(template, 'forge-extension.json'))),
    'extension/index.cjs': strToU8(await fs.readFile(path.join(template, 'index.cjs'))),
  };
  const result = await instance.installBuffer(zipSync(contents));
  assert.equal(result.id, 'sample.hello-forge');
  await instance.setEnabled(result.id, true, []);
  const bad = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-ext-update-'));
  t.after(() => fs.rm(bad, { recursive: true, force: true }));
  await fs.writeFile(path.join(bad, 'forge-extension.json'), JSON.stringify({ id: result.id, name: 'broken', publisher: 'sample', version: '2.0.0', entryPoint: 'missing.cjs', permissions: [] }));
  await assert.rejects(instance.installDirectory(bad), /entry point not found/);
  assert.equal((await instance.list()).find(item => item.id === result.id).version, '1.0.0');
  const brokenUpdate = path.join(root, 'broken-update'); await fs.mkdir(brokenUpdate);
  const brokenManifest = JSON.parse(await fs.readFile(path.join(template, 'forge-extension.json'), 'utf8')); brokenManifest.version = '1.0.1';
  await fs.writeFile(path.join(brokenUpdate, 'forge-extension.json'), JSON.stringify(brokenManifest));
  await fs.writeFile(path.join(brokenUpdate, 'index.cjs'), 'exports.activate = (');
  await assert.rejects(instance.installDirectory(brokenUpdate), /restored/);
  assert.equal((await instance.list()).find(item => item.id === result.id).version, '1.0.0');
  const update = path.join(root, 'valid-update'); await fs.mkdir(update);
  const manifest = JSON.parse(await fs.readFile(path.join(template, 'forge-extension.json'), 'utf8')); manifest.version = '1.1.0';
  await fs.writeFile(path.join(update, 'forge-extension.json'), JSON.stringify(manifest));
  await fs.copyFile(path.join(template, 'index.cjs'), path.join(update, 'index.cjs'));
  await instance.installDirectory(update);
  assert.equal((await instance.list()).find(item => item.id === result.id).version, '1.1.0');
  assert.equal(await instance.execute(result.id, 'helloForge.greet'), 'Hello from an isolated Forge extension.');
  await instance.remove(result.id);
  assert.equal((await instance.list()).length, 0);
});

test('extension host crash is isolated and reported', async t => {
  const { instance, root } = await manager(t);
  const source = path.join(root, 'crasher'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'forge-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.crasher', name: 'Crasher', publisher: 'Test', version: '1.0.0', entryPoint: 'index.cjs', activationEvents: ['onStartupFinished'], permissions: [], contributes: {} }));
  await fs.writeFile(path.join(source, 'index.cjs'), "exports.activate = () => { setTimeout(()=>process.exit(17),250); };");
  await instance.installDirectory(source); await instance.setEnabled('test.crasher', true, []);
  await new Promise(resolve => setTimeout(resolve, 400));
  const record = (await instance.list()).find(item => item.id === 'test.crasher');
  assert.equal(record.enabled, false);
  assert.match(record.activationError, /exited/);
});

test('VS Code menu objects normalize and programming contribution metadata is retained', async t => {
  const { instance } = await manager(t);
  const manifest = { name: 'menu-pack', publisher: 'Sample', version: '1.0.0', main: 'index.cjs', engines: { vscode: '^1.80.0' }, contributes: { menus: { 'editor/context': [{ command: 'menuPack.run', title: 'Run action' }] } } };
  const archive = zipSync({ 'extension/package.json': strToU8(JSON.stringify(manifest)), 'extension/index.cjs': strToU8("exports.activate = ({forge}) => forge.commands.register('menuPack.run', 'Run action', () => 'ok');") });
  const installed = await instance.installBuffer(archive);
  assert.equal(installed.id, 'sample.menu-pack');
  assert.equal(installed.contributions.menus[0].menu, 'editor/context');
  await instance.remove(installed.id);
  const unsupported = { ...manifest, name: 'python-support', contributes: { grammars: [{ language: 'python', scopeName: 'source.python', path: './python.tmLanguage.json' }] } };
  const unsupportedArchive = zipSync({ 'extension/package.json': strToU8(JSON.stringify(unsupported)), 'extension/index.cjs': strToU8('exports.activate = () => {};') });
  const languagePack = await instance.installBuffer(unsupportedArchive);
  assert.equal(languagePack.id, 'sample.python-support');
  assert.equal(languagePack.contributions.grammars[0].scopeName, 'source.python');
});

test('VS Code extensions stay installed but the partial VS Code runtime is not activated', async t => {
  const { instance } = await manager(t);
  const manifest = { name: 'vscode-only', publisher: 'Sample', version: '1.0.0', main: 'index.cjs', engines: { vscode: '^1.80.0' }, contributes: {} };
  const archive = zipSync({ 'extension/package.json': strToU8(JSON.stringify(manifest)), 'extension/index.cjs': strToU8("exports.activate = () => { throw new Error('must not activate'); };") });
  const installed = await instance.installBuffer(archive);
  await assert.rejects(instance.setEnabled(installed.id, true), /VS Code extensions are not activated by Forge/);
  assert.equal(instance.runtimes.has(installed.id), false);
  assert.equal((await instance.list()).find(item => item.id === installed.id).enabled, false);
});
