/** Contribution storage keyed by extension owner; replacements are atomic per owner. */
export class ExtensionContributionRegistry {
  constructor(keys) { this.keys = keys; this.owners = new Map(); }
  replace(owner, contributions = {}) { const safe = {}; for (const key of this.keys) safe[key] = Array.isArray(contributions[key]) ? structuredClone(contributions[key]) : []; this.owners.set(owner, safe); }
  remove(owner) { this.owners.delete(owner); }
  snapshot() { const result = Object.fromEntries(this.keys.map(key => [key, []])); for (const [owner, values] of this.owners) for (const key of this.keys) for (const item of values[key]) result[key].push({ ...item, extensionId: owner }); return result; }
}
