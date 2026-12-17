import fs from 'node:fs/promises';
import path from 'node:path';
const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));
/** Extension-private JSON storage, separate from workspace and other extensions. */
export class ExtensionStorageManager {
  constructor(root) { this.root = root; }
  file(extensionId, scope = 'state') { return path.join(this.root, extensionId, `${scope}.json`); }
  async get(extensionId, key, scope = 'state') { const values = await read(this.file(extensionId, scope)).catch(error => error.code === 'ENOENT' ? {} : Promise.reject(error)); return Object.hasOwn(values, key) ? values[key] : null; }
  async all(extensionId, scope = 'configuration') { return read(this.file(extensionId, scope)).catch(error => error.code === 'ENOENT' ? {} : Promise.reject(error)); }
  async put(extensionId, key, value, scope = 'state') { const file = this.file(extensionId, scope); const values = await this.all(extensionId, scope); values[key] = value; await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(values, null, 2), { mode: 0o600 }); return value; }
  async delete(extensionId, key, scope = 'state') { const file = this.file(extensionId, scope); const values = await this.all(extensionId, scope); delete values[key]; await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(values, null, 2), { mode: 0o600 }); return true; }
}
