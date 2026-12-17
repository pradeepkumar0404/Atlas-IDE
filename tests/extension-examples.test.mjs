import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ExtensionManager } from '../extensions/manager.mjs';

const examples = path.resolve('extensions/examples');
test('local example extensions activate in isolated hosts and render declared views', async t => {
  if (process.platform !== 'linux') { t.skip('Extension process capabilities currently require Linux Bubblewrap'); return; }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-example-runtime-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace);
  const manager = await new ExtensionManager({ dataDir: path.join(root, 'data'), getWorkspace: () => workspace }).init();
  t.after(async () => { for (const id of [...manager.runtimes.keys()]) await manager.stop(id); });
  for (const item of await fs.readdir(examples, { withFileTypes: true })) {
    if (!item.isDirectory()) continue;
    const installed = await manager.installDirectory(path.join(examples, item.name));
    await manager.setEnabled(installed.id, true, installed.requestedPermissions);
    assert.equal(manager.runtimes.has(installed.id), true, `${item.name} activated`);
    for (const view of installed.contributions.views || []) {
      const result = await manager.renderView(installed.id, view.id);
      assert.ok(result, `${item.name} returned content for ${view.id}`);
    }
  }
});
