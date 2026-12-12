import fs from 'node:fs/promises';
import path from 'node:path';
import { zipSync } from 'fflate';
const source = path.resolve(process.argv[2] || '');
if (!process.argv[2]) throw new Error('Usage: npm run extension:package -- <extension-folder> [output.vsix]');
const out = path.resolve(process.argv[3] || `${path.basename(source)}.vsix`);
const entries = {};
async function walk(dir, prefix = 'extension') {
  for (const item of await fs.readdir(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '.DS_Store'].includes(item.name)) continue;
    const file = path.join(dir, item.name), archive = `${prefix}/${path.relative(source, file).split(path.sep).join('/')}`;
    if (item.isSymbolicLink()) throw new Error(`Cannot package symlink: ${file}`);
    if (item.isDirectory()) await walk(file, prefix);
    else if (item.isFile()) entries[archive] = new Uint8Array(await fs.readFile(file));
  }
}
const manifestPath = ['forge-extension.json', '.forge-extension.json', 'package.json'].map(file => path.join(source, file));
let hasManifest = false;
for (const file of manifestPath) { try { await fs.access(file); hasManifest = true; break; } catch {} }
if (!hasManifest) throw new Error('Extension manifest not found');
await walk(source);
await fs.writeFile(out, zipSync(entries, { level: 6 }));
console.log(`Wrote ${out}`);
