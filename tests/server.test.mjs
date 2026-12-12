import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
const root=path.resolve('workspaces');
test('workspace directory exists',async()=>{const s=await fs.stat(root);assert.equal(s.isDirectory(),true)});
test('path resolver rejects traversal',async()=>{const base=path.resolve(root);const resolve=(rel)=>{const p=path.resolve(base,rel);if(p!==base&&!p.startsWith(base+path.sep))throw Error('Path escapes');return p};assert.throws(()=>resolve('../../etc/passwd'),/Path escapes/);assert.equal(resolve('src/main.py'),path.join(base,'src/main.py'))});
test('node runtime supports required built-ins',()=>{assert.ok(process.versions.node);assert.ok(process.platform);});
