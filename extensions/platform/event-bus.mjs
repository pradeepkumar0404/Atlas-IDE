/** Small isolated event bus; handlers execute sequentially and failures are returned to the caller. */
export class ExtensionEventBus {
  #listeners = new Map();
  on(event, handler) {
    if (typeof event !== 'string' || typeof handler !== 'function') throw new TypeError('Event name and handler are required');
    const listeners = this.#listeners.get(event) || new Set(); listeners.add(handler); this.#listeners.set(event, listeners);
    return { dispose: () => { listeners.delete(handler); if (!listeners.size) this.#listeners.delete(event); } };
  }
  async emit(event, payload) {
    const results = [];
    for (const handler of [...(this.#listeners.get(event) || [])]) {
      try { results.push({ ok: true, value: await handler(payload) }); }
      catch (error) { results.push({ ok: false, error }); }
    }
    return results;
  }
}
