import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const cli = path.resolve('extensions/sdk/bin/atlas-ext.mjs');
function run(args, cwd) { const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr || result.stdout); return result.stdout; }
test('Atlas CLI creates, validates, builds, tests and packages an extension', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-cli-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const extension = path.join(root, 'sample-tool');
  assert.match(run(['create', extension, '--template', 'sidebar'], root), /Created/);
  assert.match(run(['validate', extension], root), /Valid Atlas extension: local\.sample-tool/);
  assert.match(run(['build', extension], root), /No tsconfig|compiled/i);
  const sdk = path.resolve('packages/@atlas-ide/extension-api/index.d.ts');
  await fs.writeFile(path.join(extension, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, noEmit: true, baseUrl: '.', ignoreDeprecations: '6.0', paths: { '@atlas-ide/extension-api': [sdk] } }, include: ['index.ts'] }));
  await fs.writeFile(path.join(extension, 'index.ts'), "import { commands, type AtlasExtensionContext } from '@atlas-ide/extension-api'; commands.register('sample.hello', 'Hello', () => 'hello'); export function activate(context: AtlasExtensionContext) { context.atlas.log.info('active'); }\n");
  run(['build', extension], root);
  const tests = path.join(extension, 'tests'); await fs.mkdir(tests);
  await fs.writeFile(path.join(tests, 'sample.test.mjs'), "import test from 'node:test'; import assert from 'node:assert/strict'; test('sample',()=>assert.equal(1,1));\n");
  run(['test', extension], root);
  const archive = path.join(root, 'sample.atlas-ext');
  assert.match(run(['package', extension, archive], root), /SHA-256/);
  assert.ok((await fs.stat(archive)).size > 100);
});
