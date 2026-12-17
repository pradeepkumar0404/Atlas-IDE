/** Grants are per extension and fail closed. Manifest requests never imply consent. */
export class ExtensionPermissionManager {
  replace(extensionId, permissions) { this.grants.set(extensionId, new Set(permissions)); }
  constructor() { this.grants = new Map(); }
  revoke(extensionId) { this.grants.delete(extensionId); }
  has(extensionId, permission) { return this.grants.get(extensionId)?.has(permission) === true; }
  assert(extensionId, permission) { if (!this.has(extensionId, permission)) throw new Error(`Permission denied: ${permission}. Grant it in Atlas Extensions.`); }
}
