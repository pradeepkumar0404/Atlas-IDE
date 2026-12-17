/** Bounded in-memory diagnostics per extension; sensitive data is not persisted. */
export class ExtensionDiagnostics {
  constructor(limit = 100) { this.limit = limit; this.records = new Map(); }
  add(extensionId, level, message) {
    const entries = this.records.get(extensionId) || [];
    entries.push({ at: new Date().toISOString(), level: String(level).slice(0, 24), message: String(message).slice(0, 3000) });
    if (entries.length > this.limit) entries.splice(0, entries.length - this.limit);
    this.records.set(extensionId, entries);
    return entries.at(-1);
  }
  list(extensionId, count = 30) { return (this.records.get(extensionId) || []).slice(-count); }
  clear(extensionId) { this.records.delete(extensionId); }
}
