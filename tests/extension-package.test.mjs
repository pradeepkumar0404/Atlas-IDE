import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { packExtension, unpackExtension } from '../extensions/package.mjs';
import { ExtensionManager } from '../extensions/manager.mjs';

const template = path.resolve('extensions/templates/hello');
test('Atlas package round-trips with verified archive hash', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-package-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const archive = path.join(root, 'hello.atlas-ext'), output = path.join(root, 'out');
  const packed = await packExtension(template, archive), unpacked = await unpackExtension(archive, output);
  assert.equal(packed.sha256, unpacked.sha256);
  assert.equal(JSON.parse(await fs.readFile(path.join(output, 'atlas-extension.json'))).id, 'sample.hello-atlas');
});

test('Atlas extension manager installs local packages and records integrity', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-package-manager-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const archive = path.join(root, 'hello.atlas-ext'); await packExtension(template, archive);
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace);
  const manager = await new ExtensionManager({ dataDir: path.join(root, 'data'), getWorkspace: () => workspace }).init();
  const extension = await manager.installPackage(archive);
  assert.equal(extension.source.kind, 'local-package');
  assert.match(extension.source.sha256, /^[a-f0-9]{64}$/);
});

test('Atlas SDK named exports work in isolated extension hosts', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-sdk-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const ext = path.join(root, 'sdk-extension'); await fs.mkdir(ext);
  await fs.writeFile(path.join(ext, 'atlas-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.sdk', name: 'SDK test', publisher: 'Test', version: '1.0.0', entryPoint: 'index.mjs', permissions: [], contributes: {} }));
  await fs.writeFile(path.join(ext, 'index.mjs'), "import { commands, storage } from '@atlas-ide/extension-api'; export const activate = () => commands.register('sdk.hello', 'SDK', async () => { await storage.set('sample', { ready: true }); return storage.get('sample'); });");
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace);
  const manager = await new ExtensionManager({ dataDir: path.join(root, 'data'), getWorkspace: () => workspace }).init();
  t.after(async () => { for (const id of [...manager.runtimes.keys()]) await manager.stop(id); });
  const installed = await manager.installDirectory(ext); await manager.setEnabled(installed.id, true, []);
  assert.deepEqual(await manager.execute(installed.id, 'sdk.hello'), { ready: true });
});

test('archive extraction rejects path traversal even when a ZIP entry is otherwise valid', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-package-path-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const archive = path.join(root, 'hello.atlas-ext'); await packExtension(template, archive);
  const bytes = await fs.readFile(archive); const before = Buffer.from('index.cjs'), after = Buffer.from('../evilxx');
  assert.equal(before.length, after.length); let offset = 0;
  while ((offset = bytes.indexOf(before, offset)) >= 0) { after.copy(bytes, offset); offset += after.length; }
  await fs.writeFile(archive, bytes);
  await assert.rejects(unpackExtension(archive, path.join(root, 'out')), /Unsafe or unsupported package entry/);
});

test('all seven example manifests validate against the local API and host version', async () => {
  const root = path.resolve('extensions/examples'); const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-example-validation-'));
  try {
    const manager = new ExtensionManager({ dataDir: path.join(workspace, 'data'), getWorkspace: () => workspace });
    const folders = await fs.readdir(root, { withFileTypes: true });
    assert.equal(folders.filter(item => item.isDirectory()).length, 7);
    for (const folder of folders.filter(item => item.isDirectory())) {
      const manifest = await manager.readManifest(path.join(root, folder.name));
      assert.ok(manifest.entryPoint, `${folder.name} has an entry point`);
    }
  } finally { await fs.rm(workspace, { recursive: true, force: true }); }
});

test('managed child processes require grants, run through Bubblewrap, and stop with the extension', async t => {
  if (process.platform !== 'linux') { t.skip('Managed processes currently require Linux Bubblewrap'); return; }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-managed-process-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const ext = path.join(root, 'process-extension'); await fs.mkdir(ext);
  await fs.writeFile(path.join(ext, 'atlas-extension.json'), JSON.stringify({ manifestVersion: 1, id: 'test.process', name: 'Process test', publisher: 'Test', version: '1.0.0', entryPoint: 'index.cjs', permissions: ['process'], contributes: {} }));
  await fs.writeFile(path.join(ext, 'index.cjs'), "exports.activate = ({atlas}) => { atlas.commands.register('process.start','Start',()=>atlas.process.start('python3',['-c','import time; time.sleep(30)'])); atlas.commands.register('process.direct','Direct',()=>require('node:child_process').spawnSync('python3',['-c','print(1)'])); };");
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace);
  const manager = await new ExtensionManager({ dataDir: path.join(root, 'data'), getWorkspace: () => workspace }).init();
  t.after(async () => { for (const id of [...manager.runtimes.keys()]) await manager.stop(id); });
  const installed = await manager.installDirectory(ext); await manager.setEnabled(installed.id, true, ['process']);
  await assert.rejects(manager.execute(installed.id, 'process.direct'), /ERR_ACCESS_DENIED|child process|permission/i);
  const child = await manager.execute(installed.id, 'process.start'); assert.ok(child.id);
  assert.equal(manager.processes.get(installed.id).has(child.id), true);
  await manager.setEnabled(installed.id, false);
  assert.equal(manager.processes.has(installed.id), false);
});
